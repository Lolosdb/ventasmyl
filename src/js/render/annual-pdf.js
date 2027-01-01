/**
 * annual-pdf.js — Generador de Informe Ejecutivo Anual en PDF (A4 Multipágina)
 *
 * Genera un PDF binario real (jsPDF) 100% en local a partir de TODOS los datos
 * almacenados en IndexedDB (pedidos históricos desde el primer año registrado,
 * clientes, facturación real, objetivos 3%/4%/5%, comisiones, visitas y posibles).
 *
 * Estructura (7 páginas A4 equilibradas y con letra cómoda):
 *  1. Portada ejecutiva: KPIs 3x2, objetivos/comisiones, evolución histórica,
 *     salud de cartera (retención, concentración Top 10, prospección) e índice dinámico.
 *  2. Diagnóstico (Bien / Regular / Mal / Oportunidades), gráfico doble mes a mes
 *     con etiquetas legibles y tabla mensual (Importe).
 *  3. Trimestres (T1–T4), análisis por comunidad (Diagnóstico claro y multilínea)
 *     y Top 15 clientes del año.
 *  4. Mayores subidas (Top 10) y mayores caídas (Top 10).
 *  5. Clientes sin pedido a recuperar (con teléfono) y clientes nuevos captados.
 *  6. Conclusión ejecutiva, 3 escenarios de objetivo y Top 5 acciones prioritarias.
 *  7. Guía estacional trimestral, metas por comunidad, checklist de enero y
 *     espacio de seguimiento trimestral.
 */

const PDF_MONTH_SHORT = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];
const PDF_MONTH_FULL = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];
const PDF_ZONES = ['ASTURIAS', 'CANTABRIA', 'LEÓN', 'GALICIA'];
const PDF_ZONE_COLORS = {
    'ASTURIAS': [37, 99, 235],
    'CANTABRIA': [220, 38, 38],
    'LEÓN': [147, 51, 234],
    'GALICIA': [8, 145, 178],
    'OTRAS': [100, 116, 139]
};

const PDF_COL = {
    primary: [0, 158, 227],
    primaryDark: [2, 132, 199],
    primaryDeep: [3, 105, 161],
    navy: [15, 23, 42],
    slateDark: [30, 41, 59],
    slate: [51, 65, 85],
    muted: [100, 116, 139],
    lightBorder: [226, 232, 240],
    surface: [248, 250, 252],
    green: [21, 128, 61],
    greenBright: [22, 163, 74],
    greenBg: [240, 253, 244],
    greenBorder: [187, 247, 208],
    amber: [180, 83, 9],
    amberBright: [217, 119, 6],
    amberBg: [255, 251, 235],
    amberBorder: [253, 230, 138],
    red: [185, 28, 28],
    redBright: [220, 38, 38],
    redBg: [254, 242, 242],
    redBorder: [254, 202, 202],
    blueBg: [240, 249, 255],
    blueBorder: [186, 230, 253]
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

function _pdfEurCompact(val) {
    const n = Number(val) || 0;
    if (n <= 0) return '';
    if (n >= 1000) {
        const k = n / 1000;
        return (k >= 100 ? Math.round(k) : k.toFixed(1).replace('.0', '').replace('.', ',')) + 'k';
    }
    return String(Math.round(n));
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

function _pdfZonePretty(z) {
    if (z === 'ASTURIAS') return 'Asturias';
    if (z === 'CANTABRIA') return 'Cantabria';
    if (z === 'LEÓN') return 'León';
    if (z === 'GALICIA') return 'Galicia';
    return 'Otras';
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
    if (typeof window.isPlaceholderClient === 'function') {
        if (client && window.isPlaceholderClient(client)) return true;
        if (rawShop && window.isPlaceholderClient(rawShop)) return true;
    }
    const s = _pdfNorm(rawShop);
    if (s.includes('CLIENTE ERROR') || s.includes('ERROR CLIENTE') || s.includes('ERROR LOLO')) return true;
    if (order && order.isClosedClient) return true;
    if (/^ZZ[\s\-_]/.test(String(rawShop || '').trim().toUpperCase())) return true;
    if (client && (client.closed === true || client.status === 'cerrado' || client.status === 'jubilado' || client.status === 'baja')) return true;
    const cName = _pdfNorm(client && client.name);
    if (cName.includes('CERRAD') || cName.includes('JUBILAD') || cName.includes('BAJA')) return true;
    const comm = _pdfNorm(order && (order.comments || order['Comentarios']));
    if (comm.includes('CERRAD') || comm.includes('JUBILAD')) return true;
    return false;
}

function _pdfFitText(doc, text, maxW) {
    const clean = _pdfTxt(text);
    if (doc.getTextWidth(clean) <= maxW) return clean;
    let out = clean;
    while (out.length > 3 && doc.getTextWidth(out + '..') > maxW) {
        out = out.slice(0, -1);
    }
    return out.trim() + '..';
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
    const nextYear = targetYear + 1;
    const lookup = dataManager.buildClientLookup(clients || []);
    const firstYearByClient = new Map();
    const yearMap = new Map();

    const ensureYear = (y) => {
        if (!yearMap.has(y)) {
            const zMap = new Map();
            [...PDF_ZONES, 'OTRAS'].forEach(z => zMap.set(z, { amount: 0, orders: 0, clients: new Set() }));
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
        if (!isClosed) zObj.clients.add(key);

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
        const activeCli = Array.from(yd.clients.values()).filter(c => !c.isClosed).length;
        return {
            year: y,
            total: yd.total,
            orders: yd.orders,
            clients: activeCli,
            avgOrder: yd.orders > 0 ? yd.total / yd.orders : 0,
            pctYoY: pYd ? _pdfPct(yd.total, pYd.total) : null
        };
    });

    const peakHistYear = priorYears.length > 0
        ? priorYears.reduce((best, y) => (yearMap.get(y).total > best.total ? { year: y, total: yearMap.get(y).total } : best), { year: priorYears[0], total: yearMap.get(priorYears[0]).total })
        : null;
    const isRecordYear = Boolean(peakHistYear && cur.total > peakHistYear.total);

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
    let monthsAt5 = 0;
    let monthsAt4 = 0;
    let monthsAt3 = 0;
    for (let i = 0; i < 12; i++) {
        const inv = curInvoices[i] > 0 ? curInvoices[i] : cur.months[i];
        let pct = 0;
        if (g5Arr[i] > 0 && inv >= g5Arr[i]) { pct = 5; monthsAt5++; }
        else if (g4Arr[i] > 0 && inv >= g4Arr[i]) { pct = 4; monthsAt4++; }
        else if (g3Arr[i] > 0 && inv >= g3Arr[i]) { pct = 3; monthsAt3++; }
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
            avgOrder: cOrd > 0 ? cAmt / cOrd : 0,
            avgHist,
            invoice: curInvoices[i],
            commPct: monthCommPct[i],
            comm: monthComm[i]
        });
    }
    const activeMonths = monthly.filter(m => m.cur > 0);
    const bestMonth = activeMonths.length ? [...activeMonths].sort((a, b) => b.cur - a.cur)[0] : null;
    const worstMonth = activeMonths.length ? [...activeMonths].sort((a, b) => a.cur - b.cur)[0] : null;

    // Trimestres (T1–T4)
    const qLabels = ['T1 (Ene–Mar)', 'T2 (Abr–Jun)', 'T3 (Jul–Sep)', 'T4 (Oct–Dic)'];
    const quarters = [0, 1, 2, 3].map(qi => {
        const ms = [qi * 3, qi * 3 + 1, qi * 3 + 2];
        const curQ = ms.reduce((s, m) => s + cur.months[m], 0);
        const prevQ = ms.reduce((s, m) => s + (prev ? prev.months[m] : 0), 0);
        const ordQ = ms.reduce((s, m) => s + cur.monthOrders[m], 0);
        const histWeights = allYearsAsc.map(y => {
            const yd = yearMap.get(y);
            if (!yd || yd.total <= 0) return 0;
            const yq = ms.reduce((s, m) => s + yd.months[m], 0);
            return (yq / yd.total) * 100;
        }).filter(v => v > 0);
        const avgWeight = histWeights.length > 0 ? histWeights.reduce((a, b) => a + b, 0) / histWeights.length : 25;
        return {
            idx: qi,
            code: `T${qi + 1}`,
            label: qLabels[qi],
            cur: curQ,
            prev: prevQ,
            diff: curQ - prevQ,
            pct: _pdfPct(curQ, prevQ),
            orders: ordQ,
            share: cur.total > 0 ? (curQ / cur.total) * 100 : 0,
            avgWeight
        };
    });

    // Zonas (explicación clara en español natural)
    const zoneKeysToShow = [...PDF_ZONES];
    if ((cur.zones.get('OTRAS')?.amount || 0) > 0 || (prev && (prev.zones.get('OTRAS')?.amount || 0) > 0)) {
        zoneKeysToShow.push('OTRAS');
    }
    const zones = zoneKeysToShow.map(zKey => {
        const cz = cur.zones.get(zKey);
        const pz = prev ? prev.zones.get(zKey) : { amount: 0, orders: 0, clients: new Set() };
        const cAmt = cz.amount;
        const pAmt = pz.amount;
        const cCli = cz.clients.size;
        const pCli = pz.clients.size;
        const cOrd = cz.orders;
        const pOrd = pz.orders;
        const cAvg = cOrd > 0 ? cAmt / cOrd : 0;
        const pAvg = pOrd > 0 ? pAmt / pOrd : 0;
        const diff = cAmt - pAmt;
        const pct = _pdfPct(cAmt, pAmt);
        const share = cur.total > 0 ? (cAmt / cur.total) * 100 : 0;

        let reason = 'Sin datos del año anterior';
        if (pAmt > 0) {
            const parts = [];
            const dCli = cCli - pCli;
            const dOrd = cOrd - pOrd;
            if (dCli !== 0) parts.push(`${dCli > 0 ? '+' : ''}${dCli} ${Math.abs(dCli) === 1 ? 'cliente' : 'clientes'}`);
            if (dOrd !== 0) parts.push(`${dOrd > 0 ? '+' : ''}${dOrd} ${Math.abs(dOrd) === 1 ? 'pedido' : 'pedidos'}`);
            const avgPct = _pdfPct(cAvg, pAvg);
            if (avgPct !== null && Math.abs(avgPct) >= 3) parts.push(`importe medio ${_pdfFmtPct(avgPct)}`);
            reason = parts.length ? parts.join(', ') : 'Actividad estable';
        }
        return { key: zKey, label: _pdfZonePretty(zKey), amount: cAmt, prevAmount: pAmt, diff, pct, share, cCli, pCli, cOrd, pOrd, cAvg, pAvg, reason };
    });
    const coreZones = zones.filter(z => z.key !== 'OTRAS');
    const strongestZone = coreZones.length ? [...coreZones].sort((a, b) => (b.diff || 0) - (a.diff || 0))[0] : null;
    const weakestZone = coreZones.length ? [...coreZones].sort((a, b) => (a.diff || 0) - (b.diff || 0))[0] : null;

    // Clientes: Top 15, Retención, Concentración, Subidas, Caídas, Perdidos, Nuevos
    const allCurClients = Array.from(cur.clients.values()).filter(c => !c.isClosed);
    const allPrevClients = prev ? Array.from(prev.clients.values()).filter(c => !c.isClosed) : [];
    const topClients = [...allCurClients].sort((a, b) => b.amount - a.amount).slice(0, 15).map(c => {
        const pRec = prev ? prev.clients.get(c.key) : null;
        return {
            ...c,
            prevAmount: pRec ? pRec.amount : 0,
            pct: _pdfPct(c.amount, pRec ? pRec.amount : 0),
            share: cur.total > 0 ? (c.amount / cur.total) * 100 : 0
        };
    });

    const top10Sum = topClients.slice(0, 10).reduce((s, c) => s + c.amount, 0);
    const top10Share = cur.total > 0 ? (top10Sum / cur.total) * 100 : 0;

    const newClients = allCurClients
        .filter(c => firstYearByClient.get(c.key) === targetYear || newMarkedKeys.has(c.key))
        .sort((a, b) => b.amount - a.amount);
    const prevNewClientsCount = prev
        ? allPrevClients.filter(c => firstYearByClient.get(c.key) === prevYear).length
        : 0;

    const gains = [];
    const drops = [];
    const mildDrops = [];
    const lostClients = [];
    const excludedClosedPrev = [];
    let retainedCount = 0;

    if (prev) {
        const allKeys = new Set([...cur.clients.keys(), ...prev.clients.keys()]);
        allKeys.forEach(k => {
            const cRec = cur.clients.get(k);
            const pRec = prev.clients.get(k);
            const sample = cRec || pRec;
            if (!sample) return;
            if (sample.isClosed) {
                const isErr = (typeof window.isPlaceholderClient === 'function' && window.isPlaceholderClient(sample.name));
                if (!isErr && pRec && pRec.amount > 0) {
                    excludedClosedPrev.push({ name: sample.name, prevAmount: pRec.amount, curAmount: cRec ? cRec.amount : 0 });
                }
                return;
            }
            const cAmt = cRec ? cRec.amount : 0;
            const pAmt = pRec ? pRec.amount : 0;
            const diff = cAmt - pAmt;
            const pct = _pdfPct(cAmt, pAmt);

            if (pAmt > 0 && cAmt > 0) retainedCount++;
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
    excludedClosedPrev.sort((a, b) => b.prevAmount - a.prevAmount);
    const excludedClosedTotal = excludedClosedPrev.reduce((s, x) => s + x.prevAmount, 0);
    gains.sort((a, b) => b.diff - a.diff);
    drops.sort((a, b) => a.diff - b.diff);
    lostClients.sort((a, b) => b.prevAmount - a.prevAmount);
    const retentionRate = allPrevClients.length > 0 ? (retainedCount / allPrevClients.length) * 100 : null;
    const lostTotal = lostClients.reduce((s, c) => s + c.prevAmount, 0);
    const dropsTotal = drops.reduce((s, c) => s + Math.abs(c.diff), 0);
    const gainsTotal = gains.reduce((s, c) => s + c.diff, 0);
    const newTotal = newClients.reduce((s, c) => s + c.amount, 0);

    // Cartera de posibles clientes
    const prosList = Array.isArray(prospects) ? prospects : [];
    const prosByStatus = { nuevo: 0, visitado: 0, interesado: 0, descartado: 0 };
    const prosByZone = { ASTURIAS: 0, CANTABRIA: 0, 'LEÓN': 0, GALICIA: 0 };
    prosList.forEach(pr => {
        if (!pr) return;
        const st = String(pr.status || 'nuevo').toLowerCase();
        if (prosByStatus[st] !== undefined) prosByStatus[st]++;
        const r = _pdfNorm(pr.region || pr.province || '');
        if (st !== 'descartado') {
            if (r.includes('ASTUR')) prosByZone.ASTURIAS++;
            else if (r.includes('CANTAB')) prosByZone.CANTABRIA++;
            else if (r.includes('LEON')) prosByZone['LEÓN']++;
            else if (r.includes('GALIC')) prosByZone.GALICIA++;
        }
    });
    const activeProspects = prosByStatus.nuevo + prosByStatus.visitado + prosByStatus.interesado;

    // Indicadores globales
    const curOrders = cur.orders;
    const prevOrders = prev ? prev.orders : 0;
    const curAvgOrder = curOrders > 0 ? cur.total / curOrders : 0;
    const prevAvgOrder = prevOrders > 0 ? prev.total / prevOrders : 0;
    const diffTotal = cur.total - (prev ? prev.total : 0);
    const pctTotal = prev ? _pdfPct(cur.total, prev.total) : null;
    const avgOrderPct = prev ? _pdfPct(curAvgOrder, prevAvgOrder) : null;
    const invRef = totalInvoiceCur > 0 ? totalInvoiceCur : cur.total;

    // Diagnóstico semáforo
    const well = [];
    const fair = [];
    const bad = [];
    const improve = [];

    if (prev && pctTotal !== null) {
        if (pctTotal >= 3) {
            well.push(`Crecimiento anual en pedidos de ${_pdfSignedEur(diffTotal)} (${_pdfFmtPct(pctTotal)}) frente a ${prevYear}${isRecordYear ? ' — máximo histórico registrado' : ''}.`);
        } else if (pctTotal > -3) {
            fair.push(`Importe anual en pedidos prácticamente plano frente a ${prevYear}: ${_pdfSignedEur(diffTotal)} (${_pdfFmtPct(pctTotal)}).`);
        } else {
            bad.push(`Caída anual en pedidos de ${_pdfSignedEur(diffTotal)} (${_pdfFmtPct(pctTotal)}) frente a ${prevYear}.`);
        }
    }

    if (goal5 > 0 && invRef >= goal5) {
        well.push(`Objetivo anual máximo (5%: ${_pdfEur(goal5)}) superado en ${_pdfSignedEur(invRef - goal5)}.`);
    } else if (goal4 > 0 && invRef >= goal4) {
        well.push(`Objetivo anual del 4% (${_pdfEur(goal4)}) superado.`);
        if (goal5 > 0) fair.push(`Faltaron ${_pdfEur(goal5 - invRef)} para alcanzar el tramo del 5% (${_pdfEur(goal5)}).`);
    } else if (goal3 > 0 && invRef >= goal3) {
        fair.push(`Objetivo mínimo del 3% (${_pdfEur(goal3)}) cumplido, sin llegar al 4% (${_pdfEur(goal4)}).`);
    } else if (goal3 > 0) {
        bad.push(`No se alcanzó el objetivo anual del 3% (${_pdfEur(goal3)}): faltaron ${_pdfEur(goal3 - invRef)}.`);
        improve.push(`Planificar visitas clave en los meses fuertes para cubrir la brecha de ${_pdfEur(goal3 - invRef)}.`);
    }

    coreZones.forEach(z => {
        if (z.prevAmount <= 0) return;
        if (z.pct >= 4) well.push(`${z.label} creció ${_pdfSignedEur(z.diff)} (${_pdfFmtPct(z.pct)}): ${z.reason}.`);
        else if (z.pct <= -4) {
            bad.push(`${z.label} cayó ${_pdfSignedEur(z.diff)} (${_pdfFmtPct(z.pct)}): ${z.reason}.`);
            improve.push(`Reforzar visitas presenciales en ${z.label} y revisar clientes inactivos de la zona.`);
        } else {
            fair.push(`${z.label} se mantuvo estable (${_pdfSignedEur(z.diff)}, ${_pdfFmtPct(z.pct)}).`);
        }
    });

    if (prev && avgOrderPct !== null) {
        if (avgOrderPct >= 3) well.push(`El importe medio por pedido subió a ${_pdfEur(curAvgOrder)} (${_pdfFmtPct(avgOrderPct)} vs ${prevYear}).`);
        else if (avgOrderPct <= -3) {
            bad.push(`El importe medio por pedido bajó a ${_pdfEur(curAvgOrder)} (${_pdfFmtPct(avgOrderPct)} vs ${prevYear}).`);
            improve.push(`Ampliar surtido y mínimos de pedido para recuperar el importe medio de ${_pdfEur(prevAvgOrder)}.`);
        } else {
            fair.push(`El importe medio por pedido se mantuvo estable (${_pdfEur(curAvgOrder)}, ${_pdfFmtPct(avgOrderPct)}).`);
        }
    }

    if (retentionRate !== null) {
        if (retentionRate >= 85) well.push(`Excelente fidelización: repitió el ${retentionRate.toFixed(1).replace('.', ',')}% de la cartera de ${prevYear} (${retainedCount}/${allPrevClients.length}).`);
        else if (retentionRate >= 75) fair.push(`Retención de clientes correcta: ${retentionRate.toFixed(1).replace('.', ',')}% (${retainedCount}/${allPrevClients.length}).`);
        else bad.push(`Retención baja: solo repitió el ${retentionRate.toFixed(1).replace('.', ',')}% de los clientes de ${prevYear}.`);
    }

    if (newClients.length > 0) {
        if (!prev || newClients.length >= prevNewClientsCount) {
            well.push(`Captación al alza: ${newClients.length} clientes nuevos (${_pdfEur(newTotal)} en ${targetYear}).`);
        } else {
            fair.push(`Menor captación: ${newClients.length} nuevos frente a ${prevNewClientsCount} en ${prevYear}.`);
            improve.push(`Activar la prospección mensual usando Posibles Clientes (${activeProspects} abiertos).`);
        }
    } else if (prev && prevNewClientsCount > 0) {
        bad.push(`Sin clientes nuevos registrados en ${targetYear} (en ${prevYear} fueron ${prevNewClientsCount}).`);
    }

    if (lostClients.length > 0) {
        const top3LostNames = lostClients.slice(0, 3).map(c => c.name).join(', ');
        if (lostClients.length >= 10 || lostTotal >= 5000) {
            bad.push(`${lostClients.length} clientes de ${prevYear} no pidieron en ${targetYear} (${_pdfEur(lostTotal)} sin repetir).`);
        } else {
            fair.push(`${lostClients.length} clientes de ${prevYear} no repitieron en ${targetYear} (${_pdfEur(lostTotal)}).`);
        }
        improve.push(`Contactar en enero a los mayores clientes sin pedido en ${targetYear}: ${top3LostNames}.`);
    }

    if (mildDrops.length > 0) fair.push(`${mildDrops.length} clientes tuvieron caídas moderadas (entre -10% y -28%).`);
    if (gains.length > 0) well.push(`Mayor subida individual: ${gains[0].name} (${_pdfSignedEur(gains[0].diff)}).`);
    if (drops.length > 0) improve.push(`Revisar la cuenta clave con mayor descenso: ${drops[0].name} (${_pdfSignedEur(drops[0].diff)}).`);
    if (bestMonth) well.push(`Mejor mes: ${bestMonth.full} (${_pdfEur(bestMonth.cur)}, ${bestMonth.orders} pedidos).`);
    if (worstMonth && activeMonths.length > 1) {
        fair.push(`Mes más flojo: ${worstMonth.full} (${_pdfEur(worstMonth.cur)}, ${worstMonth.orders} pedidos).`);
        improve.push(`Anticipar campaña comercial antes de ${worstMonth.full} apoyándote en el Calendario de Calor.`);
    }

    if (well.length === 0) well.push(`Año ${targetYear} registrado con ${_pdfEur(cur.total)} en ${curOrders} pedidos.`);
    if (fair.length === 0) fair.push('Sin indicadores en nivel intermedio a destacar.');
    if (bad.length === 0) bad.push('No se han detectado alertas graves en los indicadores anuales.');
    if (improve.length === 0) improve.push(`Mantener el ritmo de visitas y consolidar la cartera recurrente en ${nextYear}.`);

    // Valoración global
    let verdict = 'AÑO ESTABLE';
    let verdictColor = PDF_COL.primaryDark;
    if (pctTotal !== null && pctTotal >= 5 && (goal4 === 0 || invRef >= goal4)) {
        verdict = 'AÑO EXCELENTE';
        verdictColor = PDF_COL.greenBright;
    } else if (pctTotal !== null && pctTotal >= 1) {
        verdict = 'AÑO POSITIVO';
        verdictColor = PDF_COL.greenBright;
    } else if (pctTotal !== null && pctTotal <= -3) {
        verdict = 'AÑO A MEJORAR';
        verdictColor = PDF_COL.redBright;
    } else if (goal3 > 0 && invRef < goal3) {
        verdict = 'AÑO REGULAR';
        verdictColor = PDF_COL.amberBright;
    }

    // ════════════════════════════════════════════════════════
    // CONCLUSIONES Y PLAN ESTRATÉGICO PARA nextYear (p. ej. 2027)
    // ════════════════════════════════════════════════════════
    const scenarios = [
        { key: 'Conservadora', pct: 3, target: Math.round(cur.total * 1.03), col: PDF_COL.primaryDark, bg: PDF_COL.blueBg, border: PDF_COL.blueBorder },
        { key: 'Objetivo', pct: 6, target: Math.round(cur.total * 1.06), col: PDF_COL.green, bg: PDF_COL.greenBg, border: PDF_COL.greenBorder },
        { key: 'Ambiciosa', pct: 10, target: Math.round(cur.total * 1.10), col: [126, 34, 206], bg: [250, 245, 255], border: [233, 213, 255] }
    ].map(sc => ({
        ...sc,
        diff: sc.target - cur.total,
        perMonth: Math.round(sc.target / 12),
        perQuarter: Math.round(sc.target / 4)
    }));

    const conclusionParts = [];
    if (prev && pctTotal !== null) {
        const dirWord = pctTotal >= 3 ? 'sólido crecimiento' : (pctTotal >= 0.5 ? 'ligero avance' : (pctTotal > -3 ? 'estabilidad' : 'retroceso'));
        conclusionParts.push(
            `El ejercicio ${targetYear} se cierra con ${_pdfEur(cur.total)} en pedidos (${curOrders} pedidos, importe medio de ${_pdfEur(curAvgOrder)}), un ${dirWord} de ${_pdfSignedEur(diffTotal)} (${_pdfFmtPct(pctTotal)}) frente a ${prevYear}${isRecordYear ? ' y nuevo máximo histórico' : ''}.`
        );
    } else {
        conclusionParts.push(`El ejercicio ${targetYear} se cierra con ${_pdfEur(cur.total)} en ${curOrders} pedidos y un importe medio de ${_pdfEur(curAvgOrder)}.`);
    }
    if (strongestZone && strongestZone.diff > 0) {
        conclusionParts.push(`El motor territorial fue ${strongestZone.label} (${_pdfSignedEur(strongestZone.diff)}, ${_pdfFmtPct(strongestZone.pct)})${weakestZone && weakestZone.diff < -200 ? `, mientras que el principal margen de mejora está en ${weakestZone.label} (${_pdfSignedEur(weakestZone.diff)}, ${_pdfFmtPct(weakestZone.pct)})` : ''}.`);
    } else if (weakestZone && weakestZone.diff < 0) {
        conclusionParts.push(`El mayor margen de mejora territorial está en ${weakestZone.label} (${_pdfSignedEur(weakestZone.diff)}, ${_pdfFmtPct(weakestZone.pct)}).`);
    }
    if (retentionRate !== null) {
        conclusionParts.push(`Repitió el ${retentionRate.toFixed(1).replace('.', ',')}% de los clientes de ${prevYear} (${retainedCount} de ${allPrevClients.length}), sumando ${newClients.length} clientes nuevos (${_pdfEur(newTotal)}).`);
    }
    if (lostClients.length > 0 || drops.length > 0) {
        conclusionParts.push(`Para ${nextYear}, la vía más rentable es recuperar clientes activos que han bajado (${_pdfEur(dropsTotal)}) y verificar qué tiendas sin pedido (${_pdfEur(lostTotal)}) siguen abiertas para reactivarlas.`);
    }

    const actions = [];
    if (lostClients.length > 0) {
        const recEst = Math.round(lostTotal * 0.4);
        const names = lostClients.slice(0, 3).map(c => c.name).join(', ');
        actions.push({
            when: 'Enero–Febrero',
            title: `Revisar y recuperar clientes sin pedido (${lostClients.length} tiendas)`,
            detail: `Empieza por las de mayor facturación en ${prevYear}: ${names}. Comprueba si siguen activas (descarta cierres/jubilaciones) y llama o visita primero a las operativas.`,
            impact: `Si vuelve el 40%: +${_pdfEur(recEst)}`,
            col: PDF_COL.redBright
        });
    }
    if (drops.length > 0) {
        const dropEst = Math.round(dropsTotal * 0.5);
        const names = drops.slice(0, 3).map(c => c.name).join(', ');
        actions.push({
            when: '1.er Trimestre',
            title: `Frenar caídas en cuentas activas (${drops.length} clientes)`,
            detail: `Revisa motivo (stock, precio, competencia o menos visitas) en ${names}. Adelanta contacto antes de su fecha habitual del Calendario de Calor.`,
            impact: `Recuperar 50%: +${_pdfEur(dropEst)}`,
            col: PDF_COL.amberBright
        });
    }
    if (weakestZone && weakestZone.diff < 0) {
        const zTarget = Math.round(Math.max(Math.abs(weakestZone.diff), weakestZone.amount * 0.08));
        actions.push({
            when: 'Todo el año',
            title: `Plan de empuje en ${weakestZone.label}`,
            detail: `${weakestZone.label} varió ${_pdfSignedEur(weakestZone.diff)} (${_pdfFmtPct(weakestZone.pct)}). Agrupa rutas mensuales con Ideas de Visita para elevar pedidos e importe medio (${weakestZone.cAvg > 0 ? _pdfEur(weakestZone.cAvg) : 'sin dato'}).`,
            impact: `Meta zona: +${_pdfEur(zTarget)}`,
            col: PDF_ZONE_COLORS[weakestZone.key] || PDF_COL.primaryDark
        });
    } else if (strongestZone) {
        const zTarget = Math.round(strongestZone.amount * 0.08);
        actions.push({
            when: 'Todo el año',
            title: `Consolidar liderazgo en ${strongestZone.label}`,
            detail: `Mantén visitas periódicas en tu zona más fuerte (${strongestZone.share.toFixed(1).replace('.', ',')}% de la venta) e introduce novedades de catálogo en el Top 15.`,
            impact: `Crecimiento 8%: +${_pdfEur(zTarget)}`,
            col: PDF_ZONE_COLORS[strongestZone.key] || PDF_COL.primaryDark
        });
    }

    const liftPerOrder = Math.max(25, Math.round(curAvgOrder * 0.06));
    const liftTotal = liftPerOrder * curOrders;
    actions.push({
        when: 'En cada pedido',
        title: `Elevar el importe medio (+${_pdfEur(liftPerOrder)} por pedido)`,
        detail: `Tu importe medio actual es ${_pdfEur(curAvgOrder)}. Ofrecer 1–2 referencias complementarias o completar exposición en cada visita sube el total sin más kilómetros.`,
        impact: `Impacto anual: +${_pdfEur(liftTotal)}`,
        col: PDF_COL.primaryDark
    });

    const estProspectsConvert = Math.max(4, Math.min(12, Math.round(activeProspects * 0.25) || 6));
    const avgNewClientVal = newClients.length > 0 ? Math.max(600, Math.round(newTotal / newClients.length)) : Math.max(600, Math.round(curAvgOrder * 2));
    const prosImpact = estProspectsConvert * avgNewClientVal;
    const prosZoneTxt = Object.entries(prosByZone).filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${_pdfZonePretty(k)}: ${v}`).join(', ');
    actions.push({
        when: 'Meses valle',
        title: `Convertir Posibles Clientes (${activeProspects} activos)`,
        detail: `Dedica media jornada en meses flojos a prospectos abiertos${prosZoneTxt ? ` (${prosZoneTxt})` : ''}. Cerrar ${estProspectsConvert} nuevas tiendas al año suma cartera duradera.`,
        impact: `Meta captación: +${_pdfEur(prosImpact)}`,
        col: PDF_COL.greenBright
    });

    const objTarget = scenarios[1].target;
    const totalW = quarters.reduce((s, q) => s + q.avgWeight, 0) || 100;
    const quarterAdvice = [
        'Toma de contacto anual, revisión de clientes sin pedido y prospección antes de primavera.',
        'Preparación de campaña fuerte: surtido en cuentas Top 15, novedades y seguimiento semanal.',
        'Consolidación de temporada: reposiciones ágiles y cuidado del importe medio por pedido.',
        'Cierre de año: rematar objetivos (4%/5%), fidelizar clientes nuevos y planificar enero.'
    ];
    const qSortedIdx = [...quarters].sort((a, b) => a.avgWeight - b.avgWeight);
    const lowQIdx = qSortedIdx[0].idx;
    const peakQIdx = qSortedIdx[3].idx;
    const quarterlyPlan = quarters.map((q, i) => {
        const normW = (q.avgWeight / totalW) * 100;
        const suggested = Math.round((objTarget * normW) / 100);
        let tag = 'Consolidación';
        let tip = quarterAdvice[i];
        if (i === lowQIdx) {
            tag = 'Valle | Prospección';
            tip = 'Trimestre más suave: ideal para recuperar tiendas, visitar Posibles Clientes y ampliar surtido.';
        } else if (i === peakQIdx) {
            tag = 'Pico | Máximo foco';
            tip = 'Tu trimestre más fuerte: reposiciones rápidas, visitas al día y cuidar el importe medio.';
        }
        return { ...q, normW, suggested, tag, tip };
    });

    return {
        targetYear,
        prevYear,
        nextYear,
        hasPrev: Boolean(prev && prev.total > 0),
        isRecordYear,
        totalCur: cur.total,
        totalPrev: prev ? prev.total : 0,
        diffTotal,
        pctTotal,
        curOrders,
        prevOrders,
        curClients: allCurClients.length,
        prevClients: allPrevClients.length,
        retainedCount,
        retentionRate,
        top10Share,
        curAvgOrder,
        prevAvgOrder,
        avgOrderPct,
        totalInvoiceCur,
        totalInvoicePrev,
        goal3,
        goal4,
        goal5,
        monthsAt3,
        monthsAt4,
        monthsAt5,
        totalCommission,
        historyYears,
        monthly,
        quarters,
        bestMonth,
        worstMonth,
        zones,
        topClients,
        newClients,
        prevNewClientsCount,
        gains,
        drops,
        lostClients,
        lostTotal,
        excludedClosedPrev,
        excludedClosedTotal,
        dropsTotal,
        gainsTotal,
        newTotal,
        prospects: { total: prosList.length, active: activeProspects, byStatus: prosByStatus, byZone: prosByZone },
        well,
        fair,
        bad,
        improve,
        verdict,
        verdictColor,
        scenarios,
        conclusionParagraph: conclusionParts.join(' '),
        actions: actions.slice(0, 5),
        quarterlyPlan
    };
}

function _drawAnnualPdfDocument(d) {
    const jsPDFCtor = (window.jspdf && window.jspdf.jsPDF) || window.jsPDF;
    if (!jsPDFCtor) throw new Error('La librería jsPDF no está disponible todavía.');

    const doc = new jsPDFCtor({ orientation: 'portrait', unit: 'mm', format: 'a4' });
    const PW = 210;
    const PH = 297;
    const M = 12;
    const CW = PW - M * 2; // 186 mm
    const todayStr = new Date().toLocaleDateString('es-ES');
    const pageIndexMap = {};

    let y = 0;

    const addSectionTitle = (title, accent = PDF_COL.primary, fontSize = 11.4) => {
        if (y > PH - 26) { doc.addPage(); y = 16; }
        doc.setFillColor(...accent);
        doc.roundedRect(M, y, 3, 5.8, 0.8, 0.8, 'F');
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(fontSize);
        doc.setTextColor(...PDF_COL.navy);
        doc.text(_pdfTxt(title), M + 5, y + 4.5);
        y += 8.5;
    };

    const ensureSpace = (needed) => {
        if (y + needed > PH - 15) {
            doc.addPage();
            y = 14;
            return true;
        }
        return false;
    };

    const drawPageHeaderBand = (eyebrow, title, rightLabel, compact = false) => {
        const bh = compact ? 15.5 : 18.5;
        doc.setFillColor(...PDF_COL.primary);
        doc.rect(0, 0, PW, bh, 'F');
        doc.setFillColor(...PDF_COL.primaryDark);
        doc.rect(0, bh - 2.3, PW, 2.3, 'F');
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(7.4);
        doc.setTextColor(224, 242, 254);
        doc.text(_pdfTxt(eyebrow.toUpperCase()), M, compact ? 5.8 : 6.8);
        doc.setFontSize(compact ? 11.8 : 12.6);
        doc.setTextColor(255, 255, 255);
        doc.text(_pdfTxt(title), M, compact ? 11.2 : 13.0);
        if (rightLabel) {
            doc.setFont('helvetica', 'bold');
            doc.setFontSize(8.2);
            doc.setTextColor(224, 242, 254);
            doc.text(_pdfTxt(rightLabel), PW - M, compact ? 10.8 : 12.4, { align: 'right' });
        }
        y = compact ? 20.5 : 24.5;
    };

    const drawGenRow = (cols, cells, rowY, opts = {}) => {
        const {
            isHeader = false,
            isTotal = false,
            zebra = false,
            colorCols = {},
            fontSize = 7.4,
            headerFontSize = 7.4,
            rowH = 6.2,
            wrapCols = []
        } = opts;

        // Calcular altura dinámica si alguna columna permite varias líneas
        let maxLines = 1;
        const wrappedMap = {};
        if (!isHeader && wrapCols.length > 0) {
            doc.setFont('helvetica', 'normal');
            doc.setFontSize(fontSize);
            wrapCols.forEach(ci => {
                const lines = doc.splitTextToSize(_pdfTxt(cells[ci]), cols[ci].w - 3.2);
                wrappedMap[ci] = lines;
                if (lines.length > maxLines) maxLines = lines.length;
            });
        }
        const rh = isHeader ? 6.8 : Math.max(isTotal ? 6.6 : rowH, 2.8 + maxLines * (fontSize * 0.44 + 0.6));

        if (isHeader) {
            doc.setFillColor(...PDF_COL.slateDark);
            doc.rect(M, rowY, CW, rh, 'F');
            doc.setTextColor(255, 255, 255);
            doc.setFont('helvetica', 'bold');
            doc.setFontSize(headerFontSize);
        } else if (isTotal) {
            doc.setFillColor(224, 242, 254);
            doc.rect(M, rowY, CW, rh, 'F');
            doc.setTextColor(...PDF_COL.primaryDeep);
            doc.setFont('helvetica', 'bold');
            doc.setFontSize(fontSize + 0.1);
        } else {
            if (zebra) {
                doc.setFillColor(...PDF_COL.surface);
                doc.rect(M, rowY, CW, rh, 'F');
            }
            doc.setTextColor(...PDF_COL.slateDark);
            doc.setFont('helvetica', 'normal');
            doc.setFontSize(fontSize);
        }

        let cx = M;
        cols.forEach((col, i) => {
            const tx = col.align === 'right' ? cx + col.w - 1.5 : (col.align === 'center' ? cx + col.w / 2 : cx + 1.5);
            if (!isHeader && colorCols[i]) {
                doc.setTextColor(...colorCols[i]);
                doc.setFont('helvetica', 'bold');
            } else if (!isHeader && !isTotal) {
                doc.setTextColor(...PDF_COL.slateDark);
                doc.setFont('helvetica', 'normal');
            }

            if (!isHeader && wrappedMap[i] && wrappedMap[i].length > 1) {
                const lineStep = fontSize * 0.42 + 0.5;
                let ly = rowY + 3.9;
                wrappedMap[i].forEach(ln => {
                    doc.text(ln, tx, ly, { align: col.align });
                    ly += lineStep;
                });
            } else {
                const raw = _pdfTxt(cells[i]);
                const txt = isHeader ? raw : _pdfFitText(doc, raw, col.w - 2.8);
                const textY = isHeader ? (rowY + 4.6) : (rowY + (rh / 2) + (fontSize * 0.14));
                doc.text(txt, tx, textY, { align: col.align });
            }
            cx += col.w;
        });
        return rowY + rh;
    };

    const deltaColor = (val) => {
        if (val > 0.01) return PDF_COL.green;
        if (val < -0.01) return PDF_COL.red;
        return PDF_COL.muted;
    };

    // ════════════════════════════════════════════════════════
    // PÁGINA 1 — PORTADA EJECUTIVA Y BALANCE GENERAL
    // ════════════════════════════════════════════════════════
    doc.setFillColor(...PDF_COL.primary);
    doc.rect(0, 0, PW, 40, 'F');
    doc.setFillColor(...PDF_COL.primaryDark);
    doc.rect(0, 35, PW, 5, 'F');
    doc.setFillColor(34, 197, 94);
    doc.rect(0, 39, PW, 1.3, 'F');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.2);
    doc.setTextColor(224, 242, 254);
    doc.text(_pdfTxt('APP VENTAS | LOLO SERANTES | INFORME EJECUTIVO'), M, 10.5);

    doc.setTextColor(255, 255, 255);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(20.5);
    doc.text(_pdfTxt(`INFORME ANUAL ${d.targetYear}`), M, 20.5);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9.4);
    const spanTxt = d.historyYears.length > 0
        ? `Rango histórico: ${d.historyYears[0].year}–${d.targetYear}  |  Ejercicio 01/01/${d.targetYear} – 31/12/${d.targetYear}`
        : `Ejercicio 01/01/${d.targetYear} – 31/12/${d.targetYear}`;
    doc.text(_pdfTxt(spanTxt), M, 27.2);
    doc.text(_pdfTxt(`Balance completo, diagnóstico comercial y plan de mejora para ${d.nextYear}  |  ${todayStr}`), M, 32.8);

    // Chip de valoración global
    doc.setFillColor(...d.verdictColor);
    doc.roundedRect(PW - M - 48, 12, 48, 12.5, 3, 3, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9.4);
    doc.setTextColor(255, 255, 255);
    doc.text(_pdfTxt(d.verdict), PW - M - 24, 19.6, { align: 'center' });

    if (d.isRecordYear) {
        doc.setFillColor(254, 249, 195);
        doc.roundedRect(PW - M - 48, 26.5, 48, 6.4, 2, 2, 'F');
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(7);
        doc.setTextColor(133, 77, 14);
        doc.text(_pdfTxt('MÁXIMO HISTÓRICO'), PW - M - 24, 30.8, { align: 'center' });
    }

    y = 44;
    addSectionTitle('Resumen Ejecutivo de Indicadores');

    const kpis = [
        {
            label: 'VENTAS EN PEDIDOS',
            value: _pdfEur(d.totalCur),
            sub: d.hasPrev ? `${_pdfSignedEur(d.diffTotal)} (${_pdfFmtPct(d.pctTotal)}) vs ${d.prevYear}` : `Ejercicio ${d.targetYear}`,
            accent: PDF_COL.primary,
            subCol: d.hasPrev ? deltaColor(d.diffTotal) : PDF_COL.muted
        },
        {
            label: 'FACTURACIÓN REAL',
            value: d.totalInvoiceCur > 0 ? _pdfEur(d.totalInvoiceCur) : 'Sin dato',
            sub: d.totalInvoicePrev > 0 ? `${_pdfSignedEur(d.totalInvoiceCur - d.totalInvoicePrev)} (${_pdfFmtPct(_pdfPct(d.totalInvoiceCur, d.totalInvoicePrev))}) vs ${d.prevYear}` : 'Según Facturación Real',
            accent: [14, 165, 233],
            subCol: d.totalInvoicePrev > 0 ? deltaColor(d.totalInvoiceCur - d.totalInvoicePrev) : PDF_COL.muted
        },
        {
            label: 'N.º DE PEDIDOS',
            value: `${d.curOrders}`,
            sub: d.hasPrev ? `${d.curOrders - d.prevOrders >= 0 ? '+' : ''}${d.curOrders - d.prevOrders} vs ${d.prevOrders} en ${d.prevYear}` : 'Pedidos con importe > 0',
            accent: [37, 99, 235],
            subCol: d.hasPrev ? deltaColor(d.curOrders - d.prevOrders) : PDF_COL.muted
        },
        {
            label: 'IMPORTE MEDIO / PEDIDO',
            value: _pdfEur(d.curAvgOrder),
            sub: d.hasPrev ? `${_pdfFmtPct(d.avgOrderPct)} (${_pdfEur(d.prevAvgOrder)} en ${d.prevYear})` : 'Importe medio anual',
            accent: [147, 51, 234],
            subCol: d.hasPrev ? deltaColor(d.curAvgOrder - d.prevAvgOrder) : PDF_COL.muted
        },
        {
            label: 'CLIENTES CON COMPRA',
            value: `${d.curClients}`,
            sub: d.hasPrev ? `${d.curClients - d.prevClients >= 0 ? '+' : ''}${d.curClients - d.prevClients} vs ${d.prevClients} en ${d.prevYear}` : 'Clientes activos',
            accent: [234, 88, 12],
            subCol: d.hasPrev ? deltaColor(d.curClients - d.prevClients) : PDF_COL.muted
        },
        {
            label: 'CLIENTES NUEVOS',
            value: `${d.newClients.length}`,
            sub: `Aportan ${_pdfEur(d.newTotal)}` + (d.hasPrev ? ` (vs ${d.prevNewClientsCount})` : ''),
            accent: PDF_COL.greenBright,
            subCol: PDF_COL.green
        }
    ];

    const kw = (CW - 6) / 3;
    const kh = 22.5;
    kpis.forEach((k, idx) => {
        const col = idx % 3;
        const row = Math.floor(idx / 3);
        const kx = M + col * (kw + 3);
        const ky = y + row * (kh + 3.5);
        doc.setFillColor(...PDF_COL.surface);
        doc.setDrawColor(...PDF_COL.lightBorder);
        doc.roundedRect(kx, ky, kw, kh, 2.5, 2.5, 'FD');
        doc.setFillColor(...k.accent);
        doc.rect(kx, ky + 3, 2, kh - 6, 'F');
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(7.4);
        doc.setTextColor(...PDF_COL.muted);
        doc.text(_pdfTxt(k.label), kx + 4.5, ky + 6.5);
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(14.5);
        doc.setTextColor(...PDF_COL.navy);
        doc.text(_pdfTxt(k.value), kx + 4.5, ky + 14.3);
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(7.3);
        doc.setTextColor(...k.subCol);
        doc.text(_pdfFitText(doc, k.sub, kw - 7), kx + 4.5, ky + 20.1);
    });
    y += 2 * (kh + 3.5) + 4;

    // Objetivos y Comisiones
    addSectionTitle('Cumplimiento de Objetivos y Comisiones', [16, 185, 129]);
    const refSales = d.totalInvoiceCur > 0 ? d.totalInvoiceCur : d.totalCur;
    const tiers = [
        { lbl: 'Meta 3%', target: d.goal3, col: [245, 158, 11], months: d.monthsAt3 },
        { lbl: 'Meta 4%', target: d.goal4, col: [14, 165, 233], months: d.monthsAt4 },
        { lbl: 'Meta 5%', target: d.goal5, col: PDF_COL.greenBright, months: d.monthsAt5 }
    ];
    const gBoxH = d.totalCommission > 0 ? 34 : 26;
    doc.setFillColor(...PDF_COL.surface);
    doc.setDrawColor(...PDF_COL.lightBorder);
    doc.roundedRect(M, y, CW, gBoxH, 2.5, 2.5, 'FD');

    tiers.forEach((t, i) => {
        const ty = y + 7.2 + i * 8;
        const pct = t.target > 0 ? Math.min(100, (refSales / t.target) * 100) : 0;
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(8.4);
        doc.setTextColor(...PDF_COL.slateDark);
        doc.text(_pdfTxt(t.lbl), M + 4.5, ty);
        const bx = M + 22;
        const bw = CW - 96;
        doc.setFillColor(...PDF_COL.lightBorder);
        doc.roundedRect(bx, ty - 3.4, bw, 4, 1.5, 1.5, 'F');
        if (pct > 0) {
            doc.setFillColor(...t.col);
            doc.roundedRect(bx, ty - 3.4, Math.max(2, (bw * pct) / 100), 4, 1.5, 1.5, 'F');
        }
        const statusTxt = t.target > 0
            ? `${_pdfEur(t.target)} (${pct.toFixed(1).replace('.', ',')}%)`
            : 'Sin configurar';
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(8);
        doc.setTextColor(...PDF_COL.slate);
        doc.text(_pdfTxt(statusTxt), bx + bw + 3.5, ty);
        if (t.months > 0) {
            doc.setFont('helvetica', 'bold');
            doc.setFontSize(7.4);
            doc.setTextColor(...t.col);
            doc.text(_pdfTxt(`${t.months} m.`), PW - M - 4.5, ty, { align: 'right' });
        }
    });

    if (d.totalCommission > 0) {
        doc.setFillColor(220, 252, 231);
        doc.roundedRect(M + 4, y + 26.5, CW - 8, 5.6, 1.5, 1.5, 'F');
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(8.2);
        doc.setTextColor(...PDF_COL.green);
        doc.text(_pdfTxt(`Comisiones acumuladas del año (sobre Facturación Real): ${_pdfEur(d.totalCommission)}`), M + 7, y + 30.4);
    }
    y += gBoxH + 5;

    // Evolución histórica multi-año
    if (d.historyYears.length > 0) {
        addSectionTitle('Evolución Histórica Multi-Año', [37, 99, 235]);
        const chH = 41.5;
        doc.setFillColor(255, 255, 255);
        doc.setDrawColor(...PDF_COL.lightBorder);
        doc.roundedRect(M, y, CW, chH, 2.5, 2.5, 'FD');

        const maxVal = Math.max(1, ...d.historyYears.map(h => h.total));
        const innerW = CW - 20;
        const slotW = innerW / d.historyYears.length;
        const barW = Math.min(24, slotW * 0.54);
        const baseLineY = y + chH - 12.5;
        const maxBarH = chH - 24;

        doc.setDrawColor(203, 213, 225);
        doc.line(M + 10, baseLineY, PW - M - 10, baseLineY);

        d.historyYears.forEach((h, i) => {
            const cx = M + 10 + i * slotW + slotW / 2;
            const bh = Math.max(2, (h.total / maxVal) * maxBarH);
            const isCur = h.year === d.targetYear;
            doc.setFillColor(isCur ? 0 : 148, isCur ? 158 : 163, isCur ? 227 : 184);
            doc.roundedRect(cx - barW / 2, baseLineY - bh, barW, bh, 1.5, 1.5, 'F');
            doc.setFont('helvetica', 'bold');
            doc.setFontSize(8);
            doc.setTextColor(isCur ? 2 : 51, isCur ? 132 : 65, isCur ? 199 : 85);
            doc.text(_pdfTxt(_pdfEur(h.total)), cx, baseLineY - bh - 2.2, { align: 'center' });
            doc.setFontSize(8.8);
            doc.text(String(h.year), cx, baseLineY + 5, { align: 'center' });
            if (h.pctYoY !== null) {
                doc.setFont('helvetica', 'bold');
                doc.setFontSize(7.2);
                doc.setTextColor(...(h.pctYoY >= 0 ? PDF_COL.greenBright : PDF_COL.redBright));
                doc.text(_pdfTxt(_pdfFmtPct(h.pctYoY)), cx, baseLineY + 9, { align: 'center' });
            }
        });
        y += chH + 5;
    }

    // Salud de Cartera (3 tarjetas)
    addSectionTitle('Salud de la Cartera y Prospección', [147, 51, 234]);
    const hw = (CW - 6) / 3;
    const hh = 22.5;
    const retVal = d.retentionRate !== null ? `${d.retentionRate.toFixed(1).replace('.', ',')}%` : 'Sin dato';
    const retSub = d.retentionRate !== null ? `${d.retainedCount} de ${d.prevClients} repitieron` : `Base de ${d.targetYear}`;
    const retCol = d.retentionRate === null ? PDF_COL.muted : (d.retentionRate >= 85 ? PDF_COL.green : (d.retentionRate >= 75 ? PDF_COL.amber : PDF_COL.red));
    const riskTxt = d.top10Share >= 45 ? 'Dependencia alta' : (d.top10Share >= 30 ? 'Equilibrada' : 'Muy diversificada');
    const riskCol = d.top10Share >= 45 ? PDF_COL.red : (d.top10Share >= 30 ? PDF_COL.amber : PDF_COL.green);

    const healthCards = [
        { title: `RETENCIÓN VS ${d.prevYear}`, val: retVal, sub: retSub, col: retCol, bg: PDF_COL.surface, border: PDF_COL.lightBorder },
        { title: 'PESO DEL TOP 10', val: `${d.top10Share.toFixed(1).replace('.', ',')}%`, sub: riskTxt, col: riskCol, bg: PDF_COL.surface, border: PDF_COL.lightBorder },
        { title: 'POSIBLES CLIENTES', val: `${d.prospects.active} activos`, sub: `${d.prospects.byStatus.interesado} inter. | ${d.prospects.byStatus.visitado} visit. | ${d.prospects.byStatus.nuevo} nuev.`, col: [126, 34, 206], bg: [250, 245, 255], border: [233, 213, 255] }
    ];
    healthCards.forEach((hc, idx) => {
        const hx = M + idx * (hw + 3);
        doc.setFillColor(...hc.bg);
        doc.setDrawColor(...hc.border);
        doc.roundedRect(hx, y, hw, hh, 2.5, 2.5, 'FD');
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(7.2);
        doc.setTextColor(...PDF_COL.muted);
        doc.text(_pdfTxt(hc.title), hx + 4, y + 6.4);
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(13.8);
        doc.setTextColor(...hc.col);
        doc.text(_pdfTxt(hc.val), hx + 4, y + 14.5);
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(7.2);
        doc.setTextColor(...PDF_COL.slate);
        doc.text(_pdfFitText(doc, hc.sub, hw - 7), hx + 4, y + 20.5);
    });
    const indexSlotY = y + hh + 3.5;

    // ════════════════════════════════════════════════════════
    // PÁGINA 2 — DIAGNÓSTICO + MES A MES + TRIMESTRES
    // ════════════════════════════════════════════════════════
    doc.addPage();
    pageIndexMap.diag = doc.internal.getCurrentPageInfo().pageNumber;
    drawPageHeaderBand(`Informe Anual ${d.targetYear}`, `Diagnóstico Comercial y Evolución Mensual`, `${d.prevYear} vs ${d.targetYear}`, true);

    const drawDiagBox = (title, items, bg, border, titleColor) => {
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(8.2);
        const wrapped = [];
        items.forEach(it => {
            const lines = doc.splitTextToSize(`- ${_pdfTxt(it)}`, CW - 10);
            lines.forEach(ln => wrapped.push(ln));
        });
        const lineStep = 4.0;
        const boxH = Math.max(13.5, 9.2 + wrapped.length * lineStep);
        ensureSpace(boxH + 2.5);
        doc.setFillColor(...bg);
        doc.setDrawColor(...border);
        doc.roundedRect(M, y, CW, boxH, 2.2, 2.2, 'FD');
        doc.setFillColor(...titleColor);
        doc.circle(M + 4.8, y + 4.8, 1.6, 'F');
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(8.6);
        doc.setTextColor(...titleColor);
        doc.text(_pdfTxt(title), M + 8.6, y + 5.9);
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(8.2);
        doc.setTextColor(...PDF_COL.slateDark);
        let ty = y + 10.6;
        wrapped.forEach(ln => {
            doc.text(ln, M + 4.8, ty);
            ty += lineStep;
        });
        y += boxH + 2.4;
    };

    drawDiagBox('LO QUE HA IDO BIEN', d.well, PDF_COL.greenBg, PDF_COL.greenBorder, PDF_COL.green);
    drawDiagBox('LO QUE HA IDO REGULAR', d.fair, PDF_COL.amberBg, PDF_COL.amberBorder, PDF_COL.amber);
    drawDiagBox('LO QUE HA IDO MAL', d.bad, PDF_COL.redBg, PDF_COL.redBorder, PDF_COL.red);
    drawDiagBox(`OPORTUNIDADES DE MEJORA PARA ${d.nextYear}`, d.improve, PDF_COL.blueBg, PDF_COL.blueBorder, PDF_COL.primaryDeep);

    y += 1.5;
    ensureSpace(120);
    addSectionTitle(`Comparativa Mes a Mes (${d.prevYear} vs ${d.targetYear})`, [37, 99, 235]);

    const mChH = 38;
    doc.setFillColor(255, 255, 255);
    doc.setDrawColor(...PDF_COL.lightBorder);
    doc.roundedRect(M, y, CW, mChH, 2.5, 2.5, 'FD');
    const maxM = Math.max(1, ...d.monthly.map(m => Math.max(m.cur, m.prev)));
    const mSlot = (CW - 12) / 12;
    const mBase = y + mChH - 7.8;
    const mMaxH = mChH - 16.8;
    doc.setDrawColor(203, 213, 225);
    doc.line(M + 6, mBase, PW - M - 6, mBase);

    d.monthly.forEach((mm, idx) => {
        const sx = M + 6 + idx * mSlot;
        const bw = mSlot * 0.34;
        const ph = mm.prev > 0 ? Math.max(1, (mm.prev / maxM) * mMaxH) : 0;
        const ch = mm.cur > 0 ? Math.max(1, (mm.cur / maxM) * mMaxH) : 0;
        const isBest = d.bestMonth && d.bestMonth.idx === idx;
        const isWorst = d.worstMonth && d.worstMonth.idx === idx && mm.cur > 0;
        if (ph > 0) {
            doc.setFillColor(203, 213, 225);
            doc.rect(sx + mSlot * 0.14, mBase - ph, bw, ph, 'F');
        }
        if (ch > 0) {
            if (isBest) doc.setFillColor(...PDF_COL.greenBright);
            else if (isWorst) doc.setFillColor(...PDF_COL.amberBright);
            else doc.setFillColor(...PDF_COL.primary);
            doc.rect(sx + mSlot * 0.50, mBase - ch, bw, ch, 'F');
            doc.setFont('helvetica', 'bold');
            doc.setFontSize(6.6);
            doc.setTextColor(...(isBest ? PDF_COL.green : (isWorst ? PDF_COL.amber : PDF_COL.primaryDeep)));
            doc.text(_pdfEurCompact(mm.cur), sx + mSlot * 0.67, mBase - ch - 1.3, { align: 'center' });
        }
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(7.2);
        doc.setTextColor(...PDF_COL.slate);
        doc.text(mm.short, sx + mSlot / 2, mBase + 4.4, { align: 'center' });
    });
    // Leyenda compacta
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(6.9);
    doc.setFillColor(203, 213, 225); doc.rect(PW - M - 82, y + 2.4, 3, 2.5, 'F');
    doc.setTextColor(...PDF_COL.muted); doc.text(String(d.prevYear), PW - M - 78, y + 4.6);
    doc.setFillColor(...PDF_COL.primary); doc.rect(PW - M - 66, y + 2.4, 3, 2.5, 'F');
    doc.text(String(d.targetYear), PW - M - 62, y + 4.6);
    doc.setFillColor(...PDF_COL.greenBright); doc.rect(PW - M - 50, y + 2.4, 3, 2.5, 'F');
    doc.text('Mejor mes', PW - M - 46, y + 4.6);
    doc.setFillColor(...PDF_COL.amberBright); doc.rect(PW - M - 26, y + 2.4, 3, 2.5, 'F');
    doc.text('Más flojo', PW - M - 22, y + 4.6);
    y += mChH + 2.8;

    const mCols = [
        { lbl: 'Mes', w: 22, align: 'left' },
        { lbl: String(d.prevYear), w: 22, align: 'right' },
        { lbl: String(d.targetYear), w: 22, align: 'right' },
        { lbl: 'Dif.', w: 22, align: 'right' },
        { lbl: '%', w: 15, align: 'right' },
        { lbl: 'Ped.', w: 12, align: 'right' },
        { lbl: 'Importe', w: 20, align: 'right' },
        { lbl: 'Fact. Real', w: 24, align: 'right' },
        { lbl: 'Comisión', w: 27, align: 'right' }
    ];
    y = drawGenRow(mCols, mCols.map(c => c.lbl), y, { isHeader: true, headerFontSize: 7.4 });
    d.monthly.forEach((mm, idx) => {
        y = drawGenRow(mCols, [
            mm.full,
            _pdfEur(mm.prev),
            _pdfEur(mm.cur),
            _pdfSignedEur(mm.diff),
            _pdfFmtPct(mm.pct),
            String(mm.orders),
            mm.orders > 0 ? _pdfEur(mm.avgOrder) : '-',
            mm.invoice > 0 ? _pdfEur(mm.invoice) : '-',
            mm.comm > 0 ? `${_pdfEur(mm.comm)} (${mm.commPct}%)` : '-'
        ], y, {
            zebra: idx % 2 === 1,
            fontSize: 7.4,
            rowH: 5.8,
            colorCols: {
                3: deltaColor(mm.diff),
                4: mm.pct !== null ? deltaColor(mm.pct) : PDF_COL.green
            }
        });
    });
    y = drawGenRow(mCols, [
        'TOTAL',
        _pdfEur(d.totalPrev),
        _pdfEur(d.totalCur),
        _pdfSignedEur(d.diffTotal),
        _pdfFmtPct(d.pctTotal),
        String(d.curOrders),
        _pdfEur(d.curAvgOrder),
        d.totalInvoiceCur > 0 ? _pdfEur(d.totalInvoiceCur) : '-',
        d.totalCommission > 0 ? _pdfEur(d.totalCommission) : '-'
    ], y, { isTotal: true, fontSize: 7.4 });

    doc.setFont('helvetica', 'italic');
    doc.setFontSize(7.1);
    doc.setTextColor(...PDF_COL.muted);
    doc.text(_pdfTxt('Nota: la columna "Importe" muestra el importe medio por pedido de cada mes (Total ventas / N.º de pedidos).'), M, y + 3.8);

    // ════════════════════════════════════════════════════════
    // PÁGINA 3 — TRIMESTRES, COMUNIDADES Y TOP 15 CLIENTES
    // ════════════════════════════════════════════════════════
    doc.addPage();
    pageIndexMap.zones = doc.internal.getCurrentPageInfo().pageNumber;
    drawPageHeaderBand(`Informe Anual ${d.targetYear}`, `Trimestres, Comunidades y Principales Clientes`, `${d.curClients} clientes activos`, true);

    addSectionTitle(`Resumen por Trimestres (${d.prevYear} vs ${d.targetYear})`, [16, 185, 129]);
    const qCols = [
        { lbl: 'Trimestre', w: 38, align: 'left' },
        { lbl: 'Peso año', w: 22, align: 'right' },
        { lbl: String(d.prevYear), w: 28, align: 'right' },
        { lbl: String(d.targetYear), w: 28, align: 'right' },
        { lbl: 'Diferencia', w: 26, align: 'right' },
        { lbl: '% YoY', w: 22, align: 'right' },
        { lbl: 'Pedidos', w: 22, align: 'right' }
    ];
    y = drawGenRow(qCols, qCols.map(c => c.lbl), y, { isHeader: true, headerFontSize: 7.6 });
    d.quarters.forEach((q, idx) => {
        y = drawGenRow(qCols, [
            q.label,
            q.share.toFixed(1).replace('.', ',') + '%',
            _pdfEur(q.prev),
            _pdfEur(q.cur),
            _pdfSignedEur(q.diff),
            _pdfFmtPct(q.pct),
            String(q.orders)
        ], y, {
            zebra: idx % 2 === 1,
            fontSize: 7.8,
            rowH: 6.4,
            colorCols: {
                4: deltaColor(q.diff),
                5: q.pct !== null ? deltaColor(q.pct) : PDF_COL.green
            }
        });
    });

    y += 3.2;
    addSectionTitle(`Análisis por Comunidad (${d.prevYear} vs ${d.targetYear})`, [37, 99, 235]);
    const zCols = [
        { lbl: 'Zona', w: 20, align: 'left' },
        { lbl: 'Peso', w: 12, align: 'right' },
        { lbl: String(d.prevYear), w: 20, align: 'right' },
        { lbl: String(d.targetYear), w: 20, align: 'right' },
        { lbl: 'Dif.', w: 19, align: 'right' },
        { lbl: '%', w: 13, align: 'right' },
        { lbl: 'Cli.', w: 14, align: 'right' },
        { lbl: 'Ped.', w: 14, align: 'right' },
        { lbl: 'Diagnóstico', w: 54, align: 'left' }
    ];
    y = drawGenRow(zCols, zCols.map(c => c.lbl), y, { isHeader: true, headerFontSize: 7.3 });
    d.zones.forEach((z, idx) => {
        y = drawGenRow(zCols, [
            z.label,
            z.share.toFixed(1).replace('.', ',') + '%',
            _pdfEur(z.prevAmount),
            _pdfEur(z.amount),
            _pdfSignedEur(z.diff),
            _pdfFmtPct(z.pct),
            `${z.pCli}->${z.cCli}`,
            `${z.pOrd}->${z.cOrd}`,
            z.reason
        ], y, {
            zebra: idx % 2 === 1,
            fontSize: 7.3,
            rowH: 6.4,
            wrapCols: [8],
            colorCols: {
                4: deltaColor(z.diff),
                5: z.pct !== null ? deltaColor(z.pct) : PDF_COL.green
            }
        });
    });

    doc.setFont('helvetica', 'italic');
    doc.setFontSize(7.1);
    doc.setTextColor(...PDF_COL.muted);
    const zHelpLines = doc.splitTextToSize(
        _pdfTxt(`Cómo leer Diagnóstico: indica qué cambió frente a ${d.prevYear} en clientes con compra, n.º de pedidos e importe medio por pedido (si suben clientes y pedidos pero baja la venta, el motivo es un menor importe medio por pedido).`),
        CW
    );
    let zhy = y + 3.6;
    zHelpLines.forEach(ln => { doc.text(ln, M, zhy); zhy += 3.3; });
    y = zhy + 2.5;

    d.zones.forEach(z => {
        const col = PDF_ZONE_COLORS[z.key] || PDF_COL.muted;
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(8);
        doc.setTextColor(...PDF_COL.slateDark);
        doc.text(_pdfTxt(z.label), M, y + 3.5);
        const bx = M + 25;
        const bw = CW - 64;
        doc.setFillColor(...PDF_COL.lightBorder);
        doc.roundedRect(bx, y, bw, 4.4, 1.5, 1.5, 'F');
        if (z.share > 0) {
            doc.setFillColor(...col);
            doc.roundedRect(bx, y, Math.max(2, (bw * z.share) / 100), 4.4, 1.5, 1.5, 'F');
        }
        doc.setFontSize(7.8);
        doc.setTextColor(...col);
        doc.text(_pdfTxt(`${_pdfEur(z.amount)} (${z.share.toFixed(1).replace('.', ',')}%)`), bx + bw + 3, y + 3.5);
        y += 6.0;
    });

    y += 3.2;
    addSectionTitle(`Top 15 Clientes de ${d.targetYear}`, [234, 88, 12]);
    const tCols = [
        { lbl: 'Pos.', w: 9, align: 'center' },
        { lbl: 'Cliente', w: 56, align: 'left' },
        { lbl: 'Zona', w: 20, align: 'left' },
        { lbl: 'Ped.', w: 11, align: 'right' },
        { lbl: 'Importe', w: 19, align: 'right' },
        { lbl: String(d.prevYear), w: 21, align: 'right' },
        { lbl: String(d.targetYear), w: 21, align: 'right' },
        { lbl: '% YoY', w: 16, align: 'right' },
        { lbl: 'Peso', w: 13, align: 'right' }
    ];
    y = drawGenRow(tCols, tCols.map(c => c.lbl), y, { isHeader: true, headerFontSize: 7.3 });
    d.topClients.forEach((c, idx) => {
        y = drawGenRow(tCols, [
            String(idx + 1),
            c.name,
            _pdfZonePretty(c.zone),
            String(c.orders),
            _pdfEur(c.orders > 0 ? c.amount / c.orders : 0),
            c.prevAmount > 0 ? _pdfEur(c.prevAmount) : '-',
            _pdfEur(c.amount),
            _pdfFmtPct(c.pct),
            c.share.toFixed(1).replace('.', ',') + '%'
        ], y, {
            zebra: idx % 2 === 1,
            fontSize: 7.3,
            rowH: 5.4,
            colorCols: {
                7: c.pct !== null ? deltaColor(c.pct) : PDF_COL.green
            }
        });
    });

    y += 3.5;
    doc.setFillColor(...PDF_COL.surface);
    doc.setDrawColor(...PDF_COL.lightBorder);
    doc.roundedRect(M, y, CW, 11, 2, 2, 'FD');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.9);
    doc.setTextColor(...PDF_COL.slateDark);
    const top15Share = d.topClients.reduce((s, c) => s + c.share, 0);
    doc.text(_pdfTxt(`Concentración de cartera: el Top 10 representa el ${d.top10Share.toFixed(1).replace('.', ',')}% y el Top 15 el ${top15Share.toFixed(1).replace('.', ',')}% de la venta total de ${d.targetYear}.`), M + 4.5, y + 6.7);

    // ════════════════════════════════════════════════════════
    // PÁGINA 4 — MAYORES SUBIDAS Y MAYORES CAÍDAS
    // ════════════════════════════════════════════════════════
    doc.addPage();
    pageIndexMap.moves = doc.internal.getCurrentPageInfo().pageNumber;
    drawPageHeaderBand(`Informe Anual ${d.targetYear}`, `Movimientos de Cartera: Subidas y Caídas`, `Base ${d.prevYear}`, true);

    const mvCols = [
        { lbl: 'Cliente', w: 66, align: 'left' },
        { lbl: 'Población', w: 34, align: 'left' },
        { lbl: String(d.prevYear), w: 25, align: 'right' },
        { lbl: String(d.targetYear), w: 25, align: 'right' },
        { lbl: 'Dif.', w: 21, align: 'right' },
        { lbl: '%', w: 15, align: 'right' }
    ];

    addSectionTitle(`Mayores Subidas del Año (Top 10 | +${_pdfEur(d.gainsTotal)} en ${d.gains.length} clientes)`, PDF_COL.greenBright);
    if (d.gains.length === 0) {
        doc.setFontSize(8.4); doc.setTextColor(...PDF_COL.muted);
        doc.text(_pdfTxt('Sin datos comparativos suficientes frente al año anterior.'), M, y + 4); y += 10;
    } else {
        y = drawGenRow(mvCols, mvCols.map(c => c.lbl), y, { isHeader: true, headerFontSize: 7.7 });
        d.gains.slice(0, 10).forEach((c, idx) => {
            y = drawGenRow(mvCols, [c.name, c.loc || _pdfZonePretty(c.zone), _pdfEur(c.prevAmount), _pdfEur(c.amount), _pdfSignedEur(c.diff), _pdfFmtPct(c.pct)], y, {
                zebra: idx % 2 === 1,
                fontSize: 7.8,
                rowH: 7.2,
                colorCols: { 4: PDF_COL.green, 5: PDF_COL.green }
            });
        });
        y += 8;
    }

    addSectionTitle(`Mayores Caídas del Año (Top 10 | -${_pdfEur(d.dropsTotal)} en ${d.drops.length} clientes)`, PDF_COL.redBright);
    if (d.drops.length === 0) {
        doc.setFontSize(8.4); doc.setTextColor(...PDF_COL.muted);
        doc.text(_pdfTxt('No se registran caídas relevantes frente al año anterior.'), M, y + 4); y += 10;
    } else {
        y = drawGenRow(mvCols, mvCols.map(c => c.lbl), y, { isHeader: true, headerFontSize: 7.7 });
        d.drops.slice(0, 10).forEach((c, idx) => {
            y = drawGenRow(mvCols, [c.name, c.loc || _pdfZonePretty(c.zone), _pdfEur(c.prevAmount), _pdfEur(c.amount), _pdfSignedEur(c.diff), _pdfFmtPct(c.pct)], y, {
                zebra: idx % 2 === 1,
                fontSize: 7.8,
                rowH: 7.2,
                colorCols: { 4: PDF_COL.red, 5: PDF_COL.red }
            });
        });
    }

    y += 7;
    doc.setFillColor(...PDF_COL.amberBg);
    doc.setDrawColor(...PDF_COL.amberBorder);
    doc.roundedRect(M, y, CW, 17, 2.5, 2.5, 'FD');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.3);
    doc.setTextColor(...PDF_COL.amber);
    doc.text(_pdfTxt('Nota sobre clientes cerrados o jubilados'), M + 5, y + 6.2);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.9);
    doc.setTextColor(...PDF_COL.slateDark);
    const closedSummaryTxt = d.excludedClosedPrev && d.excludedClosedPrev.length > 0
        ? `Excluidos automáticamente de Caídas, Recuperar y Oportunidades: ${d.excludedClosedPrev.length} clientes marcados como Cerrado/Jubilado/ZZ (${_pdfEur(d.excludedClosedTotal)} en ${d.prevYear}; sus importes sí siguen sumados en los totales históricos).`
        : `Para excluir tiendas que han cerrado o se han jubilado, entra en Clientes -> Limpieza y márcalas como Cerrado o Jubilado (sus ventas pasadas seguirán sumando en los totales).`;
    const closedNote = doc.splitTextToSize(_pdfTxt(closedSummaryTxt), CW - 10);
    let cny = y + 10.6;
    closedNote.forEach(ln => { doc.text(ln, M + 5, cny); cny += 3.8; });

    // ════════════════════════════════════════════════════════
    // PÁGINA 5 — CLIENTES PERDIDOS Y CLIENTES NUEVOS
    // ════════════════════════════════════════════════════════
    doc.addPage();
    pageIndexMap.recovery = doc.internal.getCurrentPageInfo().pageNumber;
    drawPageHeaderBand(`Informe Anual ${d.targetYear}`, `Clientes sin Pedido en ${d.targetYear} y Nuevas Altas`, `Acción comercial`, true);

    addSectionTitle(`Clientes sin Pedido / a Recuperar (${d.lostClients.length} | ${_pdfEur(d.lostTotal)} en ${d.prevYear})`, [234, 88, 12]);
    const lCols = [
        { lbl: 'Cliente', w: 66, align: 'left' },
        { lbl: 'Población', w: 36, align: 'left' },
        { lbl: 'Zona', w: 24, align: 'left' },
        { lbl: 'Teléfono', w: 32, align: 'left' },
        { lbl: String(d.prevYear), w: 28, align: 'right' }
    ];
    if (d.lostClients.length === 0) {
        doc.setFontSize(8.4); doc.setTextColor(...PDF_COL.muted);
        doc.text(_pdfTxt('Todos los clientes activos del año anterior repitieron este año.'), M, y + 4); y += 10;
    } else {
        y = drawGenRow(lCols, lCols.map(c => c.lbl), y, { isHeader: true, headerFontSize: 7.7 });
        d.lostClients.slice(0, 18).forEach((c, idx) => {
            if (ensureSpace(7.5)) y = drawGenRow(lCols, lCols.map(col => col.lbl), y, { isHeader: true, headerFontSize: 7.7 });
            y = drawGenRow(lCols, [c.name, c.loc || '-', _pdfZonePretty(c.zone), c.phone || '-', _pdfEur(c.prevAmount)], y, {
                zebra: idx % 2 === 1,
                fontSize: 7.7,
                rowH: 6.4
            });
        });
        if (d.lostClients.length > 18) {
            doc.setFont('helvetica', 'italic');
            doc.setFontSize(7.4);
            doc.setTextColor(...PDF_COL.muted);
            doc.text(_pdfTxt(`Mostrando los 18 principales de ${d.lostClients.length} clientes. Lista completa en Totales -> Cómo voy -> Recuperar.`), M, y + 4.2);
            y += 7.5;
        } else {
            y += 6;
        }
    }

    ensureSpace(50);
    addSectionTitle(`Clientes Nuevos Captados (${d.newClients.length} | ${_pdfEur(d.newTotal)})`, [16, 185, 129]);
    const nCols = [
        { lbl: 'Cliente', w: 68, align: 'left' },
        { lbl: 'Población', w: 38, align: 'left' },
        { lbl: 'Alta', w: 26, align: 'left' },
        { lbl: 'Ped.', w: 18, align: 'right' },
        { lbl: 'Importe', w: 36, align: 'right' }
    ];
    if (d.newClients.length === 0) {
        doc.setFontSize(8.4); doc.setTextColor(...PDF_COL.muted);
        doc.text(_pdfTxt(`No se han registrado clientes nuevos en ${d.targetYear}.`), M, y + 4); y += 10;
    } else {
        y = drawGenRow(nCols, nCols.map(c => c.lbl), y, { isHeader: true, headerFontSize: 7.7 });
        d.newClients.slice(0, 15).forEach((c, idx) => {
            if (ensureSpace(7.5)) y = drawGenRow(nCols, nCols.map(col => col.lbl), y, { isHeader: true, headerFontSize: 7.7 });
            y = drawGenRow(nCols, [c.name, c.loc || _pdfZonePretty(c.zone), c.firstDate || '-', String(c.orders), _pdfEur(c.amount)], y, {
                zebra: idx % 2 === 1,
                fontSize: 7.7,
                rowH: 6.4,
                colorCols: { 4: PDF_COL.green }
            });
        });
        if (d.newClients.length > 15) {
            doc.setFont('helvetica', 'italic');
            doc.setFontSize(7.4);
            doc.setTextColor(...PDF_COL.muted);
            doc.text(_pdfTxt(`Mostrando los 15 principales de ${d.newClients.length} clientes nuevos en ${d.targetYear}.`), M, y + 4.2);
        }
    }

    // ════════════════════════════════════════════════════════
    // PÁGINA 6 — CONCLUSIONES Y HOJA DE RUTA PARA EL PRÓXIMO AÑO
    // ════════════════════════════════════════════════════════
    doc.addPage();
    pageIndexMap.roadmap = doc.internal.getCurrentPageInfo().pageNumber;
    drawPageHeaderBand(`Hoja de Ruta ${d.nextYear}`, `Conclusiones y Consejos para Mejorar en ${d.nextYear}`, `Plan Estratégico`, true);

    // 1. Conclusión Ejecutiva
    addSectionTitle(`1. Conclusión Ejecutiva de ${d.targetYear}`, PDF_COL.primaryDark, 10.8);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    const conclLines = doc.splitTextToSize(_pdfTxt(d.conclusionParagraph), CW - 11);
    const conclH = Math.max(19, conclLines.length * 4.3 + 8);
    doc.setFillColor(...PDF_COL.blueBg);
    doc.setDrawColor(...PDF_COL.blueBorder);
    doc.roundedRect(M, y, CW, conclH, 2.5, 2.5, 'FD');
    doc.setFillColor(...PDF_COL.primary);
    doc.rect(M, y + 2.8, 2.2, conclH - 5.6, 'F');
    doc.setTextColor(...PDF_COL.navy);
    let cty = y + 6.4;
    conclLines.forEach(ln => { doc.text(ln, M + 6, cty); cty += 4.3; });
    y += conclH + 4.5;

    // 2. Escenarios de objetivo para nextYear
    addSectionTitle(`2. Escenarios de Objetivo Sugeridos para ${d.nextYear}`, PDF_COL.greenBright, 10.8);
    const sw = (CW - 6) / 3;
    const sh = 27.5;
    d.scenarios.forEach((sc, idx) => {
        const sx = M + idx * (sw + 3);
        doc.setFillColor(...sc.bg);
        doc.setDrawColor(...sc.border);
        doc.roundedRect(sx, y, sw, sh, 2.5, 2.5, 'FD');
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(7.8);
        doc.setTextColor(...sc.col);
        doc.text(_pdfTxt(`${sc.key.toUpperCase()} (+${sc.pct}%)`), sx + 4.2, y + 6.2);
        doc.setFontSize(14.5);
        doc.setTextColor(...PDF_COL.navy);
        doc.text(_pdfTxt(_pdfEur(sc.target)), sx + 4.2, y + 14.3);
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(7.4);
        doc.setTextColor(...sc.col);
        doc.text(_pdfTxt(`+${_pdfEur(sc.diff)} sobre ${d.targetYear}`), sx + 4.2, y + 19.3);
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(7.0);
        doc.setTextColor(...PDF_COL.slate);
        doc.text(_pdfTxt(`${_pdfEur(sc.perMonth)}/mes | ${_pdfEur(sc.perQuarter)}/trim.`), sx + 4.2, y + 24);
    });
    y += sh + 4.8;

    // 3. Top 5 Acciones Prioritarias
    addSectionTitle(`3. Top 5 Acciones Prioritarias para ${d.nextYear}`, [234, 88, 12], 10.8);
    d.actions.forEach((act, idx) => {
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(7.9);
        const detLines = doc.splitTextToSize(_pdfTxt(act.detail), CW - 18);
        const aH = Math.max(16.5, 10.2 + detLines.length * 3.8);
        ensureSpace(aH + 2.2);
        doc.setFillColor(255, 255, 255);
        doc.setDrawColor(...PDF_COL.lightBorder);
        doc.roundedRect(M, y, CW, aH, 2.2, 2.2, 'FD');

        doc.setFillColor(...act.col);
        doc.circle(M + 6.2, y + aH / 2, 3.8, 'F');
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(9.2);
        doc.setTextColor(255, 255, 255);
        doc.text(String(idx + 1), M + 6.2, y + aH / 2 + 1.2, { align: 'center' });

        const badgeText = _pdfTxt(`${act.when} | ${act.impact}`);
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(6.8);
        const badgeW = Math.min(72, Math.max(42, doc.getTextWidth(badgeText) + 5.5));
        doc.setFillColor(...PDF_COL.surface);
        doc.setDrawColor(...PDF_COL.lightBorder);
        doc.roundedRect(PW - M - badgeW - 2.2, y + 2.0, badgeW, 5.4, 1.5, 1.5, 'FD');
        doc.setTextColor(...act.col);
        doc.text(badgeText, PW - M - badgeW / 2 - 2.2, y + 5.7, { align: 'center' });

        doc.setFont('helvetica', 'bold');
        doc.setFontSize(8.5);
        doc.setTextColor(...PDF_COL.navy);
        doc.text(_pdfFitText(doc, act.title, CW - badgeW - 19), M + 12.8, y + 5.8);

        doc.setFont('helvetica', 'normal');
        doc.setFontSize(7.8);
        doc.setTextColor(...PDF_COL.slate);
        let ay = y + 10.4;
        detLines.forEach(ln => { doc.text(ln, M + 12.8, ay); ay += 3.8; });
        y += aH + 2.3;
    });
    y += 2.6;

    // ════════════════════════════════════════════════════════
    // PÁGINA 7 — GUÍA ESTACIONAL, METAS POR ZONA Y CHECKLIST
    // ════════════════════════════════════════════════════════
    doc.addPage();
    pageIndexMap.guide = doc.internal.getCurrentPageInfo().pageNumber;
    drawPageHeaderBand(`Hoja de Ruta ${d.nextYear}`, `Guía Estacional, Metas por Zona y Seguimiento`, `Escenario +6%`, true);

    // 4. Guía Estacional Trimestral para nextYear
    addSectionTitle(`4. Guía Estacional Trimestral para ${d.nextYear} (Escenario +6%)`, [147, 51, 234], 11.2);
    const qtCols = [
        { lbl: 'Trimestre', w: 28, align: 'left' },
        { lbl: 'Peso hist.', w: 18, align: 'right' },
        { lbl: `Meta ${d.nextYear}`, w: 24, align: 'right' },
        { lbl: 'Foco', w: 32, align: 'left' },
        { lbl: 'Consejo comercial', w: 84, align: 'left' }
    ];
    y = drawGenRow(qtCols, qtCols.map(c => c.lbl), y, { isHeader: true, headerFontSize: 7.8 });
    d.quarterlyPlan.forEach((qp, idx) => {
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(8.0);
        const tipLines = doc.splitTextToSize(_pdfTxt(qp.tip), 80.5);
        const rh = Math.max(12, tipLines.length * 4.0 + 4.4);
        if (idx % 2 === 1) {
            doc.setFillColor(...PDF_COL.surface);
            doc.rect(M, y, CW, rh, 'F');
        }
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(8.1);
        doc.setTextColor(...PDF_COL.navy);
        doc.text(_pdfTxt(qp.label), M + 1.8, y + 6.4);
        doc.setFont('helvetica', 'normal');
        doc.setTextColor(...PDF_COL.slate);
        doc.text(_pdfTxt(`${qp.normW.toFixed(1).replace('.', ',')}%`), M + 28 + 18 - 1.5, y + 6.4, { align: 'right' });
        doc.setFont('helvetica', 'bold');
        doc.setTextColor(...PDF_COL.primaryDeep);
        doc.text(_pdfTxt(_pdfEur(qp.suggested)), M + 46 + 24 - 1.5, y + 6.4, { align: 'right' });
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(7.6);
        doc.setTextColor(...(qp.tag.includes('Pico') ? PDF_COL.green : (qp.tag.includes('Valle') ? PDF_COL.amber : PDF_COL.slate)));
        doc.text(_pdfTxt(qp.tag), M + 70 + 1.8, y + 6.4);
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(7.9);
        doc.setTextColor(...PDF_COL.slateDark);
        let ty = y + 5.0;
        tipLines.forEach(ln => { doc.text(ln, M + 102 + 1.8, ty); ty += 3.9; });
        y += rh;
    });

    // 5. Metas orientativas por Comunidad
    y += 7;
    addSectionTitle(`5. Metas Orientativas por Comunidad para ${d.nextYear}`, [37, 99, 235], 11.2);
    const zmCols = [
        { lbl: 'Zona', w: 28, align: 'left' },
        { lbl: String(d.targetYear), w: 28, align: 'right' },
        { lbl: `Meta ${d.nextYear}`, w: 28, align: 'right' },
        { lbl: 'Subida', w: 26, align: 'right' },
        { lbl: 'Enfoque recomendado', w: 76, align: 'left' }
    ];
    y = drawGenRow(zmCols, zmCols.map(c => c.lbl), y, { isHeader: true, headerFontSize: 7.8 });
    d.zones.filter(z => z.key !== 'OTRAS').forEach((z, idx) => {
        const rate = z.diff < 0 ? 1.09 : 1.05;
        const zGoal = Math.round(z.amount * rate);
        const zDiff = zGoal - z.amount;
        const zTip = z.diff < 0
            ? 'Priorizar recuperación de clientes activos y rutas agrupadas'
            : 'Mantener ritmo, reforzar Top 15 y añadir novedades';
        y = drawGenRow(zmCols, [
            z.label,
            _pdfEur(z.amount),
            _pdfEur(zGoal),
            _pdfSignedEur(zDiff),
            zTip
        ], y, {
            zebra: idx % 2 === 1,
            fontSize: 8.0,
            rowH: 7.8,
            wrapCols: [4],
            colorCols: { 2: PDF_COL.primaryDeep, 3: PDF_COL.green }
        });
    });

    // 6. Checklist de Arranque Rápido
    y += 7;
    addSectionTitle(`6. Checklist de Arranque en Enero ${d.nextYear}`, PDF_COL.green, 11.2);
    const checks = [
        `Revisar los 5 mayores clientes sin pedido en ${d.targetYear} y confirmar cuáles siguen abiertos.`,
        `Fijar los objetivos mensuales 3%, 4% y 5% de ${d.nextYear} según el escenario elegido.`,
        `Usar el aviso semanal de Alertas ("Les toca") para no perder ventanas del Calendario de Calor.`,
        `Combinar en cada ruta de enero clientes clave con 2–3 Posibles Clientes por zona.`
    ];
    const ckBoxH = 8 + checks.length * 6.4;
    doc.setFillColor(...PDF_COL.greenBg);
    doc.setDrawColor(...PDF_COL.greenBorder);
    doc.roundedRect(M, y, CW, ckBoxH, 2.5, 2.5, 'FD');
    let cky = y + 7.2;
    checks.forEach(ch => {
        doc.setDrawColor(...PDF_COL.green);
        doc.setLineWidth(0.35);
        doc.rect(M + 5, cky - 3.1, 3.5, 3.5);
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(8.6);
        doc.setTextColor(...PDF_COL.slateDark);
        doc.text(_pdfTxt(ch), M + 11.5, cky);
        cky += 6.4;
    });
    y += ckBoxH + 7;

    // 7. Notas y seguimiento trimestral
    addSectionTitle(`7. Notas de Seguimiento y Tiendas Cerradas / Jubiladas`, PDF_COL.muted, 11.2);
    const noteBoxH = Math.min(46, Math.max(28, PH - 18 - y));
    doc.setFillColor(255, 255, 255);
    doc.setDrawColor(...PDF_COL.lightBorder);
    doc.roundedRect(M, y, CW, noteBoxH, 2.5, 2.5, 'FD');
    doc.setDrawColor(226, 232, 240);
    doc.setLineWidth(0.2);
    for (let ly = y + 8; ly < y + noteBoxH - 4; ly += 7.2) {
        doc.line(M + 5, ly, PW - M - 5, ly);
    }

    // Volver a Página 1 para rellenar el Índice con los números reales de página
    doc.setPage(1);
    doc.setFillColor(...PDF_COL.blueBg);
    doc.setDrawColor(...PDF_COL.blueBorder);
    doc.roundedRect(M, indexSlotY, CW, 25.5, 2.5, 2.5, 'FD');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8);
    doc.setTextColor(...PDF_COL.primaryDeep);
    doc.text(_pdfTxt('CONTENIDO DEL INFORME'), M + 5, indexSlotY + 5.8);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.6);
    doc.setTextColor(...PDF_COL.slate);
    doc.text(_pdfTxt(`Pág. 1   Portada ejecutiva, KPIs, objetivos, evolución y salud`), M + 5, indexSlotY + 10.6);
    doc.text(_pdfTxt(`Pág. ${pageIndexMap.diag}   Diagnóstico (Bien/Regular/Mal) y mes a mes`), M + 5, indexSlotY + 15.0);
    doc.text(_pdfTxt(`Pág. ${pageIndexMap.zones}   Trimestres, comunidades y Top 15 clientes`), M + 5, indexSlotY + 19.4);
    doc.text(_pdfTxt(`Pág. ${pageIndexMap.moves}   Mayores subidas y caídas`), M + 5, indexSlotY + 23.4);
    doc.text(_pdfTxt(`Pág. ${pageIndexMap.recovery}   Sin pedido y nuevas altas`), PW - M - 5, indexSlotY + 10.6, { align: 'right' });
    doc.text(_pdfTxt(`Pág. ${pageIndexMap.roadmap}   Conclusiones y Top 5 acciones`), PW - M - 5, indexSlotY + 15.0, { align: 'right' });
    doc.text(_pdfTxt(`Pág. ${pageIndexMap.guide}   Guía estacional, metas y checklist`), PW - M - 5, indexSlotY + 19.4, { align: 'right' });

    // Pies de página en todas las páginas
    const totalPages = doc.internal.getNumberOfPages();
    for (let p = 1; p <= totalPages; p++) {
        doc.setPage(p);
        doc.setDrawColor(...PDF_COL.lightBorder);
        doc.setLineWidth(0.25);
        doc.line(M, PH - 10.5, PW - M, PH - 10.5);
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(7.6);
        doc.setTextColor(...PDF_COL.muted);
        doc.text(_pdfTxt(`App Ventas | Lolo Serantes | Informe Anual ${d.targetYear} (${todayStr})`), M, PH - 6.3);
        doc.text(_pdfTxt(`Página ${p} de ${totalPages}`), PW - M, PH - 6.3, { align: 'right' });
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
