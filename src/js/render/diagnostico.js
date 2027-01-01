/**
 * diagnostico.js — Informe y Diagnóstico Comercial ("Cómo voy hoy")
 *
 * Motor 100% local sobre IndexedDB (pedidos + clientes + objetivos).
 * Compara el periodo 01/01 -> fecha de corte frente al mismo tramo exacto
 * de todos los años históricos disponibles, detecta el porqué de cada zona
 * (clientes, pedidos, importe medio), proyecta el cierre anual por estacionalidad
 * y destaca clientes a recuperar, subidas, caídas y nuevos.
 */

let _diagCutoffISO = '';
let _diagActiveClientTab = 'recuperar';
let _diagSelectedMonthIdx = null;
let _diagShowMonthTable = false;
let _diagLastReport = null;

const DIAG_MONTH_SHORT = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];
const DIAG_MONTH_FULL = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const DIAG_ZONES = ['ASTURIAS', 'CANTABRIA', 'LEÓN', 'GALICIA'];

function _diagEsc(str) {
    if (typeof window.escapeHtml === 'function') return window.escapeHtml(str);
    return String(str ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

function _diagEuro(val) {
    return Math.round(Number(val) || 0).toLocaleString('de-DE') + ' €';
}

function _diagSignedEuro(val) {
    const n = Math.round(Number(val) || 0);
    if (n === 0) return '0 €';
    return (n > 0 ? '+' : '-') + Math.abs(n).toLocaleString('de-DE') + ' €';
}

function _diagPct(curr, prev) {
    if (!prev || prev <= 0) return curr > 0 ? null : 0;
    return ((curr - prev) / prev) * 100;
}

function _diagFmtPct(pct) {
    if (pct === null || pct === undefined || !Number.isFinite(pct)) return 'Nuevo';
    const rounded = Math.abs(pct) < 0.05 ? 0 : pct;
    const sign = rounded > 0 ? '+' : '';
    return `${sign}${rounded.toFixed(1).replace('.', ',')}%`;
}

function _diagTodayISO() {
    const d = new Date();
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
}

function _diagParseLocalYMD(raw) {
    if (!raw) return null;
    if (raw instanceof Date) {
        if (Number.isNaN(raw.getTime())) return null;
        return { y: raw.getFullYear(), m: raw.getMonth() + 1, d: raw.getDate() };
    }
    const s = String(raw).trim();
    let match = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (match) {
        return {
            y: parseInt(match[1], 10),
            m: parseInt(match[2], 10),
            d: parseInt(match[3], 10)
        };
    }
    match = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/);
    if (match) {
        return {
            y: parseInt(match[3], 10),
            m: parseInt(match[2], 10),
            d: parseInt(match[1], 10)
        };
    }
    const dt = new Date(s);
    if (Number.isNaN(dt.getTime())) return null;
    return { y: dt.getFullYear(), m: dt.getMonth() + 1, d: dt.getDate() };
}

function _diagMonthDayKey(m, d) {
    return m * 100 + d; // ej. 415 para 15 de abril
}

function _diagFmtShortDate(iso) {
    const p = _diagParseLocalYMD(iso);
    if (!p) return '';
    return `${String(p.d).padStart(2, '0')}/${String(p.m).padStart(2, '0')}/${p.y}`;
}

function _diagNorm(str) {
    if (!str) return '';
    return String(str).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().replace(/[^A-Z0-9]+/g, ' ').trim();
}

function _diagResolveProvince(client, order) {
    const raw = _diagNorm((client && client.province) || (order && order.sourceProvince) || '');
    if (raw === 'ASTURIAS' || raw.includes('ASTURIAS') || raw.includes('OVIEDO') || raw.includes('GIJON')) return 'ASTURIAS';
    if (raw === 'CANTABRIA' || raw.includes('CANTABRIA') || raw.includes('SANTANDER')) return 'CANTABRIA';
    if (raw === 'LEON' || raw === 'PALENCIA' || raw === 'ZAMORA' || raw.includes('LEON')) return 'LEÓN';
    if (raw === 'GALICIA' || raw.includes('LUGO') || raw.includes('CORUNA') || raw.includes('OURENSE') || raw.includes('PONTEVEDRA')) return 'GALICIA';
    return 'OTRAS';
}

function _diagZoneLabel(z) {
    const n = _diagNorm(z);
    if (n === 'ASTURIAS') return 'Asturias';
    if (n === 'CANTABRIA') return 'Cantabria';
    if (n === 'LEON') return 'León';
    if (n === 'GALICIA') return 'Galicia';
    return 'Otras';
}

function _diagZoneTone(z) {
    if (z === 'ASTURIAS') return 'blue';
    if (z === 'CANTABRIA') return 'red';
    if (z === 'LEÓN') return 'purple';
    if (z === 'GALICIA') return 'cyan';
    return 'slate';
}

function _diagTrendClass(pct) {
    if (pct === null) return 'is-up';
    if (pct >= 2) return 'is-up';
    if (pct <= -2) return 'is-down';
    return 'is-flat';
}

function _diagIsClosedOrder(order, nameStr, clientObj = null) {
    if (order && order.isClosedClient) return true;
    if (typeof window.isInactiveClient === 'function' && window.isInactiveClient(clientObj)) return true;
    const n = String(nameStr || '').trim().toUpperCase();
    if (n.startsWith('ZZ ') || n.startsWith('ZZ')) return true;
    if (typeof window.isPlaceholderClient === 'function' && window.isPlaceholderClient(nameStr)) return true;
    return false;
}

// ─── CÁLCULO COMPLETO DEL DIAGNÓSTICO ──────────────────────
async function _computeDiagnosticoReport(cutoffISO) {
    const parsedCut = _diagParseLocalYMD(cutoffISO) || _diagParseLocalYMD(_diagTodayISO());
    const targetYear = parsedCut.y;
    const prevYear = targetYear - 1;
    const cutoffMD = _diagMonthDayKey(parsedCut.m, parsedCut.d);
    const cutoffLabel = `${String(parsedCut.d).padStart(2, '0')} ${DIAG_MONTH_SHORT[parsedCut.m - 1]}`;
    const cutoffFullStr = `${String(parsedCut.d).padStart(2, '0')}/${String(parsedCut.m).padStart(2, '0')}/${targetYear}`;

    const [orders, clients, goals] = await Promise.all([
        dataManager.getOrders(),
        dataManager.getClients(),
        dataManager.getDetailedGoals(targetYear)
    ]);

    const lookup = dataManager.buildClientLookup(clients);
    const firstYearByClient = new Map();
    const yearData = new Map(); // year -> { totalYTD, totalFull, ordersYTD, monthsYTD[12], clientsYTD: Map, zonesYTD: Map }

    function ensureYear(y) {
        if (!yearData.has(y)) {
            const zMap = new Map();
            DIAG_ZONES.forEach(z => zMap.set(z, { amount: 0, orders: 0, clients: new Set() }));
            zMap.set('OTRAS', { amount: 0, orders: 0, clients: new Set() });
            yearData.set(y, {
                year: y,
                totalYTD: 0,
                totalFull: 0,
                ordersYTD: 0,
                ordersFull: 0,
                monthsYTD: Array(12).fill(0),
                monthsFull: Array(12).fill(0),
                clientsYTD: new Map(), // key -> { key, code, name, prov, amount, orders, isClosed }
                zonesYTD: zMap
            });
        }
        return yearData.get(y);
    }

    // Recorrido único de todos los pedidos con importe > 0
    (orders || []).forEach(o => {
        const amt = parseFloat(o && o.amount !== undefined ? o.amount : o && o['Importe']) || 0;
        if (amt <= 0) return;
        const p = _diagParseLocalYMD(o.dateISO || o.date);
        if (!p || !p.y || p.y < 2000) return;

        const c = dataManager.resolveClientForOrder(o, lookup);
        const rawShop = (c && c.name) || o.shop || o['Cliente'] || 'Sin nombre';
        const code = c ? String(c.code).trim() : (o.clientCode ? String(o.clientCode).trim() : null);
        const cKey = code ? `code_${code}` : `shop_${_diagNorm(rawShop)}`;
        const prov = _diagResolveProvince(c, o);
        const isClosed = _diagIsClosedOrder(o, rawShop, c);

        // Registrar primera compra conocida (para detectar clientes nuevos)
        const prevFirst = firstYearByClient.get(cKey);
        if (prevFirst === undefined || p.y < prevFirst) {
            firstYearByClient.set(cKey, p.y);
        }

        const yd = ensureYear(p.y);
        yd.totalFull += amt;
        yd.ordersFull += 1;
        yd.monthsFull[p.m - 1] += amt;

        const oMD = _diagMonthDayKey(p.m, p.d);
        if (oMD <= cutoffMD) {
            yd.totalYTD += amt;
            yd.ordersYTD += 1;
            yd.monthsYTD[p.m - 1] += amt;

            const z = yd.zonesYTD.get(prov) || yd.zonesYTD.get('OTRAS');
            z.amount += amt;
            z.orders += 1;
            if (!isClosed) z.clients.add(cKey);

            if (!yd.clientsYTD.has(cKey)) {
                yd.clientsYTD.set(cKey, {
                    key: cKey,
                    code,
                    name: rawShop,
                    prov,
                    amount: 0,
                    orders: 0,
                    isClosed
                });
            }
            const cRec = yd.clientsYTD.get(cKey);
            cRec.amount += amt;
            cRec.orders += 1;
        }
    });

    const cur = ensureYear(targetYear);
    const prev = yearData.get(prevYear) || null;
    const allYearsAsc = Array.from(yearData.keys()).filter(y => y <= targetYear && yearData.get(y).ordersFull > 0).sort((a, b) => a - b);
    const histYearsBefore = allYearsAsc.filter(y => y < targetYear);

    // Calcular estacionalidad media hasta la fecha de corte con años completos anteriores
    const shares = [];
    histYearsBefore.forEach(y => {
        const yd = yearData.get(y);
        if (yd && yd.totalFull > 0) {
            shares.push(yd.totalYTD / yd.totalFull);
        }
    });
    const avgShare = shares.length > 0 ? shares.reduce((a, b) => a + b, 0) / shares.length : null;
    const isFullYearEnd = (parsedCut.m === 12 && parsedCut.d >= 20);
    const projectedAnnual = isFullYearEnd
        ? cur.totalYTD
        : (avgShare && avgShare >= 0.08 ? cur.totalYTD / avgShare : (cur.totalYTD > 0 ? (cur.totalYTD / Math.max(1, parsedCut.m)) * 12 : 0));

    // Objetivos del año seleccionado
    const goal3 = (goals && Array.isArray(goals.data3)) ? goals.data3.reduce((a, b) => a + (parseFloat(b) || 0), 0) : 0;
    const goal4 = (goals && Array.isArray(goals.data4)) ? goals.data4.reduce((a, b) => a + (parseFloat(b) || 0), 0) : 0;
    const goal5 = (goals && Array.isArray(goals.data5)) ? goals.data5.reduce((a, b) => a + (parseFloat(b) || 0), 0) : 0;
    let activeGoal = 0;
    let activeGoalLabel = '';
    if (goal5 > 0) { activeGoal = goal5; activeGoalLabel = '5%'; }
    else if (goal4 > 0) { activeGoal = goal4; activeGoalLabel = '4%'; }
    else if (goal3 > 0) { activeGoal = goal3; activeGoalLabel = '3%'; }

    // Comparativa global YTD vs año anterior
    const prevYTD = prev ? prev.totalYTD : 0;
    const diffYTD = cur.totalYTD - prevYTD;
    const pctYTD = _diagPct(cur.totalYTD, prevYTD);

    const curClientsCount = Array.from(cur.clientsYTD.values()).filter(cRec => !cRec.isClosed).length;
    const prevClientsCount = prev ? Array.from(prev.clientsYTD.values()).filter(cRec => !cRec.isClosed).length : 0;
    const curOrdersCount = cur.ordersYTD;
    const prevOrdersCount = prev ? prev.ordersYTD : 0;
    const curTicket = curOrdersCount > 0 ? cur.totalYTD / curOrdersCount : 0;
    const prevTicket = prevOrdersCount > 0 ? prevYTD / prevOrdersCount : 0;

    // Clientes nuevos en el periodo
    const newClientsList = [];
    cur.clientsYTD.forEach(cRec => {
        if (!cRec.isClosed && firstYearByClient.get(cRec.key) === targetYear) {
            newClientsList.push(cRec);
        }
    });
    newClientsList.sort((a, b) => b.amount - a.amount);

    let prevNewClientsCount = 0;
    if (prev) {
        prev.clientsYTD.forEach(cRec => {
            if (!cRec.isClosed && firstYearByClient.get(cRec.key) === prevYear) {
                prevNewClientsCount++;
            }
        });
    }

    // Diagnóstico por zona
    const zonesReport = DIAG_ZONES.map(zKey => {
        const cz = cur.zonesYTD.get(zKey);
        const pz = prev ? prev.zonesYTD.get(zKey) : { amount: 0, orders: 0, clients: new Set() };
        const cAmt = cz.amount;
        const pAmt = pz.amount;
        const diff = cAmt - pAmt;
        const pct = _diagPct(cAmt, pAmt);
        const cCli = cz.clients.size;
        const pCli = pz.clients.size;
        const cOrd = cz.orders;
        const pOrd = pz.orders;
        const cTkt = cOrd > 0 ? cAmt / cOrd : 0;
        const pTkt = pOrd > 0 ? pAmt / pOrd : 0;
        const share = cur.totalYTD > 0 ? (cAmt / cur.totalYTD) * 100 : 0;

        // Motivo automático claro en español
        let reason = '';
        if (!prev || pAmt === 0) {
            reason = cAmt > 0 ? 'Sin historial previo en el mismo periodo.' : 'Sin ventas todavía en este periodo.';
        } else if (diff >= 0) {
            const drivers = [];
            if (cCli > pCli) drivers.push(`más clientes (+${cCli - pCli})`);
            if (cOrd > pOrd) drivers.push(`más pedidos (+${cOrd - pOrd})`);
            if (cTkt > pTkt * 1.04) drivers.push(`importe medio más alto (${_diagFmtPct(_diagPct(cTkt, pTkt))})`);
            reason = drivers.length > 0
                ? `Crece gracias a ${drivers.join(' y ')}.`
                : 'Ritmo muy estable y sólido respecto al año pasado.';
        } else {
            const drags = [];
            if (cCli < pCli) drags.push(`menos clientes (${cCli - pCli})`);
            if (cOrd < pOrd) drags.push(`menos pedidos (${cOrd - pOrd})`);
            if (cTkt < pTkt * 0.96) drags.push(`importe medio más bajo (${_diagFmtPct(_diagPct(cTkt, pTkt))})`);
            reason = drags.length > 0
                ? `Frena por ${drags.join(' y ')}.`
                : 'Ligero descenso repartido entre pedidos e importe medio.';
        }

        return {
            key: zKey,
            label: _diagZoneLabel(zKey),
            tone: _diagZoneTone(zKey),
            amount: cAmt,
            prevAmount: pAmt,
            diff,
            pct,
            share,
            clients: cCli,
            prevClients: pCli,
            orders: cOrd,
            prevOrders: pOrd,
            ticket: cTkt,
            prevTicket: pTkt,
            reason
        };
    });

    // Clientes clave: por recuperar, top subidas, top caídas
    const toRecover = [];
    const topGains = [];
    const topDrops = [];
    let excludedClosedCount = 0;
    let excludedClosedAmount = 0;

    if (prev) {
        prev.clientsYTD.forEach(pRec => {
            if (pRec.isClosed) {
                const isErr = typeof window.isPlaceholderClient === 'function' && window.isPlaceholderClient(pRec.name);
                if (!isErr && !cur.clientsYTD.has(pRec.key)) {
                    excludedClosedCount++;
                    excludedClosedAmount += pRec.amount;
                }
                return;
            }
            const cRec = cur.clientsYTD.get(pRec.key);
            if (!cRec) {
                toRecover.push({
                    code: pRec.code,
                    name: pRec.name,
                    prov: _diagZoneLabel(pRec.prov),
                    prevAmount: pRec.amount,
                    prevOrders: pRec.orders,
                    curAmount: 0,
                    diff: -pRec.amount
                });
            } else {
                const diff = cRec.amount - pRec.amount;
                if (diff < -100) {
                    topDrops.push({
                        code: cRec.code,
                        name: cRec.name,
                        prov: _diagZoneLabel(cRec.prov),
                        prevAmount: pRec.amount,
                        curAmount: cRec.amount,
                        diff,
                        pct: _diagPct(cRec.amount, pRec.amount)
                    });
                }
            }
        });

        cur.clientsYTD.forEach(cRec => {
            if (cRec.isClosed) return;
            const pRec = prev.clientsYTD.get(cRec.key);
            const pAmt = pRec ? pRec.amount : 0;
            const diff = cRec.amount - pAmt;
            if (diff > 100 && pAmt > 0) {
                topGains.push({
                    code: cRec.code,
                    name: cRec.name,
                    prov: _diagZoneLabel(cRec.prov),
                    prevAmount: pAmt,
                    curAmount: cRec.amount,
                    diff,
                    pct: _diagPct(cRec.amount, pAmt)
                });
            }
        });
    }

    toRecover.sort((a, b) => b.prevAmount - a.prevAmount);
    topDrops.sort((a, b) => a.diff - b.diff);
    topGains.sort((a, b) => b.diff - a.diff);

    // Media histórica YTD (excluyendo targetYear)
    const histYTDs = histYearsBefore.map(y => yearData.get(y).totalYTD);
    const avgHistYTD = histYTDs.length > 0 ? histYTDs.reduce((a, b) => a + b, 0) / histYTDs.length : 0;

    // Serie histórica comparativa
    const historyBars = allYearsAsc.map(y => {
        const yd = yearData.get(y);
        const py = yearData.get(y - 1);
        return {
            year: y,
            ytd: yd.totalYTD,
            orders: yd.ordersYTD,
            isCurrent: y === targetYear,
            pctVsPrev: py && py.totalYTD > 0 ? _diagPct(yd.totalYTD, py.totalYTD) : null
        };
    });

    // Mensualidad comparativa hasta el mes de corte
    const monthlyBars = [];
    for (let m = 0; m < parsedCut.m; m++) {
        monthlyBars.push({
            monthIdx: m,
            label: DIAG_MONTH_SHORT[m],
            fullLabel: DIAG_MONTH_FULL[m],
            cur: cur.monthsYTD[m],
            prev: prev ? prev.monthsYTD[m] : 0
        });
    }

    // Conclusiones narradas en lenguaje natural
    const wins = [];
    const actions = [];

    if (prev && prevYTD > 0) {
        if (diffYTD >= 0) {
            wins.push(`Vas <strong>${_diagSignedEuro(diffYTD)} (${_diagFmtPct(pctYTD)})</strong> por encima de ${prevYear} a la misma fecha.`);
        } else {
            actions.push(`Llevas <strong>${_diagSignedEuro(diffYTD)} (${_diagFmtPct(pctYTD)})</strong> frente a ${prevYear} a la misma fecha.`);
        }
    }

    const sortedZonesByPct = zonesReport.filter(z => z.prevAmount > 0 && z.pct !== null).sort((a, b) => b.pct - a.pct);
    if (sortedZonesByPct.length > 0 && sortedZonesByPct[0].diff > 0) {
        const best = sortedZonesByPct[0];
        wins.push(`<strong>${best.label}</strong> lidera el crecimiento: <strong>${_diagSignedEuro(best.diff)} (${_diagFmtPct(best.pct)})</strong>.`);
    }
    const worstZone = [...zonesReport].filter(z => z.prevAmount > 0).sort((a, b) => a.diff - b.diff)[0];
    if (worstZone && worstZone.diff < 0) {
        actions.push(`<strong>${worstZone.label}</strong> es la zona con más margen de mejora: <strong>${_diagSignedEuro(worstZone.diff)} (${_diagFmtPct(worstZone.pct)})</strong>. ${worstZone.reason}`);
    }

    const tktPct = _diagPct(curTicket, prevTicket);
    if (prevTicket > 0 && tktPct !== null) {
        if (tktPct >= 3) {
            wins.push(`Tu importe medio por pedido sube a <strong>${_diagEuro(curTicket)}</strong> (${_diagFmtPct(tktPct)} vs ${prevYear}).`);
        } else if (tktPct <= -3) {
            actions.push(`El importe medio por pedido baja a <strong>${_diagEuro(curTicket)}</strong> (${_diagFmtPct(tktPct)} vs ${prevYear}).`);
        }
    }

    if (newClientsList.length > 0) {
        const newSum = newClientsList.reduce((s, c) => s + c.amount, 0);
        if (prev && newClientsList.length >= prevNewClientsCount) {
            wins.push(`<strong>${newClientsList.length} clientes nuevos</strong> aportan <strong>${_diagEuro(newSum)}</strong> (vs ${prevNewClientsCount} en ${prevYear}).`);
        } else if (prev) {
            actions.push(`Ritmo de captación: <strong>${newClientsList.length} clientes nuevos</strong> frente a <strong>${prevNewClientsCount}</strong> en ${prevYear}.`);
        }
    }

    if (toRecover.length > 0) {
        const allRecSum = toRecover.reduce((s, c) => s + c.prevAmount, 0);
        const recPotential = toRecover.slice(0, 10).reduce((s, c) => s + c.prevAmount, 0);
        actions.push(`Hay <strong>${toRecover.length} clientes</strong> que compraron en ${prevYear} y aún no han pedido este año (entre todos sumaron <strong>${_diagEuro(allRecSum)}</strong>; solo los 10 mayores suman <strong>${_diagEuro(recPotential)}</strong>).`);
    }

    if (activeGoal > 0) {
        if (cur.totalYTD >= activeGoal) {
            wins.push(`¡Objetivo <strong>${activeGoalLabel}</strong> (${_diagEuro(activeGoal)}) ya <strong>superado</strong>!`);
        } else if (projectedAnnual >= activeGoal) {
            wins.push(`Al ritmo actual proyectas cerrar en <strong>${_diagEuro(projectedAnnual)}</strong>, superando el objetivo <strong>${activeGoalLabel}</strong>.`);
        } else {
            actions.push(`Proyección de cierre: <strong>${_diagEuro(projectedAnnual)}</strong> frente a meta <strong>${activeGoalLabel}</strong> (${_diagEuro(activeGoal)}). Faltarían <strong>${_diagEuro(activeGoal - projectedAnnual)}</strong>.`);
        }
    }

    if (wins.length === 0) wins.push('Aún hay pocos datos en este rango para destacar fortalezas.');
    if (actions.length === 0) actions.push('¡Todo en orden! No se detectan desviaciones negativas relevantes en este periodo.');

    // Estado del semáforo
    let statusTone = 'is-flat';
    let statusLabel = 'En línea';
    let statusIcon = 'trending_flat';
    if (!prev || prevYTD === 0) {
        statusTone = 'is-flat';
        statusLabel = 'Sin año previo';
        statusIcon = 'analytics';
    } else if (pctYTD >= 2) {
        statusTone = 'is-good';
        statusLabel = 'Vas por encima';
        statusIcon = 'trending_up';
    } else if (pctYTD <= -2) {
        statusTone = 'is-warn';
        statusLabel = 'Toca apretar';
        statusIcon = 'trending_down';
    } else {
        statusTone = 'is-ok';
        statusLabel = 'Ritmo estable';
        statusIcon = 'check_circle';
    }

    return {
        cutoffISO: `${targetYear}-${String(parsedCut.m).padStart(2, '0')}-${String(parsedCut.d).padStart(2, '0')}`,
        cutoffFullStr,
        cutoffLabel,
        targetYear,
        prevYear,
        parsedCut,
        hasPrev: Boolean(prev && prevYTD > 0),
        curYTD: cur.totalYTD,
        prevYTD,
        diffYTD,
        pctYTD,
        avgHistYTD,
        histYearsCount: histYearsBefore.length,
        avgShare,
        isFullYearEnd,
        projectedAnnual,
        activeGoal,
        activeGoalLabel,
        goal3,
        goal4,
        goal5,
        curClientsCount,
        prevClientsCount,
        curOrdersCount,
        prevOrdersCount,
        curTicket,
        prevTicket,
        newClientsList,
        prevNewClientsCount,
        zonesReport,
        historyBars,
        monthlyBars,
        toRecover,
        excludedClosedCount,
        excludedClosedAmount,
        topGains,
        topDrops,
        wins,
        actions,
        statusTone,
        statusLabel,
        statusIcon
    };
}

// ─── ACCIONES Y CONTROLES ──────────────────────────────────
function setDiagCutoffDate(iso) {
    if (!iso) return;
    _diagCutoffISO = iso;
    renderDiagnostico(true);
}

function setDiagQuickPreset(preset) {
    const today = _diagParseLocalYMD(_diagTodayISO());
    const todayMD = _diagMonthDayKey(today.m, today.d);
    const pickYear = (m, d) => {
        const md = _diagMonthDayKey(m, d);
        return md > todayMD ? today.y - 1 : today.y;
    };
    if (preset === 'today') {
        _diagCutoffISO = _diagTodayISO();
    } else if (preset === 'prev_month_end') {
        const d = new Date(today.y, today.m - 1, 0);
        _diagCutoffISO = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    } else if (preset === 'apr15') {
        _diagCutoffISO = `${pickYear(4, 15)}-04-15`;
    } else if (preset === 'jun30') {
        _diagCutoffISO = `${pickYear(6, 30)}-06-30`;
    } else if (preset === 'sep30') {
        _diagCutoffISO = `${pickYear(9, 30)}-09-30`;
    }
    renderDiagnostico(true);
}

function _buildDiagClientsTabTotalHtml(r, tab) {
    if (!r) return '';
    let label = '';
    let cls = '';
    if (tab === 'recuperar') {
        const sum = r.toRecover.reduce((s, c) => s + (c.prevAmount || 0), 0);
        label = `Total: ${_diagEuro(sum)}`;
        cls = 'is-warn';
    } else if (tab === 'subidas') {
        const sum = r.topGains.reduce((s, c) => s + (c.diff || 0), 0);
        label = `Total: ${_diagSignedEuro(sum)}`;
        cls = 'is-up';
    } else if (tab === 'caidas') {
        const sum = r.topDrops.reduce((s, c) => s + (c.diff || 0), 0);
        label = `Total: ${_diagSignedEuro(sum)}`;
        cls = 'is-down';
    } else {
        const sum = r.newClientsList.reduce((s, c) => s + (c.amount || 0), 0);
        label = `Total: ${_diagEuro(sum)}`;
        cls = 'is-up';
    }
    return `<span class="diag-clients-total-pill ${cls}">${label}</span>`;
}

function setDiagClientTab(tab) {
    _diagActiveClientTab = tab;
    const container = document.getElementById('diagClientsTabBody');
    if (container && _diagLastReport) {
        container.innerHTML = _buildDiagClientsListHtml(_diagLastReport, tab);
    }
    const totalEl = document.getElementById('diagClientsTabTotal');
    if (totalEl && _diagLastReport) {
        totalEl.outerHTML = _buildDiagClientsTabTotalHtml(_diagLastReport, tab).replace('<span ', '<span id="diagClientsTabTotal" ');
    }
    document.querySelectorAll('.diag-tab-btn').forEach(btn => {
        btn.classList.toggle('is-active', btn.dataset.tab === tab);
    });
}

function openDiagClientByCode(code) {
    if (!code) return;
    if (typeof window.openClientDetailModal === 'function') {
        window.openClientDetailModal(String(code));
    } else if (typeof openClientDetailModal === 'function') {
        openClientDetailModal(String(code));
    }
}

function _buildDiagMonthDetailHtml(r, idx) {
    if (!r || !r.monthlyBars || r.monthlyBars.length === 0) return '';
    const safeIdx = (idx !== null && idx >= 0 && idx < r.monthlyBars.length)
        ? idx
        : r.monthlyBars.length - 1;
    const mb = r.monthlyBars[safeIdx];
    const diff = mb.cur - mb.prev;
    const pct = _diagPct(mb.cur, mb.prev);
    const cls = _diagTrendClass(pct);
    const fullName = mb.fullLabel.charAt(0).toUpperCase() + mb.fullLabel.slice(1);
    return `
        <div class="diag-month-detail-head">
            <span class="diag-md-title">${fullName}</span>
            <span class="diag-md-badge ${cls}">${r.hasPrev && mb.prev > 0 ? `${_diagSignedEuro(diff)} (${_diagFmtPct(pct)})` : (mb.cur > 0 ? 'Sin dato previo' : '0 €')}</span>
        </div>
        <div class="diag-month-detail-grid">
            <div><span class="dot-cur"></span>${r.targetYear}: <strong>${_diagEuro(mb.cur)}</strong></div>
            <div><span class="dot-prev"></span>${r.prevYear}: <strong>${_diagEuro(mb.prev)}</strong></div>
        </div>
    `;
}

function _buildDiagMonthTableHtml(r) {
    if (!r || !r.monthlyBars || r.monthlyBars.length === 0) return '';
    return `
        <div class="diag-month-table">
            <div class="diag-mt-row is-head">
                <span>Mes</span>
                <span>${r.prevYear}</span>
                <span>${r.targetYear}</span>
                <span>Dif.</span>
            </div>
            ${r.monthlyBars.map(mb => {
                const diff = mb.cur - mb.prev;
                const pct = _diagPct(mb.cur, mb.prev);
                const cls = _diagTrendClass(pct);
                return `
                    <div class="diag-mt-row">
                        <span class="diag-mt-m">${mb.label}</span>
                        <span>${_diagEuro(mb.prev)}</span>
                        <strong>${_diagEuro(mb.cur)}</strong>
                        <span class="diag-mt-pct ${cls}">${mb.prev > 0 ? _diagFmtPct(pct) : (mb.cur > 0 ? 'Nuevo' : '—')}</span>
                    </div>
                `;
            }).join('')}
        </div>
    `;
}

function selectDiagMonth(monthIdx) {
    if (!_diagLastReport) return;
    _diagSelectedMonthIdx = monthIdx;
    document.querySelectorAll('.diag-month-col').forEach(el => {
        el.classList.toggle('is-selected', Number(el.dataset.midx) === monthIdx);
    });
    const detailEl = document.getElementById('diagMonthDetailBox');
    if (detailEl) detailEl.innerHTML = _buildDiagMonthDetailHtml(_diagLastReport, monthIdx);
}

function toggleDiagMonthTable() {
    _diagShowMonthTable = !_diagShowMonthTable;
    const wrap = document.getElementById('diagMonthTableWrap');
    const btn = document.getElementById('diagMonthTableBtn');
    if (wrap && _diagLastReport) {
        wrap.innerHTML = _diagShowMonthTable ? _buildDiagMonthTableHtml(_diagLastReport) : '';
    }
    if (btn) {
        btn.textContent = _diagShowMonthTable ? 'Ocultar tabla de meses' : 'Ver tabla con todos los meses';
    }
}

async function shareDiagnosticoReport() {
    const r = _diagLastReport;
    if (!r) return;
    const stripTags = (s) => String(s || '').replace(/<[^>]+>/g, '');
    const lines = [
        `📊 CÓMO VOY ${r.targetYear}`,
        `Periodo: 01/01/${r.targetYear} → ${r.cutoffFullStr}`,
        `Estado: ${r.statusLabel}`,
        '',
        `• Ventas acumuladas: ${_diagEuro(r.curYTD)}` + (r.hasPrev ? ` (${_diagSignedEuro(r.diffYTD)} / ${_diagFmtPct(r.pctYTD)} vs ${r.prevYear})` : ''),
        `• Proyección cierre: ${_diagEuro(r.projectedAnnual)}` + (r.activeGoal > 0 ? ` (Meta ${r.activeGoalLabel}: ${_diagEuro(r.activeGoal)})` : ''),
        `• Clientes con compra: ${r.curClientsCount} | Nuevos: ${r.newClientsList.length} | Pedidos: ${r.curOrdersCount} | Importe medio: ${_diagEuro(r.curTicket)}`,
        '',
        'POR ZONAS:'
    ];
    r.zonesReport.forEach(z => {
        lines.push(`• ${z.label}: ${_diagEuro(z.amount)}` + (z.prevAmount > 0 ? ` (${_diagFmtPct(z.pct)}, ${_diagSignedEuro(z.diff)})` : ''));
    });
    if (r.wins && r.wins.length > 0) {
        lines.push('');
        lines.push('QUÉ VA MUY BIEN:');
        r.wins.slice(0, 3).forEach(w => lines.push(`• ${stripTags(w)}`));
    }
    if (r.actions && r.actions.length > 0) {
        lines.push('');
        lines.push('DÓNDE MEJORAR:');
        r.actions.slice(0, 3).forEach(a => lines.push(`• ${stripTags(a)}`));
    }
    if (r.toRecover.length > 0) {
        lines.push('');
        lines.push(`CLIENTES POR RECUPERAR (Top 5 de ${r.toRecover.length}):`);
        r.toRecover.slice(0, 5).forEach(c => {
            lines.push(`• ${c.name} (${c.prov}) — ${_diagEuro(c.prevAmount)} en ${r.prevYear}`);
        });
    }
    const text = lines.join('\n');

    try {
        const shareTitle = `Cómo voy ${r.targetYear}`;
        if (navigator.share) {
            await navigator.share({ title: shareTitle, text });
            return;
        }
    } catch (_) {
        // Si cancela o no está disponible, copiamos al portapapeles
    }

    try {
        await navigator.clipboard.writeText(text);
        if (typeof window.showToast === 'function') window.showToast('Informe copiado al portapapeles');
        else alert('Informe copiado al portapapeles');
    } catch (_) {
        alert(text);
    }
}

// ─── HTML BUILDERS ─────────────────────────────────────────
function _buildDiagClientsListHtml(r, tab) {
    let list = [];
    let emptyText = 'No hay clientes en esta categoría para este periodo.';
    if (tab === 'recuperar') {
        list = r.toRecover;
        emptyText = '¡Genial! Todos los clientes del año pasado ya han pedido en este periodo.';
    } else if (tab === 'subidas') {
        list = r.topGains;
    } else if (tab === 'caidas') {
        list = r.topDrops;
    } else if (tab === 'nuevos') {
        list = r.newClientsList;
    }

    if (list.length === 0) {
        return `<div class="diag-empty-box">${emptyText}</div>`;
    }

    const cleanupNoteHtml = tab === 'recuperar' ? `
        <div class="diag-cleanup-note-row">
            <span>${r.excludedClosedCount > 0
                ? `${r.excludedClosedCount} ${r.excludedClosedCount === 1 ? 'baja excluida' : 'bajas excluidas'} (${_diagEuro(r.excludedClosedAmount)})`
                : '¿Alguno cerró o se jubiló?'}</span>
            <button type="button" class="diag-cleanup-mini-btn" onclick="if(typeof window.openClientCleanupModal==='function') window.openClientCleanupModal();">
                <span class="material-icons-round">cleaning_services</span>
                <span>Limpieza</span>
            </button>
        </div>
    ` : '';

    return cleanupNoteHtml + list.map(c => {
        const clickable = Boolean(c.code);
        const tag = clickable ? 'button type="button"' : 'div';
        const closeTag = clickable ? 'button' : 'div';
        const onclickAttr = clickable ? ` onclick="openDiagClientByCode('${_diagEsc(c.code)}')"` : '';
        const provLabel = typeof c.prov === 'string' && c.prov ? _diagZoneLabel(c.prov) : '';

        let rightTop = '';
        let rightSub = '';
        let amountClass = '';

        if (tab === 'recuperar') {
            rightTop = _diagEuro(c.prevAmount);
            rightSub = `${c.prevOrders} ped. en ${r.prevYear}`;
            amountClass = 'is-warn';
        } else if (tab === 'subidas') {
            rightTop = _diagSignedEuro(c.diff);
            rightSub = `${_diagEuro(c.curAmount)} vs ${_diagEuro(c.prevAmount)}`;
            amountClass = 'is-up';
        } else if (tab === 'caidas') {
            rightTop = _diagSignedEuro(c.diff);
            rightSub = `${_diagEuro(c.curAmount)} vs ${_diagEuro(c.prevAmount)}`;
            amountClass = 'is-down';
        } else {
            rightTop = _diagEuro(c.amount);
            rightSub = `${c.orders} ped.`;
            amountClass = 'is-up';
        }

        return `
            <${tag} class="diag-client-row ${clickable ? 'is-clickable' : ''}"${onclickAttr}>
                <div class="diag-client-info">
                    <div class="diag-client-name">${_diagEsc(c.name)}</div>
                    <div class="diag-client-sub">${_diagEsc(provLabel)}${c.code ? ` · ${_diagEsc(c.code)}` : ''}</div>
                </div>
                <div class="diag-client-right">
                    <div class="diag-client-val ${amountClass}">${rightTop}</div>
                    <div class="diag-client-meta">${rightSub}</div>
                </div>
                ${clickable ? '<span class="material-icons-round diag-client-chev">chevron_right</span>' : ''}
            </${closeTag}>
        `;
    }).join('');
}

// ─── RENDER PRINCIPAL DE LA VISTA ──────────────────────────
async function renderDiagnostico(isBack = false) {
    if (typeof updateHistoryState === 'function') updateHistoryState('diagnostico', isBack);
    if (!_diagCutoffISO) _diagCutoffISO = _diagTodayISO();

    const app = document.getElementById('app');
    const shareBtn = `
        <button type="button" class="diag-header-action" onclick="shareDiagnosticoReport()" title="Copiar o compartir informe">
            <span class="material-icons-round">share</span>
        </button>
    `;
    const headerHtml = getCommonHeaderHtml('Cómo voy', {
        showBack: true,
        backFn: 'renderTotales(true)',
        extraAction: shareBtn
    });

    const r = await _computeDiagnosticoReport(_diagCutoffISO);
    _diagLastReport = r;
    if (_diagSelectedMonthIdx === null || _diagSelectedMonthIdx >= r.monthlyBars.length) {
        _diagSelectedMonthIdx = Math.max(0, r.monthlyBars.length - 1);
    }

    // Escalas para barras históricas y mensuales
    const maxHistVal = Math.max(1, ...r.historyBars.map(b => b.ytd));
    const maxMonthVal = Math.max(1, ...r.monthlyBars.map(b => Math.max(b.cur, b.prev)));

    const deltaHtml = (cur, prev, isEuro = false) => {
        if (!r.hasPrev) return '<span class="diag-mini-delta">—</span>';
        const d = cur - prev;
        if (Math.round(d) === 0) return '<span class="diag-mini-delta is-flat">0</span>';
        const cls = d > 0 ? 'is-up' : 'is-down';
        const txt = isEuro ? _diagSignedEuro(d) : `${d > 0 ? '+' : ''}${d}`;
        return `<span class="diag-mini-delta ${cls}">${txt}</span>`;
    };

    const html = `
        <main class="diag-main view-enter">
            <!-- Selector de fecha -->
            <section class="diag-card diag-date-card">
                <div class="diag-date-top">
                    <div>
                        <div class="diag-eyebrow">Periodo analizado</div>
                        <div class="diag-date-range">01/01/${r.targetYear} → ${r.cutoffFullStr}</div>
                    </div>
                    <input type="date" id="diagCutoffInput" class="diag-date-input"
                           value="${r.cutoffISO}"
                           onchange="setDiagCutoffDate(this.value)">
                </div>
                <div class="diag-presets-row">
                    <button type="button" class="diag-preset-btn" onclick="setDiagQuickPreset('today')">Hoy</button>
                    <button type="button" class="diag-preset-btn" onclick="setDiagQuickPreset('prev_month_end')">${_diagParseLocalYMD(_diagTodayISO()).m === 1 ? `Cierre ${_diagParseLocalYMD(_diagTodayISO()).y - 1}` : 'Mes ant.'}</button>
                    <button type="button" class="diag-preset-btn" onclick="setDiagQuickPreset('apr15')">15 Abr</button>
                    <button type="button" class="diag-preset-btn" onclick="setDiagQuickPreset('jun30')">30 Jun</button>
                    <button type="button" class="diag-preset-btn" onclick="setDiagQuickPreset('sep30')">30 Sep</button>
                </div>
            </section>

            <!-- Hero semáforo -->
            <section class="diag-hero ${r.statusTone}">
                <div class="diag-hero-top">
                    <span class="diag-status-pill">
                        <span class="material-icons-round">${r.statusIcon}</span>
                        <span>${r.statusLabel}</span>
                    </span>
                    <span class="diag-hero-year">vs ${r.prevYear}</span>
                </div>

                <div class="diag-hero-amount">${_diagEuro(r.curYTD)}</div>

                <div class="diag-hero-sub">
                    ${r.hasPrev
                        ? `<strong>${_diagSignedEuro(r.diffYTD)}</strong> (${_diagFmtPct(r.pctYTD)}) frente a ${_diagEuro(r.prevYTD)} hasta el ${r.cutoffLabel} de ${r.prevYear}`
                        : `Primer año con detalle hasta el ${r.cutoffLabel} (sin comparativa previa)`
                    }
                </div>

                <div class="diag-hero-kpis">
                    <div class="diag-hero-kpi">
                        <span class="diag-hk-lbl">${r.isFullYearEnd ? 'Cierre año' : 'Proyección cierre'}</span>
                        <span class="diag-hk-val">${_diagEuro(r.projectedAnnual)}</span>
                    </div>
                    <div class="diag-hero-kpi">
                        <span class="diag-hk-lbl">${r.activeGoal > 0 ? `Meta ${r.activeGoalLabel}` : 'Media histórica'}</span>
                        <span class="diag-hk-val">${r.activeGoal > 0 ? _diagEuro(r.activeGoal) : _diagEuro(r.avgHistYTD)}</span>
                    </div>
                    <div class="diag-hero-kpi">
                        <span class="diag-hk-lbl">Pedidos</span>
                        <span class="diag-hk-val">${r.curOrdersCount.toLocaleString('de-DE')}</span>
                    </div>
                </div>
            </section>

            <!-- Lo bueno / Dónde mejorar -->
            <section class="diag-card">
                <div class="diag-section-head">
                    <span class="material-icons-round is-green">verified</span>
                    <h3>Qué va muy bien</h3>
                </div>
                <ul class="diag-bullet-list is-good">
                    ${r.wins.map(w => `<li>${w}</li>`).join('')}
                </ul>

                <div class="diag-divider"></div>

                <div class="diag-section-head">
                    <span class="material-icons-round is-amber">bolt</span>
                    <h3>Dónde puedes mejorar</h3>
                </div>
                <ul class="diag-bullet-list is-warn">
                    ${r.actions.map(a => `<li>${a}</li>`).join('')}
                </ul>
            </section>

            <!-- Comparativa histórica misma fecha -->
            <section class="diag-card">
                <div class="diag-section-head">
                    <span class="material-icons-round is-blue">leaderboard</span>
                    <h3>Misma fecha en cada año <small>(hasta ${r.cutoffLabel})</small></h3>
                </div>
                <div class="diag-hist-bars">
                    ${r.historyBars.map(b => {
                        const width = Math.max(4, (b.ytd / maxHistVal) * 100).toFixed(1);
                        return `
                            <div class="diag-hist-row ${b.isCurrent ? 'is-current' : ''}">
                                <span class="diag-hist-yr">${b.year}</span>
                                <div class="diag-hist-track">
                                    <div class="diag-hist-fill" style="width:${width}%"></div>
                                </div>
                                <div class="diag-hist-right">
                                    <span class="diag-hist-val">${_diagEuro(b.ytd)}</span>
                                    <span class="diag-hist-pct ${_diagTrendClass(b.pctVsPrev)}">${b.pctVsPrev !== null ? _diagFmtPct(b.pctVsPrev) : '—'}</span>
                                </div>
                            </div>
                        `;
                    }).join('')}
                </div>
                ${r.histYearsCount > 0 ? `<div class="diag-footnote">Media histórica (${r.histYearsCount} años) hasta el ${r.cutoffLabel}: <strong>${_diagEuro(r.avgHistYTD)}</strong>${r.avgShare ? ` · supone aprox. el <strong>${(r.avgShare * 100).toFixed(1).replace('.', ',')}%</strong> del año` : ''}.</div>` : ''}
            </section>

            <!-- Diagnóstico por zonas -->
            <section class="diag-section-title-row">
                <h3>Análisis por zonas</h3>
                <span>vs ${r.prevYear}</span>
            </section>
            <div class="diag-zones-stack">
                ${r.zonesReport.map(z => {
                    const barW = Math.max(z.amount > 0 ? 4 : 0, Math.min(100, z.share)).toFixed(1);
                    const pctCls = _diagTrendClass(z.pct);
                    return `
                        <article class="diag-zone-card is-${z.tone}">
                            <div class="diag-zone-head">
                                <div>
                                    <span class="diag-zone-name">${z.label}</span>
                                    <span class="diag-zone-share">${z.share.toFixed(1).replace('.', ',')}% del total</span>
                                </div>
                                <div class="diag-zone-badge ${pctCls}">
                                    ${z.prevAmount > 0 ? _diagFmtPct(z.pct) : 'Nuevo'}
                                </div>
                            </div>
                            <div class="diag-zone-money-row">
                                <span class="diag-zone-amount">${_diagEuro(z.amount)}</span>
                                <span class="diag-zone-diff ${pctCls}">${z.prevAmount > 0 ? _diagSignedEuro(z.diff) : ''}</span>
                            </div>
                            <div class="diag-zone-track">
                                <div class="diag-zone-fill" style="width:${barW}%"></div>
                            </div>
                            <div class="diag-zone-minis">
                                <div><span>Clientes</span><strong>${z.clients}</strong> ${deltaHtml(z.clients, z.prevClients)}</div>
                                <div><span>Pedidos</span><strong>${z.orders}</strong> ${deltaHtml(z.orders, z.prevOrders)}</div>
                                <div><span>Importe</span><strong>${_diagEuro(z.ticket)}</strong> ${deltaHtml(z.ticket, z.prevTicket, true)}</div>
                            </div>
                            <p class="diag-zone-reason">${z.reason}</p>
                        </article>
                    `;
                }).join('')}
            </div>

            <!-- Evolución mes a mes -->
            <section class="diag-card">
                <div class="diag-section-head">
                    <span class="material-icons-round is-blue">bar_chart</span>
                    <h3>Mes a mes <small>(${r.targetYear} vs ${r.prevYear})</small></h3>
                </div>
                <div class="diag-month-legend">
                    <span><i class="dot-cur"></i>${r.targetYear}</span>
                    <span><i class="dot-prev"></i>${r.prevYear}</span>
                    <span class="diag-month-hint">Toca un mes para ver cifra</span>
                </div>
                <div class="diag-months-chart" style="grid-template-columns: repeat(${Math.max(1, r.monthlyBars.length)}, minmax(0, 1fr));">
                    ${r.monthlyBars.map(mb => {
                        const hCur = Math.max(mb.cur > 0 ? 4 : 0, (mb.cur / maxMonthVal) * 100).toFixed(1);
                        const hPrev = Math.max(mb.prev > 0 ? 4 : 0, (mb.prev / maxMonthVal) * 100).toFixed(1);
                        const isSel = mb.monthIdx === _diagSelectedMonthIdx;
                        const shortCur = mb.cur >= 1000 ? `${Math.round(mb.cur / 1000)}k` : (mb.cur > 0 ? `${Math.round(mb.cur)}` : '');
                        return `
                            <button type="button" class="diag-month-col ${isSel ? 'is-selected' : ''}" data-midx="${mb.monthIdx}" onclick="selectDiagMonth(${mb.monthIdx})">
                                <span class="diag-month-topval">${shortCur}</span>
                                <div class="diag-month-bars">
                                    <div class="diag-mbar is-prev" style="height:${hPrev}%"></div>
                                    <div class="diag-mbar is-cur" style="height:${hCur}%"></div>
                                </div>
                                <span class="diag-month-lbl">${mb.label}</span>
                            </button>
                        `;
                    }).join('')}
                </div>
                <div id="diagMonthDetailBox" class="diag-month-detail-box">
                    ${_buildDiagMonthDetailHtml(r, _diagSelectedMonthIdx)}
                </div>
                <button type="button" id="diagMonthTableBtn" class="diag-month-table-toggle" onclick="toggleDiagMonthTable()">
                    ${_diagShowMonthTable ? 'Ocultar tabla de meses' : 'Ver tabla con todos los meses'}
                </button>
                <div id="diagMonthTableWrap">${_diagShowMonthTable ? _buildDiagMonthTableHtml(r) : ''}</div>
            </section>

            <!-- Salud comercial -->
            <section class="diag-card">
                <div class="diag-section-head">
                    <span class="material-icons-round is-purple">health_and_safety</span>
                    <h3>Salud comercial</h3>
                </div>
                <div class="diag-health-grid">
                    <div class="diag-health-tile">
                        <span class="diag-ht-lbl">Clientes con compra</span>
                        <span class="diag-ht-val">${r.curClientsCount}</span>
                        <span class="diag-ht-sub">vs ${r.prevClientsCount} ${deltaHtml(r.curClientsCount, r.prevClientsCount)}</span>
                    </div>
                    <div class="diag-health-tile">
                        <span class="diag-ht-lbl">Clientes nuevos</span>
                        <span class="diag-ht-val">${r.newClientsList.length}</span>
                        <span class="diag-ht-sub">vs ${r.prevNewClientsCount} ${deltaHtml(r.newClientsList.length, r.prevNewClientsCount)}</span>
                    </div>
                    <div class="diag-health-tile">
                        <span class="diag-ht-lbl">Total pedidos</span>
                        <span class="diag-ht-val">${r.curOrdersCount}</span>
                        <span class="diag-ht-sub">vs ${r.prevOrdersCount} ${deltaHtml(r.curOrdersCount, r.prevOrdersCount)}</span>
                    </div>
                    <div class="diag-health-tile">
                        <span class="diag-ht-lbl">Importe medio</span>
                        <span class="diag-ht-val">${_diagEuro(r.curTicket)}</span>
                        <span class="diag-ht-sub">vs ${_diagEuro(r.prevTicket)} ${deltaHtml(r.curTicket, r.prevTicket, true)}</span>
                    </div>
                </div>
            </section>

            <!-- Clientes clave con pestañas -->
            <section class="diag-card">
                <div class="diag-section-head diag-clients-head-row">
                    <span class="material-icons-round is-blue">groups</span>
                    <h3>Clientes clave</h3>
                    ${_buildDiagClientsTabTotalHtml(r, _diagActiveClientTab).replace('<span ', '<span id="diagClientsTabTotal" ')}
                </div>
                <div class="diag-tabs-row" role="tablist">
                    <button type="button" class="diag-tab-btn ${_diagActiveClientTab === 'recuperar' ? 'is-active' : ''}" data-tab="recuperar" onclick="setDiagClientTab('recuperar')">Recuperar (${r.toRecover.length})</button>
                    <button type="button" class="diag-tab-btn ${_diagActiveClientTab === 'subidas' ? 'is-active' : ''}" data-tab="subidas" onclick="setDiagClientTab('subidas')">Subidas (${r.topGains.length})</button>
                    <button type="button" class="diag-tab-btn ${_diagActiveClientTab === 'caidas' ? 'is-active' : ''}" data-tab="caidas" onclick="setDiagClientTab('caidas')">Caídas (${r.topDrops.length})</button>
                    <button type="button" class="diag-tab-btn ${_diagActiveClientTab === 'nuevos' ? 'is-active' : ''}" data-tab="nuevos" onclick="setDiagClientTab('nuevos')">Nuevos (${r.newClientsList.length})</button>
                </div>
                <div id="diagClientsTabBody" class="diag-clients-list">
                    ${_buildDiagClientsListHtml(r, _diagActiveClientTab)}
                </div>
            </section>

            <!-- Botón compartir -->
            <button type="button" class="diag-share-btn" onclick="shareDiagnosticoReport()">
                <span class="material-icons-round">share</span>
                <span>Copiar / compartir resumen del informe</span>
            </button>
        </main>
    `;

    app.innerHTML = headerHtml + html + renderBottomNav('totales');
    app.scrollTop = 0;
}

window.renderDiagnostico = renderDiagnostico;
window.setDiagCutoffDate = setDiagCutoffDate;
window.setDiagQuickPreset = setDiagQuickPreset;
window.setDiagClientTab = setDiagClientTab;
window.selectDiagMonth = selectDiagMonth;
window.toggleDiagMonthTable = toggleDiagMonthTable;
window.openDiagClientByCode = openDiagClientByCode;
window.shareDiagnosticoReport = shareDiagnosticoReport;
