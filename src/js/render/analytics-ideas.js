/**
 * analytics-ideas.js — Motor de Inteligencia Comercial "Ideas de Visita"
 *
 * Aprende longitudinalmente el timing real de cada cliente (ciclo ponderado por recencia,
 * mediana anti-atípicos, estacionalidad multi-año por importe y ventanas interanuales),
 * integra historial de visitas reales, notas/alertas y pedidos en curso, y genera rutas
 * optimizadas geográficamente para smartphone vertical.
 */

// ─── CONSTANTES DEL MOTOR ──────────────────────────────────
const IDEAS_MAX_DISTANCE_KM = 10;       // Radio máximo de agrupación geográfica (10 km)
const IDEAS_MIN_PRIORITY_SCORE = 40;    // Umbral de clientes prioritarios
const IDEAS_WEIGHT_URGENCY = 0.32;      // Peso del factor urgencia sobre ciclo aprendido (apoyo)
const IDEAS_WEIGHT_SEASON  = 0.50;      // Peso principal: fechas/meses reales repetidos multi-año
const IDEAS_WEIGHT_VOLUME  = 0.18;      // Peso del factor volumen económico
const IDEAS_PROSPECT_BASE_SCORE = 24;   // Base para clientes sin historial de pedidos
const IDEAS_RECENT_VISIT_COOL_DAYS = 12; // Días de enfriamiento tras visita registrada
const IDEAS_PLAN_STORAGE_KEY = 'app_ventas_ideas_plan_v2';

// Estado de la vista
let _ideasSelectedDays = 3;
let _ideasSelectedStops = 6;
let _ideasSelectedRegion = '';
let _ideasSelectedMode = 'priority'; // 'priority' | 'mixed' | 'nearby'
let _ideasActiveTab = 'planner';     // 'planner' | 'forecast'
let _ideasForecastMonth = new Date().getMonth();
let _ideasForecastRegion = '';
let _ideasForecastTier = 'all';      // 'all' | 'high' | 'medium' | 'ordered'
let _ideasForecastQuery = '';
let _currentIdeasPlan = null;
let _currentIdeasAnalysis = null;
let _lastIdeasVisitNotes = [];
let _ideasUserCoords = null;

// ─── UTILIDADES DE FECHA Y TEXTO ───────────────────────────
function escapeIdeasHtml(text) {
    if (typeof window.escapeHtml === 'function') return window.escapeHtml(text);
    return String(text ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

function getIdeasClientKey(c) {
    if (!c) return '';
    const code = c.code !== undefined && c.code !== null ? String(c.code).trim() : '';
    if (code) return `code:${code}`;
    const name = normIdeasText(c.name || c.client?.name || '');
    const loc = normIdeasText(c.location || c.client?.location || '');
    return `name:${name}|${loc}`;
}

function normIdeasText(str) {
    if (!str) return '';
    return String(str)
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toUpperCase()
        .replace(/\s+/g, ' ')
        .trim();
}

function formatRegionDisplayName(region) {
    const r = normIdeasText(region);
    if (r === 'ASTURIAS') return 'Asturias';
    if (r === 'CANTABRIA') return 'Cantabria';
    if (r === 'LEON') return 'León';
    if (r === 'GALICIA') return 'Galicia';
    return region ? String(region) : '';
}

function parseIdeasDate(val) {
    if (!val) return null;
    if (val instanceof Date) {
        if (Number.isNaN(val.getTime())) return null;
        const d = new Date(val.getFullYear(), val.getMonth(), val.getDate());
        return d;
    }
    const raw = String(val).trim();
    if (!raw) return null;

    // YYYY-MM-DD o ISO YYYY-MM-DDTHH...
    const isoMatch = raw.match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (isoMatch) {
        return new Date(parseInt(isoMatch[1], 10), parseInt(isoMatch[2], 10) - 1, parseInt(isoMatch[3], 10));
    }
    // DD/MM/YYYY
    const esMatch = raw.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/);
    if (esMatch) {
        return new Date(parseInt(esMatch[3], 10), parseInt(esMatch[2], 10) - 1, parseInt(esMatch[1], 10));
    }

    const parsed = new Date(raw);
    if (Number.isNaN(parsed.getTime())) return null;
    return new Date(parsed.getFullYear(), parsed.getMonth(), parsed.getDate());
}

function getTodayLocalDate() {
    const now = new Date();
    return new Date(now.getFullYear(), now.getMonth(), now.getDate());
}

function getTodayLocalISO() {
    const d = getTodayLocalDate();
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
}

function haversineKm(lat1, lng1, lat2, lng2) {
    const R = 6371;
    const toRad = d => d * Math.PI / 180;
    const dLat = toRad(lat2 - lat1);
    const dLng = toRad(lng2 - lng1);
    const a = Math.sin(dLat / 2) ** 2 +
              Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) *
              Math.sin(dLng / 2) ** 2;
    return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function escapeRegExp(str) {
    return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

const _placeTermRegexCache = new Map();

function hasExactPlaceTerm(normalizedField, normalizedTerm) {
    if (!normalizedField || !normalizedTerm) return false;
    if (normalizedField === normalizedTerm) return true;
    let rx = _placeTermRegexCache.get(normalizedTerm);
    if (!rx) {
        rx = new RegExp(`(^|[^A-Z0-9])${escapeRegExp(normalizedTerm)}([^A-Z0-9]|$)`);
        _placeTermRegexCache.set(normalizedTerm, rx);
    }
    return rx.test(normalizedField);
}

function _diffDaysUTC(laterDate, earlierDate) {
    if (!laterDate || !earlierDate) return 0;
    const utcLater = Date.UTC(laterDate.getFullYear(), laterDate.getMonth(), laterDate.getDate());
    const utcEarlier = Date.UTC(earlierDate.getFullYear(), earlierDate.getMonth(), earlierDate.getDate());
    return Math.round((utcLater - utcEarlier) / (1000 * 60 * 60 * 24));
}

// ─── FASE 1: APRENDIZAJE LONGITUDINAL DE TIMING ───────────
function buildBuyingEvents(sortedOrders) {
    // Agrupar ampliaciones realizadas en <= 2 días para que no distorsionen el ciclo real
    const events = [];
    sortedOrders.forEach(o => {
        const lastEv = events[events.length - 1];
        if (lastEv) {
            const diffDays = _diffDaysUTC(o.date, lastEv.lastDate);
            if (diffDays <= 2) {
                lastEv.amount += o.amount;
                lastEv.lastDate = o.date;
                lastEv.orderCount += 1;
                return;
            }
        }
        events.push({
            date: o.date,
            lastDate: o.date,
            amount: o.amount,
            orderCount: 1
        });
    });
    return events;
}

function computeMedian(values) {
    if (!values.length) return null;
    const sorted = [...values].sort((a, b) => a - b);
    const mid = Math.floor(sorted.length / 2);
    return sorted.length % 2 === 0
        ? (sorted[mid - 1] + sorted[mid]) / 2
        : sorted[mid];
}

function analyzeClientPatterns(clients, orders, visitNotes = []) {
    const today = getTodayLocalDate();
    const todayISO = getTodayLocalISO();
    const currentYear = today.getFullYear();
    const currentMonth = today.getMonth();
    const lookup = dataManager.buildClientLookup(clients);

    // 1. Indexar pedidos por cliente
    const ordersByClientKey = {};
    (orders || []).forEach(o => {
        const matched = dataManager.resolveClientForOrder(o, lookup);
        const key = matched ? `code_${matched.code}` : `shop_${normalizeTextKey(o.shop)}`;
        if (!key) return;
        if (!ordersByClientKey[key]) ordersByClientKey[key] = [];
        ordersByClientKey[key].push(o);
    });

    // 2. Indexar notas de visita por cliente (alertas vencidas y última nota activa)
    const notesByCode = {};
    (visitNotes || []).forEach(n => {
        if (!n || !n.clientCode) return;
        const cKey = String(n.clientCode).trim();
        if (!notesByCode[cKey]) notesByCode[cKey] = [];
        notesByCode[cKey].push(n);
    });

    const patterns = [];

    (clients || []).forEach(client => {
        if (typeof window.isPlaceholderClient === 'function' && window.isPlaceholderClient(client)) return;
        if (typeof window.isInactiveClient === 'function' && window.isInactiveClient(client)) return;
        const hasCode = client.code !== undefined && client.code !== null && String(client.code).trim() !== '';
        const codeKey = hasCode ? `code_${String(client.code).trim()}` : '';
        const nameKey = normalizeTextKey(client.name) ? `shop_${normalizeTextKey(client.name)}` : '';
        const mergedRawOrders = [];
        const seenOrderRefs = new Set();
        if (codeKey && Array.isArray(ordersByClientKey[codeKey])) {
            ordersByClientKey[codeKey].forEach(o => {
                if (!seenOrderRefs.has(o)) {
                    seenOrderRefs.add(o);
                    mergedRawOrders.push(o);
                }
            });
        }
        if (nameKey && Array.isArray(ordersByClientKey[nameKey])) {
            ordersByClientKey[nameKey].forEach(o => {
                if (!seenOrderRefs.has(o)) {
                    seenOrderRefs.add(o);
                    mergedRawOrders.push(o);
                }
            });
        }
        const rawOrders = mergedRawOrders;

        const parsedOrders = rawOrders
            .map(o => ({
                date: parseIdeasDate(o.dateISO || o.date),
                amount: parseFloat(o.amount) || 0,
                facturadoTodo: o.facturadoTodo || '',
                noTampo: o.noTampo || '',
                noTampoAmount: parseFloat(o.noTampoAmount) || 0
            }))
            .filter(o => o.date !== null)
            .sort((a, b) => a.date - b.date);

        const valuedOrders = parsedOrders.filter(o => o.amount > 0);

        // Pedidos actualmente pendientes de salir (Almacén o Falta Tampo)
        let pendingAlmacenCount = 0;
        let pendingTampoCount = 0;
        let pendingTampoAmount = 0;
        parsedOrders.forEach(o => {
            if (!o.facturadoTodo) {
                if (o.noTampo) {
                    pendingTampoCount++;
                    pendingTampoAmount += Math.max(0, o.amount - Math.max(0, o.noTampoAmount));
                } else {
                    pendingAlmacenCount++;
                }
            }
        });

        // Notas de visita asociadas al cliente (ordenadas por fecha descendente)
        const clientNotes = notesByCode[String(client.code || '').trim()] || [];
        const activeNotes = clientNotes
            .filter(n => !n.done)
            .sort((a, b) => String(b.createdAt || b.alertDate || b.date || '').localeCompare(String(a.createdAt || a.alertDate || a.date || '')));
        const dueAlertNote = activeNotes.find(n => n.alertDate && String(n.alertDate).trim() <= todayISO) || null;
        const latestActiveNote = activeNotes[0] || null;

        // Última visita registrada (usando Date.UTC para evitar desfases DST)
        const lastVisitDate = parseIdeasDate(client.lastVisitDate);
        const daysSinceLastVisit = lastVisitDate
            ? Math.max(0, _diffDaysUTC(today, lastVisitDate))
            : null;

        const lat = parseFloat(String(client.lat ?? '').replace(',', '.'));
        const lng = parseFloat(String(client.lng ?? '').replace(',', '.'));
        const hasGPS = !isNaN(lat) && !isNaN(lng) && lat !== 0 && lng !== 0;

        const pattern = {
            client,
            name: client.name || 'Sin nombre',
            code: client.code,
            province: client.province || '',
            location: client.location || '',
            address: client.address || '',
            lat: hasGPS ? lat : null,
            lng: hasGPS ? lng : null,
            hasGPS,
            orderCount: valuedOrders.length,
            eventCount: 0,
            events: [],
            avgFrequencyDays: null,
            daysSinceLastOrder: null,
            lastOrderDate: null,
            lastVisitDate,
            daysSinceLastVisit,
            seasonalMonths: [],
            confirmedSeasonalMonths: [],
            monthYearCounts: Array(12).fill(0),
            monthYearsList: Array.from({ length: 12 }, () => []),
            totalPriorYears: 0,
            totalClientYears: 0,
            sameDateWindowYears: [],
            lastYearSameWindow: false,
            lastYearSameWindowSource: '',
            avgAmount: 0,
            totalAmount: 0,
            timingConfidence: 'aprendiendo', // 'estable' | 'media' | 'aprendiendo'
            cycleTrend: 'estable',           // 'acelera' | 'espacia' | 'estable'
            pendingAlmacenCount,
            pendingTampoCount,
            pendingTampoAmount,
            dueAlertNote,
            latestActiveNote,
            score: 0,
            reason: '',
            isProspect: valuedOrders.length === 0,
            recentlyVisited: false
        };

        if (valuedOrders.length === 0) {
            const visitPenalty = (!dueAlertNote && daysSinceLastVisit !== null && daysSinceLastVisit < 21) ? 16 : 0;
            const alertBonus = dueAlertNote ? 22 : 0;
            pattern.score = Math.max(4, IDEAS_PROSPECT_BASE_SCORE + (hasGPS ? 4 : 0) - visitPenalty + alertBonus);
            pattern.recentlyVisited = !dueAlertNote && daysSinceLastVisit !== null && daysSinceLastVisit < IDEAS_RECENT_VISIT_COOL_DAYS;
            if (dueAlertNote) {
                pattern.reason = `Recordatorio pendiente: ${dueAlertNote.note}`;
            } else if (daysSinceLastVisit !== null) {
                pattern.reason = `Prospección (última visita hace ${daysSinceLastVisit} días)`;
            } else {
                pattern.reason = 'Prospección — cliente sin pedidos todavía';
            }
            patterns.push(pattern);
            return;
        }

        // Eventos reales de compra solo sobre pedidos valorados (> 0 €)
        const events = buildBuyingEvents(valuedOrders);
        pattern.eventCount = events.length;
        pattern.events = events;

        const lastOrder = valuedOrders[valuedOrders.length - 1];
        pattern.lastOrderDate = lastOrder.date;
        pattern.daysSinceLastOrder = Math.max(0, _diffDaysUTC(today, lastOrder.date));

        const totalAmt = valuedOrders.reduce((s, o) => s + o.amount, 0);
        pattern.totalAmount = totalAmt;
        pattern.avgAmount = valuedOrders.length > 0 ? totalAmt / valuedOrders.length : 0;

        // ─── APRENDIZAJE DEL CICLO REAL (MEDIANA + TENDENCIA RECIENTE) ───
        const gaps = [];
        for (let i = 1; i < events.length; i++) {
            const diffDays = _diffDaysUTC(events[i].date, events[i - 1].date);
            if (diffDays >= 3) gaps.push(diffDays);
        }

        if (gaps.length >= 3) {
            const medianGap = computeMedian(gaps);
            // Media ponderada exponencial hacia los intervalos más recientes (se adapta con los años)
            let wSum = 0;
            let wTotal = 0;
            const decay = 0.72;
            gaps.forEach((g, idx) => {
                const weight = Math.pow(decay, gaps.length - 1 - idx);
                wSum += g * weight;
                wTotal += weight;
            });
            const weightedRecentGap = wTotal > 0 ? wSum / wTotal : medianGap;

            pattern.avgFrequencyDays = Math.max(10, Math.round((medianGap * 0.40) + (weightedRecentGap * 0.60)));

            // Calcular tendencia y estabilidad
            const recentTwoAvg = (gaps[gaps.length - 1] + gaps[gaps.length - 2]) / 2;
            if (recentTwoAvg < medianGap * 0.80) pattern.cycleTrend = 'acelera';
            else if (recentTwoAvg > medianGap * 1.25) pattern.cycleTrend = 'espacia';

            const avgAbsDev = gaps.reduce((s, g) => s + Math.abs(g - medianGap), 0) / gaps.length;
            const cv = medianGap > 0 ? avgAbsDev / medianGap : 1;
            pattern.timingConfidence = cv <= 0.35 ? 'estable' : 'media';
        } else if (gaps.length > 0) {
            pattern.avgFrequencyDays = Math.max(10, Math.round(gaps.reduce((s, g) => s + g, 0) / gaps.length));
            pattern.timingConfidence = gaps.length === 2 ? 'media' : 'aprendiendo';
        } else {
            // Un solo evento de compra: estimar un ciclo inicial prudente según tamaño del pedido
            pattern.avgFrequencyDays = pattern.avgAmount >= 600 ? 75 : 90;
            pattern.timingConfidence = 'aprendiendo';
        }

        // ─── APRENDIZAJE ESTACIONAL MULTI-AÑO (TODOS LOS AÑOS CARGADOS, P. EJ. 2023–2026) ───
        const monthWeights = Array(12).fill(0);
        const monthYears = Array.from({ length: 12 }, () => new Set());
        const allYearsSet = new Set();
        const priorYearsSet = new Set();
        const sameDateWindowYearsSet = new Set();
        const baseTicket = Math.max(50, pattern.avgAmount || 200);
        const todayDoy = (typeof _heatDateToDOY === 'function') ? _heatDateToDOY(today) : 0;

        events.forEach(ev => {
            const m = ev.date.getMonth();
            const y = ev.date.getFullYear();
            allYearsSet.add(y);
            if (y < currentYear) priorYearsSet.add(y);
            const yearsAgo = Math.max(0, currentYear - y);
            const recencyWeight = 1 / (1 + 0.18 * yearsAgo);
            const amtFactor = Math.min(2.2, Math.max(0.6, ev.amount / baseTicket));
            monthWeights[m] += recencyWeight * amtFactor;
            monthYears[m].add(y);

            // Detectar pedidos en años previos dentro de ±12 días de la fecha actual (incluyendo cambio de año dic/ene)
            if (y < currentYear && typeof _heatDateToDOY === 'function') {
                const evDoy = _heatDateToDOY(ev.date);
                const rawDiff = Math.abs(evDoy - todayDoy);
                const wrapDiff = Math.min(rawDiff, 365 - rawDiff);
                if (wrapDiff <= 12) {
                    sameDateWindowYearsSet.add(y);
                }
            }
        });

        pattern.totalClientYears = allYearsSet.size;
        pattern.totalPriorYears = priorYearsSet.size;
        pattern.monthYearsList = monthYears.map(yrs => Array.from(yrs).sort((a, b) => a - b));
        pattern.monthYearCounts = monthYears.map(yrs => yrs.size);
        pattern.sameDateWindowYears = Array.from(sameDateWindowYearsSet).sort((a, b) => a - b);

        const maxMonthWeight = Math.max(...monthWeights);
        if (maxMonthWeight > 0) {
            const threshold = maxMonthWeight * 0.42;
            pattern.seasonalMonths = monthWeights
                .map((w, idx) => (w >= threshold || monthYears[idx].size >= 2) ? idx : -1)
                .filter(idx => idx >= 0);
            // Cualquier mes en el que haya pedido en 2+ años distintos cuenta como patrón confirmado
            // aunque otro mes haya tenido un pedido mayor en euros.
            pattern.confirmedSeasonalMonths = monthYears
                .map((yrs, idx) => yrs.size >= 2 ? idx : -1)
                .filter(idx => idx >= 0);
        }

        // Detectar si en años anteriores (desde 2023 en adelante) pidió en esta misma ventana
        const prevYear = currentYear - 1;
        const nextMonth = (currentMonth + 1) % 12;
        const orderedPrevCurrentMonth = events.some(ev =>
            ev.date.getFullYear() < currentYear && ev.date.getMonth() === currentMonth
        );
        const orderedNextWindowPrev = events.some(ev =>
            ev.date.getFullYear() < currentYear && ev.date.getMonth() === nextMonth && ev.date.getDate() <= 15
        );
        const orderedLastYearSameWindow = orderedPrevCurrentMonth || orderedNextWindowPrev || pattern.sameDateWindowYears.length > 0;
        const orderedRecentlyThisCycle = pattern.daysSinceLastOrder <= Math.max(25, Math.round((pattern.avgFrequencyDays || 60) * 0.5));
        pattern.lastYearSameWindow = orderedLastYearSameWindow && !orderedRecentlyThisCycle;
        pattern.lastYearSameWindowSource = orderedPrevCurrentMonth
            ? 'prevYear'
            : (orderedNextWindowPrev && currentMonth === 11
                ? 'thisYearJan'
                : (events.some(ev => ev.date.getFullYear() === prevYear && ev.date.getMonth() === currentMonth) ? 'prevYear' : 'multiYear'));

        patterns.push(pattern);
    });

    return patterns;
}

// ─── FASE 2: PUNTUACIÓN INTELIGENTE ────────────────────────
function scoreClients(patterns) {
    const today = getTodayLocalDate();
    const currentMonth = today.getMonth();
    const nextMonth = (currentMonth + 1) % 12;

    const activeAmounts = patterns.filter(p => !p.isProspect && p.avgAmount > 0).map(p => p.avgAmount);
    const maxAmount = Math.max(100, ...activeAmounts);

    patterns.forEach(p => {
        if (p.isProspect) return;

        // 1. Urgencia sobre ciclo aprendido (0-100)
        let urgencyScore = 0;
        const cycle = p.avgFrequencyDays || 90;
        if (p.daysSinceLastOrder !== null) {
            const ratio = p.daysSinceLastOrder / cycle;
            // ratio = 1.0 (justo en su ciclo) -> ~62 pts de urgencia; ratio >= 1.6 -> 100 pts
            urgencyScore = Math.min(100, Math.round(ratio * 62));
        }

        // 2. Estacionalidad y fechas reales multi-año (0-100) — TODOS los años cargados
        const currentYear = today.getFullYear();
        const curMonthPriorYears = (p.monthYearsList?.[currentMonth] || []).filter(y => y < currentYear);
        const nextMonthPriorYears = (p.monthYearsList?.[nextMonth] || []).filter(y => y < currentYear);
        const totalPriorY = p.totalPriorYears || 0;
        const daysLeftInMonth = new Date(currentYear, currentMonth + 1, 0).getDate() - today.getDate();
        const isEndOfMonth = daysLeftInMonth <= 10;

        let seasonScore = 0;
        if (curMonthPriorYears.length >= 3 || (totalPriorY >= 2 && curMonthPriorYears.length === totalPriorY)) {
            seasonScore = 100;
        } else if (curMonthPriorYears.length === 2) {
            seasonScore = 90;
        } else if ((p.sameDateWindowYears || []).length >= 2) {
            seasonScore = 88;
        } else if ((p.sameDateWindowYears || []).length === 1) {
            seasonScore = 76;
        } else if (curMonthPriorYears.includes(currentYear - 1)) {
            seasonScore = 72;
        } else if (curMonthPriorYears.length === 1) {
            seasonScore = 58;
        } else if (isEndOfMonth && nextMonthPriorYears.length >= 3) {
            seasonScore = 90;
        } else if (isEndOfMonth && nextMonthPriorYears.length === 2) {
            seasonScore = 76;
        } else if (nextMonthPriorYears.length >= 2) {
            seasonScore = 58;
        } else if (p.seasonalMonths.includes(nextMonth) || p.lastYearSameWindow) {
            seasonScore = 44;
        }

        // 3. Volumen económico relativo (0-100)
        const volumeScore = Math.min(100, (p.avgAmount / maxAmount) * 100);

        let rawScore = Math.round(
            (IDEAS_WEIGHT_URGENCY * urgencyScore) +
            (IDEAS_WEIGHT_SEASON * seasonScore) +
            (IDEAS_WEIGHT_VOLUME * volumeScore)
        );

        // Bonus si hay alerta/recordatorio vencido en Notas de Visita
        if (p.dueAlertNote) {
            rawScore = Math.min(100, rawScore + 25);
        }

        // Enfriamiento por compra reciente (nunca ocultar si tiene alerta/recordatorio vencido hoy)
        const minDaysWindow = Math.max(14, Math.round(cycle * 0.45));
        const isRecentOrder = p.daysSinceLastOrder !== null && p.daysSinceLastOrder < minDaysWindow && !p.dueAlertNote;

        // Enfriamiento por visita reciente sin pedido (solo si visitaste después de su último pedido)
        const visitedAfterLastOrder = p.lastVisitDate && (!p.lastOrderDate || p.lastVisitDate >= p.lastOrderDate);
        const isRecentVisit = visitedAfterLastOrder &&
            p.daysSinceLastVisit !== null &&
            p.daysSinceLastVisit < IDEAS_RECENT_VISIT_COOL_DAYS &&
            !p.dueAlertNote;

        p.recentlyVisited = isRecentVisit;

        if (isRecentOrder) {
            rawScore = Math.max(1, Math.round(rawScore * 0.05));
        } else if (isRecentVisit) {
            rawScore = Math.max(4, Math.round(rawScore * 0.14));
        }

        p.score = Math.min(100, Math.max(1, rawScore));

        // 4. Explicación legible priorizando fechas históricas reales
        const monthNames = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio',
            'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];

        if (p.dueAlertNote) {
            p.reason = `Recordatorio: ${p.dueAlertNote.note}`;
        } else if (isRecentOrder) {
            p.reason = `Pedido muy reciente (hace ${p.daysSinceLastOrder} días)`;
        } else if (isRecentVisit) {
            p.reason = `Visitado hace ${p.daysSinceLastVisit} días — en espera`;
        } else if (curMonthPriorYears.length >= 2) {
            const ratioTxt = totalPriorY >= 2 ? `${curMonthPriorYears.length} de ${totalPriorY} años` : `${curMonthPriorYears.length} años`;
            p.reason = `${ratioTxt} pidió en ${monthNames[currentMonth]} (${curMonthPriorYears.slice(-4).join(', ')})`;
        } else if ((p.sameDateWindowYears || []).length >= 2) {
            p.reason = `Pidió por estas fechas (${p.sameDateWindowYears.slice(-4).join(', ')})`;
        } else if (isEndOfMonth && nextMonthPriorYears.length >= 2) {
            const ratioTxt = totalPriorY >= 2 ? `${nextMonthPriorYears.length} de ${totalPriorY} años` : `${nextMonthPriorYears.length} años`;
            p.reason = `${ratioTxt} pide en ${monthNames[nextMonth]} (${nextMonthPriorYears.slice(-4).join(', ')})`;
        } else if (curMonthPriorYears.length === 1) {
            p.reason = `Pidió en ${monthNames[currentMonth]} (${curMonthPriorYears[0]})`;
        } else if ((p.sameDateWindowYears || []).length === 1) {
            p.reason = `Pidió por estas fechas (${p.sameDateWindowYears[0]})`;
        } else if (p.lastYearSameWindow) {
            p.reason = p.lastYearSameWindowSource === 'thisYearJan'
                ? 'Suele pedir a primeros de enero'
                : 'En años previos pidió por estas fechas';
        } else if (p.daysSinceLastOrder > cycle) {
            const overdue = p.daysSinceLastOrder - cycle;
            p.reason = `Supera su ciclo (~${cycle}d) en ${overdue} días`;
        } else if (p.seasonalMonths.includes(currentMonth)) {
            p.reason = `Suele pedir en ${monthNames[currentMonth]}`;
        } else if (p.daysSinceLastOrder >= Math.round(cycle * 0.8)) {
            p.reason = `En ventana de reposición (cada ~${cycle}d)`;
        } else if (p.avgAmount >= maxAmount * 0.65) {
            p.reason = 'Cliente de alto valor — seguimiento';
        } else {
            p.reason = `Sin actividad desde hace ${p.daysSinceLastOrder} días`;
        }
    });

    return patterns;
}

// ─── ZONAS COMERCIALES DELIMITADAS (RUTAS DE 1 DÍA) ──────────
const COMMERCIAL_ZONES_ASTURIAS = [
    {
        id: 'EO_NAVIA',
        region: 'ASTURIAS',
        name: 'Occidente / Eo-Navia',
        towns: ['CASTROPOL', 'VEGADEO', 'TAPIA DE CASARIEGO', 'TAPIA', 'LA CARIDAD', 'EL FRANCO', 'SAN TIRSO DE ABRES', 'TARAMUNDI', 'VIAVELEZ', 'LA MURIA', 'BARRES', 'ARANTE', 'CEDOFEITA', 'VIXANDE']
    },
    {
        id: 'NOROCCIDENTE',
        region: 'ASTURIAS',
        name: 'Noroccidente (Navia - Luarca - Pravia - Tineo)',
        towns: ['NAVIA', 'LUARCA', 'VALDES', 'CADAVEDO', 'CUDILLERO', 'OVINANA', 'SOTO DE LUINA', 'TREVIAS', 'PRAVIA', 'SOTO DEL BARCO', 'MUROS DE NALON', 'SALAS', 'TINEO', 'GRADO', 'ORTIGUERA', 'PUERTO DE VEGA', 'VILLAPEDRE', 'CARCEDO', 'LA ESPINA', 'CORNELLANA', 'SANTIAGO DEL MONTE', 'AGONES', 'SAN ESTEBAN', 'ANLEO', 'JARRIO', 'ARCADINA', 'AYONES', 'ARISTEBANO']
    },
    {
        id: 'AVILES_GOZON',
        region: 'ASTURIAS',
        name: 'Comarca de Avilés y Gozón',
        towns: ['AVILES', 'SALINAS', 'PIEDRAS BLANCAS', 'CASTRILLON', 'LUANCO', 'CANDAS', 'GOZON', 'TRASONA', 'CORVERA', 'CORVERA DE ASTURIAS', 'TAMON', 'SAN JUAN DE NIEVA', 'MONIELLO', 'BOCINES', 'PERLORA', 'NUBLEDO', 'ILLAS']
    },
    {
        id: 'GIJON',
        region: 'ASTURIAS',
        name: 'Gijón y Alrededores',
        towns: ['GIJON', 'SOMIO', 'VERINA', 'NUEVO ROCES', 'CIMADEVILLA', 'ROCES', 'TREMANES', 'CABUENES', 'PORCEYO']
    },
    {
        id: 'ORIENTE_COSTA',
        region: 'ASTURIAS',
        name: 'Oriente Costero (Villaviciosa - Llanes)',
        towns: ['VILLAVICIOSA', 'LASTRES', 'COLUNGA', 'CARAVIA', 'RIBADESELLA', 'NUEVA', 'POSADA DE LLANES', 'POSADA', 'LLANES', 'PRIA', 'CUEVAS', 'OLES', 'SELORIO', 'LUE', 'HONTORIA', 'CELORIO', 'POO', 'LA HUERTONA', 'NOCEDO', 'CUERRES', 'ILLAMES DE PRIA', 'AMANDI', 'ANAYO', 'LA GALGUERA', 'LLAMIGO']
    },
    {
        id: 'ORIENTE_INTERIOR',
        region: 'ASTURIAS',
        name: 'Oriente Interior (Arriondas - Cangas de Onís - Cabrales)',
        towns: ['ARRIONDAS', 'CANGAS DE ONIS', 'COVADONGA', 'BENIA DE ONIS', 'CARRENA', 'LAS ARENAS', 'ARENAS DE CABRALES', 'CABRALES', 'ABAMIA', 'LLANO DE CON', 'GAMONEDO', 'TORNIN', 'PARRES', 'ONIS']
    },
    {
        id: 'OVIEDO',
        region: 'ASTURIAS',
        name: 'Oviedo y Área Metropolitana',
        towns: ['OVIEDO', 'LUGONES', 'COLLOTO', 'SAN CLAUDIO', 'PIEDRAMUELLE', 'EL CRISTO', 'OLLONIEGO', 'LATORES', 'TRUBIA']
    },
    {
        id: 'SIERO_CUENCAS',
        region: 'ASTURIAS',
        name: 'Siero y Cuencas Mineras (Siero - Langreo - Mieres)',
        towns: ['POLA DE SIERO', 'SIERO', 'NORENA', 'EL BERRON', 'BERRON', 'LA SECADA', 'CARBAYIN', 'CARBAYIN ALTO', 'LANGREO', 'SAMA DE LANGREO', 'EL ENTREGO', 'SAN MARTIN DEL REY AURELIO', 'POLA DE LAVIANA', 'LAVIANA', 'MIERES', 'UJO', 'CUNA', 'POLA DE LENA', 'LENA', 'MOREDA', 'ALLER', 'CABANAQUINTA', 'PELUGANO']
    }
];

const COMMERCIAL_ZONES_CANTABRIA = [
    {
        id: 'CANTABRIA_LIEBANA',
        region: 'CANTABRIA',
        name: 'Liébana y Peñarrubia (Panes - Potes)',
        towns: ['PANES', 'LA HERMIDA', 'LEBENA', 'SAN PEDRO DE BEDOYA', 'POTES', 'PORCIEDA', 'PENARRUBIA', 'CILLORIGO', 'VEGA DE LIEBANA', 'CAMALENO', 'PESAGUERO', 'CABEZON DE LIEBANA']
    },
    {
        id: 'CANTABRIA_WEST_COAST',
        region: 'CANTABRIA',
        name: 'Costa Occidental (San Vicente - Comillas - Cabezón)',
        towns: ['SAN VICENTE DE LA BARQUERA', 'SAN VICENTE', 'COMILLAS', 'SIERRAPANDO', 'TRECENO', 'CABEZON DE LA SAL', 'VALDALIGA', 'RUILOBA', 'UDIAS']
    },
    {
        id: 'CANTABRIA_BESAYA',
        region: 'CANTABRIA',
        name: 'Besaya y Costa Central (Torrelavega - Suances)',
        towns: ['TORRELAVEGA', 'SUANCES', 'SANTILLANA DEL MAR', 'SANTILLANA', 'POLANCO', 'MIENGO', 'REOCIN', 'CARTES', 'PUENTE SAN MIGUEL', 'BARCENA DE CICERO', 'CUCHIA']
    },
    {
        id: 'CANTABRIA_SANTANDER',
        region: 'CANTABRIA',
        name: 'Santander y Área Metropolitana',
        towns: ['SANTANDER', 'CUETO', 'SOTO DE LA MARINA', 'SANTA CRUZ DE BEZANA', 'BEZANA', 'CAMARGO', 'MALIANO', 'ASTILLERO', 'EL ASTILLERO', 'LIANO', 'MURIEDAS', 'PENACASTILLO', 'MONTE', 'SAN ROMAN']
    },
    {
        id: 'CANTABRIA_EAST_COAST',
        region: 'CANTABRIA',
        name: 'Costa Oriental (Laredo - Santoña - Castro)',
        towns: ['SOMO', 'GALIZANO', 'LANGRE', 'BAREYO', 'ISLA', 'ARNUERO', 'NOJA', 'ARGONOS', 'SANTONA', 'LAREDO', 'COLINDRES', 'ISLARES', 'CERDIGO', 'CASTRO-URDIALES', 'CASTRO URDIALES', 'SAMANO', 'LUSA', 'EL PONTARRON', 'GURIEZO', 'HAZAS DE CESTO', 'HOZNAYO', 'RIOSECO']
    },
    {
        id: 'CANTABRIA_INTERIOR_PAS_ASON',
        region: 'CANTABRIA',
        name: 'Interior Pas-Asón (Sarón - Solares - Ramales)',
        towns: ['VARGAS', 'RENEDO DE PIELAGOS', 'RENEDO', 'ZURITA', 'PIELAGOS', 'SARON', 'SOLARES', 'LIERGANES', 'CABARCENO', 'BARRIO DE ARRIBA', 'ENTRAMBASAGUAS', 'HORNEDO', 'SOLORZANO', 'NATES', 'LIMPIAS', 'AMPUERO', 'SAN PANTALEON DE ARAS', 'RAMALES DE LA VICTORIA', 'RAMALES', 'ALISAS', 'ARREDONDO', 'PUENTE VIESGO', 'VILLAFUFRE', 'VEGA DE VILLAFUFRE']
    },
    {
        id: 'CANTABRIA_CAMPOO_SAJA',
        region: 'CANTABRIA',
        name: 'Campoo y Saja-Nansa (Reinosa - Molledo)',
        towns: ['REINOSA', 'MATAMOROSA', 'FONTIBRE', 'SALCES', 'ESPINILLA', 'ARGUESO', 'ORMAS', 'ABIADA', 'BRANAVIEJA', 'TUDANCA', 'HELGUERA', 'EL TOJO', 'LOS TOJOS', 'SAJA', 'BARCENA MAYOR', 'MOLLEDO', 'SILIO', 'BARCENA DE PIE DE CONCHA', 'MONTABLIZ', 'SANTIURDE DE REINOSA', 'SANTIURDE', 'LANTUENO', 'BOLMIR', 'RETORTILLO', 'ARROYO', 'LAS ROZAS', 'CAMPOO', 'ALTO CAMPOO']
    }
];

const COMMERCIAL_ZONES_LEON = [
    {
        id: 'LEON_CENTRO_ORBIGO',
        region: 'LEON',
        name: 'León, Órbigo y Astorga',
        towns: ['LEON', 'LA VIRGEN DEL CAMINO', 'VILLADANGOS DEL PARAMO', 'VILLADANGOS', 'CARRIZO DE LA RIBERA', 'CARRIZO', 'ARMELLADA', 'BENAVIDES DE ORBIGO', 'BENAVIDES', 'HOSPITAL DE ORBIGO', 'VEGUELLINA DE ORBIGO', 'VEGUELLINA', 'ASTORGA', 'CARNEROS', 'RIEGO DE LA VEGA', 'VALDEVIMBRE', 'BERCIANOS DEL PARAMO', 'SAN JUSTO DE LA VEGA', 'SANTA MARIA DEL PARAMO', 'PONFERRADA']
    },
    {
        id: 'LEON_ESTE_CAMPOS',
        region: 'LEON',
        name: 'Tierra de Campos y León Este (Sahagún - Carrión)',
        towns: ['PUENTE VILLARENTE', 'MANSILLA DE LAS MULAS', 'MANSILLA', 'RELIEGOS', 'EL BURGO RANERO', 'SAHAGUN', 'CEA', 'GRAJAL DE CAMPOS', 'LEDIGOS', 'SALDANA', 'CARRION DE LOS CONDES', 'VILLAMARTIN DE DON SANCHO', 'POZA DE LA VEGA', 'BARRIOS DE LA VEGA', 'SANTERVAS DE LA VEGA', 'PEDROSA DE LA VEGA', 'BUSTILLO DE LA VEGA', 'VILLAMORONTA', 'CALZADILLA DE LA CUEZA', 'CALZADA DEL COTO', 'BERCIANOS DEL REAL CAMINO', 'VALDESCAPA DE CEA', 'VILLAMUNIO', 'JOARILLA DE LAS MATAS', 'MELGAR DE ARRIBA']
    }
];

const COMMERCIAL_ZONES_GALICIA = [
    {
        id: 'GALICIA_LUGO_MARINA',
        region: 'GALICIA',
        name: 'Galicia Norte (Mariña Lucense - Lugo)',
        towns: ['RIBADEO', 'RINLO', 'TRABADA', 'A PONTENOVA', 'VIVEIRO', 'CILLERO', 'JOVE', 'XOVE', 'SAN CIPRIAN', 'BURELA', 'CANGAS DE FOZ', 'FAZOURO', 'FOZ', 'SAN COSME', 'O VALADOURO', 'VALADOURO', 'LORENZANA', 'LOURENZA', 'GONTAN', 'BRETONA', 'PASTORIZA', 'A PASTORIZA', 'MUIMENTA', 'COSPEITO', 'FEIRA DO MONTE', 'CASTRO DE REY', 'CASTRO DE REI', 'MEIRA', 'RIBEIRAS DE LEA', 'MOSTEIRO', 'RABADE', 'OUTERO DE REI', 'SILVARREI', 'DAS GANDARAS', 'LUGO']
    }
];

const COMMERCIAL_ZONES_PREDEFINED = [
    ...COMMERCIAL_ZONES_ASTURIAS,
    ...COMMERCIAL_ZONES_CANTABRIA,
    ...COMMERCIAL_ZONES_LEON,
    ...COMMERCIAL_ZONES_GALICIA
];

function getCommercialZoneForClient(client, preferredRegion = '') {
    const loc = normIdeasText(client.location);
    const addr = normIdeasText(client.address);
    const prefReg = normIdeasText(preferredRegion);

    // Evaluar primero zonas de la región elegida (si la hay) para evitar conflictos fronterizos
    const orderedZones = prefReg
        ? [...COMMERCIAL_ZONES_PREDEFINED].sort((a, b) => (a.region === prefReg ? -1 : 1) - (b.region === prefReg ? -1 : 1))
        : COMMERCIAL_ZONES_PREDEFINED;

    // 1. Priorizar siempre la población/localidad exacta
    if (loc) {
        for (const zone of orderedZones) {
            for (const term of zone.towns) {
                if (hasExactPlaceTerm(loc, term)) {
                    return zone;
                }
            }
        }
    }

    // 2. Respaldo en dirección solo si no coincidió por localidad
    if (addr) {
        for (const zone of orderedZones) {
            for (const term of zone.towns) {
                if (term.length >= 4 && hasExactPlaceTerm(addr, term)) {
                    return zone;
                }
            }
        }
    }

    return null;
}

const REGION_ZONES_MAP = {
    ASTURIAS: COMMERCIAL_ZONES_ASTURIAS,
    CANTABRIA: COMMERCIAL_ZONES_CANTABRIA,
    LEON: COMMERCIAL_ZONES_LEON,
    GALICIA: COMMERCIAL_ZONES_GALICIA
};

function matchesRegion(provinceStr, locationStr, regionTarget) {
    if (!regionTarget) return true;
    const target = normIdeasText(regionTarget);
    const prov = normIdeasText(provinceStr);
    const loc = normIdeasText(locationStr);

    const hasTownInZone = (zones) => {
        if (!loc || !Array.isArray(zones)) return false;
        return zones.some(z => Array.isArray(z.towns) && z.towns.some(t => hasExactPlaceTerm(loc, t)));
    };

    if (target === 'ASTURIAS') {
        return prov.includes('ASTUR') || hasTownInZone(REGION_ZONES_MAP.ASTURIAS);
    }
    if (target === 'CANTABRIA') {
        return prov.includes('CANTABR') || hasTownInZone(REGION_ZONES_MAP.CANTABRIA);
    }
    if (target === 'LEON') {
        return prov.includes('LEON') || prov.includes('PALENC') || hasTownInZone(REGION_ZONES_MAP.LEON);
    }
    if (target === 'GALICIA') {
        return prov.includes('GALIC') || prov.includes('LUGO') || prov.includes('CORUN') ||
            prov.includes('OURENS') || prov.includes('PONTEVEDR') ||
            hasExactPlaceTerm(loc, 'SANTIAGO') || hasExactPlaceTerm(loc, 'VIGO') ||
            hasTownInZone(REGION_ZONES_MAP.GALICIA);
    }
    return prov.includes(target) || loc.includes(target);
}

// ─── FASE 3: CLUSTERING Y ORDENACIÓN GEOGRÁFICA ───────────
function orderStopsByProximity(clients, startCoords = null) {
    if (!clients || clients.length <= 2) return [...(clients || [])];

    const withGps = clients.filter(c => c.hasGPS);
    const withoutGps = clients.filter(c => !c.hasGPS);
    if (withGps.length <= 1) return [...clients];

    const remaining = [...withGps];
    const ordered = [];

    // Elegir punto de partida: el más cercano a tu GPS actual, o el de mayor prioridad
    let currentLat, currentLng;
    if (startCoords && !isNaN(startCoords.lat) && !isNaN(startCoords.lng)) {
        let bestIdx = 0;
        let bestDist = Infinity;
        remaining.forEach((c, idx) => {
            const d = haversineKm(startCoords.lat, startCoords.lng, c.lat, c.lng);
            if (d < bestDist) {
                bestDist = d;
                bestIdx = idx;
            }
        });
        const first = remaining.splice(bestIdx, 1)[0];
        ordered.push(first);
        currentLat = first.lat;
        currentLng = first.lng;
    } else {
        remaining.sort((a, b) => b.score - a.score);
        const first = remaining.shift();
        ordered.push(first);
        currentLat = first.lat;
        currentLng = first.lng;
    }

    // Vecino más cercano iterativo para minimizar kilómetros
    while (remaining.length > 0) {
        let nearestIdx = 0;
        let nearestDist = Infinity;
        remaining.forEach((c, idx) => {
            const d = haversineKm(currentLat, currentLng, c.lat, c.lng);
            if (d < nearestDist) {
                nearestDist = d;
                nearestIdx = idx;
            }
        });
        const nextStop = remaining.splice(nearestIdx, 1)[0];
        ordered.push(nextStop);
        currentLat = nextStop.lat;
        currentLng = nextStop.lng;
    }

    return [...ordered, ...withoutGps];
}

function clusterByProximity(scoredClients, maxDistKm, preferredRegion = '') {
    const clusters = [];
    const assigned = new Set();

    // 1. Zonas Comerciales Predefinidas
    const zoneMap = new Map();
    scoredClients.forEach(c => {
        const zone = getCommercialZoneForClient(c, preferredRegion);
        if (zone) {
            if (!zoneMap.has(zone.id)) {
                zoneMap.set(zone.id, { zone, clients: [] });
            }
            zoneMap.get(zone.id).clients.push(c);
        }
    });

    for (const { zone, clients } of zoneMap.values()) {
        clients.sort((a, b) => b.score - a.score);
        clients.forEach(c => assigned.add(getIdeasClientKey(c)));
        const locations = [...new Set(clients.map(c => (c.location || '').trim()).filter(Boolean))];
        clusters.push({
            id: zone.id,
            seed: clients[0],
            clients,
            label: zone.name,
            sublabel: locations.slice(0, 4).join(', '),
            totalScore: clients.reduce((s, c) => s + c.score, 0)
        });
    }

    // 2. Clustering por GPS (10 km) para clientes fuera de zonas fijas
    const unassignedGPS = scoredClients.filter(c => !assigned.has(getIdeasClientKey(c)) && c.hasGPS);
    unassignedGPS.sort((a, b) => b.score - a.score);

    unassignedGPS.forEach(seedClient => {
        const seedKey = getIdeasClientKey(seedClient);
        if (assigned.has(seedKey)) return;

        const seedLat = seedClient.lat;
        const seedLng = seedClient.lng;
        const seedLoc = normIdeasText(seedClient.location);

        const clusterClients = [seedClient];
        assigned.add(seedKey);

        unassignedGPS.forEach(other => {
            const otherKey = getIdeasClientKey(other);
            if (assigned.has(otherKey)) return;
            const otherLoc = normIdeasText(other.location);
            const sameLocation = seedLoc && otherLoc && seedLoc === otherLoc;
            const dist = haversineKm(seedLat, seedLng, other.lat, other.lng);

            if (sameLocation || dist <= maxDistKm) {
                clusterClients.push(other);
                assigned.add(otherKey);
            }
        });

        const locations = [...new Set(clusterClients.map(c => (c.location || '').trim()).filter(Boolean))];
        const primaryLoc = locations[0] || seedClient.province || 'Zona';

        clusters.push({
            id: `gps_${seedKey}`,
            seed: seedClient,
            clients: clusterClients,
            label: primaryLoc,
            sublabel: locations.length > 1 ? locations.slice(1).join(', ') : (seedClient.province || ''),
            totalScore: clusterClients.reduce((s, c) => s + c.score, 0)
        });
    });

    // 3. Resto por localidad normalizada
    const remaining = scoredClients.filter(c => !assigned.has(getIdeasClientKey(c)));
    if (remaining.length > 0) {
        const byLoc = {};
        remaining.forEach(c => {
            const loc = (c.location || c.province || 'Sin Ubicación').trim();
            const key = normIdeasText(loc);
            if (!byLoc[key]) byLoc[key] = { name: loc, clients: [] };
            byLoc[key].clients.push(c);
        });

        Object.values(byLoc).forEach(group => {
            group.clients.sort((a, b) => b.score - a.score);
            group.clients.forEach(c => assigned.add(getIdeasClientKey(c)));
            clusters.push({
                id: `loc_${normIdeasText(group.name)}`,
                seed: group.clients[0],
                clients: group.clients,
                label: group.name,
                sublabel: '',
                totalScore: group.clients.reduce((s, c) => s + c.score, 0)
            });
        });
    }

    clusters.sort((a, b) => b.totalScore - a.totalScore);
    return clusters;
}

// ─── FASE 4: PLAN DIARIO (PRIORITARIOS + REACTIVACIÓN + PROSPECCIÓN) ─
function generateVisitPlan(clusters, numDays, stopsPerDay, mode = 'priority', allPatterns = [], preferredRegion = '') {
    const plan = [];

    // Pre-indexar bolsa de Reactivación (clientes ≥90 días sin compra) + Prospección por zona en modo 'mixed'
    const extrasByZone = new Map();
    if (mode === 'mixed' && allPatterns.length > 0) {
        const clusteredActiveKeys = new Set();
        clusters.forEach(cl => {
            (cl.clients || []).forEach(c => clusteredActiveKeys.add(getIdeasClientKey(c)));
        });

        const recoveryPool = [];
        allPatterns.forEach(p => {
            if (!p || p.recentlyVisited) return;
            if (preferredRegion && !matchesRegion(p.province, p.location, preferredRegion)) return;

            if (p.isProspect) {
                recoveryPool.push({ item: p, rankGroup: 2 });
                return;
            }

            const key = getIdeasClientKey(p);
            if (clusteredActiveKeys.has(key)) return;

            const daysOut = p.daysSinceLastOrder !== null ? p.daysSinceLastOrder : 0;
            if (daysOut >= 90 || p.dueAlertNote) {
                const visitBit = (p.daysSinceLastVisit !== null && p.daysSinceLastVisit >= 60)
                    ? ` · visita hace ${p.daysSinceLastVisit}d`
                    : '';
                const recoveryItem = {
                    ...p,
                    isRecovery: true,
                    reason: p.dueAlertNote
                        ? p.reason
                        : `Reactivación — ${daysOut} días sin comprar${visitBit}`
                };
                const rankGroup = p.dueAlertNote ? 0 : (daysOut <= 540 ? 1 : 3);
                recoveryPool.push({ item: recoveryItem, rankGroup });
            }
        });

        recoveryPool.sort((a, b) => {
            if (a.rankGroup !== b.rankGroup) return a.rankGroup - b.rankGroup;
            if (a.rankGroup === 1 || a.rankGroup === 3) {
                // Entre clientes para reactivar: primero mayor importe histórico y más tiempo sin comprar
                const amtDiff = (b.item.avgAmount || 0) - (a.item.avgAmount || 0);
                if (Math.abs(amtDiff) > 50) return amtDiff;
                return (b.item.daysSinceLastOrder || 0) - (a.item.daysSinceLastOrder || 0);
            }
            return (b.item.score || 0) - (a.item.score || 0);
        });

        recoveryPool.forEach(({ item }) => {
            const z = getCommercialZoneForClient(item, preferredRegion);
            const key = z ? z.id : `loc_${normIdeasText(item.location || item.province)}`;
            if (!extrasByZone.has(key)) extrasByZone.set(key, []);
            extrasByZone.get(key).push(item);
        });
    }

    const usedExtraKeys = new Set();

    for (let day = 0; day < numDays && day < clusters.length; day++) {
        const cluster = clusters[day];
        const sortedClusterClients = [...cluster.clients].sort((a, b) => b.score - a.score);

        let selectedClients = [];
        let reserveClients = [];

        if (mode === 'mixed') {
            // Reservar 1-2 huecos en la misma zona para reactivación (clientes sin compra hace ≥90d) y prospección
            const zoneExtras = (extrasByZone.get(cluster.id) || []).filter(p => !usedExtraKeys.has(getIdeasClientKey(p)));
            const maxExtras = stopsPerDay >= 6 ? 2 : 1;
            const chosenExtras = zoneExtras.slice(0, maxExtras);
            chosenExtras.forEach(p => usedExtraKeys.add(getIdeasClientKey(p)));

            const activeSlots = Math.max(1, stopsPerDay - chosenExtras.length);
            const activeSelected = sortedClusterClients.slice(0, activeSlots);

            selectedClients = [...activeSelected, ...chosenExtras];
            const usedKeys = new Set(selectedClients.map(getIdeasClientKey));
            reserveClients = [
                ...sortedClusterClients.filter(c => !usedKeys.has(getIdeasClientKey(c))),
                ...zoneExtras.slice(maxExtras)
            ];
        } else {
            selectedClients = sortedClusterClients.slice(0, stopsPerDay);
            reserveClients = sortedClusterClients.slice(stopsPerDay);
        }

        // Ordenar geográficamente las paradas del día para optimizar el trayecto
        const orderedClients = orderStopsByProximity(selectedClients);
        const locNames = [...new Set(orderedClients.map(c => (c.location || '').trim()).filter(Boolean))];
        const potentialAmount = orderedClients.reduce((sum, c) => sum + (c.avgAmount || 0), 0);

        plan.push({
            dayNumber: day + 1,
            zone: cluster.label || locNames[0] || 'Zona',
            subzone: locNames.length > 0 ? locNames.join(' · ') : (cluster.sublabel || ''),
            clients: orderedClients,
            reserveClients,
            potentialAmount,
            totalClients: orderedClients.length + reserveClients.length
        });
    }

    return plan;
}

// ─── PERSISTENCIA DEL ÚLTIMO PLAN DEL DÍA (localStorage diario) ──
function getIdeasPlanStorageKey(dateISO = getTodayLocalISO()) {
    return `${IDEAS_PLAN_STORAGE_KEY}_${dateISO}`;
}

function cleanupOldIdeasPlanStorage(keepDateISO = getTodayLocalISO()) {
    try {
        const keepKey = getIdeasPlanStorageKey(keepDateISO);
        const prefix = `${IDEAS_PLAN_STORAGE_KEY}_`;
        for (let i = localStorage.length - 1; i >= 0; i--) {
            const k = localStorage.key(i);
            if (k && (k === IDEAS_PLAN_STORAGE_KEY || (k.startsWith(prefix) && k !== keepKey))) {
                localStorage.removeItem(k);
            }
        }
        sessionStorage.removeItem(IDEAS_PLAN_STORAGE_KEY);
    } catch (e) {}
}

function saveIdeasPlanState(plan, meta) {
    try {
        const todayISO = getTodayLocalISO();
        cleanupOldIdeasPlanStorage(todayISO);
        const compactPlan = (plan || []).map(day => ({
            dayNumber: day.dayNumber,
            zone: day.zone,
            subzone: day.subzone,
            potentialAmount: day.potentialAmount,
            totalClients: day.totalClients,
            clientKeys: day.clients.map(getIdeasClientKey),
            reserveKeys: (day.reserveClients || []).map(getIdeasClientKey),
            visitedKeys: day.clients.filter(c => c.visitedToday).map(getIdeasClientKey),
            distancesByKey: Object.fromEntries(
                day.clients.filter(c => c.distanceKm !== undefined).map(c => [getIdeasClientKey(c), c.distanceKm])
            )
        }));
        localStorage.setItem(getIdeasPlanStorageKey(todayISO), JSON.stringify({
            dateISO: todayISO,
            meta,
            plan: compactPlan
        }));
    } catch (e) {
        console.warn('No se pudo guardar estado diario de Ideas:', e);
    }
}

function loadSavedIdeasPlanState() {
    try {
        const todayISO = getTodayLocalISO();
        cleanupOldIdeasPlanStorage(todayISO);
        const raw = localStorage.getItem(getIdeasPlanStorageKey(todayISO));
        if (!raw) return null;
        const parsed = JSON.parse(raw);
        if (!parsed || parsed.dateISO !== todayISO) {
            localStorage.removeItem(getIdeasPlanStorageKey(todayISO));
            return null;
        }
        return parsed;
    } catch (e) {
        return null;
    }
}

function clearSavedIdeasPlanState() {
    try {
        localStorage.removeItem(getIdeasPlanStorageKey(getTodayLocalISO()));
        cleanupOldIdeasPlanStorage('');
    } catch (e) {}
}

// ─── ANÁLISIS COMPLETO Y RADAR REGIONAL ────────────────────
async function runIdeasAnalysis() {
    const [clients, orders, visitNotes] = await Promise.all([
        dataManager.getClients(),
        dataManager.getOrders(),
        typeof dataManager.getVisitNotes === 'function' ? dataManager.getVisitNotes() : Promise.resolve([])
    ]);
    const patterns = analyzeClientPatterns(clients, orders, visitNotes);
    const scored = scoreClients(patterns);
    _lastIdeasVisitNotes = Array.isArray(visitNotes) ? visitNotes : [];
    _currentIdeasAnalysis = scored;
    return scored;
}

// ─── PREVISIÓN MENSUAL DE PEDIDOS ──────────────────────────
const FORECAST_MONTH_FULL = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];
const FORECAST_MONTH_SHORT = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];

function computeMonthlyForecast(scoredPatterns, targetMonth = null, visitNotes = []) {
    const today = getTodayLocalDate();
    const curYear = today.getFullYear();
    const curMonth = today.getMonth();
    const m = (targetMonth !== null && targetMonth !== undefined && targetMonth >= 0 && targetMonth <= 11)
        ? Number(targetMonth)
        : curMonth;
    const targetYear = m < curMonth ? curYear + 1 : curYear;
    const monthsAhead = (targetYear - curYear) * 12 + (m - curMonth);
    const startOfMonth = new Date(targetYear, m, 1);
    const endOfMonth = new Date(targetYear, m + 1, 0);
    const windowStart = new Date(startOfMonth.getTime() - 5 * 86400000);
    const windowEnd = new Date(endOfMonth.getTime() + 5 * 86400000);
    const shortMonth = FORECAST_MONTH_SHORT[m].toLowerCase();

    const activeAlertsByCode = new Map();
    (Array.isArray(visitNotes) ? visitNotes : []).forEach(n => {
        if (!n || n.done || !n.clientCode || !n.alertDate) return;
        const alertD = parseIdeasDate(n.alertDate);
        if (!alertD) return;
        const matchesMonth = (alertD.getFullYear() === targetYear && alertD.getMonth() === m) ||
            (monthsAhead === 0 && alertD <= endOfMonth);
        if (matchesMonth) {
            const cKey = String(n.clientCode).trim();
            if (!activeAlertsByCode.has(cKey)) activeAlertsByCode.set(cKey, []);
            activeAlertsByCode.get(cKey).push(n);
        }
    });

    const items = [];
    (Array.isArray(scoredPatterns) ? scoredPatterns : []).forEach(p => {
        if (!p || p.isProspect || !p.orderCount) return;
        const events = Array.isArray(p.events) ? p.events : [];
        if (events.length === 0) return;

        // Años históricos previos del cliente (antes de targetYear)
        const priorEvents = events.filter(ev => ev.date && ev.date.getFullYear() < targetYear);
        const totalPriorYears = new Set(priorEvents.map(ev => ev.date.getFullYear())).size;

        // 1. Coincidencia EXACTA en el mes de calendario (señal principal)
        const sameMonthPriorEvents = priorEvents.filter(ev => ev.date.getMonth() === m);
        const yearsSet = new Set(sameMonthPriorEvents.map(ev => ev.date.getFullYear()));
        const yearsInMonth = Array.from(yearsSet).sort((a, b) => a - b);
        const hasPrevYearExact = yearsSet.has(targetYear - 1);

        // 2. Coincidencia CERCANA (±10 días del borde del mes en años previos, p. ej. 28 dic / 4 feb)
        const nearMonthPriorEvents = sameMonthPriorEvents.length === 0
            ? priorEvents.filter(ev => {
                const prevM = (m + 11) % 12;
                const nextM = (m + 1) % 12;
                const em = ev.date.getMonth();
                const ed = ev.date.getDate();
                if (em === prevM) {
                    const lastDayPrev = new Date(ev.date.getFullYear(), prevM + 1, 0).getDate();
                    return ed >= lastDayPrev - 9;
                }
                if (em === nextM) {
                    return ed <= 10;
                }
                return false;
            })
            : [];
        const nearYearsCount = new Set(nearMonthPriorEvents.map(ev => ev.date.getFullYear())).size;

        const alreadyOrderedThisMonth = events.some(ev =>
            ev.date && ev.date.getMonth() === m && ev.date.getFullYear() === targetYear
        );

        const avgMonthAmt = sameMonthPriorEvents.length > 0
            ? sameMonthPriorEvents.reduce((s, ev) => s + (parseFloat(ev.amount) || 0), 0) / sameMonthPriorEvents.length
            : (nearMonthPriorEvents.length > 0
                ? nearMonthPriorEvents.reduce((s, ev) => s + (parseFloat(ev.amount) || 0), 0) / nearMonthPriorEvents.length
                : (p.avgAmount || 0));

        // 3. Ciclo habitual de compra (solo apoyo para clientes recientes o desempate)
        const cycle = p.avgFrequencyDays || 0;
        let cycleHit = false;
        let cycleOverdueNow = false;
        if (cycle >= 7 && p.lastOrderDate) {
            if (monthsAhead === 0 && p.daysSinceLastOrder !== null && p.daysSinceLastOrder >= cycle * 0.85) {
                cycleOverdueNow = true;
                cycleHit = true;
            } else {
                for (let k = 1; k <= 24; k++) {
                    const projMs = p.lastOrderDate.getTime() + Math.round(cycle * k) * 86400000;
                    const proj = new Date(projMs);
                    if (proj > windowEnd) break;
                    if (proj >= windowStart) {
                        cycleHit = true;
                        break;
                    }
                }
            }
        }

        const cCode = String(p.code || '').trim();
        const alertsInMonth = cCode ? (activeAlertsByCode.get(cKeyOrEmpty(cCode)) || []) : [];
        const hasAlertInMonth = alertsInMonth.length > 0;

        let score = 0;
        // PRIORIDAD 1: Fechas reales repetidas en calendario (mucho más peso que el ciclo medio)
        if (yearsInMonth.length >= 3) {
            score += 75;
        } else if (yearsInMonth.length === 2) {
            score += 62;
        } else if (hasPrevYearExact) {
            score += 44;
        } else if (yearsInMonth.length === 1) {
            score += 30;
        } else if (nearYearsCount >= 2) {
            score += 46;
        } else if (nearYearsCount === 1) {
            score += 24;
        }

        // Bonus por consistencia real: si compró en ese mes TODOS los años que lleva como cliente (≥ 2 años)
        if (totalPriorYears >= 2 && yearsInMonth.length === totalPriorYears) {
            score += 12;
        } else if (yearsInMonth.length >= 2 && Array.isArray(p.confirmedSeasonalMonths) && p.confirmedSeasonalMonths.includes(m)) {
            score += 8;
        } else if (yearsInMonth.length >= 1 && Array.isArray(p.seasonalMonths) && p.seasonalMonths.includes(m)) {
            score += 6;
        }

        // PRIORIDAD 2: Aviso programado para ese mes
        if (hasAlertInMonth) {
            score += 24;
        }

        // PRIORIDAD 3: Ciclo habitual (apoyo suave; nunca pesa más que las fechas reales repetidas)
        const hasRealMonthHistory = yearsInMonth.length > 0 || nearYearsCount > 0;
        if (cycleOverdueNow && p.daysSinceLastOrder >= cycle * 1.1) {
            score += hasRealMonthHistory ? 12 : 38;
        } else if (cycleHit && p.eventCount >= 2) {
            if (hasRealMonthHistory) {
                score += (p.timingConfidence === 'estable' ? 10 : 6);
            } else if (totalPriorYears <= 1) {
                // Cliente reciente sin historial aún en este mes: se apoya en su ciclo
                score += (p.timingConfidence === 'estable' ? 38 : (p.timingConfidence === 'media' ? 28 : 18));
            } else {
                // Cliente antiguo que nunca ha pedido en este mes: peso bajo
                score += (p.timingConfidence === 'estable' ? 14 : 8);
            }
        }

        score = Math.min(100, Math.round(score));

        let tier = null;
        if (alreadyOrderedThisMonth) {
            tier = 'ordered';
        } else if (score >= 60) {
            tier = 'high';
        } else if (score >= 36) {
            tier = 'medium';
        } else {
            return;
        }

        const reasons = [];
        if (alreadyOrderedThisMonth) {
            reasons.push(`Ya pidió en ${FORECAST_MONTH_FULL[m].toLowerCase()}`);
        }
        if (yearsInMonth.length >= 2) {
            const shownYears = yearsInMonth.slice(-4).join(', ');
            const ratioTxt = totalPriorYears >= 2 ? `${yearsInMonth.length} de ${totalPriorYears} años` : `${yearsInMonth.length} años`;
            reasons.push(`${ratioTxt} en ${shortMonth} (${shownYears})`);
        } else if (yearsInMonth.length === 1) {
            const evSample = sameMonthPriorEvents[sameMonthPriorEvents.length - 1];
            const dNum = evSample?.date ? evSample.date.getDate() : null;
            reasons.push(dNum ? `Pidió el ${dNum} ${shortMonth} ${yearsInMonth[0]}` : `Pidió en ${shortMonth} ${yearsInMonth[0]}`);
        } else if (nearYearsCount > 0) {
            const sample = nearMonthPriorEvents[nearMonthPriorEvents.length - 1];
            const sm = sample?.date ? FORECAST_MONTH_SHORT[sample.date.getMonth()].toLowerCase() : '';
            const sd = sample?.date ? sample.date.getDate() : '';
            const sy = sample?.date ? sample.date.getFullYear() : '';
            reasons.push(sd && sm ? `Cerca de fecha (${sd} ${sm} ${sy})` : `Cerca de ${shortMonth}`);
        }
        if (cycleOverdueNow && cycle > 0) {
            reasons.push(`Lleva ${p.daysSinceLastOrder}d (ciclo ${cycle}d)`);
        } else if (!hasRealMonthHistory && cycleHit && cycle > 0 && p.eventCount >= 2) {
            reasons.push(`Ciclo cada ${cycle}d (sin hist. en ${shortMonth})`);
        }
        if (hasAlertInMonth) {
            reasons.push('Aviso de visita');
        }

        items.push({
            code: cCode,
            name: p.name || 'Sin nombre',
            location: p.location || '',
            province: p.province || '',
            lastOrderDate: p.lastOrderDate,
            estimatedAmount: Math.round(avgMonthAmt || 0),
            score,
            tier,
            reason: reasons.join(' · ') || 'Patrón compatible',
            yearsCount: yearsInMonth.length,
            hasAlertInMonth,
            searchKey: normIdeasText(`${p.name || ''} ${p.location || ''} ${p.province || ''} ${reasons.join(' ')}`)
        });
    });

    const tierRank = { high: 0, medium: 1, ordered: 2 };
    items.sort((a, b) => {
        const ra = tierRank[a.tier] ?? 3;
        const rb = tierRank[b.tier] ?? 3;
        if (ra !== rb) return ra - rb;
        if (b.score !== a.score) return b.score - a.score;
        return b.estimatedAmount - a.estimatedAmount;
    });

    const probItems = items.filter(i => i.tier === 'high' || i.tier === 'medium');
    return {
        targetMonth: m,
        targetYear,
        monthLabel: `${FORECAST_MONTH_FULL[m]} ${targetYear}`,
        items,
        counts: {
            all: probItems.length,
            high: items.filter(i => i.tier === 'high').length,
            medium: items.filter(i => i.tier === 'medium').length,
            ordered: items.filter(i => i.tier === 'ordered').length
        },
        totalPotential: Math.round(probItems.reduce((s, i) => s + (i.estimatedAmount || 0), 0))
    };
}

function cKeyOrEmpty(code) {
    return String(code || '').trim();
}

function buildRegionRadarStats(scoredPatterns) {
    const regions = [
        { key: 'ASTURIAS', label: 'Asturias' },
        { key: 'CANTABRIA', label: 'Cantabria' },
        { key: 'LEÓN', label: 'León' },
        { key: 'GALICIA', label: 'Galicia' }
    ];

    return regions.map(r => {
        const items = scoredPatterns.filter(p =>
            !p.isProspect &&
            p.score >= IDEAS_MIN_PRIORITY_SCORE &&
            matchesRegion(p.province, p.location, r.key)
        );
        const urgentCount = items.filter(p => p.score >= 60).length;
        const potential = items.reduce((s, p) => s + (p.avgAmount || 0), 0);
        return {
            key: r.key,
            label: r.label,
            total: items.length,
            urgentCount,
            potential: Math.round(potential)
        };
    });
}

// ─── RENDERIZADO PRINCIPAL DE LA VISTA ─────────────────────
async function renderIdeas(isBack = false) {
    if (typeof updateHistoryState === 'function') updateHistoryState('ideas', isBack);
    const app = document.getElementById('app');
    const headerHtml = getCommonHeaderHtml('Ideas de Visita');

    const saved = loadSavedIdeasPlanState();
    if (saved && saved.meta) {
        _ideasSelectedDays = saved.meta.days || _ideasSelectedDays;
        _ideasSelectedStops = saved.meta.stops || _ideasSelectedStops;
        _ideasSelectedRegion = saved.meta.region !== undefined ? saved.meta.region : _ideasSelectedRegion;
        _ideasSelectedMode = saved.meta.mode || _ideasSelectedMode;
    }

    let contentHtml = `<main class="ideas-wrapper">
        <div class="ideas-view-tabs" role="tablist" aria-label="Modo de Ideas de Visita">
            <button type="button" class="ideas-view-tab ${_ideasActiveTab === 'planner' ? 'is-active' : ''}" data-ideas-tab="planner" onclick="switchIdeasTab('planner')">
                <span class="material-icons-round">route</span>
                <span>Planificador</span>
            </button>
            <button type="button" class="ideas-view-tab ${_ideasActiveTab === 'forecast' ? 'is-active' : ''}" data-ideas-tab="forecast" onclick="switchIdeasTab('forecast')">
                <span class="material-icons-round">event_available</span>
                <span>Previsión Mes</span>
            </button>
        </div>

        <div id="ideasPlannerPane" ${_ideasActiveTab === 'planner' ? '' : 'hidden'}>
        <div id="ideasRadarStrip" class="ideas-radar-section">
            <div class="ideas-radar-head">
                <span class="ideas-radar-title">
                    <span class="material-icons-round">radar</span>
                    <span>Radar de Oportunidades Hoy</span>
                </span>
                <span class="ideas-radar-hint">Toca una zona</span>
            </div>
            <div class="ideas-radar-grid" id="ideasRadarGrid">
                <div class="ideas-radar-skeleton">Analizando cartera...</div>
            </div>
        </div>

        <div class="ideas-selector-card">
            <div class="ideas-selector-header">
                <div class="ideas-header-icon-box">
                    <span class="material-icons-round">psychology</span>
                </div>
                <div>
                    <p class="ideas-selector-title">Planificador Inteligente</p>
                    <p class="ideas-selector-subtitle">Aprende el ciclo real, estacionalidad y visitas de cada cliente para sugerir tu mejor ruta</p>
                </div>
            </div>

            <!-- Modo de Ruta -->
            <p class="ideas-selector-label">Tipo de ruta:</p>
            <div class="ideas-mode-grid" id="ideasModeSelector">
                <button type="button" class="ideas-mode-chip ${_ideasSelectedMode === 'priority' ? 'active' : ''}" data-mode="priority" onclick="selectIdeasMode('priority')">
                    <span class="material-icons-round">bolt</span>
                    <span>Prioritarios</span>
                </button>
                <button type="button" class="ideas-mode-chip ${_ideasSelectedMode === 'mixed' ? 'active' : ''}" data-mode="mixed" onclick="selectIdeasMode('mixed')">
                    <span class="material-icons-round">person_add_alt</span>
                    <span>Mixto + Prosp.</span>
                </button>
                <button type="button" class="ideas-mode-chip ${_ideasSelectedMode === 'nearby' ? 'active' : ''}" data-mode="nearby" onclick="selectIdeasMode('nearby')">
                    <span class="material-icons-round">my_location</span>
                    <span>Cerca de mí</span>
                </button>
            </div>

            <!-- Selector de Región (oculto en modo Cerca de mí) -->
            <div id="ideasRegionBlock" ${(_ideasSelectedMode === 'nearby') ? 'hidden' : ''}>
                <p class="ideas-selector-label">Comunidad / Región:</p>
                <div class="ideas-region-layout" id="ideasRegionSelector">
                    <button type="button" class="ideas-region-chip ideas-region-all ${_ideasSelectedRegion === '' ? 'active' : ''}" data-region="" onclick="selectIdeasRegion('')">Todas las regiones</button>
                    <div class="ideas-region-grid">
                        <button type="button" class="ideas-region-chip ${_ideasSelectedRegion === 'ASTURIAS' ? 'active' : ''}" data-region="ASTURIAS" onclick="selectIdeasRegion('ASTURIAS')">Asturias</button>
                        <button type="button" class="ideas-region-chip ${_ideasSelectedRegion === 'CANTABRIA' ? 'active' : ''}" data-region="CANTABRIA" onclick="selectIdeasRegion('CANTABRIA')">Cantabria</button>
                        <button type="button" class="ideas-region-chip ${_ideasSelectedRegion === 'LEÓN' ? 'active' : ''}" data-region="LEÓN" onclick="selectIdeasRegion('LEÓN')">León</button>
                        <button type="button" class="ideas-region-chip ${_ideasSelectedRegion === 'GALICIA' ? 'active' : ''}" data-region="GALICIA" onclick="selectIdeasRegion('GALICIA')">Galicia</button>
                    </div>
                </div>

                <!-- Días y Paradas por día -->
                <div class="ideas-numbers-row">
                    <div class="ideas-num-col">
                        <p class="ideas-selector-label">Días:</p>
                        <div class="ideas-day-buttons" id="ideasDaySelector">
                            ${[1, 2, 3, 4, 5].map(n => `
                                <button type="button" class="ideas-day-btn ${n === _ideasSelectedDays ? 'active' : ''}" onclick="selectIdeasDays(${n})">${n}</button>
                            `).join('')}
                        </div>
                    </div>
                    <div class="ideas-num-col ideas-stops-col">
                        <p class="ideas-selector-label">Paradas/día:</p>
                        <div class="ideas-day-buttons" id="ideasStopsSelector">
                            ${[4, 6, 8].map(s => `
                                <button type="button" class="ideas-day-btn ${s === _ideasSelectedStops ? 'active' : ''}" onclick="selectIdeasStops(${s})">${s}</button>
                            `).join('')}
                        </div>
                    </div>
                </div>
            </div>

            <button type="button" class="ideas-generate-btn" onclick="generateIdeasPlan()">
                <span class="material-icons-round">auto_awesome</span>
                <span id="ideasGenerateBtnLabel">${_ideasSelectedMode === 'nearby' ? 'Buscar Clientes Cerca de Mí' : 'Generar Plan de Visitas'}</span>
            </button>

            <div class="ideas-legend-box">
                <span class="ideas-legend-title" id="ideasHistoryScopeLabel">Prioridad basada en fechas reales multi-año, ciclo y visitas</span>
                <div class="ideas-legend-items">
                    <span class="ideas-legend-item"><span class="ideas-legend-dot" style="background:#ef4444;"></span> <strong>≥ 60</strong> Alta</span>
                    <span class="ideas-legend-item"><span class="ideas-legend-dot" style="background:#f59e0b;"></span> <strong>40–59</strong> En ventana</span>
                </div>
            </div>
        </div>
        <div id="ideasResultContainer"></div>
        </div>
        <div id="ideasForecastPane" ${_ideasActiveTab === 'forecast' ? '' : 'hidden'}></div>
    </main>`;

    contentHtml += renderBottomNav(null);
    app.innerHTML = headerHtml + contentHtml;
    if (window.restoreScroll) window.restoreScroll();

    // Calcular radar en vivo y restaurar plan del día si existía
    try {
        const scored = await runIdeasAnalysis();
        renderIdeasRadarGrid(scored);

        // Mostrar rango real de historial incluido (p. ej. 2023–2026)
        const allYears = [];
        let totalValuedOrders = 0;
        scored.forEach(p => {
            totalValuedOrders += (p.orderCount || 0);
            (p.events || []).forEach(ev => {
                if (ev.date) allYears.push(ev.date.getFullYear());
            });
        });
        const scopeEl = document.getElementById('ideasHistoryScopeLabel');
        if (scopeEl && allYears.length > 0) {
            const minY = Math.min(...allYears);
            const maxY = Math.max(...allYears);
            scopeEl.textContent = `Historial completo analizado: ${minY}–${maxY} (${totalValuedOrders} pedidos)`;
        }

        if (saved && Array.isArray(saved.plan) && saved.plan.length > 0) {
            restoreSavedPlanIntoView(saved, scored);
        }
        if (_ideasActiveTab === 'forecast') {
            renderIdeasForecastPane();
        }
    } catch (err) {
        console.error('Error cargando radar de Ideas:', err);
    }
}

function switchIdeasTab(tab) {
    _ideasActiveTab = tab === 'forecast' ? 'forecast' : 'planner';
    document.querySelectorAll('.ideas-view-tab[data-ideas-tab]').forEach(btn => {
        btn.classList.toggle('is-active', btn.getAttribute('data-ideas-tab') === _ideasActiveTab);
    });
    const plannerPane = document.getElementById('ideasPlannerPane');
    const forecastPane = document.getElementById('ideasForecastPane');
    if (plannerPane) plannerPane.hidden = _ideasActiveTab !== 'planner';
    if (forecastPane) forecastPane.hidden = _ideasActiveTab !== 'forecast';
    if (_ideasActiveTab === 'forecast') {
        renderIdeasForecastPane();
    }
}

function selectIdeasForecastMonth(monthIdx) {
    _ideasForecastMonth = Math.max(0, Math.min(11, Number(monthIdx) || 0));
    if (_ideasForecastTier === 'ordered' && _ideasForecastMonth !== new Date().getMonth()) {
        _ideasForecastTier = 'all';
    }
    renderIdeasForecastPane();
}

function selectIdeasForecastRegion(region) {
    _ideasForecastRegion = region || '';
    renderIdeasForecastPane();
}

function selectIdeasForecastTier(tier) {
    _ideasForecastTier = tier || 'all';
    renderIdeasForecastPane();
}

function filterIdeasForecast(query) {
    _ideasForecastQuery = String(query || '');
    const clearBtn = document.getElementById('clearIdeasFcSearchBtn');
    if (clearBtn) clearBtn.style.display = _ideasForecastQuery.length > 0 ? 'inline-flex' : 'none';
    renderIdeasForecastListOnly();
}

function clearIdeasForecastSearch() {
    _ideasForecastQuery = '';
    const input = document.getElementById('ideasFcSearchInput');
    if (input) {
        input.value = '';
        input.focus();
    }
    const clearBtn = document.getElementById('clearIdeasFcSearchBtn');
    if (clearBtn) clearBtn.style.display = 'none';
    renderIdeasForecastListOnly();
}

function _getFilteredForecastData() {
    const base = computeMonthlyForecast(_currentIdeasAnalysis || [], _ideasForecastMonth, _lastIdeasVisitNotes);
    const regionItems = _ideasForecastRegion
        ? base.items.filter(it => matchesRegion(it.province, it.location, _ideasForecastRegion))
        : base.items;
    const probRegion = regionItems.filter(i => i.tier === 'high' || i.tier === 'medium');
    const counts = {
        all: probRegion.length,
        high: regionItems.filter(i => i.tier === 'high').length,
        medium: regionItems.filter(i => i.tier === 'medium').length,
        ordered: regionItems.filter(i => i.tier === 'ordered').length
    };
    const potential = Math.round(probRegion.reduce((s, i) => s + (i.estimatedAmount || 0), 0));
    return { ...base, regionItems, counts, potential };
}

function _buildForecastListHtml(data) {
    const q = normIdeasText(_ideasForecastQuery);
    const tierFiltered = data.regionItems.filter(it => {
        if (_ideasForecastTier === 'all') return it.tier === 'high' || it.tier === 'medium';
        return it.tier === _ideasForecastTier;
    });
    const list = q ? tierFiltered.filter(it => it.searchKey.includes(q)) : tierFiltered;

    if (list.length === 0) {
        return `<div class="ideas-fc-empty">
            <span class="material-icons-round">event_busy</span>
            <p>${q ? 'No hay clientes que coincidan con tu búsqueda.' : `No hay clientes previstos en ${escapeIdeasHtml(data.monthLabel)} con este filtro.`}</p>
        </div>`;
    }

    return list.map(it => {
        const tierLabel = it.tier === 'high' ? 'ALTA' : (it.tier === 'medium' ? 'MEDIA' : 'YA PIDIÓ');
        const lastStr = it.lastOrderDate
            ? `${String(it.lastOrderDate.getDate()).padStart(2, '0')}/${String(it.lastOrderDate.getMonth() + 1).padStart(2, '0')}/${String(it.lastOrderDate.getFullYear()).slice(-2)}`
            : '—';
        const codeAttr = escapeIdeasHtml(it.code || '');
        const hasCode = Boolean(it.code);
        return `
            <button type="button" class="ideas-fc-item is-${it.tier}" data-client-code="${codeAttr}" ${hasCode ? `onclick="if(window.injectClientModals) window.injectClientModals(); if(typeof window.openClientDetailModal==='function') window.openClientDetailModal(this.dataset.clientCode);"` : 'disabled'}>
                <div class="ideas-fc-item-main">
                    <div class="ideas-fc-item-top">
                        <span class="ideas-fc-name">${escapeIdeasHtml(it.name)}</span>
                        <span class="ideas-fc-badge is-${it.tier}">${tierLabel}</span>
                    </div>
                    <div class="ideas-fc-reason">${escapeIdeasHtml(it.reason)}</div>
                    <div class="ideas-fc-meta">
                        ${it.location ? `<span>${escapeIdeasHtml(it.location)}</span><span>·</span>` : ''}
                        <span>Últ. ${lastStr}</span>
                    </div>
                </div>
                <div class="ideas-fc-item-right">
                    <span class="ideas-fc-amount">~${formatCurrency(it.estimatedAmount)}</span>
                    ${it.tier !== 'ordered' ? `<span class="ideas-fc-score">${it.score} pts</span>` : ''}
                </div>
            </button>
        `;
    }).join('');
}

function renderIdeasForecastListOnly() {
    const listWrap = document.getElementById('ideasForecastListWrap');
    if (!listWrap) return;
    const data = _getFilteredForecastData();
    listWrap.innerHTML = _buildForecastListHtml(data);
}

function _getHistorySpanLabel(scoredPatterns) {
    const years = [];
    let totalOrders = 0;
    (Array.isArray(scoredPatterns) ? scoredPatterns : []).forEach(p => {
        totalOrders += (p.orderCount || 0);
        (p.events || []).forEach(ev => {
            if (ev.date) years.push(ev.date.getFullYear());
        });
    });
    if (years.length === 0) return 'Basada en fechas reales, ciclo y avisos';
    const minY = Math.min(...years);
    const maxY = Math.max(...years);
    return `Historial completo ${minY}–${maxY} · ${totalOrders} pedidos analizados`;
}

async function renderIdeasForecastPane() {
    const pane = document.getElementById('ideasForecastPane');
    if (!pane) return;

    if (!Array.isArray(_currentIdeasAnalysis)) {
        pane.innerHTML = `<div class="ideas-fc-empty"><p>Analizando historial de pedidos...</p></div>`;
        await runIdeasAnalysis();
    }

    const curMonth = new Date().getMonth();
    const data = _getFilteredForecastData();
    const regions = [
        { key: '', label: 'Todas' },
        { key: 'ASTURIAS', label: 'Asturias' },
        { key: 'CANTABRIA', label: 'Cantabria' },
        { key: 'LEÓN', label: 'León' },
        { key: 'GALICIA', label: 'Galicia' }
    ];

    pane.innerHTML = `
        <div class="ideas-forecast-card">
            <div class="ideas-fc-head">
                <div class="ideas-fc-icon-box">
                    <span class="material-icons-round">event_available</span>
                </div>
                <div class="ideas-fc-head-text">
                    <p class="ideas-fc-title">Previsión · ${escapeIdeasHtml(data.monthLabel)}</p>
                    <p class="ideas-fc-subtitle">${_getHistorySpanLabel(_currentIdeasAnalysis)}</p>
                </div>
            </div>

            <div class="ideas-fc-months-grid" role="group" aria-label="Elegir mes">
                ${FORECAST_MONTH_SHORT.map((lbl, idx) => `
                    <button type="button" class="ideas-fc-month-btn ${idx === _ideasForecastMonth ? 'is-active' : ''} ${idx === curMonth ? 'is-current' : ''}" onclick="selectIdeasForecastMonth(${idx})">
                        <span>${lbl}</span>
                    </button>
                `).join('')}
            </div>

            <div class="ideas-fc-region-row" role="group" aria-label="Filtrar por comunidad">
                ${regions.map(r => `
                    <button type="button" class="ideas-fc-reg-btn ${r.key === _ideasForecastRegion ? 'is-active' : ''}" data-fc-region="${escapeIdeasHtml(r.key)}" onclick="selectIdeasForecastRegion(this.dataset.fcRegion)">${r.label}</button>
                `).join('')}
            </div>

            <div class="ideas-fc-summary">
                <div class="ideas-fc-sum-col">
                    <span class="ideas-fc-sum-val">${data.counts.all}</span>
                    <span class="ideas-fc-sum-lbl">${data.counts.all === 1 ? 'cliente factible' : 'clientes factibles'}</span>
                </div>
                <div class="ideas-fc-sum-divider"></div>
                <div class="ideas-fc-sum-col is-right">
                    <span class="ideas-fc-sum-val is-blue">~${formatCurrency(data.potential)}</span>
                    <span class="ideas-fc-sum-lbl">potencial estimado</span>
                </div>
            </div>

            <div class="ideas-fc-tier-row">
                <button type="button" class="ideas-fc-tier-btn ${_ideasForecastTier === 'all' ? 'is-active' : ''}" onclick="selectIdeasForecastTier('all')">Todos <span>${data.counts.all}</span></button>
                <button type="button" class="ideas-fc-tier-btn is-high ${_ideasForecastTier === 'high' ? 'is-active' : ''}" onclick="selectIdeasForecastTier('high')">Alta <span>${data.counts.high}</span></button>
                <button type="button" class="ideas-fc-tier-btn is-medium ${_ideasForecastTier === 'medium' ? 'is-active' : ''}" onclick="selectIdeasForecastTier('medium')">Media <span>${data.counts.medium}</span></button>
                ${data.counts.ordered > 0 ? `<button type="button" class="ideas-fc-tier-btn is-ordered ${_ideasForecastTier === 'ordered' ? 'is-active' : ''}" onclick="selectIdeasForecastTier('ordered')">Ya pidieron <span>${data.counts.ordered}</span></button>` : ''}
            </div>

            <div class="pro-search-bar ideas-fc-search">
                <span class="material-icons-round pro-search-icon">search</span>
                <input type="text" id="ideasFcSearchInput" class="pro-search-input" value="${escapeIdeasHtml(_ideasForecastQuery)}" placeholder="Buscar tienda, población o motivo..." oninput="filterIdeasForecast(this.value)" onkeydown="if(event.key==='Enter') this.blur()">
                <div class="pro-search-actions">
                    <button type="button" id="clearIdeasFcSearchBtn" class="pro-search-clear-btn" style="display: ${_ideasForecastQuery ? 'inline-flex' : 'none'};" onclick="clearIdeasForecastSearch()" title="Borrar búsqueda">
                        <span class="material-icons-round">close</span>
                    </button>
                    <button type="button" class="pro-search-mic-btn" onclick="window.toggleVoiceDictation('ideasFcSearchInput', this)" title="Buscar por voz">
                        <span class="material-icons-round">mic</span>
                    </button>
                </div>
            </div>
        </div>

        <div id="ideasForecastListWrap" class="ideas-fc-list">
            ${_buildForecastListHtml(data)}
        </div>
    `;
}

function renderIdeasRadarGrid(scoredPatterns) {
    const grid = document.getElementById('ideasRadarGrid');
    if (!grid) return;

    const stats = buildRegionRadarStats(scoredPatterns);
    grid.innerHTML = stats.map(st => `
        <button type="button" class="ideas-radar-card ${_ideasSelectedRegion === st.key ? 'is-selected' : ''}" data-region="${escapeIdeasHtml(st.key)}" onclick="quickGenerateForRegion(this.dataset.region)">
            <div class="ideas-radar-card-top">
                <span class="ideas-radar-reg">${escapeIdeasHtml(st.label)}</span>
                ${st.urgentCount > 0 ? `<span class="ideas-radar-urgent">${st.urgentCount} urg.</span>` : ''}
            </div>
            <div class="ideas-radar-count">${st.total} <span>${st.total === 1 ? 'cliente' : 'clientes'}</span></div>
            <div class="ideas-radar-potential">~${formatCurrency(st.potential)}</div>
        </button>
    `).join('');
}

function restoreSavedPlanIntoView(saved, scoredPatterns) {
    const byKey = new Map(scoredPatterns.map(p => [getIdeasClientKey(p), p]));
    const byCode = new Map(scoredPatterns.filter(p => p.code !== undefined && p.code !== null && String(p.code).trim() !== '').map(p => [String(p.code), p]));
    const resolvePattern = (keyOrCode) => byKey.get(String(keyOrCode)) || byCode.get(String(keyOrCode));

    const restoredPlan = saved.plan.map(day => {
        const visitedSet = new Set(day.visitedKeys || day.visitedCodes || []);
        const distMap = day.distancesByKey || day.distancesByCode || {};
        const clientKeys = day.clientKeys || day.clientCodes || [];
        const reserveKeys = day.reserveKeys || day.reserveCodes || [];

        const clients = clientKeys
            .map(resolvePattern)
            .filter(Boolean)
            .map(p => {
                const k = getIdeasClientKey(p);
                return {
                    ...p,
                    visitedToday: visitedSet.has(k) || visitedSet.has(String(p.code)),
                    distanceKm: distMap[k] !== undefined ? distMap[k] : distMap[String(p.code)]
                };
            });
        const reserveClients = reserveKeys
            .map(resolvePattern)
            .filter(Boolean);

        return {
            dayNumber: day.dayNumber,
            zone: day.zone,
            subzone: day.subzone,
            clients,
            reserveClients,
            potentialAmount: clients.reduce((s, c) => s + (c.avgAmount || 0), 0),
            totalClients: clients.length + reserveClients.length
        };
    }).filter(d => d.clients.length > 0);

    if (restoredPlan.length > 0) {
        _currentIdeasPlan = restoredPlan;
        renderIdeasPlanResults(restoredPlan, scoredPatterns, saved.meta?.mode || _ideasSelectedMode);
    }
}

function selectIdeasDays(n) {
    _ideasSelectedDays = n;
    document.querySelectorAll('#ideasDaySelector .ideas-day-btn').forEach(btn => {
        btn.classList.toggle('active', parseInt(btn.textContent, 10) === n);
    });
}

function selectIdeasStops(s) {
    _ideasSelectedStops = s;
    document.querySelectorAll('#ideasStopsSelector .ideas-day-btn').forEach(btn => {
        btn.classList.toggle('active', parseInt(btn.textContent, 10) === s);
    });
}

function selectIdeasRegion(region) {
    _ideasSelectedRegion = region;
    document.querySelectorAll('#ideasRegionSelector .ideas-region-chip').forEach(btn => {
        btn.classList.toggle('active', btn.dataset.region === region);
    });
    document.querySelectorAll('#ideasRadarGrid .ideas-radar-card').forEach(card => {
        card.classList.toggle('is-selected', card.dataset.region === region);
    });
}

function selectIdeasMode(mode) {
    _ideasSelectedMode = mode;
    document.querySelectorAll('#ideasModeSelector .ideas-mode-chip').forEach(btn => {
        btn.classList.toggle('active', btn.dataset.mode === mode);
    });
    const regionBlock = document.getElementById('ideasRegionBlock');
    if (regionBlock) regionBlock.hidden = (mode === 'nearby');
    const btnLabel = document.getElementById('ideasGenerateBtnLabel');
    if (btnLabel) {
        btnLabel.textContent = mode === 'nearby'
            ? 'Buscar Clientes Cerca de Mí'
            : 'Generar Plan de Visitas';
    }
}

async function quickGenerateForRegion(region) {
    if (_ideasSelectedMode === 'nearby') {
        selectIdeasMode('priority');
    }
    selectIdeasRegion(region);
    await generateIdeasPlan();
    const resEl = document.getElementById('ideasResultContainer');
    if (resEl) resEl.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

// ─── GENERACIÓN DEL PLAN ───────────────────────────────────
async function generateIdeasPlan() {
    const container = document.getElementById('ideasResultContainer');
    if (!container) return;

    container.innerHTML = `
        <div class="ideas-loading">
            <span class="material-icons-round ideas-loading-icon">psychology</span>
            <p class="ideas-loading-text">${_ideasSelectedMode === 'nearby' ? 'Buscando ubicación GPS y clientes cercanos...' : 'Calculando ruta óptima...'}</p>
        </div>
    `;

    try {
        const scored = await runIdeasAnalysis();
        renderIdeasRadarGrid(scored);

        // Mostrar rango real de historial incluido (p. ej. 2023–2026)
        const allYears = [];
        let totalValuedOrders = 0;
        scored.forEach(p => {
            totalValuedOrders += (p.orderCount || 0);
            (p.events || []).forEach(ev => {
                if (ev.date) allYears.push(ev.date.getFullYear());
            });
        });
        const scopeEl = document.getElementById('ideasHistoryScopeLabel');
        if (scopeEl && allYears.length > 0) {
            const minY = Math.min(...allYears);
            const maxY = Math.max(...allYears);
            scopeEl.textContent = `Historial completo analizado: ${minY}–${maxY} (${totalValuedOrders} pedidos)`;
        }

        if (_ideasSelectedMode === 'nearby') {
            await generateNearbyPlan(scored, container);
            return;
        }

        let candidatos = scored.filter(p => !p.isProspect && p.score >= IDEAS_MIN_PRIORITY_SCORE);
        if (_ideasSelectedRegion) {
            candidatos = candidatos.filter(p => matchesRegion(p.province, p.location, _ideasSelectedRegion));
        }
        candidatos.sort((a, b) => b.score - a.score);

        // Si en modo mixto no hay activos prioritarios en la región, incluir clientes sin compra hace ≥90d y prospectos
        if (candidatos.length === 0 && _ideasSelectedMode === 'mixed') {
            candidatos = scored.filter(p =>
                !p.recentlyVisited &&
                (!_ideasSelectedRegion || matchesRegion(p.province, p.location, _ideasSelectedRegion)) &&
                (p.isProspect || (p.daysSinceLastOrder !== null && p.daysSinceLastOrder >= 90))
            ).map(p => (p.isProspect ? p : {
                ...p,
                isRecovery: true,
                reason: p.dueAlertNote ? p.reason : `Reactivación — ${p.daysSinceLastOrder} días sin comprar`
            }));
        }

        if (candidatos.length === 0) {
            clearSavedIdeasPlanState();
            const regName = formatRegionDisplayName(_ideasSelectedRegion);
            const regText = regName ? ` en ${regName}` : '';
            container.innerHTML = `
                <div class="ideas-empty">
                    <span class="material-icons-round" style="font-size: 56px; color: #16a34a;">verified</span>
                    <p style="font-weight: 900; margin-top: 0.75rem; color: #0f172a; font-size: 1.05rem;">¡Cartera al día${escapeIdeasHtml(regText)}!</p>
                    <p style="font-size: 0.85rem; color: #64748b; margin-top: 0.45rem; max-width: 380px; margin-left: auto; margin-right: auto; line-height: 1.45;">
                        No hay clientes pendientes con prioridad Media o Alta${escapeIdeasHtml(regText)} en este momento.
                    </p>
                </div>
            `;
            return;
        }

        const clusters = clusterByProximity(candidatos, IDEAS_MAX_DISTANCE_KM, _ideasSelectedRegion);
        const plan = generateVisitPlan(clusters, _ideasSelectedDays, _ideasSelectedStops, _ideasSelectedMode, scored, _ideasSelectedRegion);

        _currentIdeasPlan = plan;
        saveIdeasPlanState(plan, {
            region: _ideasSelectedRegion,
            mode: _ideasSelectedMode,
            days: _ideasSelectedDays,
            stops: _ideasSelectedStops
        });

        renderIdeasPlanResults(plan, scored, _ideasSelectedMode);
    } catch (e) {
        console.error('Error generando Ideas:', e);
        container.innerHTML = `
            <div class="ideas-empty">
                <span class="material-icons-round" style="font-size: 48px; color: #ef4444;">error_outline</span>
                <p style="font-weight: 800; margin-top: 0.75rem; color: #ef4444;">Error al generar el plan</p>
                <p style="font-size: 0.85rem; color: #64748b; margin-top: 0.35rem;">${escapeIdeasHtml(e.message)}</p>
            </div>
        `;
    }
}

async function generateNearbyPlan(scored, container) {
    if (!navigator.geolocation) {
        container.innerHTML = `
            <div class="ideas-empty">
                <span class="material-icons-round" style="font-size: 48px; color: #f59e0b;">location_off</span>
                <p style="font-weight: 800; margin-top: 0.75rem; color: #0f172a;">GPS no disponible</p>
                <p style="font-size: 0.85rem; color: #64748b; margin-top: 0.35rem;">Tu navegador no permite geolocalización.</p>
            </div>
        `;
        return;
    }

    const pos = await new Promise((resolve, reject) => {
        navigator.geolocation.getCurrentPosition(resolve, reject, {
            enableHighAccuracy: true,
            timeout: 7000,
            maximumAge: 30000
        });
    }).catch(err => {
        console.warn('Geolocalización fallida en Ideas:', err);
        return null;
    });

    if (!pos || !pos.coords) {
        container.innerHTML = `
            <div class="ideas-empty">
                <span class="material-icons-round" style="font-size: 48px; color: #f59e0b;">gps_off</span>
                <p style="font-weight: 800; margin-top: 0.75rem; color: #0f172a;">No se pudo obtener tu ubicación</p>
                <p style="font-size: 0.85rem; color: #64748b; margin-top: 0.35rem;">Activa la ubicación del teléfono e inténtalo de nuevo, o selecciona una región manual.</p>
            </div>
        `;
        return;
    }

    _ideasUserCoords = { lat: pos.coords.latitude, lng: pos.coords.longitude };
    const gpsClients = scored.filter(p => p.hasGPS && !p.recentlyVisited);

    const withDist = gpsClients.map(p => ({
        ...p,
        distanceKm: haversineKm(_ideasUserCoords.lat, _ideasUserCoords.lng, p.lat, p.lng)
    }));

    // Buscar en radio 20 km; si hay menos de 3, ampliar a 40 km
    let nearby = withDist.filter(p => p.distanceKm <= 20 && (p.score >= 30 || p.dueAlertNote));
    let radiusUsed = 20;
    if (nearby.length < 3) {
        nearby = withDist.filter(p => p.distanceKm <= 40 && (p.score >= 25 || p.isProspect || p.dueAlertNote));
        radiusUsed = 40;
    }

    if (nearby.length === 0) {
        container.innerHTML = `
            <div class="ideas-empty">
                <span class="material-icons-round" style="font-size: 48px; color: #0284c7;">explore</span>
                <p style="font-weight: 800; margin-top: 0.75rem; color: #0f172a;">Sin clientes urgentes en ${radiusUsed} km</p>
                <p style="font-size: 0.85rem; color: #64748b; margin-top: 0.35rem;">Prueba seleccionando una comunidad manualmente arriba.</p>
            </div>
        `;
        return;
    }

    // Ordenar combinando prioridad comercial + cercanía física
    nearby.sort((a, b) => {
        const rankA = a.score + Math.max(0, (radiusUsed - a.distanceKm) * 0.8);
        const rankB = b.score + Math.max(0, (radiusUsed - b.distanceKm) * 0.8);
        return rankB - rankA;
    });

    const maxStops = Math.max(1, parseInt(_ideasSelectedStops, 10) || 6);
    const chosen = orderStopsByProximity(nearby.slice(0, maxStops), _ideasUserCoords);
    const reserve = nearby.slice(maxStops);
    const locNames = [...new Set(chosen.map(c => (c.location || '').trim()).filter(Boolean))];

    const plan = [{
        dayNumber: 1,
        zone: `Cerca de ti (radio ${radiusUsed} km)`,
        subzone: locNames.join(' · '),
        clients: chosen,
        reserveClients: reserve,
        potentialAmount: chosen.reduce((s, c) => s + (c.avgAmount || 0), 0),
        totalClients: nearby.length
    }];

    _currentIdeasPlan = plan;
    saveIdeasPlanState(plan, {
        region: '',
        mode: 'nearby',
        days: 1,
        stops: maxStops
    });

    renderIdeasPlanResults(plan, scored, 'nearby');
}

// ─── RENDERIZADO DE RESULTADOS DEL PLAN ────────────────────
function renderIdeasPlanResults(plan, allScoredPatterns = [], mode = 'priority') {
    const container = document.getElementById('ideasResultContainer');
    if (!container) return;

    const monthNames = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
    let html = '';

    plan.forEach(day => {
        const potentialStr = formatCurrency(Math.round(day.potentialAmount || 0));
        const hasAnyGps = day.clients.some(c => c.hasGPS);

        html += `
            <div class="ideas-day-card">
                <div class="ideas-day-header">
                    <div class="ideas-day-header-top">
                        <div class="ideas-day-badge">Día ${day.dayNumber}</div>
                        <div class="ideas-day-zone">
                            <span class="material-icons-round">location_on</span>
                            <span>${escapeIdeasHtml(day.zone)}</span>
                        </div>
                    </div>
                    <div class="ideas-day-meta-row">
                        <span class="ideas-day-meta-pill">${day.clients.length} ${day.clients.length === 1 ? 'parada' : 'paradas'}</span>
                        <span class="ideas-day-meta-pill is-money">Potencial ~${potentialStr}</span>
                    </div>
                    ${day.subzone ? `<p class="ideas-day-subzone">${escapeIdeasHtml(day.subzone)}</p>` : ''}
                    <div class="ideas-day-header-actions">
                        ${hasAnyGps ? window.renderCorpActionBtn({
                            type: 'maps',
                            onclick: `openIdeasDayGoogleMaps(${day.dayNumber})`,
                            label: 'Ruta Maps',
                            title: 'Abrir ruta completa en Google Maps',
                            compact: true,
                            extraClass: 'ideas-day-corp-btn'
                        }) : ''}
                        ${window.renderCorpActionBtn({
                            type: 'whatsapp',
                            onclick: `shareIdeasDayRoute(${day.dayNumber})`,
                            label: 'WhatsApp',
                            title: 'Compartir ruta por WhatsApp',
                            compact: true,
                            extraClass: 'ideas-day-corp-btn'
                        })}
                    </div>
                </div>

                <div class="ideas-clients-list">
                    ${(() => {
                        let lastLoc = '';
                        return day.clients.map((c, idx) => {
                            const currentLoc = normIdeasText(c.location || c.province);
                            let locHeaderHtml = '';
                            if (currentLoc && currentLoc !== lastLoc) {
                                lastLoc = currentLoc;
                                locHeaderHtml = `
                                    <div class="ideas-location-divider">
                                        <span class="material-icons-round">location_city</span>
                                        <span>${escapeIdeasHtml((c.location || c.province || '').toUpperCase())}</span>
                                    </div>
                                `;
                            }

                            const lastDateStr = c.lastOrderDate
                                ? `${c.lastOrderDate.getDate()} ${monthNames[c.lastOrderDate.getMonth()]} ${String(c.lastOrderDate.getFullYear()).slice(-2)}`
                                : 'Sin pedidos';
                            const freqStr = c.avgFrequencyDays ? `~${c.avgFrequencyDays}d` : '—';
                            const amtStr = c.avgAmount > 0 ? formatCurrency(Math.round(c.avgAmount)) : '—';
                            const visitStr = c.daysSinceLastVisit !== null
                                ? (c.daysSinceLastVisit === 0 ? 'Hoy' : `Hace ${c.daysSinceLastVisit}d`)
                                : 'Nunca';

                            const scoreColor = c.isProspect ? '#0284c7'
                                : c.score >= 60 ? '#ef4444'
                                : c.score >= 40 ? '#f59e0b'
                                : '#64748b';

                            const codeStr = String(c.code || '');
                            const hasCode = codeStr.trim() !== '';
                            const codeAttr = escapeIdeasHtml(codeStr);
                            const rawPhone = String(c.client?.phone || c.client?.phone2 || '');
                            const cleanCallPhone = rawPhone.replace(/[^\d+]/g, '');
                            const cleanWaPhone = rawPhone.replace(/\D/g, '');
                            const hasPhone = /\d{6,}/.test(cleanWaPhone);

                            // Badges de contexto comercial
                            const badges = [];
                            if (c.visitedToday) {
                                badges.push(`<span class="ideas-tag is-visited">✓ Visitado hoy</span>`);
                            }
                            if (c.isProspect) {
                                badges.push(`<span class="ideas-tag is-prospect">Prospección</span>`);
                            } else if (c.isRecovery) {
                                badges.push(`<span class="ideas-tag is-recovery">Reactivación</span>`);
                            } else if (c.timingConfidence === 'estable') {
                                badges.push(`<span class="ideas-tag is-stable">Timing estable</span>`);
                            }
                            if (c.cycleTrend === 'acelera') {
                                badges.push(`<span class="ideas-tag is-accel">Pide más rápido</span>`);
                            }
                            if (c.pendingAlmacenCount > 0) {
                                badges.push(`<span class="ideas-tag is-almacen">En Almacén</span>`);
                            }
                            if (c.pendingTampoCount > 0) {
                                badges.push(`<span class="ideas-tag is-tampo">Falta Tampo ${formatCurrency(Math.round(c.pendingTampoAmount))}</span>`);
                            }
                            if (c.distanceKm !== undefined) {
                                badges.push(`<span class="ideas-tag is-dist">${c.distanceKm.toFixed(1)} km</span>`);
                            }

                            const detailClickAttr = hasCode ? `data-client-code="${codeAttr}" onclick="openClientDetailModal(this.dataset.clientCode)"` : '';

                            return `
                                ${locHeaderHtml}
                                <div class="ideas-client-card ${c.visitedToday ? 'is-visited-card' : ''}">
                                    <div class="ideas-client-top" ${detailClickAttr}>
                                        <div class="ideas-client-rank">${idx + 1}</div>
                                        <div class="ideas-client-main">
                                            <p class="ideas-client-name">${escapeIdeasHtml(c.name)}</p>
                                            ${badges.length > 0 ? `<div class="ideas-tags-row">${badges.join('')}</div>` : ''}
                                        </div>
                                        <div class="ideas-score-container" title="Prioridad de visita (0 a 100)">
                                            <div class="ideas-score-ring" style="--score-color: ${scoreColor}">
                                                <span>${c.isProspect ? '★' : c.score}</span>
                                            </div>
                                        </div>
                                    </div>

                                    <p class="ideas-client-reason" ${detailClickAttr}>
                                        <span class="material-icons-round">lightbulb</span>
                                        <span>${escapeIdeasHtml(c.reason)}</span>
                                    </p>

                                    ${c.latestActiveNote && (!c.dueAlertNote || c.latestActiveNote.id !== c.dueAlertNote.id) ? `
                                        <p class="ideas-client-note-chip">
                                            <span class="material-icons-round">sticky_note_2</span>
                                            <span>${escapeIdeasHtml(c.latestActiveNote.note)}</span>
                                        </p>
                                    ` : ''}

                                    <div class="ideas-client-stats" ${detailClickAttr}>
                                        <div class="ideas-stat">
                                            <span class="ideas-stat-label">Últ. pedido</span>
                                            <span class="ideas-stat-value">${lastDateStr}</span>
                                        </div>
                                        ${!c.isProspect ? `
                                        <div class="ideas-stat">
                                            <span class="ideas-stat-label">Ciclo</span>
                                            <span class="ideas-stat-value">${freqStr}</span>
                                        </div>
                                        <div class="ideas-stat">
                                            <span class="ideas-stat-label">Media</span>
                                            <span class="ideas-stat-value">${amtStr}</span>
                                        </div>
                                        ` : ''}
                                        <div class="ideas-stat">
                                            <span class="ideas-stat-label">Últ. visita</span>
                                            <span class="ideas-stat-value">${visitStr}</span>
                                        </div>
                                    </div>

                                    <div class="ideas-corp-actions app-corp-row">
                                        ${window.renderCorpActionBtn({
                                            type: 'maps',
                                            href: c.hasGPS ? `https://www.google.com/maps/dir/?api=1&destination=${c.lat},${c.lng}` : '',
                                            label: 'Cómo llegar',
                                            title: c.hasGPS ? 'Cómo llegar en Google Maps' : 'Sin ubicación GPS',
                                            disabled: !c.hasGPS,
                                            compact: true
                                        })}
                                        ${window.renderCorpActionBtn({
                                            type: 'phone',
                                            onclick: hasPhone ? `window.location.href=${JSON.stringify('tel:' + cleanCallPhone)}` : '',
                                            label: 'Llamar',
                                            title: hasPhone ? 'Llamar por teléfono' : 'Sin teléfono',
                                            disabled: !hasPhone,
                                            compact: true
                                        })}
                                        ${window.renderCorpActionBtn({
                                            type: 'whatsapp',
                                            onclick: hasPhone ? `window.openAppWhatsApp(${JSON.stringify(cleanWaPhone)})` : '',
                                            label: 'Whatsapp',
                                            title: hasPhone ? 'Abrir Whatsapp' : 'Sin teléfono',
                                            disabled: !hasPhone,
                                            compact: true
                                        })}
                                        ${window.renderCorpActionBtn({
                                            type: 'visit',
                                            onclick: hasCode ? `openIdeasQuickVisitModal(${JSON.stringify(codeStr)}, ${day.dayNumber})` : '',
                                            label: 'Visitado',
                                            title: !hasCode ? 'Cliente sin código' : (c.visitedToday ? 'Visitado hoy' : 'Registrar visita rápida'),
                                            done: !!c.visitedToday,
                                            disabled: !hasCode,
                                            compact: true
                                        })}
                                    </div>
                                </div>
                            `;
                        }).join('');
                    })()}
                </div>

                ${day.reserveClients && day.reserveClients.length > 0 ? `
                    <div class="ideas-reserve-bar">
                        <button type="button" class="ideas-reserve-btn" onclick="addReserveStopToIdeasDay(${day.dayNumber})">
                            <span class="material-icons-round">add_circle_outline</span>
                            <span>Añadir parada en esta zona (+${day.reserveClients.length} disp.)</span>
                        </button>
                    </div>
                ` : ''}
            </div>
        `;
    });

    const totalPlanned = plan.reduce((s, d) => s + d.clients.length, 0);
    const totalActiveAnalyzed = allScoredPatterns.filter(p => !p.isProspect && p.orderCount >= 2).length;
    const totalProspectsPlanned = plan.reduce((s, d) => s + d.clients.filter(c => c.isProspect).length, 0);
    const totalRecoveryPlanned = plan.reduce((s, d) => s + d.clients.filter(c => c.isRecovery).length, 0);

    html += `
        <div class="ideas-footer-stats">
            <p><strong>${totalPlanned}</strong> paradas planificadas · <strong>${totalActiveAnalyzed}</strong> clientes con timing aprendido${totalRecoveryPlanned > 0 ? ` · <strong>${totalRecoveryPlanned}</strong> de reactivación` : ''}${totalProspectsPlanned > 0 ? ` · <strong>${totalProspectsPlanned}</strong> de prospección` : ''}</p>
            <p style="opacity: 0.7; font-size: 0.7rem; margin-top: 4px;">El algoritmo ajusta automáticamente los ciclos con cada pedido y visita registrada</p>
        </div>
    `;

    container.innerHTML = html;
}

// ─── ACCIONES SOBRE EL PLAN (AÑADIR RESERVA, MAPS, WHATSAPP, VISITA) ──
function addReserveStopToIdeasDay(dayNumber) {
    if (!_currentIdeasPlan) return;
    const day = _currentIdeasPlan.find(d => d.dayNumber === dayNumber);
    if (!day || !day.reserveClients || day.reserveClients.length === 0) return;

    const nextStop = day.reserveClients.shift();
    day.clients.push(nextStop);
    day.clients = orderStopsByProximity(day.clients, _ideasSelectedMode === 'nearby' ? _ideasUserCoords : null);
    day.potentialAmount = day.clients.reduce((s, c) => s + (c.avgAmount || 0), 0);

    saveIdeasPlanState(_currentIdeasPlan, {
        region: _ideasSelectedRegion,
        mode: _ideasSelectedMode,
        days: _ideasSelectedDays,
        stops: _ideasSelectedStops
    });
    renderIdeasPlanResults(_currentIdeasPlan, _currentIdeasAnalysis || [], _ideasSelectedMode);
    if (window.showToast) window.showToast(`➕ Añadido: ${nextStop.name}`);
}

function openIdeasDayGoogleMaps(dayNumber) {
    if (!_currentIdeasPlan) return;
    const day = _currentIdeasPlan.find(d => d.dayNumber === dayNumber);
    if (!day) return;

    const points = [];
    if (_ideasSelectedMode === 'nearby' && _ideasUserCoords) {
        points.push(`${_ideasUserCoords.lat},${_ideasUserCoords.lng}`);
    }
    day.clients.forEach(c => {
        if (c.hasGPS && !c.visitedToday) {
            points.push(`${c.lat},${c.lng}`);
        }
    });

    if (points.length === 0) {
        day.clients.forEach(c => {
            if (c.hasGPS) points.push(`${c.lat},${c.lng}`);
        });
    }

    if (points.length === 0) {
        return alert('Ninguno de los clientes de este día tiene coordenadas GPS guardadas.');
    }

    const url = `https://www.google.com/maps/dir/${points.join('/')}`;
    window.open(url, '_blank', 'noopener,noreferrer');
}

function shareIdeasDayRoute(dayNumber) {
    if (!_currentIdeasPlan) return;
    const day = _currentIdeasPlan.find(d => d.dayNumber === dayNumber);
    if (!day) return;

    let text = `📍 *PLAN DE VISITAS — DÍA ${day.dayNumber}*\n`;
    text += `🗺️ *Zona:* ${day.zone}\n`;
    if (day.subzone) text += `📌 *Localidades:* ${day.subzone}\n`;
    text += `💶 *Potencial estimado:* ${formatCurrency(Math.round(day.potentialAmount || 0))}\n`;
    text += `\n*Paradas (${day.clients.length}):*\n`;

    day.clients.forEach((c, idx) => {
        const bestPhone = c.client?.phone || c.client?.phone2 || '';
        const phoneStr = bestPhone ? ` (📞 ${bestPhone})` : '';
        const locStr = (c.location || c.province) ? ` — ${c.location || c.province}` : '';
        const statusStr = c.visitedToday ? ' ✅' : '';
        text += `\n${idx + 1}. *${c.name}*${locStr}${statusStr}\n   💡 ${c.reason}${phoneStr}\n`;
    });

    window.openAppWhatsApp('', text);
}

// ─── MODAL RÁPIDO PARA REGISTRAR VISITA DESDE IDEAS Y MAPA ──
function injectIdeasVisitModal() {
    if (document.getElementById('ideasQuickVisitModal')) return;
    const html = `
        <div id="ideasQuickVisitModal" class="modal-overlay" style="z-index: 2700;" onclick="if(event.target.id==='ideasQuickVisitModal') closeIdeasQuickVisitModal()">
            <div class="modal-content" style="max-width: 440px; width: 92%; border-radius: 22px; overflow: hidden;">
                <div class="modal-header" style="background: linear-gradient(135deg, #0284c7 0%, #009ee3 100%); color: white; padding: 15px 18px;">
                    <div style="min-width: 0;">
                        <h2 style="margin: 0; font-size: 16px; font-weight: 800;">Registrar Visita de Hoy</h2>
                        <p id="ideasVisitModalClientName" style="margin: 2px 0 0; font-size: 12px; opacity: 0.9; font-weight: 600;"></p>
                    </div>
                    <button type="button" class="icon-btn text-white" onclick="closeIdeasQuickVisitModal()">
                        <span class="material-icons-round">close</span>
                    </button>
                </div>
                <div class="modal-body" style="padding: 16px; display: flex; flex-direction: column; gap: 12px;">
                    <input type="hidden" id="ideasVisitClientCode">
                    <input type="hidden" id="ideasVisitDayNum">
                    <div>
                        <label class="form-label" style="font-size: 11px; font-weight: 800; color: #64748b;">COMENTARIO DE LA VISITA (OPCIONAL)</label>
                        <textarea id="ideasVisitNoteInput" class="form-input" rows="2" placeholder="Ej: Pasa pedido la próxima semana, quiere ver novedades..."></textarea>
                    </div>
                    <div>
                        <label class="form-label" style="font-size: 11px; font-weight: 800; color: #64748b;">RECORDATORIO / PRÓXIMA ALERTA (OPCIONAL)</label>
                        <div class="ideas-visit-alert-chips">
                            <button type="button" class="ideas-alert-chip active" data-days="0" onclick="selectIdeasVisitAlertOffset(0, this)">Sin alerta</button>
                            <button type="button" class="ideas-alert-chip" data-days="7" onclick="selectIdeasVisitAlertOffset(7, this)">+7 días</button>
                            <button type="button" class="ideas-alert-chip" data-days="15" onclick="selectIdeasVisitAlertOffset(15, this)">+15 días</button>
                            <button type="button" class="ideas-alert-chip" data-days="30" onclick="selectIdeasVisitAlertOffset(30, this)">+1 mes</button>
                        </div>
                        <input type="hidden" id="ideasVisitAlertDays" value="0">
                    </div>
                    <div style="display: flex; gap: 10px; margin-top: 4px;">
                        <button type="button" onclick="closeIdeasQuickVisitModal()" style="flex: 1; height: 46px; border-radius: 13px; border: 1px solid #e2e8f0; background: #f1f5f9; color: #475569; font-weight: 800; cursor: pointer;">Cancelar</button>
                        <button type="button" id="ideasConfirmVisitBtn" onclick="confirmIdeasQuickVisit()" style="flex: 1.4; height: 46px; border-radius: 13px; border: none; background: #16a34a; color: white; font-weight: 800; cursor: pointer; display: flex; align-items: center; justify-content: center; gap: 6px;">
                            <span class="material-icons-round" style="font-size: 19px;">check_circle</span>
                            <span>Confirmar Visita</span>
                        </button>
                    </div>
                </div>
            </div>
        </div>
    `;
    document.body.insertAdjacentHTML('beforeend', html);
}

async function openIdeasQuickVisitModal(clientCode, dayNumber = null) {
    injectIdeasVisitModal();
    const client = await dataManager.getClientByCode(clientCode);
    if (!client) return alert('Cliente no encontrado');

    document.getElementById('ideasVisitClientCode').value = client.code;
    document.getElementById('ideasVisitDayNum').value = dayNumber !== null && dayNumber !== undefined ? String(dayNumber) : '';
    document.getElementById('ideasVisitModalClientName').textContent = client.name || '';
    document.getElementById('ideasVisitNoteInput').value = '';
    document.getElementById('ideasVisitAlertDays').value = '0';

    document.querySelectorAll('#ideasQuickVisitModal .ideas-alert-chip').forEach(btn => {
        btn.classList.toggle('active', btn.dataset.days === '0');
    });

    document.getElementById('ideasQuickVisitModal').classList.add('open');
}

function closeIdeasQuickVisitModal() {
    const modal = document.getElementById('ideasQuickVisitModal');
    if (modal) modal.classList.remove('open');
}

function selectIdeasVisitAlertOffset(days, btn) {
    document.getElementById('ideasVisitAlertDays').value = String(days);
    document.querySelectorAll('#ideasQuickVisitModal .ideas-alert-chip').forEach(el => {
        el.classList.toggle('active', el === btn);
    });
}

let _ideasConfirmVisitInFlight = false;

async function confirmIdeasQuickVisit() {
    if (_ideasConfirmVisitInFlight) return;
    const code = document.getElementById('ideasVisitClientCode').value;
    const note = document.getElementById('ideasVisitNoteInput').value.trim();
    const alertDays = parseInt(document.getElementById('ideasVisitAlertDays').value, 10) || 0;
    const confirmBtn = document.getElementById('ideasConfirmVisitBtn');
    const originalBtnHtml = confirmBtn ? confirmBtn.innerHTML : '';

    _ideasConfirmVisitInFlight = true;
    if (confirmBtn) {
        confirmBtn.disabled = true;
        confirmBtn.innerHTML = '<span class="material-icons-round animate-spin" style="font-size: 19px;">sync</span><span>Guardando...</span>';
    }

    try {
        let alertDateISO = '';
        if (alertDays > 0) {
            const d = getTodayLocalDate();
            d.setDate(d.getDate() + alertDays);
            const y = d.getFullYear();
            const m = String(d.getMonth() + 1).padStart(2, '0');
            const day = String(d.getDate()).padStart(2, '0');
            alertDateISO = `${y}-${m}-${day}`;
        }

        const res = await dataManager.recordClientVisit(code, note, null, alertDateISO);
        if (!res || !res.success) {
            alert('No se pudo registrar la visita: ' + (res?.message || ''));
            return;
        }

        closeIdeasQuickVisitModal();

        if (_currentIdeasPlan) {
            _currentIdeasPlan.forEach(day => {
                day.clients.forEach(c => {
                    if (String(c.code) === String(code)) {
                        c.visitedToday = true;
                        c.daysSinceLastVisit = 0;
                        c.recentlyVisited = true;
                        c.reason = 'Visitado hoy — en espera';
                    }
                });
            });
            saveIdeasPlanState(_currentIdeasPlan, {
                region: _ideasSelectedRegion,
                mode: _ideasSelectedMode,
                days: _ideasSelectedDays,
                stops: _ideasSelectedStops
            });
        }

        if (window.currentView === 'ideas') {
            const scored = await runIdeasAnalysis();
            renderIdeasRadarGrid(scored);
            if (_currentIdeasPlan) {
                renderIdeasPlanResults(_currentIdeasPlan, scored, _ideasSelectedMode);
            }
        } else if (window.currentView === 'mapa' && typeof window.renderMapa === 'function') {
            window.renderMapa(true);
        } else if (window.currentView === 'clientes' && typeof window.renderClientes === 'function') {
            window.renderClientes(true);
        }

        if (window.showToast) {
            window.showToast(`✓ Visita registrada: ${res.client?.name || code}`);
        }
    } catch (e) {
        console.error('Error registrando visita rápida:', e);
        alert('Error al registrar la visita: ' + (e.message || ''));
    } finally {
        _ideasConfirmVisitInFlight = false;
        if (confirmBtn) {
            confirmBtn.disabled = false;
            confirmBtn.innerHTML = originalBtnHtml;
        }
    }
}

// Globales
window.renderIdeas = renderIdeas;
window.switchIdeasTab = switchIdeasTab;
window.selectIdeasForecastMonth = selectIdeasForecastMonth;
window.selectIdeasForecastRegion = selectIdeasForecastRegion;
window.selectIdeasForecastTier = selectIdeasForecastTier;
window.filterIdeasForecast = filterIdeasForecast;
window.clearIdeasForecastSearch = clearIdeasForecastSearch;
window.computeMonthlyForecast = computeMonthlyForecast;
window.selectIdeasDays = selectIdeasDays;
window.selectIdeasStops = selectIdeasStops;
window.selectIdeasRegion = selectIdeasRegion;
window.selectIdeasMode = selectIdeasMode;
window.quickGenerateForRegion = quickGenerateForRegion;
window.generateIdeasPlan = generateIdeasPlan;
window.addReserveStopToIdeasDay = addReserveStopToIdeasDay;
window.openIdeasDayGoogleMaps = openIdeasDayGoogleMaps;
window.shareIdeasDayRoute = shareIdeasDayRoute;
window.openIdeasQuickVisitModal = openIdeasQuickVisitModal;
window.closeIdeasQuickVisitModal = closeIdeasQuickVisitModal;
window.selectIdeasVisitAlertOffset = selectIdeasVisitAlertOffset;
window.confirmIdeasQuickVisit = confirmIdeasQuickVisit;
window.matchesClientRegion = matchesRegion;
window.analyzeClientPatterns = analyzeClientPatterns;

// ─── CALENDARIO DE CALOR ANUAL POR CLIENTE (VENTANAS REALES) ───
const HEAT_CUM_DAYS = [0, 31, 59, 90, 120, 151, 181, 212, 243, 273, 304, 334];
const HEAT_MONTH_DAYS = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
const HEAT_MONTH_SHORT = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];
const HEAT_MONTH_LETTER = ['E', 'F', 'M', 'A', 'M', 'J', 'J', 'A', 'S', 'O', 'N', 'D'];

function _heatDateToDOY(dateObj) {
    const m = dateObj.getMonth();
    const d = Math.min(dateObj.getDate(), HEAT_MONTH_DAYS[m]);
    return HEAT_CUM_DAYS[m] + d; // 1..365
}

function _heatDOYToLabel(doy) {
    let norm = ((Math.round(doy) - 1) % 365 + 365) % 365 + 1;
    for (let m = 0; m < 12; m++) {
        if (norm <= HEAT_MONTH_DAYS[m]) {
            return `~${norm} ${HEAT_MONTH_SHORT[m]}`;
        }
        norm -= HEAT_MONTH_DAYS[m];
    }
    return '~1 Ene';
}

function _heatCircularDiff(fromDOY, toDOY) {
    // distancia con signo en (-182..+183], positivo si toDOY está en el futuro respecto a fromDOY
    let diff = toDOY - fromDOY;
    if (diff > 182) diff -= 365;
    if (diff < -182) diff += 365;
    return diff;
}

function _heatCircularMeanDOY(doys) {
    if (!doys.length) return 1;
    let sinSum = 0;
    let cosSum = 0;
    doys.forEach(d => {
        const angle = ((d - 1) / 365) * 2 * Math.PI;
        sinSum += Math.sin(angle);
        cosSum += Math.cos(angle);
    });
    let angle = Math.atan2(sinSum, cosSum);
    if (angle < 0) angle += 2 * Math.PI;
    return Math.round((angle / (2 * Math.PI)) * 365) + 1;
}

function computeClientHeatCalendar(rawOrders, todayDate = null) {
    const today = todayDate ? new Date(todayDate.getFullYear(), todayDate.getMonth(), todayDate.getDate()) : getTodayLocalDate();
    const todayDOY = _heatDateToDOY(today);
    const currentMonth = today.getMonth();

    const parsed = (rawOrders || [])
        .map(o => ({
            date: parseIdeasDate(o.dateISO || o.date),
            amount: parseFloat(o.amount) || 0
        }))
        .filter(o => o.date !== null && o.amount > 0)
        .sort((a, b) => a.date - b.date);

    if (parsed.length === 0) return null;

    const events = buildBuyingEvents(parsed);
    const yearsSet = new Set(events.map(e => e.date.getFullYear()));
    const totalYears = yearsSet.size;

    // 1. Mapa de calor mensual (0..4) para los 12 meses
    const monthYearSets = Array.from({ length: 12 }, () => new Set());
    const monthEventCounts = Array(12).fill(0);
    events.forEach(ev => {
        const m = ev.date.getMonth();
        monthYearSets[m].add(ev.date.getFullYear());
        monthEventCounts[m] += 1;
    });

    const maxMonthEvents = Math.max(1, ...monthEventCounts);
    const monthLevels = monthYearSets.map((ySet, m) => {
        const yCnt = ySet.size;
        if (yCnt === 0) return 0; // Poco probable
        if (totalYears >= 2) {
            const ratio = yCnt / totalYears;
            const intensity = monthEventCounts[m] / maxMonthEvents;
            if (yCnt >= 3 && (ratio >= 0.65 || intensity >= 0.6)) return 3; // Siempre
            if (yCnt >= 2 && (ratio >= 0.4 || intensity >= 0.35)) return 2; // Muy probable
            if (yCnt >= 2) return 2; // Muy probable
            return 1; // Probable
        }
        return monthEventCounts[m] >= 2 ? 2 : 1;
    });

    // 2. Ventanas habituales en el círculo de 365 días (solo si hay >= 2 años distintos)
    const eventPoints = events.map(ev => ({
        year: ev.date.getFullYear(),
        doy: _heatDateToDOY(ev.date),
        date: ev.date,
        amount: ev.amount
    }));

    const lastOrderDate = parsed[parsed.length - 1].date;
    const daysSinceLastOrder = Math.max(0, _diffDaysUTC(today, lastOrderDate));
    const totalAmt = parsed.reduce((s, o) => s + o.amount, 0);
    const avgAmount = totalAmt / parsed.length;

    const windows = [];
    if (totalYears >= 2) {
        const WIN_RADIUS = 14;
        const SUPPRESS_RADIUS = 26;
        const scores = new Float32Array(366);
        const yearCounts = new Uint8Array(366);

        for (let d = 1; d <= 365; d++) {
            const bestDistByYear = new Map();
            for (let i = 0; i < eventPoints.length; i++) {
                const ep = eventPoints[i];
                const dist = Math.abs(_heatCircularDiff(d, ep.doy));
                if (dist <= WIN_RADIUS) {
                    const prev = bestDistByYear.get(ep.year);
                    if (prev === undefined || dist < prev) {
                        bestDistByYear.set(ep.year, dist);
                    }
                }
            }
            const yh = bestDistByYear.size;
            yearCounts[d] = yh;
            if (yh >= 2) {
                let s = yh * 10;
                bestDistByYear.forEach(dist => { s += (WIN_RADIUS - dist) / WIN_RADIUS; });
                scores[d] = s;
            }
        }

        // Selección de picos locales separados >= 26 días
        const used = new Uint8Array(366);
        for (let iter = 0; iter < 8; iter++) {
            let bestD = 0;
            let bestScore = 0;
            for (let d = 1; d <= 365; d++) {
                if (!used[d] && scores[d] > bestScore) {
                    bestScore = scores[d];
                    bestD = d;
                }
            }
            if (!bestD) break;

            // Recoger eventos reales dentro de la ventana del pico para calcular la fecha media exacta
            const hitPoints = eventPoints.filter(ep => Math.abs(_heatCircularDiff(bestD, ep.doy)) <= WIN_RADIUS);
            const hitYears = new Set(hitPoints.map(ep => ep.year));
            const meanDOY = _heatCircularMeanDOY(hitPoints.map(ep => ep.doy));
            const avgOrders = hitYears.size > 0 ? hitPoints.length / hitYears.size : 1;

            windows.push({
                doy: meanDOY,
                label: _heatDOYToLabel(meanDOY),
                yearsHit: hitYears.size,
                totalYears,
                avgOrders: Math.round(avgOrders * 10) / 10
            });

            for (let d = 1; d <= 365; d++) {
                if (Math.abs(_heatCircularDiff(bestD, d)) <= SUPPRESS_RADIUS) {
                    used[d] = 1;
                }
            }
        }
        windows.sort((a, b) => a.doy - b.doy);
    }

    // 3. Evaluar estado de HOY usando el calendario de calor (si hay ventanas confirmadas)
    let mode = 'ciclo';
    let dueStatus = 'ok';
    let daysUntil = 999;
    let statusBadge = '';
    let activeWindow = null;
    let nextWindow = null;
    let isOffSeason = false;

    if (windows.length > 0) {
        mode = 'calendario';

        // ¿Hay alguna ventana que pasó hace 1..28 días sin pedido reciente en esa ventana?
        let missedWin = null;
        let missedAgo = 0;
        let weekWin = null;
        let weekAhead = 999;

        windows.forEach(w => {
            const diff = _heatCircularDiff(todayDOY, w.doy);
            if (diff < 0 && diff >= -28) {
                const daysAgo = Math.abs(diff);
                // ¿Ya pidió en esta ventana? (pedido en los últimos daysAgo + 16 días)
                const covered = daysSinceLastOrder <= (daysAgo + 16);
                if (!covered && (!missedWin || daysAgo < missedAgo)) {
                    missedWin = w;
                    missedAgo = daysAgo;
                }
            } else if (diff >= 0 && diff <= 7) {
                // ¿Ya se adelantó y pidió para esta ventana?
                const covered = daysSinceLastOrder <= 14;
                if (!covered && diff < weekAhead) {
                    weekWin = w;
                    weekAhead = diff;
                }
            }
        });

        // Próxima ventana futura más cercana
        let bestFwd = 400;
        windows.forEach(w => {
            const diff = _heatCircularDiff(todayDOY, w.doy);
            const fwd = diff >= 0 ? diff : diff + 365;
            if (fwd > 0 && fwd < bestFwd) {
                bestFwd = fwd;
                nextWindow = w;
            }
        });
        if (!nextWindow) nextWindow = windows[0];

        if (missedWin) {
            dueStatus = 'overdue';
            activeWindow = missedWin;
            daysUntil = -missedAgo;
            statusBadge = `Atrasado +${missedAgo}d · ${missedWin.label}`;
        } else if (weekWin) {
            dueStatus = 'week';
            activeWindow = weekWin;
            daysUntil = weekAhead;
            statusBadge = weekAhead === 0 ? `Toca hoy · ${weekWin.label}` : `Toca en ~${weekAhead}d · ${weekWin.label}`;
        } else {
            dueStatus = 'ok';
            activeWindow = nextWindow;
            daysUntil = bestFwd < 400 ? bestFwd : 30;
            isOffSeason = monthLevels[currentMonth] === 0 && daysUntil > 21;
            statusBadge = isOffSeason
                ? `Fuera temp. · Próx. ${nextWindow.label}`
                : `Próx. ${nextWindow.label} (en ~${daysUntil}d)`;
        }
    } else {
        // Respaldo para clientes con < 2 años de histórico: usar ciclo en días
        const gaps = [];
        for (let i = 1; i < events.length; i++) {
            const d = _diffDaysUTC(events[i].date, events[i - 1].date);
            if (d >= 3) gaps.push(d);
        }
        const cycle = gaps.length > 0
            ? Math.max(10, Math.round(computeMedian(gaps)))
            : (avgAmount >= 600 ? 75 : 90);
        daysUntil = cycle - daysSinceLastOrder;
        if (daysUntil < 0) {
            dueStatus = 'overdue';
            statusBadge = `Atrasado +${Math.abs(daysUntil)}d · est. ~${cycle}d`;
        } else if (daysUntil <= 7) {
            dueStatus = 'week';
            statusBadge = daysUntil === 0 ? `Toca hoy · est. ~${cycle}d` : `En ~${daysUntil}d · est. ~${cycle}d`;
        } else {
            dueStatus = 'ok';
            statusBadge = `En ~${daysUntil}d · est. ~${cycle}d`;
        }
    }

    return {
        mode,
        totalYears,
        orderCount: parsed.length,
        avgAmount,
        lastOrderDate,
        daysSinceLastOrder,
        currentMonth,
        monthLevels,
        monthLetters: HEAT_MONTH_LETTER,
        windows,
        activeWindow,
        nextWindow,
        dueStatus,
        daysUntil,
        isOffSeason,
        statusBadge
    };
}

window.computeClientHeatCalendar = computeClientHeatCalendar;

/**
 * Helper compartido para Alertas ("Les toca"), Ficha de Cliente y aviso semanal en Dash.
 * Basado en el Calendario de Calor anual (fechas reales repetidas en >= 2 años).
 */
window.computeDueCycleSummary = function(clients, orders) {
    if (!Array.isArray(clients) || !Array.isArray(orders)) return { all: [], overdue: [], thisWeek: [], upcoming: [] };
    const lookup = dataManager.buildClientLookup(clients);
    const ordersByCode = new Map();

    (orders || []).forEach(o => {
        const amt = parseFloat(o && o.amount) || 0;
        if (amt <= 0) return;
        const c = dataManager.resolveClientForOrder(o, lookup);
        if (!c || !c.code) return;
        const code = String(c.code).trim();
        if (!ordersByCode.has(code)) ordersByCode.set(code, []);
        ordersByCode.get(code).push(o);
    });

    const today = getTodayLocalDate();
    const active = [];

    (clients || []).forEach(c => {
        if (!c || !c.code) return;
        if (typeof window.isPlaceholderClient === 'function' && window.isPlaceholderClient(c)) return;
        if (typeof window.isInactiveClient === 'function' && window.isInactiveClient(c)) return;
        const code = String(c.code).trim();
        const cOrders = ordersByCode.get(code) || [];
        if (cOrders.length === 0) return;

        const heat = computeClientHeatCalendar(cOrders, today);
        if (!heat || heat.daysSinceLastOrder > 548) return; // ignorar clientes inactivos > 18 meses

        active.push({
            code,
            name: c.name || 'Sin nombre',
            province: c.province || '',
            location: c.location || '',
            phone: c.phone || c.phone2 || '',
            hasNotes: Boolean(c.notes && String(c.notes).trim().length > 0),
            lastOrderDate: heat.lastOrderDate,
            lastAmount: heat.avgAmount || 0,
            orderCount: heat.orderCount,
            daysSince: heat.daysSinceLastOrder,
            daysUntil: heat.daysUntil,
            dueStatus: heat.dueStatus,
            isOffSeason: heat.isOffSeason,
            mode: heat.mode,
            totalYears: heat.totalYears,
            statusBadge: heat.statusBadge,
            monthLevels: heat.monthLevels,
            currentMonth: heat.currentMonth,
            windows: heat.windows,
            activeWindow: heat.activeWindow
        });
    });

    const overdue = active
        .filter(x => x.dueStatus === 'overdue')
        .sort((a, b) => a.daysUntil - b.daysUntil); // más atrasados primero
    const thisWeek = active
        .filter(x => x.dueStatus === 'week')
        .sort((a, b) => a.daysUntil - b.daysUntil);
    const upcoming = active
        .filter(x => x.dueStatus === 'ok')
        .sort((a, b) => a.daysUntil - b.daysUntil);

    return { all: [...overdue, ...thisWeek, ...upcoming], overdue, thisWeek, upcoming };
};
