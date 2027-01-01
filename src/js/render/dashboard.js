/**
 * Lógica de renderizado del Dashboard Principal
 */

let currentDashDate = new Date(); // Estado global para el periodo seleccionado
let _dashChartRange = '6m'; // '6m' | '12m'
let _lastDashStats = null;

function _toLocalISODate(d = new Date()) {
    const dateObj = d instanceof Date ? d : new Date(d);
    if (Number.isNaN(dateObj.getTime())) return '';
    const y = dateObj.getFullYear();
    const m = String(dateObj.getMonth() + 1).padStart(2, '0');
    const day = String(dateObj.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
}

function _getReportMonths(startD, endD, maxMonths = 120) {
    const months = [];
    if (!(startD instanceof Date) || !(endD instanceof Date)) return months;
    if (Number.isNaN(startD.getTime()) || Number.isNaN(endD.getTime())) return months;
    let y = startD.getFullYear();
    let m = startD.getMonth();
    const endY = endD.getFullYear();
    const endM = endD.getMonth();
    while ((y < endY || (y === endY && m <= endM)) && months.length < maxMonths) {
        months.push({ y, m });
        m++;
        if (m > 11) {
            m = 0;
            y++;
        }
    }
    return months;
}

function _parseDashLocalDate(rawVal) {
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

let _dashSplashTimer = null;
let _dashScrollTimer = null;
let _dashChartScrollTimer = null;
let _visitNotesCache = null;

function destroyDashCharts() {
    if (_dashSplashTimer) {
        clearTimeout(_dashSplashTimer);
        _dashSplashTimer = null;
    }
    if (_dashScrollTimer) {
        clearTimeout(_dashScrollTimer);
        _dashScrollTimer = null;
    }
    if (_dashChartScrollTimer) {
        clearTimeout(_dashChartScrollTimer);
        _dashChartScrollTimer = null;
    }
    if (window.myTrendChart && typeof window.myTrendChart.destroy === 'function') {
        window.myTrendChart.destroy();
        window.myTrendChart = null;
    }
    if (window.myTrendChartYAxis && typeof window.myTrendChartYAxis.destroy === 'function') {
        window.myTrendChartYAxis.destroy();
        window.myTrendChartYAxis = null;
    }
}
window.destroyDashCharts = destroyDashCharts;

function _getDashOrderYearMonth(o) {
    const rawDate = o && (o.date || o.dateISO);
    const y = (o && o.year ? parseInt(o.year, 10) : null) ||
              (typeof getYearFromDate === 'function' ? getYearFromDate(rawDate) : null);
    const m = typeof getMonthFromDate === 'function' ? getMonthFromDate(rawDate) : null;
    if (y && m !== null && m >= 0 && m <= 11) {
        return { y, m };
    }
    const d = new Date(o && (o.dateISO || o.date));
    if (Number.isNaN(d.getTime())) return { y: 0, m: -1 };
    return { y: d.getFullYear(), m: d.getMonth() };
}

function _computeChartNiceScale(maxVal) {
    if (!maxVal || maxVal <= 0) return { max: 1000, stepSize: 250 };
    const rawStep = maxVal / 4;
    const mag = Math.pow(10, Math.floor(Math.log10(rawStep)));
    const norm = rawStep / mag;
    let niceNorm = 10;
    if (norm <= 1) niceNorm = 1;
    else if (norm <= 2) niceNorm = 2;
    else if (norm <= 2.5) niceNorm = 2.5;
    else if (norm <= 5) niceNorm = 5;
    const stepSize = niceNorm * mag;
    const max = Math.ceil(maxVal / stepSize) * stepSize;
    return { max, stepSize };
}

function _formatChartAxisTick(value) {
    if (value === 0) return '0';
    if (value >= 1000) {
        const k = value / 1000;
        return (Number.isInteger(k) ? k : k.toFixed(1)) + 'k';
    }
    return String(Math.round(value));
}

function _buildChartPeriodDeltaHtml(tendencia, range) {
    const slice = range === '6m' ? tendencia.slice(-6) : tendencia;
    const curSum = slice.reduce((acc, t) => acc + (parseFloat(t.ventas) || 0), 0);
    const prevSum = slice.reduce((acc, t) => acc + (parseFloat(t.ventasAnterior) || 0), 0);
    const diffPct = prevSum > 0 ? ((curSum - prevSum) / prevSum) * 100 : (curSum > 0 ? 100 : 0);
    const sign = diffPct >= 0 ? '+' : '';
    const toneClass = diffPct >= 0 ? 'is-pos' : 'is-neg';
    const label = range === '6m' ? 'Últ. 6 meses' : 'Últ. 12 meses';
    return `<span class="dash-chart-delta-pill ${toneClass}">${label}: ${sign}${diffPct.toFixed(1)}%</span>`;
}


function getRemainingBusinessDays(targetDate = new Date()) {
    const today = new Date();
    const isPast = targetDate.getFullYear() < today.getFullYear() || 
                  (targetDate.getFullYear() === today.getFullYear() && targetDate.getMonth() < today.getMonth());
    const isFuture = targetDate.getFullYear() > today.getFullYear() || 
                    (targetDate.getFullYear() === today.getFullYear() && targetDate.getMonth() > today.getMonth());
    
    if (isPast) return 0;
    
    let startCalcDate = new Date(targetDate);
    if (targetDate.getMonth() === today.getMonth() && targetDate.getFullYear() === today.getFullYear()) {
        startCalcDate = new Date(today);
    } else {
        startCalcDate.setDate(1);
    }
    
    startCalcDate.setHours(0, 0, 0, 0);
    const lastDay = new Date(targetDate.getFullYear(), targetDate.getMonth() + 1, 0);
    lastDay.setHours(0, 0, 0, 0);
    
    let count = 0;
    let current = new Date(startCalcDate);
    while (current <= lastDay) {
        const d = current.getDay();
        if (d !== 0 && d !== 6) count++;
        current.setDate(current.getDate() + 1);
    }
    return count;
}

function _buildDashYoyBadgeHtml(monthSales, prevYearSales) {
    const diff = monthSales - prevYearSales;
    const diffPercent = prevYearSales > 0 ? (diff / prevYearSales) * 100 : (monthSales > 0 ? 100 : 0);
    const isPositive = diff >= 0;
    const icon = isPositive ? 'trending_up' : 'trending_down';
    let toneClass = 'is-warn';
    if (diffPercent < 0) toneClass = 'is-neg';
    else if (diffPercent >= 5) toneClass = 'is-pos';

    return `
        <span class="dash-yoy-chip ${toneClass}">
            <span class="material-icons-round">${icon}</span>
            <span>${isPositive ? '+' : ''}${diffPercent.toFixed(1)}% vs año ant.</span>
        </span>
    `;
}

function _buildDashTopClientRowHtml(clientItem, maxAmount) {
    const rankNum = clientItem.rank || 0;
    const badgeClass = rankNum === 1 ? 'is-gold' : (rankNum === 2 ? 'is-silver' : (rankNum === 3 ? 'is-bronze' : ''));
    const barPct = maxAmount > 0 ? Math.max(4, Math.min(100, Math.round((clientItem.amount / maxAmount) * 100))) : 0;
    const safeName = _escapeDashHtml(clientItem.name || '');
    const hasCode = clientItem.code !== undefined && clientItem.code !== null && String(clientItem.code).trim() !== '';
    const safeCodeAttr = hasCode ? _escapeDashHtml(String(clientItem.code).trim()) : '';
    const clickAttr = hasCode ? `data-client-code="${safeCodeAttr}" onclick="openClientDetailModal(this.dataset.clientCode)" role="button" tabindex="0"` : '';
    const ordersCount = clientItem.orders || 0;
    const ordersText = ordersCount > 0 ? `${ordersCount} ${ordersCount === 1 ? 'pedido' : 'pedidos'}` : 'Mes actual';

    return `
        <div class="dash-top-client-row ${hasCode ? 'is-clickable' : ''}" ${clickAttr}>
            <div class="dash-rank-badge ${badgeClass}">${String(rankNum).padStart(2, '0')}</div>
            <div class="dash-top-client-info">
                <div class="dash-top-client-name">${safeName}</div>
                <div class="dash-top-client-sub">${ordersText}</div>
                <div class="dash-top-client-bar-track">
                    <div class="dash-top-client-bar-fill" style="width: ${barPct}%;"></div>
                </div>
            </div>
            <div class="dash-top-client-right">
                <span class="dash-top-client-amount">${formatCurrency(Math.round(clientItem.amount))}</span>
                ${hasCode ? '<span class="material-icons-round dash-top-client-chev">chevron_right</span>' : ''}
            </div>
        </div>
    `;
}

async function renderDash(isBack = false) {
    if (typeof updateHistoryState === 'function') updateHistoryState('dash', isBack);
    const app = document.getElementById('app');

    // Usar el periodo seleccionado
    const selectedMonth = currentDashDate.getMonth();
    const selectedYear = currentDashDate.getFullYear();

    const stats = await dataManager.getDashStats(selectedMonth, selectedYear);
    const dueVisitAlerts = typeof dataManager.getDueVisitAlerts === 'function'
        ? await dataManager.getDueVisitAlerts()
        : [];

    const monthSales = stats.ventasMes.total;
    const year = selectedYear;

    const headerHtml = getCommonHeaderHtml('Dash', {
        extraAction: `
            <button type="button" class="totales-diag-header-btn" onclick="openReportModal()" title="Informe Completo" aria-label="Abrir Informe Completo">
                <span class="material-icons-round">analytics</span>
                <span>Informe Completo</span>
            </button>
        `
    });

    const rawMonthName = new Intl.DateTimeFormat('es-ES', { month: 'long' }).format(currentDashDate);
    const monthLabelCap = rawMonthName.charAt(0).toUpperCase() + rawMonthName.slice(1);
    const isToday = currentDashDate.getMonth() === new Date().getMonth() &&
                    currentDashDate.getFullYear() === new Date().getFullYear();

    const isDarkDash = document.body.classList.contains('dark-mode');
    const dueAlertPreview = dueVisitAlerts.slice(0, 2).map(n => {
        const badge = n.isProspect
            ? `<span style="display:inline-flex;align-items:center;padding:1px 6px;margin-right:4px;border-radius:999px;background:${isDarkDash ? 'rgba(245,158,11,0.22)' : '#fef3c7'};color:${isDarkDash ? '#fcd34d' : '#b45309'};border:1px solid ${isDarkDash ? 'rgba(245,158,11,0.45)' : '#fcd34d'};font-size:11px;font-weight:900;letter-spacing:0.2px;vertical-align:middle;">POSIBLE</span>`
            : '';
        return `${badge}${_escapeDashHtml(n.clientName)}: "${_escapeDashHtml(n.note)}"`;
    }).join(' · ');

    // --- Lógica de objetivos dinámicos (3% -> 4% -> 5%) ---
    const th = stats.ventasMes.thresholds || {};
    const configuredTiers = [
        { pct: 3, target: Number(th.p3) || 0 },
        { pct: 4, target: Number(th.p4) || 0 },
        { pct: 5, target: Number(th.p5) || 0 }
    ].filter(t => t.target > 0);

    let activeTarget = 0;
    let activeTierPct = 3;
    let activeLabel = 'Meta 3%';
    let goalStatusLine = 'Sin objetivo configurado para este mes';

    if (configuredTiers.length > 0) {
        const nextTier = configuredTiers.find(t => monthSales < t.target);
        if (nextTier) {
            activeTarget = nextTier.target;
            activeTierPct = nextTier.pct;
            activeLabel = `Meta ${nextTier.pct}%`;
            const missingForTarget = Math.max(0, activeTarget - monthSales);
            goalStatusLine = `Faltan ${formatCurrency(Math.round(missingForTarget))} para alcanzar el ${activeTierPct}%`;
        } else {
            const maxTier = configuredTiers[configuredTiers.length - 1];
            activeTarget = maxTier.target;
            activeTierPct = maxTier.pct;
            activeLabel = `Meta ${maxTier.pct}%`;
            goalStatusLine = `¡Meta máxima ${maxTier.pct}% superada! (+${formatCurrency(Math.round(monthSales - maxTier.target))})`;
        }
    }

    const rawPct = activeTarget > 0 ? Math.min((monthSales / activeTarget) * 100, 100) : 0;
    const currentProgressPercent = rawPct.toFixed(1);
    const hue = (rawPct / 100) * 120;
    const barColor = `hsl(${hue}, 82%, 44%)`;

    const remainingDays = getRemainingBusinessDays(currentDashDate);
    const prevYearSales = stats.ventasMes.totalAnterior || 0;
    const yoyChipHtml = _buildDashYoyBadgeHtml(monthSales, prevYearSales);
    const daysText = remainingDays > 0
        ? `Quedan ${remainingDays} ${remainingDays === 1 ? 'día' : 'días'}`
        : (isToday ? 'Último día' : 'Mes cerrado');

    // --- CÁLCULO DE VENTAS SEMANALES ---
    const rawWeeks = [];
    const lastDayOfMonth = new Date(year, selectedMonth + 1, 0);
    const todayDate = new Date();
    const realTodayDay = todayDate.getDate();
    const isCurrentRealMonth = todayDate.getMonth() === selectedMonth && todayDate.getFullYear() === selectedYear;

    let sDate = 1;
    while (sDate <= lastDayOfMonth.getDate()) {
        const curr = new Date(year, selectedMonth, sDate);
        let dw = curr.getDay();
        if (dw === 0) dw = 7;
        let eDate = sDate + (7 - dw);
        if (eDate > lastDayOfMonth.getDate()) eDate = lastDayOfMonth.getDate();
        rawWeeks.push({ start: sDate, end: eDate });
        sDate = eDate + 1;
    }

    const weeksList = rawWeeks.filter(w => {
        for (let d = w.start; d <= w.end; d++) {
            const dayOfWeek = new Date(year, selectedMonth, d).getDay();
            if (dayOfWeek >= 1 && dayOfWeek <= 5) return true;
        }
        return false;
    });

    const mOrders = await dataManager.getOrders();
    const curMonthOrders = mOrders.filter(o => {
        const ym = _getDashOrderYearMonth(o);
        return ym.y === year && ym.m === selectedMonth;
    });

    let showAnnualClosingBanner = false;
    const annualPrevYear = todayDate.getFullYear() - 1;
    if (todayDate.getMonth() === 0 && annualPrevYear >= 2000) {
        const dismissedKey = `annual_pdf_report_dismissed_${annualPrevYear}`;
        const dismissedCfg = (dataManager && dataManager.db && typeof dataManager.db.get === 'function')
            ? await dataManager.db.get('config', dismissedKey)
            : null;
        if (!(dismissedCfg && dismissedCfg.done)) {
            showAnnualClosingBanner = mOrders.some(o => _getDashOrderYearMonth(o)?.y === annualPrevYear);
        }
    }

    const weeklyHtml = weeksList.map((w, i) => {
        const wTotal = curMonthOrders
            .filter(o => {
                const isoDay = _normalizeDashIsoDay(o.dateISO || o.date);
                const day = isoDay ? parseInt(isoDay.slice(8, 10), 10) : NaN;
                return Number.isFinite(day) && day >= w.start && day <= w.end;
            })
            .reduce((sum, o) => sum + (parseFloat(o.amount) || 0), 0);

        const isCur = isCurrentRealMonth && realTodayDay >= w.start && realTodayDay <= w.end;
        const rangeLabel = w.start === w.end ? `${w.start}` : `${w.start}–${w.end}`;

        return `
            <div class="weekly-stat-card ${isCur ? 'current-week' : ''}">
                <div class="weekly-card-top">
                    <span class="weekly-label">Sem. ${i + 1}</span>
                    ${isCur ? '<span class="weekly-now-dot" title="Semana actual"></span>' : `<span class="weekly-range">${rangeLabel}</span>`}
                </div>
                <span class="weekly-amount">${formatCurrency(Math.round(wTotal))}</span>
            </div>
        `;
    }).join('');

    const avgOrderMonth = stats.stats.pedidosMes > 0 ? (stats.ventasMes.total / stats.stats.pedidosMes) : 0;
    const topClientes = stats.topClientes || [];
    const maxTopAmount = topClientes.length > 0 ? (topClientes[0].amount || 0) : 0;
    const topClientsHtml = topClientes.length > 0
        ? topClientes.map(c => _buildDashTopClientRowHtml(c, maxTopAmount)).join('')
        : `<div class="dash-empty-box">Sin pedidos registrados en ${monthLabelCap} ${year}</div>`;

    let contentHtml = `<main class="dash-main">`;

    contentHtml += `
        <div class="dash-top-controls-row">
            <div class="dash-period-box">
                <span class="dash-period-kicker">${isToday ? 'Mes en curso' : 'Histórico mensual'}</span>
                <h2 class="dash-period-title">${monthLabelCap} ${year}</h2>
            </div>
            <div class="date-selector-container">
                <button type="button" class="nav-date-btn" onclick="changeDashMonth(-1)" title="Mes anterior" aria-label="Mes anterior">
                    <span class="material-icons-round">chevron_left</span>
                </button>
                <button type="button" onclick="resetDashDate()" class="btn-today-selector ${isToday ? 'is-current' : ''}">HOY</button>
                <button type="button" class="nav-date-btn" onclick="changeDashMonth(1)" title="Mes siguiente" aria-label="Mes siguiente">
                    <span class="material-icons-round">chevron_right</span>
                </button>
            </div>
        </div>

        <div class="dash-quick-actions-grid">
            <button type="button" class="dash-quick-card" onclick="renderDepartamentos()">
                <span class="dash-quick-icon is-blue"><span class="material-icons-round">groups</span></span>
                <span class="dash-quick-label">Departamentos</span>
            </button>
            <button type="button" class="dash-quick-card" onclick="openCalendarModal()">
                <span class="dash-quick-icon is-amber"><span class="material-icons-round">calendar_month</span></span>
                <span class="dash-quick-label">Calendario</span>
            </button>
            <button type="button" class="dash-quick-card" onclick="openVisitNotesModal()">
                ${dueVisitAlerts.length > 0 ? `<span class="dash-quick-badge">${dueVisitAlerts.length}</span>` : ''}
                <span class="dash-quick-icon is-teal"><span class="material-icons-round">edit_note</span></span>
                <span class="dash-quick-label">Notas visita</span>
            </button>
        </div>

        <div id="dashWeeklyDueBannerSlot"></div>

        ${dueVisitAlerts.length > 0 ? `
        <div class="dash-visit-alert-banner" onclick="openVisitNotesModal()">
            <div class="dash-visit-alert-icon">
                <span class="material-icons-round">notifications_active</span>
            </div>
            <div class="dash-visit-alert-body">
                <div class="dash-visit-alert-title">
                    ${dueVisitAlerts.length === 1 ? '1 recordatorio de visita para hoy' : `${dueVisitAlerts.length} recordatorios de visita pendientes`}
                </div>
                <div class="dash-visit-alert-sub">${dueAlertPreview}${dueVisitAlerts.length > 2 ? ` (+${dueVisitAlerts.length - 2} más)` : ''}</div>
            </div>
            <span class="dash-visit-alert-cta">Ver</span>
        </div>
        ` : ''}

        ${showAnnualClosingBanner ? `
        <div id="annualClosingReportBanner" style="display:flex;flex-direction:column;gap:12px;padding:14px 16px;margin-bottom:14px;border-radius:16px;background:${isDarkDash ? 'rgba(14,165,233,0.16)' : '#f0f9ff'};border:1px solid ${isDarkDash ? 'rgba(56,189,248,0.4)' : '#bae6fd'};box-shadow:${isDarkDash ? '0 4px 16px rgba(15,23,42,0.35)' : '0 2px 10px rgba(2,132,199,0.09)'};">
            <div style="display:flex;align-items:flex-start;gap:12px;">
                <div style="width:40px;height:40px;border-radius:12px;display:flex;align-items:center;justify-content:center;flex-shrink:0;background:${isDarkDash ? 'rgba(14,165,233,0.28)' : '#dbeafe'};color:${isDarkDash ? '#7dd3fc' : '#0369a1'};">
                    <span class="material-icons-round" style="font-size:22px;">picture_as_pdf</span>
                </div>
                <div style="flex:1;min-width:0;">
                    <div style="font-size:15px;font-weight:800;line-height:1.25;color:${isDarkDash ? '#f8fafc' : '#0c4a6e'};">Informe anual ${annualPrevYear} en PDF</div>
                    <div style="margin-top:3px;font-size:13px;line-height:1.35;color:${isDarkDash ? '#cbd5e1' : '#334155'};">Balance completo, conclusiones y plan para mejorar en ${annualPrevYear + 1} (7 páginas A4).</div>
                </div>
            </div>
            <div style="display:flex;gap:10px;width:100%;">
                <button type="button" onclick="downloadAnnualClosingPdf(${annualPrevYear}, this)" style="flex:1.45;min-height:44px;padding:10px 14px;border:none;border-radius:12px;background:#0284c7;color:#ffffff;font-size:14px;font-weight:700;cursor:pointer;display:inline-flex;align-items:center;justify-content:center;gap:6px;">
                    <span class="material-icons-round" style="font-size:18px;">download</span>
                    <span>Descargar PDF</span>
                </button>
                <button type="button" onclick="dismissAnnualReportBanner(${annualPrevYear})" style="flex:0.75;min-height:44px;padding:10px 12px;border:1px solid ${isDarkDash ? 'rgba(148,163,184,0.4)' : '#cbd5e1'};border-radius:12px;background:${isDarkDash ? 'rgba(15,23,42,0.55)' : '#ffffff'};color:${isDarkDash ? '#e2e8f0' : '#475569'};font-size:14px;font-weight:700;cursor:pointer;">
                    Ocultar
                </button>
            </div>
        </div>
        ` : ''}

        <section class="dash-hero-card">
            <div class="dash-hero-top">
                <span class="dash-hero-eyebrow">VENTAS DEL MES</span>
                <button type="button" class="dash-tier-pill" onclick="openGoalsModal()" title="Ver objetivos del mes">
                    <span class="material-icons-round">ads_click</span>
                    <span>${activeLabel}</span>
                </button>
            </div>

            <div class="dash-hero-amount">${formatCurrency(Math.round(monthSales))}</div>

            <div class="dash-hero-goal-box" onclick="openGoalsModal()" role="button" tabindex="0">
                <div class="dash-hero-goal-row">
                    <span class="dash-hero-goal-label">Objetivo ${activeTierPct}%: <strong>${formatCurrency(Math.round(activeTarget))}</strong></span>
                    <span class="dash-hero-goal-pct" style="color: ${barColor};">${currentProgressPercent}%</span>
                </div>
                <div class="dash-progress-track">
                    <div class="dash-progress-fill" style="width: ${currentProgressPercent}%; background-color: ${barColor};"></div>
                </div>
                <div class="dash-hero-goal-sub">${goalStatusLine}</div>
            </div>

            <div class="dash-hero-footer">
                ${yoyChipHtml}
                <span class="dash-days-chip">
                    <span class="material-icons-round">event_repeat</span>
                    <span>${daysText}</span>
                </span>
            </div>
        </section>

        <section class="dash-section-block">
            <div class="dash-section-head">
                <span class="dash-section-title">Desglose semanal</span>
                <span class="dash-section-meta">${weeksList.length} semanas</span>
            </div>
            <div class="weekly-sales-grid">
                ${weeklyHtml}
            </div>
        </section>

        <section class="dash-card dash-chart-card">
            <div class="dash-chart-head">
                <div class="dash-chart-title-wrap">
                    <span class="dash-chart-icon">
                        <span class="material-icons-round">analytics</span>
                    </span>
                    <h3 class="dash-chart-title">Tendencia de Ventas</h3>
                </div>
                <div class="dash-chart-seg" role="group" aria-label="Rango del gráfico">
                    <button type="button" class="dash-chart-seg-btn ${_dashChartRange === '6m' ? 'is-active' : ''}" data-range="6m" onclick="setDashChartRange('6m')">6M</button>
                    <button type="button" class="dash-chart-seg-btn ${_dashChartRange === '12m' ? 'is-active' : ''}" data-range="12m" onclick="setDashChartRange('12m')">12M</button>
                </div>
            </div>
            <div class="dash-chart-subbar">
                <div class="dash-chart-legend">
                    <span class="dash-legend-item"><i class="is-prev"></i>Ant.</span>
                    <span class="dash-legend-item"><i class="is-cur"></i>Actual</span>
                </div>
                <div id="dashChartDeltaWrap">${_buildChartPeriodDeltaHtml(stats.tendencia || [], _dashChartRange)}</div>
            </div>
            <div id="dashChartWrap" class="dash-chart-wrap ${_dashChartRange === '12m' ? 'is-12m' : 'is-6m'}">
                <div class="dash-chart-yaxis">
                    <canvas id="trendChartYAxis"></canvas>
                </div>
                <div id="trendChartScroll" class="dash-chart-scroll">
                    <div class="dash-chart-canvas-box">
                        <canvas id="trendChart"></canvas>
                    </div>
                </div>
            </div>
            <div id="dashChartSwipeHint" class="dash-chart-swipe-hint" style="display: ${_dashChartRange === '12m' ? 'flex' : 'none'};">
                <span class="material-icons-round">swipe</span>
                <span>Desliza horizontalmente para ver los 12 meses</span>
            </div>
        </section>

        <section class="dash-stats-grid-3">
            <div class="dash-kpi-card is-indigo">
                <span class="dash-kpi-icon is-indigo"><span class="material-icons-round">group</span></span>
                <div class="dash-kpi-val">${stats.stats.clientesActivos}</div>
                <div class="dash-kpi-lbl">Clientes Activos</div>
                <div class="dash-kpi-sub">Con pedido</div>
            </div>
            <div class="dash-kpi-card is-green">
                <span class="dash-kpi-icon is-green"><span class="material-icons-round">shopping_cart</span></span>
                <div class="dash-kpi-val">${stats.stats.pedidosMes}</div>
                <div class="dash-kpi-lbl">Pedidos Mes</div>
                <div class="dash-kpi-sub">${stats.stats.pedidosAnio} en ${year}</div>
            </div>
            <div class="dash-kpi-card is-amber">
                <span class="dash-kpi-icon is-amber"><span class="material-icons-round">payments</span></span>
                <div class="dash-kpi-val">${formatCurrency(Math.round(avgOrderMonth))}</div>
                <div class="dash-kpi-lbl">Media Pedido</div>
                <div class="dash-kpi-sub">Ticket medio</div>
            </div>
        </section>

        <section class="dash-top-clients-section">
            <div class="dash-section-head">
                <span class="dash-section-title">
                    <span class="material-icons-round dash-top-trophy">emoji_events</span>
                    Top Clientes Mensual
                </span>
                <span class="dash-section-meta">${topClientes.length} ${topClientes.length === 1 ? 'tienda' : 'tiendas'}</span>
            </div>
            <div class="dash-top-clients-list">
                ${topClientsHtml}
            </div>
        </section>
    `;

    // Modales de Informe
    contentHtml += `
        <div id="reportModal" class="modal-overlay">
            <div class="modal-content" style="max-width: 450px; margin: 0 auto;">
                <div class="modal-header">
                    <h2 class="text-xl font-bold">Informe Estratégico</h2>
                    <button class="icon-btn" onclick="closeReportModal()"><span class="material-icons-round">close</span></button>
                </div>
                <div class="modal-body">
                    <p class="text-sm text-gray mb-4">Descarga el <strong>Informe Ejecutivo Anual en PDF</strong> (7 páginas A4 con diagnóstico, conclusiones y plan de mejora para el año siguiente) o exporta los datos brutos del periodo a Excel.</p>
                    <div class="flex gap-4 mb-4">
                        <div class="form-group flex-1">
                            <label class="form-label">Desde</label>
                            <input type="date" id="reportStartDate" class="form-input" value="${year}-01-01">
                        </div>
                        <div class="form-group flex-1">
                            <label class="form-label">Hasta</label>
                            <input type="date" id="reportEndDate" class="form-input" value="${year < todayDate.getFullYear() ? `${year}-12-31` : _toLocalISODate(new Date())}">
                        </div>
                    </div>
                    <button type="button" style="width: 100%; min-height: 46px; margin-bottom: 10px; padding: 12px 16px; border: none; border-radius: 12px; background: linear-gradient(135deg, #009ee3 0%, #0284c7 100%); color: #ffffff; font-family: inherit; font-size: 0.95rem; font-weight: 800; box-shadow: 0 4px 12px rgba(2, 132, 199, 0.25); cursor: pointer; display: inline-flex; align-items: center; justify-content: center; gap: 8px;" onclick="downloadStrategicReportPdf(this)">
                        <span class="material-icons-round" style="font-size: 20px;">picture_as_pdf</span>
                        <span>Descargar Informe Ejecutivo PDF</span>
                    </button>
                    <div class="flex gap-3">
                        <button class="btn-premium-secondary flex-1" onclick="previewReport()">
                            <span class="material-icons-round">visibility</span>
                            Previsualizar
                        </button>
                        <button class="btn-action-excel flex-1" onclick="generateStrategicReport()">
                            <span class="material-icons-round">description</span>
                            Excel
                        </button>
                    </div>
                </div>
            </div>
        </div>
        
        <div id="previewModal" class="modal-overlay">
            <div class="modal-content" style="max-width: 90%; width: 600px;">
                <div class="modal-header">
                    <h2 class="text-xl font-bold">Vista Previa de Ventas</h2>
                    <button class="icon-btn" onclick="document.getElementById('previewModal').classList.remove('open')">
                        <span class="material-icons-round">close</span>
                    </button>
                </div>
                <div id="previewContent" class="modal-body" style="max-height: 70vh; overflow-y: auto;">
                </div>
            </div>
        </div>
    `;

    contentHtml += '</main>';
    contentHtml += renderBottomNav('dash');

    app.innerHTML = headerHtml + contentHtml; if(window.restoreScroll) window.restoreScroll();
    
    if (typeof initDashCharts === 'function') initDashCharts(stats);
    if (window.activeCurrentNav) window.activeCurrentNav('dash');
    _renderDashWeeklyDueBanner();

    // Ocultar Splash Screen tras un breve retardo para asegurar suavidad
    if (_dashSplashTimer) clearTimeout(_dashSplashTimer);
    _dashSplashTimer = setTimeout(() => {
        _dashSplashTimer = null;
        const splash = document.getElementById('splash-screen');
        if (splash) splash.classList.add('splash-hidden');

        if (!window._startupVisitAlertsChecked) {
            window._startupVisitAlertsChecked = true;
            if (dueVisitAlerts.length > 0) {
                openStartupVisitAlertsModal(dueVisitAlerts);
            }
        }
    }, 800);

    // Auto-scroll a la semana actual en el carrusel y habilitar arrastre con ratón
    if (_dashScrollTimer) clearTimeout(_dashScrollTimer);
    _dashScrollTimer = setTimeout(() => {
        _dashScrollTimer = null;
        const grid = document.querySelector('.weekly-sales-grid');
        const current = document.querySelector('.weekly-stat-card.current-week');
        if (grid && current) {
            const scrollLeft = current.offsetLeft - (grid.offsetWidth / 2) + (current.offsetWidth / 2);
            grid.scrollTo({ left: scrollLeft, behavior: 'smooth' });
        }
        initCarouselDrag('.weekly-sales-grid');
        initCarouselDrag('#trendChartScroll');
        
        // Auto-scroll del gráfico al extremo derecho
        const trendChartScroll = document.getElementById('trendChartScroll');
        if (trendChartScroll) {
            trendChartScroll.scrollLeft = trendChartScroll.scrollWidth;
        }
    }, 500);
}

// Funciones de control del selector de fecha y objetivos
window.changeDashMonth = function(offset) {
    currentDashDate = new Date(currentDashDate.getFullYear(), currentDashDate.getMonth() + offset, 1);
    renderDash();
};

window.resetDashDate = function() {
    currentDashDate = new Date();
    renderDash();
};

window.getActiveSelectedYear = function() {
    return (currentDashDate && !Number.isNaN(currentDashDate.getTime()))
        ? currentDashDate.getFullYear()
        : new Date().getFullYear();
};

function openGoalsModal() {
    const selectedYear = currentDashDate.getFullYear();
    if (typeof window.renderObjetivos === 'function') {
        window.renderObjetivos(false, selectedYear);
    }
}
window.openGoalsModal = openGoalsModal;


function initCarouselDrag(selector) {
    const slider = document.querySelector(selector);
    if (!slider) return;

    let isDown = false;
    let startX;
    let scrollLeft;

    slider.addEventListener('mousedown', (e) => {
        isDown = true;
        slider.style.cursor = 'grabbing';
        startX = e.pageX - slider.offsetLeft;
        scrollLeft = slider.scrollLeft;
    });

    slider.addEventListener('mouseleave', () => {
        isDown = false;
        slider.style.cursor = 'grab';
    });

    slider.addEventListener('mouseup', () => {
        isDown = false;
        slider.style.cursor = 'grab';
    });

    slider.addEventListener('mousemove', (e) => {
        if (!isDown) return;
        e.preventDefault();
        const x = e.pageX - slider.offsetLeft;
        const walk = (x - startX) * 2; 
        slider.scrollLeft = scrollLeft - walk;
    });
}


window.setDashChartRange = function(range) {
    if (range !== '6m' && range !== '12m') return;
    _dashChartRange = range;
    document.querySelectorAll('.dash-chart-seg-btn').forEach(btn => {
        btn.classList.toggle('is-active', btn.dataset.range === range);
    });
    const wrap = document.getElementById('dashChartWrap');
    if (wrap) {
        wrap.classList.toggle('is-6m', range === '6m');
        wrap.classList.toggle('is-12m', range === '12m');
    }
    const hint = document.getElementById('dashChartSwipeHint');
    if (hint) hint.style.display = range === '12m' ? 'flex' : 'none';
    const deltaWrap = document.getElementById('dashChartDeltaWrap');
    if (deltaWrap && _lastDashStats) {
        deltaWrap.innerHTML = _buildChartPeriodDeltaHtml(_lastDashStats.tendencia || [], range);
    }
    if (_lastDashStats) {
        initDashCharts(_lastDashStats);
        if (range === '12m') {
            if (_dashChartScrollTimer) clearTimeout(_dashChartScrollTimer);
            _dashChartScrollTimer = setTimeout(() => {
                _dashChartScrollTimer = null;
                const sc = document.getElementById('trendChartScroll');
                if (sc) sc.scrollLeft = sc.scrollWidth;
            }, 60);
        }
    }
};

async function initDashCharts(stats) {
    let canvas = document.getElementById('trendChart');
    if (!canvas) return;
    if (typeof Chart === 'undefined') {
        console.warn('Chart.js no está disponible (modo offline o error de carga).');
        return;
    }
    _lastDashStats = stats;

    // Destruir instancias previas si existen para evitar duplicados y flickering
    if (window.myTrendChart) {
        window.myTrendChart.destroy();
        window.myTrendChart = null;
    }
    if (window.myTrendChartYAxis) {
        window.myTrendChartYAxis.destroy();
        window.myTrendChartYAxis = null;
    }

    // Reemplazar el nodo <canvas> para limpiar cualquier escala DPR o atributo residual en WebView/Android
    if (canvas.parentNode) {
        const freshCanvas = document.createElement('canvas');
        freshCanvas.id = 'trendChart';
        canvas.parentNode.replaceChild(freshCanvas, canvas);
        canvas = freshCanvas;
    }
    const safeDpr = Math.min(Math.max(window.devicePixelRatio || 1, 1), 2);

    const ctx = canvas.getContext('2d');
    const is6m = _dashChartRange === '6m';
    const rawSeries = Array.isArray(stats.tendencia) ? stats.tendencia : [];
    const series = is6m ? rawSeries.slice(-6) : rawSeries;

    const labels = series.map(t => t.mes);
    const currentData = series.map(t => t.ventas);
    const lastYearData = series.map(t => t.ventasAnterior);

    const maxSeriesVal = Math.max(0, ...currentData, ...lastYearData);
    const niceScale = _computeChartNiceScale(maxSeriesVal);

    const isDark = document.body.classList.contains('dark-mode');
    const textColor = isDark ? '#94a3b8' : '#64748b';
    const gridColor = isDark ? 'rgba(148, 163, 184, 0.12)' : 'rgba(148, 163, 184, 0.22)';
    const prevBarColor = isDark ? 'rgba(148, 163, 184, 0.38)' : '#cbd5e1';

    const curGrad = ctx.createLinearGradient(0, 10, 0, 185);
    curGrad.addColorStop(0, '#38bdf8');
    curGrad.addColorStop(1, '#0284c7');

    // En modo 12M usamos eje Y fijo alineado exactamente a niceScale; en 6M el canvas principal dibuja su propio eje Y nativo
    let yAxisCanvas = document.getElementById('trendChartYAxis');
    if (!is6m && yAxisCanvas) {
        if (yAxisCanvas.parentNode) {
            const freshY = document.createElement('canvas');
            freshY.id = 'trendChartYAxis';
            yAxisCanvas.parentNode.replaceChild(freshY, yAxisCanvas);
            yAxisCanvas = freshY;
        }
        window.myTrendChartYAxis = new Chart(yAxisCanvas.getContext('2d'), {
            type: 'bar',
            data: {
                labels: labels,
                datasets: [
                    { data: lastYearData, backgroundColor: 'transparent' },
                    { data: currentData, backgroundColor: 'transparent' }
                ]
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                devicePixelRatio: safeDpr,
                layout: { padding: { top: 8, bottom: 0, left: 2, right: 0 } },
                plugins: { legend: { display: false }, tooltip: { enabled: false } },
                scales: {
                    x: {
                        grid: { display: false, drawBorder: false },
                        border: { display: false },
                        ticks: { color: 'transparent', font: { size: 10.5, weight: '800' }, padding: 8 }
                    },
                    y: {
                        min: 0,
                        max: niceScale.max,
                        grid: { display: false, drawBorder: false },
                        border: { display: false },
                        ticks: {
                            stepSize: niceScale.stepSize,
                            color: textColor,
                            font: { size: 10.5, weight: '700' },
                            callback: _formatChartAxisTick,
                            padding: 4
                        }
                    }
                },
                animation: false
            }
        });
    }

    window.myTrendChart = new Chart(ctx, {
        type: 'bar',
        data: {
            labels: labels,
            datasets: [
                {
                    label: 'Año Anterior',
                    data: lastYearData,
                    backgroundColor: prevBarColor,
                    borderRadius: { topLeft: 6, topRight: 6, bottomLeft: 2, bottomRight: 2 },
                    borderSkipped: false,
                    barPercentage: 0.82,
                    categoryPercentage: 0.68
                },
                {
                    label: 'Año Actual',
                    data: currentData,
                    backgroundColor: curGrad,
                    borderRadius: { topLeft: 6, topRight: 6, bottomLeft: 2, bottomRight: 2 },
                    borderSkipped: false,
                    barPercentage: 0.82,
                    categoryPercentage: 0.68
                }
            ]
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            devicePixelRatio: safeDpr,
            layout: {
                padding: { top: 8, bottom: 0, left: 0, right: 4 }
            },
            plugins: {
                legend: { display: false },
                tooltip: {
                    mode: 'index',
                    intersect: false,
                    backgroundColor: isDark ? '#0f172a' : '#ffffff',
                    titleColor: isDark ? '#f8fafc' : '#0f172a',
                    titleFont: { size: 13, weight: '800' },
                    bodyColor: isDark ? '#cbd5e1' : '#475569',
                    bodyFont: { size: 12, weight: '600' },
                    borderColor: isDark ? '#334155' : '#e2e8f0',
                    borderWidth: 1,
                    cornerRadius: 12,
                    padding: 10,
                    boxPadding: 6,
                    callbacks: {
                        label: function(context) {
                            const label = context.dataset.label || '';
                            const val = context.parsed.y !== null ? formatCurrency(Math.round(context.parsed.y)) : '0 €';
                            return `${label}: ${val}`;
                        },
                        afterBody: function(items) {
                            if (!items || items.length < 2 || !items[0]?.parsed || !items[1]?.parsed) return '';
                            const prev = items[0].parsed.y || 0;
                            const cur = items[1].parsed.y || 0;
                            if (prev <= 0 && cur <= 0) return '';
                            const pct = prev > 0 ? ((cur - prev) / prev) * 100 : 100;
                            const sign = pct >= 0 ? '+' : '';
                            return `\nVariación: ${sign}${pct.toFixed(1)}%`;
                        }
                    }
                }
            },
            scales: {
                y: {
                    min: 0,
                    max: niceScale.max,
                    grid: {
                        color: gridColor,
                        drawBorder: false,
                        tickLength: 0
                    },
                    border: { display: false, dash: [4, 4] },
                    ticks: {
                        display: is6m,
                        stepSize: niceScale.stepSize,
                        color: textColor,
                        font: { size: 10.5, weight: '700' },
                        callback: _formatChartAxisTick,
                        padding: 6
                    }
                },
                x: {
                    grid: { display: false },
                    border: { display: false },
                    ticks: {
                        color: textColor,
                        font: { size: 10.5, weight: '800' },
                        autoSkip: false,
                        maxRotation: 0,
                        padding: 8
                    }
                }
            },
            interaction: {
                intersect: false,
                mode: 'index'
            }
        }
    });

    // Asegurar medida exacta tras el pintado inicial en WebView/Android (evita gráfico en miniatura al abrir)
    const refChart = window.myTrendChart;
    const refAxis = window.myTrendChartYAxis;
    const doSafeResize = () => {
        if (refChart && window.myTrendChart === refChart) {
            try { refChart.resize(); refChart.update('none'); } catch (_) {}
        }
        if (refAxis && window.myTrendChartYAxis === refAxis) {
            try { refAxis.resize(); refAxis.update('none'); } catch (_) {}
        }
    };
    if (typeof requestAnimationFrame === 'function') {
        requestAnimationFrame(() => requestAnimationFrame(doSafeResize));
    }
    setTimeout(doSafeResize, 180);
}

function openReportModal() {
    const modal = document.getElementById('reportModal');
    if (modal) modal.classList.add('open');
}

function closeReportModal() {
    const modal = document.getElementById('reportModal');
    if (modal) modal.classList.remove('open');
}

function openAnnualClosingReport(year) {
    const targetYear = parseInt(year, 10) || (new Date().getFullYear() - 1);
    openReportModal();
    const startInput = document.getElementById('reportStartDate');
    const endInput = document.getElementById('reportEndDate');
    if (startInput) startInput.value = `${targetYear}-01-01`;
    if (endInput) endInput.value = `${targetYear}-12-31`;
}

function _getCurrentIsoWeekKey() {
    const now = new Date();
    const d = new Date(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()));
    const dayNum = d.getUTCDay() || 7;
    d.setUTCDate(d.getUTCDate() + 4 - dayNum);
    const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
    const weekNo = Math.ceil((((d - yearStart) / 86400000) + 1) / 7);
    return `${d.getUTCFullYear()}-W${String(weekNo).padStart(2, '0')}`;
}

async function _renderDashWeeklyDueBanner() {
    const slot = document.getElementById('dashWeeklyDueBannerSlot');
    if (!slot || typeof window.computeDueCycleSummary !== 'function') return;
    const weekKey = _getCurrentIsoWeekKey();
    try {
        if (localStorage.getItem('weekly_due_banner_dismissed_week') === weekKey) {
            slot.innerHTML = '';
            return;
        }
        const [clients, orders] = await Promise.all([
            dataManager.getClients(),
            dataManager.getOrders()
        ]);
        const summary = window.computeDueCycleSummary(clients, orders);
        const overdueN = summary.overdue.length;
        const weekN = summary.thisWeek.length;
        if (overdueN + weekN === 0) {
            slot.innerHTML = '';
            return;
        }
        const isDark = document.body.classList.contains('dark-mode');
        const bg = isDark ? 'rgba(245, 158, 11, 0.14)' : '#fffbeb';
        const border = isDark ? 'rgba(251, 191, 36, 0.38)' : '#fde68a';
        const titleColor = isDark ? '#fef3c7' : '#92400e';
        const subColor = isDark ? '#fde68a' : '#b45309';

        // Verificar que seguimos en Dash y el slot existe
        const liveSlot = document.getElementById('dashWeeklyDueBannerSlot');
        if (!liveSlot) return;

        liveSlot.innerHTML = `
            <div style="margin:10px 0 2px;padding:12px 13px;border-radius:16px;background:${bg};border:1px solid ${border};display:flex;flex-direction:column;gap:9px;">
                <div style="display:flex;align-items:center;gap:10px;">
                    <div style="width:36px;height:36px;border-radius:11px;background:${isDark ? 'rgba(245,158,11,0.22)' : '#fef3c7'};color:${isDark ? '#fbbf24' : '#d97706'};display:flex;align-items:center;justify-content:center;flex-shrink:0;">
                        <span class="material-icons-round" style="font-size:20px;">event_available</span>
                    </div>
                    <div style="flex:1;min-width:0;">
                        <div style="font-size:14px;font-weight:800;color:${titleColor};line-height:1.2;">Repaso semanal de pedidos</div>
                        <div style="font-size:12px;font-weight:700;color:${subColor};margin-top:2px;">${overdueN} atrasados · ${weekN} esta semana</div>
                    </div>
                </div>
                <div style="display:flex;gap:8px;width:100%;">
                    <button type="button" onclick="if(typeof window.openWeeklyDueAlerts==='function') window.openWeeklyDueAlerts();" style="flex:1.4;min-height:40px;padding:8px 12px;border:none;border-radius:11px;background:#d97706;color:#ffffff;font-family:inherit;font-size:13px;font-weight:800;cursor:pointer;">
                        Ver lista
                    </button>
                    <button type="button" onclick="dismissWeeklyDueBanner()" style="flex:0.8;min-height:40px;padding:8px 10px;border:1px solid ${border};border-radius:11px;background:${isDark ? 'rgba(15,23,42,0.5)' : '#ffffff'};color:${titleColor};font-family:inherit;font-size:13px;font-weight:700;cursor:pointer;">
                        Ocultar
                    </button>
                </div>
            </div>
        `;
    } catch (err) {
        console.warn('No se pudo calcular el aviso semanal de pedidos:', err);
    }
}

function dismissWeeklyDueBanner() {
    try {
        localStorage.setItem('weekly_due_banner_dismissed_week', _getCurrentIsoWeekKey());
    } catch (_) {}
    const slot = document.getElementById('dashWeeklyDueBannerSlot');
    if (slot) slot.innerHTML = '';
}
window.dismissWeeklyDueBanner = dismissWeeklyDueBanner;

async function downloadAnnualClosingPdf(year, btn = null) {
    const targetYear = parseInt(year, 10) || (new Date().getFullYear() - 1);
    if (typeof window.downloadAnnualReportPdf !== 'function') {
        alert("El generador de PDF todavía no está cargado. Actualiza la app e inténtalo de nuevo.");
        return;
    }
    const origHtml = btn ? btn.innerHTML : '';
    if (btn) {
        btn.disabled = true;
        btn.innerHTML = '<span class="material-icons-round" style="font-size:18px;">hourglass_top</span><span>Generando PDF...</span>';
    }
    try {
        const res = await window.downloadAnnualReportPdf(targetYear);
        if (res && res.success) {
            if (targetYear < new Date().getFullYear()) {
                await dismissAnnualReportBanner(targetYear);
            }
            alert(`Informe anual PDF (${res.filename}) descargado correctamente.`);
        }
    } catch (e) {
        console.error('Error descargando informe anual PDF:', e);
        alert("Error al generar el PDF: " + (e.message || e));
    } finally {
        if (btn && document.body.contains(btn)) {
            btn.disabled = false;
            btn.innerHTML = origHtml;
        }
    }
}

async function downloadStrategicReportPdf(btn = null) {
    const endEl = document.getElementById('reportEndDate');
    const startEl = document.getElementById('reportStartDate');
    const refVal = (endEl && endEl.value) || (startEl && startEl.value) || '';
    const m = String(refVal).match(/^(\d{4})-/);
    const targetYear = m ? parseInt(m[1], 10) : (new Date().getMonth() === 0 ? new Date().getFullYear() - 1 : new Date().getFullYear());
    closeReportModal();
    await downloadAnnualClosingPdf(targetYear, btn);
}

async function dismissAnnualReportBanner(year) {
    const targetYear = parseInt(year, 10);
    if (targetYear && dataManager && dataManager.db && typeof dataManager.db.put === 'function') {
        try {
            await dataManager.db.put('config', {
                key: `annual_pdf_report_dismissed_${targetYear}`,
                done: true,
                timestamp: new Date().toISOString()
            });
        } catch (e) {
            console.warn('No se pudo guardar el descarte del aviso anual:', e);
        }
    }
    const banner = document.getElementById('annualClosingReportBanner');
    if (banner) banner.remove();
}

window.renderDash = renderDash;
window.initDashCharts = initDashCharts;
window.openReportModal = openReportModal;
window.closeReportModal = closeReportModal;
window.openAnnualClosingReport = openAnnualClosingReport;
window.downloadAnnualClosingPdf = downloadAnnualClosingPdf;
window.downloadStrategicReportPdf = downloadStrategicReportPdf;
window.dismissAnnualReportBanner = dismissAnnualReportBanner;

// --- CALENDARIO VISUAL INTERACTIVO ---
let currentCalendarDate = new Date();

async function openCalendarModal(year, month) {
    if (year !== undefined && month !== undefined) {
        currentCalendarDate = new Date(year, month, 1);
    }
    
    let modal = document.getElementById('calendarModal');
    if (!modal) {
        modal = document.createElement('div');
        modal.id = 'calendarModal';
        modal.className = 'modal-overlay';
        document.body.appendChild(modal);
    }
    
    modal.innerHTML = `
        <div class="modal-content" style="max-width: 400px;">
            <div class="modal-header">
                <h2 class="text-xl font-bold">Calendario de Actividad</h2>
                <button class="icon-btn text-white" onclick="closeCalendarModal()"><span class="material-icons-round">close</span></button>
            </div>
            <div id="calendarContainer" class="modal-body">
                <!-- El calendario se renderiza aquí -->
            </div>
        </div>
    `;
    
    modal.classList.add('open');
    renderCalendar();
}

async function renderCalendar() {
    const container = document.getElementById('calendarContainer');
    if (!container) return;

    const year = currentCalendarDate.getFullYear();
    const month = currentCalendarDate.getMonth();
    const monthName = new Intl.DateTimeFormat('es-ES', { month: 'long' }).format(currentCalendarDate);

    // Obtener pedidos del mes para resaltar días (fecha local con fallback a o.date)
    const orders = await dataManager.getOrders();
    const monthPrefix = `${year}-${String(month + 1).padStart(2, '0')}-`;
    const activeDays = new Set();
    orders.forEach(o => {
        const isoDay = _normalizeDashIsoDay(o.dateISO || o.date);
        if (isoDay && isoDay.startsWith(monthPrefix)) {
            const dayNum = parseInt(isoDay.slice(8, 10), 10);
            if (Number.isFinite(dayNum)) activeDays.add(dayNum);
        }
    });

    const isDarkCal = document.body.classList.contains('dark-mode');
    let html = `
        <div class="calendar-nav">
            <button class="icon-btn" style="color: ${isDarkCal ? '#cbd5e1' : '#64748b'};" onclick="changeCalendarMonth(-1)">
                <span class="material-icons-round">chevron_left</span>
            </button>
            <div class="calendar-title" style="color: ${isDarkCal ? '#f8fafc' : ''};">${monthName} ${year}</div>
            <button class="icon-btn" style="color: ${isDarkCal ? '#cbd5e1' : '#64748b'};" onclick="changeCalendarMonth(1)">
                <span class="material-icons-round">chevron_right</span>
            </button>
        </div>
        
        <div class="calendar-grid">
            <div class="calendar-day-header">Lun</div>
            <div class="calendar-day-header">Mar</div>
            <div class="calendar-day-header">Mié</div>
            <div class="calendar-day-header">Jue</div>
            <div class="calendar-day-header">Vie</div>
            <div class="calendar-day-header">Sáb</div>
            <div class="calendar-day-header">Dom</div>
    `;

    const firstDay = new Date(year, month, 1).getDay();
    // Ajustar a Lunes como primer día (JS: 0=Dom, 1=Lun...)
    const startOffset = firstDay === 0 ? 6 : firstDay - 1;
    const daysInMonth = new Date(year, month + 1, 0).getDate();
    const today = new Date();
    const isCurrentMonth = today.getFullYear() === year && today.getMonth() === month;

    // Espacios vacíos al principio
    for (let i = 0; i < startOffset; i++) {
        html += '<div class="calendar-day empty"></div>';
    }

    // Días del mes
    for (let d = 1; d <= daysInMonth; d++) {
        const hasOrders = activeDays.has(d);
        const isToday = isCurrentMonth && today.getDate() === d;
        const dateKey = `${year}-${String(month + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
        
        html += `
            <div class="calendar-day ${isToday ? 'today' : ''} ${hasOrders ? 'has-orders' : ''}" 
                 onclick="viewDayOrders('${dateKey}', ${d})">
                ${d}
            </div>
        `;
    }

    html += '</div>';
    html += `<div id="dayOrdersContainer" class="day-orders-list" style="display: none;"></div>`;
    
    container.innerHTML = html;
}

function changeCalendarMonth(offset) {
    currentCalendarDate = new Date(currentCalendarDate.getFullYear(), currentCalendarDate.getMonth() + offset, 1);
    renderCalendar();
}

function _normalizeDashIsoDay(val) {
    if (!val) return '';
    const str = String(val).trim();
    if (/^\d{4}-\d{2}-\d{2}/.test(str)) return str.slice(0, 10);
    const d = new Date(str);
    if (Number.isNaN(d.getTime())) return '';
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

async function viewDayOrders(dateKey, dayNumber) {
    // Resaltar día seleccionado
    document.querySelectorAll('.calendar-day').forEach(el => el.classList.remove('selected'));
    const dayEls = document.querySelectorAll('.calendar-day:not(.empty)');
    const selectedEl = Array.from(dayEls).find(el => el.textContent.trim() === String(dayNumber));
    if (selectedEl) selectedEl.classList.add('selected');

    const container = document.getElementById('dayOrdersContainer');
    const orders = await dataManager.getOrders();
    const dayOrders = orders.filter(o => _normalizeDashIsoDay(o.dateISO || o.date) === dateKey);

    if (dayOrders.length === 0) {
        container.style.display = 'none';
        return;
    }

    container.style.display = 'block';
    
    const dayTotal = dayOrders.reduce((acc, o) => acc + (parseFloat(o.amount) || 0), 0);
    const isDarkDay = document.body.classList.contains('dark-mode');

    let html = `
        <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 22px; padding: 0 4px;">
            <p style="margin: 0; font-size: 11px; color: ${isDarkDay ? '#94a3b8' : '#64748b'}; letter-spacing: 0.5px; display: flex; align-items: baseline; gap: 5px;">
                <span style="font-weight: 950; text-transform: uppercase; color: ${isDarkDay ? '#f8fafc' : '#1e293b'};">Pedidos del día ${dayNumber}</span>
                <span style="font-weight: 400; font-style: italic; text-transform: none; letter-spacing: normal; color: ${isDarkDay ? '#94a3b8' : '#94a3b8'};">
                    (${dayOrders.length} ${dayOrders.length === 1 ? 'pedido' : 'pedidos'})
                </span>
            </p>
            <div style="background: ${isDarkDay ? 'rgba(14,165,233,0.18)' : '#f0f9ff'}; color: ${isDarkDay ? '#7dd3fc' : '#0369a1'}; font-size: 11px; font-weight: 900; padding: 4px 12px; border-radius: 99px; border: 1px solid ${isDarkDay ? 'rgba(56,189,248,0.4)' : '#bae6fd'};">
                ${formatCurrency(Math.round(dayTotal))}
            </div>
        </div>
    `;
    
    dayOrders.forEach(o => {
        const safeIdArg = _escapeDashHtml(JSON.stringify(String(o.id ?? '')));
        html += `
            <div class="day-order-item" style="${isDarkDay ? 'background:#1e293b;border-color:#334155;' : ''}" onclick="closeCalendarModal(); openEditOrderModal(${safeIdArg})">
                <div style="font-weight: 800; color: ${isDarkDay ? '#f1f5f9' : '#1e293b'}; text-transform: uppercase;">${_escapeDashHtml(o.shop)}</div>
                <div style="font-weight: 900; color: ${isDarkDay ? '#38bdf8' : '#0ea5e9'};">${formatCurrency(Math.round(parseFloat(o.amount) || 0))}</div>
            </div>
        `;
    });
    
    container.innerHTML = html;
    container.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
}

function closeCalendarModal() {
    const modal = document.getElementById('calendarModal');
    if (modal) modal.classList.remove('open');
}

window.openCalendarModal = openCalendarModal;
window.closeCalendarModal = closeCalendarModal;
window.changeCalendarMonth = changeCalendarMonth;
window.viewDayOrders = viewDayOrders;

async function previewReport() {
    const start = document.getElementById('reportStartDate').value;
    const end = document.getElementById('reportEndDate').value;
    if (!start || !end) return alert("Selecciona fechas");

    const content = document.getElementById('previewContent');
    content.innerHTML = '<div class="text-center p-8"><span class="material-icons-round animate-spin">sync</span> Generando Informe BI...</div>';
    document.getElementById('previewModal').classList.add('open');

    try {
        const orders = await dataManager.getOrders();
        const clients = await dataManager.getClients();
        const lookup = dataManager.buildClientLookup(clients);
        const salesHistory = await dataManager.getSalesHistory();
        
        const startD = _parseDashLocalDate(start);
        const endD = _parseDashLocalDate(end);
        if (!startD || !endD) {
            content.innerHTML = '<p style="padding:20px;text-align:center;color:#ef4444;font-weight:700;">Las fechas seleccionadas no son válidas.</p>';
            return;
        }
        startD.setHours(0, 0, 0, 0);
        endD.setHours(23, 59, 59, 999);
        if (startD > endD) {
            content.innerHTML = '<p style="padding:20px;text-align:center;color:#ef4444;font-weight:700;">La fecha inicial no puede ser posterior a la final.</p>';
            return;
        }
        
        const currentOrders = orders.filter(o => {
            const d = _parseDashLocalDate(o.dateISO || o.date);
            return d && d >= startD && d <= endD;
        });
        
        const ventasActual = currentOrders.reduce((s, o) => s + (parseFloat(o.amount) || 0), 0);
        
        // Sumar los meses equivalentes del año anterior desde el historial, respetando saltos de año
        const reportMonths = _getReportMonths(startD, endD, 120);
        let ventasAnterior = 0;
        reportMonths.forEach(({ y, m }) => {
            const prevYData = salesHistory[y - 1];
            if (Array.isArray(prevYData)) {
                ventasAnterior += (prevYData[m] || 0);
            }
        });

        const diff = ventasActual - ventasAnterior;
        const crecimiento = ventasAnterior > 0 ? (diff / ventasAnterior * 100).toFixed(1) : '---';

        const activeClients = new Set(currentOrders.map(o => {
            const c = dataManager.resolveClientForOrder(o, lookup);
            return c ? `code_${c.code}` : `shop_${normalizeTextKey(o.shop)}`;
        })).size;
        const totalOrders = currentOrders.length;
        const avgTicket = totalOrders > 0 ? ventasActual / totalOrders : 0;

        let html = `
            <div class="report-preview-kpi-grid">
                <div class="report-preview-kpi-card is-primary">
                    <p class="report-preview-kpi-label">Ventas Periodo</p>
                    <h3 class="report-preview-kpi-val">${formatCurrency(Math.round(ventasActual))}</h3>
                    <div class="report-preview-kpi-trend ${diff >= 0 ? 'is-pos' : 'is-neg'}">
                        <span class="material-icons-round">${diff >= 0 ? 'trending_up' : 'trending_down'}</span>
                        <span>${crecimiento}% vs año ant.</span>
                    </div>
                </div>
                <div class="report-preview-kpi-card">
                    <p class="report-preview-kpi-label">Clientes Activos</p>
                    <h3 class="report-preview-kpi-val">${activeClients}</h3>
                    <p class="report-preview-kpi-sub">Ticket medio: <strong>${formatCurrency(Math.round(avgTicket))}</strong></p>
                </div>
            </div>
            
            <p class="report-preview-section-title">Top Clientes en el periodo</p>
            <div class="report-preview-table-wrap">
                <table class="report-preview-table">
                    <thead>
                        <tr>
                            <th style="width: 55%; text-align: left;">TIENDA</th>
                            <th style="width: 25%; text-align: right;">IMPORTE</th>
                            <th style="width: 20%; text-align: right;">PED.</th>
                        </tr>
                    </thead>
                    <tbody>
        `;

        const clientStats = {};
        currentOrders.forEach(o => {
            const c = dataManager.resolveClientForOrder(o, lookup);
            const key = c ? `code_${c.code}` : `shop_${normalizeTextKey(o.shop)}`;
            const displayName = c ? c.name : o.shop;
            if (!clientStats[key]) clientStats[key] = { name: displayName, amount: 0, count: 0 };
            clientStats[key].amount += (parseFloat(o.amount) || 0);
            clientStats[key].count++;
        });

        const sorted = Object.values(clientStats)
            .sort((a,b) => b.amount - a.amount)
            .slice(0, 15);

        if (sorted.length === 0) {
            const emptyColor = document.body.classList.contains('dark-mode') ? '#94a3b8' : '#64748b';
            html += `<tr><td colspan="3" style="padding: 20px; text-align: center; color: ${emptyColor}; font-weight: 700;">No hay pedidos registrados en este periodo.</td></tr>`;
        } else {
            sorted.forEach(data => {
                html += `
                    <tr>
                        <td class="is-shop">${_escapeDashHtml(data.name || '')}</td>
                        <td class="is-amount">${formatCurrency(Math.round(data.amount))}</td>
                        <td class="is-count">${data.count}</td>
                    </tr>
                `;
            });
        }

        html += '</tbody></table></div>';
        html += '<p class="report-preview-footnote">💡 Descarga el Excel para ver el informe BI completo de 8 pestañas.</p>';
        content.innerHTML = html;
    } catch (e) {
        console.error(e);
        content.innerHTML = '<p class="text-red-500 p-4">Error al generar vista previa</p>';
    }
}

async function generateStrategicReport() {
    try {
        const start = document.getElementById('reportStartDate').value;
        const end = document.getElementById('reportEndDate').value;
        if (!start || !end) return alert("Selecciona fechas");
        if (typeof XLSX === 'undefined') {
            return alert("La librería de Excel no está disponible ahora (revisa tu conexión e inténtalo de nuevo).");
        }

        const startD = _parseDashLocalDate(start);
        const endD = _parseDashLocalDate(end);
        if (!startD || !endD) return alert("Las fechas seleccionadas no son válidas.");
        startD.setHours(0, 0, 0, 0);
        endD.setHours(23, 59, 59, 999);
        if (startD > endD) return alert("La fecha inicial no puede ser posterior a la final.");

        const orders = await dataManager.getOrders();
        const clients = await dataManager.getClients();
        const salesHistory = await dataManager.getSalesHistory();
        const lookup = dataManager.buildClientLookup(clients);
        const getClientKey = (o) => {
            const c = dataManager.resolveClientForOrder(o, lookup);
            return c ? `code_${c.code}` : `shop_${normalizeTextKey(o.shop)}`;
        };
        
        const currentOrders = orders.filter(o => {
            const d = _parseDashLocalDate(o.dateISO || o.date);
            return d && d >= startD && d <= endD;
        });

        const wb = XLSX.utils.book_new();

        // 1. KPIs RESUMEN
        const ventasActual = currentOrders.reduce((s, o) => s + (parseFloat(o.amount) || 0), 0);
        
        const reportMonths = _getReportMonths(startD, endD, 120);
        let ventasAnterior = 0;
        reportMonths.forEach(({ y, m }) => {
            const prevYData = salesHistory[y - 1];
            if (Array.isArray(prevYData)) {
                ventasAnterior += (prevYData[m] || 0);
            }
        });
        const prevYears = Array.from(new Set(reportMonths.map(({ y }) => y - 1)));
        const prevYearsLabel = prevYears.length > 0 ? prevYears.join(', ') : String(startD.getFullYear() - 1);
        const diff = ventasActual - ventasAnterior;
        
        const kpis = [
            { "MÉTRICA": "Ventas Totales (Periodo Base)", "VALOR": Math.round(ventasActual), "NOTA": "" },
            { "MÉTRICA": `Ventas Año Anterior (${prevYearsLabel})`, "VALOR": Math.round(ventasAnterior), "NOTA": "Datos históricos consolidados" },
            { "MÉTRICA": "Crecimiento de facturación (%)", "VALOR": ventasAnterior > 0 ? (diff/ventasAnterior*100).toFixed(1) + '%' : '---', "NOTA": diff >= 0 ? "Positivo" : "Negativo" },
            { "MÉTRICA": "Total Pedidos (Periodo Base)", "VALOR": currentOrders.length, "NOTA": "" },
            { "MÉTRICA": "Ticket Medio de Compra (€)", "VALOR": currentOrders.length > 0 ? Math.round(ventasActual/currentOrders.length) : 0, "NOTA": "" },
            { "MÉTRICA": "Clientes Únicos Activos", "VALOR": new Set(currentOrders.map(o => getClientKey(o))).size, "NOTA": "Distintos clientes que compraron ahora" }
        ];
        
        const shopsBeforeStart = new Set(orders.filter(o => {
            const d = new Date(o.dateISO || o.date);
            return !Number.isNaN(d.getTime()) && d < startD;
        }).map(o => getClientKey(o)));
        const newClients = Array.from(new Set(currentOrders.map(o => getClientKey(o)))).filter(k => !shopsBeforeStart.has(k)).length;
        kpis.push({ "MÉTRICA": "Recién Adquiridos (1ª Compra)", "VALOR": newClients, "NOTA": "Atraídos en esta fecha concreta" });

        XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(kpis), "1. KPIs Resumen");

        // 2. EVOLUC MENSUAL
        const monthNames = ["Ene", "Feb", "Mar", "Abr", "May", "Jun", "Jul", "Ago", "Sep", "Oct", "Nov", "Dic"];
        const spansMultipleYears = new Set(reportMonths.map(({ y }) => y)).size > 1;
        const evolution = [];
        reportMonths.forEach(({ y, m }) => {
            const monthOrders = currentOrders.filter(o => {
                const ym = _getDashOrderYearMonth(o);
                return ym.y === y && ym.m === m;
            });
            const actual = monthOrders.reduce((s, o) => s + (parseFloat(o.amount) || 0), 0);
            const prevYData = salesHistory[y - 1];
            const prev = Array.isArray(prevYData) ? (prevYData[m] || 0) : 0;
            evolution.push({
                "MES": spansMultipleYears ? `${monthNames[m]} ${y}` : monthNames[m],
                "VENTAS FECHAS": Math.round(actual),
                "VENTAS AÑO ANTERIOR": Math.round(prev),
                "DIFERENCIA (€)": Math.round(actual - prev),
                "Nº PEDIDOS MES": monthOrders.length
            });
        });
        XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(evolution), "2. Evoluc Mensual");

        // 3. TOP CLIENTES
        const clientStats = {};
        currentOrders.forEach(o => {
            const c = dataManager.resolveClientForOrder(o, lookup);
            const key = getClientKey(o);
            const displayName = c ? c.name : o.shop;
            if (!clientStats[key]) clientStats[key] = { name: displayName, client: c, amount: 0, count: 0 };
            clientStats[key].amount += (parseFloat(o.amount) || 0);
            clientStats[key].count++;
        });
        const ranking = Object.values(clientStats)
            .sort((a,b) => b.amount - a.amount)
            .map((data, idx) => {
                const c = data.client || {};
                return {
                    "RANKING": idx + 1,
                    "CÓDIGO": c.code || "---",
                    "TIENDA": data.name,
                    "FACTURACIÓN (€)": Math.round(data.amount),
                    "Nº PEDIDOS": data.count,
                    "TICKET MEDIO (€)": Math.round(data.amount / data.count),
                    "PROVINCIA": c.province || "---"
                };
            });
        XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(ranking), "3. Top Clientes");

        // 4. FUGAS RIESGO
        const currentShops = new Set(currentOrders.map(o => getClientKey(o)));
        const prevYearSet = new Set(prevYears);
        const prevOrdersExist = orders.filter(o => {
            const ym = _getDashOrderYearMonth(o);
            return prevYearSet.has(ym.y);
        });
        const prevShopsStats = {};
        prevOrdersExist.forEach(o => {
            const k = getClientKey(o);
            if (!currentShops.has(k)) {
                const c = dataManager.resolveClientForOrder(o, lookup);
                const displayName = c ? c.name : o.shop;
                if (!prevShopsStats[k]) prevShopsStats[k] = { name: displayName, amount: 0 };
                prevShopsStats[k].amount += (parseFloat(o.amount) || 0);
            }
        });
        const fugas = Object.values(prevShopsStats).map(item => ({ "KPI": "CLIENTE PERDIDO", "TIENDA": item.name, "VENTA AÑO PASADO": Math.round(item.amount) }));
        if (fugas.length === 0) fugas.push({ "INFO": "No hay datos de pedidos detallados del año anterior para detectar fugas." });
        XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(fugas), "4. Fugas Riesgo");

        // 5. GEOGRAFICO
        const provStats = {};
        const pobStats = {};
        currentOrders.forEach(o => {
            const c = dataManager.resolveClientForOrder(o, lookup) || {};
            const prov = (c.province || "DESCONOCIDO").toUpperCase();
            const pob = (c.location || "DESCONOCIDO").toUpperCase();
            if (!provStats[prov]) provStats[prov] = { amount: 0, count: 0 };
            provStats[prov].amount += (parseFloat(o.amount) || 0);
            provStats[prov].count++;
            if (!pobStats[pob]) pobStats[pob] = { amount: 0, count: 0 };
            pobStats[pob].amount += (parseFloat(o.amount) || 0);
            pobStats[pob].count++;
        });
        const provRows = Object.entries(provStats).sort((a,b) => b[1].amount - a[1].amount).map(([p, d]) => ({ "PROVINCIA": p, "FACTURACIÓN (€)": Math.round(d.amount), "Nº PEDIDOS": d.count }));
        const pobRows = Object.entries(pobStats).sort((a,b) => b[1].amount - a[1].amount).map(([p, d]) => ({ "POBLACIÓN": p, "FACTURACIÓN (€)": Math.round(d.amount), "Nº PEDIDOS": d.count }));
        XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(provRows), "5a. Geog Prov");
        XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(pobRows), "5b. Geog Pobla");

        // 6. TRAMOS
        const tramos = { "<100€": 0, "100-500€": 0, "500-1000€": 0, ">1000€": 0 };
        currentOrders.forEach(o => {
            const amt = parseFloat(o.amount) || 0;
            if (amt < 100) tramos["<100€"]++;
            else if (amt < 500) tramos["100-500€"]++;
            else if (amt < 1000) tramos["500-1000€"]++;
            else tramos[">1000€"]++;
        });
        XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(Object.entries(tramos).map(([t, c]) => ({ "TRAMO": t, "Nº PEDIDOS": c }))), "6. Tramos Ticket");

        // 7. BASE DE DATOS
        const dbSheet = currentOrders
            .sort((a, b) => {
                const yA = _getDashOrderYearMonth(a).y;
                const yB = _getDashOrderYearMonth(b).y;
                if (yA !== yB) return yA - yB;
                return (parseInt(a.displayId, 10) || 0) - (parseInt(b.displayId, 10) || 0);
            })
            .map(o => {
                const c = dataManager.resolveClientForOrder(o, lookup) || {};
                const localOrderDate = _parseDashLocalDate(o.dateISO || o.date);
                return {
                    "Nº": o.displayId || String(o.id).split('-').pop(),
                    "FECHA": localOrderDate ? localOrderDate.toLocaleDateString('es-ES') : '---',
                    "CÓDIGO": c.code || o.clientCode || "---",
                    "TIENDA": c.name || o.shop,
                    "IMPORTE": Math.round(parseFloat(o.amount) || 0),
                    "PROVINCIA": (c.province || "---").toUpperCase(),
                    "POBLACIÓN": (c.location || "---").toUpperCase()
                };
            });
        XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(dbSheet), "7. Base de Datos");

        // APLICAR ESTILOS AVANZADOS A TODAS LAS HOJAS
        wb.SheetNames.forEach(name => {
            const ws = wb.Sheets[name];
            if (!ws || !ws['!ref']) return;
            const range = XLSX.utils.decode_range(ws['!ref']);
            const colWidths = [];

            for (let C = range.s.c; C <= range.e.c; ++C) {
                let maxWidth = 10;
                for (let R = range.s.r; R <= range.e.r; ++R) {
                    const addr = XLSX.utils.encode_cell({ r: R, c: C });
                    if (!ws[addr]) continue;
                    
                    // Estilo común: Todo centrado
                    ws[addr].s = {
                        alignment: { horizontal: "center", vertical: "center" }
                    };

                    // Formato de número: Separador de miles (#,##0)
                    if (ws[addr].t === 'n') {
                        ws[addr].z = '#,##0';
                    }

                    // Encabezados en negrita y color
                    if (R === 0) {
                        ws[addr].s.font = { bold: true };
                        ws[addr].s.fill = { fgColor: { rgb: "F1F5F9" } };
                        ws[addr].s.border = { bottom: { style: "thin" } };
                    }

                    // Calcular ancho
                    const val = ws[addr].v ? String(ws[addr].v) : "";
                    if (val.length > maxWidth) maxWidth = val.length;
                }
                colWidths.push({ wch: maxWidth + 4 });
            }
            ws['!cols'] = colWidths;
        });

        let writeOk = false;
        try {
            XLSX.writeFile(wb, `Informe_Estrategico_${start}_al_${end}.xlsx`);
            writeOk = true;
        } catch (writeErr) {
            console.error('Error descargando Informe Estratégico:', writeErr);
            alert("No se pudo descargar el archivo Excel. Inténtalo de nuevo.");
        }
        if (writeOk) {
            closeReportModal();
        }
    } catch (e) {
        console.error(e);
        alert("Error generando Informe BI");
    }
}

window.previewReport = previewReport;
window.generateStrategicReport = generateStrategicReport;

// --- NOTAS DE VISITA Y RECORDATORIOS ---
let _visitNotesFilter = 'all';
let _visitNotesSearch = '';

function _escapeDashHtml(val) {
    return String(val ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

function _formatShortDashDate(dateVal) {
    if (!dateVal) return '--/--/--';
    const parts = String(dateVal).split('-');
    if (parts.length === 3 && parts[0].length === 4) {
        return `${parts[2].slice(0, 2)}/${parts[1]}/${parts[0].slice(-2)}`;
    }
    const d = new Date(dateVal);
    if (Number.isNaN(d.getTime())) return '--/--/--';
    return `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}/${String(d.getFullYear()).slice(-2)}`;
}

function _getTodayLocalISODash() {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

async function openVisitNotesModal(filterMode = null, searchQuery = null) {
    if (filterMode !== null) _visitNotesFilter = filterMode;
    if (searchQuery !== null) _visitNotesSearch = searchQuery;

    let modal = document.getElementById('visitNotesModal');
    if (!modal) {
        modal = document.createElement('div');
        modal.id = 'visitNotesModal';
        modal.className = 'modal-overlay';
        document.body.appendChild(modal);
    }

    modal.innerHTML = `
        <div class="modal-content vn-modal-shell">
            <div class="vn-modal-header">
                <div class="vn-modal-title-wrap">
                    <span class="material-icons-round">edit_note</span>
                    <h2>Notas de Visita</h2>
                </div>
                <button type="button" class="vn-close-btn" onclick="closeVisitNotesModal()" aria-label="Cerrar">
                    <span class="material-icons-round">close</span>
                </button>
            </div>

            <div class="vn-controls-bar">
                <div class="vn-filter-tabs">
                    <button type="button" class="vn-filter-tab ${_visitNotesFilter === 'all' ? 'is-active' : ''}" onclick="setVisitNotesFilter('all')">Todas</button>
                    <button type="button" class="vn-filter-tab ${_visitNotesFilter === 'alerts' ? 'is-active' : ''}" onclick="setVisitNotesFilter('alerts')">Con alerta</button>
                    <button type="button" class="vn-filter-tab ${_visitNotesFilter === 'done' ? 'is-active' : ''}" onclick="setVisitNotesFilter('done')">Completadas</button>
                </div>
                <div class="vn-search-box">
                    <span class="material-icons-round">search</span>
                    <input type="text" id="visitNotesSearchInput" value="${_escapeDashHtml(_visitNotesSearch)}"
                           placeholder="Buscar tienda o nota..." oninput="filterVisitNotesList(this.value)">
                </div>
            </div>

            <div id="visitNotesListContainer" class="vn-list-body"></div>
        </div>
    `;

    modal.classList.add('open');
    document.body.classList.add('no-scroll');
    if (typeof window.initClearableInputs === 'function') {
        window.initClearableInputs(modal);
    }
    await renderVisitNotesList(true);
}

async function renderVisitNotesList(forceRefresh = true) {
    const container = document.getElementById('visitNotesListContainer');
    if (!container) return;

    if (forceRefresh || !_visitNotesCache) {
        const allNotes = await dataManager.getVisitNotes();
        const dueAlerts = typeof dataManager.getDueVisitAlerts === 'function'
            ? await dataManager.getDueVisitAlerts()
            : [];
        const prospectAlerts = Array.isArray(dueAlerts)
            ? dueAlerts.filter(a => a && a.isProspect)
            : [];

        _visitNotesCache = [
            ...allNotes.map(n => ({ ...n, isProspect: false })),
            ...prospectAlerts.map(a => ({
                ...a,
                isProspect: true,
                done: false,
                date: a.dueDate || a.alertDate || '',
                createdAt: a.alertDate || a.dueDate || ''
            }))
        ];
    }
    const combined = _visitNotesCache;

    const todayISO = _getTodayLocalISODash();
    const normFn = window.normalizeTextKey || (s => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim());
    const q = normFn(_visitNotesSearch);

    const filtered = combined.filter(n => {
        if (_visitNotesFilter === 'alerts' && (n.done || !n.alertDate)) return false;
        if (_visitNotesFilter === 'done' && (n.isProspect || !n.done)) return false;
        if (q) {
            const hay = normFn(`${n.clientName || ''} ${n.clientCode || ''} ${n.location || ''} ${n.note || ''} ${n.isProspect ? 'posible prospecto' : ''}`);
            if (!hay.includes(q)) return false;
        }
        return true;
    }).sort((a, b) => {
        const keyA = a.createdAt || a.alertDate || a.date || '';
        const keyB = b.createdAt || b.alertDate || b.date || '';
        return String(keyB).localeCompare(String(keyA));
    });

    if (filtered.length === 0) {
        container.innerHTML = `
            <div class="vn-empty-state">
                <span class="material-icons-round">event_note</span>
                <p>${combined.length === 0 ? 'Todavía no has guardado ninguna nota de visita.' : 'No hay notas que coincidan con este filtro.'}</p>
            </div>
        `;
        return;
    }

    const isDark = document.body.classList.contains('dark-mode');
    container.innerHTML = filtered.map(n => {
        if (n.isProspect) {
            const safePidAttr = _escapeDashHtml(n.prospectId || '');
            const alertShort = _formatShortDashDate(n.alertDate || n.dueDate);
            const isOverdue = n.alertDate && n.alertDate < todayISO;
            const alertBadgeHtml = n.alertDate
                ? `<span class="vn-alert-badge ${isOverdue ? 'vn-alert-overdue' : 'vn-alert-today'}">🔔 ${isOverdue ? `Vencida (${alertShort})` : `HOY (${alertShort})`}</span>`
                : '';
            const prospectBadge = `<span style="display:inline-flex;align-items:center;padding:2px 7px;border-radius:999px;background:${isDark ? 'rgba(245,158,11,0.22)' : '#fef3c7'};color:${isDark ? '#fcd34d' : '#b45309'};border:1px solid ${isDark ? 'rgba(245,158,11,0.45)' : '#fcd34d'};font-size:11px;font-weight:900;letter-spacing:0.2px;flex-shrink:0;">POSIBLE</span>`;
            const amberText = isDark ? '#fbbf24' : '#b45309';
            const amberCardBorder = isDark ? 'rgba(245,158,11,0.45)' : '#fcd34d';
            const amberBtnBg = isDark ? 'rgba(245,158,11,0.16)' : '#fffbeb';
            const locBg = isDark ? '#0f172a' : '#f1f5f9';
            const locCol = isDark ? '#cbd5e1' : '#475569';

            return `
                <div class="vn-note-card" style="border-color: ${amberCardBorder};" data-prospect-id="${safePidAttr}">
                    <div class="vn-note-top" style="cursor: pointer;" data-prospect-id="${safePidAttr}" onclick="openProspectFromVisitNote(this.dataset.prospectId, 'visitNotesModal')">
                        <button type="button" class="vn-store-link" style="gap: 6px; min-width: 0; color: ${amberText};" data-prospect-id="${safePidAttr}" onclick="event.stopPropagation(); openProspectFromVisitNote(this.dataset.prospectId, 'visitNotesModal')">
                            ${prospectBadge}
                            <span style="overflow: hidden; text-overflow: ellipsis; white-space: nowrap;">${_escapeDashHtml(n.clientName || 'Posible cliente')}</span>
                            <span class="material-icons-round" style="flex-shrink: 0;">open_in_new</span>
                        </button>
                        <span class="vn-note-date">${alertShort}</span>
                    </div>

                    <div class="vn-note-text" style="cursor: pointer;" data-prospect-id="${safePidAttr}" onclick="openProspectFromVisitNote(this.dataset.prospectId, 'visitNotesModal')">${_escapeDashHtml(n.note || 'Visita programada')}</div>

                    <div class="vn-note-badges">
                        ${alertBadgeHtml}
                        ${n.location ? `<span class="vn-alert-badge" style="background: ${locBg}; color: ${locCol};">📍 ${_escapeDashHtml(n.location)}</span>` : ''}
                    </div>

                    <div class="vn-note-actions vn-note-actions-row">
                        <button type="button" class="vn-act-btn vn-act-row" style="background: ${amberBtnBg}; border-color: ${amberCardBorder}; color: ${amberText};" data-prospect-id="${safePidAttr}" onclick="openProspectFromVisitNote(this.dataset.prospectId, 'visitNotesModal')">
                            <span class="material-icons-round">badge</span>
                            <span>Ver ficha</span>
                        </button>
                        <button type="button" class="vn-act-btn vn-act-row vn-act-done" data-prospect-id="${safePidAttr}" onclick="completeProspectVisitAlert(this.dataset.prospectId, 'visit')">
                            <span class="material-icons-round">check_circle</span>
                            <span>Hecho</span>
                        </button>
                    </div>
                </div>
            `;
        }

        const safeId = _escapeDashHtml(n.id);
        const safeCodeAttr = _escapeDashHtml(n.clientCode || '');
        const noteDate = _formatShortDashDate(n.date);
        let alertBadgeHtml = '';

        if (n.alertDate) {
            const alertShort = _formatShortDashDate(n.alertDate);
            if (n.done) {
                alertBadgeHtml = `<span class="vn-alert-badge vn-alert-done">✓ Alerta ${alertShort}</span>`;
            } else if (n.alertDate < todayISO) {
                alertBadgeHtml = `<span class="vn-alert-badge vn-alert-overdue">🔔 Vencida (${alertShort})</span>`;
            } else if (n.alertDate === todayISO) {
                alertBadgeHtml = `<span class="vn-alert-badge vn-alert-today">🔔 HOY (${alertShort})</span>`;
            } else {
                alertBadgeHtml = `<span class="vn-alert-badge vn-alert-future">🔔 ${alertShort}</span>`;
            }
        }

        return `
            <div class="vn-note-card ${n.done ? 'is-done' : ''}">
                <div class="vn-note-top">
                    <button type="button" class="vn-store-link" data-client-code="${safeCodeAttr}" onclick="openClientFromVisitNote(this.dataset.clientCode, 'visitNotesModal')">
                        <span>${_escapeDashHtml(n.clientName || 'Cliente')}</span>
                        <span class="material-icons-round">open_in_new</span>
                    </button>
                    <span class="vn-note-date">${noteDate}</span>
                </div>

                <div id="vn-text-${safeId}" class="vn-note-text">${_escapeDashHtml(n.note || '')}</div>

                ${alertBadgeHtml ? `<div class="vn-note-badges">${alertBadgeHtml}</div>` : ''}

                <div id="vn-edit-${safeId}" class="vn-edit-box" style="display: none;">
                    <textarea id="vn-edit-text-${safeId}" class="vn-edit-textarea" rows="2">${_escapeDashHtml(n.note || '')}</textarea>
                    <div class="vn-edit-date-row">
                        <label for="vn-edit-date-${safeId}">Alerta:</label>
                        <input type="date" id="vn-edit-date-${safeId}" class="vn-edit-date" value="${_escapeDashHtml(n.alertDate || '')}">
                        <button type="button" class="vn-edit-clear-date" data-date-id="vn-edit-date-${safeId}" onclick="document.getElementById(this.dataset.dateId).value=''" title="Quitar fecha de alerta">✕</button>
                    </div>
                    <div class="vn-edit-actions">
                        <button type="button" class="vn-edit-btn vn-edit-cancel" data-note-id="${safeId}" onclick="cancelEditVisitNote(this.dataset.noteId)">Cancelar</button>
                        <button type="button" class="vn-edit-btn vn-edit-save" data-note-id="${safeId}" onclick="saveEditVisitNote(this.dataset.noteId)">Guardar</button>
                    </div>
                </div>

                <div class="vn-note-actions">
                    ${(!n.done && n.alertDate) ? `
                    <button type="button" class="vn-act-btn vn-act-snooze" data-note-id="${safeId}" onclick="snoozeVisitNoteFromModal(this.dataset.noteId, 7, 'visit')" title="Posponer 7 días">
                        <span class="material-icons-round">update</span>
                        <span>+7d</span>
                    </button>` : ''}
                    <button type="button" class="vn-act-btn ${n.done ? 'vn-act-reopen' : 'vn-act-done'}" data-note-id="${safeId}" onclick="toggleVisitNoteStatus(this.dataset.noteId, 'visit')">
                        <span class="material-icons-round">${n.done ? 'replay' : 'check_circle'}</span>
                        <span>${n.done ? 'Reabrir' : 'Hecha'}</span>
                    </button>
                    <button type="button" class="vn-act-btn vn-act-edit" data-note-id="${safeId}" onclick="startEditVisitNote(this.dataset.noteId)" title="Editar nota o alerta">
                        <span class="material-icons-round">edit</span>
                        <span>Editar</span>
                    </button>
                    <button type="button" class="vn-act-btn vn-act-del" data-note-id="${safeId}" onclick="deleteVisitNoteFromModal(this.dataset.noteId)" title="Eliminar nota">
                        <span class="material-icons-round">delete_outline</span>
                        <span>Borrar</span>
                    </button>
                </div>
            </div>
        `;
    }).join('');
}

function closeVisitNotesModal() {
    const modal = document.getElementById('visitNotesModal');
    if (modal) modal.classList.remove('open');
    document.body.classList.remove('no-scroll');
}

function setVisitNotesFilter(mode) {
    _visitNotesFilter = mode;
    const modal = document.getElementById('visitNotesModal');
    if (modal) {
        const tabs = modal.querySelectorAll('.vn-filter-tab');
        tabs.forEach(btn => {
            const onClickAttr = btn.getAttribute('onclick') || '';
            btn.classList.toggle('is-active', onClickAttr.includes(`'${mode}'`));
        });
        renderVisitNotesList(false);
    } else {
        openVisitNotesModal(mode, _visitNotesSearch);
    }
}

function filterVisitNotesList(val) {
    _visitNotesSearch = val || '';
    renderVisitNotesList(false);
}

async function openStartupVisitAlertsModal(dueAlerts = null) {
    const list = Array.isArray(dueAlerts) ? dueAlerts : await dataManager.getDueVisitAlerts();
    if (!list || list.length === 0) {
        closeStartupVisitAlertsModal();
        return;
    }

    let modal = document.getElementById('startupVisitAlertsModal');
    if (!modal) {
        modal = document.createElement('div');
        modal.id = 'startupVisitAlertsModal';
        modal.className = 'modal-overlay';
        document.body.appendChild(modal);
    }

    const todayISO = _getTodayLocalISODash();
    const isDarkStartup = document.body.classList.contains('dark-mode');

    modal.innerHTML = `
        <div class="modal-content vn-modal-shell vn-startup-shell">
            <div class="vn-startup-header">
                <div class="vn-modal-title-wrap">
                    <span class="material-icons-round">notifications_active</span>
                    <div>
                        <h2>Recordatorios de Visita</h2>
                        <p>${list.length === 1 ? 'Tienes 1 aviso pendiente para hoy' : `Tienes ${list.length} avisos pendientes`}</p>
                    </div>
                </div>
                <button type="button" class="vn-close-btn" onclick="closeStartupVisitAlertsModal()" aria-label="Cerrar">
                    <span class="material-icons-round">close</span>
                </button>
            </div>

            <div class="vn-list-body">
                ${list.map(n => {
                    if (n.isProspect) {
                        const safePidAttr = _escapeDashHtml(n.prospectId || '');
                        const isOverdue = n.alertDate && n.alertDate < todayISO;
                        const alertShort = _formatShortDashDate(n.alertDate || n.dueDate);
                        const amberText = isDarkStartup ? '#fbbf24' : '#b45309';
                        const amberCardBorder = isDarkStartup ? 'rgba(245,158,11,0.45)' : '#fcd34d';
                        const amberBtnBg = isDarkStartup ? 'rgba(245,158,11,0.16)' : '#fffbeb';
                        const prospectBadge = `<span style="display:inline-flex;align-items:center;padding:2px 7px;border-radius:999px;background:${isDarkStartup ? 'rgba(245,158,11,0.22)' : '#fef3c7'};color:${isDarkStartup ? '#fcd34d' : '#b45309'};border:1px solid ${amberCardBorder};font-size:11px;font-weight:900;letter-spacing:0.2px;flex-shrink:0;">POSIBLE</span>`;
                        return `
                            <div class="vn-note-card" style="border-color: ${amberCardBorder};" data-prospect-id="${safePidAttr}">
                                <div class="vn-note-top">
                                    <button type="button" class="vn-store-link" style="gap: 6px; min-width: 0; color: ${amberText};" data-prospect-id="${safePidAttr}" onclick="openProspectFromVisitNote(this.dataset.prospectId, 'startupVisitAlertsModal')">
                                        ${prospectBadge}
                                        <span style="overflow: hidden; text-overflow: ellipsis; white-space: nowrap;">${_escapeDashHtml(n.clientName || 'Posible cliente')}</span>
                                        <span class="material-icons-round" style="flex-shrink: 0;">open_in_new</span>
                                    </button>
                                    <span class="vn-alert-badge ${isOverdue ? 'vn-alert-overdue' : 'vn-alert-today'}">
                                        ${isOverdue ? `Vencida ${alertShort}` : `HOY ${alertShort}`}
                                    </span>
                                </div>
                                <div class="vn-note-text" style="cursor: pointer;" data-prospect-id="${safePidAttr}" onclick="openProspectFromVisitNote(this.dataset.prospectId, 'startupVisitAlertsModal')">${_escapeDashHtml(n.note || 'Visita programada')}</div>
                                ${n.location ? `<div class="vn-note-meta-line">📍 ${_escapeDashHtml(n.location)}</div>` : ''}
                                <div class="vn-note-actions vn-note-actions-row">
                                    <button type="button" class="vn-act-btn vn-act-row" style="background: ${amberBtnBg}; border-color: ${amberCardBorder}; color: ${amberText};" data-prospect-id="${safePidAttr}" onclick="openProspectFromVisitNote(this.dataset.prospectId, 'startupVisitAlertsModal')">
                                        <span class="material-icons-round">badge</span>
                                        <span>Ver ficha</span>
                                    </button>
                                    <button type="button" class="vn-act-btn vn-act-row vn-act-done" data-prospect-id="${safePidAttr}" onclick="completeProspectVisitAlert(this.dataset.prospectId, 'startup')">
                                        <span class="material-icons-round">check_circle</span>
                                        <span>Hecho</span>
                                    </button>
                                </div>
                            </div>
                        `;
                    }
                    const safeId = _escapeDashHtml(n.id);
                    const safeCodeAttr = _escapeDashHtml(n.clientCode || '');
                    const isOverdue = n.alertDate < todayISO;
                    const alertShort = _formatShortDashDate(n.alertDate);
                    return `
                        <div class="vn-note-card">
                            <div class="vn-note-top">
                                <button type="button" class="vn-store-link" data-client-code="${safeCodeAttr}" onclick="openClientFromVisitNote(this.dataset.clientCode, 'startupVisitAlertsModal')">
                                    <span>${_escapeDashHtml(n.clientName || 'Cliente')}</span>
                                    <span class="material-icons-round">open_in_new</span>
                                </button>
                                <span class="vn-alert-badge ${isOverdue ? 'vn-alert-overdue' : 'vn-alert-today'}">
                                    ${isOverdue ? `Vencida ${alertShort}` : `HOY ${alertShort}`}
                                </span>
                            </div>
                            <div class="vn-note-text">${_escapeDashHtml(n.note || '')}</div>
                            <div class="vn-note-meta-line">Visita del ${_formatShortDashDate(n.date)}</div>
                            <div class="vn-note-actions vn-note-actions-row">
                                <button type="button" class="vn-act-btn vn-act-row vn-act-snooze" data-note-id="${safeId}" onclick="snoozeVisitNoteFromModal(this.dataset.noteId, 7, 'startup')">
                                    <span class="material-icons-round">update</span>
                                    <span>Posponer +7d</span>
                                </button>
                                <button type="button" class="vn-act-btn vn-act-row vn-act-done" data-note-id="${safeId}" onclick="toggleVisitNoteStatus(this.dataset.noteId, 'startup')">
                                    <span class="material-icons-round">check_circle</span>
                                    <span>Hecha</span>
                                </button>
                            </div>
                        </div>
                    `;
                }).join('')}
            </div>

            <div class="vn-startup-footer">
                <button type="button" class="vn-btn-secondary" onclick="closeStartupVisitAlertsModal(); openVisitNotesModal('alerts')">Ver todas las notas</button>
                <button type="button" class="vn-btn-primary" onclick="closeStartupVisitAlertsModal()">Entendido</button>
            </div>
        </div>
    `;

    modal.classList.add('open');
}

function closeStartupVisitAlertsModal() {
    const modal = document.getElementById('startupVisitAlertsModal');
    if (modal) modal.classList.remove('open');
}

async function toggleVisitNoteStatus(noteId, source = 'visit') {
    await dataManager.toggleVisitNoteDone(noteId);
    if (source === 'startup') {
        const remaining = await dataManager.getDueVisitAlerts();
        if (remaining.length > 0) await openStartupVisitAlertsModal(remaining);
        else closeStartupVisitAlertsModal();
    } else {
        await renderVisitNotesList();
    }
    if (window.currentView === 'dash' && typeof renderDash === 'function') {
        await renderDash(true);
    }
}

async function snoozeVisitNoteFromModal(noteId, days = 7, source = 'visit') {
    await dataManager.snoozeVisitNoteAlert(noteId, days);
    if (source === 'startup') {
        const remaining = await dataManager.getDueVisitAlerts();
        if (remaining.length > 0) await openStartupVisitAlertsModal(remaining);
        else closeStartupVisitAlertsModal();
    } else {
        await renderVisitNotesList();
    }
    if (window.currentView === 'dash' && typeof renderDash === 'function') {
        await renderDash(true);
    }
}

async function deleteVisitNoteFromModal(noteId) {
    if (!confirm('¿Eliminar esta nota de visita?')) return;
    await dataManager.deleteVisitNote(noteId);
    await renderVisitNotesList();
    if (window.currentView === 'dash' && typeof renderDash === 'function') {
        await renderDash(true);
    }
}

function startEditVisitNote(noteId) {
    const textEl = document.getElementById(`vn-text-${noteId}`);
    const editBox = document.getElementById(`vn-edit-${noteId}`);
    const textarea = document.getElementById(`vn-edit-text-${noteId}`);
    if (textEl) textEl.style.display = 'none';
    if (editBox) editBox.style.display = 'flex';
    if (textarea) textarea.focus();
}

function cancelEditVisitNote(noteId) {
    const textEl = document.getElementById(`vn-text-${noteId}`);
    const editBox = document.getElementById(`vn-edit-${noteId}`);
    if (editBox) editBox.style.display = 'none';
    if (textEl) textEl.style.display = 'block';
}

async function saveEditVisitNote(noteId) {
    const textarea = document.getElementById(`vn-edit-text-${noteId}`);
    const dateInput = document.getElementById(`vn-edit-date-${noteId}`);
    const newText = textarea ? textarea.value : '';
    const newAlertDate = dateInput ? dateInput.value : '';
    await dataManager.updateVisitNote(noteId, newText, newAlertDate);
    await renderVisitNotesList();
    if (window.currentView === 'dash' && typeof renderDash === 'function') {
        await renderDash(true);
    }
}

function openClientFromVisitNote(clientCode, modalIdToClose) {
    if (modalIdToClose) {
        const m = document.getElementById(modalIdToClose);
        if (m) m.classList.remove('open');
        document.body.classList.remove('no-scroll');
    }
    if (clientCode && typeof window.openClientDetailModal === 'function') {
        window.openClientDetailModal(clientCode);
    }
}

function openProspectFromVisitNote(prospectId, modalIdToClose) {
    if (modalIdToClose) {
        const m = document.getElementById(modalIdToClose);
        if (m) m.classList.remove('open');
        document.body.classList.remove('no-scroll');
    }
    if (prospectId && typeof window.openProspectDetailModal === 'function') {
        window.openProspectDetailModal(prospectId);
    }
}

async function completeProspectVisitAlert(prospectId, source = 'visit') {
    if (!prospectId || typeof dataManager.getProspectById !== 'function' || typeof dataManager.saveProspect !== 'function') {
        return;
    }
    try {
        const p = await dataManager.getProspectById(prospectId);
        if (p) {
            await dataManager.saveProspect({
                ...p,
                nextVisitDate: '',
                nextVisitNote: ''
            });
        }
    } catch (e) {
        console.warn('Error al completar alerta de posible cliente:', e);
    }
    if (source === 'startup') {
        const remaining = await dataManager.getDueVisitAlerts();
        if (remaining.length > 0) await openStartupVisitAlertsModal(remaining);
        else closeStartupVisitAlertsModal();
    } else {
        await renderVisitNotesList();
    }
    if (window.currentView === 'dash' && typeof renderDash === 'function') {
        await renderDash(true);
    }
}

window.openVisitNotesModal = openVisitNotesModal;
window.closeVisitNotesModal = closeVisitNotesModal;
window.setVisitNotesFilter = setVisitNotesFilter;
window.filterVisitNotesList = filterVisitNotesList;
window.openStartupVisitAlertsModal = openStartupVisitAlertsModal;
window.closeStartupVisitAlertsModal = closeStartupVisitAlertsModal;
window.toggleVisitNoteStatus = toggleVisitNoteStatus;
window.snoozeVisitNoteFromModal = snoozeVisitNoteFromModal;
window.deleteVisitNoteFromModal = deleteVisitNoteFromModal;
window.startEditVisitNote = startEditVisitNote;
window.cancelEditVisitNote = cancelEditVisitNote;
window.saveEditVisitNote = saveEditVisitNote;
window.openClientFromVisitNote = openClientFromVisitNote;
window.openProspectFromVisitNote = openProspectFromVisitNote;
window.completeProspectVisitAlert = completeProspectVisitAlert;



