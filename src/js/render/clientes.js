/**
 * Lógica de gestión de Clientes
 */

const CLIENTS_PAGE_SIZE = 60;
let _clientsVisibleLimit = CLIENTS_PAGE_SIZE;
let _allClientesCache = [];
let _allClientesLocTotals = {};
let _selectedClientRegion = '';

function getClientScriptUrl() {
    return localStorage.getItem('apps_script_url') || (typeof DEFAULT_SCRIPT_URL !== 'undefined' ? DEFAULT_SCRIPT_URL : (typeof GOOGLE_SCRIPT_URL !== 'undefined' ? GOOGLE_SCRIPT_URL : ''));
}

function escapeClientHtml(value) {
    if (typeof window.escapeHtml === 'function') return window.escapeHtml(value);
    return String(value ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

function _jsClientArg(val) {
    return escapeClientHtml(JSON.stringify(String(val ?? '')));
}

function refreshOriginViewAfterClientChange() {
    const view = window.currentView;
    if (view === 'dash' && typeof window.renderDash === 'function') return window.renderDash(true);
    if (view === 'mapa' && typeof window.renderMapa === 'function') return window.renderMapa(true);
    if (view === 'alertas' && typeof window.renderAlertas === 'function') return window.renderAlertas(true);
    if (view === 'ideas' && typeof window.renderIdeas === 'function') return window.renderIdeas(true);
    if (view === 'pedidos' && typeof window.renderPedidos === 'function') return window.renderPedidos(true);
    if (view === 'posibles' && typeof window.renderPosibles === 'function') return window.renderPosibles(true);
    if (view === 'clientes' || !view) return renderClientes(true);
}

function renderClientesTabBar(activeTab = 'clientes', prospectCount = null) {
    const isClientes = activeTab === 'clientes';
    const isPosibles = activeTab === 'posibles';
    const hasCount = typeof prospectCount === 'number' && Number.isFinite(prospectCount) && prospectCount >= 0;
    const badgeHtml = hasCount
        ? `<span class="clients-seg-badge">${Math.floor(prospectCount)}</span>`
        : '';

    return `
        <div class="clients-seg-tabs" role="tablist" aria-label="Tipo de clientes">
            <button type="button" role="tab" aria-selected="${isClientes ? 'true' : 'false'}" class="clients-seg-btn ${isClientes ? 'is-active' : ''}" onclick="renderClientes()">
                <span class="material-icons-round">groups</span>
                <span>Clientes</span>
            </button>
            <button type="button" role="tab" aria-selected="${isPosibles ? 'true' : 'false'}" class="clients-seg-btn ${isPosibles ? 'is-active' : ''}" onclick="if(typeof renderPosibles==='function') renderPosibles()">
                <span class="material-icons-round">person_search</span>
                <span>Posibles</span>
                ${badgeHtml}
            </button>
        </div>
    `;
}

async function renderClientes(isBack = false) {
    window._pendingProspectConversion = null;
    if (!isBack) {
        _clientsVisibleLimit = CLIENTS_PAGE_SIZE;
        _selectedClientRegion = '';
    }
    if (typeof updateHistoryState === 'function') updateHistoryState('clientes', isBack);
    const app = document.getElementById('app');
    const cleanupBtnHtml = `
        <button type="button" class="totales-diag-header-btn" onclick="openClientCleanupModal()" aria-label="Abrir Limpieza de cartera">
            <span class="material-icons-round">cleaning_services</span>
            <span>Limpieza</span>
        </button>
    `;
    const headerHtml = getCommonHeaderHtml('Clientes', { extraAction: cleanupBtnHtml });

    const pendingOps = await dataManager.getPendingClientOps();
    const pendingCount = Array.isArray(pendingOps) ? pendingOps.length : 0;

    let prospectCount = 0;
    try {
        if (typeof dataManager.getProspects === 'function') {
            const prospects = await dataManager.getProspects();
            prospectCount = Array.isArray(prospects) ? prospects.length : 0;
        }
    } catch (e) {
        prospectCount = 0;
    }

    let contentHtml = '<main style="padding: 1rem 1.25rem; padding-bottom: 100px;" class="view-enter">';
    contentHtml += renderClientesTabBar('clientes', prospectCount);

    // Panel Superior Unificado de Gestión de Clientes
    contentHtml += `
        <div class="pro-clients-toolbar">
            <div class="pro-toolbar-primary-grid">
                <button type="button" class="pro-btn-new-client" onclick="openNewClientModal()">
                    <span class="material-icons-round">person_add</span>
                    <span>Nuevo Cliente</span>
                </button>
                <button type="button" class="pro-btn-nearby-gps" onclick="window.openNearbyRadarModal()">
                    <span class="material-icons-round">my_location</span>
                    <span>Clientes Cerca</span>
                </button>
            </div>

            <div class="pro-toolbar-zones-row" role="group" aria-label="Filtrar por zona">
                <button type="button" class="pro-zone-btn ${_selectedClientRegion === 'ASTURIAS' ? 'is-active' : ''}" data-region="ASTURIAS" onclick="toggleClientRegionFilter('ASTURIAS')">Asturias</button>
                <button type="button" class="pro-zone-btn ${_selectedClientRegion === 'CANTABRIA' ? 'is-active' : ''}" data-region="CANTABRIA" onclick="toggleClientRegionFilter('CANTABRIA')">Cantabria</button>
                <button type="button" class="pro-zone-btn ${_selectedClientRegion === 'LEON' ? 'is-active' : ''}" data-region="LEON" onclick="toggleClientRegionFilter('LEON')">León</button>
                <button type="button" class="pro-zone-btn ${_selectedClientRegion === 'GALICIA' ? 'is-active' : ''}" data-region="GALICIA" onclick="toggleClientRegionFilter('GALICIA')">Galicia</button>
            </div>

            ${pendingCount > 0 ? `
            <div id="pendingSyncBanner" class="pro-pending-banner">
                <div class="pro-pending-info">
                    <span class="material-icons-round">cloud_off</span>
                    <span>${pendingCount} ${pendingCount === 1 ? 'cambio pendiente' : 'cambios pendientes'} de subir a Drive</span>
                </div>
                <button type="button" onclick="handleFlushPendingClients(this)" class="pro-pending-btn">
                    <span class="material-icons-round" style="font-size: 14px;">sync</span>
                    <span>Subir ahora</span>
                </button>
            </div>
            ` : ''}
        </div>

        <div class="pro-search-bar mb-4">
            <span class="material-icons-round pro-search-icon">search</span>
            <input type="text" id="clientSearchInput" 
                   class="pro-search-input"
                   placeholder="Buscar por nombre, código o población..." 
                   oninput="filterClients(this.value)" 
                   onkeydown="if(event.key==='Enter') this.blur()">
            <div class="pro-search-actions">
                <button type="button" id="clearSearchBtn" class="pro-search-clear-btn" 
                        style="display: none;" 
                        onclick="clearClientSearch()"
                        title="Borrar búsqueda">
                    <span class="material-icons-round">close</span>
                </button>
                <button type="button" class="pro-search-mic-btn" 
                        onclick="window.toggleVoiceDictation('clientSearchInput', this)"
                        title="Buscar por voz">
                    <span class="material-icons-round">mic</span>
                </button>
            </div>
        </div>
    `;

    const clients = await dataManager.getClients();
    clients.sort((a, b) => {
        const lA = (a && a.location) ? String(a.location).trim() : '';
        const lB = (b && b.location) ? String(b.location).trim() : '';
        const locCmp = lA.localeCompare(lB, 'es', { sensitivity: 'base' });
        if (locCmp !== 0) return locCmp;
        const nA = (a && a.name) ? String(a.name).trim() : '';
        const nB = (b && b.name) ? String(b.name).trim() : '';
        return nA.localeCompare(nB, 'es', { sensitivity: 'base' });
    });

    _allClientesLocTotals = {};
    _allClientesCache = clients.filter(Boolean).map(client => {
        const rawLoc = String(client.location || '').trim();
        const locKey = _normSearchStr(rawLoc) || '__sin_ubicacion__';
        const locLabel = rawLoc ? rawLoc.toUpperCase() : 'SIN UBICACIÓN';
        _allClientesLocTotals[locKey] = (_allClientesLocTotals[locKey] || 0) + 1;
        const searchKey = _normSearchStr(
            `${client.code || ''} ${client.name || ''} ${client.contact || ''} ${client.location || ''} ${client.province || ''} ${client.address || ''} ${client.nif || ''}`
        );
        return {
            client,
            locKey,
            locLabel,
            searchKey
        };
    });

    const { listHtml, loadMoreHtml } = buildClientesListHtml('');
    contentHtml += `<div id="clientsList" class="clients-list">${listHtml}</div>`;
    contentHtml += `<div id="clientsLoadMoreWrap">${loadMoreHtml}</div>`;

    injectClientModals();

    contentHtml += '</main>';
    contentHtml += renderBottomNav('clientes');
    app.innerHTML = headerHtml + contentHtml; if(window.restoreScroll) window.restoreScroll();
    if (typeof window.initClearableInputs === 'function') window.initClearableInputs(app);
    if (window.activeCurrentNav) window.activeCurrentNav('clientes');
}

function _matchesClientZoneFallback(client, regionTarget) {
    if (!regionTarget) return true;
    if (typeof window.matchesClientRegion === 'function') {
        return window.matchesClientRegion(client?.province, client?.location, regionTarget);
    }
    const prov = _normSearchStr(client?.province || '');
    const loc = _normSearchStr(client?.location || '');
    if (regionTarget === 'ASTURIAS') return prov.includes('astur') || loc.includes('astur');
    if (regionTarget === 'CANTABRIA') return prov.includes('cantabr') || loc.includes('cantabr');
    if (regionTarget === 'LEON') return prov.includes('leon') || prov.includes('palenc') || loc.includes('leon');
    if (regionTarget === 'GALICIA') return prov.includes('galic') || prov.includes('lugo') || prov.includes('corun') || prov.includes('ourens') || prov.includes('pontevedr');
    return true;
}

function toggleClientRegionFilter(region) {
    const next = (_selectedClientRegion === region) ? '' : String(region || '');
    _selectedClientRegion = next;
    document.querySelectorAll('.pro-zone-btn').forEach(btn => {
        btn.classList.toggle('is-active', btn.dataset.region === _selectedClientRegion);
    });
    const inputEl = document.getElementById('clientSearchInput');
    filterClients(inputEl ? inputEl.value : '');
}

function buildClientesListHtml(rawQuery = '') {
    if (!_allClientesCache || _allClientesCache.length === 0) {
        return {
            listHtml: '<div class="text-center p-8 text-secondary">No hay clientes registrados</div>',
            loadMoreHtml: ''
        };
    }

    const q = _normSearchStr(rawQuery);
    const isSearching = q.length > 0;
    const hasRegion = Boolean(_selectedClientRegion);
    const isFiltered = isSearching || hasRegion;

    const matched = isFiltered
        ? _allClientesCache.filter(item => {
            if (hasRegion && !_matchesClientZoneFallback(item.client, _selectedClientRegion)) return false;
            if (isSearching && !item.searchKey.includes(q)) return false;
            return true;
        })
        : _allClientesCache;

    if (matched.length === 0) {
        const emptyMsg = hasRegion && !isSearching
            ? 'No hay clientes registrados en esta zona'
            : 'No hay clientes que coincidan con tu búsqueda';
        return {
            listHtml: `<div class="text-center p-8 text-secondary">${emptyMsg}</div>`,
            loadMoreHtml: ''
        };
    }

    const visibleItems = isFiltered ? matched : matched.slice(0, _clientsVisibleLimit);
    const locGroups = [];
    const locGroupMap = new Map();
    visibleItems.forEach(item => {
        if (!locGroupMap.has(item.locKey)) {
            const group = {
                locKey: item.locKey,
                label: item.locLabel,
                items: []
            };
            locGroupMap.set(item.locKey, group);
            locGroups.push(group);
        }
        locGroupMap.get(item.locKey).items.push(item);
    });

    let listHtml = '';
    locGroups.forEach(group => {
        const totalInGroup = _allClientesLocTotals[group.locKey] || group.items.length;
        const countText = (isFiltered || group.items.length !== totalInGroup)
            ? `${group.items.length}/${totalInGroup}`
            : String(totalInGroup);

        listHtml += `
            <div class="pro-loc-group">
                <div class="pro-loc-divider">
                    <span class="pro-loc-divider-left">
                        <span class="material-icons-round">place</span>
                        <span>${escapeClientHtml(group.label)}</span>
                    </span>
                    <span class="pro-loc-divider-count" data-total-count="${totalInGroup}">${countText}</span>
                </div>
        `;

        group.items.forEach(({ client, searchKey }) => {
            const hasFixedNotes = Boolean(client.notes && String(client.notes).trim().length > 0);
            const codeAttr = escapeClientHtml(String(client.code || ''));
            const visitDateStr = client.lastVisitDate ? formatShortOrderDate(client.lastVisitDate) : '';
            const cStatus = typeof window.normalizeClientStatus === 'function' ? window.normalizeClientStatus(client.status) : 'activo';
            const isInactive = typeof window.isInactiveClient === 'function' && window.isInactiveClient(client);
            const statusPillHtml = isInactive
                ? (cStatus === 'jubilado'
                    ? '<span class="pro-meta-pill pro-meta-status-retired"><span class="material-icons-round">elderly</span>Jubilado</span>'
                    : '<span class="pro-meta-pill pro-meta-status-closed"><span class="material-icons-round">store_mall_directory</span>Cerrado</span>')
                : '';

            listHtml += `
                <div class="client-card pro-client-item ${isInactive ? 'is-inactive-client' : ''}" 
                     data-client-code="${codeAttr}"
                     data-search="${escapeClientHtml(searchKey)}"
                     onclick="openClientDetailModal(this.dataset.clientCode)">
                    <div class="pro-client-item-body">
                        <div class="pro-client-item-top">
                            <span class="pro-client-code-badge">${escapeClientHtml(client.code || '---')}</span>
                            <span class="pro-client-name">${escapeClientHtml(client.name || 'Sin Nombre')}</span>
                            ${hasFixedNotes ? '<span class="material-icons-round pro-client-note-pin" title="Tiene nota fija">push_pin</span>' : ''}
                        </div>
                        <div class="pro-client-meta-row">
                            ${statusPillHtml}
                            <span class="pro-meta-pill pro-meta-loc">
                                <span class="material-icons-round">place</span>
                                ${escapeClientHtml(client.location || 'Sin ubicación')}
                            </span>
                            ${client.contact ? `
                                <span class="pro-meta-pill pro-meta-contact">
                                    <span class="material-icons-round">person</span>
                                    ${escapeClientHtml(client.contact)}
                                </span>
                            ` : ''}
                            ${visitDateStr && visitDateStr !== '--/--/--' ? `
                                <span class="pro-meta-pill pro-meta-visit" title="Última visita registrada">
                                    <span class="material-icons-round">visibility</span>
                                    ${visitDateStr}
                                </span>
                            ` : ''}
                            ${client.pendingSync ? `
                                <span class="pro-meta-pill pro-meta-sync" title="Pendiente de subir a Drive">
                                    <span class="material-icons-round">cloud_queue</span>
                                    Pendiente
                                </span>
                            ` : ''}
                        </div>
                    </div>
                    <span class="material-icons-round pro-client-chevron">chevron_right</span>
                </div>
            `;
        });

        listHtml += '</div>';
    });

    const remaining = !isFiltered ? Math.max(0, matched.length - visibleItems.length) : 0;
    const loadMoreHtml = remaining > 0
        ? `
            <div style="padding: 12px 0 4px;">
                <button type="button" id="btnShowMoreClients" onclick="showMoreClients()" class="pro-btn-secondary-action" style="width: 100%; min-height: 46px; justify-content: center;">
                    <span class="material-icons-round">expand_more</span>
                    <span>Mostrar más clientes (${remaining} restantes)</span>
                </button>
            </div>
        `
        : '';

    return { listHtml, loadMoreHtml };
}

function showMoreClients() {
    _clientsVisibleLimit += CLIENTS_PAGE_SIZE;
    const inputEl = document.getElementById('clientSearchInput');
    filterClients(inputEl ? inputEl.value : '');
}

function _normSearchStr(str) {
    return String(str || '')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
        .trim();
}

function filterClients(query) {
    const inputEl = document.getElementById('clientSearchInput');
    const rawQuery = (query !== undefined && query !== null) ? query : (inputEl ? inputEl.value : '');
    toggleClearSearch('clientSearchInput', 'clearSearchBtn');

    const listEl = document.getElementById('clientsList');
    const loadMoreWrap = document.getElementById('clientsLoadMoreWrap');
    if (listEl) {
        const { listHtml, loadMoreHtml } = buildClientesListHtml(rawQuery);
        listEl.innerHTML = listHtml;
        if (loadMoreWrap) loadMoreWrap.innerHTML = loadMoreHtml;
    }
}

function clearClientSearch() {
    clearSearchField('clientSearchInput', 'clearSearchBtn', () => filterClients(''));
}

function _syncClientBodyScroll() {
    if (typeof window.syncModalBodyScroll === 'function') {
        window.syncModalBodyScroll();
        return;
    }
    const hasOpen = Boolean(document.querySelector('.modal-overlay.open, #navMenu.open'));
    document.body.classList.toggle('no-scroll', hasOpen);
    if (!hasOpen) document.body.style.overflow = '';
}

function _parseClientValidCoords(lat, lng) {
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

function _extractClientPrimaryPhone(raw) {
    if (typeof window.extractPrimaryPhone === 'function') {
        return window.extractPrimaryPhone(raw);
    }
    let s = String(raw ?? '').trim();
    if (!s) return '';
    s = s.split(/[\/,;|]|\s+y\s+/i)[0] || '';
    const hasLeadingPlus = s.trim().startsWith('+');
    const digits = s.replace(/\D/g, '');
    if (!digits) return '';
    return (hasLeadingPlus ? '+' : '') + digits;
}

function _parseClientLocalDate(dateValue) {
    if (!dateValue) return null;
    if (dateValue instanceof Date) {
        return Number.isNaN(dateValue.getTime()) ? null : new Date(dateValue.getFullYear(), dateValue.getMonth(), dateValue.getDate());
    }
    const raw = String(dateValue).trim();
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

function _getClientOrderTime(o) {
    if (!o) return 0;
    const d = _parseClientLocalDate(o.dateISO || o.date);
    if (d) return d.getTime();
    const y = parseInt(o.year, 10);
    if (Number.isFinite(y) && y > 0) return new Date(y, 0, 1).getTime();
    return 0;
}

function _getClientOrderYear(o) {
    if (!o) return null;
    const d = _parseClientLocalDate(o.dateISO || o.date);
    if (d) return d.getFullYear();
    const y = parseInt(o.year, 10);
    return (Number.isFinite(y) && y > 0) ? y : null;
}

function formatShortOrderDate(dateValue) {
    const d = _parseClientLocalDate(dateValue);
    if (!d) return '--/--/--';
    const day = String(d.getDate()).padStart(2, '0');
    const month = String(d.getMonth() + 1).padStart(2, '0');
    const year = String(d.getFullYear()).slice(-2);
    return `${day}/${month}/${year}`;
}

async function copyClientField(text, label, el) {
    const clean = String(text || '').trim();
    if (!clean) return;
    try {
        if (navigator.clipboard && navigator.clipboard.writeText) {
            await navigator.clipboard.writeText(clean);
        } else {
            const ta = document.createElement('textarea');
            ta.value = clean;
            ta.style.position = 'fixed';
            ta.style.opacity = '0';
            document.body.appendChild(ta);
            ta.select();
            document.execCommand('copy');
            document.body.removeChild(ta);
        }
        if (window.showToast) {
            window.showToast(`${label} copiado: ${clean}`);
        } else if (el) {
            el.classList.add('cd-copied-flash');
            setTimeout(() => el.classList.remove('cd-copied-flash'), 900);
        }
    } catch (e) {
        console.warn('No se pudo copiar al portapapeles:', e);
    }
}

function openClientMapsRoute(lat, lng, fallbackQuery) {
    const coords = _parseClientValidCoords(lat, lng);
    if (coords) {
        window.open(`https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(coords.lat)},${encodeURIComponent(coords.lng)}`, '_blank', 'noopener,noreferrer');
        return;
    }
    const q = String(fallbackQuery || '').trim();
    if (q) {
        window.open(`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(q)}`, '_blank', 'noopener,noreferrer');
    }
}

async function openClientDetailModal(clientCode) {
    injectClientModals();
    const client = await dataManager.getClientByCode(clientCode);
    if (!client) return alert('Cliente no encontrado');

    const modal = document.getElementById('clientDetailModal');
    const content = document.getElementById('modal-client-content');

    // Historial completo (desde siempre, ordenado del más reciente al más antiguo)
    const orders = await dataManager.getOrders();
    const clientOrders = orders
        .filter(o => dataManager.isOrderForClient(o, client))
        .sort((a, b) => _getClientOrderTime(b) - _getClientOrderTime(a));

    const currentYear = new Date().getFullYear();
    const currentYearOrders = clientOrders.filter(o => _getClientOrderYear(o) === currentYear);
    const currentYearOrdersCount = currentYearOrders.length;
    const currentYearTotalAmount = Math.round(
        currentYearOrders.reduce((sum, o) => sum + (parseFloat(o.amount) || 0), 0)
    ).toLocaleString('de-DE') + ' €';
    const allTimeTotalAmount = Math.round(
        clientOrders.reduce((sum, o) => sum + (parseFloat(o.amount) || 0), 0)
    ).toLocaleString('de-DE') + ' €';

    // Calendario de calor anual (fechas habituales aprendidas en los últimos años)
    const isTempPlaceholder = typeof window.isPlaceholderClient === 'function' && window.isPlaceholderClient(client);
    let cycleStripHtml = '';
    if (!isTempPlaceholder && clientOrders.length >= 2 && typeof window.computeClientHeatCalendar === 'function') {
        try {
            const heat = window.computeClientHeatCalendar(clientOrders);
            if (heat) {
                const stripTone = heat.dueStatus === 'overdue' ? 'is-overdue' : (heat.dueStatus === 'week' ? 'is-week' : '');
                const heatCellsHtml = heat.monthLevels.map((lvl, mIdx) => `
                    <span class="cd-heat-cell is-l${lvl}${mIdx === heat.currentMonth ? ' is-now' : ''}" title="${['Ene','Feb','Mar','Abr','May','Jun','Jul','Ago','Sep','Oct','Nov','Dic'][mIdx]}">
                        ${heat.monthLetters[mIdx]}
                    </span>
                `).join('');
                const windowsText = heat.windows && heat.windows.length > 0
                    ? `Fechas habituales: ${heat.windows.map(w => w.label).join(' · ')}`
                    : `Aprendiendo fechas habituales (${heat.totalYears} año${heat.totalYears === 1 ? '' : 's'} de datos)`;
                cycleStripHtml = `
                    <div class="cd-cycle-strip ${stripTone}">
                        <div class="cd-cycle-main">
                            <span class="material-icons-round">calendar_month</span>
                            <span><strong>${heat.statusBadge}</strong> · Últ. hace ${heat.daysSinceLastOrder}d</span>
                        </div>
                        <div class="cd-heat-grid" aria-label="Calendario de calor anual de compras">${heatCellsHtml}</div>
                        <div class="cd-heat-legend">
                            <span><i class="cd-hl-dot is-l0"></i>Poco prob.</span>
                            <span><i class="cd-hl-dot is-l1"></i>Probable</span>
                            <span><i class="cd-hl-dot is-l2"></i>Muy prob.</span>
                            <span><i class="cd-hl-dot is-l3"></i>Siempre</span>
                        </div>
                        <div class="cd-cycle-sub">${windowsText}</div>
                    </div>
                `;
            }
        } catch (err) {
            console.warn('No se pudo calcular el calendario de calor del cliente:', err);
        }
    }

    let historyHtml = '';
    if (clientOrders.length === 0) {
        historyHtml = '<p class="cd-empty-history">Sin pedidos registrados todavía</p>';
    } else {
        const renderOrderRow = (o) => {
            let statusLabel = 'ALMACÉN';
            let statusClass = 'status-almacen';
            if (o.facturadoTodo) {
                statusLabel = 'FACTURADO TODO';
                statusClass = 'status-todo';
            } else if (o.noTampo) {
                statusLabel = 'FACTURADO S/ TAMPO';
                statusClass = 'status-tampo';
            }

            const formattedAmount = Math.round(parseFloat(o.amount) || 0).toLocaleString('de-DE') + ' €';
            const formattedDate = formatShortOrderDate(o.dateISO || o.date);

            return `
                <div class="cd-history-row">
                    <div class="cd-history-left">
                        <span class="cd-history-date">${formattedDate}</span>
                        <span class="cd-history-sep">·</span>
                        <span class="cd-history-amount">${formattedAmount}</span>
                    </div>
                    <span class="history-badge cd-history-badge ${statusClass}">${statusLabel}</span>
                </div>
            `;
        };

        // Agrupar por año manteniendo el orden descendente (el año en curso va sin colorear)
        const yearGroups = [];
        clientOrders.forEach(o => {
            const yr = _getClientOrderYear(o) || 0;
            const lastGroup = yearGroups[yearGroups.length - 1];
            if (!lastGroup || lastGroup.year !== yr) {
                yearGroups.push({ year: yr, orders: [o], total: parseFloat(o.amount) || 0 });
            } else {
                lastGroup.orders.push(o);
                lastGroup.total += parseFloat(o.amount) || 0;
            }
        });

        historyHtml = yearGroups.map(group => {
            const rowsHtml = group.orders.map(renderOrderRow).join('');
            if (!group.year || group.year >= currentYear) {
                return rowsHtml;
            }
            const toneIdx = ((group.year % 6) + 6) % 6;
            const groupTotalStr = Math.round(group.total).toLocaleString('de-DE') + ' €';
            return `
                <div class="cd-history-year-block is-tone-${toneIdx}">
                    <div class="cd-history-year-header">
                        <span class="cd-history-year-label">${group.year}</span>
                        <span class="cd-history-year-meta">${group.orders.length} ped. · ${groupTotalStr}</span>
                    </div>
                    ${rowsHtml}
                </div>
            `;
        }).join('');
    }

    const codeJsAttr = _jsClientArg(client.code || '');
    const lastVisitFormatted = client.lastVisitDate ? formatShortOrderDate(client.lastVisitDate) : '';

    const cleanPhone1 = _extractClientPrimaryPhone(client.phone);
    const cleanPhone2 = _extractClientPrimaryPhone(client.phone2);
    const cleanWa1 = cleanPhone1.replace(/\D/g, '');
    const cleanWa2 = cleanPhone2.replace(/\D/g, '');
    const hasPhone1 = /\d{6,}/.test(cleanWa1);
    const hasPhone2 = /\d{6,}/.test(cleanWa2);
    const primaryCallPhone = hasPhone1 ? cleanPhone1 : (hasPhone2 ? cleanPhone2 : '');
    const primaryWaPhone = hasPhone1 ? cleanWa1 : (hasPhone2 ? cleanWa2 : '');
    const cleanEmail = (client.email || '').trim();

    const cleanCp = String(client.cp ?? client.CP ?? client.codigoPostal ?? '').trim();
    const cleanLocation = String(client.location || '').trim();
    const cleanProvince = String(client.province || '').trim();
    const locationWithCp = cleanLocation
        ? `${cleanLocation}${cleanCp ? ` (${cleanCp})` : ''}`
        : cleanCp;
    const locationText = [locationWithCp, cleanProvince].filter(Boolean).join(' · ') || '---';

    const mapsFallbackQuery = [client.address, cleanCp, cleanLocation, cleanProvince]
        .filter(Boolean)
        .join(', ');
    const validCoords = _parseClientValidCoords(client.lat, client.lng);
    const hasMapsTarget = Boolean(validCoords || mapsFallbackQuery);
    const rawLat = validCoords ? String(validCoords.lat) : '';
    const rawLng = validCoords ? String(validCoords.lng) : '';

    const savedNoteText = String(client.notes || '').trim();
    const hasSavedNotes = savedNoteText.length > 0;

    content.innerHTML = `
        <!-- CABECERA COMPACTA -->
        <div class="cd-header">
            <div class="cd-header-left">
                <div class="cd-client-code-row">
                    <div class="cd-client-code-top">${escapeClientHtml(client.code || '---')}</div>
                    ${(typeof window.isInactiveClient === 'function' && window.isInactiveClient(client))
                        ? (window.normalizeClientStatus(client.status) === 'jubilado'
                            ? '<span class="cd-status-chip is-retired">Jubilado</span>'
                            : '<span class="cd-status-chip is-closed">Cerrado</span>')
                        : ''}
                </div>
                <h2 class="cd-client-name">${escapeClientHtml(client.name || 'Sin Nombre')}</h2>
                <div class="cd-contact-person">${escapeClientHtml(client.contact || 'Sin persona de contacto')}</div>
                <div class="cd-contact-sub">Persona de contacto</div>
            </div>
            <div class="cd-header-right">
                <button type="button" class="cd-header-close-btn" onclick="closeClientDetailModal()" title="Cerrar ficha" aria-label="Cerrar ficha">
                    <span class="material-icons-round">close</span>
                </button>
            </div>
        </div>

        <!-- NOTA FIJA VISIBLE SIN SCROLL (SOLO SI HAY NOTA) -->
        <div id="clientPinnedNoteBar" class="cd-pinned-note-bar" style="${hasSavedNotes ? '' : 'display: none;'}">
            <div id="clientPinnedNoteRead" class="cd-pinned-note-read">
                <span class="material-icons-round cd-pinned-note-icon">push_pin</span>
                <div id="clientPinnedNoteText" class="cd-pinned-note-text">${escapeClientHtml(savedNoteText)}</div>
                <button type="button" class="cd-pinned-edit-btn" onclick="startEditClientQuickNotes()" title="Editar nota fija">
                    <span class="material-icons-round">edit</span>
                    <span>Editar</span>
                </button>
            </div>

            <div id="clientPinnedNoteEdit" class="cd-pinned-note-edit" style="display: none;">
                <textarea id="clientPinnedNotesInput" rows="3" class="cd-notes-textarea"
                          data-no-clear="true"
                          data-saved-notes="${escapeClientHtml(client.notes || '')}"
                          placeholder="Escribe o dicta la nota fija (déjalo vacío para borrarla)...">${escapeClientHtml(client.notes || '')}</textarea>
                <div class="cd-notes-toolbar">
                    <button type="button" class="cd-notes-mic-btn" onclick="window.toggleVoiceDictation('clientPinnedNotesInput', this, () => saveQuickClientNotes(${codeJsAttr}, true, 'top'))" title="Dictar nota por voz">
                        <span class="material-icons-round">mic</span>
                        <span>Dictar</span>
                    </button>
                    <button type="button" class="cd-notes-cancel-btn" onclick="cancelEditClientQuickNotes()">
                        Cancelar
                    </button>
                    <button type="button" class="cd-notes-save-btn" onclick="saveQuickClientNotes(${codeJsAttr}, false, 'top')">
                        Guardar
                    </button>
                </div>
            </div>
            <div id="pinnedNoteSavedStatus" class="pro-notes-saved-msg" style="display: none; margin-top: 4px;">✅ Nota fija guardada</div>
        </div>

        <!-- CUERPO SCROLLABLE -->
        <div class="cd-body">
            <!-- BLOQUE SUPERIOR: DATOS + BOTONES CORPORATIVOS -->
            <div class="cd-top-split">
                <div class="cd-info-list">
                    <div class="cd-info-item">
                        <span class="material-icons-round cd-info-icon">place</span>
                        <div class="cd-info-text">
                            <span class="cd-info-value">${escapeClientHtml(client.address || '---')}</span>
                            <span class="cd-info-label">Dirección</span>
                        </div>
                    </div>

                    <div class="cd-info-item">
                        <span class="material-icons-round cd-info-icon">map</span>
                        <div class="cd-info-text">
                            <span class="cd-info-value">${escapeClientHtml(locationText)}</span>
                            <span class="cd-info-label">Población</span>
                        </div>
                    </div>

                    <div class="cd-info-item">
                        <span class="material-icons-round cd-info-icon">badge</span>
                        <div class="cd-info-text">
                            <span class="cd-info-value">${escapeClientHtml(client.nif || '---')}</span>
                            <span class="cd-info-label">NIF</span>
                        </div>
                    </div>

                    <div class="cd-info-item">
                        <span class="material-icons-round cd-info-icon">call</span>
                        <div class="cd-info-text">
                            ${hasPhone1 && hasPhone2
                                ? `<div class="cd-phones-pair">
                                        <button type="button" class="cd-phone-pill is-primary cd-copyable" data-copy-val="${escapeClientHtml(cleanPhone1)}" onclick="copyClientField(this.dataset.copyVal, 'Teléfono 1', this)" title="Pulsa para copiar teléfono 1">
                                            <span class="cd-phone-pill-ic"><span class="material-icons-round">call</span><span class="cd-phone-num-badge">1</span></span>
                                            <span class="cd-phone-pill-val">${escapeClientHtml(client.phone)}</span>
                                        </button>
                                        <button type="button" class="cd-phone-pill is-secondary cd-copyable" data-copy-val="${escapeClientHtml(cleanPhone2)}" onclick="copyClientField(this.dataset.copyVal, 'Teléfono 2', this)" title="Pulsa para copiar teléfono 2">
                                            <span class="cd-phone-pill-ic"><span class="material-icons-round">call</span><span class="cd-phone-num-badge">2</span></span>
                                            <span class="cd-phone-pill-val">${escapeClientHtml(client.phone2)}</span>
                                        </button>
                                   </div>
                                   <span class="cd-info-label">Teléfonos (pulsa para copiar)</span>`
                                : `${hasPhone1
                                    ? `<button type="button" class="cd-info-value cd-copyable" data-copy-val="${escapeClientHtml(cleanPhone1)}" onclick="copyClientField(this.dataset.copyVal, 'Teléfono', this)" title="Pulsa para copiar">${escapeClientHtml(client.phone)}</button>`
                                    : (hasPhone2
                                        ? `<button type="button" class="cd-info-value cd-copyable" data-copy-val="${escapeClientHtml(cleanPhone2)}" onclick="copyClientField(this.dataset.copyVal, 'Teléfono', this)" title="Pulsa para copiar">${escapeClientHtml(client.phone2)}</button>`
                                        : `<span class="cd-info-value cd-muted">${client.phone ? escapeClientHtml(client.phone) : '---'}</span>`)}
                                   <span class="cd-info-label">Teléfono</span>`}
                        </div>
                    </div>

                    <div class="cd-info-item">
                        <span class="material-icons-round cd-info-icon">mail</span>
                        <div class="cd-info-text">
                            ${cleanEmail
                                ? `<button type="button" class="cd-info-value cd-info-email cd-copyable" data-copy-val="${escapeClientHtml(cleanEmail)}" onclick="copyClientField(this.dataset.copyVal, 'Mail', this)" title="Pulsa para copiar">${escapeClientHtml(cleanEmail)}</button>`
                                : `<span class="cd-info-value cd-muted">---</span>`}
                            <span class="cd-info-label">Mail</span>
                        </div>
                    </div>

                    <div class="cd-info-item">
                        <span class="material-icons-round cd-info-icon">schedule</span>
                        <div class="cd-info-text">
                            <span class="cd-info-value">${escapeClientHtml(client.schedule || '---')}</span>
                            <span class="cd-info-label">Horario comercial</span>
                        </div>
                    </div>
                </div>

                <!-- COLUMNA DERECHA: ICONOS CORPORATIVOS -->
                <div class="cd-action-rail app-corp-rail">
                    ${window.renderCorpActionBtn({
                        type: 'maps',
                        onclick: hasMapsTarget ? `openClientMapsRoute(${JSON.stringify(rawLat)}, ${JSON.stringify(rawLng)}, ${JSON.stringify(mapsFallbackQuery)})` : '',
                        label: 'Cómo llegar',
                        title: 'Cómo llegar en Google Maps',
                        disabled: !hasMapsTarget
                    })}
                    ${window.renderCorpActionBtn({
                        type: 'phone',
                        onclick: primaryCallPhone ? `window.location.href=${JSON.stringify('tel:' + primaryCallPhone)}` : '',
                        label: 'Llamar',
                        title: 'Llamar por teléfono',
                        disabled: !primaryCallPhone
                    })}
                    ${window.renderCorpActionBtn({
                        type: 'whatsapp',
                        onclick: primaryWaPhone ? `window.openAppWhatsApp(${JSON.stringify(primaryWaPhone)})` : '',
                        label: 'Whatsapp',
                        title: 'Abrir Whatsapp',
                        disabled: !primaryWaPhone
                    })}
                    ${window.renderCorpActionBtn({
                        type: 'mail',
                        onclick: cleanEmail ? `window.openAppEmail(${JSON.stringify(cleanEmail)})` : '',
                        label: 'Mail',
                        title: 'Abrir Mail',
                        disabled: !cleanEmail
                    })}
                </div>
            </div>

            <!-- HISTORIAL DE PEDIDOS CON SCROLL VERTICAL -->
            <div class="cd-history-card">
                <div class="cd-history-head">
                    <span class="cd-history-title">Historial de Pedidos</span>
                    <div class="cd-history-summary">
                        <div class="cd-summary-chip cd-summary-year">
                            <span class="cd-summary-label">${currentYear}:</span>
                            <span class="cd-summary-value">${currentYearOrdersCount} ped. · ${currentYearTotalAmount}</span>
                        </div>
                        <div class="cd-summary-chip cd-summary-total">
                            <span class="cd-summary-label">Total:</span>
                            <span class="cd-summary-value">${clientOrders.length} ped. · ${allTimeTotalAmount}</span>
                        </div>
                    </div>
                </div>
                ${cycleStripHtml}
                <div class="cd-history-scroll">
                    ${historyHtml}
                </div>
            </div>

            <!-- BOTONES PRINCIPALES -->
            <div class="cd-primary-actions">
                <button type="button" class="cd-btn-new-order" onclick="window.openNewOrderForClient(${codeJsAttr})">
                    <span class="material-icons-round">add_shopping_cart</span>
                    <span>Nuevo pedido</span>
                </button>
                <button type="button" class="cd-btn-visit" onclick="toggleQuickVisitBox()">
                    <span class="material-icons-round">visibility</span>
                    <span>Visita / Alerta</span>
                </button>
            </div>

            <!-- CAJÓN DESPLEGABLE PARA VISITA SIN PEDIDO -->
            <div id="quickVisitBox" class="pro-visit-drawer" style="display: none;">
                <div class="pro-section-head" style="margin-bottom: 8px;">
                    <div class="pro-section-title">
                        <span class="material-icons-round" style="color: #0284c7;">visibility</span>
                        <span>Registrar visita de hoy (Sin pedido)</span>
                    </div>
                    <button type="button" class="pro-mini-pill-btn" onclick="window.toggleVoiceDictation('clientVisitNoteInput', this)">
                        <span class="material-icons-round">mic</span>
                        <span>Dictar</span>
                    </button>
                </div>
                <input type="text" id="clientVisitNoteInput" class="pro-clean-input"
                       value=""
                       placeholder="Ej. Visitar en 15 días, avisar cuando entren platos...">

                <div class="cd-visit-alert-row">
                    <div class="cd-visit-alert-top">
                        <span class="cd-visit-alert-label">
                            <span class="material-icons-round">notifications_active</span>
                            <span>Alerta (opcional)</span>
                        </span>
                        <div class="cd-visit-quick-pills">
                            <button type="button" class="cd-visit-offset-btn" data-days="7" onclick="setQuickVisitAlertOffset(7, this)">+7d</button>
                            <button type="button" class="cd-visit-offset-btn" data-days="15" onclick="setQuickVisitAlertOffset(15, this)">+15d</button>
                            <button type="button" class="cd-visit-offset-btn" data-days="30" onclick="setQuickVisitAlertOffset(30, this)">+1m</button>
                            <button type="button" class="cd-visit-offset-btn cd-visit-offset-clear" onclick="setQuickVisitAlertOffset(0, this)" title="Quitar fecha">✕</button>
                        </div>
                    </div>
                    <input type="date" id="clientVisitAlertDateInput" class="cd-visit-date-input" onchange="syncQuickVisitOffsetHighlight()">
                </div>

                <button type="button" class="pro-btn-confirm-visit" onclick="confirmClientVisitCheckIn(${codeJsAttr})">
                    <span class="material-icons-round">check_circle</span>
                    <span>Guardar Visita de Hoy</span>
                </button>
                <div id="quickVisitSavedMsg" class="pro-notes-saved-msg" style="display: none;">✅ Nota de visita guardada</div>
            </div>

            <div id="lastVisitInfoBanner" class="cd-visit-banner" style="${lastVisitFormatted ? '' : 'display: none;'}">
                <span class="material-icons-round">event_available</span>
                <div id="lastVisitInfoBannerText" class="cd-visit-banner-text">
                    ${lastVisitFormatted ? `<strong>Última visita:</strong> ${lastVisitFormatted}${client.lastVisitNote ? ` <span class="cd-visit-quote">· "${escapeClientHtml(client.lastVisitNote)}"</span>` : ''}` : ''}
                </div>
            </div>

            <!-- NOTAS PERMANENTES (SOLO CUANDO NO HAY NOTA FIJA) -->
            <div id="clientBottomNotesSection" class="cd-notes-section" style="${hasSavedNotes ? 'display: none;' : ''}">
                <div class="cd-notes-header">
                    <div class="cd-notes-title">Notas fijas</div>
                </div>
                <div class="cd-notes-box">
                    <textarea id="clientQuickNotesInput" rows="2" class="cd-notes-textarea"
                              data-no-clear="true"
                              data-saved-notes="${escapeClientHtml(client.notes || '')}"
                              placeholder="Escribe o dicta notas fijas (ej. solo recibe por las mañanas...)">${escapeClientHtml(client.notes || '')}</textarea>
                    <div class="cd-notes-toolbar">
                        <button type="button" class="cd-notes-mic-btn" onclick="window.toggleVoiceDictation('clientQuickNotesInput', this, () => saveQuickClientNotes(${codeJsAttr}, true, 'bottom'))" title="Dictar nota por voz">
                            <span class="material-icons-round">mic</span>
                            <span>Dictar</span>
                        </button>
                        <button type="button" id="btnSaveQuickNotes" class="cd-notes-save-btn" onclick="saveQuickClientNotes(${codeJsAttr}, false, 'bottom')">
                            Guardar
                        </button>
                    </div>
                </div>
                <div id="quickNotesSavedStatus" class="pro-notes-saved-msg" style="display: none;">✅ Nota borrada de la ficha</div>
            </div>
        </div>

        <!-- PIE FIJO: BORRAR (izq) / EDITAR / CERRAR (der) -->
        <div class="cd-footer">
            <button type="button" class="cd-footer-btn cd-footer-delete" onclick="handleDeleteClient(${codeJsAttr})">Borrar</button>
            <button type="button" class="cd-footer-btn cd-footer-edit" onclick="openNewClientModal(${codeJsAttr})">Editar</button>
            <button type="button" class="cd-footer-btn cd-footer-close" onclick="closeClientDetailModal()">Cerrar</button>
        </div>
    `;

    modal.classList.add('open');
    _syncClientBodyScroll();
}

function closeClientDetailModal() {
    const modal = document.getElementById('clientDetailModal');
    if (modal) modal.classList.remove('open');
    _syncClientBodyScroll();
}

if (!window._pendingProspectPopstateBound) {
    window._pendingProspectPopstateBound = true;
    window.addEventListener('popstate', () => {
        window._pendingProspectConversion = null;
        const banner = document.getElementById('ncProspectConversionBanner');
        if (banner) banner.style.display = 'none';
        const newModal = document.getElementById('newClientModal');
        if (newModal && newModal.classList.contains('open')) {
            newModal.classList.remove('open');
        }
        _syncClientBodyScroll();
    });
}

function closeNewClientModal() {
    const modal = document.getElementById('newClientModal');
    if (modal) modal.classList.remove('open');
    const banner = document.getElementById('ncProspectConversionBanner');
    if (banner) banner.style.display = 'none';
    window._pendingProspectConversion = null;
    _syncClientBodyScroll();
}

async function openNewClientModal(code = null, prefill = null, options = {}) {
    injectClientModals();
    const modal = document.getElementById('newClientModal');
    const detailModal = document.getElementById('clientDetailModal');
    const isDetailOpen = Boolean(detailModal && detailModal.classList.contains('open'));

    // Mantener #clientDetailModal en el z-index CSS (2000) y elevar #newClientModal a 2500 si está encima
    if (detailModal) detailModal.style.zIndex = '';
    modal.style.zIndex = isDetailOpen ? '2500' : '';

    const form = document.getElementById('newClientForm');
    form.reset();
    delete form.dataset.originalCode;

    const conversionBanner = document.getElementById('ncProspectConversionBanner');
    if (conversionBanner) conversionBanner.style.display = 'none';

    const keepPendingProspect = Boolean(options && options.keepPendingProspect);
    if (code || !keepPendingProspect) {
        window._pendingProspectConversion = null;
    }

    if (code) {
        const client = await dataManager.getClientByCode(code);
        if (!client) {
            alert('Cliente no encontrado');
            return;
        }
        form.dataset.isEdit = 'true';
        form.dataset.originalCode = code;
        document.getElementById('ncCode').value = client.code;
        document.getElementById('ncName').value = client.name;
        document.getElementById('ncNIF').value = client.nif || '';
        document.getElementById('ncPhone').value = client.phone || '';
        document.getElementById('ncPhone2').value = client.phone2 || '';
        document.getElementById('ncEmail').value = client.email || '';
        document.getElementById('ncLocation').value = client.location || '';
        document.getElementById('ncProvince').value = client.province || '';
        document.getElementById('ncCP').value = client.cp || '';
        document.getElementById('ncAddress').value = client.address || '';
        document.getElementById('ncContact').value = client.contact || '';
        document.getElementById('ncSchedule').value = client.schedule || '';
        const notesEl = document.getElementById('ncNotes');
        if (notesEl) notesEl.value = client.notes || '';
        document.getElementById('ncLat').value = client.lat || '';
        document.getElementById('ncLng').value = client.lng || '';
        modal.querySelector('h2').textContent = 'Editar Cliente';
    } else {
        form.dataset.isEdit = 'false';
        modal.querySelector('h2').textContent = 'Nuevo Cliente';

        const pendingPrefill = keepPendingProspect
            ? (prefill || window._pendingProspectConversion || null)
            : null;
        if (pendingPrefill && typeof pendingPrefill === 'object') {
            window._pendingProspectConversion = pendingPrefill;
            if (conversionBanner) {
                const isDark = document.body.classList.contains('dark-mode');
                conversionBanner.style.background = isDark ? 'rgba(245, 158, 11, 0.16)' : '#fffbeb';
                conversionBanner.style.borderColor = isDark ? 'rgba(245, 158, 11, 0.42)' : '#fde68a';
                conversionBanner.style.color = isDark ? '#fcd34d' : '#92400e';
                conversionBanner.style.display = 'flex';
            }

            const setIfExists = (id, val) => {
                const el = document.getElementById(id);
                if (el && val !== undefined && val !== null) el.value = String(val);
            };
            setIfExists('ncName', pendingPrefill.name);
            setIfExists('ncAddress', pendingPrefill.address);
            setIfExists('ncLocation', pendingPrefill.location);
            setIfExists('ncProvince', pendingPrefill.province);
            setIfExists('ncContact', pendingPrefill.contact);
            setIfExists('ncPhone', pendingPrefill.phone);
            setIfExists('ncEmail', pendingPrefill.email);
            setIfExists('ncLat', pendingPrefill.lat);
            setIfExists('ncLng', pendingPrefill.lng);
            setIfExists('ncNotes', pendingPrefill.notes);
        }
    }

    if (typeof window.initClearableInputs === 'function') window.initClearableInputs(modal);
    else if (typeof window.enhanceClearableInputs === 'function') window.enhanceClearableInputs(modal);

    modal.classList.add('open');
    _syncClientBodyScroll();
    if (!code) {
        setTimeout(() => {
            if (!modal.classList.contains('open')) return;
            const codeInput = document.getElementById('ncCode');
            if (codeInput) codeInput.focus();
        }, 150);
    }
}

async function saveNewClient() {
    const form = document.getElementById('newClientForm');
    const isEdit = form.dataset.isEdit === 'true';
    const originalCode = form.dataset.originalCode;
    
    const data = {
        code: String(document.getElementById('ncCode').value || '').trim(),
        name: String(document.getElementById('ncName').value || '').trim(),
        nif: document.getElementById('ncNIF').value,
        phone: document.getElementById('ncPhone').value,
        phone2: document.getElementById('ncPhone2').value,
        email: document.getElementById('ncEmail').value,
        location: document.getElementById('ncLocation').value,
        province: document.getElementById('ncProvince').value,
        cp: document.getElementById('ncCP').value,
        address: document.getElementById('ncAddress').value,
        contact: document.getElementById('ncContact').value,
        schedule: document.getElementById('ncSchedule').value,
        notes: document.getElementById('ncNotes') ? document.getElementById('ncNotes').value : '',
        lat: document.getElementById('ncLat').value,
        lng: document.getElementById('ncLng').value
    };

    if (!data.code || !data.name) return alert("Código y Nombre son obligatorios");

    const btn = form.querySelector('button[type="submit"]');
    const originalText = btn.innerHTML;
    btn.innerHTML = '<span class="material-icons-round animate-spin">sync</span> Guardando...';
    btn.disabled = true;

    try {
        const existingClients = await dataManager.getClients();
        const targetCodeLower = data.code.toLowerCase();
        const originalCodeLower = String(originalCode || '').trim().toLowerCase();
        const duplicateClient = (Array.isArray(existingClients) ? existingClients : []).find(c => {
            const cCodeLower = String(c && c.code !== undefined && c.code !== null ? c.code : '').trim().toLowerCase();
            if (!cCodeLower) return false;
            if (isEdit && cCodeLower === originalCodeLower) return false;
            return cCodeLower === targetCodeLower;
        });
        if (duplicateClient) {
            alert(`Ya existe un cliente con el código "${data.code}" (${duplicateClient.name || 'sin nombre'}). No se ha sobrescrito.`);
            return;
        }

        const filename = 'Clientes_CON_COORDENADAS.xlsx';
        const scriptUrl = getClientScriptUrl();
        let res;
        if (isEdit) res = await dataManager.updateClientInDrive(scriptUrl, filename, originalCode, data);
        else res = await dataManager.saveNewClientToDrive(scriptUrl, filename, data);

        if (res && res.success) {
            const pendingConversion = !isEdit ? window._pendingProspectConversion : null;
            if (pendingConversion && pendingConversion.prospectId) {
                let prospectDeleted = false;
                try {
                    if (typeof dataManager.deleteProspect === 'function') {
                        const delRes = await dataManager.deleteProspect(pendingConversion.prospectId);
                        prospectDeleted = !(delRes && delRes.success === false);
                    }
                } catch (delErr) {
                    console.warn('No se pudo eliminar el posible cliente tras la conversión:', delErr);
                    prospectDeleted = false;
                }
                window._pendingProspectConversion = null;
                if (prospectDeleted) {
                    if (typeof window.showToast === 'function') {
                        window.showToast('Posible cliente convertido y movido a Clientes');
                    }
                    if (res.warning) {
                        alert("⚠️ " + res.warning + "\n\nEl posible cliente se ha convertido y movido a Clientes.");
                    } else {
                        alert("Cliente guardado. El posible cliente se ha convertido y movido a Clientes.");
                    }
                } else {
                    const msg = "Cliente creado, pero no se pudo eliminar automáticamente el posible cliente: bórralo manualmente en Posibles.";
                    alert(res.warning ? `⚠️ ${res.warning}\n\n${msg}` : msg);
                }
            } else {
                if (!isEdit) window._pendingProspectConversion = null;
                if (res.warning) {
                    alert("⚠️ " + res.warning);
                } else {
                    alert("Cliente guardado correctamente");
                }
            }
            closeNewClientModal();
            closeClientDetailModal();
            refreshOriginViewAfterClientChange();
        } else {
            alert((res && res.duplicate) ? res.message : ("Error: " + ((res && res.message) || 'No se pudo guardar el cliente')));
        }
    } catch (e) {
        alert("Error de conexión al guardar el cliente: " + e.message);
    } finally {
        btn.innerHTML = originalText;
        btn.disabled = false;
    }
}

function _refreshViewAfterClientsSync() {
    if (window.currentView === 'ajustes' && typeof window.renderAjustes === 'function') {
        return window.renderAjustes(true);
    }
    return renderClientes(true);
}

async function handleClientImport(input) {
    if (!input.files || input.files.length === 0) return;
    try {
        const res = await dataManager.importClientsFromExcel(input.files[0]);
        if (res.success) {
            let driveSynced = false;
            let driveError = '';
            const scriptUrl = getClientScriptUrl();
            if (scriptUrl) {
                try {
                    const syncRes = await dataManager.syncAllClientsToDriveExcel(scriptUrl, 'Clientes_CON_COORDENADAS.xlsx');
                    if (syncRes && syncRes.success) {
                        await dataManager.clearPendingClientOps();
                        driveSynced = true;
                    } else {
                        driveError = (syncRes && syncRes.message) ? syncRes.message : 'Sin respuesta de Drive';
                    }
                } catch (syncErr) {
                    driveError = syncErr.message || 'Error de conexión con Drive';
                }
            }
            let msg = driveSynced
                ? `Importados ${res.count} clientes y sincronizados con la carpeta "Copias seguridad App Gestión" en Drive.`
                : `Importados ${res.count} clientes en el móvil.${scriptUrl ? `\n\n⚠️ No se pudo sincronizar con Drive (${driveError}).` : ''}`;
            if (res.protectedPending > 0) {
                msg += `\n\n🛡️ Se han respetado ${res.protectedPending} cambio(s) hecho(s) sin cobertura en el móvil.`;
            }
            alert(msg);
            _refreshViewAfterClientsSync();
        } else {
            alert("Error: " + res.message);
        }
    } catch (e) {
        alert("Error al importar el archivo Excel: " + e.message);
    } finally {
        input.value = '';
    }
}

async function handleFlushPendingClients(btn) {
    const originalText = btn ? btn.innerHTML : '';
    if (btn) {
        btn.innerHTML = '<span class="material-icons-round animate-spin" style="font-size: 14px;">sync</span><span>Subiendo...</span>';
        btn.disabled = true;
    }
    try {
        const scriptUrl = getClientScriptUrl();
        const res = await dataManager.flushPendingClientSync(scriptUrl, 'Clientes_CON_COORDENADAS.xlsx');
        const syncedCount = res ? (res.flushed || res.synced || 0) : 0;
        if (res && res.success && syncedCount > 0) {
            alert(`✅ ¡Sincronización completada! Se han subido los ${syncedCount} cambio(s) pendientes a Google Drive.`);
            _refreshViewAfterClientsSync();
        } else if (res && res.pendingCount > 0) {
            alert(`⚠️ Aún no hay suficiente cobertura para conectar con Drive (${res.message || 'Sin respuesta'}). Tus cambios siguen guardados y protegidos en el móvil.`);
        } else {
            _refreshViewAfterClientsSync();
        }
    } catch (e) {
        alert("Error al sincronizar cambios pendientes: " + e.message);
    } finally {
        if (btn) {
            btn.innerHTML = originalText;
            btn.disabled = false;
        }
    }
}

window.onClientSyncQueueUpdated = function(remainingCount) {
    if (remainingCount === 0) {
        if (window.currentView === 'clientes') {
            renderClientes(true);
        } else if (window.currentView === 'ajustes' && typeof window.renderAjustes === 'function') {
            window.renderAjustes(true);
        }
    }
};

async function handleDriveImport(btnEl = null) {
    const btn = (btnEl && btnEl.closest)
        ? btnEl.closest('button')
        : (typeof event !== 'undefined' && event?.target?.closest ? event.target.closest('button') : null);
    const originalText = btn ? btn.innerHTML : '';
    if (btn) {
        btn.innerHTML = '<span class="material-icons-round animate-spin">sync</span>';
        btn.disabled = true;
    }

    try {
        const scriptUrl = getClientScriptUrl();
        const res = await dataManager.importFromDrive(scriptUrl, 'Clientes_CON_COORDENADAS.xlsx');
        if (res.success) {
            let msg = `Sincronizados ${res.count} clientes desde la carpeta "Copias seguridad App Gestión" en Drive.`;
            if (res.protectedPending > 0) {
                msg += `\n\n🛡️ Tus ${res.protectedPending} cambio(s) hecho(s) en ruta se han conservado automáticamente (no han sido sobrescritos).`;
            }
            alert(msg);
            _refreshViewAfterClientsSync();
        } else {
            const currentClients = await dataManager.getClients();
            if (currentClients.length > 0 && confirm(`No se encontró el archivo de clientes en la carpeta "Copias seguridad App Gestión" (${res.message}).\n\n¿Quieres subir ahora tus ${currentClients.length} clientes actuales de la app para crear el Excel en esa carpeta de Drive?`)) {
                const syncRes = await dataManager.syncAllClientsToDriveExcel(scriptUrl, 'Clientes_CON_COORDENADAS.xlsx');
                if (syncRes.success) {
                    await dataManager.clearPendingClientOps();
                    alert(`¡Listo! Se ha creado "Clientes_CON_COORDENADAS.xlsx" con ${syncRes.count} clientes dentro de la carpeta "Copias seguridad App Gestión".`);
                    _refreshViewAfterClientsSync();
                } else {
                    alert("Error al subir el Excel a Drive: " + syncRes.message);
                }
            } else {
                alert("Error: " + res.message);
            }
        }
    } catch (e) {
        alert("Error de conexión" + (e && e.message ? ": " + e.message : ""));
    } finally {
        if (btn) {
            btn.innerHTML = originalText;
            btn.disabled = false;
        }
    }
}

async function handleDriveExportClients(btnEl = null) {
    const currentClients = await dataManager.getClients();
    if (currentClients.length === 0) {
        return alert("No tienes clientes en la aplicación para subir a Drive.");
    }
    if (!confirm(`Se guardarán tus ${currentClients.length} clientes actuales de la app en el archivo "Clientes_CON_COORDENADAS.xlsx" dentro de la carpeta "Copias seguridad App Gestión" de Google Drive.\n\n¿Continuar?`)) {
        return;
    }

    const btn = (btnEl && btnEl.closest)
        ? btnEl.closest('button')
        : (typeof event !== 'undefined' && event?.target?.closest ? event.target.closest('button') : null);
    const originalText = btn ? btn.innerHTML : '';
    if (btn) {
        btn.innerHTML = '<span class="material-icons-round animate-spin">sync</span>';
        btn.disabled = true;
    }

    try {
        const scriptUrl = getClientScriptUrl();
        const res = await dataManager.syncAllClientsToDriveExcel(scriptUrl, 'Clientes_CON_COORDENADAS.xlsx');
        if (res.success) {
            await dataManager.clearPendingClientOps();
            alert(`¡Perfecto! Se han guardado ${res.count} clientes en "Clientes_CON_COORDENADAS.xlsx" dentro de la carpeta "Copias seguridad App Gestión".`);
            _refreshViewAfterClientsSync();
        } else {
            alert("Error al subir a Drive: " + res.message);
        }
    } catch (e) {
        alert("Error de conexión: " + e.message);
    } finally {
        if (btn) {
            btn.innerHTML = originalText;
            btn.disabled = false;
        }
    }
}

async function handleDeleteClient(code) {
    if (!confirm("¿Deseas eliminar este cliente permanentemente?")) return;
    try {
        const scriptUrl = getClientScriptUrl();
        const res = await dataManager.deleteClientFromDrive(scriptUrl, 'Clientes_CON_COORDENADAS.xlsx', code);
        if (res.success) {
            if (res.warning) {
                alert("⚠️ " + res.warning);
            } else {
                alert("Cliente eliminado");
            }
            closeClientDetailModal();
            refreshOriginViewAfterClientChange();
        } else alert("Error: " + res.message);
    } catch (e) {
        alert("Error de conexión: " + e.message);
    }
}

function injectClientModals() {
    if (document.getElementById('newClientModal')) return;
    
    const html = `
    <div id="newClientModal" class="modal-overlay">
        <div class="modal-content" style="max-width: 560px !important; width: 95% !important; max-height: 92dvh; padding: 0; overflow: hidden; margin: auto; border-radius: 24px; display: flex; flex-direction: column;">
            <div style="display: flex; flex-direction: column; height: 100%; min-height: 0; width: 100%; overflow: hidden;">
                
                <div class="pro-modal-header" style="flex-direction: row; align-items: center; justify-content: space-between; padding: 1.15rem 1.35rem; flex-shrink: 0;">
                    <div style="display: flex; align-items: center; gap: 10px;">
                        <span class="material-icons-round" style="color: #ffffff; font-size: 22px;">person_add</span>
                        <h2 class="pro-client-title" style="margin: 0; font-size: 17px;">Nuevo Cliente</h2>
                    </div>
                    <button type="button" class="pro-header-icon-btn" onclick="closeNewClientModal()">
                        <span class="material-icons-round">close</span>
                    </button>
                </div>
                
                <form id="newClientForm" onsubmit="event.preventDefault(); saveNewClient();" onkeydown="handleFormNavigation(event)" style="display: flex; flex-direction: column; flex: 1 1 auto; min-height: 0; overflow: hidden;">
                    <div class="pro-modal-body" style="flex: 1 1 auto; min-height: 0; overflow-y: auto;">
                        <div id="ncProspectConversionBanner" style="display: none; align-items: center; gap: 8px; padding: 10px 12px; margin-bottom: 12px; border-radius: 12px; background: #fffbeb; border: 1px solid #fde68a; color: #92400e; font-size: 12.5px; font-weight: 600; line-height: 1.35;">
                            <span class="material-icons-round" style="font-size: 18px; color: #d97706; flex-shrink: 0;">swap_horiz</span>
                            <span>Convirtiendo posible cliente — añade el código de cliente y guarda</span>
                        </div>
                        
                        <!-- SECCIÓN 1: IDENTIDAD COMERCIAL -->
                        <div class="pro-section-card">
                            <div class="pro-section-head">
                                <div class="pro-section-title">
                                    <span class="material-icons-round">badge</span>
                                    <span>Identidad Comercial</span>
                                </div>
                            </div>
                            <div class="grid grid-cols-2 gap-3 mb-3">
                                <div>
                                    <label class="pro-field-label">Código *</label>
                                    <input type="text" id="ncCode" class="pro-clean-input" style="margin-bottom: 0;" inputmode="numeric" placeholder="Ej: 1234" required>
                                </div>
                                <div>
                                    <label class="pro-field-label">NIF / DNI</label>
                                    <input type="text" id="ncNIF" class="pro-clean-input" style="margin-bottom: 0;" placeholder="A12345678">
                                </div>
                            </div>
                            <div>
                                <label class="pro-field-label">Nombre de Tienda *</label>
                                <input type="text" id="ncName" class="pro-clean-input" style="margin-bottom: 0;" placeholder="Nombre comercial" required>
                            </div>
                        </div>

                        <!-- SECCIÓN 2: CONTACTO -->
                        <div class="pro-section-card">
                            <div class="pro-section-head">
                                <div class="pro-section-title">
                                    <span class="material-icons-round">contact_phone</span>
                                    <span>Datos de Contacto</span>
                                </div>
                            </div>
                            <div class="grid grid-cols-2 gap-3 mb-3">
                                <div>
                                    <label class="pro-field-label">Teléfono Principal</label>
                                    <input type="tel" id="ncPhone" class="pro-clean-input" style="margin-bottom: 0;" inputmode="tel" placeholder="600000000">
                                </div>
                                <div>
                                    <label class="pro-field-label">Teléfono Secundario</label>
                                    <input type="tel" id="ncPhone2" class="pro-clean-input" style="margin-bottom: 0;" inputmode="tel" placeholder="Opcional">
                                </div>
                            </div>
                            <div class="mb-3">
                                <label class="pro-field-label">Persona de Contacto</label>
                                <input type="text" id="ncContact" class="pro-clean-input" style="margin-bottom: 0;" placeholder="Nombre del responsable">
                            </div>
                            <div>
                                <label class="pro-field-label">Correo Electrónico</label>
                                <input type="email" id="ncEmail" class="pro-clean-input" style="margin-bottom: 0;" placeholder="cliente@correo.com">
                            </div>
                        </div>

                        <!-- SECCIÓN 3: UBICACIÓN Y NOTAS -->
                        <div class="pro-section-card">
                            <div class="pro-section-head">
                                <div class="pro-section-title">
                                    <span class="material-icons-round">location_on</span>
                                    <span>Ubicación y Logística</span>
                                </div>
                            </div>
                            <div class="mb-3">
                                <label class="pro-field-label">Dirección</label>
                                <input type="text" id="ncAddress" class="pro-clean-input" style="margin-bottom: 0;" placeholder="Calle, número, local...">
                            </div>
                            <div class="grid grid-cols-2 gap-3 mb-3">
                                <div>
                                    <label class="pro-field-label">Población</label>
                                    <input type="text" id="ncLocation" class="pro-clean-input" style="margin-bottom: 0;" placeholder="Ciudad">
                                </div>
                                <div>
                                    <label class="pro-field-label">Provincia</label>
                                    <input type="text" id="ncProvince" class="pro-clean-input" style="margin-bottom: 0;" placeholder="Provincia">
                                </div>
                            </div>
                            <div class="grid grid-cols-2 gap-3 mb-3">
                                <div>
                                    <label class="pro-field-label">Código Postal</label>
                                    <input type="text" id="ncCP" class="pro-clean-input" style="margin-bottom: 0;" inputmode="numeric" placeholder="33000">
                                </div>
                                <div>
                                    <label class="pro-field-label">Horario Comercial</label>
                                    <input type="text" id="ncSchedule" class="pro-clean-input" style="margin-bottom: 0;" placeholder="Ej: 9:00 - 14:00">
                                </div>
                            </div>
                            <div>
                                <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 6px;">
                                    <label class="pro-field-label" style="margin: 0;">Notas Permanentes</label>
                                    <button type="button" class="pro-mini-pill-btn" onclick="window.toggleVoiceDictation('ncNotes', this)">
                                        <span class="material-icons-round">mic</span>
                                        <span>Dictar</span>
                                    </button>
                                </div>
                                <textarea id="ncNotes" class="pro-notes-textarea" rows="2" placeholder="Preferencias, persona clave, días de cierre..."></textarea>
                            </div>
                        </div>

                        <!-- SECCIÓN 4: GEOLOCALIZACIÓN GPS -->
                        <div class="pro-section-card">
                            <div class="pro-section-head">
                                <div class="pro-section-title">
                                    <span class="material-icons-round">my_location</span>
                                    <span>Coordenadas GPS</span>
                                </div>
                                <button type="button" id="ncCaptureGpsBtn" class="pro-btn-gps-route" onclick="getCurrentCoordinates()">
                                    <span class="material-icons-round" style="font-size: 15px;">gps_fixed</span>
                                    <span>Capturar mi GPS actual</span>
                                </button>
                            </div>
                            <div class="grid grid-cols-2 gap-3">
                                <div>
                                    <label class="pro-field-label">Latitud</label>
                                    <input type="text" id="ncLat" class="pro-clean-input" style="margin-bottom: 0;" inputmode="decimal" placeholder="43.xxxx">
                                </div>
                                <div>
                                    <label class="pro-field-label">Longitud</label>
                                    <input type="text" id="ncLng" class="pro-clean-input" style="margin-bottom: 0;" inputmode="decimal" placeholder="-5.xxxx">
                                </div>
                            </div>
                        </div>
                    </div>

                    <div class="pro-client-modal-footer" style="background: var(--bg-card, #ffffff); border-top: 1px solid var(--border-color, #e2e8f0); display: grid; grid-template-columns: 1fr 1.3fr; gap: 10px; padding: 14px 16px calc(14px + env(safe-area-inset-bottom)); flex-shrink: 0;">
                        <button type="button" class="pro-btn-secondary-action" onclick="closeNewClientModal()">
                            <span class="material-icons-round">close</span>
                            <span>Cancelar</span>
                        </button>
                        <button type="submit" class="pro-btn-primary-action">
                            <span class="material-icons-round">save</span>
                            <span>Guardar Cliente</span>
                        </button>
                    </div>
                </form>
            </div>
        </div>
    </div>
    
    <div id="clientDetailModal" class="modal-overlay">
        <div class="modal-content" style="max-height: 92dvh; max-width: 540px !important; width: 96% !important; margin: auto; padding: 0; border-radius: 24px; overflow: hidden; display: flex; flex-direction: column;">
            <div id="modal-client-content" style="display: flex; flex-direction: column; flex: 1 1 auto; height: 100%; min-height: 0; overflow: hidden;"></div>
        </div>
    </div>
    `;
    document.body.insertAdjacentHTML('beforeend', html);
}

function getCurrentCoordinates() {
    if (!navigator.geolocation) return alert("GPS no disponible");
    const btn = document.getElementById('ncCaptureGpsBtn');
    if (btn && btn.disabled) return;
    const prevHtml = btn ? btn.innerHTML : '';
    if (btn) {
        btn.disabled = true;
        btn.innerHTML = '<span class="material-icons-round animate-spin" style="font-size: 15px;">sync</span><span>Localizando...</span>';
    }
    const restoreBtn = () => {
        if (btn) {
            btn.disabled = false;
            btn.innerHTML = prevHtml;
        }
    };
    const onSuccess = (p) => {
        const latEl = document.getElementById('ncLat');
        const lngEl = document.getElementById('ncLng');
        if (latEl) { latEl.value = p.coords.latitude.toFixed(6); latEl.dispatchEvent(new Event('input', { bubbles: true })); }
        if (lngEl) { lngEl.value = p.coords.longitude.toFixed(6); lngEl.dispatchEvent(new Event('input', { bubbles: true })); }
        restoreBtn();
        if (typeof window.showToast === 'function') window.showToast('Ubicación GPS capturada');
    };
    navigator.geolocation.getCurrentPosition(
        onSuccess,
        () => {
            navigator.geolocation.getCurrentPosition(
                onSuccess,
                (e) => {
                    restoreBtn();
                    alert("Error GPS: " + (e && e.message ? e.message : 'No se pudo obtener la ubicación'));
                },
                { enableHighAccuracy: false, timeout: 10000, maximumAge: 300000 }
            );
        },
        { enableHighAccuracy: true, timeout: 8000, maximumAge: 30000 }
    );
}

function handleFormNavigation(event) {
    if (event.key === 'Enter' && event.target.tagName === 'INPUT') {
        const form = event.target.form;
        if (!form) return;
        const index = Array.prototype.indexOf.call(form.elements, event.target);
        for (let i = index + 1; i < form.elements.length; i++) {
            const next = form.elements[i];
            if (!next || next.disabled) continue;
            const tag = next.tagName;
            const type = String(next.type || '').toLowerCase();
            if (tag === 'BUTTON' || type === 'button' || type === 'submit' || type === 'reset' || type === 'hidden') continue;
            event.preventDefault();
            next.focus();
            return;
        }
    }
}

function toggleQuickVisitBox() {
    const box = document.getElementById('quickVisitBox');
    if (!box) return;
    const isHidden = box.style.display === 'none' || !box.style.display;
    box.style.display = isHidden ? 'block' : 'none';
    if (isHidden) {
        const input = document.getElementById('clientVisitNoteInput');
        if (input) input.focus();
    }
}

function setQuickVisitAlertOffset(days, btnEl) {
    const dateInput = document.getElementById('clientVisitAlertDateInput');
    if (!dateInput) return;

    document.querySelectorAll('.cd-visit-offset-btn').forEach(b => b.classList.remove('is-active'));

    if (!days || days <= 0) {
        dateInput.value = '';
        return;
    }

    const d = new Date();
    if (days === 30) {
        const origDay = d.getDate();
        d.setDate(1);
        d.setMonth(d.getMonth() + 1);
        const maxDay = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
        d.setDate(Math.min(origDay, maxDay));
    } else {
        d.setDate(d.getDate() + days);
    }
    const yyyy = d.getFullYear();
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    const dd = String(d.getDate()).padStart(2, '0');
    dateInput.value = `${yyyy}-${mm}-${dd}`;
    if (btnEl) btnEl.classList.add('is-active');
}

function syncQuickVisitOffsetHighlight() {
    document.querySelectorAll('.cd-visit-offset-btn').forEach(b => b.classList.remove('is-active'));
}

async function confirmClientVisitCheckIn(clientCode) {
    const btn = document.querySelector('#quickVisitBox .pro-btn-confirm-visit');
    if (btn && btn.disabled) return;

    const noteEl = document.getElementById('clientVisitNoteInput');
    const alertEl = document.getElementById('clientVisitAlertDateInput');
    const note = noteEl ? noteEl.value.trim() : '';
    const alertDate = alertEl ? alertEl.value.trim() : '';

    if (btn) btn.disabled = true;
    try {
        const res = await dataManager.recordClientVisit(clientCode, note, null, alertDate);
        if (res && res.success) {
            const cachedItem = _allClientesCache.find(it => String(it.client?.code || '') === String(clientCode));
            if (cachedItem && res.client) {
                cachedItem.client.lastVisitDate = res.client.lastVisitDate;
                cachedItem.client.lastVisitNote = res.client.lastVisitNote;
            }
            // Limpiar caja y fecha para permitir añadir múltiples notas seguidas
            if (noteEl) {
                noteEl.value = '';
                noteEl.dispatchEvent(new Event('input', { bubbles: true }));
            }
            if (alertEl) alertEl.value = '';
            syncQuickVisitOffsetHighlight();

            const savedEl = document.getElementById('quickVisitSavedMsg');
            if (savedEl) {
                savedEl.textContent = alertDate
                    ? `✅ Visita guardada · Alerta programada para el ${formatShortOrderDate(alertDate)}`
                    : '✅ Visita guardada en Notas de visita';
                savedEl.style.display = 'block';
                clearTimeout(savedEl._hideTimer);
                savedEl._hideTimer = setTimeout(() => { savedEl.style.display = 'none'; }, 3500);
            }

            const bannerEl = document.getElementById('lastVisitInfoBanner');
            const bannerTextEl = document.getElementById('lastVisitInfoBannerText');
            if (bannerEl && bannerTextEl && res.client) {
                const formattedDate = formatShortOrderDate(res.client.lastVisitDate);
                const noteHtml = res.client.lastVisitNote
                    ? ` <span class="cd-visit-quote">· "${escapeClientHtml(res.client.lastVisitNote)}"</span>`
                    : '';
                bannerTextEl.innerHTML = `<strong>Última visita:</strong> ${formattedDate}${noteHtml}`;
                bannerEl.style.display = 'flex';
            }

            if (window.currentView === 'clientes') renderClientes(true);
            else if (window.currentView === 'dash' && typeof renderDash === 'function') renderDash(true);
        } else {
            alert("No se pudo registrar la visita: " + ((res && res.message) || 'error desconocido'));
        }
    } catch (e) {
        console.error('Error registrando visita:', e);
        alert("Error al registrar la visita: " + (e && e.message ? e.message : e));
    } finally {
        if (btn) btn.disabled = false;
    }
}

let _quickCheckInBusy = false;
async function quickCheckInVisit(clientCode) {
    if (typeof window.openIdeasQuickVisitModal === 'function') {
        return window.openIdeasQuickVisitModal(clientCode, null);
    }
    if (_quickCheckInBusy) return;
    _quickCheckInBusy = true;
    try {
        const client = await dataManager.getClientByCode(clientCode);
        if (!client) return alert('Cliente no encontrado');
        const res = await dataManager.recordClientVisit(clientCode, '');
        if (res && res.success) {
            const cachedItem = _allClientesCache.find(it => String(it.client?.code || '') === String(clientCode));
            if (cachedItem && res.client) {
                cachedItem.client.lastVisitDate = res.client.lastVisitDate;
                cachedItem.client.lastVisitNote = res.client.lastVisitNote;
            }
            if (window.showToast) {
                window.showToast(`👁️ Visita registrada: ${client.name}`);
            } else {
                alert(`👁️ Visita de hoy registrada en la ficha de ${client.name}`);
            }
            if (window.currentView === 'mapa' && typeof renderMapa === 'function') {
                renderMapa(true);
            } else if (window.currentView === 'clientes' && typeof renderClientes === 'function') {
                renderClientes(true);
            }
        } else {
            alert("No se pudo registrar la visita: " + ((res && res.message) || 'error desconocido'));
        }
    } catch (e) {
        console.error('Error en quickCheckInVisit:', e);
        alert("Error al registrar la visita: " + (e && e.message ? e.message : e));
    } finally {
        _quickCheckInBusy = false;
    }
}

function startEditClientQuickNotes() {
    const readView = document.getElementById('clientPinnedNoteRead');
    const editView = document.getElementById('clientPinnedNoteEdit');
    const input = document.getElementById('clientPinnedNotesInput');

    if (readView) readView.style.display = 'none';
    if (editView) editView.style.display = 'flex';
    if (input) {
        input.value = input.dataset.savedNotes || '';
        input.focus();
        const len = input.value.length;
        input.setSelectionRange(len, len);
    }
}

function cancelEditClientQuickNotes() {
    const readView = document.getElementById('clientPinnedNoteRead');
    const editView = document.getElementById('clientPinnedNoteEdit');
    const input = document.getElementById('clientPinnedNotesInput');
    if (input) {
        input.value = input.dataset.savedNotes || '';
    }
    if (editView) editView.style.display = 'none';
    if (readView) readView.style.display = 'flex';
}

async function saveQuickClientNotes(clientCode, isAutoFromVoice = false, source = 'bottom') {
    const inputId = source === 'top' ? 'clientPinnedNotesInput' : 'clientQuickNotesInput';
    const input = document.getElementById(inputId);
    if (!input) return;

    const saveBtn = source === 'top'
        ? document.querySelector('#clientPinnedNoteEdit .cd-notes-save-btn')
        : document.getElementById('btnSaveQuickNotes');
    if (saveBtn && saveBtn.disabled) return;

    const rawValue = input.value || '';
    const trimmed = rawValue.trim();

    if (saveBtn) saveBtn.disabled = true;
    try {
        const res = await dataManager.saveClientQuickNotes(clientCode, rawValue);
        if (!res || !res.success) {
            alert("No se pudo guardar la nota fija: " + ((res && res.message) || 'error desconocido'));
            return;
        }

        const cachedItem = _allClientesCache.find(it => String(it.client?.code || '') === String(clientCode));
        if (cachedItem && cachedItem.client) {
            cachedItem.client.notes = rawValue;
        }
        // Sincronizar icono push_pin en el listado visible si está renderizado
        const cardTops = document.querySelectorAll('.pro-client-item');
        cardTops.forEach(card => {
            if (String(card.dataset.clientCode || '') !== String(clientCode)) return;
            const top = card.querySelector('.pro-client-item-top');
            if (!top) return;
            const existingPin = top.querySelector('.pro-client-note-pin');
            if (trimmed.length > 0 && !existingPin) {
                top.insertAdjacentHTML('beforeend', '<span class="material-icons-round pro-client-note-pin" title="Tiene nota fija">push_pin</span>');
            } else if (trimmed.length === 0 && existingPin) {
                existingPin.remove();
            }
        });

        const pinnedBar = document.getElementById('clientPinnedNoteBar');
        const pinnedRead = document.getElementById('clientPinnedNoteRead');
        const pinnedEdit = document.getElementById('clientPinnedNoteEdit');
        const pinnedText = document.getElementById('clientPinnedNoteText');
        const pinnedInput = document.getElementById('clientPinnedNotesInput');
        const bottomSection = document.getElementById('clientBottomNotesSection');
        const bottomInput = document.getElementById('clientQuickNotesInput');

        if (pinnedInput) {
            pinnedInput.value = rawValue;
            pinnedInput.dataset.savedNotes = rawValue;
        }
        if (bottomInput) {
            bottomInput.value = rawValue;
            bottomInput.dataset.savedNotes = rawValue;
        }

        if (trimmed.length > 0) {
            if (pinnedText) pinnedText.textContent = trimmed;
            if (pinnedEdit) pinnedEdit.style.display = 'none';
            if (pinnedRead) pinnedRead.style.display = 'flex';
            if (pinnedBar) pinnedBar.style.display = 'block';
            if (bottomSection) bottomSection.style.display = 'none';

            const topBadge = document.getElementById('pinnedNoteSavedStatus');
            if (topBadge) {
                topBadge.textContent = isAutoFromVoice
                    ? '🎙️ Dictado guardado en nota fija'
                    : '✅ Nota fija guardada';
                topBadge.style.display = 'block';
                clearTimeout(topBadge._hideTimer);
                topBadge._hideTimer = setTimeout(() => { topBadge.style.display = 'none'; }, 3000);
            }
        } else {
            if (pinnedText) pinnedText.textContent = '';
            if (pinnedEdit) pinnedEdit.style.display = 'none';
            if (pinnedRead) pinnedRead.style.display = 'flex';
            if (pinnedBar) pinnedBar.style.display = 'none';
            if (bottomSection) bottomSection.style.display = 'flex';

            const bottomBadge = document.getElementById('quickNotesSavedStatus');
            if (bottomBadge) {
                bottomBadge.textContent = '✅ Nota borrada de la ficha';
                bottomBadge.style.display = 'block';
                clearTimeout(bottomBadge._hideTimer);
                bottomBadge._hideTimer = setTimeout(() => { bottomBadge.style.display = 'none'; }, 3000);
            }
            if (typeof window.showToast === 'function') {
                window.showToast('Nota fija eliminada de la ficha');
            }
        }
    } catch (e) {
        console.error('Error guardando nota fija:', e);
        alert("Error al guardar la nota fija: " + (e && e.message ? e.message : e));
    } finally {
        if (saveBtn) saveBtn.disabled = false;
    }
}

// Globales
window.renderClientes = renderClientes;
window.renderClientesTabBar = renderClientesTabBar;
window.filterClients = filterClients;
window.clearClientSearch = clearClientSearch;
window.toggleClientRegionFilter = toggleClientRegionFilter;
window.showMoreClients = showMoreClients;
window.openClientDetailModal = openClientDetailModal;
window.closeClientDetailModal = closeClientDetailModal;
window.openNewClientModal = openNewClientModal;
window.closeNewClientModal = closeNewClientModal;
window.saveNewClient = saveNewClient;
window.handleClientImport = handleClientImport;
window.handleDriveImport = handleDriveImport;
window.handleDriveExportClients = handleDriveExportClients;
window.handleDeleteClient = handleDeleteClient;
window.getCurrentCoordinates = getCurrentCoordinates;
window.handleFormNavigation = handleFormNavigation;
window.injectClientModals = injectClientModals;
window.toggleQuickVisitBox = toggleQuickVisitBox;
window.setQuickVisitAlertOffset = setQuickVisitAlertOffset;
window.syncQuickVisitOffsetHighlight = syncQuickVisitOffsetHighlight;
window.confirmClientVisitCheckIn = confirmClientVisitCheckIn;
window.quickCheckInVisit = quickCheckInVisit;
window.startEditClientQuickNotes = startEditClientQuickNotes;
window.cancelEditClientQuickNotes = cancelEditClientQuickNotes;
window.saveQuickClientNotes = saveQuickClientNotes;
window.copyClientField = copyClientField;
window.openClientMapsRoute = openClientMapsRoute;

// ════════════════════════════════════════════════════════
// LIMPIEZA DE CARTERA (ACTIVO / CERRADO / JUBILADO)
// ════════════════════════════════════════════════════════
let _cleanupState = {
    tab: 'no_order', // 'no_order' | 'all'
    search: '',
    refYear: new Date().getFullYear() - 1,
    prevYear: new Date().getFullYear() - 2,
    noOrderItems: [],
    allItems: [],
    dirty: false
};

function _cleanupGetOrderYear(o) {
    const raw = o && (o.dateISO || o.date);
    if (!raw) return null;
    const s = String(raw).trim();
    let m = s.match(/^(\d{4})-/);
    if (m) return parseInt(m[1], 10);
    m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/);
    if (m) return parseInt(m[3], 10);
    const dt = new Date(s);
    return Number.isNaN(dt.getTime()) ? null : dt.getFullYear();
}

function _injectClientCleanupModal() {
    if (document.getElementById('clientCleanupModal')) return;
    const html = `
        <div id="clientCleanupModal" class="modal-overlay" onclick="if(event.target && event.target.id === 'clientCleanupModal') closeClientCleanupModal()">
            <div class="cleanup-modal-card" role="dialog" aria-modal="true" aria-labelledby="cleanupModalTitle">
                <div class="cleanup-modal-header">
                    <div class="cleanup-header-text">
                        <h2 id="cleanupModalTitle" class="cleanup-modal-title">Limpieza de cartera</h2>
                        <p id="cleanupModalSub" class="cleanup-modal-sub">Todos empiezan como Activo</p>
                    </div>
                    <button type="button" class="cleanup-close-btn" onclick="closeClientCleanupModal()" aria-label="Cerrar">
                        <span class="material-icons-round">close</span>
                    </button>
                </div>

                <div class="cleanup-tabs" role="tablist">
                    <button type="button" id="cleanupTabNoOrder" role="tab" class="cleanup-tab-btn is-active" onclick="switchCleanupTab('no_order')">Sin pedido</button>
                    <button type="button" id="cleanupTabAll" role="tab" class="cleanup-tab-btn" onclick="switchCleanupTab('all')">Todos</button>
                </div>

                <div id="cleanupSearchWrap" class="cleanup-search-wrap" style="display:none;">
                    <span class="material-icons-round cleanup-search-icon">search</span>
                    <input type="search" id="cleanupSearchInput" class="cleanup-search-input" placeholder="Buscar por nombre, código o población..." oninput="filterCleanupList(this.value)">
                </div>

                <div id="cleanupSummaryBar" class="cleanup-summary-bar"></div>

                <div id="cleanupListBody" class="cleanup-list-body"></div>

                <div class="cleanup-modal-footer">
                    <span class="cleanup-footer-hint">Se guarda al instante en cada toque</span>
                    <button type="button" class="cleanup-done-btn" onclick="closeClientCleanupModal()">Listo</button>
                </div>
            </div>
        </div>
    `;
    document.body.insertAdjacentHTML('beforeend', html);
}

function _buildCleanupCardHtml(item) {
    const code = String(item.code || '');
    const codeJs = _jsClientArg(code);
    const st = typeof window.normalizeClientStatus === 'function' ? window.normalizeClientStatus(item.status) : 'activo';
    const amtTxt = item.prevAmount > 0 ? ` · ${Math.round(item.prevAmount).toLocaleString('de-DE')} € en ${_cleanupState.prevYear}` : '';
    const locTxt = item.location || item.province || 'Sin población';
    const badgeCls = st === 'cerrado' ? 'is-closed' : (st === 'jubilado' ? 'is-retired' : 'is-active');
    const badgeLbl = st === 'cerrado' ? 'Cerrado' : (st === 'jubilado' ? 'Jubilado' : 'Activo');

    return `
        <div class="cleanup-client-card is-${st}" data-cleanup-code="${escapeClientHtml(code)}">
            <div class="cleanup-card-top">
                <div class="cleanup-card-info">
                    <div class="cleanup-card-name">${escapeClientHtml(item.name || 'Sin nombre')}</div>
                    <div class="cleanup-card-meta">${escapeClientHtml(code || '---')} · ${escapeClientHtml(locTxt)}${escapeClientHtml(amtTxt)}</div>
                </div>
                <span class="cleanup-state-badge ${badgeCls}">${badgeLbl}</span>
            </div>
            <div class="cleanup-state-btns" role="group" aria-label="Estado de ${escapeClientHtml(item.name || '')}">
                <button type="button" class="cleanup-st-btn ${st === 'activo' ? 'is-sel-activo' : ''}" onclick="setCleanupClientStatus(${codeJs}, 'activo')">Activo</button>
                <button type="button" class="cleanup-st-btn ${st === 'cerrado' ? 'is-sel-cerrado' : ''}" onclick="setCleanupClientStatus(${codeJs}, 'cerrado')">Cerrado</button>
                <button type="button" class="cleanup-st-btn ${st === 'jubilado' ? 'is-sel-jubilado' : ''}" onclick="setCleanupClientStatus(${codeJs}, 'jubilado')">Jubilado</button>
            </div>
        </div>
    `;
}

function _renderCleanupContent() {
    const tabNoOrder = document.getElementById('cleanupTabNoOrder');
    const tabAll = document.getElementById('cleanupTabAll');
    const searchWrap = document.getElementById('cleanupSearchWrap');
    const summaryBar = document.getElementById('cleanupSummaryBar');
    const listBody = document.getElementById('cleanupListBody');
    const subEl = document.getElementById('cleanupModalSub');
    if (!listBody) return;

    const isNoOrder = _cleanupState.tab === 'no_order';
    if (tabNoOrder) {
        tabNoOrder.classList.toggle('is-active', isNoOrder);
        tabNoOrder.textContent = `Sin pedido (${_cleanupState.noOrderItems.length})`;
    }
    if (tabAll) {
        tabAll.classList.toggle('is-active', !isNoOrder);
        tabAll.textContent = `Todos (${_cleanupState.allItems.length})`;
    }
    if (searchWrap) searchWrap.style.display = isNoOrder ? 'none' : 'flex';
    if (subEl) {
        subEl.textContent = isNoOrder
            ? `Con pedido en ${_cleanupState.prevYear} y sin pedido en ${_cleanupState.refYear}`
            : `Marca también cierres ocurridos a mitad de año`;
    }

    const activeList = isNoOrder ? _cleanupState.noOrderItems : _cleanupState.allItems;
    const closedCount = _cleanupState.allItems.filter(i => i.status === 'cerrado').length;
    const retiredCount = _cleanupState.allItems.filter(i => i.status === 'jubilado').length;
    if (summaryBar) {
        summaryBar.innerHTML = `
            <span>Marcados ahora:</span>
            <strong class="is-closed-txt">${closedCount} cerrados</strong>
            <span>·</span>
            <strong class="is-retired-txt">${retiredCount} jubilados</strong>
        `;
    }

    const q = _cleanupState.search.trim().toLowerCase();
    const filtered = (!isNoOrder && q)
        ? activeList.filter(it => it.searchKey.includes(q))
        : activeList;

    if (filtered.length === 0) {
        listBody.innerHTML = `<div class="cleanup-empty">${isNoOrder ? `Todos los clientes de ${_cleanupState.prevYear} repitieron en ${_cleanupState.refYear}.` : 'No hay clientes que coincidan con tu búsqueda.'}</div>`;
        return;
    }

    const visible = (!isNoOrder && !q) ? filtered.slice(0, 80) : filtered;
    let html = visible.map(_buildCleanupCardHtml).join('');
    if (!isNoOrder && !q && filtered.length > 80) {
        html += `<div class="cleanup-empty" style="padding:10px 8px;font-size:12px;">Mostrando los primeros 80 de ${filtered.length}. Usa el buscador para encontrar cualquier tienda al instante.</div>`;
    }
    listBody.innerHTML = html;
}

async function openClientCleanupModal() {
    _injectClientCleanupModal();
    const modal = document.getElementById('clientCleanupModal');
    const listBody = document.getElementById('cleanupListBody');
    if (modal) {
        modal.classList.add('open');
        if (typeof window.syncModalBodyScroll === 'function') window.syncModalBodyScroll();
    }
    if (listBody) {
        listBody.innerHTML = '<div class="cleanup-empty">Cargando clientes...</div>';
    }

    try {
        const [clients, orders] = await Promise.all([
            dataManager.getClients(),
            dataManager.getOrders()
        ]);
        const lookup = dataManager.buildClientLookup(clients || []);

        const now = new Date();
        // Usar siempre el último año cerrado (en enero 2027 -> 2026 vs 2025)
        const refYear = now.getFullYear() - 1;
        const prevYear = refYear - 1;

        const prevByCode = new Map();
        const refSet = new Set();

        (orders || []).forEach(o => {
            const amt = parseFloat(o && o.amount !== undefined ? o.amount : o && o['Importe']) || 0;
            if (amt <= 0) return;
            const yr = _cleanupGetOrderYear(o);
            if (yr !== refYear && yr !== prevYear) return;
            const c = dataManager.resolveClientForOrder(o, lookup);
            if (!c || !c.code) return;
            const code = String(c.code).trim();
            if (yr === refYear) refSet.add(code);
            if (yr === prevYear) prevByCode.set(code, (prevByCode.get(code) || 0) + amt);
        });

        const allItems = [];
        const noOrderItems = [];

        (clients || []).forEach(c => {
            if (!c || !c.code) return;
            if (typeof window.isPlaceholderClient === 'function' && window.isPlaceholderClient(c)) return;
            const code = String(c.code).trim();
            const status = typeof window.normalizeClientStatus === 'function' ? window.normalizeClientStatus(c.status) : 'activo';
            const prevAmount = prevByCode.get(code) || 0;
            const name = c.name || 'Sin nombre';
            const location = c.location || '';
            const province = c.province || '';
            const item = {
                code,
                name,
                location,
                province,
                status,
                prevAmount,
                searchKey: `${code} ${name} ${location} ${province}`.toLowerCase()
            };
            allItems.push(item);
            if (prevAmount > 0 && !refSet.has(code)) {
                noOrderItems.push(item);
            }
        });

        noOrderItems.sort((a, b) => b.prevAmount - a.prevAmount);
        allItems.sort((a, b) => String(a.name).localeCompare(String(b.name), 'es'));

        _cleanupState = {
            tab: 'no_order',
            search: '',
            refYear,
            prevYear,
            noOrderItems,
            allItems,
            dirty: false
        };
        const searchEl = document.getElementById('cleanupSearchInput');
        if (searchEl) searchEl.value = '';
        _renderCleanupContent();
    } catch (e) {
        console.error('Error abriendo Limpieza de cartera:', e);
        if (listBody) listBody.innerHTML = '<div class="cleanup-empty">No se pudieron cargar los clientes.</div>';
    }
}

function closeClientCleanupModal() {
    const modal = document.getElementById('clientCleanupModal');
    if (modal) modal.classList.remove('open');
    if (typeof window.syncModalBodyScroll === 'function') window.syncModalBodyScroll();
    if (_cleanupState.dirty && window.currentView === 'clientes') {
        _cleanupState.dirty = false;
        renderClientes(true);
    }
}

function switchCleanupTab(tab) {
    _cleanupState.tab = tab === 'all' ? 'all' : 'no_order';
    _renderCleanupContent();
}

function filterCleanupList(query) {
    _cleanupState.search = String(query || '');
    _renderCleanupContent();
}

async function setCleanupClientStatus(clientCode, status) {
    const code = String(clientCode || '').trim();
    if (!code || typeof dataManager.saveClientStatus !== 'function') return;
    const norm = typeof window.normalizeClientStatus === 'function' ? window.normalizeClientStatus(status) : 'activo';

    const res = await dataManager.saveClientStatus(code, norm);
    if (!res || !res.success) {
        alert('No se pudo guardar el estado del cliente: ' + ((res && res.message) || 'error desconocido'));
        return;
    }

    _cleanupState.dirty = true;
    const syncArr = (arr) => {
        const it = arr.find(x => String(x.code) === code);
        if (it) it.status = norm;
    };
    syncArr(_cleanupState.noOrderItems);
    syncArr(_cleanupState.allItems);

    const cachedItem = _allClientesCache.find(it => String(it.client?.code || '') === code);
    if (cachedItem && cachedItem.client) {
        cachedItem.client.status = norm;
        cachedItem.client.closed = norm !== 'activo';
    }

    // Actualizar solo la tarjeta pulsada y el resumen para mantener el scroll exacto
    const cards = document.querySelectorAll('.cleanup-client-card');
    const updatedItem = _cleanupState.allItems.find(x => String(x.code) === code);
    if (updatedItem) {
        cards.forEach(card => {
            if (card.dataset.cleanupCode !== code) return;
            card.outerHTML = _buildCleanupCardHtml(updatedItem);
        });
    }
    const summaryBar = document.getElementById('cleanupSummaryBar');
    if (summaryBar) {
        const closedCount = _cleanupState.allItems.filter(i => i.status === 'cerrado').length;
        const retiredCount = _cleanupState.allItems.filter(i => i.status === 'jubilado').length;
        summaryBar.innerHTML = `
            <span>Marcados ahora:</span>
            <strong class="is-closed-txt">${closedCount} cerrados</strong>
            <span>·</span>
            <strong class="is-retired-txt">${retiredCount} jubilados</strong>
        `;
    }
}

window.openClientCleanupModal = openClientCleanupModal;
window.closeClientCleanupModal = closeClientCleanupModal;
window.switchCleanupTab = switchCleanupTab;
window.filterCleanupList = filterCleanupList;
window.setCleanupClientStatus = setCleanupClientStatus;



