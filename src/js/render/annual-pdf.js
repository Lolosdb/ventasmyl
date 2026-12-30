/**
 * annual-pdf.js — Generador de Informe Ejecutivo Anual en PDF (A4 Multipágina)
 *
 * Genera un PDF binario real (jsPDF) 100% en local a partir de TODOS los datos
 * almacenados en IndexedDB (pedidos desde el primer año registrado, clientes,
 * facturación real, objetivos 3%/4%/5%, comisiones, visitas y posibles clientes).
 *
 * Incluye:
 *  - Portada ejecutiva con KPIs globales, semáforo del año, objetivos y comisiones.
 *  - Gráfico vectorial de evolución histórica multi-año (p. ej. 2023–2026).
 *  - Diagnóstico completo: LO QUE HA IDO BIEN, REGULAR, MAL y QUÉ MEJORAR.
 *  - Gráfico doble y tabla mes a mes (Ene–Dic) con mejor y peor mes.
 *  - Desglose por comunidad (Asturias, Cantabria, León, Galicia) con motivo real.
 *  - Top 15 clientes del año y resumen de cartera de Posibles Clientes.
 *  - Mayores subidas, mayores caídas, clientes perdidos a recuperar (con teléfono)
 *    y clientes nuevos captados en el año.
 */

const PDF_MONTH_SHORT = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];
const PDF_MONTH_FULL = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];
const PDF_ZONES = ['ASTURIAS', 'CANTABRIA', 'LEÓN', 'GALICIA'];
const PDF_ZONE_COLORS = {
    'ASTURIAS': [37, 99, 235],
    'CANTABRIA': [239, 68, 68],
    'LEÓN': [147, 51, 234],
    'GALICIA': [8, 145, 178]
};

function _pdfTxt(val) {
    return String(val ?? '')
        .replace(/[\u2018\u2019]/g, "'")
        .replace(/[\u201C\u201D]/g, '"')
        .replace(/[\u2013\u2014]/g, '-')
        .replace(/\u2192/g, '->')
        .replace(/\u2265/g, '>=')
        .replace(/\u2264/g, '<=')
        .replace(/\u00B7/g, '|')
        .replace(/\u2026/g, '...')
        .replace(/[^\x20-\x7E\xA0-\xFF\u20AC]/g, '')
        .replace(/\s+/g, ' ')
        .trim();
}

function _pdfEur(val) {
    const n = Math.round(Number(val) || 0);
    return n.toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.') + ' €';
}

function _pdfSignedEur(val) {
    const n = Math.round(Number(val) || 0);
    if (n === 0) return '0 €';
    const abs = Math.abs(n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.');
    return (n > 0 ? '+' : '-') + abs + ' €';
}

function _pdfPct(curr, prev) {
    if (!prev || prev <= 0) return curr > 0 ? null : 0;
    return ((curr - prev) / prev) * 100;
}

function _pdfFmtPct(pct) {
    if (pct === null || pct === undefined || !Number.isFinite(pct)) return 'Nuevo';
    const r = Math.abs(pct) < 0.05 ? 0 : pct;
    return (r > 0 ? '+' : '') + r.toFixed(1).replace('.', ',') + '%';
}

function _pdfParseDate(raw) {
    if (!raw) return null;
    if (raw instanceof Date) {
        if (Number.isNaN(raw.getTime())) return null;
        return { y: raw.getFullYear(), m: raw.getMonth() + 1, d: raw.getDate() };
    }
    const s = String(raw).trim();
    let m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (m) return { y: parseInt(m[1], 10), m: parseInt(m[2], 10), d: parseInt(m[3], 10) };
    m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/);
    if (m) return { y: parseInt(m[3], 10), m: parseInt(m[2], 10), d: parseInt(m[1], 10) };
    const dt = new Date(s);
    if (Number.isNaN(dt.getTime())) return null;
    return { y: dt.getFullYear(), m: dt.getMonth() + 1, d: dt.getDate() };
}

function _pdfNorm(str) {
    return String(str || '')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toUpperCase()
        .replace(/[^A-Z0-9]+/g, ' ')
        .trim();
}

function _pdfResolveZone(client, order) {
    const raw = _pdfNorm((client && client.province) || (order && order.sourceProvince) || '');
    if (raw.includes('ASTUR') || raw.includes('OVIEDO') || raw.includes('GIJON')) return 'ASTURIAS';
    if (raw.includes('CANTAB') || raw.includes('SANTANDER')) return 'CANTABRIA';
    if (raw.includes('LEON') || raw.includes('PALENC') || raw.includes('ZAMOR')) return 'LEÓN';
    if (raw.includes('GALIC') || raw.includes('LUGO') || raw.includes('CORUN') || raw.includes('OURENS') || raw.includes('ORENS') || raw.includes('PONTEVED')) return 'GALICIA';
    return 'OTRAS';
}

function _pdfIsPlaceholderOrClosed(client, order, rawShop) {
    const s = _pdfNorm(rawShop);
    if (s.includes('CLIENTE ERROR') || s.includes('ERROR CLIENTE')) return true;
    const cName = _pdfNorm(client && client.name);
    if (cName.includes('CERRAD') || cName.includes('BAJA')) return true;
    const comm = _pdfNorm(order && (order.comments || order['Comentarios']));
    if (comm.includes('CIERRA') || comm.includes('CERRAD')) return true;
    return false;
}

async function _collectAnnualReportData(targetYear) {
    const [orders, clients, invoiceHistory, goals, prospects] = await Promise.all([
        dataManager.getOrders(),
        dataManager.getClients(),
        typeof dataManager.getInvoiceHistory === 'function' ? dataManager.getInvoiceHistory() : Promise.resolve({}),
        typeof dataManager.getDetailedGoals === 'function' ? dataManager.getDetailedGoals(targetYear) : Promise.resolve(null),
        typeof dataManager.getProspects === 'function' ? dataManager.getProspects().catch(() => []) : Promise.resolve([])
    ]);

    const prevYear = targetYear - 1;
    const lookup = dataManager.buildClientLookup(clients || []);
    const firstYearByClient = new Map();
    const yearMap = new Map();

    const ensureYear = (y) => {
        if (!yearMap.has(y)) {
            const zMap = new Map();
            PDF_ZONES.forEach(z => zMap.set(z, { amount: 0, orders: 0, clients: new Set() }));
            zMap.set('OTRAS', { amount: 0, orders: 0, clients: new Set() });
            yearMap.set(y, {
                year: y,
                total: 0,
                orders: 0,
                months: Array(12).fill(0),
                monthOrders: Array(12).fill(0),
                clients: new Map(),
                zones: zMap
            });
        }
        return yearMap.get(y);
    };

    const newMarkedKeys = new Set();

    (orders || []).forEach(o => {
        const amt = parseFloat(o && o.amount !== undefined ? o.amount : o && o['Importe']) || 0;
        if (amt <= 0) return;
        const p = _pdfParseDate(o.dateISO || o.date);
        if (!p || !p.y || p.y < 2000 || p.y > targetYear) return;

        const c = dataManager.resolveClientForOrder(o, lookup);
        const rawShop = (c && c.name) || o.shop || o['Cliente'] || 'Sin nombre';
        const code = c ? String(c.code || '').trim() : (o.clientCode ? String(o.clientCode).trim() : '');
        const key = code ? `code_${code}` : `shop_${_pdfNorm(rawShop)}`;
        const zone = _pdfResolveZone(c, o);
        const loc = (c && c.location) ? String(c.location).trim() : '';
        const phone = (c && (c.phone || c.phone2)) ? String(c.phone || c.phone2).trim() : '';
        const isClosed = _pdfIsPlaceholderOrClosed(c, o, rawShop);

        const prevFirst = firstYearByClient.get(key);
        if (prevFirst === undefined || p.y < prevFirst) firstYearByClient.set(key, p.y);

        if (p.y === targetYear && (o.persistedIsNewClient || o['Nuevo Cliente?'] === 'SI')) {
            newMarkedKeys.add(key);
        }

        const yd = ensureYear(p.y);
        yd.total += amt;
        yd.orders += 1;
        yd.months[p.m - 1] += amt;
        yd.monthOrders[p.m - 1] += 1;

        const zObj = yd.zones.get(zone) || yd.zones.get('OTRAS');
        zObj.amount += amt;
        zObj.orders += 1;
        zObj.clients.add(key);

        if (!yd.clients.has(key)) {
            yd.clients.set(key, {
                key,
                code,
                name: rawShop,
                loc,
                zone,
                phone,
                amount: 0,
                orders: 0,
                firstDate: `${String(p.d).padStart(2, '0')}/${String(p.m).padStart(2, '0')}/${p.y}`,
                isClosed
            });
        }
        const cRec = yd.clients.get(key);
        cRec.amount += amt;
        cRec.orders += 1;
    });

    const cur = ensureYear(targetYear);
    const prev = yearMap.get(prevYear) || null;
    const allYearsAsc = Array.from(yearMap.keys()).filter(y => yearMap.get(y).orders > 0).sort((a, b) => a - b);
    const priorYears = allYearsAsc.filter(y => y < targetYear);

    const historyYears = allYearsAsc.map((y, idx) => {
        const yd = yearMap.get(y);
        const pYd = idx > 0 ? yearMap.get(allYearsAsc[idx - 1]) : null;
        return {
            year: y,
            total: yd.total,
            orders: yd.orders,
            clients: yd.clients.size,
            ticket: yd.orders > 0 ? yd.total / yd.orders : 0,
            pctYoY: pYd ? _pdfPct(yd.total, pYd.total) : null
        };
    });

    // Facturación real, objetivos y comisiones
    const curInvoices = Array.isArray(invoiceHistory && invoiceHistory[targetYear])
        ? invoiceHistory[targetYear].map(v => parseFloat(v) || 0)
        : Array(12).fill(0);
    const prevInvoices = Array.isArray(invoiceHistory && invoiceHistory[prevYear])
        ? invoiceHistory[prevYear].map(v => parseFloat(v) || 0)
        : Array(12).fill(0);
    const totalInvoiceCur = curInvoices.reduce((a, b) => a + b, 0);
    const totalInvoicePrev = prevInvoices.reduce((a, b) => a + b, 0);

    const g3Arr = (goals && Array.isArray(goals.data3)) ? goals.data3.map(v => parseFloat(v) || 0) : Array(12).fill(0);
    const g4Arr = (goals && Array.isArray(goals.data4)) ? goals.data4.map(v => parseFloat(v) || 0) : Array(12).fill(0);
    const g5Arr = (goals && Array.isArray(goals.data5)) ? goals.data5.map(v => parseFloat(v) || 0) : Array(12).fill(0);
    const goal3 = g3Arr.reduce((a, b) => a + b, 0);
    const goal4 = g4Arr.reduce((a, b) => a + b, 0);
    const goal5 = g5Arr.reduce((a, b) => a + b, 0);

    const monthComm = Array(12).fill(0);
    const monthCommPct = Array(12).fill(0);
    for (let i = 0; i < 12; i++) {
        const inv = curInvoices[i] > 0 ? curInvoices[i] : cur.months[i];
        let pct = 0;
        if (g5Arr[i] > 0 && inv >= g5Arr[i]) pct = 5;
        else if (g4Arr[i] > 0 && inv >= g4Arr[i]) pct = 4;
        else if (g3Arr[i] > 0 && inv >= g3Arr[i]) pct = 3;
        monthCommPct[i] = pct;
        monthComm[i] = curInvoices[i] > 0 ? (curInvoices[i] * pct) / 100 : 0;
    }
    const totalCommission = monthComm.reduce((a, b) => a + b, 0);

    // Mes a mes
    const monthly = [];
    for (let i = 0; i < 12; i++) {
        const cAmt = cur.months[i];
        const pAmt = prev ? prev.months[i] : 0;
        const cOrd = cur.monthOrders[i];
        const avgHist = priorYears.length > 0
            ? priorYears.reduce((s, y) => s + (yearMap.get(y).months[i] || 0), 0) / priorYears.length
            : 0;
        monthly.push({
            idx: i,
            short: PDF_MONTH_SHORT[i],
            full: PDF_MONTH_FULL[i],
            cur: cAmt,
            prev: pAmt,
            diff: cAmt - pAmt,
            pct: _pdfPct(cAmt, pAmt),
            orders: cOrd,
            ticket: cOrd > 0 ? cAmt / cOrd : 0,
            avgHist,
            invoice: curInvoices[i],
            commPct: monthCommPct[i],
            comm: monthComm[i]
        });
    }
    const activeMonths = monthly.filter(m => m.cur > 0);
    const bestMonth = activeMonths.length ? [...activeMonths].sort((a, b) => b.cur - a.cur)[0] : null;
    const worstMonth = activeMonths.length ? [...activeMonths].sort((a, b) => a.cur - b.cur)[0] : null;

    // Zonas
    const zones = PDF_ZONES.map(zKey => {
        const cz = cur.zones.get(zKey);
        const pz = prev ? prev.zones.get(zKey) : { amount: 0, orders: 0, clients: new Set() };
        const cAmt = cz.amount;
        const pAmt = pz.amount;
        const cCli = cz.clients.size;
        const pCli = pz.clients.size;
        const cOrd = cz.orders;
        const pOrd = pz.orders;
        const cTkt = cOrd > 0 ? cAmt / cOrd : 0;
        const pTkt = pOrd > 0 ? pAmt / pOrd : 0;
        const diff = cAmt - pAmt;
        const pct = _pdfPct(cAmt, pAmt);
        const share = cur.total > 0 ? (cAmt / cur.total) * 100 : 0;

        let reason = 'Sin datos del año anterior.';
        if (pAmt > 0) {
            const parts = [];
            if (cCli !== pCli) parts.push(`${cCli - pCli > 0 ? '+' : ''}${cCli - pCli} cli`);
            if (cOrd !== pOrd) parts.push(`${cOrd - pOrd > 0 ? '+' : ''}${cOrd - pOrd} ped`);
            const tktPct = _pdfPct(cTkt, pTkt);
            if (tktPct !== null && Math.abs(tktPct) >= 3) parts.push(`ticket ${_pdfFmtPct(tktPct)}`);
            reason = parts.length ? parts.join(' | ') : 'Actividad estable';
        }
        return { key: zKey, amount: cAmt, prevAmount: pAmt, diff, pct, share, cCli, pCli, cOrd, pOrd, cTkt, pTkt, reason };
    });

    // Clientes: Top 15, Subidas, Caídas, Perdidos, Nuevos
    const allCurClients = Array.from(cur.clients.values()).filter(c => !c.isClosed);
    const topClients = [...allCurClients].sort((a, b) => b.amount - a.amount).slice(0, 15).map(c => {
        const pRec = prev ? prev.clients.get(c.key) : null;
        return { ...c, prevAmount: pRec ? pRec.amount : 0, pct: _pdfPct(c.amount, pRec ? pRec.amount : 0) };
    });

    const newClients = allCurClients
        .filter(c => firstYearByClient.get(c.key) === targetYear || newMarkedKeys.has(c.key))
        .sort((a, b) => b.amount - a.amount);
    const prevNewClientsCount = prev
        ? Array.from(prev.clients.values()).filter(c => !c.isClosed && firstYearByClient.get(c.key) === prevYear).length
        : 0;

    const gains = [];
    const drops = [];
    const mildDrops = [];
    const lostClients = [];

    if (prev) {
        const allKeys = new Set([...cur.clients.keys(), ...prev.clients.keys()]);
        allKeys.forEach(k => {
            const cRec = cur.clients.get(k);
            const pRec = prev.clients.get(k);
            const sample = cRec || pRec;
            if (!sample || sample.isClosed) return;
            const cAmt = cRec ? cRec.amount : 0;
            const pAmt = pRec ? pRec.amount : 0;
            const diff = cAmt - pAmt;
            const pct = _pdfPct(cAmt, pAmt);

            if (pAmt > 0 && cAmt === 0) {
                lostClients.push({ ...pRec, prevAmount: pAmt });
            } else if (pAmt > 0 && cAmt > 0) {
                if (diff > 50) gains.push({ ...cRec, prevAmount: pAmt, diff, pct });
                else if (diff < -50) {
                    drops.push({ ...cRec, prevAmount: pAmt, diff, pct });
                    if (pct !== null && pct <= -10 && pct > -28) mildDrops.push({ ...cRec, prevAmount: pAmt, diff, pct });
                }
            }
        });
    }
    gains.sort((a, b) => b.diff - a.diff);
    drops.sort((a, b) => a.diff - b.diff);
    lostClients.sort((a, b) => b.prevAmount - a.prevAmount);

    // Cartera de posibles clientes
    const prosList = Array.isArray(prospects) ? prospects : [];
    const prosByStatus = { nuevo: 0, visitado: 0, interesado: 0, descartado: 0 };
    const prosByZone = { ASTURIAS: 0, CANTABRIA: 0, 'LEÓN': 0, GALICIA: 0 };
    prosList.forEach(pr => {
        if (!pr) return;
        const st = String(pr.status || 'nuevo').toLowerCase();
        if (prosByStatus[st] !== undefined) prosByStatus[st]++;
        const r = _pdfNorm(pr.region || pr.province || '');
        if (r.includes('ASTUR')) prosByZone.ASTURIAS++;
        else if (r.includes('CANTAB')) prosByZone.CANTABRIA++;
        else if (r.includes('LEON')) prosByZone['LEÓN']++;
        else if (r.includes('GALIC')) prosByZone.GALICIA++;
    });

    // Diagnóstico semáforo (BIEN / REGULAR / MAL / QUÉ MEJORAR)
    const curOrders = cur.orders;
    const prevOrders = prev ? prev.orders : 0;
    const curTicket = curOrders > 0 ? cur.total / curOrders : 0;
    const prevTicket = prevOrders > 0 ? prev.total / prevOrders : 0;
    const diffTotal = cur.total - (prev ? prev.total : 0);
    const pctTotal = prev ? _pdfPct(cur.total, prev.total) : null;
    const tktPct = prev ? _pdfPct(curTicket, prevTicket) : null;
    const invRef = totalInvoiceCur > 0 ? totalInvoiceCur : cur.total;

    const well = [];
    const fair = [];
    const bad = [];
    const improve = [];

    // Global
    if (prev && pctTotal !== null) {
        if (pctTotal >= 3) {
            well.push(`Crecimiento anual en pedidos de ${_pdfSignedEur(diffTotal)} (${_pdfFmtPct(pctTotal)}) frente a ${prevYear}.`);
        } else if (pctTotal > -3) {
            fair.push(`Facturación en pedidos prácticamente plana frente a ${prevYear}: ${_pdfSignedEur(diffTotal)} (${_pdfFmtPct(pctTotal)}).`);
        } else {
            bad.push(`Caída anual en pedidos de ${_pdfSignedEur(diffTotal)} (${_pdfFmtPct(pctTotal)}) frente a ${prevYear}.`);
        }
    }

    // Objetivos
    if (goal5 > 0 && invRef >= goal5) {
        well.push(`Objetivo anual máximo (5%: ${_pdfEur(goal5)}) superado en ${_pdfSignedEur(invRef - goal5)}.`);
    } else if (goal4 > 0 && invRef >= goal4) {
        well.push(`Objetivo anual del 4% (${_pdfEur(goal4)}) superado.`);
        if (goal5 > 0) fair.push(`Faltaron ${_pdfEur(goal5 - invRef)} para alcanzar el tramo del 5% (${_pdfEur(goal5)}).`);
    } else if (goal3 > 0 && invRef >= goal3) {
        fair.push(`Objetivo mínimo del 3% (${_pdfEur(goal3)}) cumplido, pero sin llegar al 4% (${_pdfEur(goal4)}).`);
    } else if (goal3 > 0) {
        bad.push(`No se alcanzó el objetivo anual del 3% (${_pdfEur(goal3)}): faltaron ${_pdfEur(goal3 - invRef)}.`);
        improve.push(`Ajustar el plan de visitas de los meses fuertes para cubrir la brecha de ${_pdfEur(goal3 - invRef)}.`);
    }

    // Zonas
    zones.forEach(z => {
        if (z.prevAmount <= 0) return;
        if (z.pct >= 4) {
            well.push(`${z.key} creció ${_pdfSignedEur(z.diff)} (${_pdfFmtPct(z.pct)}): ${z.reason}.`);
        } else if (z.pct <= -4) {
            bad.push(`${z.key} cayó ${_pdfSignedEur(z.diff)} (${_pdfFmtPct(z.pct)}): ${z.reason}.`);
            improve.push(`Reforzar visitas presenciales en ${z.key} y recuperar clientes inactivos de la zona.`);
        } else {
            fair.push(`${z.key} se mantuvo estable (${_pdfSignedEur(z.diff)}, ${_pdfFmtPct(z.pct)}).`);
        }
    });

    // Ticket y pedidos
    if (prev && tktPct !== null) {
        if (tktPct >= 3) well.push(`El importe medio subió a ${_pdfEur(curTicket)} (${_pdfFmtPct(tktPct)} vs ${prevYear}).`);
        else if (tktPct <= -3) {
            bad.push(`El importe medio bajó a ${_pdfEur(curTicket)} (${_pdfFmtPct(tktPct)} vs ${prevYear}).`);
            improve.push(`Trabajar ampliación de surtido y mínimos de pedido para recuperar el ticket medio de ${_pdfEur(prevTicket)}.`);
        } else {
            fair.push(`El importe medio se mantuvo estable (${_pdfEur(curTicket)}, ${_pdfFmtPct(tktPct)}).`);
        }
    }

    // Clientes nuevos
    const newSum = newClients.reduce((s, c) => s + c.amount, 0);
    if (newClients.length > 0) {
        if (!prev || newClients.length >= prevNewClientsCount) {
            well.push(`Se captaron ${newClients.length} clientes nuevos (${_pdfEur(newSum)} en el año).`);
        } else {
            fair.push(`Menor captación de nuevos clientes: ${newClients.length} frente a ${prevNewClientsCount} en ${prevYear}.`);
            improve.push(`Aumentar la prospección mensual usando la pestaña Posibles Clientes (hay ${prosByStatus.nuevo + prosByStatus.visitado + prosByStatus.interesado} activos).`);
        }
    } else if (prev && prevNewClientsCount > 0) {
        bad.push(`Sin clientes nuevos registrados en ${targetYear} (en ${prevYear} fueron ${prevNewClientsCount}).`);
        improve.push(`Fijar un objetivo mínimo de prospección mensual en las zonas con menos densidad.`);
    }

    // Clientes perdidos y caídas
    if (lostClients.length > 0) {
        const lostTotal = lostClients.reduce((s, c) => s + c.prevAmount, 0);
        const top3LostNames = lostClients.slice(0, 3).map(c => c.name).join(', ');
        if (lostClients.length >= 10 || lostTotal >= 5000) {
            bad.push(`${lostClients.length} clientes de ${prevYear} no pidieron en ${targetYear} (${_pdfEur(lostTotal)} perdidos).`);
        } else {
            fair.push(`${lostClients.length} clientes de ${prevYear} no repitieron en ${targetYear} (${_pdfEur(lostTotal)}).`);
        }
        improve.push(`Llamar o visitar en enero a los mayores clientes perdidos: ${top3LostNames}.`);
    }

    if (mildDrops.length > 0) {
        fair.push(`${mildDrops.length} clientes tuvieron caídas moderadas (entre -10% y -28%).`);
    }

    if (gains.length > 0) {
        const topGain = gains[0];
        well.push(`Mayor subida individual: ${topGain.name} (${_pdfSignedEur(topGain.diff)}).`);
    }
    if (drops.length > 0) {
        const topDrop = drops[0];
        improve.push(`Revisar cuenta clave con mayor bajada: ${topDrop.name} (${_pdfSignedEur(topDrop.diff)}).`);
    }

    // Meses flojos
    if (bestMonth) well.push(`Mejor mes: ${bestMonth.full} (${_pdfEur(bestMonth.cur)}, ${bestMonth.orders} pedidos).`);
    if (worstMonth && activeMonths.length > 1) {
        fair.push(`Mes más flojo: ${worstMonth.full} (${_pdfEur(worstMonth.cur)}, ${worstMonth.orders} pedidos).`);
        improve.push(`Preparar con antelación la campaña de ${worstMonth.full} usando Previsión Mes en Ideas de Visita.`);
    }

    if (well.length === 0) well.push(`Año ${targetYear} registrado con ${_pdfEur(cur.total)} en ${curOrders} pedidos.`);
    if (fair.length === 0) fair.push('Sin indicadores en nivel intermedio a destacar.');
    if (bad.length === 0) bad.push('No se han detectado alertas graves en los indicadores anuales.');
    if (improve.length === 0) improve.push(`Mantener el ritmo de visitas y consolidar la base de clientes recurrentes en ${targetYear + 1}.`);

    // Valoración global
    let verdict = 'AÑO ESTABLE';
    let verdictColor = [2, 132, 199];
    if (pctTotal !== null && pctTotal >= 5 && (goal4 === 0 || invRef >= goal4)) {
        verdict = 'AÑO EXCELENTE';
        verdictColor = [22, 163, 74];
    } else if (pctTotal !== null && pctTotal >= 1) {
        verdict = 'AÑO POSITIVO';
        verdictColor = [22, 163, 74];
    } else if (pctTotal !== null && pctTotal <= -3) {
        verdict = 'AÑO A MEJORAR';
        verdictColor = [220, 38, 38];
    } else if (goal3 > 0 && invRef < goal3) {
        verdict = 'AÑO REGULAR';
        verdictColor = [217, 119, 6];
    }

    return {
        targetYear,
        prevYear,
        hasPrev: Boolean(prev && prev.total > 0),
        totalCur: cur.total,
        totalPrev: prev ? prev.total : 0,
        diffTotal,
        pctTotal,
        curOrders,
        prevOrders,
        curClients: cur.clients.size,
        prevClients: prev ? prev.clients.size : 0,
        curTicket,
        prevTicket,
        tktPct,
        totalInvoiceCur,
        totalInvoicePrev,
        goal3,
        goal4,
        goal5,
        totalCommission,
        historyYears,
        monthly,
        bestMonth,
        worstMonth,
        zones,
        topClients,
        newClients,
        prevNewClientsCount,
        gains,
        drops,
        lostClients,
        prospects: { total: prosList.length, byStatus: prosByStatus, byZone: prosByZone },
        well,
        fair,
        bad,
        improve,
        verdict,
        verdictColor
    };
}

function _drawAnnualPdfDocument(d) {
    const jsPDFCtor = (window.jspdf && window.jspdf.jsPDF) || window.jsPDF;
    if (!jsPDFCtor) throw new Error('La librería jsPDF no está disponible todavía.');

    const doc = new jsPDFCtor({ orientation: 'portrait', unit: 'mm', format: 'a4' });
    const PW = 210;
    const PH = 297;
    const M = 12;
    const CW = PW - M * 2;
    const todayStr = new Date().toLocaleDateString('es-ES');

    let y = 0;

    const addSectionTitle = (title, accent = [0, 158, 227]) => {
        if (y > PH - 26) { doc.addPage(); y = 16; }
        doc.setFillColor(...accent);
        doc.rect(M, y, 3, 5.5, 'F');
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(11);
        doc.setTextColor(15, 23, 42);
        doc.text(_pdfTxt(title), M + 5, y + 4.3);
        y += 8;
    };

    const ensureSpace = (needed) => {
        if (y + needed > PH - 16) {
            doc.addPage();
            y = 14;
            return true;
        }
        return false;
    };

    // ════════════════════════════════════════════════════════
    // PÁGINA 1 — PORTADA EJECUTIVA Y BALANCE GENERAL
    // ════════════════════════════════════════════════════════
    doc.setFillColor(0, 158, 227);
    doc.rect(0, 0, PW, 36, 'F');
    doc.setFillColor(2, 132, 199);
    doc.rect(0, 32, PW, 4, 'F');

    doc.setTextColor(255, 255, 255);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(19);
    doc.text(_pdfTxt(`INFORME ANUAL DE VENTAS - ${d.targetYear}`), M, 15);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9.5);
    const spanTxt = d.historyYears.length > 0
        ? `Rango historico analizado: ${d.historyYears[0].year}-${d.targetYear} | Ejercicio 01/01/${d.targetYear} - 31/12/${d.targetYear}`
        : `Ejercicio 01/01/${d.targetYear} - 31/12/${d.targetYear}`;
    doc.text(_pdfTxt(spanTxt), M, 22);
    doc.text(_pdfTxt(`App Ventas | Lolo Serantes | Generado el ${todayStr}`), M, 28);

    // Chip de valoración global
    doc.setFillColor(...d.verdictColor);
    doc.roundedRect(PW - M - 46, 10, 46, 12, 3, 3, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9.5);
    doc.setTextColor(255, 255, 255);
    doc.text(_pdfTxt(d.verdict), PW - M - 23, 17.5, { align: 'center' });

    y = 43;
    addSectionTitle('Resumen Ejecutivo de Indicadores');

    // Rejilla 3x2 de KPIs
    const kpis = [
        {
            label: 'VENTAS EN PEDIDOS',
            value: _pdfEur(d.totalCur),
            sub: d.hasPrev ? `${_pdfSignedEur(d.diffTotal)} (${_pdfFmtPct(d.pctTotal)}) vs ${d.prevYear}` : `Ejercicio ${d.targetYear}`,
            accent: [0, 158, 227]
        },
        {
            label: 'FACTURACION REAL',
            value: d.totalInvoiceCur > 0 ? _pdfEur(d.totalInvoiceCur) : 'Sin dato',
            sub: d.totalInvoicePrev > 0 ? `${_pdfSignedEur(d.totalInvoiceCur - d.totalInvoicePrev)} (${_pdfFmtPct(_pdfPct(d.totalInvoiceCur, d.totalInvoicePrev))}) vs ${d.prevYear}` : 'Segun Facturacion Real',
            accent: [14, 165, 233]
        },
        {
            label: 'NUM. DE PEDIDOS',
            value: `${d.curOrders}`,
            sub: d.hasPrev ? `${d.curOrders - d.prevOrders >= 0 ? '+' : ''}${d.curOrders - d.prevOrders} vs ${d.prevOrders} en ${d.prevYear}` : 'Pedidos con importe > 0',
            accent: [37, 99, 235]
        },
        {
            label: 'IMPORTE MEDIO / PEDIDO',
            value: _pdfEur(d.curTicket),
            sub: d.hasPrev ? `${_pdfFmtPct(d.tktPct)} (${_pdfEur(d.prevTicket)} en ${d.prevYear})` : 'Ticket medio anual',
            accent: [147, 51, 234]
        },
        {
            label: 'CLIENTES CON COMPRA',
            value: `${d.curClients}`,
            sub: d.hasPrev ? `${d.curClients - d.prevClients >= 0 ? '+' : ''}${d.curClients - d.prevClients} vs ${d.prevClients} en ${d.prevYear}` : 'Clientes activos',
            accent: [234, 88, 12]
        },
        {
            label: 'CLIENTES NUEVOS',
            value: `${d.newClients.length}`,
            sub: `Aportan ${_pdfEur(d.newClients.reduce((s, c) => s + c.amount, 0))}` + (d.hasPrev ? ` (vs ${d.prevNewClientsCount})` : ''),
            accent: [22, 163, 74]
        }
    ];

    const kw = (CW - 6) / 3;
    const kh = 22;
    kpis.forEach((k, idx) => {
        const col = idx % 3;
        const row = Math.floor(idx / 3);
        const kx = M + col * (kw + 3);
        const ky = y + row * (kh + 3.5);
        doc.setFillColor(248, 250, 252);
        doc.setDrawColor(226, 232, 240);
        doc.roundedRect(kx, ky, kw, kh, 2.5, 2.5, 'FD');
        doc.setFillColor(...k.accent);
        doc.rect(kx, ky + 3, 1.8, kh - 6, 'F');
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(7.2);
        doc.setTextColor(100, 116, 139);
        doc.text(_pdfTxt(k.label), kx + 4, ky + 6);
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(14);
        doc.setTextColor(15, 23, 42);
        doc.text(_pdfTxt(k.value), kx + 4, ky + 13.5);
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(6.8);
        doc.setTextColor(71, 85, 105);
        doc.text(_pdfTxt(k.sub), kx + 4, ky + 19);
    });
    y += 2 * (kh + 3.5) + 4;

    // Objetivos y Comisiones
    addSectionTitle('Cumplimiento de Objetivos y Comisiones', [16, 185, 129]);
    const refSales = d.totalInvoiceCur > 0 ? d.totalInvoiceCur : d.totalCur;
    const tiers = [
        { lbl: 'Meta 3%', target: d.goal3, col: [245, 158, 11] },
        { lbl: 'Meta 4%', target: d.goal4, col: [14, 165, 233] },
        { lbl: 'Meta 5%', target: d.goal5, col: [22, 163, 74] }
    ];
    doc.setFillColor(248, 250, 252);
    doc.setDrawColor(226, 232, 240);
    doc.roundedRect(M, y, CW, 30, 2.5, 2.5, 'FD');

    tiers.forEach((t, i) => {
        const ty = y + 6.5 + i * 7.5;
        const pct = t.target > 0 ? Math.min(100, (refSales / t.target) * 100) : 0;
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(8);
        doc.setTextColor(30, 41, 59);
        doc.text(_pdfTxt(t.lbl), M + 4, ty);
        const bx = M + 22;
        const bw = CW - 84;
        doc.setFillColor(226, 232, 240);
        doc.roundedRect(bx, ty - 3.3, bw, 3.8, 1.5, 1.5, 'F');
        if (pct > 0) {
            doc.setFillColor(...t.col);
            doc.roundedRect(bx, ty - 3.3, Math.max(2, (bw * pct) / 100), 3.8, 1.5, 1.5, 'F');
        }
        const statusTxt = t.target > 0
            ? `${_pdfEur(t.target)} (${pct.toFixed(1).replace('.', ',')}%)`
            : 'Sin configurar';
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(7.5);
        doc.setTextColor(51, 65, 85);
        doc.text(_pdfTxt(statusTxt), bx + bw + 4, ty);
    });

    if (d.totalCommission > 0) {
        doc.setFillColor(220, 252, 231);
        doc.roundedRect(M + 4, y + 25.5, CW - 8, 3.2, 1, 1, 'F');
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(7.8);
        doc.setTextColor(22, 101, 52);
        doc.text(_pdfTxt(`Comisiones acumuladas del ano (sobre Facturacion Real): ${_pdfEur(d.totalCommission)}`), M + 6, y + 28);
    }
    y += 35;

    // Evolución histórica multi-año (gráfico de barras)
    if (d.historyYears.length > 0) {
        addSectionTitle('Evolucion Historica Multi-Ano', [37, 99, 235]);
        const chH = 44;
        doc.setFillColor(255, 255, 255);
        doc.setDrawColor(226, 232, 240);
        doc.roundedRect(M, y, CW, chH, 2.5, 2.5, 'FD');

        const maxVal = Math.max(1, ...d.historyYears.map(h => h.total));
        const innerW = CW - 20;
        const slotW = innerW / d.historyYears.length;
        const barW = Math.min(24, slotW * 0.56);
        const baseLineY = y + chH - 11;
        const maxBarH = chH - 22;

        doc.setDrawColor(203, 213, 225);
        doc.line(M + 10, baseLineY, PW - M - 10, baseLineY);

        d.historyYears.forEach((h, i) => {
            const cx = M + 10 + i * slotW + slotW / 2;
            const bh = Math.max(2, (h.total / maxVal) * maxBarH);
            const isCur = h.year === d.targetYear;
            doc.setFillColor(isCur ? 0 : 148, isCur ? 158 : 163, isCur ? 227 : 184);
            doc.roundedRect(cx - barW / 2, baseLineY - bh, barW, bh, 1.5, 1.5, 'F');
            doc.setFont('helvetica', 'bold');
            doc.setFontSize(7.5);
            doc.setTextColor(isCur ? 2 : 51, isCur ? 132 : 65, isCur ? 199 : 85);
            doc.text(_pdfTxt(_pdfEur(h.total)), cx, baseLineY - bh - 2, { align: 'center' });
            doc.setFontSize(8.2);
            doc.text(String(h.year), cx, baseLineY + 4.5, { align: 'center' });
            if (h.pctYoY !== null) {
                doc.setFont('helvetica', 'normal');
                doc.setFontSize(6.5);
                doc.setTextColor(h.pctYoY >= 0 ? 22 : 220, h.pctYoY >= 0 ? 163 : 38, h.pctYoY >= 0 ? 74 : 38);
                doc.text(_pdfTxt(_pdfFmtPct(h.pctYoY)), cx, baseLineY + 8, { align: 'center' });
            }
        });
        y += chH + 5;
    }

    // Mini resumen Posibles Clientes
    addSectionTitle('Cartera de Posibles Clientes (Prospeccion)', [147, 51, 234]);
    doc.setFillColor(250, 245, 255);
    doc.setDrawColor(233, 213, 255);
    doc.roundedRect(M, y, CW, 16, 2.5, 2.5, 'FD');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9);
    doc.setTextColor(126, 34, 206);
    doc.text(_pdfTxt(`Total registrados: ${d.prospects.total}`), M + 4, y + 6.5);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.8);
    doc.setTextColor(51, 65, 85);
    doc.text(_pdfTxt(`Estados -> Nuevos: ${d.prospects.byStatus.nuevo} | Visitados: ${d.prospects.byStatus.visitado} | Interesados: ${d.prospects.byStatus.interesado} | Descartados: ${d.prospects.byStatus.descartado}`), M + 4, y + 12);
    doc.text(_pdfTxt(`Zonas -> AST: ${d.prospects.byZone.ASTURIAS} | CAN: ${d.prospects.byZone.CANTABRIA} | LEON: ${d.prospects.byZone['LEÓN']} | GAL: ${d.prospects.byZone.GALICIA}`), PW - M - 4, y + 6.5, { align: 'right' });

    // ════════════════════════════════════════════════════════
    // PÁGINA 2 — DIAGNÓSTICO (BIEN / REGULAR / MAL / MEJORAR) + MES A MES
    // ════════════════════════════════════════════════════════
    doc.addPage();
    y = 14;
    addSectionTitle(`Diagnostico del Ano ${d.targetYear} - Que ha ido Bien, Regular y Mal`, [0, 158, 227]);

    const drawDiagBox = (title, items, bg, border, titleColor) => {
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(8);
        const wrapped = [];
        items.forEach(it => {
            const lines = doc.splitTextToSize(`- ${_pdfTxt(it)}`, CW - 10);
            lines.forEach(ln => wrapped.push(ln));
        });
        const boxH = Math.max(16, 10 + wrapped.length * 4.1);
        ensureSpace(boxH + 3);
        doc.setFillColor(...bg);
        doc.setDrawColor(...border);
        doc.roundedRect(M, y, CW, boxH, 2.5, 2.5, 'FD');
        doc.setFillColor(...titleColor);
        doc.circle(M + 5, y + 5, 1.8, 'F');
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(8.5);
        doc.setTextColor(...titleColor);
        doc.text(_pdfTxt(title), M + 9, y + 6.2);
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(7.9);
        doc.setTextColor(30, 41, 59);
        let ty = y + 11.2;
        wrapped.forEach(ln => {
            doc.text(ln, M + 5, ty);
            ty += 4.1;
        });
        y += boxH + 3.5;
    };

    drawDiagBox('LO QUE HA IDO BIEN', d.well, [240, 253, 244], [187, 247, 208], [21, 128, 61]);
    drawDiagBox('LO QUE HA IDO REGULAR', d.fair, [255, 251, 235], [253, 230, 138], [180, 83, 9]);
    drawDiagBox('LO QUE HA IDO MAL', d.bad, [254, 242, 242], [254, 202, 202], [185, 28, 28]);
    drawDiagBox(`QUE MEJORAR EN ${d.targetYear + 1}`, d.improve, [240, 249, 255], [186, 230, 253], [3, 105, 161]);

    y += 2;
    ensureSpace(88);
    addSectionTitle(`Comparativa Mes a Mes (${d.prevYear} vs ${d.targetYear})`, [37, 99, 235]);

    // Gráfico doble mensual
    const mChH = 38;
    doc.setFillColor(255, 255, 255);
    doc.setDrawColor(226, 232, 240);
    doc.roundedRect(M, y, CW, mChH, 2.5, 2.5, 'FD');
    const maxM = Math.max(1, ...d.monthly.map(m => Math.max(m.cur, m.prev)));
    const mSlot = (CW - 12) / 12;
    const mBase = y + mChH - 7;
    const mMaxH = mChH - 13;
    doc.setDrawColor(203, 213, 225);
    doc.line(M + 6, mBase, PW - M - 6, mBase);

    d.monthly.forEach((mm, idx) => {
        const sx = M + 6 + idx * mSlot;
        const bw = mSlot * 0.34;
        const ph = mm.prev > 0 ? Math.max(1, (mm.prev / maxM) * mMaxH) : 0;
        const ch = mm.cur > 0 ? Math.max(1, (mm.cur / maxM) * mMaxH) : 0;
        if (ph > 0) {
            doc.setFillColor(203, 213, 225);
            doc.rect(sx + mSlot * 0.14, mBase - ph, bw, ph, 'F');
        }
        if (ch > 0) {
            doc.setFillColor(0, 158, 227);
            doc.rect(sx + mSlot * 0.50, mBase - ch, bw, ch, 'F');
        }
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(6.5);
        doc.setTextColor(71, 85, 105);
        doc.text(mm.short, sx + mSlot / 2, mBase + 4, { align: 'center' });
    });
    // Leyenda mínima
    doc.setFillColor(203, 213, 225); doc.rect(PW - M - 40, y + 2.5, 3, 2.5, 'F');
    doc.setFontSize(6.3); doc.setTextColor(100, 116, 139); doc.text(String(d.prevYear), PW - M - 36, y + 4.7);
    doc.setFillColor(0, 158, 227); doc.rect(PW - M - 22, y + 2.5, 3, 2.5, 'F');
    doc.text(String(d.targetYear), PW - M - 18, y + 4.7);
    y += mChH + 3.5;

    // Tabla mes a mes
    const mCols = [
        { lbl: 'Mes', w: 22, align: 'left' },
        { lbl: String(d.prevYear), w: 24, align: 'right' },
        { lbl: String(d.targetYear), w: 24, align: 'right' },
        { lbl: 'Dif.', w: 22, align: 'right' },
        { lbl: '%', w: 15, align: 'right' },
        { lbl: 'Ped.', w: 13, align: 'right' },
        { lbl: 'Ticket', w: 20, align: 'right' },
        { lbl: 'Fact. Real', w: 24, align: 'right' },
        { lbl: 'Comision', w: 22, align: 'right' }
    ];
    const drawRow = (cells, rowY, isHeader = false, isTotal = false, zebra = false) => {
        const rh = isHeader ? 6 : 5.4;
        if (isHeader) {
            doc.setFillColor(30, 41, 59);
            doc.rect(M, rowY, CW, rh, 'F');
            doc.setTextColor(255, 255, 255);
            doc.setFont('helvetica', 'bold');
            doc.setFontSize(6.7);
        } else if (isTotal) {
            doc.setFillColor(224, 242, 254);
            doc.rect(M, rowY, CW, rh, 'F');
            doc.setTextColor(3, 105, 161);
            doc.setFont('helvetica', 'bold');
            doc.setFontSize(6.8);
        } else {
            if (zebra) {
                doc.setFillColor(248, 250, 252);
                doc.rect(M, rowY, CW, rh, 'F');
            }
            doc.setTextColor(30, 41, 59);
            doc.setFont('helvetica', 'normal');
            doc.setFontSize(6.7);
        }
        let cx = M;
        mCols.forEach((col, i) => {
            const tx = col.align === 'right' ? cx + col.w - 1.5 : cx + 1.5;
            doc.text(_pdfTxt(cells[i]), tx, rowY + 3.9, { align: col.align });
            cx += col.w;
        });
        return rowY + rh;
    };

    y = drawRow(mCols.map(c => c.lbl), y, true);
    d.monthly.forEach((mm, idx) => {
        y = drawRow([
            mm.full,
            _pdfEur(mm.prev),
            _pdfEur(mm.cur),
            _pdfSignedEur(mm.diff),
            _pdfFmtPct(mm.pct),
            String(mm.orders),
            mm.orders > 0 ? _pdfEur(mm.ticket) : '-',
            mm.invoice > 0 ? _pdfEur(mm.invoice) : '-',
            mm.comm > 0 ? `${_pdfEur(mm.comm)} (${mm.commPct}%)` : '-'
        ], y, false, false, idx % 2 === 1);
    });
    y = drawRow([
        'TOTAL',
        _pdfEur(d.totalPrev),
        _pdfEur(d.totalCur),
        _pdfSignedEur(d.diffTotal),
        _pdfFmtPct(d.pctTotal),
        String(d.curOrders),
        _pdfEur(d.curTicket),
        d.totalInvoiceCur > 0 ? _pdfEur(d.totalInvoiceCur) : '-',
        d.totalCommission > 0 ? _pdfEur(d.totalCommission) : '-'
    ], y, false, true);

    // ════════════════════════════════════════════════════════
    // PÁGINA 3 — COMUNIDADES + TOP 15 CLIENTES
    // ════════════════════════════════════════════════════════
    doc.addPage();
    y = 14;
    addSectionTitle(`Analisis por Comunidad (${d.prevYear} vs ${d.targetYear})`, [37, 99, 235]);

    const zCols = [
        { lbl: 'Zona', w: 26, align: 'left' },
        { lbl: 'Peso', w: 14, align: 'right' },
        { lbl: String(d.prevYear), w: 22, align: 'right' },
        { lbl: String(d.targetYear), w: 22, align: 'right' },
        { lbl: 'Dif.', w: 20, align: 'right' },
        { lbl: '%', w: 14, align: 'right' },
        { lbl: 'Cli.', w: 16, align: 'right' },
        { lbl: 'Ped.', w: 16, align: 'right' },
        { lbl: 'Diagnostico', w: 36, align: 'left' }
    ];
    const drawGenRow = (cols, cells, rowY, isHeader = false, zebra = false) => {
        const rh = isHeader ? 6 : 5.6;
        if (isHeader) {
            doc.setFillColor(30, 41, 59);
            doc.rect(M, rowY, CW, rh, 'F');
            doc.setTextColor(255, 255, 255);
            doc.setFont('helvetica', 'bold');
            doc.setFontSize(6.6);
        } else {
            if (zebra) { doc.setFillColor(248, 250, 252); doc.rect(M, rowY, CW, rh, 'F'); }
            doc.setTextColor(30, 41, 59);
            doc.setFont('helvetica', 'normal');
            doc.setFontSize(6.6);
        }
        let cx = M;
        cols.forEach((col, i) => {
            const tx = col.align === 'right' ? cx + col.w - 1.5 : cx + 1.5;
            const maxChars = Math.max(6, Math.floor(col.w / 1.45));
            const raw = _pdfTxt(cells[i]);
            const txt = raw.length > maxChars ? raw.slice(0, maxChars - 2) + '..' : raw;
            doc.text(txt, tx, rowY + 4, { align: col.align });
            cx += col.w;
        });
        return rowY + rh;
    };

    y = drawGenRow(zCols, zCols.map(c => c.lbl), y, true);
    d.zones.forEach((z, idx) => {
        y = drawGenRow(zCols, [
            z.key,
            z.share.toFixed(1).replace('.', ',') + '%',
            _pdfEur(z.prevAmount),
            _pdfEur(z.amount),
            _pdfSignedEur(z.diff),
            _pdfFmtPct(z.pct),
            `${z.pCli}->${z.cCli}`,
            `${z.pOrd}->${z.cOrd}`,
            z.reason
        ], y, false, idx % 2 === 1);
    });

    y += 5;
    // Barras horizontales de peso por comunidad
    d.zones.forEach(z => {
        const col = PDF_ZONE_COLORS[z.key] || [100, 116, 139];
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(7.5);
        doc.setTextColor(30, 41, 59);
        doc.text(_pdfTxt(z.key), M, y + 3.2);
        const bx = M + 24;
        const bw = CW - 56;
        doc.setFillColor(226, 232, 240);
        doc.roundedRect(bx, y, bw, 4, 1.5, 1.5, 'F');
        if (z.share > 0) {
            doc.setFillColor(...col);
            doc.roundedRect(bx, y, Math.max(2, (bw * z.share) / 100), 4, 1.5, 1.5, 'F');
        }
        doc.setFontSize(7.2);
        doc.setTextColor(...col);
        doc.text(_pdfTxt(`${_pdfEur(z.amount)} (${z.share.toFixed(1).replace('.', ',')}%)`), bx + bw + 3, y + 3.2);
        y += 6.5;
    });

    y += 4;
    addSectionTitle(`Top 15 Clientes de ${d.targetYear}`, [234, 88, 12]);
    const tCols = [
        { lbl: '#', w: 8, align: 'right' },
        { lbl: 'Cliente', w: 62, align: 'left' },
        { lbl: 'Zona', w: 24, align: 'left' },
        { lbl: 'Ped.', w: 12, align: 'right' },
        { lbl: 'Ticket', w: 20, align: 'right' },
        { lbl: String(d.prevYear), w: 22, align: 'right' },
        { lbl: String(d.targetYear), w: 22, align: 'right' },
        { lbl: '%', w: 16, align: 'right' }
    ];
    y = drawGenRow(tCols, tCols.map(c => c.lbl), y, true);
    d.topClients.forEach((c, idx) => {
        y = drawGenRow(tCols, [
            String(idx + 1),
            c.name,
            c.zone,
            String(c.orders),
            _pdfEur(c.orders > 0 ? c.amount / c.orders : 0),
            c.prevAmount > 0 ? _pdfEur(c.prevAmount) : '-',
            _pdfEur(c.amount),
            _pdfFmtPct(c.pct)
        ], y, false, idx % 2 === 1);
    });

    // ════════════════════════════════════════════════════════
    // PÁGINA 4 — MOVIMIENTOS DE CARTERA Y PLAN DE ACCIÓN
    // ════════════════════════════════════════════════════════
    doc.addPage();
    y = 14;

    const mvCols = [
        { lbl: 'Cliente', w: 66, align: 'left' },
        { lbl: 'Poblacion', w: 34, align: 'left' },
        { lbl: String(d.prevYear), w: 26, align: 'right' },
        { lbl: String(d.targetYear), w: 26, align: 'right' },
        { lbl: 'Dif.', w: 20, align: 'right' },
        { lbl: '%', w: 14, align: 'right' }
    ];

    addSectionTitle('Mayores Subidas del Ano (Top 10)', [22, 163, 74]);
    if (d.gains.length === 0) {
        doc.setFontSize(8); doc.setTextColor(100, 116, 139);
        doc.text('Sin datos comparativos suficientes frente al ano anterior.', M, y + 3); y += 8;
    } else {
        y = drawGenRow(mvCols, mvCols.map(c => c.lbl), y, true);
        d.gains.slice(0, 10).forEach((c, idx) => {
            y = drawGenRow(mvCols, [c.name, c.loc || c.zone, _pdfEur(c.prevAmount), _pdfEur(c.amount), _pdfSignedEur(c.diff), _pdfFmtPct(c.pct)], y, false, idx % 2 === 1);
        });
        y += 5;
    }

    ensureSpace(50);
    addSectionTitle('Mayores Caidas del Ano (Top 10)', [220, 38, 38]);
    if (d.drops.length === 0) {
        doc.setFontSize(8); doc.setTextColor(100, 116, 139);
        doc.text('No se registran caidas relevantes frente al ano anterior.', M, y + 3); y += 8;
    } else {
        y = drawGenRow(mvCols, mvCols.map(c => c.lbl), y, true);
        d.drops.slice(0, 10).forEach((c, idx) => {
            y = drawGenRow(mvCols, [c.name, c.loc || c.zone, _pdfEur(c.prevAmount), _pdfEur(c.amount), _pdfSignedEur(c.diff), _pdfFmtPct(c.pct)], y, false, idx % 2 === 1);
        });
        y += 5;
    }

    ensureSpace(50);
    const lostTotal = d.lostClients.reduce((s, c) => s + c.prevAmount, 0);
    addSectionTitle(`Clientes Perdidos a Recuperar (${d.lostClients.length} | ${_pdfEur(lostTotal)} en ${d.prevYear})`, [234, 88, 12]);
    const lCols = [
        { lbl: 'Cliente', w: 66, align: 'left' },
        { lbl: 'Poblacion', w: 36, align: 'left' },
        { lbl: 'Zona', w: 24, align: 'left' },
        { lbl: 'Telefono', w: 30, align: 'left' },
        { lbl: String(d.prevYear), w: 30, align: 'right' }
    ];
    if (d.lostClients.length === 0) {
        doc.setFontSize(8); doc.setTextColor(100, 116, 139);
        doc.text('Todos los clientes activos del ano anterior repitieron este ano.', M, y + 3); y += 8;
    } else {
        y = drawGenRow(lCols, lCols.map(c => c.lbl), y, true);
        d.lostClients.slice(0, 15).forEach((c, idx) => {
            if (ensureSpace(7)) y = drawGenRow(lCols, lCols.map(col => col.lbl), y, true);
            y = drawGenRow(lCols, [c.name, c.loc || '-', c.zone, c.phone || '-', _pdfEur(c.prevAmount)], y, false, idx % 2 === 1);
        });
        y += 5;
    }

    ensureSpace(40);
    const newTotal = d.newClients.reduce((s, c) => s + c.amount, 0);
    addSectionTitle(`Clientes Nuevos Captados (${d.newClients.length} | ${_pdfEur(newTotal)})`, [16, 185, 129]);
    const nCols = [
        { lbl: 'Cliente', w: 68, align: 'left' },
        { lbl: 'Poblacion', w: 36, align: 'left' },
        { lbl: 'Alta', w: 26, align: 'left' },
        { lbl: 'Ped.', w: 18, align: 'right' },
        { lbl: 'Importe', w: 38, align: 'right' }
    ];
    if (d.newClients.length === 0) {
        doc.setFontSize(8); doc.setTextColor(100, 116, 139);
        doc.text(`No se han registrado clientes nuevos en ${d.targetYear}.`, M, y + 3); y += 8;
    } else {
        y = drawGenRow(nCols, nCols.map(c => c.lbl), y, true);
        d.newClients.slice(0, 20).forEach((c, idx) => {
            if (ensureSpace(7)) y = drawGenRow(nCols, nCols.map(col => col.lbl), y, true);
            y = drawGenRow(nCols, [c.name, c.loc || c.zone, c.firstDate || '-', String(c.orders), _pdfEur(c.amount)], y, false, idx % 2 === 1);
        });
    }

    // Pies de página en todas las páginas
    const totalPages = doc.internal.getNumberOfPages();
    for (let p = 1; p <= totalPages; p++) {
        doc.setPage(p);
        doc.setDrawColor(226, 232, 240);
        doc.line(M, PH - 10.5, PW - M, PH - 10.5);
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(7);
        doc.setTextColor(100, 116, 139);
        doc.text(_pdfTxt(`App Ventas | Lolo Serantes | Informe Anual ${d.targetYear} (${todayStr})`), M, PH - 6.5);
        doc.text(`Pagina ${p} de ${totalPages}`, PW - M, PH - 6.5, { align: 'right' });
    }

    return doc;
}

async function buildAnnualReportPdf(year) {
    const targetYear = parseInt(year, 10);
    if (!targetYear || Number.isNaN(targetYear) || targetYear < 2000 || targetYear > 2100) {
        throw new Error('Año no válido (debe estar entre 2000 y 2100).');
    }
    const data = await _collectAnnualReportData(targetYear);
    const doc = _drawAnnualPdfDocument(data);
    const filename = `Informe_Anual_${targetYear}.pdf`;
    const dataUri = doc.output('datauristring');
    const base64 = dataUri.includes(',') ? dataUri.split(',')[1] : '';
    return { doc, base64, filename, year: targetYear, data };
}

async function downloadAnnualReportPdf(year) {
    const built = await buildAnnualReportPdf(year);
    built.doc.save(built.filename);
    return { success: true, filename: built.filename, year: built.year };
}

window.buildAnnualReportPdf = buildAnnualReportPdf;
window.downloadAnnualReportPdf = downloadAnnualReportPdf;
