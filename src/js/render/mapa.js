/**
 * Lógica del Mapa Interactivo y Optimización de Rutas
 */

window.currentLeafletMap = null;
window.userLocationMarker = null;
window._mapClusterGroup = null;
window._mapMarkerItems = [];
window._mapStatusFilter = window._mapStatusFilter || 'all';

let _mapInitGen = 0;
let _mapAutoLocateTimer = null;
let _mapSearchOpenTimer = null;
let _mapToastTimer = null;
let _mapTileOfflineWarned = false;

function _parseMapValidCoords(lat, lng) {
    if (typeof window.parseValidCoords === 'function') {
        return window.parseValidCoords(lat, lng);
    }
    const sLat = String(lat ?? '').trim().replace(',', '.');
    const sLng = String(lng ?? '').trim().replace(',', '.');
    if (!sLat || !sLng) return null;
    const nLat = parseFloat(sLat);
    const nLng = parseFloat(sLng);
    if (!Number.isFinite(nLat) || !Number.isFinite(nLng)) return null;
    if (nLat < -90 || nLat > 90 || nLng < -180 || nLng > 180) return null;
    if (nLat === 0 && nLng === 0) return null;
    return { lat: nLat, lng: nLng };
}

function _hashJitterOffset(seedStr, occurrenceIdx) {
    const s = `${seedStr}#${occurrenceIdx}`;
    let h1 = 2166136261;
    let h2 = 0x811c9dc5;
    for (let i = 0; i < s.length; i++) {
        const ch = s.charCodeAt(i);
        h1 ^= ch;
        h1 = Math.imul(h1, 16777619);
        h2 ^= (ch + i * 31);
        h2 = Math.imul(h2, 16777619);
    }
    const dLat = (((h1 >>> 0) % 1000) / 1000 - 0.5) * 0.00018;
    const dLng = (((h2 >>> 0) % 1000) / 1000 - 0.5) * 0.00018;
    return { dLat, dLng };
}

function destroyLeafletMap() {
    _mapInitGen++;
    if (_mapAutoLocateTimer) {
        clearTimeout(_mapAutoLocateTimer);
        _mapAutoLocateTimer = null;
    }
    if (_mapSearchOpenTimer) {
        clearTimeout(_mapSearchOpenTimer);
        _mapSearchOpenTimer = null;
    }
    closeMapClusterSheet();
    if (window.currentLeafletMap) {
        try {
            window.currentLeafletMap.remove();
        } catch (err) {
            console.warn('Error al limpiar mapa previo:', err);
        }
        window.currentLeafletMap = null;
    }
    window.userLocationMarker = null;
    window._mapClusterGroup = null;
    window._activeClusterLayer = null;
    window._clusterSheetMarkers = [];
    window._mapMarkerItems = [];
}

function _escapeMapHtml(val) {
    if (typeof window.escapeHtml === 'function') return window.escapeHtml(val);
    return String(val ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

function _parseMapLocalDate(val) {
    if (!val) return null;
    if (val instanceof Date) {
        return Number.isNaN(val.getTime()) ? null : new Date(val.getFullYear(), val.getMonth(), val.getDate());
    }
    const raw = String(val).trim();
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

function _normMapSearch(str) {
    if (typeof window.normalizeTextKey === 'function') return window.normalizeTextKey(str);
    return String(str || '')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
        .trim();
}

async function renderMapa(isBack = false) {
    if (typeof updateHistoryState === 'function') updateHistoryState('mapa', isBack);
    const app = document.getElementById('app');
    const headerHtml = getCommonHeaderHtml('Mapa de Clientes');
    const activeFilter = window._mapStatusFilter || 'all';

    let contentHtml = '<main class="map-view-main">';

    // Buscador + filtros interactivos por color (leyenda siempre visible)
    contentHtml += `
        <div class="map-top-controls">
            <div class="pro-search-bar map-search-bar">
                <span class="material-icons-round pro-search-icon">search</span>
                <input type="text" id="mapSearchInput" class="pro-search-input" placeholder="Buscar tienda o localidad..." 
                       onkeydown="if(event.key==='Enter') searchLocation()" oninput="toggleMapClearBtn()">
                <div class="pro-search-actions">
                    <button type="button" id="clearMapSearchBtn" class="pro-search-clear-btn" style="display: none;" onclick="clearMapSearch()" title="Borrar búsqueda">
                        <span class="material-icons-round">close</span>
                    </button>
                    <button type="button" class="pro-search-mic-btn" onclick="window.toggleVoiceDictation('mapSearchInput', this, () => searchLocation())" title="Buscar localidad por voz">
                        <span class="material-icons-round">mic</span>
                    </button>
                </div>
            </div>

            <div class="map-filter-row" id="mapFilterRow">
                <button type="button" class="map-filter-chip is-all ${activeFilter === 'all' ? 'is-active' : ''}" data-map-filter="all" onclick="setMapStatusFilter('all')">
                    <span class="map-chip-count" id="mapCountAll">-</span>
                    <span class="map-chip-label">Todos</span>
                </button>
                <button type="button" class="map-filter-chip is-active-status ${activeFilter === 'active' ? 'is-active' : ''}" data-map-filter="active" onclick="setMapStatusFilter('active')">
                    <span class="map-chip-count" id="mapCountActive">-</span>
                    <span class="map-chip-label"><span class="legend-dot dot-active"></span>Al día</span>
                </button>
                <button type="button" class="map-filter-chip is-overdue ${activeFilter === 'overdue' ? 'is-active' : ''}" data-map-filter="overdue" onclick="setMapStatusFilter('overdue')">
                    <span class="map-chip-count" id="mapCountOverdue">-</span>
                    <span class="map-chip-label"><span class="legend-dot dot-inactive"></span>+45d</span>
                </button>
                <button type="button" class="map-filter-chip is-none ${activeFilter === 'none' ? 'is-active' : ''}" data-map-filter="none" onclick="setMapStatusFilter('none')">
                    <span class="map-chip-count" id="mapCountNone">-</span>
                    <span class="map-chip-label"><span class="legend-dot dot-no-orders"></span>Sin ped.</span>
                </button>
                <button type="button" class="map-filter-chip is-prospect ${activeFilter === 'prospect' ? 'is-active' : ''}" data-map-filter="prospect" onclick="setMapStatusFilter('prospect')">
                    <span class="map-chip-count" id="mapCountProspect">-</span>
                    <span class="map-chip-label"><span class="legend-dot dot-prospect"></span>Posibles</span>
                </button>
            </div>
        </div>
    `;

    // Lienzo del mapa limpio con controles flotantes esenciales
    contentHtml += `
        <div class="map-canvas-wrapper">
            <div id="map-container"></div>

            <div class="map-fabs">
                <!-- Clientes Cerca -->
                <button type="button" class="map-fab-btn map-fab-nearby" onclick="window.openNearbyRadarModal()" id="btnNearbyRadar" title="¿Quién tengo cerca ahora?">
                    <span class="material-icons-round">person_pin_circle</span>
                </button>

                <!-- Control de Zoom (+ / -) -->
                <div class="map-control-group">
                    <button type="button" class="map-control-btn" onclick="window.zoomIn()" title="Acercar mapa">
                        <span class="material-icons-round">add</span>
                    </button>
                    <div class="map-control-divider"></div>
                    <button type="button" class="map-control-btn" onclick="window.zoomOut()" title="Alejar mapa">
                        <span class="material-icons-round">remove</span>
                    </button>
                </div>

                <!-- Mi Ubicación GPS -->
                <button type="button" class="map-fab-btn map-fab-location" onclick="centerMapOnUser(true)" title="Centrar en mi ubicación actual">
                    <span class="material-icons-round">my_location</span>
                </button>
            </div>

            <!-- Selector rápido inferior al pulsar un grupo de tiendas -->
            <div id="mapClusterSheet" class="map-cluster-sheet" style="display: none;"></div>
        </div>
    `;

    contentHtml += '</main>';
    contentHtml += renderBottomNav('mapa');
    app.innerHTML = headerHtml + contentHtml; if(window.restoreScroll) window.restoreScroll();

    initLeafletMap();
    if (window.activeCurrentNav) window.activeCurrentNav('mapa');
}

async function initLeafletMap() {
    const container = document.getElementById('map-container');
    if (!container) return;

    if (typeof L === 'undefined') {
        container.innerHTML = '<div class="p-8 text-center text-slate-400">Error: Leaflet no cargado.</div>';
        return;
    }

    destroyLeafletMap();
    const myGen = _mapInitGen;
    _mapTileOfflineWarned = false;

    const map = L.map('map-container', { zoomControl: false }).setView([43.36, -5.85], 9);
    window.currentLeafletMap = map;
    window.userLocationMarker = null;
    window._mapMarkerItems = [];

    if (window.lastUserCoords) {
        updateUserMarker(window.lastUserCoords.lat, window.lastUserCoords.lng);
    }

    // Mapa base OpenStreetMap oficial (sin API key ni marcas de agua), suavizado por CSS
    const tileLayer = L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
        maxZoom: 19,
        attribution: '&copy; OpenStreetMap contributors'
    });
    tileLayer.on('tileerror', () => {
        if (_mapTileOfflineWarned || myGen !== _mapInitGen) return;
        _mapTileOfflineWarned = true;
        _mapToast('Sin conexión: algunos mapas pueden no cargarse');
    });
    tileLayer.addTo(map);

    try {
        if (window.injectClientModals) window.injectClientModals();
        if (window.injectPedidoModals) window.injectPedidoModals();

        const clients = await dataManager.getClients();
        if (myGen !== _mapInitGen || window.currentLeafletMap !== map) return;

        const orders = await dataManager.getOrders();
        if (myGen !== _mapInitGen || window.currentLeafletMap !== map) return;

        const prospects = (typeof dataManager.getProspects === 'function')
            ? await dataManager.getProspects()
            : [];
        if (myGen !== _mapInitGen || window.currentLeafletMap !== map) return;

        const now = new Date();
        const todayLocal = new Date(now.getFullYear(), now.getMonth(), now.getDate());
        const year = todayLocal.getFullYear();

        // Indexar pedidos del año actual por cliente (O(n+m))
        const ordersByCode = new Map();
        const ordersByNameNoCode = new Map();
        const ordersByNameAll = new Map();
        (Array.isArray(orders) ? orders : []).forEach(o => {
            if (!o) return;
            const orderYear = (o.year !== undefined && o.year !== null && o.year !== '')
                ? Number(o.year)
                : (typeof getYearFromDate === 'function' ? getYearFromDate(o.dateISO || o.date) : null);
            if (orderYear !== Number(year)) return;
            const oCode = (o.clientCode !== undefined && o.clientCode !== null) ? String(o.clientCode).trim() : '';
            const oName = _normMapSearch(o.shop || o["Cliente"] || '');
            if (oCode) {
                if (!ordersByCode.has(oCode)) ordersByCode.set(oCode, []);
                ordersByCode.get(oCode).push(o);
            } else if (oName) {
                if (!ordersByNameNoCode.has(oName)) ordersByNameNoCode.set(oName, []);
                ordersByNameNoCode.get(oName).push(o);
            }
            if (oName) {
                if (!ordersByNameAll.has(oName)) ordersByNameAll.set(oName, []);
                ordersByNameAll.get(oName).push(o);
            }
        });

        const markers = L.markerClusterGroup({
            spiderfyOnMaxZoom: false,
            showCoverageOnHover: false,
            zoomToBoundsOnClick: false,
            maxClusterRadius: 12,
            disableClusteringAtZoom: 13
        });
        window._mapClusterGroup = markers;
        window._activeClusterLayer = null;

        markers.on('clusterclick', function (a) {
            openMapClusterSheet(a.layer);
        });
        map.on('click', closeMapClusterSheet);
        map.on('zoomend', () => {
            closeMapClusterSheet();
            updateMapMarkerRadii();
        });

        const seenCoords = new Map();
        let countActive = 0;
        let countOverdue = 0;
        let countNone = 0;
        let countProspect = 0;

        (Array.isArray(clients) ? clients : []).forEach(c => {
            if (!c) return;
            const validCoords = _parseMapValidCoords(c.lat, c.lng);
            if (!validCoords) return;
            let { lat, lng } = validCoords;

            const coordKey = `${lat.toFixed(6)},${lng.toFixed(6)}`;
            if (seenCoords.has(coordKey)) {
                const count = seenCoords.get(coordKey);
                seenCoords.set(coordKey, count + 1);
                const offset = _hashJitterOffset(c.code || c.name || coordKey, count);
                lat += offset.dLat;
                lng += offset.dLng;
            } else {
                seenCoords.set(coordKey, 1);
            }

            const cCode = (c.code !== undefined && c.code !== null) ? String(c.code).trim() : '';
            const cName = _normMapSearch(c.name || '');
            let cOrders;
            if (cCode) {
                const byCode = ordersByCode.get(cCode) || [];
                const byName = cName ? (ordersByNameNoCode.get(cName) || []) : [];
                cOrders = byName.length > 0 ? byCode.concat(byName) : byCode;
            } else {
                cOrders = cName ? (ordersByNameAll.get(cName) || []) : [];
            }

            let daysAgo = null;
            let statusKey = 'none';
            let color = '#3b82f6';
            let statusBadgeHtml = '<span class="popup-status-pill is-none">Sin compras este año</span>';

            const validDates = cOrders
                .map(o => _parseMapLocalDate(o.dateISO || o.date))
                .filter(d => d && d <= todayLocal);

            if (validDates.length > 0) {
                const lastDate = new Date(Math.max(...validDates.map(d => d.getTime())));
                daysAgo = Math.max(0, Math.floor((todayLocal - lastDate) / (1000 * 60 * 60 * 24)));
                const daysText = daysAgo === 0 ? 'hoy' : `hace ${daysAgo}d`;
                if (daysAgo <= 45) {
                    statusKey = 'active';
                    color = '#16a34a';
                    countActive++;
                    statusBadgeHtml = `<span class="popup-status-pill is-active">Al día · ${daysText}</span>`;
                } else {
                    statusKey = 'overdue';
                    color = '#ef4444';
                    countOverdue++;
                    statusBadgeHtml = `<span class="popup-status-pill is-overdue">+45d · ${daysText}</span>`;
                }
            } else {
                countNone++;
            }

            const currentZoom = map.getZoom();
            const initialRadius = currentZoom <= 9 ? 7 : (currentZoom <= 11 ? 8 : 9.5);
            const marker = L.circleMarker([lat, lng], {
                radius: initialRadius,
                fillColor: color,
                color: '#ffffff',
                weight: 2.2,
                fillOpacity: 1
            });

            const codeStr = String(c.code || '');
            const codeJs = JSON.stringify(codeStr);
            const statusShort = statusKey === 'overdue'
                ? `+45d (${daysAgo}d)`
                : (statusKey === 'active' ? (daysAgo === 0 ? 'Hoy' : `${daysAgo}d`) : 'Sin ped.');
            marker._mapClientMeta = {
                code: codeStr,
                name: c.name || 'Cliente',
                location: c.location || '',
                status: statusKey,
                daysAgo,
                statusShort,
                lat,
                lng
            };
            const visitDateObj = _parseMapLocalDate(c.lastVisitDate);
            const visitTag = visitDateObj
                ? `<span class="popup-visit-pill"><span class="material-icons-round">visibility</span>${visitDateObj.toLocaleDateString('es-ES', { day: '2-digit', month: '2-digit' })}</span>`
                : '';
            const pinTag = (c.notes && String(c.notes).trim())
                ? '<span class="popup-pin-pill" title="Tiene nota fija"><span class="material-icons-round">push_pin</span>Nota</span>'
                : '';

            marker.bindPopup(`
                <div class="popup-card-wrap">
                    <h3 class="popup-title">${_escapeMapHtml(c.name || 'Cliente')}</h3>
                    <p class="popup-subtitle">${_escapeMapHtml(c.location || '')}</p>
                    <div class="popup-badges-row">
                        ${statusBadgeHtml}
                        ${visitTag}
                        ${pinTag}
                    </div>
                    <div class="popup-corp-grid app-corp-row">
                        ${window.renderCorpActionBtn({
                            type: 'maps',
                            onclick: `window.open('https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(validCoords.lat)},${encodeURIComponent(validCoords.lng)}', '_blank', 'noopener,noreferrer')`,
                            label: 'Cómo llegar',
                            compact: true,
                            stopPropagation: true
                        })}
                        ${window.renderCorpActionBtn({
                            type: 'detail',
                            onclick: `window.openClientDetailModal(${codeJs})`,
                            label: 'Ficha',
                            compact: true,
                            stopPropagation: true
                        })}
                        ${window.renderCorpActionBtn({
                            type: 'order',
                            onclick: `window.openNewOrderForClient(${codeJs})`,
                            label: 'Pedido',
                            compact: true,
                            stopPropagation: true
                        })}
                        ${window.renderCorpActionBtn({
                            type: 'visit',
                            onclick: `window.quickCheckInVisit(${codeJs})`,
                            label: 'Visitado',
                            compact: true,
                            stopPropagation: true
                        })}
                    </div>
                </div>
            `, { closeButton: false, minWidth: 232 });

            window._mapMarkerItems.push({
                marker,
                code: String(c.code || ''),
                status: statusKey,
                name: c.name || '',
                location: c.location || '',
                province: c.province || '',
                lat,
                lng
            });
        });

        // --- POSIBLES CLIENTES (chincheta morada con estrella, distinta del GPS amarillo y de clientes circulares) ---
        const prospectStatusLabels = {
            nuevo: 'Nuevo',
            visitado: 'Visitado',
            interesado: 'Interesado',
            descartado: 'Descartado'
        };
        const prospectPinIcon = L.divIcon({
            className: 'prospect-map-pin-icon',
            html: `<svg width="28" height="34" viewBox="0 0 28 34" fill="none" xmlns="http://www.w3.org/2000/svg" class="prospect-map-pin-svg">
                <path d="M14 1.5C7.1 1.5 1.5 7.1 1.5 14C1.5 22.8 14 32.5 14 32.5C14 32.5 26.5 22.8 26.5 14C26.5 7.1 20.9 1.5 14 1.5Z" fill="#9333ea" stroke="#ffffff" stroke-width="2.4" stroke-linejoin="round"/>
                <path d="M14 7.5L15.8 12.2L20.5 14L15.8 15.8L14 20.5L12.2 15.8L7.5 14L12.2 12.2L14 7.5Z" fill="#ffffff"/>
            </svg>`,
            iconSize: [28, 34],
            iconAnchor: [14, 32],
            popupAnchor: [0, -28]
        });

        (Array.isArray(prospects) ? prospects : []).forEach(p => {
            if (!p || p.status === 'descartado') return;
            const validCoords = _parseMapValidCoords(p.lat, p.lng);
            if (!validCoords) return;
            let { lat, lng } = validCoords;

            const coordKey = `${lat.toFixed(6)},${lng.toFixed(6)}`;
            if (seenCoords.has(coordKey)) {
                const count = seenCoords.get(coordKey);
                seenCoords.set(coordKey, count + 1);
                const offset = _hashJitterOffset('p:' + (p.id || p.name || coordKey), count);
                lat += offset.dLat;
                lng += offset.dLng;
            } else {
                seenCoords.set(coordKey, 1);
            }

            countProspect++;
            const pidStr = String(p.id || '');
            const pidJs = JSON.stringify(pidStr);
            const pStatus = String(p.status || 'nuevo').toLowerCase();
            const pStatusLabel = prospectStatusLabels[pStatus] || 'Nuevo';

            const marker = L.marker([lat, lng], {
                icon: prospectPinIcon,
                zIndexOffset: 250
            });

            marker._mapClientMeta = {
                code: '',
                isProspect: true,
                prospectId: pidStr,
                name: p.name || 'Posible cliente',
                location: p.location || '',
                status: 'prospect',
                prospectStatus: pStatus,
                prospectStatusLabel: pStatusLabel,
                daysAgo: null,
                statusShort: 'POSIBLE',
                lat,
                lng
            };

            const nextVisitObj = _parseMapLocalDate(p.nextVisitDate);
            const nextVisitTag = nextVisitObj
                ? `<span class="popup-prospect-visit-pill"><span class="material-icons-round">event</span>${nextVisitObj.toLocaleDateString('es-ES', { day: '2-digit', month: '2-digit' })}</span>`
                : '';
            const hasNote = (p.notes && String(p.notes).trim()) || (Array.isArray(p.notesHistory) && p.notesHistory.length > 0);
            const pinTag = hasNote
                ? '<span class="popup-pin-pill" title="Tiene notas"><span class="material-icons-round">push_pin</span>Nota</span>'
                : '';

            marker.bindPopup(`
                <div class="popup-card-wrap">
                    <h3 class="popup-title">${_escapeMapHtml(p.name || 'Posible cliente')}</h3>
                    <p class="popup-subtitle">${_escapeMapHtml(p.location || p.province || '')}</p>
                    <div class="popup-badges-row">
                        <span class="popup-status-pill is-prospect">POSIBLE</span>
                        <span class="popup-prospect-state-pill">${_escapeMapHtml(pStatusLabel)}</span>
                        ${nextVisitTag}
                        ${pinTag}
                    </div>
                    <div class="popup-corp-grid app-corp-row" style="grid-template-columns: repeat(2, minmax(0, 1fr));">
                        ${window.renderCorpActionBtn({
                            type: 'maps',
                            onclick: `window.open('https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(validCoords.lat)},${encodeURIComponent(validCoords.lng)}', '_blank', 'noopener,noreferrer')`,
                            label: 'Cómo llegar',
                            compact: true,
                            stopPropagation: true
                        })}
                        ${window.renderCorpActionBtn({
                            type: 'detail',
                            onclick: `if(typeof window.openProspectDetailModal==='function') window.openProspectDetailModal(${pidJs})`,
                            label: 'Ficha',
                            compact: true,
                            stopPropagation: true
                        })}
                    </div>
                </div>
            `, { closeButton: false, minWidth: 218 });

            window._mapMarkerItems.push({
                marker,
                code: '',
                isProspect: true,
                prospectId: pidStr,
                status: 'prospect',
                name: p.name || '',
                location: p.location || '',
                province: p.province || p.region || '',
                lat,
                lng
            });
        });

        const totalMarkers = window._mapMarkerItems.length;
        const setTxt = (id, val) => { const el = document.getElementById(id); if (el) el.textContent = String(val); };
        setTxt('mapCountAll', totalMarkers);
        setTxt('mapCountActive', countActive);
        setTxt('mapCountOverdue', countOverdue);
        setTxt('mapCountNone', countNone);
        setTxt('mapCountProspect', countProspect);

        map.addLayer(markers);
        applyMapStatusFilter();

        // Auto-localizar al inicio
        _mapAutoLocateTimer = setTimeout(() => {
            _mapAutoLocateTimer = null;
            if (myGen !== _mapInitGen || window.currentLeafletMap !== map) return;
            centerMapOnUser(false);
        }, 500);

    } catch (e) {
        console.error("Error en mapa", e);
        if (myGen !== _mapInitGen) return;
        const errOverlay = document.createElement('div');
        errOverlay.className = 'p-6 text-center';
        errOverlay.style.cssText = 'position:absolute;inset:0;z-index:500;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:10px;background:rgba(15,23,42,0.72);color:#fff;padding:24px;';
        errOverlay.innerHTML = `
            <span class="material-icons-round" style="font-size:36px;color:#fca5a5;">error_outline</span>
            <div style="font-weight:700;font-size:15px;">Error al cargar los puntos del mapa</div>
            <div style="font-size:13px;opacity:0.9;">${_escapeMapHtml((e && e.message) || 'Reintenta en unos segundos.')}</div>
            <button type="button" onclick="initLeafletMap()" style="min-height:44px;padding:0 18px;border-radius:12px;border:none;background:#0284c7;color:#fff;font-weight:700;cursor:pointer;">Reintentar</button>
        `;
        const cEl = document.getElementById('map-container');
        if (cEl) cEl.appendChild(errOverlay);
    }
}

function applyMapStatusFilter() {
    const markers = window._mapClusterGroup;
    if (!markers) return;
    const mode = window._mapStatusFilter || 'all';
    markers.clearLayers();
    const toAdd = [];
    window._mapMarkerItems.forEach(item => {
        if (mode === 'all' || item.status === mode) {
            toAdd.push(item.marker);
        }
    });
    if (toAdd.length > 0) markers.addLayers(toAdd);
}

function setMapStatusFilter(mode) {
    window._mapStatusFilter = mode || 'all';
    document.querySelectorAll('#mapFilterRow .map-filter-chip').forEach(btn => {
        btn.classList.toggle('is-active', btn.getAttribute('data-map-filter') === window._mapStatusFilter);
    });
    closeMapClusterSheet();
    applyMapStatusFilter();
}

function updateMapMarkerRadii() {
    const map = window.currentLeafletMap;
    if (!map || !Array.isArray(window._mapMarkerItems)) return;
    const z = map.getZoom();
    const r = z <= 9 ? 7 : (z <= 11 ? 8 : 9.5);
    window._mapMarkerItems.forEach(item => {
        if (item.marker && typeof item.marker.setRadius === 'function') {
            item.marker.setRadius(r);
        }
    });
}

function openMapClusterSheet(clusterLayer) {
    const sheet = document.getElementById('mapClusterSheet');
    if (!sheet || !clusterLayer) return;

    window._activeClusterLayer = clusterLayer;
    const childMarkers = clusterLayer.getAllChildMarkers ? clusterLayer.getAllChildMarkers() : [];
    const items = childMarkers
        .map((m, idx) => ({ marker: m, meta: m._mapClientMeta, idx }))
        .filter(x => Boolean(x.meta));

    const rank = { overdue: 0, active: 1, none: 2, prospect: 3 };
    items.sort((a, b) => {
        const ra = rank[a.meta.status] ?? 4;
        const rb = rank[b.meta.status] ?? 4;
        if (ra !== rb) return ra - rb;
        if (a.meta.status === 'overdue' && b.meta.status === 'overdue') {
            return (b.meta.daysAgo || 0) - (a.meta.daysAgo || 0);
        }
        return String(a.meta.name).localeCompare(String(b.meta.name));
    });

    window._clusterSheetMarkers = items.map(x => x.marker);

    sheet.innerHTML = `
        <div class="map-cluster-sheet-head">
            <div class="map-cluster-sheet-title-wrap">
                <span class="map-cluster-sheet-count">${items.length}</span>
                <span class="map-cluster-sheet-title">puntos en esta zona</span>
            </div>
            <div class="map-cluster-sheet-actions">
                <button type="button" class="map-cluster-zoom-btn" onclick="window.focusMapClusterBounds()">
                    <span class="material-icons-round">zoom_in</span>
                    <span>Acercar</span>
                </button>
                <button type="button" class="map-cluster-close-btn" onclick="window.closeMapClusterSheet()" title="Cerrar">
                    <span class="material-icons-round">close</span>
                </button>
            </div>
        </div>
        <div class="map-cluster-sheet-list">
            ${items.map((item, i) => {
                const m = item.meta;
                const dotClass = m.status === 'prospect'
                    ? 'is-prospect'
                    : (m.status === 'overdue' ? 'is-overdue' : (m.status === 'active' ? 'is-active' : 'is-none'));
                const fichaBtn = m.isProspect
                    ? `<button type="button" class="map-cluster-ficha-btn is-prospect"
                               data-prospect-id="${_escapeMapHtml(m.prospectId)}"
                               onclick="event.stopPropagation(); window.closeMapClusterSheet(); if(typeof window.openProspectDetailModal==='function') window.openProspectDetailModal(this.dataset.prospectId)"
                               title="Abrir ficha">
                           Ficha
                       </button>`
                    : `<button type="button" class="map-cluster-ficha-btn"
                               data-client-code="${_escapeMapHtml(m.code)}"
                               onclick="event.stopPropagation(); window.closeMapClusterSheet(); window.openClientDetailModal(this.dataset.clientCode)"
                               title="Abrir ficha">
                           Ficha
                       </button>`;
                return `
                    <div class="map-cluster-item" onclick="window.selectMapClusterClient(${i})">
                        <span class="map-cluster-dot ${dotClass}"></span>
                        <div class="map-cluster-item-info">
                            <div class="map-cluster-item-name">${_escapeMapHtml(m.name)}</div>
                            ${m.location ? `<div class="map-cluster-item-loc">${_escapeMapHtml(m.location)}</div>` : ''}
                        </div>
                        <span class="map-cluster-item-badge ${dotClass}">${_escapeMapHtml(m.statusShort)}</span>
                        ${fichaBtn}
                    </div>
                `;
            }).join('')}
        </div>
    `;

    sheet.style.display = 'flex';
}

function closeMapClusterSheet() {
    const sheet = document.getElementById('mapClusterSheet');
    if (sheet) sheet.style.display = 'none';
}

function focusMapClusterBounds() {
    const map = window.currentLeafletMap;
    const layer = window._activeClusterLayer;
    closeMapClusterSheet();
    if (map && layer && typeof layer.getBounds === 'function') {
        map.fitBounds(layer.getBounds(), {
            padding: [50, 50],
            maxZoom: 17,
            animate: true,
            duration: 0.55
        });
    }
}

function selectMapClusterClient(index) {
    const markerList = window._clusterSheetMarkers || [];
    const marker = markerList[index];
    const clusterGroup = window._mapClusterGroup;
    closeMapClusterSheet();
    if (!marker) return;
    if (clusterGroup && typeof clusterGroup.zoomToShowLayer === 'function') {
        clusterGroup.zoomToShowLayer(marker, () => {
            marker.openPopup();
        });
    } else if (window.currentLeafletMap && marker._mapClientMeta) {
        window.currentLeafletMap.flyTo([marker._mapClientMeta.lat, marker._mapClientMeta.lng], 16, { animate: true, duration: 0.5 });
        marker.openPopup();
    }
}

/**
 * Crea o mueve el marcador de ubicación del usuario.
 * @param {number} lat 
 * @param {number} lng 
 */
function updateUserMarker(lat, lng) {
    if (!window.currentLeafletMap) return;
    window.lastUserCoords = { lat, lng };

    const goldPulseIcon = L.divIcon({
        className: 'user-location-marker',
        html: `
            <div style="position: relative; width: 18px; height: 18px;">
                <div style="position: absolute; width: 100%; height: 100%; background: #fbbf24; border: 2.5px solid white; border-radius: 50%; box-shadow: 0 2px 10px rgba(0,0,0,0.35); z-index: 2;"></div>
                <div style="position: absolute; width: 100%; height: 100%; background: #fbbf24; border-radius: 50%; opacity: 0.65; animation: goldPulse 2s infinite ease-out; z-index: 1;"></div>
            </div>
        `,
        iconSize: [20, 20],
        iconAnchor: [10, 10]
    });

    if (window.userLocationMarker && window.currentLeafletMap.hasLayer(window.userLocationMarker)) {
        window.userLocationMarker.setLatLng([lat, lng]);
    } else {
        window.userLocationMarker = L.marker([lat, lng], { 
            icon: goldPulseIcon,
            zIndexOffset: 1000 // Siempre por encima
        }).addTo(window.currentLeafletMap);
    }
}

function toggleMapClearBtn() {
    toggleClearSearch('mapSearchInput', 'clearMapSearchBtn');
}

async function searchLocation() {
    const input = document.getElementById('mapSearchInput');
    const query = (input ? input.value : '').trim();
    if (!query) return;
    
    // Ocultar teclado en móviles
    if (input) input.blur();

    // 1. Buscar primero en clientes locales (tienda, población o provincia, ignorando tildes)
    const normQ = _normMapSearch(query);
    if (normQ && Array.isArray(window._mapMarkerItems) && window._mapMarkerItems.length > 0 && window.currentLeafletMap) {
        const localMatches = window._mapMarkerItems.filter(item => {
            const hay = _normMapSearch(`${item.name} ${item.location} ${item.province}`);
            return hay.includes(normQ);
        });

        if (localMatches.length === 1) {
            const m = localMatches[0];
            if (window._mapStatusFilter !== 'all' && m.status !== window._mapStatusFilter) {
                setMapStatusFilter('all');
            }
            window.currentLeafletMap.flyTo([m.lat, m.lng], 16, { animate: true, duration: 0.7 });
            if (_mapSearchOpenTimer) clearTimeout(_mapSearchOpenTimer);
            const activeGen = _mapInitGen;
            _mapSearchOpenTimer = setTimeout(() => {
                _mapSearchOpenTimer = null;
                if (activeGen !== _mapInitGen || !window.currentLeafletMap) return;
                if (window._mapClusterGroup && typeof window._mapClusterGroup.zoomToShowLayer === 'function') {
                    window._mapClusterGroup.zoomToShowLayer(m.marker, () => m.marker.openPopup());
                } else {
                    m.marker.openPopup();
                }
            }, 450);
            _mapToast(`📍 ${m.name}`);
            return;
        }

        if (localMatches.length > 1) {
            if (window._mapStatusFilter !== 'all') {
                const anyInFilter = localMatches.some(m => m.status === window._mapStatusFilter);
                if (!anyInFilter) setMapStatusFilter('all');
            }
            const bounds = L.latLngBounds(localMatches.map(m => [m.lat, m.lng]));
            window.currentLeafletMap.fitBounds(bounds, {
                padding: [45, 45],
                maxZoom: 15,
                animate: true,
                duration: 0.7
            });
            _mapToast(`📍 Mostrando ${localMatches.length} resultados en "${query.toUpperCase()}"`);
            return;
        }
    }

    // 2. Respaldo online con Nominatim si no hay coincidencias locales
    const controller = typeof AbortController === 'function' ? new AbortController() : null;
    const timeoutId = controller ? setTimeout(() => controller.abort(), 8000) : null;
    try {
        const res = await fetch(
            `https://nominatim.openstreetmap.org/search?format=json&q=${encodeURIComponent(query)}`,
            controller ? { signal: controller.signal } : undefined
        );
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = await res.json();
        if (Array.isArray(data) && data.length > 0 && window.currentLeafletMap) {
            const coords = _parseMapValidCoords(data[0].lat, data[0].lon);
            if (coords) {
                window.currentLeafletMap.flyTo([coords.lat, coords.lng], 14);
            } else {
                alert("Ubicación sin coordenadas válidas");
            }
        } else {
            alert("No se encontró la ubicación");
        }
    } catch (e) {
        if (e && e.name === 'AbortError') {
            alert("La búsqueda tardó demasiado. Comprueba tu conexión.");
        } else {
            alert("Error en el buscador (sin conexión)");
        }
    } finally {
        if (timeoutId) clearTimeout(timeoutId);
    }
}

function clearMapSearch() {
    clearSearchField('mapSearchInput', 'clearMapSearchBtn');
}

function centerMapOnUser(doFly = true) {
    if (!navigator.geolocation) return alert("GPS no disponible");

    if (doFly && window.lastUserCoords && window.currentLeafletMap) {
        updateUserMarker(window.lastUserCoords.lat, window.lastUserCoords.lng);
        window.currentLeafletMap.flyTo([window.lastUserCoords.lat, window.lastUserCoords.lng], 15);
    }

    const onPosSuccess = (p) => {
        const { latitude, longitude } = p.coords;
        updateUserMarker(latitude, longitude);
        if (doFly && window.currentLeafletMap) {
            window.currentLeafletMap.flyTo([latitude, longitude], 15);
        }
    };

    navigator.geolocation.getCurrentPosition(
        onPosSuccess,
        () => {
            // Fallback sin alta precisión (más rápido en interiores / redes móviles)
            navigator.geolocation.getCurrentPosition(
                onPosSuccess,
                (err) => {
                    console.warn("Geolocation error:", err);
                    if (doFly && !window.lastUserCoords) {
                        alert("No se pudo obtener la ubicación actual. Comprueba que el GPS esté activado.");
                    }
                },
                { enableHighAccuracy: false, timeout: 10000, maximumAge: 300000 }
            );
        },
        { enableHighAccuracy: true, timeout: 6000, maximumAge: 30000 }
    );
}

function _mapToast(message) {
    let toast = document.querySelector('.map-toast');
    if (!toast) {
        toast = document.createElement('div');
        toast.className = 'map-toast';
        document.body.appendChild(toast);
    }
    toast.textContent = message;
    toast.classList.add('show');
    if (_mapToastTimer) clearTimeout(_mapToastTimer);
    _mapToastTimer = setTimeout(() => {
        _mapToastTimer = null;
        toast.classList.remove('show');
    }, 3000);
}

function zoomIn() {
    if (window.currentLeafletMap) window.currentLeafletMap.zoomIn();
}

function zoomOut() {
    if (window.currentLeafletMap) window.currentLeafletMap.zoomOut();
}

// Globales
window.renderMapa = renderMapa;
window.initLeafletMap = initLeafletMap;
window.destroyLeafletMap = destroyLeafletMap;
window.searchLocation = searchLocation;
window.clearMapSearch = clearMapSearch;
window.toggleMapClearBtn = toggleMapClearBtn;
window.centerMapOnUser = centerMapOnUser;
window.setMapStatusFilter = setMapStatusFilter;
window.closeMapClusterSheet = closeMapClusterSheet;
window.focusMapClusterBounds = focusMapClusterBounds;
window.selectMapClusterClient = selectMapClusterClient;
window.zoomIn = zoomIn;
window.zoomOut = zoomOut;
window.showMapToast = _mapToast;


