/**
 * Lógica de Vistas Analíticas, Reportes y Objetivos
 */

function _escapeAnalyticsHtml(str) {
    if (typeof window.escapeHtml === 'function') return window.escapeHtml(str);
    return String(str ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

function _parseAnalyticsNumber(val) {
    if (typeof window.parseIntegerEuro === 'function') {
        const n = window.parseIntegerEuro(val);
        return Number.isFinite(n) ? Math.round(n) : 0;
    }
    if (typeof val === 'number') return Number.isFinite(val) ? Math.round(val) : 0;
    let s = String(val ?? '').trim().replace(/€/g, '').replace(/\s+/g, '').replace(/[^\d.,-]/g, '');
    if (!s) return 0;
    const lastComma = s.lastIndexOf(',');
    const lastDot = s.lastIndexOf('.');
    if (lastComma !== -1 && lastDot !== -1) {
        if (lastComma > lastDot) s = s.replace(/\./g, '').replace(',', '.');
        else s = s.replace(/,/g, '');
    } else if (lastComma !== -1) {
        s = s.replace(',', '.');
    } else if (lastDot !== -1) {
        const afterDot = s.slice(lastDot + 1);
        if (/^\d{1,2}$/.test(afterDot)) {
            s = s.slice(0, lastDot).replace(/\./g, '') + '.' + afterDot;
        } else {
            s = s.replace(/\./g, '');
        }
    }
    const n = parseFloat(s);
    return Number.isFinite(n) ? Math.round(n) : 0;
}

function _parseStrictAnalyticsInteger(val) {
    const rawStr = String(val ?? '').trim();
    if (!rawStr) return { valid: true, value: 0 };
    if (typeof window.parseIntegerEuro === 'function') {
        const n = window.parseIntegerEuro(rawStr);
        if (!Number.isFinite(n)) return { valid: false, value: null };
        return { valid: true, value: Math.max(0, Math.round(n)) };
    }
    let s = rawStr.replace(/€/g, '').replace(/\s+/g, '');
    if (!/^[+-]?[\d.,]+$/.test(s)) return { valid: false, value: null };
    const lastComma = s.lastIndexOf(',');
    const lastDot = s.lastIndexOf('.');
    if (lastComma !== -1 && lastDot !== -1) {
        if (lastComma > lastDot) s = s.replace(/\./g, '').replace(',', '.');
        else s = s.replace(/,/g, '');
    } else if (lastComma !== -1) {
        s = s.replace(',', '.');
    } else if (lastDot !== -1) {
        const afterDot = s.slice(lastDot + 1);
        if (/^\d{1,2}$/.test(afterDot)) {
            s = s.slice(0, lastDot).replace(/\./g, '') + '.' + afterDot;
        } else if (/^\d{3}$/.test(afterDot)) {
            s = s.replace(/\./g, '');
        } else {
            return { valid: false, value: null };
        }
    }
    const n = parseFloat(s);
    if (!Number.isFinite(n)) return { valid: false, value: null };
    return { valid: true, value: Math.max(0, Math.round(n)) };
}

function _notifyAnalytics(msg) {
    if (typeof window.showToast === 'function') {
        window.showToast(msg);
    } else {
        alert(msg);
    }
}

async function _getSalesManualOverrides() {
    try {
        if (dataManager && dataManager.db && typeof dataManager.db.get === 'function') {
            const rec = await dataManager.db.get('config', 'sales_manual_overrides');
            return (rec && rec.data && typeof rec.data === 'object') ? rec.data : {};
        }
    } catch (e) {
        console.warn('No se pudieron leer overrides manuales de ventas:', e);
    }
    return {};
}

async function _setSalesManualOverride(year, monthIdx, active) {
    try {
        if (!(dataManager && dataManager.db && typeof dataManager.db.put === 'function')) return;
        const map = await _getSalesManualOverrides();
        const yKey = String(year);
        if (!map[yKey] || typeof map[yKey] !== 'object') map[yKey] = {};
        if (active) map[yKey][monthIdx] = true;
        else delete map[yKey][monthIdx];
        await dataManager.db.put('config', { key: 'sales_manual_overrides', data: map });
    } catch (e) {
        console.warn('No se pudo guardar override manual de ventas:', e);
    }
}

function _resolveGoalsFromHistory(year, currentYear, goalsHistory, currentGoals) {
    const yKey = String(year);
    const snap = goalsHistory && goalsHistory[yKey];
    if (snap && (Array.isArray(snap.data3) || Array.isArray(snap.data4) || Array.isArray(snap.data5))) {
        return {
            data3: Array.isArray(snap.data3) ? snap.data3 : Array(12).fill(0),
            data4: Array.isArray(snap.data4) ? snap.data4 : Array(12).fill(0),
            data5: Array.isArray(snap.data5) ? snap.data5 : Array(12).fill(0)
        };
    }
    if (year === currentYear && currentGoals) {
        return {
            data3: Array.isArray(currentGoals.data3) ? currentGoals.data3 : Array(12).fill(0),
            data4: Array.isArray(currentGoals.data4) ? currentGoals.data4 : Array(12).fill(0),
            data5: Array.isArray(currentGoals.data5) ? currentGoals.data5 : Array(12).fill(0)
        };
    }
    return null;
}

function formatInputPlainNumber(val) {
    const num = Number(val);
    if (!Number.isFinite(num) || num === 0) return '0';
    return String(Math.round(num));
}

function _parseAnalyticsLocalDate(rawVal) {
    if (!rawVal) return null;
    if (rawVal instanceof Date) {
        return Number.isNaN(rawVal.getTime())
            ? null
            : new Date(rawVal.getFullYear(), rawVal.getMonth(), rawVal.getDate());
    }
    const raw = String(rawVal).trim();
    if (!raw) return null;
    const isoMatch = raw.match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (isoMatch) {
        return new Date(parseInt(isoMatch[1], 10), parseInt(isoMatch[2], 10) - 1, parseInt(isoMatch[3], 10));
    }
    const esMatch = raw.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/);
    if (esMatch) {
        return new Date(parseInt(esMatch[3], 10), parseInt(esMatch[2], 10) - 1, parseInt(esMatch[1], 10));
    }
    const d = new Date(raw);
    return Number.isNaN(d.getTime()) ? null : new Date(d.getFullYear(), d.getMonth(), d.getDate());
}

// --- TOTALES ---
async function _computeTotalesSnapshot() {
    const orders = await dataManager.getOrders();
    const clients = await dataManager.getClients();
    const lookup = dataManager.buildClientLookup(clients);
    
    // Facturación Real (del año actual)
    const history = await dataManager.getInvoiceHistory();
    const currentYear = new Date().getFullYear();
    const salesThisYear = history[currentYear] || Array(12).fill(0);
    const facturacionReal = salesThisYear.reduce((a, b) => a + (parseFloat(b) || 0), 0);
    
    // Objetivos (del año actual explícito)
    const goals = await dataManager.getDetailedGoals(currentYear);
    const goal3 = (goals.data3 || []).reduce((a, b) => a + (parseFloat(b) || 0), 0);
    const goal4 = (goals.data4 || []).reduce((a, b) => a + (parseFloat(b) || 0), 0);
    const goal5 = (goals.data5 || []).reduce((a, b) => a + (parseFloat(b) || 0), 0);
    
    let target = 0, label = "3%";
    if (goal3 > 0 && facturacionReal < goal3) {
        target = goal3; label = "3%";
    } else if (goal4 > 0 && (goal3 <= 0 || facturacionReal >= goal3) && facturacionReal < goal4) {
        target = goal4; label = "4%";
    } else if (goal5 > 0) {
        target = goal5; label = "5%";
    } else if (goal4 > 0) {
        target = goal4; label = "4%";
    } else if (goal3 > 0) {
        target = goal3; label = "3%";
    }
    
    const progress = target > 0 ? Math.min(100, (facturacionReal / target) * 100).toFixed(1) : '0';
    const missing = target > 0 ? Math.max(0, target - facturacionReal) : 0;

    // --- CÁLCULOS ESTADÍSTICAS GENERALES ---
    const ordersThisYear = orders.filter(o => getYearFromDate(o.dateISO || o.date) === currentYear);
    const relevantOrders = ordersThisYear.filter(o => (parseFloat(o.amount !== undefined ? o.amount : o["Importe"]) || 0) > 0);
    
    const totalPedidosCount = relevantOrders.length;
    const totalPedidosAmount = relevantOrders.reduce((sum, o) => {
        return sum + (parseFloat(o.amount !== undefined ? o.amount : o["Importe"]) || 0);
    }, 0);
    const clientsWithPurchaseMap = new Map();
    relevantOrders.forEach(o => {
        const c = dataManager.resolveClientForOrder(o, lookup);
        const key = c ? `code_${c.code}` : `shop_${normalizeTextKey(o.shop || o["Cliente"])}`;
        const amt = parseFloat(o.amount !== undefined ? o.amount : o["Importe"]) || 0;
        const rawDate = o.dateISO || o.date || '';
        const dObj = _parseAnalyticsLocalDate(rawDate);
        const dTime = dObj ? dObj.getTime() : 0;
        if (!clientsWithPurchaseMap.has(key)) {
            clientsWithPurchaseMap.set(key, {
                code: c ? String(c.code || '') : '',
                name: c ? (c.name || o.shop || o["Cliente"] || 'Cliente') : (o.shop || o["Cliente"] || 'Cliente'),
                location: c ? (c.location || '') : '',
                province: c ? (c.province || '') : '',
                amount: 0,
                orders: 0,
                lastDateISO: rawDate,
                lastTime: dTime
            });
        }
        const entry = clientsWithPurchaseMap.get(key);
        entry.amount += amt;
        entry.orders++;
        if (dTime >= entry.lastTime) {
            entry.lastTime = dTime;
            entry.lastDateISO = rawDate;
        }
    });
    const clientsWithPurchaseList = Array.from(clientsWithPurchaseMap.values()).sort((a, b) => b.amount - a.amount);
    const clientsWithPurchaseCount = clientsWithPurchaseList.length;
    const averageOrderAmount = totalPedidosCount > 0 ? (totalPedidosAmount / totalPedidosCount) : 0;
    
    // Clientes Nuevos
    const PLACEHOLDER_NAMES = ['CLIENTE ERROR LOLO ASTURIAS', 'CLIENTE ERROR', 'ERROR CLIENTE'];
    let newClientsCount = 0;
    const countedNewShops = new Set();
    const newClientsMap = new Map();
    ordersThisYear.forEach(o => {
        const isNew = o.persistedIsNewClient || o["Nuevo Cliente?"] === "SI";
        const shopName = (o.shop || o["Cliente"] || '').trim().toUpperCase();
        if (!isNew || !shopName) return;
        const c = dataManager.resolveClientForOrder(o, lookup);
        const isPlaceholder = PLACEHOLDER_NAMES.includes(shopName);
        const dedupeKey = isPlaceholder
            ? `__placeholder__${o.id}`
            : (c ? `code_${c.code}` : normalizeTextKey(shopName));
        const purchaseKey = isPlaceholder
            ? null
            : (c ? `code_${c.code}` : `shop_${normalizeTextKey(shopName)}`);
        const amt = parseFloat(o.amount !== undefined ? o.amount : o["Importe"]) || 0;
        const rawDate = o.dateISO || o.date || '';
        const dObj = _parseAnalyticsLocalDate(rawDate);
        const dTime = dObj ? dObj.getTime() : 0;
        if (!countedNewShops.has(dedupeKey)) {
            newClientsCount++;
            countedNewShops.add(dedupeKey);
            newClientsMap.set(dedupeKey, {
                code: c ? String(c.code || '') : '',
                name: c ? (c.name || o.shop || o["Cliente"] || 'Cliente') : (o.shop || o["Cliente"] || 'Cliente'),
                location: c ? (c.location || '') : '',
                province: c ? (c.province || '') : '',
                firstDateISO: rawDate,
                firstTime: dTime,
                purchaseKey,
                amount: amt,
                orders: amt > 0 ? 1 : 0
            });
        } else {
            const existing = newClientsMap.get(dedupeKey);
            if (existing) {
                existing.amount += amt;
                if (amt > 0) existing.orders++;
                if (dTime && (!existing.firstTime || dTime < existing.firstTime)) {
                    existing.firstTime = dTime;
                    existing.firstDateISO = rawDate;
                }
            }
        }
    });
    newClientsMap.forEach(item => {
        if (item.purchaseKey && clientsWithPurchaseMap.has(item.purchaseKey)) {
            const realTotals = clientsWithPurchaseMap.get(item.purchaseKey);
            item.amount = realTotals.amount;
            item.orders = realTotals.orders;
        }
    });
    const newClientsList = Array.from(newClientsMap.values()).sort((a, b) =>
        String(a.name || '').localeCompare(String(b.name || ''), 'es', { sensitivity: 'base' })
    );

    // Por Provincias (incluye OTRAS / SIN PROV. si existen pedidos fuera de las 4 zonas)
    const PROVINCES = ['ASTURIAS', 'CANTABRIA', 'LEÓN', 'GALICIA'];
    const OTHER_PROV = 'OTRAS / SIN PROV.';
    const statsProv = {};
    PROVINCES.forEach(p => statsProv[p] = { amount: 0, orders: 0, ordersList: [] });
    statsProv[OTHER_PROV] = { amount: 0, orders: 0, ordersList: [] };

    ordersThisYear.forEach(o => {
        const c = dataManager.resolveClientForOrder(o, lookup);
        const amt = parseFloat(o.amount !== undefined ? o.amount : o["Importe"]) || 0;
        let bucket = OTHER_PROV;
        if (c && c.province) {
            const rawProv = normalizeTextKey(c.province).toUpperCase();
            let p = rawProv;
            if (rawProv === 'LEON' || rawProv === 'PALENCIA') p = 'LEÓN';
            else if (
                rawProv === 'LUGO' ||
                rawProv === 'GALICIA' ||
                rawProv === 'A CORUNA' ||
                rawProv === 'CORUNA' ||
                rawProv === 'LA CORUNA' ||
                rawProv === 'OURENSE' ||
                rawProv === 'ORENSE' ||
                rawProv === 'PONTEVEDRA'
            ) {
                p = 'GALICIA';
            }
            if (PROVINCES.includes(p)) {
                bucket = p;
            }
        }
        statsProv[bucket].amount += amt;
        if (amt > 0) {
            statsProv[bucket].orders++;
            statsProv[bucket].ordersList.push({
                order: o,
                client: c,
                amount: amt
            });
        }
    });

    const displayProvinces = (statsProv[OTHER_PROV].amount > 0 || statsProv[OTHER_PROV].orders > 0)
        ? [...PROVINCES, OTHER_PROV]
        : PROVINCES;

    const cache = {
        year: currentYear,
        provinces: statsProv,
        newClients: newClientsList,
        clientsWithPurchase: clientsWithPurchaseList,
        totalPedidosAmount
    };
    window._totalesDrilldownCache = cache;

    return {
        currentYear,
        facturacionReal,
        target,
        label,
        progress,
        missing,
        displayProvinces,
        statsProv,
        newClientsCount,
        clientsWithPurchaseCount,
        totalPedidosCount,
        averageOrderAmount,
        cache
    };
}

async function renderTotales(isBack = false) {
    if (typeof updateHistoryState === 'function') updateHistoryState('totales', isBack);
    const app = document.getElementById('app');
    const informeBtnHtml = `
        <button type="button" class="totales-diag-header-btn" onclick="renderDiagnostico()" aria-label="Abrir Cómo voy">
            <span class="material-icons-round">insights</span>
            <span>Cómo voy</span>
        </button>
    `;
    const headerHtml = getCommonHeaderHtml('Totales', { extraAction: informeBtnHtml });

    const snap = await _computeTotalesSnapshot();
    const {
        currentYear,
        facturacionReal,
        target,
        label,
        progress,
        missing,
        displayProvinces,
        statsProv,
        newClientsCount,
        clientsWithPurchaseCount,
        totalPedidosCount,
        averageOrderAmount
    } = snap;

    let contentHtml = '<main class="totales-main">';
    
    // Titulo Resumen
    contentHtml += '<h2 class="section-title">Resumen de Ventas</h2>';

    // Tarjeta Azul Destacada
    contentHtml += `
        <div class="sales-summary-card mb-4">
            <div class="card-header">
                <p class="label">Facturación Ventas Real</p>
                <div class="trend-icon">
                    <span class="material-icons-round">trending_up</span>
                </div>
            </div>
            <h2 class="total-amount">${formatCurrency(Math.round(facturacionReal))}</h2>
            
            <div class="goal-details">
                <div class="flex justify-between items-center mb-1">
                    <p class="missing-text">${target > 0 ? `Faltan ${formatCurrency(Math.round(missing))} para el Objetivo ${label}` : 'Sin objetivos anuales configurados'}</p>
                    <span class="percentage-badge">${progress}%</span>
                </div>
                <p class="meta-label">${target > 0 ? `META ${label}: ${formatCurrency(Math.round(target))}` : 'META: —'}</p>
                <div class="progress-bar-container">
                    <div class="progress-bar-fill" style="width: ${progress}%"></div>
                </div>
            </div>
        </div>
    `;

    // Grid Provincias (Grid 2x2; si hay OTRAS / SIN PROV. se añade tarjeta extra)
    const provTotalSum = displayProvinces.reduce((s, p) => s + (statsProv[p].amount || 0), 0);
    contentHtml += '<div class="grid grid-cols-2 gap-2 totales-provinces-grid">';
    displayProvinces.forEach(p => {
        let colorClass = 'val-blue';
        let toneClass = 'is-blue';
        if (p === 'ASTURIAS') { colorClass = 'val-blue'; toneClass = 'is-blue'; }
        if (p === 'CANTABRIA') { colorClass = 'val-red'; toneClass = 'is-red'; }
        if (p === 'LEÓN') { colorClass = 'val-purple'; toneClass = 'is-purple'; }
        if (p === 'GALICIA') { colorClass = 'val-cyan'; toneClass = 'is-cyan'; }
        if (p === 'OTRAS / SIN PROV.') { colorClass = 'val-purple'; toneClass = 'is-purple'; }

        const amt = statsProv[p].amount || 0;
        const pctRaw = provTotalSum > 0 ? (amt / provTotalSum) * 100 : 0;
        const pctLabel = pctRaw.toFixed(1).replace('.', ',');
        const barWidth = Math.max(pctRaw > 0 ? 4 : 0, Math.min(100, pctRaw)).toFixed(1);

        contentHtml += `
            <button type="button" class="province-card is-clickable ${toneClass}" data-province="${_escapeAnalyticsHtml(p)}" onclick="openTotalesProvinceOrders(this.dataset.province)" title="Ver pedidos de ${_escapeAnalyticsHtml(p)}">
                <div class="province-card-head">
                    <span class="province-name">${p}</span>
                    <span class="material-icons-round totales-card-chev" aria-hidden="true">chevron_right</span>
                </div>
                <div class="province-amount ${colorClass}">${formatCurrency(Math.round(amt))}</div>
                <div class="province-orders">${statsProv[p].orders} pedidos · ${pctLabel}%</div>
                <div class="province-bar-track">
                    <div class="province-bar-fill ${toneClass}" style="width: ${barWidth}%;"></div>
                </div>
            </button>
        `;
    });
    contentHtml += '</div>';

    // Sección Estadísticas Generales
    contentHtml += '<h2 class="section-title">Estadísticas Generales</h2>';
    contentHtml += `
        <div class="grid grid-cols-2 gap-2 totales-metrics-grid">
            <button type="button" class="metric-card is-clickable" onclick="openTotalesNewClients()" title="Ver clientes nuevos de ${currentYear}">
                <div class="metric-card-head">
                    <span class="metric-label">CLIENTES NUEVOS</span>
                    <span class="material-icons-round totales-card-chev" aria-hidden="true">chevron_right</span>
                </div>
                <p class="metric-value-line text-green-value">${newClientsCount} <span class="unit">clientes</span></p>
            </button>
            <button type="button" class="metric-card is-clickable" onclick="openTotalesActiveClients()" title="Ver clientes con compra en ${currentYear}">
                <div class="metric-card-head">
                    <span class="metric-label">CLIENTES CON COMPRA</span>
                    <span class="material-icons-round totales-card-chev" aria-hidden="true">chevron_right</span>
                </div>
                <p class="metric-value-line text-orange-value">${clientsWithPurchaseCount} <span class="unit">clientes</span></p>
            </button>
            <div class="metric-card">
                <div class="metric-card-head">
                    <span class="metric-label">TOTAL PEDIDOS (${currentYear})</span>
                </div>
                <p class="metric-value-line text-blue-value">${totalPedidosCount} <span class="unit">pedidos</span></p>
            </div>
            <div class="metric-card">
                <div class="metric-card-head">
                    <span class="metric-label">IMPORTE MEDIO / PEDIDO</span>
                </div>
                <p class="metric-value-line text-purple-value">${formatCurrency(Math.round(averageOrderAmount))}</p>
            </div>
        </div>
    `;

    contentHtml += '</main>';
    contentHtml += renderBottomNav('totales');
    app.innerHTML = headerHtml + contentHtml; if(window.restoreScroll) window.restoreScroll();
}

function _formatTotalesShortDate(rawVal) {
    const d = _parseAnalyticsLocalDate(rawVal);
    if (!d) return '--/--/--';
    return `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}/${String(d.getFullYear()).slice(-2)}`;
}

function _getTotalesProvinceTone(province) {
    if (province === 'ASTURIAS') return 'is-blue';
    if (province === 'CANTABRIA') return 'is-red';
    if (province === 'LEÓN') return 'is-purple';
    if (province === 'GALICIA') return 'is-cyan';
    return 'is-blue';
}

function _ensureTotalesDetailStylesAndHeader(title, summaryLeft, summaryRight, placeholder, toneClass) {
    const headerHtml = getCommonHeaderHtml(title, {
        showBack: true,
        backFn: 'renderTotales(true)'
    });
    return `
        ${headerHtml}
        <main class="totales-detail-main view-enter">
            <div class="totales-detail-sticky">
                <div class="totales-detail-top-row">
                    <button type="button" class="totales-back-btn" onclick="renderTotales(true)">
                        <span class="material-icons-round">arrow_back</span>
                        <span>Volver a Totales</span>
                    </button>
                    <span class="totales-detail-badge ${toneClass}">${_escapeAnalyticsHtml(summaryRight)}</span>
                </div>
                <div class="totales-detail-summary ${toneClass}">
                    <span>${summaryLeft}</span>
                </div>
                <div class="pro-search-bar totales-detail-search">
                    <span class="material-icons-round pro-search-icon">search</span>
                    <input type="text" id="totalesDetailSearchInput" class="pro-search-input" placeholder="${_escapeAnalyticsHtml(placeholder)}" oninput="filterTotalesDetailList(this.value)" onkeydown="if(event.key==='Enter') this.blur()">
                    <div class="pro-search-actions">
                        <button type="button" id="clearTotalesDetailSearchBtn" class="pro-search-clear-btn" style="display: none;" onclick="clearTotalesDetailSearch()" title="Borrar búsqueda">
                            <span class="material-icons-round">close</span>
                        </button>
                    </div>
                </div>
            </div>
            <div id="totalesDetailList" class="totales-detail-list">
    `;
}

async function _ensureTotalesCache() {
    if (!window._totalesDrilldownCache) {
        await _computeTotalesSnapshot();
    }
    return window._totalesDrilldownCache;
}

async function openTotalesProvinceOrders(province) {
    const cache = await _ensureTotalesCache();
    const provData = cache?.provinces?.[province];
    if (!provData) return renderTotales(true);

    const year = cache.year || new Date().getFullYear();
    const toneClass = _getTotalesProvinceTone(province);
    const items = (provData.ordersList || []).slice().sort((a, b) => {
        const yA = parseInt(String(a.order.id || '').split('-')[0], 10) || 0;
        const yB = parseInt(String(b.order.id || '').split('-')[0], 10) || 0;
        if (yB !== yA) return yB - yA;
        return (b.order.displayId || 0) - (a.order.displayId || 0);
    });

    if (typeof updateHistoryState === 'function') updateHistoryState('totales_detail', false);
    if (typeof window.injectPedidoModals === 'function') window.injectPedidoModals();

    const app = document.getElementById('app');
    let html = _ensureTotalesDetailStylesAndHeader(
        province,
        `<strong>${provData.orders}</strong> ${provData.orders === 1 ? 'pedido' : 'pedidos'} en ${year}`,
        formatCurrency(Math.round(provData.amount)),
        'Buscar tienda, población o nº pedido...',
        toneClass
    );

    if (items.length === 0) {
        html += `<div class="totales-detail-empty">No hay pedidos registrados en ${_escapeAnalyticsHtml(province)} en ${year}</div>`;
    } else {
        html += items.map(({ order, client, amount }) => {
            const shortDate = _formatTotalesShortDate(order.dateISO || order.date);
            const loc = client?.location ? String(client.location).trim() : '';
            const shop = client?.name || order.shop || order["Cliente"] || 'Cliente';
            let statusCls = 'is-almacen';
            let statusText = 'Almacén';
            if (order.facturadoTodo) {
                statusCls = 'is-servido';
                statusText = 'Facturado';
            } else if (order.noTampo) {
                statusCls = 'is-tampo';
                statusText = 'Falta Tampo';
            }
            const searchKey = normalizeTextKey(`${order.displayId || ''} ${shop} ${loc} ${shortDate} ${statusText} ${Math.round(amount)}`);
            const orderIdAttr = _escapeAnalyticsHtml(String(order.id ?? ''));
            return `
                <button type="button" class="totales-detail-item ${statusCls}" data-search="${_escapeAnalyticsHtml(searchKey)}" data-order-id="${orderIdAttr}" onclick="if(typeof window.openEditOrderModal==='function') window.openEditOrderModal(this.dataset.orderId)">
                    <div class="totales-item-main">
                        <div class="totales-item-top">
                            <span class="totales-num-pill">${_escapeAnalyticsHtml(String(order.displayId || '—'))}</span>
                            <span class="totales-item-name">${_escapeAnalyticsHtml(shop)}</span>
                        </div>
                        <div class="totales-item-meta">
                            <span>${shortDate}</span>
                            ${loc ? `<span>· ${_escapeAnalyticsHtml(loc)}</span>` : ''}
                            <span class="totales-status-chip ${statusCls}">${statusText}</span>
                        </div>
                    </div>
                    <div class="totales-item-right">
                        <span class="totales-item-amount">${formatCurrency(Math.round(amount))}</span>
                    </div>
                </button>
            `;
        }).join('');
    }

    html += `</div></main>${renderBottomNav('totales')}`;
    app.innerHTML = html;
    app.scrollTop = 0;
    if (window.activeCurrentNav) window.activeCurrentNav('totales');
}

async function openTotalesNewClients() {
    const cache = await _ensureTotalesCache();
    const list = cache?.newClients || [];
    const year = cache?.year || new Date().getFullYear();
    const totalAmt = list.reduce((s, c) => s + (parseFloat(c.amount) || 0), 0);

    if (typeof updateHistoryState === 'function') updateHistoryState('totales_detail', false);
    if (typeof window.injectClientModals === 'function') window.injectClientModals();

    const app = document.getElementById('app');
    let html = _ensureTotalesDetailStylesAndHeader(
        'Clientes Nuevos',
        `<strong>${list.length}</strong> ${list.length === 1 ? 'cliente nuevo' : 'clientes nuevos'} en ${year}`,
        formatCurrency(Math.round(totalAmt)),
        'Buscar cliente o población...',
        'is-green'
    );

    if (list.length === 0) {
        html += `<div class="totales-detail-empty">Aún no hay clientes nuevos registrados en ${year}</div>`;
    } else {
        html += list.map(c => {
            const firstDate = c.firstDateISO ? _formatTotalesShortDate(c.firstDateISO) : '';
            const searchKey = normalizeTextKey(`${c.name} ${c.location} ${c.province} ${c.code}`);
            const codeAttr = _escapeAnalyticsHtml(c.code || '');
            const hasCode = Boolean(c.code);
            return `
                <button type="button" class="totales-detail-item ${hasCode ? '' : 'is-static'}" data-search="${_escapeAnalyticsHtml(searchKey)}" data-client-code="${codeAttr}" ${hasCode ? `onclick="if(typeof window.openClientDetailModal==='function') window.openClientDetailModal(this.dataset.clientCode)"` : 'disabled'}>
                    <div class="totales-item-main">
                        <div class="totales-item-top">
                            <span class="totales-item-name">${_escapeAnalyticsHtml(c.name)}</span>
                        </div>
                        <div class="totales-item-meta">
                            ${c.location ? `<span>${_escapeAnalyticsHtml(c.location)}</span>` : ''}
                            ${firstDate && firstDate !== '--/--/--' ? `<span>· Alta ${firstDate}</span>` : ''}
                            <span class="totales-status-chip is-green">Nuevo</span>
                        </div>
                    </div>
                    <div class="totales-item-right">
                        <span class="totales-item-amount is-green">${formatCurrency(Math.round(c.amount || 0))}</span>
                        <span class="totales-item-sub">${c.orders || 0} ${c.orders === 1 ? 'ped.' : 'peds.'}</span>
                    </div>
                </button>
            `;
        }).join('');
    }

    html += `</div></main>${renderBottomNav('totales')}`;
    app.innerHTML = html;
    app.scrollTop = 0;
    if (window.activeCurrentNav) window.activeCurrentNav('totales');
}

async function openTotalesActiveClients() {
    const cache = await _ensureTotalesCache();
    const list = cache?.clientsWithPurchase || [];
    const year = cache?.year || new Date().getFullYear();
    const totalAmt = list.reduce((s, c) => s + (parseFloat(c.amount) || 0), 0);

    if (typeof updateHistoryState === 'function') updateHistoryState('totales_detail', false);
    if (typeof window.injectClientModals === 'function') window.injectClientModals();

    const app = document.getElementById('app');
    let html = _ensureTotalesDetailStylesAndHeader(
        'Clientes Compra',
        `<strong>${list.length}</strong> ${list.length === 1 ? 'cliente' : 'clientes'} con compra en ${year}`,
        formatCurrency(Math.round(totalAmt)),
        'Buscar cliente o población...',
        'is-orange'
    );

    if (list.length === 0) {
        html += `<div class="totales-detail-empty">No hay clientes con compra en ${year}</div>`;
    } else {
        html += list.map((c, idx) => {
            const lastDate = c.lastDateISO ? _formatTotalesShortDate(c.lastDateISO) : '';
            const searchKey = normalizeTextKey(`${c.name} ${c.location} ${c.province} ${c.code}`);
            const codeAttr = _escapeAnalyticsHtml(c.code || '');
            const hasCode = Boolean(c.code);
            return `
                <button type="button" class="totales-detail-item ${hasCode ? '' : 'is-static'}" data-search="${_escapeAnalyticsHtml(searchKey)}" data-client-code="${codeAttr}" ${hasCode ? `onclick="if(typeof window.openClientDetailModal==='function') window.openClientDetailModal(this.dataset.clientCode)"` : 'disabled'}>
                    <div class="totales-rank-pill">${idx + 1}</div>
                    <div class="totales-item-main">
                        <div class="totales-item-top">
                            <span class="totales-item-name">${_escapeAnalyticsHtml(c.name)}</span>
                        </div>
                        <div class="totales-item-meta">
                            ${c.location ? `<span>${_escapeAnalyticsHtml(c.location)}</span>` : ''}
                            ${lastDate && lastDate !== '--/--/--' ? `<span>· Últ. ${lastDate}</span>` : ''}
                        </div>
                    </div>
                    <div class="totales-item-right">
                        <span class="totales-item-amount is-orange">${formatCurrency(Math.round(c.amount || 0))}</span>
                        <span class="totales-item-sub">${c.orders || 0} ${c.orders === 1 ? 'ped.' : 'peds.'}</span>
                    </div>
                </button>
            `;
        }).join('');
    }

    html += `</div></main>${renderBottomNav('totales')}`;
    app.innerHTML = html;
    app.scrollTop = 0;
    if (window.activeCurrentNav) window.activeCurrentNav('totales');
}

function filterTotalesDetailList(rawQuery = '') {
    const q = normalizeTextKey(rawQuery);
    const clearBtn = document.getElementById('clearTotalesDetailSearchBtn');
    if (clearBtn) clearBtn.style.display = q.length > 0 ? 'inline-flex' : 'none';

    const items = document.querySelectorAll('#totalesDetailList .totales-detail-item');
    items.forEach(el => {
        const hay = el.getAttribute('data-search') || '';
        el.style.display = (!q || hay.includes(q)) ? '' : 'none';
    });
    const listEl = document.getElementById('totalesDetailList');
    if (listEl) listEl.scrollTop = 0;
}

function clearTotalesDetailSearch() {
    const input = document.getElementById('totalesDetailSearchInput');
    if (input) {
        input.value = '';
        filterTotalesDetailList('');
        input.focus();
    }
}

// --- ALERTAS ---
let _alertsTabMode = 'ciclo'; // 'ciclo' (ciclo real aprendido) | 'fixed45' (+45 días clásico)
let _alertsFilterMode = 'due'; // En 'ciclo': 'due' (Atrasados+Semana) | 'overdue' | 'week' | 'ok'; en 'fixed45': 'all' | 'overdue' | 'ok'
let _alertsZoneFilter = 'ALL'; // 'ALL' | 'ASTURIAS' | 'CANTABRIA' | 'LEON' | 'GALICIA'

function _normAlertZone(prov) {
    const p = normalizeTextKey(prov || '').toUpperCase();
    if (p.includes('ASTURIAS') || p.includes('OVIEDO') || p.includes('GIJON')) return 'ASTURIAS';
    if (p.includes('CANTABRIA') || p.includes('SANTANDER')) return 'CANTABRIA';
    if (p.includes('LEON') || p.includes('PALENCIA') || p.includes('ZAMORA')) return 'LEON';
    if (p.includes('GALICIA') || p.includes('LUGO') || p.includes('CORUNA') || p.includes('OURENSE') || p.includes('PONTEVEDRA')) return 'GALICIA';
    return 'OTRAS';
}

function _escapeAlertHtml(val) {
    return _escapeAnalyticsHtml(val);
}

function _formatAlertShortDate(dateVal) {
    const d = _parseAnalyticsLocalDate(dateVal);
    if (!d) return '--/--/--';
    return `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}/${String(d.getFullYear()).slice(-2)}`;
}

async function renderAlertas(isBack = false) {
    if (typeof updateHistoryState === 'function') updateHistoryState('alertas', isBack);
    const app = document.getElementById('app');
    const headerHtml = getCommonHeaderHtml('Alertas de Clientes');

    const [orders, clients] = await Promise.all([
        dataManager.getOrders(),
        dataManager.getClients()
    ]);

    const isCycleMode = _alertsTabMode === 'ciclo' && typeof window.computeDueCycleSummary === 'function';
    let contentHtml = '<main class="alerts-view-main">';

    contentHtml += `
        <div class="alerts-mode-tabs" role="tablist">
            <button type="button" class="alerts-mode-tab ${isCycleMode ? 'is-active' : ''}" onclick="setAlertTabMode('ciclo')">
                <span class="material-icons-round">schedule</span>
                <span>Les toca</span>
            </button>
            <button type="button" class="alerts-mode-tab ${!isCycleMode ? 'is-active' : ''}" onclick="setAlertTabMode('fixed45')">
                <span class="material-icons-round">history</span>
                <span>+45 días</span>
            </button>
        </div>

        <div class="pro-search-bar alerts-search-bar">
            <span class="material-icons-round pro-search-icon">search</span>
            <input type="text" id="alertSearchInput" class="pro-search-input" placeholder="Buscar por tienda, población o provincia..." 
                   oninput="filterAlerts()"
                   onkeydown="if(event.key==='Enter') this.blur()">
            <div class="pro-search-actions">
                <button type="button" id="clearAlertSearchBtn" class="pro-search-clear-btn" 
                        style="display: none;" 
                        onclick="clearAlertSearch()"
                        title="Borrar búsqueda">
                    <span class="material-icons-round">close</span>
                </button>
                <button type="button" class="pro-search-mic-btn"
                        onclick="window.toggleVoiceDictation('alertSearchInput', this)"
                        title="Buscar por voz">
                    <span class="material-icons-round">mic</span>
                </button>
            </div>
        </div>
    `;

    if (isCycleMode) {
        const cycleData = window.computeDueCycleSummary(clients, orders);
        const allCycle = cycleData.all || [];
        const overdueCount = cycleData.overdue.length;
        const weekCount = cycleData.thisWeek.length;
        const okCount = cycleData.upcoming.length;

        const validModes = ['overdue', 'week', 'ok', 'due'];
        if (!validModes.includes(_alertsFilterMode)) _alertsFilterMode = 'due';

        contentHtml += `
            <div class="alerts-zone-row" role="group" aria-label="Filtrar por comunidad">
                ${[['ALL', 'Todas'], ['ASTURIAS', 'Asturias'], ['CANTABRIA', 'Cantabria'], ['LEON', 'León'], ['GALICIA', 'Galicia']].map(([key, lbl]) => `
                    <button type="button" class="alerts-zone-pill ${_alertsZoneFilter === key ? 'is-active' : ''}" data-zone="${key}" onclick="setAlertZoneFilter('${key}')">${lbl}</button>
                `).join('')}
            </div>

            <div class="alerts-filter-grid">
                <button type="button" class="alerts-filter-card is-overdue ${_alertsFilterMode === 'overdue' ? 'is-active' : ''}" data-filter="overdue" onclick="setAlertFilterMode('overdue')">
                    <span class="alerts-filter-count">${overdueCount}</span>
                    <span class="alerts-filter-label">Atrasados</span>
                </button>
                <button type="button" class="alerts-filter-card is-week ${_alertsFilterMode === 'week' ? 'is-active' : ''}" data-filter="week" onclick="setAlertFilterMode('week')">
                    <span class="alerts-filter-count">${weekCount}</span>
                    <span class="alerts-filter-label">Esta semana</span>
                </button>
                <button type="button" class="alerts-filter-card is-ok ${_alertsFilterMode === 'ok' ? 'is-active' : ''}" data-filter="ok" onclick="setAlertFilterMode('ok')">
                    <span class="alerts-filter-count">${okCount}</span>
                    <span class="alerts-filter-label">Próximos</span>
                </button>
            </div>

            <div id="alertsListContainer">
        `;

        if (allCycle.length === 0) {
            contentHtml += '<div class="alerts-empty-state">No hay suficientes pedidos recientes para calcular ciclos todavía</div>';
        } else {
            allCycle.forEach(e => {
                const statusKey = e.dueStatus; // 'overdue' | 'week' | 'ok'
                const themeClass = statusKey === 'overdue' ? 'red-theme' : (statusKey === 'week' ? 'amber-theme' : 'green-theme');
                const zoneKey = _normAlertZone(e.province);
                const searchData = _escapeAlertHtml(`${e.name} ${e.location} ${e.province}`.toLowerCase());
                const rawPhone = String(e.phone || '');
                const cleanCallPhone = rawPhone.replace(/[^\d+]/g, '');
                const cleanWaPhone = rawPhone.replace(/\D/g, '');
                const hasPhone = /\d{6,}/.test(cleanWaPhone);
                const lastDateStr = _formatAlertShortDate(e.lastOrderDate);
                const avgStr = e.lastAmount > 0 ? ` · media ${formatCurrency(Math.round(e.lastAmount))}` : '';
                const hasClientCode = e.code !== null && e.code !== undefined && String(e.code).trim() !== '';
                const codeAttr = hasClientCode
                    ? `data-client-code="${_escapeAlertHtml(String(e.code))}" onclick="openClientDetailModal(this.dataset.clientCode)"`
                    : '';

                let badgeText = e.statusBadge || '';
                const heatStripHtml = Array.isArray(e.monthLevels)
                    ? `<div class="alert-heat-strip" title="Calendario de calor Ene–Dic">${e.monthLevels.map((lvl, mIdx) => `<span class="alert-heat-cell is-l${lvl}${mIdx === e.currentMonth ? ' is-now' : ''}"></span>`).join('')}</div>`
                    : '';
                const windowsLabel = (e.windows && e.windows.length > 0)
                    ? e.windows.slice(0, 4).map(w => w.label).join(' · ')
                    : (e.mode === 'ciclo' ? 'Aprendiendo fechas (<2 años)' : '');

                contentHtml += `
                    <div class="alert-card ${themeClass}"
                         data-status="${statusKey}"
                         data-zone="${zoneKey}"
                         data-search="${searchData}"
                         ${codeAttr}>
                        <div class="alert-card-info">
                            <div class="alert-card-top">
                                <h3 class="alert-card-title">${_escapeAlertHtml(e.name)}</h3>
                                ${e.hasNotes ? '<span class="material-icons-round alert-card-pin" title="Tiene nota fija">push_pin</span>' : ''}
                            </div>
                            <div class="alert-card-meta">
                                <span class="alert-card-location">${_escapeAlertHtml(e.location || 'SIN UBICACIÓN')}</span>
                                <span class="alert-card-dot">·</span>
                                <span class="alert-card-last">Últ: ${lastDateStr} (hace ${e.daysSince}d)${avgStr}</span>
                            </div>
                            ${heatStripHtml}
                            <div class="alert-card-status-row" style="flex-wrap:wrap;gap:4px;">
                                <span class="alert-card-badge">
                                    <span class="alert-status-dot"></span>
                                    ${badgeText}
                                </span>
                                ${windowsLabel ? `<span class="alert-cycle-chip">${windowsLabel}</span>` : ''}
                            </div>
                        </div>

                        <div class="alert-card-actions">
                            ${window.renderCorpActionBtn({
                                type: 'phone',
                                onclick: hasPhone ? `window.location.href=${JSON.stringify('tel:' + cleanCallPhone)}` : '',
                                label: 'Llamar',
                                title: hasPhone ? 'Llamar' : 'Sin teléfono',
                                disabled: !hasPhone,
                                compact: true,
                                stopPropagation: true
                            })}
                            ${window.renderCorpActionBtn({
                                type: 'whatsapp',
                                onclick: hasPhone ? `window.openAppWhatsApp(${JSON.stringify(cleanWaPhone)})` : '',
                                label: 'Whatsapp',
                                title: hasPhone ? 'Whatsapp' : 'Sin teléfono',
                                disabled: !hasPhone,
                                compact: true,
                                stopPropagation: true
                            })}
                        </div>
                    </div>
                `;
            });
            contentHtml += '<div id="alertsNoMatchMsg" class="alerts-empty-state" style="display: none;">No hay clientes que coincidan con este filtro</div>';
        }
    } else {
        // Modo clásico (+45 días fijo sobre pedidos del año en curso)
        if (!['all', 'overdue', 'ok'].includes(_alertsFilterMode)) _alertsFilterMode = 'all';
        const lookup = dataManager.buildClientLookup(clients);
        const now = new Date();
        const todayLocal = new Date(now.getFullYear(), now.getMonth(), now.getDate());
        const currentYear = todayLocal.getFullYear();

        const lastPurchase = {};
        orders.forEach(o => {
            const rawDate = o.dateISO || o.date;
            if (!rawDate) return;
            if (getYearFromDate(rawDate) !== currentYear) return;
            const amt = parseFloat(o.amount) || 0;
            if (amt <= 0) return;
            const orderDate = _parseAnalyticsLocalDate(rawDate);
            if (!orderDate || orderDate > todayLocal) return;

            const c = dataManager.resolveClientForOrder(o, lookup);
            if (typeof window.isPlaceholderClient === 'function' && window.isPlaceholderClient(c || o.shop)) return;
            if (typeof window.isInactiveClient === 'function' && window.isInactiveClient(c)) return;
            const key = c ? `code_${c.code}` : `shop_${normalizeTextKey(o.shop)}`;
            const orderTime = orderDate.getTime();
            if (!lastPurchase[key] || orderTime >= lastPurchase[key].orderTime) {
                lastPurchase[key] = {
                    dateISO: rawDate,
                    orderDate,
                    orderTime,
                    amount: amt,
                    client: c,
                    fallbackShop: o.shop
                };
            }
        });

        const entries = Object.values(lastPurchase).map(item => {
            const days = Math.max(0, Math.floor((todayLocal - item.orderDate) / (1000 * 60 * 60 * 24)));
            const c = item.client;
            const primaryPhone = c ? (c.phone || c.phone2 || '') : '';
            return {
                shop: c ? c.name : item.fallbackShop,
                days,
                lastDateISO: item.dateISO,
                lastAmount: item.amount,
                phone: primaryPhone,
                hasNotes: Boolean(c && c.notes && String(c.notes).trim().length > 0),
                location: c ? c.location : '',
                province: c ? c.province : '',
                code: c ? c.code : null
            };
        }).sort((a,b) => b.days - a.days);

        const overdueCount = entries.filter(e => e.days > 45).length;
        const okCount = entries.length - overdueCount;

        contentHtml += `
            <div class="alerts-filter-grid">
                <button type="button" class="alerts-filter-card is-all ${_alertsFilterMode === 'all' ? 'is-active' : ''}" data-filter="all" onclick="setAlertFilterMode('all')">
                    <span class="alerts-filter-count">${entries.length}</span>
                    <span class="alerts-filter-label">Todos</span>
                </button>
                <button type="button" class="alerts-filter-card is-overdue ${_alertsFilterMode === 'overdue' ? 'is-active' : ''}" data-filter="overdue" onclick="setAlertFilterMode('overdue')">
                    <span class="alerts-filter-count">${overdueCount}</span>
                    <span class="alerts-filter-label">+45 días</span>
                </button>
                <button type="button" class="alerts-filter-card is-ok ${_alertsFilterMode === 'ok' ? 'is-active' : ''}" data-filter="ok" onclick="setAlertFilterMode('ok')">
                    <span class="alerts-filter-count">${okCount}</span>
                    <span class="alerts-filter-label">Al día</span>
                </button>
            </div>

            <div id="alertsListContainer">
        `;

        if (entries.length === 0) {
            contentHtml += '<div class="alerts-empty-state">Sin actividad de pedidos este año</div>';
        } else {
            entries.forEach(e => {
                const isDanger = e.days > 45;
                const statusKey = isDanger ? 'overdue' : 'ok';
                const searchData = _escapeAlertHtml(`${e.shop} ${e.location} ${e.province}`.toLowerCase());
                const rawPhone = String(e.phone || '');
                const cleanCallPhone = rawPhone.replace(/[^\d+]/g, '');
                const cleanWaPhone = rawPhone.replace(/\D/g, '');
                const hasPhone = /\d{6,}/.test(cleanWaPhone);
                const lastDateStr = _formatAlertShortDate(e.lastDateISO);
                const lastAmountStr = e.lastAmount > 0 ? ` · ${formatCurrency(Math.round(e.lastAmount))}` : '';
                const hasClientCode = e.code !== null && e.code !== undefined && String(e.code).trim() !== '';
                const codeAttr = hasClientCode
                    ? `data-client-code="${_escapeAlertHtml(String(e.code))}" onclick="openClientDetailModal(this.dataset.clientCode)"`
                    : '';

                contentHtml += `
                    <div class="alert-card ${isDanger ? 'red-theme' : 'green-theme'}" 
                         data-status="${statusKey}"
                         data-zone="ALL"
                         data-search="${searchData}"
                         ${codeAttr}>
                        
                        <div class="alert-card-info">
                            <div class="alert-card-top">
                                <h3 class="alert-card-title">${_escapeAlertHtml(e.shop)}</h3>
                                ${e.hasNotes ? '<span class="material-icons-round alert-card-pin" title="Tiene nota fija">push_pin</span>' : ''}
                            </div>
                            <div class="alert-card-meta">
                                <span class="alert-card-location">${_escapeAlertHtml(e.location || 'SIN UBICACIÓN')}</span>
                                <span class="alert-card-dot">·</span>
                                <span class="alert-card-last">Últ: ${lastDateStr}${lastAmountStr}</span>
                            </div>
                            <div class="alert-card-status-row">
                                <span class="alert-card-badge">
                                    <span class="alert-status-dot"></span>
                                    ${isDanger ? `Hace ${e.days} días (+45d)` : (e.days === 0 ? 'Al día · Hoy' : `Al día · Hace ${e.days} días`)}
                                </span>
                            </div>
                        </div>

                        <div class="alert-card-actions">
                            ${window.renderCorpActionBtn({
                                type: 'phone',
                                onclick: hasPhone ? `window.location.href=${JSON.stringify('tel:' + cleanCallPhone)}` : '',
                                label: 'Llamar',
                                title: hasPhone ? 'Llamar' : 'Sin teléfono',
                                disabled: !hasPhone,
                                compact: true,
                                stopPropagation: true
                            })}
                            ${window.renderCorpActionBtn({
                                type: 'whatsapp',
                                onclick: hasPhone ? `window.openAppWhatsApp(${JSON.stringify(cleanWaPhone)})` : '',
                                label: 'Whatsapp',
                                title: hasPhone ? 'Whatsapp' : 'Sin teléfono',
                                disabled: !hasPhone,
                                compact: true,
                                stopPropagation: true
                            })}
                        </div>
                    </div>
                `;
            });
            contentHtml += '<div id="alertsNoMatchMsg" class="alerts-empty-state" style="display: none;">No hay clientes que coincidan con este filtro</div>';
        }
    }

    contentHtml += '</div></main>';
    contentHtml += renderBottomNav('alertas');
    app.innerHTML = headerHtml + contentHtml;
    filterAlerts();
    if (window.restoreScroll) window.restoreScroll();
}

window.setAlertTabMode = function(tab) {
    _alertsTabMode = tab === 'fixed45' ? 'fixed45' : 'ciclo';
    _alertsFilterMode = _alertsTabMode === 'ciclo' ? 'due' : 'all';
    renderAlertas(true);
};

window.setAlertZoneFilter = function(zone) {
    _alertsZoneFilter = zone || 'ALL';
    document.querySelectorAll('.alerts-zone-pill').forEach(btn => {
        btn.classList.toggle('is-active', btn.getAttribute('data-zone') === _alertsZoneFilter);
    });
    filterAlerts();
};

window.openWeeklyDueAlerts = function() {
    _alertsTabMode = 'ciclo';
    _alertsFilterMode = 'due';
    _alertsZoneFilter = 'ALL';
    renderAlertas();
};

window.setAlertFilterMode = function(mode) {
    if (_alertsTabMode === 'ciclo' && _alertsFilterMode === mode) {
        _alertsFilterMode = 'due'; // volver a Atrasados + Esta semana al desmarcar
    } else {
        _alertsFilterMode = mode || (_alertsTabMode === 'ciclo' ? 'due' : 'all');
    }
    document.querySelectorAll('.alerts-filter-card').forEach(btn => {
        btn.classList.toggle('is-active', btn.getAttribute('data-filter') === _alertsFilterMode);
    });
    filterAlerts();
};

window.filterAlerts = function() {
    const input = document.getElementById('alertSearchInput');
    if (input) toggleClearSearch('alertSearchInput', 'clearAlertSearchBtn');
    
    const norm = s => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
    const filter = input ? norm(input.value) : '';
    const cards = document.querySelectorAll('#alertsListContainer .alert-card');
    let visibleCount = 0;
    
    cards.forEach(card => {
        const searchData = norm(card.getAttribute('data-search') || '');
        const status = card.getAttribute('data-status') || '';
        const zone = card.getAttribute('data-zone') || 'ALL';
        const matchesSearch = !filter || searchData.includes(filter);
        const matchesZone = _alertsTabMode !== 'ciclo' || _alertsZoneFilter === 'ALL' || zone === _alertsZoneFilter;
        const matchesStatus = _alertsFilterMode === 'all'
            || (_alertsFilterMode === 'due' ? (status === 'overdue' || status === 'week') : status === _alertsFilterMode);
        const show = matchesSearch && matchesZone && matchesStatus;
        card.style.display = show ? '' : 'none';
        if (show) visibleCount++;
    });

    const noMatchEl = document.getElementById('alertsNoMatchMsg');
    if (noMatchEl) {
        noMatchEl.style.display = cards.length > 0 && visibleCount === 0 ? 'block' : 'none';
    }
};

window.clearAlertSearch = function() {
    clearSearchField('alertSearchInput', 'clearAlertSearchBtn', () => filterAlerts());
};

// --- UTILIDADES COMPARTIDAS PARA VENTAS, FACTURACIÓN Y COMISIONES ---
const ANA_MONTHS = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];

function anaFormatNoSymbol(val) {
    return formatCurrency(Math.round(val || 0)).replace(' \u20ac', '').replace(' €', '');
}

function getAnalyticsYears(history = {}, extraYears = []) {
    const currentYear = new Date().getFullYear();
    const numericYears = new Set([currentYear]);
    Object.keys(history || {}).forEach(k => {
        const parsed = parseInt(k, 10);
        if (!Number.isNaN(parsed) && parsed >= 2000) numericYears.add(parsed);
    });
    extraYears.forEach(y => {
        const parsed = parseInt(y, 10);
        if (!Number.isNaN(parsed) && parsed >= 2000) numericYears.add(parsed);
    });

    const minYear = Math.min(...numericYears);
    const maxYear = Math.max(currentYear, ...numericYears);
    const years = [];
    for (let y = minYear; y <= maxYear; y++) years.push(y);
    return years;
}

function getMonthlyOrderTotals(allOrders = []) {
    const totals = {};
    allOrders.forEach(o => {
        const rawDate = o.dateISO || o.date;
        if (!rawDate) return;
        const d = _parseAnalyticsLocalDate(rawDate);
        if (!d) return;
        const y = d.getFullYear();
        const m = d.getMonth();
        if (!totals[y]) totals[y] = Array(12).fill(0);
        totals[y][m] += (parseFloat(o.amount) || 0);
    });
    return totals;
}

function getCommissionTierInfo(value, goals, monthIdx) {
    if (!value || value <= 0 || !goals) return null;
    const sum3 = (goals.data3 || []).reduce((a, b) => a + (parseFloat(b) || 0), 0);
    const sum4 = (goals.data4 || []).reduce((a, b) => a + (parseFloat(b) || 0), 0);
    const sum5 = (goals.data5 || []).reduce((a, b) => a + (parseFloat(b) || 0), 0);
    if (sum3 <= 0 && sum4 <= 0 && sum5 <= 0) return null;

    const g3 = (goals.data3 && parseFloat(goals.data3[monthIdx])) || 0;
    const g4 = (goals.data4 && parseFloat(goals.data4[monthIdx])) || 0;
    const g5 = (goals.data5 && parseFloat(goals.data5[monthIdx])) || 0;

    let pct = 2;
    let tierKey = 't2';
    if (g5 > 0 && value >= g5) { pct = 5; tierKey = 't5'; }
    else if (g4 > 0 && value >= g4) { pct = 4; tierKey = 't4'; }
    else if (g3 > 0 && value >= g3) { pct = 3; tierKey = 't3'; }

    const rawProgress = g5 > 0 ? Math.round((value / g5) * 100) : 0;
    return {
        pct,
        tierKey,
        amount: Math.round(value * (pct / 100)),
        progressPct: Math.max(8, Math.min(100, rawProgress)),
        g3,
        g4,
        g5
    };
}

function getAnnualCommissionTier(totalFacturado, goals) {
    if (!totalFacturado || totalFacturado <= 0 || !goals) return null;
    const sum3 = (goals.data3 || []).reduce((a, b) => a + (parseFloat(b) || 0), 0);
    const sum4 = (goals.data4 || []).reduce((a, b) => a + (parseFloat(b) || 0), 0);
    const sum5 = (goals.data5 || []).reduce((a, b) => a + (parseFloat(b) || 0), 0);

    if (sum5 > 0 && totalFacturado >= sum5) return { pct: 5, tierKey: 't5', sum3, sum4, sum5 };
    if (sum4 > 0 && totalFacturado >= sum4) return { pct: 4, tierKey: 't4', sum3, sum4, sum5 };
    if (sum3 > 0 && totalFacturado >= sum3) return { pct: 3, tierKey: 't3', sum3, sum4, sum5 };
    return { pct: 2, tierKey: 't2', sum3, sum4, sum5 };
}

function renderAnalyticsTableView({ title, isBack, stateKey, scrollId, years, currentYear, buildCellFn, buildTotalCellFn, footerHtml, preserveScrollLeft = null }) {
    if (typeof updateHistoryState === 'function') updateHistoryState(stateKey, isBack);
    const app = document.getElementById('app');
    const headerHtml = getCommonHeaderHtml(title);

    let contentHtml = `<main class="ana-wrapper ana-view-${stateKey}">
        <div class="ana-card">
            <div class="ana-scroll" id="${scrollId}">
                <table class="ana-table">
                    <thead>
                        <tr>
                            <th class="ana-sticky-col">MES</th>
                            ${years.map(y => `
                                <th class="ana-year-col ${y === currentYear ? 'is-current' : ''}">
                                    <span class="ana-year-pill ${y === currentYear ? 'is-current' : ''}">${y}</span>
                                </th>
                            `).join('')}
                        </tr>
                    </thead>
                    <tbody>
                        ${ANA_MONTHS.map((m, mIdx) => `
                            <tr class="ana-row">
                                <td class="ana-sticky-col">${m}</td>
                                ${years.map((y, yIdx) => `
                                    <td class="ana-year-col ${y === currentYear ? 'is-current' : ''}">
                                        ${buildCellFn(y, yIdx, mIdx)}
                                    </td>
                                `).join('')}
                            </tr>
                        `).join('')}
                    </tbody>
                    <tfoot>
                        <tr class="ana-total-row">
                            <td class="ana-sticky-col">TOTAL</td>
                            ${years.map((y, yIdx) => `
                                <td class="ana-year-col ${y === currentYear ? 'is-current' : ''}">
                                    ${buildTotalCellFn(y, yIdx)}
                                </td>
                            `).join('')}
                        </tr>
                    </tfoot>
                </table>
            </div>
            ${footerHtml || ''}
        </div>
    </main>`;

    contentHtml += renderBottomNav(null);
    app.innerHTML = headerHtml + contentHtml;
    if (window.restoreScroll) window.restoreScroll();

    const container = document.getElementById(scrollId);
    if (container) {
        container.scrollLeft = preserveScrollLeft !== null ? preserveScrollLeft : container.scrollWidth;
    }
}

// --- MODAL RÁPIDO DE EDICIÓN (VENTAS Y FACTURACIÓN) ---
let _anaEditState = null;

async function openAnalyticsEditModal(mode, year, monthIdx) {
    let modal = document.getElementById('analyticsEditModal');
    if (!modal) {
        modal = document.createElement('div');
        modal.id = 'analyticsEditModal';
        modal.className = 'modal-overlay';
        modal.addEventListener('click', (e) => {
            if (e.target === modal) closeAnalyticsEditModal();
        });
        document.body.appendChild(modal);
    }

    const scrollId = mode === 'sales' ? 'salesScrollContainer' : 'facturaScrollContainer';
    const scrollEl = document.getElementById(scrollId);
    const savedScrollLeft = scrollEl ? scrollEl.scrollLeft : null;

    let currentVal = 0;
    let calcVal = 0;
    let goals = null;

    if (mode === 'sales') {
        const [history, allOrders, overrides] = await Promise.all([
            dataManager.getSalesHistory(),
            dataManager.getOrders(),
            _getSalesManualOverrides()
        ]);
        const calcTotals = getMonthlyOrderTotals(allOrders);
        const hVal = (history[String(year)] && history[String(year)][monthIdx]) || 0;
        calcVal = (calcTotals[year] && calcTotals[year][monthIdx]) || 0;
        const hasManualOverride = Boolean(overrides[String(year)] && overrides[String(year)][monthIdx]);
        currentVal = hasManualOverride ? hVal : Math.max(hVal, calcVal);
    } else {
        const [history, yearGoals] = await Promise.all([
            dataManager.getInvoiceHistory(),
            dataManager.getGoalsForYear(year)
        ]);
        currentVal = (history[String(year)] && history[String(year)][monthIdx]) || 0;
        goals = yearGoals;
    }

    _anaEditState = { mode, year, monthIdx, calcVal, goals, savedScrollLeft };

    const monthName = ANA_MONTHS[monthIdx];
    const modeLabel = mode === 'sales' ? 'Ventas Mensuales' : 'Facturación Real';
    const inputDisplay = currentVal > 0 ? formatInputPlainNumber(currentVal) : '';

    let contextHtml = '';
    if (mode === 'sales') {
        contextHtml = `
            <div class="ana-modal-context">
                <div style="display:flex; justify-content:space-between; align-items:center; gap:8px;">
                    <span>Suma de pedidos del mes:</span>
                    <strong>${anaFormatNoSymbol(calcVal)} €</strong>
                </div>
                ${calcVal > 0 ? `
                    <button type="button" class="ana-modal-quick-btn" onclick="applyCalculatedOrderSales()">
                        Usar suma automática (${anaFormatNoSymbol(calcVal)} €)
                    </button>
                ` : ''}
            </div>
        `;
    } else if (goals) {
        const g3 = (goals.data3 && goals.data3[monthIdx]) || 0;
        const g4 = (goals.data4 && goals.data4[monthIdx]) || 0;
        const g5 = (goals.data5 && goals.data5[monthIdx]) || 0;
        contextHtml = `
            <div class="ana-modal-context">
                <span style="font-weight:800; font-size:11px; text-transform:uppercase;">Objetivos ${monthName} ${year}</span>
                <div class="ana-modal-targets">
                    <div class="ana-modal-target-chip"><span>3%</span><strong>${anaFormatNoSymbol(g3)} €</strong></div>
                    <div class="ana-modal-target-chip"><span>4%</span><strong>${anaFormatNoSymbol(g4)} €</strong></div>
                    <div class="ana-modal-target-chip"><span>5%</span><strong>${anaFormatNoSymbol(g5)} €</strong></div>
                </div>
            </div>
        `;
    }

    modal.innerHTML = `
        <div class="ana-modal-card" role="dialog" aria-modal="true" aria-label="Editar ${modeLabel}">
            <div class="ana-modal-head">
                <div>
                    <h3 class="ana-modal-title">${monthName} ${year}</h3>
                    <span class="ana-modal-sub">${modeLabel}</span>
                </div>
                <button type="button" class="ana-modal-close" onclick="closeAnalyticsEditModal()" aria-label="Cerrar">
                    <span class="material-icons-round">close</span>
                </button>
            </div>
            <div class="ana-modal-body">
                <label class="ana-modal-label" for="anaModalAmountInput">Importe del mes</label>
                <div class="ana-modal-input-wrap">
                    <input type="text"
                           id="anaModalAmountInput"
                           class="ana-modal-input"
                           inputmode="numeric"
                           data-no-clear="true"
                           value="${inputDisplay}"
                           placeholder="0"
                           onfocus="this.select()"
                           onkeydown="if(event.key==='Enter'){ event.preventDefault(); saveAnalyticsEditModal(); }">
                    <span class="ana-modal-euro">€</span>
                </div>
                ${contextHtml}
            </div>
            <div class="ana-modal-actions">
                <button type="button" class="ana-btn-cancel" onclick="closeAnalyticsEditModal()">Cancelar</button>
                <button type="button" class="ana-btn-save" onclick="saveAnalyticsEditModal()">Guardar</button>
            </div>
        </div>
    `;

    modal.classList.add('open');
    setTimeout(() => {
        const input = document.getElementById('anaModalAmountInput');
        if (input) {
            input.focus();
            input.select();
        }
    }, 60);
}

function applyCalculatedOrderSales() {
    if (!_anaEditState) return;
    const input = document.getElementById('anaModalAmountInput');
    if (input) {
        input.value = _anaEditState.calcVal > 0 ? formatInputPlainNumber(_anaEditState.calcVal) : '0';
        input.focus();
        input.select();
    }
}

function closeAnalyticsEditModal() {
    const modal = document.getElementById('analyticsEditModal');
    if (modal) modal.classList.remove('open');
}

async function saveAnalyticsEditModal() {
    if (!_anaEditState) return;
    const input = document.getElementById('anaModalAmountInput');
    const raw = input ? input.value : '0';
    const parsed = _parseStrictAnalyticsInteger(raw);
    if (!parsed.valid) {
        _notifyAnalytics('Importe no válido: se ha mantenido el valor anterior.');
        return;
    }
    const { mode, year, monthIdx, savedScrollLeft } = _anaEditState;
    closeAnalyticsEditModal();

    if (mode === 'sales') {
        await handleSalesUpdate(year, monthIdx, raw, savedScrollLeft);
    } else {
        await handleFacturaUpdate(year, monthIdx, raw, savedScrollLeft);
    }
}

function _buildYoYDeltaChip(val, prevVal, allowZeroVal = false) {
    if (!(prevVal > 0)) return '';
    if (!allowZeroVal && !(val > 0)) return '';
    const diffPct = Math.round(((val - prevVal) / prevVal) * 100);
    const cls = diffPct > 0 ? 'is-up' : (diffPct < 0 ? 'is-down' : 'is-flat');
    return `<span class="ana-delta-chip ${cls}">${diffPct > 0 ? '+' : ''}${diffPct}%</span>`;
}

// --- VENTAS MENSUALES ---
async function renderVentas(isBack = false, preserveScrollLeft = null) {
    const [history, allOrders, overrides] = await Promise.all([
        dataManager.getSalesHistory(),
        dataManager.getOrders(),
        _getSalesManualOverrides()
    ]);

    const calculatedTotals = getMonthlyOrderTotals(allOrders);
    const orderYears = Object.keys(calculatedTotals).map(Number);
    const years = getAnalyticsYears(history, orderYears);
    const currentYear = new Date().getFullYear();

    // Precalcular valores y totales por año (respetando ajustes manuales explícitos cuando son menores a pedidos)
    const gridValues = {};
    const totalsByYear = {};
    years.forEach(y => {
        gridValues[y] = Array(12).fill(0);
        let yearTotal = 0;
        const yOverrides = overrides[String(y)] || {};
        for (let mIdx = 0; mIdx < 12; mIdx++) {
            const hVal = (history[String(y)] && history[String(y)][mIdx]) || 0;
            const cVal = (calculatedTotals[y] && calculatedTotals[y][mIdx]) || 0;
            const val = yOverrides[mIdx] ? hVal : Math.max(hVal, cVal);
            gridValues[y][mIdx] = val;
            yearTotal += val;
        }
        totalsByYear[y] = yearTotal;
    });

    renderAnalyticsTableView({
        title: 'Ventas Mensuales',
        isBack,
        stateKey: 'ventas',
        scrollId: 'salesScrollContainer',
        years,
        currentYear,
        preserveScrollLeft,
        footerHtml: '',
        buildCellFn: (y, yIdx, mIdx) => {
            const val = gridValues[y][mIdx];
            const prevVal = yIdx > 0 ? gridValues[years[yIdx - 1]][mIdx] : 0;
            const deltaHtml = yIdx > 0 ? _buildYoYDeltaChip(val, prevVal, false) : '';
            const valHtml = val === 0
                ? `<span class="ana-empty-dash">—</span>`
                : `<span class="ana-val-main ${y === currentYear ? 'is-current-plain' : ''}">${anaFormatNoSymbol(val)}</span>`;
            return `
                <button type="button" class="ana-cell-btn" onclick="openAnalyticsEditModal('sales', ${y}, ${mIdx})">
                    ${valHtml}
                    ${deltaHtml}
                </button>
            `;
        },
        buildTotalCellFn: (y, yIdx) => {
            const total = totalsByYear[y];
            const prevTotal = yIdx > 0 ? totalsByYear[years[yIdx - 1]] : 0;
            const variationHtml = yIdx > 0 ? _buildYoYDeltaChip(total, prevTotal, true) : '';
            return `
                <div class="ana-total-stack">
                    <span class="ana-total-num ${y === currentYear ? 'is-current' : ''}">${anaFormatNoSymbol(total)}</span>
                    ${variationHtml}
                </div>
            `;
        }
    });
}

async function handleSalesUpdate(year, monthIdx, value, preserveScrollLeft = null) {
    const parsed = _parseStrictAnalyticsInteger(value);
    if (!parsed.valid) {
        _notifyAnalytics('Importe no válido: se ha mantenido el valor anterior.');
        return;
    }
    const num = parsed.value;
    const allOrders = await dataManager.getOrders();
    const calcTotals = getMonthlyOrderTotals(allOrders);
    const calcVal = (calcTotals[year] && calcTotals[year][monthIdx]) || 0;
    await _setSalesManualOverride(year, monthIdx, num < calcVal);
    await dataManager.saveSalesHistory(year, monthIdx, num);
    renderVentas(true, preserveScrollLeft);
}

// --- MEDIAS MENSUALES ---
async function renderMedias(isBack = false) {
    if (typeof updateHistoryState === 'function') updateHistoryState('medias', isBack);
    const app = document.getElementById('app');
    const history = await dataManager.getSalesHistory();
    const currentYear = new Date().getFullYear();
    const validYears = Object.keys(history || {})
        .map(Number)
        .filter(y => !Number.isNaN(y) && y < currentYear && Array.isArray(history[y]) && history[y].some(v => (parseFloat(v) || 0) > 0))
        .sort((a, b) => a - b);

    const numYears = validYears.length;
    const yearsLabel = numYears === 1 ? 'año' : 'años';
    const yearsRange = numYears === 0
        ? 'Sin histórico'
        : (numYears === 1
            ? `${validYears[0]} · 1 año`
            : `${validYears[0]}–${validYears[numYears - 1]} · ${numYears} ${yearsLabel}`);

    const headerHtml = getCommonHeaderHtml('Medias Mensuales');

    const averages = ANA_MONTHS.map((_, i) => {
        if (numYears === 0) return 0;
        const sum = validYears.reduce((acc, y) => acc + ((history[y] && parseFloat(history[y][i])) || 0), 0);
        return Math.round(sum / numYears);
    });

    const totalAvg = Math.round(averages.reduce((a, b) => a + b, 0));
    const monthlyAvg = Math.round(totalAvg / 12);
    const maxAvg = Math.max(...averages, 0);
    const bestIdx = maxAvg > 0 ? averages.indexOf(maxAvg) : -1;

    const monthsHtml = ANA_MONTHS.map((name, i) => {
        const val = averages[i];
        const sharePct = totalAvg > 0 ? Math.round((val / totalAvg) * 100) : 0;
        const barPct = maxAvg > 0 ? Math.max(val > 0 ? 6 : 0, Math.round((val / maxAvg) * 100)) : 0;
        const isPeak = i === bestIdx;
        const isStrong = totalAvg > 0 && val >= monthlyAvg;
        const stateCls = isPeak ? 'is-peak' : (isStrong ? 'is-strong' : '');

        return `
            <div class="month-card ${stateCls}">
                <div class="month-card-top">
                    <span class="month-card-title">${name}</span>
                    <span class="month-card-pct">${sharePct}%</span>
                </div>
                <div class="month-card-value">${anaFormatNoSymbol(val)} €</div>
                <div class="month-card-bar">
                    <div class="month-card-fill" style="width: ${barPct}%;"></div>
                </div>
            </div>
        `;
    }).join('');

    const contentHtml = `
        <main class="medias-container">
            <section class="annual-media-card">
                <div class="annual-media-top">
                    <span class="annual-title">Media Ventas Anual</span>
                    <span class="annual-years-pill">${yearsRange}</span>
                </div>
                <div class="annual-media-bottom">
                    <h2 class="annual-value">${anaFormatNoSymbol(totalAvg)} <span class="annual-euro">€</span></h2>
                    <div class="annual-sub-stat">
                        <span class="annual-sub-lbl">Media / mes</span>
                        <strong class="annual-sub-val">${anaFormatNoSymbol(monthlyAvg)} €</strong>
                    </div>
                </div>
            </section>

            <section class="medias-panel">
                <div class="medias-panel-head">
                    <span class="medias-panel-title">Desglose mensual</span>
                    ${bestIdx >= 0
                        ? `<span class="medias-peak-pill">Pico: ${ANA_MONTHS[bestIdx]} · ${anaFormatNoSymbol(maxAvg)} €</span>`
                        : `<span class="medias-peak-pill is-empty">Sin datos</span>`}
                </div>
                <div class="months-grid">
                    ${monthsHtml}
                </div>
            </section>
        </main>
    ` + renderBottomNav(null);

    app.innerHTML = headerHtml + contentHtml;
    if (window.restoreScroll) window.restoreScroll();
}

// --- RANKING ---
let _rankingState = null;

function escapeRankingHtml(str) {
    return _escapeAnalyticsHtml(str);
}

function getRankingOrderYear(order) {
    if (order && order.year !== undefined && order.year !== null) {
        const y = parseInt(order.year, 10);
        if (!Number.isNaN(y)) return y;
    }
    const raw = order && (order.dateISO || order.date);
    if (!raw) return null;
    if (typeof getYearFromDate === 'function') {
        const gy = getYearFromDate(raw);
        if (gy && !Number.isNaN(gy)) return gy;
    }
    const d = _parseAnalyticsLocalDate(raw);
    return d ? d.getFullYear() : null;
}

async function openRankingModal(sortBy = 'sales', searchTerm = '', targetYear = null) {
    let modal = document.getElementById('rankingModal');
    if (!modal) {
        modal = document.createElement('div');
        modal.id = 'rankingModal';
        modal.className = 'modal-overlay';
        modal.addEventListener('click', (e) => {
            if (e.target === modal) closeRankingModal();
        });
        document.body.appendChild(modal);
    }

    const [orders, clientsData] = await Promise.all([
        dataManager.getOrders(),
        dataManager.getClients()
    ]);
    const lookup = dataManager.buildClientLookup(clientsData);

    const currentYear = new Date().getFullYear();
    const yearSet = new Set([currentYear]);
    orders.forEach(o => {
        const y = getRankingOrderYear(o);
        if (y && y >= 2000) yearSet.add(y);
    });
    const availableYears = Array.from(yearSet).sort((a, b) => a - b);

    const selectedYear = targetYear !== null && targetYear !== undefined
        ? parseInt(targetYear, 10)
        : currentYear;

    const stats = {};
    let totalSales = 0;
    let totalOrders = 0;

    orders.forEach(o => {
        if (getRankingOrderYear(o) !== selectedYear) return;
        const c = dataManager.resolveClientForOrder(o, lookup);
        const key = c ? `code_${c.code}` : `shop_${normalizeTextKey(o.shop)}`;
        const displayName = (c ? c.name : o.shop) || 'Sin nombre';
        const amount = parseFloat(o.amount) || 0;
        if (!stats[key]) {
            stats[key] = {
                name: displayName,
                sales: 0,
                orders: 0,
                code: c ? c.code : (o.clientCode || null)
            };
        }
        stats[key].sales += amount;
        stats[key].orders += 1;
        totalSales += amount;
        totalOrders += 1;
    });

    const list = Object.values(stats);
    _rankingState = {
        year: selectedYear,
        sortBy: sortBy === 'pedidos' ? 'pedidos' : 'sales',
        searchTerm: searchTerm || '',
        list,
        filteredList: [],
        totalSales,
        totalOrders
    };

    const clientCount = list.length;
    const summaryText = clientCount > 0
        ? `${clientCount} ${clientCount === 1 ? 'cliente' : 'clientes'} · ${anaFormatNoSymbol(totalSales)} € · ${totalOrders} ${totalOrders === 1 ? 'pedido' : 'pedidos'}`
        : `Sin pedidos registrados en ${selectedYear}`;

    const yearsHtml = availableYears.length > 1
        ? `<div class="ranking-yearbar">
                ${availableYears.map(y => `
                    <button type="button"
                            class="ranking-year-pill ${y === selectedYear ? 'is-active' : ''}"
                            onclick="openRankingModal(_rankingState?.sortBy || 'sales', document.getElementById('rankSearch')?.value || '', ${y})">${y}</button>
                `).join('')}
           </div>`
        : '';

    modal.innerHTML = `
        <div class="ranking-modal-card" role="dialog" aria-modal="true" aria-label="Ranking Clientes ${selectedYear}">
            <div class="ranking-modal-head">
                <div class="ranking-head-top">
                    <div class="ranking-head-left">
                        <span class="ranking-head-icon">
                            <span class="material-icons-round">emoji_events</span>
                        </span>
                        <div class="ranking-head-titles">
                            <h2 class="ranking-head-title">Ranking ${selectedYear}</h2>
                            <p class="ranking-head-sub">${summaryText}</p>
                        </div>
                    </div>
                    <button type="button" class="ana-modal-close" onclick="closeRankingModal()" aria-label="Cerrar">
                        <span class="material-icons-round">close</span>
                    </button>
                </div>
                ${yearsHtml}
            </div>

            <div class="ranking-controls">
                <div class="ranking-tabs-container">
                    <button type="button"
                            id="rankTabSales"
                            class="ranking-tab-btn ${_rankingState.sortBy === 'sales' ? 'active' : ''}"
                            onclick="switchRankingSort('sales')">
                        <span class="material-icons-round">euro</span>
                        <span>Por Ventas</span>
                    </button>
                    <button type="button"
                            id="rankTabOrders"
                            class="ranking-tab-btn ${_rankingState.sortBy === 'pedidos' ? 'active' : ''}"
                            onclick="switchRankingSort('pedidos')">
                        <span class="material-icons-round">shopping_bag</span>
                        <span>Por Pedidos</span>
                    </button>
                </div>

                <div class="pro-search-bar ranking-search-bar">
                    <span class="material-icons-round pro-search-icon">search</span>
                    <input type="text"
                           id="rankSearch"
                           class="pro-search-input"
                           placeholder="Buscar tienda..."
                           value="${escapeRankingHtml(_rankingState.searchTerm)}"
                           oninput="filterRankingList(this.value)"
                           autocomplete="off">
                    <div class="pro-search-actions">
                        <button type="button"
                                id="rankSearchClearBtn"
                                class="pro-search-clear-btn"
                                style="display: ${_rankingState.searchTerm ? 'inline-flex' : 'none'};"
                                onclick="clearRankingSearch()"
                                title="Borrar búsqueda">
                            <span class="material-icons-round">close</span>
                        </button>
                        <button type="button"
                                class="pro-search-mic-btn"
                                onclick="window.toggleVoiceDictation('rankSearch', this, (val) => filterRankingList(val))"
                                title="Buscar por voz">
                            <span class="material-icons-round">mic</span>
                        </button>
                    </div>
                </div>
            </div>

            <div class="ranking-list-body" id="rankingListContainer"></div>
        </div>
    `;

    renderRankingList();
    modal.classList.add('open');

    if (_rankingState.searchTerm) {
        const input = document.getElementById('rankSearch');
        if (input) {
            input.focus();
            input.setSelectionRange(_rankingState.searchTerm.length, _rankingState.searchTerm.length);
        }
    }
}

function switchRankingSort(sortBy) {
    if (!_rankingState) return;
    _rankingState.sortBy = sortBy === 'pedidos' ? 'pedidos' : 'sales';
    const salesTab = document.getElementById('rankTabSales');
    const ordersTab = document.getElementById('rankTabOrders');
    if (salesTab) salesTab.classList.toggle('active', _rankingState.sortBy === 'sales');
    if (ordersTab) ordersTab.classList.toggle('active', _rankingState.sortBy === 'pedidos');
    renderRankingList();
}

function filterRankingList(searchTerm) {
    if (!_rankingState) return;
    _rankingState.searchTerm = searchTerm || '';
    const clearBtn = document.getElementById('rankSearchClearBtn');
    if (clearBtn) {
        clearBtn.style.display = _rankingState.searchTerm ? 'inline-flex' : 'none';
    }
    renderRankingList();
}

function clearRankingSearch() {
    const input = document.getElementById('rankSearch');
    if (input) {
        input.value = '';
        input.focus();
    }
    filterRankingList('');
}

function renderRankingList() {
    if (!_rankingState) return;
    const container = document.getElementById('rankingListContainer');
    if (!container) return;

    const { list, sortBy, searchTerm, totalSales, totalOrders, year } = _rankingState;
    const isOrdersMode = sortBy === 'pedidos';

    const sorted = list.map(s => ({ ...s })).sort((a, b) => {
        if (!isOrdersMode) {
            if (b.sales !== a.sales) return b.sales - a.sales;
            return b.orders - a.orders;
        }
        if (b.orders !== a.orders) return b.orders - a.orders;
        return b.sales - a.sales;
    });

    const ranked = sorted.map((r, i) => ({ ...r, originalRank: i + 1 }));
    const maxMetric = ranked.length > 0
        ? (isOrdersMode ? ranked[0].orders : ranked[0].sales)
        : 0;

    let filtered = ranked;
    if (searchTerm) {
        const normSearch = normalizeTextKey(searchTerm);
        if (normSearch) {
            filtered = ranked.filter(r => normalizeTextKey(r.name).includes(normSearch));
        }
    }

    _rankingState.filteredList = filtered;

    if (filtered.length === 0) {
        container.innerHTML = `
            <div class="ranking-empty-state">
                <span class="material-icons-round">search_off</span>
                <p>${searchTerm
                    ? `No se encontraron clientes para "${escapeRankingHtml(searchTerm)}"`
                    : `No hay pedidos registrados en ${year}`}</p>
            </div>
        `;
        return;
    }

    container.innerHTML = filtered.map((r, idx) => {
        const rankNum = r.originalRank;
        const topCls = rankNum === 1 ? 'is-top-1' : (rankNum === 2 ? 'is-top-2' : (rankNum === 3 ? 'is-top-3' : ''));
        const badgeCls = rankNum <= 3 ? `rank-badge-${rankNum}` : '';
        const avgTicket = r.orders > 0 ? Math.round(r.sales / r.orders) : 0;
        const metricVal = isOrdersMode ? r.orders : r.sales;
        const barPct = maxMetric > 0 ? Math.max(metricVal > 0 ? 6 : 0, Math.round((metricVal / maxMetric) * 100)) : 0;

        let primaryVal = '';
        let secondaryVal = '';
        let metaText = '';

        if (!isOrdersMode) {
            const sharePct = totalSales > 0 ? Math.round((r.sales / totalSales) * 100) : 0;
            primaryVal = `${anaFormatNoSymbol(r.sales)} <span class="ranking-unit">€</span>`;
            secondaryVal = `${sharePct}% del total`;
            metaText = `${r.orders} ${r.orders === 1 ? 'pedido' : 'pedidos'} · Media ${anaFormatNoSymbol(avgTicket)} €`;
        } else {
            const sharePct = totalOrders > 0 ? Math.round((r.orders / totalOrders) * 100) : 0;
            primaryVal = `${r.orders} <span class="ranking-unit">${r.orders === 1 ? 'ped.' : 'peds.'}</span>`;
            secondaryVal = `${anaFormatNoSymbol(r.sales)} €`;
            metaText = `Media ${anaFormatNoSymbol(avgTicket)} €/ped · ${sharePct}% ped.`;
        }

        return `
            <button type="button" class="ranking-card ${topCls}" onclick="handleRankingCardClick(${idx})">
                <div class="rank-badge ${badgeCls}">${rankNum}</div>
                <div class="ranking-card-info">
                    <div class="ranking-shop-name">${escapeRankingHtml(r.name)}</div>
                    <div class="ranking-order-count">${metaText}</div>
                    <div class="ranking-bar-track">
                        <div class="ranking-bar-fill" style="width: ${barPct}%;"></div>
                    </div>
                </div>
                <div class="ranking-metric-col">
                    <div class="ranking-amount">${primaryVal}</div>
                    <div class="ranking-sub-metric">${secondaryVal}</div>
                </div>
            </button>
        `;
    }).join('');
}

function handleRankingCardClick(idx) {
    if (!_rankingState || !_rankingState.filteredList) return;
    const item = _rankingState.filteredList[idx];
    if (!item) return;
    if (item.code !== null && item.code !== undefined && String(item.code) !== 'null') {
        closeRankingModal();
        openClientDetailModal(item.code);
    } else {
        alert(`No se ha encontrado una ficha para la tienda: ${item.name}`);
    }
}

function closeRankingModal() {
    const modal = document.getElementById('rankingModal');
    if (modal) modal.classList.remove('open');
}

// Globales
window.renderTotales = renderTotales;
window.openTotalesProvinceOrders = openTotalesProvinceOrders;
window.openTotalesNewClients = openTotalesNewClients;
window.openTotalesActiveClients = openTotalesActiveClients;
window.filterTotalesDetailList = filterTotalesDetailList;
window.clearTotalesDetailSearch = clearTotalesDetailSearch;
window.renderAlertas = renderAlertas;
window.renderVentas = renderVentas;
window.handleSalesUpdate = handleSalesUpdate;
window.renderMedias = renderMedias;
window.openRankingModal = openRankingModal;
window.closeRankingModal = closeRankingModal;
window.switchRankingSort = switchRankingSort;
window.filterRankingList = filterRankingList;
window.clearRankingSearch = clearRankingSearch;
window.handleRankingCardClick = handleRankingCardClick;
// --- OBJETIVOS VIEW (V7 + SOPORTE POR AÑO) ---
async function renderObjetivos(isBack = false, selectedYear = null) {
    if (typeof updateHistoryState === 'function') updateHistoryState('objetivos', isBack);
    const app = document.getElementById('app');
    const headerHtml = getCommonHeaderHtml('Objetivos Mensuales');

    const currentYear = new Date().getFullYear();
    const rawSel = selectedYear !== null && selectedYear !== undefined
        ? parseInt(selectedYear, 10)
        : parseInt(window._objSelectedYear, 10);
    const targetYear = (Number.isFinite(rawSel) && rawSel >= 2000) ? rawSel : currentYear;
    window._objSelectedYear = targetYear;

    const [goals, goalsHistory] = await Promise.all([
        dataManager.getDetailedGoals(targetYear),
        dataManager.getGoalsHistory()
    ]);

    const yearSet = new Set([currentYear, currentYear + 1, targetYear]);
    Object.keys(goalsHistory || {}).forEach(y => {
        const numY = parseInt(y, 10);
        if (!Number.isNaN(numY) && numY >= 2023) yearSet.add(numY);
    });
    const objYears = Array.from(yearSet).sort((a, b) => a - b);

    // Cálculo de Totales Anuales
    const total3 = (goals.data3 || []).reduce((a, b) => a + (b || 0), 0);
    const total4 = (goals.data4 || []).reduce((a, b) => a + (b || 0), 0);
    const total5 = (goals.data5 || []).reduce((a, b) => a + (b || 0), 0);

    let contentHtml = `<main class="objetivos-v7-wrapper">
        <div class="v7-obj-table card shadow-xl">
            <!-- SELECTOR DE AÑO (Objetivos guardados por año) -->
            <div class="v7-obj-yearbar">
                <span class="v7-obj-yearbar-label">Objetivos año</span>
                <div class="v7-obj-yearbar-pills">
                    ${objYears.map(y => `
                        <button type="button"
                                class="v7-obj-year-btn ${y === targetYear ? 'is-active' : ''}"
                                onclick="renderObjetivos(true, ${y})">${y}</button>
                    `).join('')}
                </div>
            </div>

            <!-- CABECERA -->
            <div class="v7-obj-header">
                <div class="col-label">MES</div>
                <div class="v7-pill p3">3 %</div>
                <div class="v7-pill p4">4 %</div>
                <div class="v7-pill p5">5 %</div>
            </div>

            <!-- CUERPO DE LA TABLA (12 MESES) -->
            <div class="v7-obj-body">
                ${ANA_MONTHS.map((m, i) => `
                    <div class="v7-obj-row">
                        <div class="v7-month-name">${m}</div>
                        <div class="v7-col-val">
                            <input type="text" inputmode="numeric" data-no-clear="true" class="v7-input v7-val-3" value="${anaFormatNoSymbol(goals.data3[i])}" data-prev-val="${formatInputPlainNumber(goals.data3[i])}" onfocus="onGoalInputFocus(this)" onblur="onGoalInputBlur(this)" onchange="handleGoalUpdate(3, ${i}, this.value, ${targetYear}, this)">
                        </div>
                        <div class="v7-col-val">
                            <input type="text" inputmode="numeric" data-no-clear="true" class="v7-input v7-val-4" value="${anaFormatNoSymbol(goals.data4[i])}" data-prev-val="${formatInputPlainNumber(goals.data4[i])}" onfocus="onGoalInputFocus(this)" onblur="onGoalInputBlur(this)" onchange="handleGoalUpdate(4, ${i}, this.value, ${targetYear}, this)">
                        </div>
                        <div class="v7-col-val">
                            <input type="text" inputmode="numeric" data-no-clear="true" class="v7-input v7-val-5" value="${anaFormatNoSymbol(goals.data5[i])}" data-prev-val="${formatInputPlainNumber(goals.data5[i])}" onfocus="onGoalInputFocus(this)" onblur="onGoalInputBlur(this)" onchange="handleGoalUpdate(5, ${i}, this.value, ${targetYear}, this)">
                        </div>
                    </div>
                `).join('')}
            </div>

            <!-- FILA DE TOTALES ANUALES -->
            <div class="v7-obj-row total-row">
                <div class="v7-total-label">TOTAL</div>
                <div class="v7-total-val" id="v7Total3">${anaFormatNoSymbol(total3)}</div>
                <div class="v7-total-val" id="v7Total4">${anaFormatNoSymbol(total4)}</div>
                <div class="v7-total-val" id="v7Total5">${anaFormatNoSymbol(total5)}</div>
            </div>
        </div>
    </main>`;

    contentHtml += renderBottomNav(null);
    app.innerHTML = headerHtml + contentHtml;
    if (window.restoreScroll) window.restoreScroll();
}

function onGoalInputFocus(el) {
    if (!el) return;
    const prevRaw = el.dataset.prevVal;
    let num = 0;
    if (prevRaw !== undefined && prevRaw !== '') {
        const parsedPrev = _parseStrictAnalyticsInteger(prevRaw);
        num = parsedPrev.valid ? parsedPrev.value : 0;
    } else {
        const parsedVal = _parseStrictAnalyticsInteger(el.value);
        num = parsedVal.valid ? parsedVal.value : 0;
    }
    el.value = num === 0 ? '' : formatInputPlainNumber(num);
    el.select();
}

function onGoalInputBlur(el) {
    if (!el) return;
    const raw = String(el.value ?? '').trim();
    const parsed = _parseStrictAnalyticsInteger(raw);
    if (parsed.valid) {
        el.value = anaFormatNoSymbol(parsed.value);
    } else {
        const prevParsed = _parseStrictAnalyticsInteger(el.dataset.prevVal);
        const prevNum = prevParsed.valid ? prevParsed.value : 0;
        el.value = anaFormatNoSymbol(prevNum);
    }
}

async function handleGoalUpdate(level, monthIdx, value, year = null, inputEl = null) {
    const parsed = _parseStrictAnalyticsInteger(value);
    if (!parsed.valid) {
        if (inputEl && inputEl.dataset.prevVal !== undefined) {
            const prevParsed = _parseStrictAnalyticsInteger(inputEl.dataset.prevVal);
            const prevNum = prevParsed.valid ? prevParsed.value : 0;
            inputEl.value = anaFormatNoSymbol(prevNum);
        }
        _notifyAnalytics('Importe no válido: se ha mantenido el valor anterior.');
        return;
    }
    const num = parsed.value;
    const rawYear = year !== null && year !== undefined ? parseInt(year, 10) : parseInt(window._objSelectedYear, 10);
    const targetYear = (Number.isFinite(rawYear) && rawYear >= 2000) ? rawYear : new Date().getFullYear();

    if (inputEl) {
        inputEl.dataset.prevVal = formatInputPlainNumber(num);
        inputEl.value = anaFormatNoSymbol(num);
    }

    await dataManager.updateGoal(level, monthIdx, num, targetYear);

    const readGoalInputVal = (el) => {
        if (!el) return 0;
        const src = (el.dataset && el.dataset.prevVal !== undefined && el.dataset.prevVal !== '')
            ? el.dataset.prevVal
            : el.value;
        return Math.max(0, Math.round(_parseAnalyticsNumber(src)));
    };

    // Aviso no bloqueante si el orden lógico 3% <= 4% <= 5% no se cumple en ese mes
    const rowEl = inputEl ? inputEl.closest('.v7-obj-row') : null;
    if (rowEl) {
        const g3 = readGoalInputVal(rowEl.querySelector('.v7-val-3'));
        const g4 = readGoalInputVal(rowEl.querySelector('.v7-val-4'));
        const g5 = readGoalInputVal(rowEl.querySelector('.v7-val-5'));
        if ((g3 > 0 && g4 > 0 && g3 > g4) || (g4 > 0 && g5 > 0 && g4 > g5)) {
            if (typeof window.showToast === 'function') {
                window.showToast('⚠️ Revisa el orden de objetivos (3% ≤ 4% ≤ 5%).');
            } else {
                console.warn('Orden de objetivos inusual en mes', monthIdx, { g3, g4, g5 });
            }
        }
    }

    const totalEl = document.getElementById(`v7Total${level}`);
    if (totalEl) {
        const inputs = document.querySelectorAll(`.v7-obj-body .v7-val-${level}`);
        let sum = 0;
        inputs.forEach(inp => {
            sum += readGoalInputVal(inp);
        });
        totalEl.textContent = anaFormatNoSymbol(sum);
    } else {
        renderObjetivos(true, targetYear);
    }
}

window.onGoalInputFocus = onGoalInputFocus;
window.onGoalInputBlur = onGoalInputBlur;

// --- FACTURACIÓN REAL ---
async function renderFactura(isBack = false, preserveScrollLeft = null) {
    const currentYear = new Date().getFullYear();
    const [history, goalsHistory, currentGoals] = await Promise.all([
        dataManager.getInvoiceHistory(),
        dataManager.getGoalsHistory(),
        dataManager.getDetailedGoals(currentYear)
    ]);
    const years = getAnalyticsYears(history);

    if (!goalsHistory || !goalsHistory[String(currentYear)]) {
        await dataManager.saveGoalsSnapshot(currentYear, currentGoals);
    }

    const goalsPerYear = {};
    years.forEach(y => {
        goalsPerYear[y] = _resolveGoalsFromHistory(y, currentYear, goalsHistory, currentGoals);
    });

    const annualTotals = {};
    years.forEach(y => {
        const data = history[String(y)] || Array(12).fill(0);
        annualTotals[y] = data.reduce((sum, val) => sum + (parseFloat(val) || 0), 0);
    });

    renderAnalyticsTableView({
        title: 'Facturación Real',
        isBack,
        stateKey: 'factura',
        scrollId: 'facturaScrollContainer',
        years,
        currentYear,
        preserveScrollLeft,
        footerHtml: '',
        buildCellFn: (y, yIdx, mIdx) => {
            const yearData = history[String(y)] || Array(12).fill(0);
            const val = parseFloat(yearData[mIdx]) || 0;
            const prevYearData = yIdx > 0 ? (history[String(years[yIdx - 1])] || Array(12).fill(0)) : null;
            const prevVal = prevYearData ? (parseFloat(prevYearData[mIdx]) || 0) : 0;
            const deltaHtml = yIdx > 0 ? _buildYoYDeltaChip(val, prevVal, false) : '';
            const goals = goalsPerYear[y];
            const tier = getCommissionTierInfo(val, goals, mIdx);

            let innerHtml = '';
            if (val === 0) {
                innerHtml = `<span class="ana-empty-dash">—</span>`;
            } else if (tier) {
                innerHtml = `
                    <div class="ana-tier-box is-${tier.tierKey}">
                        <div class="ana-tier-top">
                            <span class="ana-val-main">${anaFormatNoSymbol(val)}</span>
                            <span class="ana-pct-badge">${tier.pct}%</span>
                        </div>
                        <div class="ana-prog-track">
                            <div class="ana-prog-fill" style="width:${tier.progressPct}%;"></div>
                        </div>
                    </div>
                    ${deltaHtml}
                `;
            } else {
                innerHtml = `
                    <span class="ana-val-main ${y === currentYear ? 'is-current-plain' : 'is-plain'}">${anaFormatNoSymbol(val)}</span>
                    ${deltaHtml}
                `;
            }

            return `
                <button type="button" class="ana-cell-btn" onclick="openAnalyticsEditModal('factura', ${y}, ${mIdx})">
                    ${innerHtml}
                </button>
            `;
        },
        buildTotalCellFn: (y, yIdx) => {
            const total = annualTotals[y] || 0;
            const prevTotal = yIdx > 0 ? (annualTotals[years[yIdx - 1]] || 0) : 0;
            const variationHtml = yIdx > 0 ? _buildYoYDeltaChip(total, prevTotal, true) : '';
            const annTier = getAnnualCommissionTier(total, goalsPerYear[y]);
            if (annTier) {
                return `
                    <div class="ana-total-stack">
                        <div class="ana-total-tier-pill is-${annTier.tierKey}">
                            <span class="ana-total-tier-val">${anaFormatNoSymbol(total)}</span>
                            <span class="ana-total-tier-tag">${annTier.pct}%</span>
                        </div>
                        ${variationHtml}
                    </div>
                `;
            }
            return `
                <div class="ana-total-stack">
                    <span class="ana-total-num ${y === currentYear ? 'is-current' : ''}">${anaFormatNoSymbol(total)}</span>
                    ${variationHtml}
                </div>
            `;
        }
    });
}

async function handleFacturaUpdate(year, monthIdx, value, preserveScrollLeft = null) {
    const parsed = _parseStrictAnalyticsInteger(value);
    if (!parsed.valid) {
        _notifyAnalytics('Importe no válido: se ha mantenido el valor anterior.');
        return;
    }
    await dataManager.saveInvoiceHistory(year, monthIdx, parsed.value);
    renderFactura(true, preserveScrollLeft);
}

window.renderObjetivos = renderObjetivos;
window.handleGoalUpdate = handleGoalUpdate;
window.renderFactura = renderFactura;
window.handleFacturaUpdate = handleFacturaUpdate;
window.openAnalyticsEditModal = openAnalyticsEditModal;
window.closeAnalyticsEditModal = closeAnalyticsEditModal;
window.saveAnalyticsEditModal = saveAnalyticsEditModal;
window.applyCalculatedOrderSales = applyCalculatedOrderSales;

// --- COMISIONES ---
async function renderComisiones(isBack = false) {
    const currentYear = new Date().getFullYear();
    const [history, goalsHistory, currentGoals] = await Promise.all([
        dataManager.getInvoiceHistory(),
        dataManager.getGoalsHistory(),
        dataManager.getDetailedGoals(currentYear)
    ]);
    const years = getAnalyticsYears(history);

    if (!goalsHistory || !goalsHistory[String(currentYear)]) {
        await dataManager.saveGoalsSnapshot(currentYear, currentGoals);
    }

    const goalsPerYear = {};
    years.forEach(y => {
        goalsPerYear[y] = _resolveGoalsFromHistory(y, currentYear, goalsHistory, currentGoals);
    });

    const annualCommissions = {};
    const annualFacturado = {};
    years.forEach(y => {
        const data = history[String(y)] || Array(12).fill(0);
        let commTotal = 0;
        let invTotal = 0;
        for (let m = 0; m < 12; m++) {
            const val = parseFloat(data[m]) || 0;
            invTotal += val;
            const tier = getCommissionTierInfo(val, goalsPerYear[y], m);
            if (tier) commTotal += tier.amount;
        }
        annualCommissions[y] = commTotal;
        annualFacturado[y] = invTotal;
    });

    const commLegendHtml = `
        <div class="ana-footer is-comm-footer">
            <div class="ana-legend-items">
                <span class="ana-legend-pill"><span class="ana-legend-dot is-t2"></span>2% (&lt; mín.)</span>
                <span class="ana-legend-pill"><span class="ana-legend-dot is-t3"></span>3%</span>
                <span class="ana-legend-pill"><span class="ana-legend-dot is-t4"></span>4%</span>
                <span class="ana-legend-pill"><span class="ana-legend-dot is-t5"></span>5%</span>
            </div>
        </div>
    `;

    renderAnalyticsTableView({
        title: 'Comisiones',
        isBack,
        stateKey: 'comisiones',
        scrollId: 'comisionesScrollContainer',
        years,
        currentYear,
        footerHtml: commLegendHtml,
        buildCellFn: (y, _yIdx, mIdx) => {
            const goals = goalsPerYear[y];
            if (!goals) {
                return `<div class="ana-cell-static"><span class="ana-empty-dash">—</span></div>`;
            }
            const yearData = history[String(y)] || Array(12).fill(0);
            const val = parseFloat(yearData[mIdx]) || 0;
            const tier = getCommissionTierInfo(val, goals, mIdx);
            if (!tier) {
                return `<div class="ana-cell-static"><span class="ana-empty-dash">—</span></div>`;
            }
            return `
                <div class="ana-cell-static">
                    <div class="ana-comm-pill is-${tier.tierKey}">
                        <span class="ana-comm-val">${anaFormatNoSymbol(tier.amount)}</span>
                        <span class="ana-comm-base">Base: ${anaFormatNoSymbol(val)}</span>
                    </div>
                </div>
            `;
        },
        buildTotalCellFn: (y) => {
            const goals = goalsPerYear[y];
            if (!goals) {
                return `<span class="ana-empty-dash">—</span>`;
            }
            const totalComm = annualCommissions[y] || 0;
            const totalInv = annualFacturado[y] || 0;
            const annTier = getAnnualCommissionTier(totalInv, goals);
            if (annTier) {
                return `
                    <div class="ana-total-tier-pill is-${annTier.tierKey}">
                        <span class="ana-total-tier-val">${anaFormatNoSymbol(totalComm)}</span>
                        <span class="ana-total-tier-tag">${annTier.pct}%</span>
                    </div>
                `;
            }
            return `<span class="ana-total-num ${y === currentYear ? 'is-current' : ''}">${anaFormatNoSymbol(totalComm)}</span>`;
        }
    });
}

window.renderComisiones = renderComisiones;

// --- OBJETIVOS TRIMESTRALES (V2 COMPACTO POR AÑO) ---
const QUARTERLY_META = [
    { key: 'q1', idx: 0, title: '1er Trimestre', months: 'Ene – Mar' },
    { key: 'q2', idx: 1, title: '2º Trimestre', months: 'Abr – Jun' },
    { key: 'q3', idx: 2, title: '3er Trimestre', months: 'Jul – Sep' },
    { key: 'q4', idx: 3, title: '4º Trimestre', months: 'Oct – Dic' }
];

function getQuarterStatusInfo(targetYear, qIdx, targetVal, actualVal) {
    if (!targetVal || targetVal <= 0) {
        return { key: 'pending', label: 'Sin objetivo', pct: 0 };
    }
    const pct = Math.max(0, Math.round((actualVal / targetVal) * 100));
    if (actualVal >= targetVal) {
        return { key: 'success', label: 'Conseguido', pct };
    }
    const now = new Date();
    const nowYear = now.getFullYear();
    const nowQuarter = Math.floor(now.getMonth() / 3);
    if (targetYear < nowYear || (targetYear === nowYear && qIdx < nowQuarter)) {
        return { key: 'danger', label: 'No conseguido', pct };
    }
    if (targetYear === nowYear && qIdx === nowQuarter) {
        return { key: 'progress', label: 'En curso', pct };
    }
    return { key: 'pending', label: 'Pendiente', pct };
}

async function renderObjetivosTrimestrales(isBack = false, selectedYear = null) {
    if (typeof updateHistoryState === 'function') updateHistoryState('trimestrales', isBack);
    const app = document.getElementById('app');
    const headerHtml = getCommonHeaderHtml('Objetivos Trimestrales');

    const nowYear = new Date().getFullYear();
    const rawTrimSel = selectedYear !== null && selectedYear !== undefined
        ? parseInt(selectedYear, 10)
        : parseInt(window._trimSelectedYear, 10);
    const targetYear = (Number.isFinite(rawTrimSel) && rawTrimSel >= 2000) ? rawTrimSel : nowYear;
    window._trimSelectedYear = targetYear;

    const [quarterly, invoiceHistory, availableYears] = await Promise.all([
        dataManager.getQuarterlyGoals(targetYear),
        dataManager.getInvoiceHistory(),
        dataManager.getQuarterlyGoalYears()
    ]);

    const yearSet = new Set([...(availableYears || []), nowYear, nowYear + 1, targetYear]);
    const trimYears = Array.from(yearSet).filter(y => Number.isFinite(y) && y >= 2000).sort((a, b) => a - b);

    const yearInvoices = invoiceHistory[String(targetYear)] || Array(12).fill(0);
    const sumRange = (start) =>
        (parseFloat(yearInvoices[start]) || 0) +
        (parseFloat(yearInvoices[start + 1]) || 0) +
        (parseFloat(yearInvoices[start + 2]) || 0);

    const autoValues = {
        q1: sumRange(0),
        q2: sumRange(3),
        q3: sumRange(6),
        q4: sumRange(9)
    };

    const cardsHtml = QUARTERLY_META.map(meta => {
        const qData = quarterly[meta.key] || { target: 0 };
        const targetVal = parseFloat(qData.target) || 0;
        const actualVal = autoValues[meta.key] || 0;
        const status = getQuarterStatusInfo(targetYear, meta.idx, targetVal, actualVal);
        const diff = actualVal - targetVal;
        const barWidth = targetVal > 0 ? Math.min(100, Math.max(actualVal > 0 ? 4 : 0, status.pct)) : 0;

        let diffText = '—';
        if (targetVal > 0) {
            diffText = `${diff >= 0 ? '+' : '-'}${anaFormatNoSymbol(Math.abs(diff))} €`;
        }
        const pctLabel = targetVal > 0 ? `${status.pct}% logrado` : 'Sin definir';
        const targetDisplay = targetVal > 0 ? `${anaFormatNoSymbol(targetVal)} €` : 'Definir';

        return `
            <article class="trim-q-card is-${status.key}">
                <div class="trim-q-head">
                    <div class="trim-q-title-wrap">
                        <span class="trim-q-title">${meta.title}</span>
                        <span class="trim-q-months">${meta.months}</span>
                    </div>
                    <span class="trim-status-pill is-${status.key}">${status.label}</span>
                </div>

                <div class="trim-q-metrics">
                    <div class="trim-metric-col">
                        <span class="trim-metric-lbl">Facturado</span>
                        <span class="trim-metric-val is-facturado">${anaFormatNoSymbol(actualVal)} €</span>
                    </div>

                    <div class="trim-metric-col is-center">
                        <span class="trim-metric-lbl">Objetivo</span>
                        <button type="button" class="trim-target-btn" onclick="openQuarterlyEditModal(${targetYear}, '${meta.key}')">
                            <span>${targetDisplay}</span>
                            <span class="material-icons-round">edit</span>
                        </button>
                    </div>

                    <div class="trim-metric-col is-right">
                        <span class="trim-metric-lbl">${pctLabel}</span>
                        <span class="trim-metric-val is-${status.key}">${diffText}</span>
                    </div>
                </div>

                <div class="trim-prog-track">
                    <div class="trim-prog-fill is-${status.key}" style="width: ${barWidth}%;"></div>
                </div>
            </article>
        `;
    }).join('');

    let contentHtml = `<main class="trim-v2-wrapper">
        <div class="trim-yearbar">
            <span class="trim-yearbar-label">Objetivos año</span>
            <div class="trim-yearbar-pills">
                ${trimYears.map(y => `
                    <button type="button"
                            class="trim-year-pill ${y === targetYear ? 'is-active' : ''}"
                            onclick="renderObjetivosTrimestrales(true, ${y})">${y}</button>
                `).join('')}
            </div>
        </div>
        <div class="trim-grid">
            ${cardsHtml}
        </div>
    </main>`;

    contentHtml += renderBottomNav(null);
    app.innerHTML = headerHtml + contentHtml;
    if (window.restoreScroll) window.restoreScroll();
}

let _quarterlyEditState = null;

async function openQuarterlyEditModal(year, qKey) {
    let modal = document.getElementById('analyticsEditModal');
    if (!modal) {
        modal = document.createElement('div');
        modal.id = 'analyticsEditModal';
        modal.className = 'modal-overlay';
        modal.addEventListener('click', (e) => {
            if (e.target === modal) closeAnalyticsEditModal();
        });
        document.body.appendChild(modal);
    }

    const [quarterly, invoiceHistory] = await Promise.all([
        dataManager.getQuarterlyGoals(year),
        dataManager.getInvoiceHistory()
    ]);

    const meta = QUARTERLY_META.find(m => m.key === qKey) || QUARTERLY_META[0];
    const currentTarget = (quarterly[qKey] && parseFloat(quarterly[qKey].target)) || 0;
    const invoices = invoiceHistory[String(year)] || Array(12).fill(0);
    const startIdx = meta.idx * 3;
    const actualVal =
        (parseFloat(invoices[startIdx]) || 0) +
        (parseFloat(invoices[startIdx + 1]) || 0) +
        (parseFloat(invoices[startIdx + 2]) || 0);

    _quarterlyEditState = { year, qKey, quarterly };
    const inputDisplay = currentTarget > 0 ? formatInputPlainNumber(currentTarget) : '';

    modal.innerHTML = `
        <div class="ana-modal-card" role="dialog" aria-modal="true" aria-label="Editar objetivo trimestral">
            <div class="ana-modal-head">
                <div>
                    <h3 class="ana-modal-title">${meta.title} ${year}</h3>
                    <span class="ana-modal-sub">${meta.months} · Objetivos Trimestrales</span>
                </div>
                <button type="button" class="ana-modal-close" onclick="closeAnalyticsEditModal()" aria-label="Cerrar">
                    <span class="material-icons-round">close</span>
                </button>
            </div>
            <div class="ana-modal-body">
                <label class="ana-modal-label" for="quarterlyModalInput">Objetivo del trimestre</label>
                <div class="ana-modal-input-wrap">
                    <input type="text"
                           id="quarterlyModalInput"
                           class="ana-modal-input"
                           inputmode="numeric"
                           data-no-clear="true"
                           value="${inputDisplay}"
                           placeholder="0"
                           onfocus="this.select()"
                           onkeydown="if(event.key==='Enter'){ event.preventDefault(); saveQuarterlyEditModal(); }">
                    <span class="ana-modal-euro">€</span>
                </div>
                <div class="ana-modal-context">
                    <div style="display:flex; justify-content:space-between; align-items:center; gap:8px;">
                        <span>Facturado real (${meta.months}):</span>
                        <strong>${anaFormatNoSymbol(actualVal)} €</strong>
                    </div>
                </div>
            </div>
            <div class="ana-modal-actions">
                <button type="button" class="ana-btn-cancel" onclick="closeAnalyticsEditModal()">Cancelar</button>
                <button type="button" class="ana-btn-save" onclick="saveQuarterlyEditModal()">Guardar</button>
            </div>
        </div>
    `;

    modal.classList.add('open');
    setTimeout(() => {
        const input = document.getElementById('quarterlyModalInput');
        if (input) {
            input.focus();
            input.select();
        }
    }, 60);
}

async function saveQuarterlyEditModal() {
    if (!_quarterlyEditState) return;
    const { year, qKey, quarterly } = _quarterlyEditState;
    const input = document.getElementById('quarterlyModalInput');
    const parsed = _parseStrictAnalyticsInteger(input ? input.value : '0');
    if (!parsed.valid) {
        _notifyAnalytics('Importe no válido: se ha mantenido el valor anterior.');
        return;
    }

    const updated = {
        q1: { target: Math.max(0, Math.round((quarterly.q1 && parseFloat(quarterly.q1.target)) || 0)) },
        q2: { target: Math.max(0, Math.round((quarterly.q2 && parseFloat(quarterly.q2.target)) || 0)) },
        q3: { target: Math.max(0, Math.round((quarterly.q3 && parseFloat(quarterly.q3.target)) || 0)) },
        q4: { target: Math.max(0, Math.round((quarterly.q4 && parseFloat(quarterly.q4.target)) || 0)) }
    };
    updated[qKey] = { target: parsed.value };

    closeAnalyticsEditModal();
    await dataManager.saveQuarterlyGoals(year, updated);
    renderObjetivosTrimestrales(true, year);
}

window.renderObjetivosTrimestrales = renderObjetivosTrimestrales;
window.openQuarterlyEditModal = openQuarterlyEditModal;
window.saveQuarterlyEditModal = saveQuarterlyEditModal;












