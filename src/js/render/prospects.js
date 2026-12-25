/**
 * Lógica de gestión y renderizado de Posibles Clientes (Prospects)
 */

const PROSPECTS_REGIONS = [
    { key: 'ASTURIAS', label: 'Asturias', color: '#2563eb' },
    { key: 'CANTABRIA', label: 'Cantabria', color: '#ef4444' },
    { key: 'LEON', label: 'León', color: '#9333ea' },
    { key: 'GALICIA', label: 'Galicia', color: '#0891b2' }
];

const PROSPECTS_STATUSES = [
    { key: 'nuevo', label: 'Nuevo' },
    { key: 'visitado', label: 'Visitado' },
    { key: 'interesado', label: 'Interesado' },
    { key: 'descartado', label: 'Descartado' }
];

let _allProspectsCache = [];
let _selectedProspectRegion = '';
let _selectedProspectStatus = '';
let _prospectsSearchQuery = '';
let _activeProspectDetailId = null;

function _escPros(value) {
    if (typeof window.escapeHtml === 'function') return window.escapeHtml(value);
    return String(value ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

function _normProsStr(value) {
    return String(value || '')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
        .trim();
}

function _prosRegionLabel(regionKey) {
    const found = PROSPECTS_REGIONS.find(r => r.key === regionKey);
    return found ? found.label : 'Asturias';
}

function _prosStatusLabel(statusKey) {
    const found = PROSPECTS_STATUSES.find(s => s.key === statusKey);
    return found ? found.label : 'Nuevo';
}

function _normalizeProsRegionLocal(province, location, explicitRegion) {
    const exp = String(explicitRegion || '').trim().toUpperCase();
    if (['ASTURIAS', 'CANTABRIA', 'LEON', 'GALICIA'].includes(exp)) return exp;
    if (typeof dataManager !== 'undefined' && typeof dataManager.normalizeProspectRegion === 'function') {
        return dataManager.normalizeProspectRegion(province, location, explicitRegion);
    }
    const text = _normProsStr(`${province || ''} ${location || ''}`);
    if (text.includes('cantabr') || text.includes('santander') || text.includes('torrelavega')) return 'CANTABRIA';
    if (text.includes('leon') || text.includes('ponferrada') || text.includes('palenc')) return 'LEON';
    if (text.includes('galic') || text.includes('lugo') || text.includes('corun') || text.includes('ourens') || text.includes('pontevedr') || text.includes('vigo')) return 'GALICIA';
    return 'ASTURIAS';
}

function _prosTodayISO() {
    const d = new Date();
    const yyyy = d.getFullYear();
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    const dd = String(d.getDate()).padStart(2, '0');
    return `${yyyy}-${mm}-${dd}`;
}

function _prosAddDaysISO(days) {
    const d = new Date();
    d.setDate(d.getDate() + days);
    const yyyy = d.getFullYear();
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    const dd = String(d.getDate()).padStart(2, '0');
    return `${yyyy}-${mm}-${dd}`;
}

function _syncProsBodyScroll() {
    if (typeof window.syncModalBodyScroll === 'function') {
        window.syncModalBodyScroll();
        return;
    }
    const hasOpen = Boolean(document.querySelector('.modal-overlay.open, #navMenu.open'));
    document.body.classList.toggle('no-scroll', hasOpen);
    if (!hasOpen) document.body.style.overflow = '';
}

function _parseProsValidCoords(lat, lng) {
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

function _extractProsPrimaryPhone(raw) {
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

function _parseProsLocalDate(dateStr) {
    if (!dateStr) return null;
    if (dateStr instanceof Date) {
        return Number.isNaN(dateStr.getTime()) ? null : dateStr;
    }
    const raw = String(dateStr).trim();
    if (!raw) return null;
    const isoOnly = raw.match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (isoOnly) {
        return new Date(parseInt(isoOnly[1], 10), parseInt(isoOnly[2], 10) - 1, parseInt(isoOnly[3], 10));
    }
    const esMatch = raw.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/);
    if (esMatch) {
        return new Date(parseInt(esMatch[3], 10), parseInt(esMatch[2], 10) - 1, parseInt(esMatch[1], 10));
    }
    const d = new Date(raw);
    return Number.isNaN(d.getTime()) ? null : d;
}

function _getProsNoteTime(note) {
    const d = _parseProsLocalDate(note && note.date);
    return d ? d.getTime() : 0;
}

function _formatProsDateShort(dateStr) {
    if (!dateStr) return '';
    const m = String(dateStr).match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (m) return `${m[3]}/${m[2]}/${m[1].slice(-2)}`;
    const d = _parseProsLocalDate(dateStr);
    if (!d) return String(dateStr);
    const dd = String(d.getDate()).padStart(2, '0');
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    const yy = String(d.getFullYear()).slice(-2);
    return `${dd}/${mm}/${yy}`;
}

function _formatProsNoteDate(dateStr) {
    if (!dateStr) return '';
    const d = _parseProsLocalDate(dateStr);
    if (!d) return _formatProsDateShort(dateStr);
    try {
        return d.toLocaleDateString('es-ES', { day: '2-digit', month: 'short', year: 'numeric' });
    } catch (e) {
        return _formatProsDateShort(dateStr);
    }
}

function _getProsVisitState(nextVisitDate, status) {
    if (!nextVisitDate || status === 'descartado') return null;
    const today = _prosTodayISO();
    const clean = String(nextVisitDate).slice(0, 10);
    if (clean < today) return 'overdue';
    if (clean === today) return 'today';
    return 'upcoming';
}

function _prosToast(message, isError = false) {
    if (!isError && typeof window.showToast === 'function') {
        window.showToast(message);
        return;
    }
    let toast = document.getElementById('prosFloatingToast');
    if (toast) toast.remove();
    toast = document.createElement('div');
    toast.id = 'prosFloatingToast';
    toast.className = 'pros-toast' + (isError ? ' is-error' : '');
    toast.textContent = String(message || '');
    document.body.appendChild(toast);
    setTimeout(() => {
        if (toast && toast.parentNode) toast.remove();
    }, 3000);
}

function _refreshOriginAfterProspectChange() {
    const view = window.currentView;
    if (view === 'mapa' && typeof window.renderMapa === 'function') return window.renderMapa(true);
    if (view === 'dash' && typeof window.renderDash === 'function') return window.renderDash(true);
    if (view === 'clientes' && typeof window.renderClientes === 'function') return window.renderClientes(true);
    if (view === 'alertas' && typeof window.renderAlertas === 'function') return window.renderAlertas(true);
    if (view === 'ideas' && typeof window.renderIdeas === 'function') return window.renderIdeas(true);
    return renderPosibles(true);
}

function _buildClientesTabBarFallback(activeTab, total) {
    const badgeHtml = Number.isFinite(total) && total >= 0
        ? `<span class="clients-seg-badge">${total}</span>`
        : '';
    return `
        <div class="clients-seg-tabs" role="tablist" aria-label="Cambiar entre clientes y posibles">
            <button type="button" class="clients-seg-btn ${activeTab === 'clientes' ? 'is-active' : ''}" role="tab" aria-selected="${activeTab === 'clientes'}" onclick="if(typeof renderClientes==='function') renderClientes()">
                <span class="material-icons-round">people</span>
                <span>Clientes</span>
            </button>
            <button type="button" class="clients-seg-btn ${activeTab === 'posibles' ? 'is-active' : ''}" role="tab" aria-selected="${activeTab === 'posibles'}" onclick="if(typeof renderPosibles==='function') renderPosibles()">
                <span class="material-icons-round">person_search</span>
                <span>Posibles</span>
                ${badgeHtml}
            </button>
        </div>
    `;
}

function _computeProspectCounts(list) {
    const regionCounts = { ASTURIAS: 0, CANTABRIA: 0, LEON: 0, GALICIA: 0 };
    const statusCounts = { '': list.length, nuevo: 0, visitado: 0, interesado: 0, descartado: 0 };
    let dueCount = 0;

    list.forEach(p => {
        const reg = _normalizeProsRegionLocal(p.province, p.location, p.region);
        regionCounts[reg] = (regionCounts[reg] || 0) + 1;
        const st = PROSPECTS_STATUSES.some(s => s.key === p.status) ? p.status : 'nuevo';
        statusCounts[st] = (statusCounts[st] || 0) + 1;
        const vState = _getProsVisitState(p.nextVisitDate, st);
        if (vState === 'today' || vState === 'overdue') dueCount++;
    });

    return { regionCounts, statusCounts, dueCount };
}

function _sortProspects(list) {
    return list.slice().sort((a, b) => {
        const lA = String(a?.location || '').trim();
        const lB = String(b?.location || '').trim();
        const locCmp = lA.localeCompare(lB, 'es', { sensitivity: 'base' });
        if (locCmp !== 0) return locCmp;
        const nA = String(a?.name || '').trim();
        const nB = String(b?.name || '').trim();
        return nA.localeCompare(nB, 'es', { sensitivity: 'base' });
    });
}

function _buildProspectsToolbarHtml(list, hasPending) {
    const total = list.length;
    const { regionCounts, dueCount } = _computeProspectCounts(list);
    const totalLabel = `${total} ${total === 1 ? 'posible' : 'posibles'}`;
    const subLabel = dueCount > 0
        ? `· ${dueCount} ${dueCount === 1 ? 'aviso hoy' : 'avisos hoy'}`
        : '· En seguimiento';

    const distBarHtml = total > 0
        ? PROSPECTS_REGIONS.map(r => {
            const cnt = regionCounts[r.key] || 0;
            if (cnt <= 0) return '';
            const cls = `is-${r.key.toLowerCase()}`;
            return `<span class="pros-dist-seg ${cls}" style="flex-grow: ${cnt};" title="${_escPros(r.label)}: ${cnt}"></span>`;
        }).join('')
        : '';

    const regionPillsHtml = PROSPECTS_REGIONS.map(r => {
        const cnt = regionCounts[r.key] || 0;
        const isActive = _selectedProspectRegion === r.key;
        return `
            <button type="button"
                    class="pros-region-pill ${isActive ? 'is-active' : ''}"
                    data-region="${r.key}"
                    aria-pressed="${isActive}"
                    onclick="toggleProspectRegionFilter(this.dataset.region)">
                <span class="pros-region-name">${_escPros(r.label)}</span>
                <span class="pros-region-count">${cnt}</span>
            </button>
        `;
    }).join('');

    const pendingBannerHtml = hasPending ? `
        <div class="pros-pending-banner">
            <div class="pros-pending-info">
                <span class="material-icons-round">cloud_off</span>
                <span>Cambios pendientes de subir a Drive</span>
            </div>
            <button type="button" class="pros-pending-btn" onclick="window.toggleProspectsSync(this)">
                <span class="material-icons-round" style="font-size: 14px;">sync</span>
                <span>Subir</span>
            </button>
        </div>
    ` : '';

    return `
        <div class="pros-toolbar" id="prosToolbar">
            <div class="pros-toolbar-top">
                <div class="pros-summary-block">
                    <div class="pros-summary-text">
                        <span class="pros-summary-count">${_escPros(totalLabel)}</span>
                        <span class="pros-summary-sub">${_escPros(subLabel)}</span>
                    </div>
                    <div class="pros-dist-bar" aria-label="Distribución por zona">
                        ${distBarHtml}
                    </div>
                </div>
                <div class="pros-toolbar-actions">
                    <button type="button"
                            id="prosSyncBtn"
                            class="pros-btn-sync ${hasPending ? 'has-pending' : ''}"
                            title="${hasPending ? 'Sincronizar cambios pendientes con Google Drive' : 'Sincronizar con Google Drive'}"
                            aria-label="Sincronizar con Google Drive"
                            onclick="window.toggleProspectsSync(this)">
                        <span class="material-icons-round">sync</span>
                        ${hasPending ? '<span class="pros-sync-dot"></span>' : ''}
                    </button>
                    <button type="button" class="pros-btn-new" onclick="window.openNewProspectModal()">
                        <span class="material-icons-round">add</span>
                        <span>Nuevo</span>
                    </button>
                </div>
            </div>
            <div class="pros-region-row" role="group" aria-label="Filtrar por comunidad">
                ${regionPillsHtml}
            </div>
            ${pendingBannerHtml}
        </div>
    `;
}

function _buildProspectsStatusRowHtml(list) {
    const regionFiltered = _selectedProspectRegion
        ? list.filter(p => _normalizeProsRegionLocal(p.province, p.location, p.region) === _selectedProspectRegion)
        : list;
    const { statusCounts } = _computeProspectCounts(regionFiltered);

    const pills = [
        { key: '', label: 'Todos' },
        ...PROSPECTS_STATUSES
    ];

    return pills.map(s => {
        const active = _selectedProspectStatus === s.key;
        const cnt = statusCounts[s.key] || 0;
        return `
            <button type="button"
                    class="pros-status-pill ${active ? 'is-active' : ''}"
                    data-status="${s.key}"
                    aria-pressed="${active}"
                    onclick="toggleProspectStatusFilter(this.dataset.status)">
                <span>${_escPros(s.label)}</span>
                <span class="pros-status-pill-count">${cnt}</span>
            </button>
        `;
    }).join('');
}

function _buildProspectsListHtml() {
    const q = _normProsStr(_prospectsSearchQuery);
    const hasRegion = Boolean(_selectedProspectRegion);
    const hasStatus = Boolean(_selectedProspectStatus);
    const hasFilter = Boolean(q || hasRegion || hasStatus);

    if (_allProspectsCache.length === 0) {
        return `
            <div class="pros-empty-box">
                <span class="material-icons-round">person_search</span>
                <p class="pros-empty-title">Aún no tienes posibles clientes</p>
                <p class="pros-empty-sub">Añade tiendas en prospección para hacer seguimiento, programar avisos y convertirlas en clientes.</p>
                <button type="button" class="pros-btn-new" style="margin-top: 6px; min-height: 44px; padding: 0 18px;" onclick="window.openNewProspectModal()">
                    <span class="material-icons-round">add</span>
                    <span>Añadir primer posible</span>
                </button>
            </div>
        `;
    }

    const filtered = _allProspectsCache.filter(p => {
        if (hasRegion && _normalizeProsRegionLocal(p.province, p.location, p.region) !== _selectedProspectRegion) return false;
        const st = PROSPECTS_STATUSES.some(s => s.key === p.status) ? p.status : 'nuevo';
        if (hasStatus && st !== _selectedProspectStatus) return false;
        if (q) {
            const haystack = _normProsStr(`${p.name || ''} ${p.location || ''} ${p.province || ''} ${p.region || ''} ${p.address || ''} ${p.contact || ''} ${p.phone || ''} ${p.email || ''} ${p.notes || ''}`);
            if (!haystack.includes(q)) return false;
        }
        return true;
    });

    if (filtered.length === 0) {
        return `
            <div class="pros-empty-box">
                <span class="material-icons-round">filter_alt_off</span>
                <p class="pros-empty-title">Sin coincidencias</p>
                <p class="pros-empty-sub">No hay posibles clientes con los filtros o la búsqueda actual.</p>
                ${hasFilter ? `
                    <button type="button" class="pro-btn-secondary-action" style="margin-top: 4px; padding: 0 16px;" onclick="clearProspectFilters()">
                        <span class="material-icons-round">restart_alt</span>
                        <span>Limpiar filtros</span>
                    </button>
                ` : ''}
            </div>
        `;
    }

    const groupMap = new Map();
    const groups = [];
    filtered.forEach(p => {
        const rawLoc = String(p.location || '').trim();
        const locKey = _normProsStr(rawLoc) || '__sin_ubicacion__';
        const locLabel = rawLoc ? rawLoc.toUpperCase() : 'SIN POBLACIÓN';
        if (!groupMap.has(locKey)) {
            const grp = { key: locKey, label: locLabel, items: [] };
            groupMap.set(locKey, grp);
            groups.push(grp);
        }
        groupMap.get(locKey).items.push(p);
    });

    return groups.map(group => {
        const cardsHtml = group.items.map(p => {
            const regKey = _normalizeProsRegionLocal(p.province, p.location, p.region);
            const regLabel = _prosRegionLabel(regKey);
            const stKey = PROSPECTS_STATUSES.some(s => s.key === p.status) ? p.status : 'nuevo';
            const stLabel = _prosStatusLabel(stKey);
            const notesCount = Array.isArray(p.notesHistory) ? p.notesHistory.length : 0;
            const visitState = _getProsVisitState(p.nextVisitDate, stKey);
            const visitDateText = p.nextVisitDate ? _formatProsDateShort(p.nextVisitDate) : '';
            const visitBadgeText = visitState === 'overdue'
                ? `Vencido ${visitDateText}`
                : (visitState === 'today' ? 'Visitar HOY' : visitDateText);
            const visitIcon = visitState === 'overdue' ? 'warning' : (visitState === 'today' ? 'notifications_active' : 'event');

            return `
                <div class="pros-card ${stKey === 'descartado' ? 'is-discarded' : ''}"
                     role="button"
                     tabindex="0"
                     data-id="${_escPros(p.id)}"
                     onclick="window.openProspectDetailModal(this.dataset.id)"
                     onkeydown="if(event.key==='Enter'||event.key===' '){event.preventDefault();window.openProspectDetailModal(this.dataset.id);}">
                    <div class="pros-card-body">
                        <div class="pros-card-top">
                            <span class="pros-card-name">${_escPros(p.name || 'Sin nombre')}</span>
                        </div>
                        <div class="pros-card-meta">
                            <span class="pros-chip pros-chip-region-${regKey}">${_escPros(regLabel)}</span>
                            <span class="pros-chip pros-chip-status-${stKey}">${_escPros(stLabel)}</span>
                            ${p.contact ? `
                                <span class="pros-chip pros-chip-contact">
                                    <span class="material-icons-round">person</span>
                                    <span>${_escPros(p.contact)}</span>
                                </span>
                            ` : ''}
                            ${visitDateText && stKey !== 'descartado' ? `
                                <span class="pros-chip pros-chip-visit ${visitState ? 'is-' + visitState : ''}">
                                    <span class="material-icons-round">${visitIcon}</span>
                                    <span>${_escPros(visitBadgeText)}</span>
                                </span>
                            ` : ''}
                            ${notesCount > 0 ? `
                                <span class="pros-chip pros-chip-notes" title="${notesCount} ${notesCount === 1 ? 'nota' : 'notas'}">
                                    <span class="material-icons-round">sticky_note_2</span>
                                    <span>${notesCount}</span>
                                </span>
                            ` : ''}
                        </div>
                    </div>
                    <span class="material-icons-round pros-card-chevron">chevron_right</span>
                </div>
            `;
        }).join('');

        return `
            <div class="pro-loc-group">
                <div class="pro-loc-divider">
                    <span class="pro-loc-divider-left">
                        <span class="material-icons-round">place</span>
                        <span>${_escPros(group.label)}</span>
                    </span>
                    <span class="pro-loc-divider-count">${group.items.length}</span>
                </div>
                ${cardsHtml}
            </div>
        `;
    }).join('');
}

async function renderPosibles(isBack = false) {
    if (!isBack) {
        _selectedProspectRegion = '';
        _selectedProspectStatus = '';
        _prospectsSearchQuery = '';
    }
    if (typeof updateHistoryState === 'function') updateHistoryState('posibles', isBack);

    const app = document.getElementById('app');
    if (!app) return;

    const headerHtml = typeof getCommonHeaderHtml === 'function'
        ? getCommonHeaderHtml('Clientes')
        : '';
    const bottomNavHtml = typeof renderBottomNav === 'function' ? renderBottomNav('clientes') : '';

    try {
        const rawProspects = (typeof dataManager !== 'undefined' && typeof dataManager.getProspects === 'function')
            ? await dataManager.getProspects()
            : [];
        _allProspectsCache = _sortProspects(Array.isArray(rawProspects) ? rawProspects.filter(Boolean) : []);

        let hasPending = false;
        try {
            if (typeof dataManager !== 'undefined' && typeof dataManager.hasPendingProspectSync === 'function') {
                hasPending = Boolean(await dataManager.hasPendingProspectSync());
            }
        } catch (e) {
            hasPending = false;
        }

        const tabBarHtml = typeof window.renderClientesTabBar === 'function'
            ? window.renderClientesTabBar('posibles', _allProspectsCache.length)
            : _buildClientesTabBarFallback('posibles', _allProspectsCache.length);

        const toolbarHtml = _buildProspectsToolbarHtml(_allProspectsCache, hasPending);
        const statusRowHtml = _buildProspectsStatusRowHtml(_allProspectsCache);
        const listHtml = _buildProspectsListHtml();

        const mainHtml = `
            <main class="pros-main view-enter">
                ${tabBarHtml}
                ${toolbarHtml}
                <div class="pro-search-bar" style="margin-bottom: 8px;">
                    <span class="material-icons-round pro-search-icon">search</span>
                    <input type="text"
                           id="prospectSearchInput"
                           class="pro-search-input"
                           value="${_escPros(_prospectsSearchQuery)}"
                           placeholder="Buscar posible, población, contacto..."
                           oninput="filterProspects(this.value)"
                           onkeydown="if(event.key==='Enter') this.blur()">
                    <div class="pro-search-actions">
                        <button type="button"
                                id="clearProspectSearchBtn"
                                class="pro-search-clear-btn"
                                style="display: ${_prospectsSearchQuery ? 'inline-flex' : 'none'};"
                                onclick="clearProspectSearch()"
                                title="Borrar búsqueda">
                            <span class="material-icons-round">close</span>
                        </button>
                        <button type="button"
                                class="pro-search-mic-btn"
                                onclick="window.toggleVoiceDictation('prospectSearchInput', this)"
                                title="Buscar por voz">
                            <span class="material-icons-round">mic</span>
                        </button>
                    </div>
                </div>
                <div id="prosStatusRow" class="pros-status-row" role="group" aria-label="Filtrar por estado">
                    ${statusRowHtml}
                </div>
                <div id="prospectsList" class="pros-list">
                    ${listHtml}
                </div>
            </main>
        `;

        app.innerHTML = headerHtml + mainHtml + bottomNavHtml;
        injectProspectModals();

        if (typeof window.restoreScroll === 'function') window.restoreScroll();
        if (typeof window.initClearableInputs === 'function') window.initClearableInputs(app);
        if (typeof window.activeCurrentNav === 'function') window.activeCurrentNav('clientes');
    } catch (err) {
        console.error('Error cargando posibles clientes:', err);
        const tabBarHtml = typeof window.renderClientesTabBar === 'function'
            ? window.renderClientesTabBar('posibles')
            : _buildClientesTabBarFallback('posibles');
        app.innerHTML = headerHtml + `
            <main class="pros-main view-enter">
                ${tabBarHtml}
                <div class="pros-empty-box">
                    <span class="material-icons-round" style="color: #ef4444;">error_outline</span>
                    <p class="pros-empty-title">Error cargando posibles clientes</p>
                    <p class="pros-empty-sub">${_escPros((err && err.message) || 'No se pudieron leer los datos locales.')}</p>
                    <button type="button" class="pros-btn-new" style="margin-top: 6px; min-height: 44px; padding: 0 18px;" onclick="renderPosibles(true)">
                        <span class="material-icons-round">refresh</span>
                        <span>Reintentar</span>
                    </button>
                </div>
            </main>
        ` + bottomNavHtml;
        if (typeof window.activeCurrentNav === 'function') window.activeCurrentNav('clientes');
    }
}

function _rerenderProspectsFiltered() {
    const statusRow = document.getElementById('prosStatusRow');
    if (statusRow) statusRow.innerHTML = _buildProspectsStatusRowHtml(_allProspectsCache);

    document.querySelectorAll('.pros-region-pill').forEach(btn => {
        const isActive = btn.dataset.region === _selectedProspectRegion;
        btn.classList.toggle('is-active', isActive);
        btn.setAttribute('aria-pressed', String(isActive));
    });

    const listEl = document.getElementById('prospectsList');
    if (listEl) listEl.innerHTML = _buildProspectsListHtml();
}

function toggleProspectRegionFilter(region) {
    _selectedProspectRegion = (_selectedProspectRegion === region) ? '' : String(region || '');
    _rerenderProspectsFiltered();
}

function toggleProspectStatusFilter(status) {
    const next = String(status || '');
    _selectedProspectStatus = (_selectedProspectStatus === next && next !== '') ? '' : next;
    _rerenderProspectsFiltered();
}

function filterProspects(query) {
    _prospectsSearchQuery = String(query ?? '');
    if (typeof toggleClearSearch === 'function') {
        toggleClearSearch('prospectSearchInput', 'clearProspectSearchBtn');
    }
    const listEl = document.getElementById('prospectsList');
    if (listEl) listEl.innerHTML = _buildProspectsListHtml();
}

function clearProspectSearch() {
    if (typeof clearSearchField === 'function') {
        clearSearchField('prospectSearchInput', 'clearProspectSearchBtn', () => filterProspects(''));
    } else {
        const el = document.getElementById('prospectSearchInput');
        if (el) el.value = '';
        filterProspects('');
    }
}

function clearProspectFilters() {
    _selectedProspectRegion = '';
    _selectedProspectStatus = '';
    _prospectsSearchQuery = '';
    const el = document.getElementById('prospectSearchInput');
    if (el) el.value = '';
    if (typeof toggleClearSearch === 'function') toggleClearSearch('prospectSearchInput', 'clearProspectSearchBtn');
    _rerenderProspectsFiltered();
}

async function toggleProspectsSync(btnEl = null) {
    if (typeof dataManager === 'undefined' || typeof dataManager.syncProspectsWithDrive !== 'function') {
        _prosToast('Sincronización con Drive no disponible todavía', true);
        return;
    }
    const btn = (btnEl && btnEl.closest) ? btnEl.closest('button') : document.getElementById('prosSyncBtn');
    if (btn && btn.classList.contains('is-syncing')) return;
    if (btn) {
        btn.classList.add('is-syncing');
        btn.disabled = true;
    }

    try {
        const res = await dataManager.syncProspectsWithDrive();
        if (res && res.success) {
            _prosToast(res.message || `Sincronizados ${res.count ?? _allProspectsCache.length} posibles con Drive`);
            await renderPosibles(true);
        } else {
            _prosToast((res && res.message) || 'No se pudo sincronizar con Drive', true);
        }
    } catch (e) {
        _prosToast('Sin conexión con Drive. Tus cambios siguen guardados en el móvil.', true);
    } finally {
        if (btn) {
            btn.classList.remove('is-syncing');
            btn.disabled = false;
        }
    }
}

function injectProspectModals() {
    if (document.getElementById('prospectDetailModal')) return;

    const html = `
        <div id="prospectDetailModal" class="modal-overlay" onclick="if(event.target===this) closeProspectDetailModal()">
            <div class="modal-content">
                <div id="modal-prospect-content"></div>
            </div>
        </div>

        <div id="newProspectModal" class="modal-overlay" onclick="if(event.target===this) closeNewProspectModal()">
            <div class="modal-content">
                <div style="display: flex; flex-direction: column; flex: 1 1 auto; min-height: 0; height: 100%; overflow: hidden;">
                    <div class="cd-header" style="align-items: center;">
                        <div class="cd-header-left">
                            <h2 id="newProspectModalTitle" class="cd-client-name" style="font-size: 18px;">Nuevo Posible Cliente</h2>
                            <div class="cd-contact-sub" style="margin-top: 3px;">Prospección y seguimiento</div>
                        </div>
                        <button type="button" class="cd-header-close-btn" onclick="closeNewProspectModal()" aria-label="Cerrar formulario">
                            <span class="material-icons-round">close</span>
                        </button>
                    </div>

                    <form id="newProspectForm" onsubmit="event.preventDefault(); saveProspectForm();" style="display: flex; flex-direction: column; flex: 1 1 auto; min-height: 0; overflow: hidden;">
                        <div class="pro-modal-body" style="flex: 1 1 auto; min-height: 0; overflow-y: auto;">
                            <input type="hidden" id="npId" value="">
                            <input type="hidden" id="npRegion" value="ASTURIAS">
                            <input type="hidden" id="npStatus" value="nuevo">

                            <div class="pro-section-card">
                                <div class="pro-section-head">
                                    <div class="pro-section-title">
                                        <span class="material-icons-round">storefront</span>
                                        <span>Datos principales</span>
                                    </div>
                                </div>
                                <div style="margin-bottom: 10px;">
                                    <label class="pro-field-label" for="npName">Nombre de tienda *</label>
                                    <input type="text" id="npName" class="pro-clean-input" style="margin-bottom: 0;" placeholder="Ej: Deportes Norte" required>
                                </div>
                                <div style="margin-bottom: 10px;">
                                    <label class="pro-field-label" for="npLocation">Población *</label>
                                    <input type="text" id="npLocation" class="pro-clean-input" style="margin-bottom: 0;" placeholder="Ej: Gijón" required>
                                </div>
                                <div>
                                    <label class="pro-field-label">Comunidad *</label>
                                    <div class="pros-chip-picker" id="npRegionPicker">
                                        ${PROSPECTS_REGIONS.map(r => `
                                            <button type="button" class="pros-picker-btn" data-region="${r.key}" onclick="selectNewProspectRegion(this.dataset.region)">${_escPros(r.label)}</button>
                                        `).join('')}
                                    </div>
                                </div>
                            </div>

                            <div class="pro-section-card">
                                <div class="pro-section-head">
                                    <div class="pro-section-title">
                                        <span class="material-icons-round">contact_phone</span>
                                        <span>Contacto y dirección</span>
                                    </div>
                                </div>
                                <div style="margin-bottom: 10px;">
                                    <label class="pro-field-label" for="npAddress">Dirección</label>
                                    <input type="text" id="npAddress" class="pro-clean-input" style="margin-bottom: 0;" placeholder="Calle, número...">
                                </div>
                                <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 10px; margin-bottom: 10px;">
                                    <div>
                                        <label class="pro-field-label" for="npProvince">Provincia</label>
                                        <input type="text" id="npProvince" class="pro-clean-input" style="margin-bottom: 0;" placeholder="Opcional">
                                    </div>
                                    <div>
                                        <label class="pro-field-label" for="npContact">Contacto</label>
                                        <input type="text" id="npContact" class="pro-clean-input" style="margin-bottom: 0;" placeholder="Nombre">
                                    </div>
                                </div>
                                <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 10px; margin-bottom: 10px;">
                                    <div>
                                        <label class="pro-field-label" for="npPhone">Teléfono</label>
                                        <input type="tel" id="npPhone" class="pro-clean-input" style="margin-bottom: 0;" inputmode="tel" placeholder="600000000">
                                    </div>
                                    <div>
                                        <label class="pro-field-label" for="npEmail">Email</label>
                                        <input type="email" id="npEmail" class="pro-clean-input" style="margin-bottom: 0;" placeholder="tienda@correo.es">
                                    </div>
                                </div>
                                <div>
                                    <label class="pro-field-label">Estado</label>
                                    <div class="pros-chip-picker" id="npStatusPicker">
                                        ${PROSPECTS_STATUSES.map(s => `
                                            <button type="button" class="pros-picker-btn" data-status="${s.key}" onclick="selectNewProspectStatus(this.dataset.status)">${_escPros(s.label)}</button>
                                        `).join('')}
                                    </div>
                                </div>
                            </div>

                            <div class="pro-section-card">
                                <div class="pro-section-head">
                                    <div class="pro-section-title">
                                        <span class="material-icons-round">my_location</span>
                                        <span>Ubicación GPS</span>
                                    </div>
                                    <button type="button" class="pro-btn-gps-route" id="npCaptureGpsBtn" onclick="captureProspectGps()">
                                        <span class="material-icons-round" style="font-size: 15px;">gps_fixed</span>
                                        <span>Capturar mi ubicación GPS</span>
                                    </button>
                                </div>
                                <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 10px;">
                                    <div>
                                        <label class="pro-field-label" for="npLat">Latitud</label>
                                        <input type="text" id="npLat" class="pro-clean-input" style="margin-bottom: 0;" inputmode="decimal" placeholder="43.xxxx">
                                    </div>
                                    <div>
                                        <label class="pro-field-label" for="npLng">Longitud</label>
                                        <input type="text" id="npLng" class="pro-clean-input" style="margin-bottom: 0;" inputmode="decimal" placeholder="-5.xxxx">
                                    </div>
                                </div>
                            </div>

                            <div class="pro-section-card">
                                <div class="pro-section-head">
                                    <div class="pro-section-title">
                                        <span class="material-icons-round">notifications_active</span>
                                        <span>Próxima visita / Alerta</span>
                                    </div>
                                </div>
                                <div style="margin-bottom: 10px;">
                                    <label class="pro-field-label" for="npNextVisitDate">Fecha de próxima visita</label>
                                    <input type="date" id="npNextVisitDate" class="cd-visit-date-input">
                                </div>
                                <div>
                                    <label class="pro-field-label" for="npNextVisitNote">Recordatorio de la alerta</label>
                                    <input type="text" id="npNextVisitNote" class="pro-clean-input" style="margin-bottom: 0;" placeholder="Ej: Llevar catálogo de verano">
                                </div>
                            </div>

                            <div class="pro-section-card" id="npInitialNoteCard">
                                <div class="pro-section-head">
                                    <div class="pro-section-title">
                                        <span class="material-icons-round">sticky_note_2</span>
                                        <span>Nota inicial</span>
                                    </div>
                                    <button type="button" class="pro-mini-pill-btn" onclick="window.toggleVoiceDictation('npInitialNote', this)">
                                        <span class="material-icons-round">mic</span>
                                        <span>Dictar</span>
                                    </button>
                                </div>
                                <textarea id="npInitialNote" class="pro-notes-textarea" rows="2" placeholder="Primeras impresiones, horarios, interés..."></textarea>
                            </div>
                        </div>

                        <div class="pros-form-footer">
                            <button type="button" class="pro-btn-secondary-action" onclick="closeNewProspectModal()">
                                <span class="material-icons-round">close</span>
                                <span>Cancelar</span>
                            </button>
                            <button type="submit" id="npSubmitBtn" class="pro-btn-primary-action">
                                <span class="material-icons-round">save</span>
                                <span>Guardar</span>
                            </button>
                        </div>
                    </form>
                </div>
            </div>
        </div>
    `;
    document.body.insertAdjacentHTML('beforeend', html);
}

async function copyProspectField(text, label, el) {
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
        _prosToast(`${label} copiado`);
        if (el) {
            el.classList.add('cd-copied-flash');
            setTimeout(() => el.classList.remove('cd-copied-flash'), 800);
        }
    } catch (e) {
        _prosToast('No se pudo copiar', true);
    }
}

async function performProspectAction(action, id) {
    try {
        const p = await dataManager.getProspectById(id);
        if (!p) return _prosToast('Posible cliente no encontrado', true);

        const rawPhone = _extractProsPrimaryPhone(p.phone);
        const waDigits = rawPhone.replace(/\D/g, '');
        const email = String(p.email || '').trim();

        if (action === 'whatsapp') {
            if (!/\d{6,}/.test(waDigits)) return;
            if (typeof window.openAppWhatsApp === 'function') window.openAppWhatsApp(waDigits);
            else if (typeof window.openWhatsApp === 'function') window.openWhatsApp(waDigits);
            else window.open(`https://wa.me/${waDigits.length === 9 ? '34' + waDigits : waDigits}`, '_blank', 'noopener,noreferrer');
        } else if (action === 'phone') {
            if (!/\d{6,}/.test(waDigits)) return;
            window.location.href = `tel:${rawPhone}`;
        } else if (action === 'mail') {
            if (!email) return;
            if (typeof window.openAppEmail === 'function') window.openAppEmail(email);
            else if (typeof window.openMail === 'function') window.openMail(email);
            else window.location.href = `mailto:${encodeURIComponent(email)}`;
        } else if (action === 'maps') {
            const coords = _parseProsValidCoords(p.lat, p.lng);
            if (coords) {
                window.open(`https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(coords.lat)},${encodeURIComponent(coords.lng)}`, '_blank', 'noopener,noreferrer');
                return;
            }
            const q = [p.address, p.location, p.province || _prosRegionLabel(p.region)].filter(Boolean).join(', ');
            if (q) window.open(`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(q)}`, '_blank', 'noopener,noreferrer');
        }
    } catch (e) {
        console.error('Error en acción de posible cliente:', e);
        _prosToast('No se pudo completar la acción', true);
    }
}

function _buildProspectNotesListHtml(p) {
    const notes = Array.isArray(p.notesHistory) ? p.notesHistory.slice() : [];
    notes.sort((a, b) => _getProsNoteTime(b) - _getProsNoteTime(a));

    if (notes.length === 0) {
        return '<p class="cd-empty-history" style="padding: 8px 0;">Sin notas registradas todavía</p>';
    }

    return notes.map(n => `
        <div class="pros-note-item">
            <div class="pros-note-item-content">
                <div class="pros-note-date">${_escPros(_formatProsNoteDate(n.date) || 'Fecha s/d')}</div>
                <div class="pros-note-text">${_escPros(n.text || '')}</div>
            </div>
            <button type="button"
                    class="pros-note-del-btn"
                    title="Eliminar nota"
                    aria-label="Eliminar nota"
                    data-prospect-id="${_escPros(p.id)}"
                    data-note-id="${_escPros(n.id)}"
                    onclick="deleteProspectNoteEntry(this.dataset.prospectId, this.dataset.noteId)">
                <span class="material-icons-round">delete_outline</span>
            </button>
        </div>
    `).join('');
}

async function openProspectDetailModal(id) {
    injectProspectModals();
    const p = (typeof dataManager !== 'undefined' && typeof dataManager.getProspectById === 'function')
        ? await dataManager.getProspectById(id)
        : null;
    if (!p) {
        _prosToast('Posible cliente no encontrado', true);
        return;
    }

    _activeProspectDetailId = p.id;
    const modal = document.getElementById('prospectDetailModal');
    const content = document.getElementById('modal-prospect-content');
    if (!modal || !content) return;

    const regKey = _normalizeProsRegionLocal(p.province, p.location, p.region);
    const regLabel = _prosRegionLabel(regKey);
    const stKey = PROSPECTS_STATUSES.some(s => s.key === p.status) ? p.status : 'nuevo';
    const cleanPhone = _extractProsPrimaryPhone(p.phone);
    const waDigits = cleanPhone.replace(/\D/g, '');
    const hasPhone = /\d{6,}/.test(waDigits);
    const cleanEmail = String(p.email || '').trim();
    const hasEmail = Boolean(cleanEmail);
    const locLine = [p.location, p.province, regLabel].filter(Boolean).join(' · ') || regLabel;
    const mapsFallback = [p.address, p.location, p.province || regLabel].filter(Boolean).join(', ');
    const validCoords = _parseProsValidCoords(p.lat, p.lng);
    const hasMaps = Boolean(validCoords || mapsFallback);
    const safeIdJs = JSON.stringify(String(p.id));

    const visitState = _getProsVisitState(p.nextVisitDate, stKey);
    const visitDateFmt = p.nextVisitDate ? _formatProsDateShort(p.nextVisitDate) : '';
    const visitBannerTitle = visitState === 'overdue'
        ? `Visita vencida · ${visitDateFmt}`
        : (visitState === 'today' ? `¡Aviso para HOY! · ${visitDateFmt}` : `Próxima visita: ${visitDateFmt}`);
    const visitBannerIcon = visitState === 'overdue' ? 'warning' : (visitState === 'today' ? 'notifications_active' : 'event');

    const corpBtnsHtml = (typeof window.renderCorpActionBtn === 'function')
        ? `
            <div class="app-corp-row">
                ${window.renderCorpActionBtn({
                    type: 'whatsapp',
                    onclick: hasPhone ? `window.performProspectAction('whatsapp', ${safeIdJs})` : '',
                    label: 'WhatsApp',
                    title: 'Abrir WhatsApp',
                    disabled: !hasPhone,
                    compact: true
                })}
                ${window.renderCorpActionBtn({
                    type: 'phone',
                    onclick: hasPhone ? `window.performProspectAction('phone', ${safeIdJs})` : '',
                    label: 'Llamar',
                    title: 'Llamar',
                    disabled: !hasPhone,
                    compact: true
                })}
                ${window.renderCorpActionBtn({
                    type: 'mail',
                    onclick: hasEmail ? `window.performProspectAction('mail', ${safeIdJs})` : '',
                    label: 'Email',
                    title: 'Enviar correo',
                    disabled: !hasEmail,
                    compact: true
                })}
                ${window.renderCorpActionBtn({
                    type: 'maps',
                    onclick: hasMaps ? `window.performProspectAction('maps', ${safeIdJs})` : '',
                    label: 'Cómo llegar',
                    title: 'Cómo llegar en Google Maps',
                    disabled: !hasMaps,
                    compact: true
                })}
            </div>
        `
        : '';

    const statusBarHtml = PROSPECTS_STATUSES.map(s => `
        <button type="button"
                class="pros-quick-status-btn ${stKey === s.key ? 'is-active' : ''}"
                data-prospect-id="${_escPros(p.id)}"
                data-status="${s.key}"
                onclick="updateProspectQuickStatus(this.dataset.prospectId, this.dataset.status)">
            ${_escPros(s.label)}
        </button>
    `).join('');

    const notesCount = Array.isArray(p.notesHistory) ? p.notesHistory.length : 0;

    content.innerHTML = `
        <div class="cd-header">
            <div class="cd-header-left">
                <h2 class="cd-client-name">${_escPros(p.name || 'Sin nombre')}</h2>
                <div class="pros-modal-badges">
                    <span class="pros-header-pill is-prospect-tag">POSIBLE</span>
                    <span class="pros-header-pill">${_escPros(regLabel)}</span>
                    ${p.location ? `<span class="pros-header-pill" style="background: rgba(255,255,255,0.12); border-color: rgba(255,255,255,0.22);">${_escPros(p.location)}</span>` : ''}
                </div>
            </div>
            <button type="button" class="cd-header-close-btn" onclick="closeProspectDetailModal()" aria-label="Cerrar ficha">
                <span class="material-icons-round">close</span>
            </button>
        </div>

        <div class="pros-detail-status-bar" role="group" aria-label="Cambiar estado rápidamente">
            ${statusBarHtml}
        </div>

        <div class="pros-detail-body">
            <!-- DATOS Y BOTONES CORPORATIVOS -->
            <div class="pros-detail-card">
                <div class="cd-info-list">
                    <div class="cd-info-item">
                        <span class="material-icons-round cd-info-icon">place</span>
                        <div class="cd-info-text">
                            <span class="cd-info-value">${_escPros(p.address || '---')}</span>
                            <span class="cd-info-label">Dirección</span>
                        </div>
                    </div>
                    <div class="cd-info-item">
                        <span class="material-icons-round cd-info-icon">map</span>
                        <div class="cd-info-text">
                            <span class="cd-info-value">${_escPros(locLine)}</span>
                            <span class="cd-info-label">Población / Provincia / Comunidad</span>
                        </div>
                    </div>
                    <div class="cd-info-item">
                        <span class="material-icons-round cd-info-icon">person</span>
                        <div class="cd-info-text">
                            <span class="cd-info-value">${_escPros(p.contact || '---')}</span>
                            <span class="cd-info-label">Contacto</span>
                        </div>
                    </div>
                    <div class="cd-info-item">
                        <span class="material-icons-round cd-info-icon">call</span>
                        <div class="cd-info-text">
                            ${hasPhone
                                ? `<button type="button" class="cd-info-value cd-copyable" data-copy-val="${_escPros(cleanPhone)}" onclick="copyProspectField(this.dataset.copyVal, 'Teléfono', this)">${_escPros(p.phone)}</button>`
                                : `<span class="cd-info-value cd-muted">${p.phone ? _escPros(p.phone) : '---'}</span>`}
                            <span class="cd-info-label">Teléfono</span>
                        </div>
                    </div>
                    <div class="cd-info-item">
                        <span class="material-icons-round cd-info-icon">mail</span>
                        <div class="cd-info-text">
                            ${hasEmail
                                ? `<button type="button" class="cd-info-value cd-info-email cd-copyable" data-copy-val="${_escPros(cleanEmail)}" onclick="copyProspectField(this.dataset.copyVal, 'Email', this)">${_escPros(cleanEmail)}</button>`
                                : `<span class="cd-info-value cd-muted">---</span>`}
                            <span class="cd-info-label">Email</span>
                        </div>
                    </div>
                </div>
                ${corpBtnsHtml ? `<div class="pros-corp-row-wrap">${corpBtnsHtml}</div>` : ''}
            </div>

            <!-- PRÓXIMA VISITA / ALERTA -->
            <div class="pros-detail-card">
                <div class="pro-section-head" style="margin-bottom: 0;">
                    <div class="pro-section-title">
                        <span class="material-icons-round" style="color: #f59e0b;">notifications_active</span>
                        <span>Próxima visita / Alerta</span>
                    </div>
                </div>

                ${p.nextVisitDate ? `
                    <div class="pros-alert-status ${visitState ? 'is-' + visitState : ''}">
                        <span class="material-icons-round">${visitBannerIcon}</span>
                        <div>
                            <div>${_escPros(visitBannerTitle)}</div>
                            ${p.nextVisitNote ? `<div class="pros-visit-note-sub">${_escPros(p.nextVisitNote)}</div>` : ''}
                        </div>
                    </div>
                ` : ''}

                <div class="pros-visit-pills">
                    <button type="button" class="cd-visit-offset-btn" data-days="7" onclick="setProspectVisitOffset(7, this)">+7d</button>
                    <button type="button" class="cd-visit-offset-btn" data-days="15" onclick="setProspectVisitOffset(15, this)">+15d</button>
                    <button type="button" class="cd-visit-offset-btn" data-days="30" onclick="setProspectVisitOffset(30, this)">+30d</button>
                    <button type="button" class="cd-visit-offset-btn" onclick="focusProspectVisitDate()">Elegir fecha</button>
                    <button type="button" class="cd-visit-offset-btn cd-visit-offset-clear" onclick="setProspectVisitOffset(0, this)">Quitar</button>
                </div>

                <input type="date" id="prosNextVisitDateInput" class="cd-visit-date-input" value="${_escPros(p.nextVisitDate ? String(p.nextVisitDate).slice(0, 10) : '')}" onchange="clearProspectOffsetHighlight()">
                <input type="text" id="prosNextVisitNoteInput" class="pro-clean-input" style="margin-bottom: 0;" value="${_escPros(p.nextVisitNote || '')}" placeholder="Nota del aviso (opcional)...">

                <button type="button"
                        class="pros-visit-btn-save"
                        data-prospect-id="${_escPros(p.id)}"
                        onclick="saveProspectVisitAlert(this.dataset.prospectId)">
                    <span class="material-icons-round" style="font-size: 18px;">save</span>
                    <span>Guardar aviso</span>
                </button>
            </div>

            <!-- HISTORIAL DE NOTAS CON FECHA -->
            <div class="pros-detail-card">
                <div class="pro-section-head" style="margin-bottom: 0;">
                    <div class="pro-section-title">
                        <span class="material-icons-round">history</span>
                        <span>Historial de notas</span>
                    </div>
                    <span class="pro-count-badge" id="prosNotesCountBadge">${notesCount}</span>
                </div>

                <div class="pros-note-composer">
                    <textarea id="prosNewNoteInput" data-no-clear="true" rows="2" placeholder="Añade una nota de visita o seguimiento..."></textarea>
                    <div class="pros-note-composer-actions">
                        <button type="button" class="cd-notes-mic-btn" onclick="window.toggleVoiceDictation('prosNewNoteInput', this)" title="Dictar nota">
                            <span class="material-icons-round">mic</span>
                            <span>Dictar</span>
                        </button>
                        <button type="button"
                                class="cd-notes-save-btn"
                                data-prospect-id="${_escPros(p.id)}"
                                onclick="addProspectNoteEntry(this.dataset.prospectId)">
                            Añadir nota
                        </button>
                    </div>
                </div>

                <div id="prosNotesList" class="pros-note-list">
                    ${_buildProspectNotesListHtml(p)}
                </div>
            </div>
        </div>

        <div class="pros-detail-footer">
            <button type="button"
                    class="pros-btn-convert"
                    data-prospect-id="${_escPros(p.id)}"
                    onclick="window.convertProspectToClient(this.dataset.prospectId)">
                <span class="material-icons-round">how_to_reg</span>
                <span>Convertir a Cliente</span>
            </button>
            <div class="pros-detail-footer-sub">
                <button type="button"
                        class="pros-footer-btn pros-footer-edit"
                        data-prospect-id="${_escPros(p.id)}"
                        onclick="window.openNewProspectModal(this.dataset.prospectId)">
                    <span class="material-icons-round">edit</span>
                    <span>Editar</span>
                </button>
                <button type="button"
                        class="pros-footer-btn pros-footer-delete"
                        data-prospect-id="${_escPros(p.id)}"
                        onclick="deleteProspectEntry(this.dataset.prospectId)">
                    <span class="material-icons-round">delete_outline</span>
                    <span>Eliminar</span>
                </button>
            </div>
        </div>
    `;

    modal.classList.add('open');
    _syncProsBodyScroll();
    if (typeof window.initClearableInputs === 'function') window.initClearableInputs(modal);
}

function closeProspectDetailModal() {
    const modal = document.getElementById('prospectDetailModal');
    if (modal) modal.classList.remove('open');
    _activeProspectDetailId = null;
    _syncProsBodyScroll();
}

async function updateProspectQuickStatus(id, status) {
    try {
        const p = await dataManager.getProspectById(id);
        if (!p) return;
        if (p.status === status) return;
        const updated = { ...p, status };
        const res = await dataManager.saveProspect(updated);
        if (res && res.success === false) {
            _prosToast(res.message || 'No se pudo cambiar el estado', true);
            return;
        }
        _prosToast(`Estado actualizado a ${_prosStatusLabel(status)}`);
        await openProspectDetailModal(id);
        await _refreshOriginAfterProspectChange();
    } catch (e) {
        console.error('Error actualizando estado de posible:', e);
        _prosToast('Error al cambiar estado: ' + (e?.message || e), true);
    }
}

function clearProspectOffsetHighlight() {
    document.querySelectorAll('#prospectDetailModal .cd-visit-offset-btn').forEach(b => b.classList.remove('is-active'));
}

function setProspectVisitOffset(days, btnEl) {
    const dateInput = document.getElementById('prosNextVisitDateInput');
    if (!dateInput) return;
    clearProspectOffsetHighlight();
    if (!days || days <= 0) {
        dateInput.value = '';
        return;
    }
    dateInput.value = _prosAddDaysISO(days);
    if (btnEl) btnEl.classList.add('is-active');
}

function focusProspectVisitDate() {
    const dateInput = document.getElementById('prosNextVisitDateInput');
    if (!dateInput) return;
    dateInput.focus();
    if (typeof dateInput.showPicker === 'function') {
        try { dateInput.showPicker(); } catch (e) {}
    }
}

async function saveProspectVisitAlert(id) {
    const saveBtn = document.querySelector('#prospectDetailModal .pros-visit-btn-save');
    if (saveBtn && saveBtn.disabled) return;
    if (saveBtn) saveBtn.disabled = true;
    try {
        const p = await dataManager.getProspectById(id);
        if (!p) return;
        const dateEl = document.getElementById('prosNextVisitDateInput');
        const noteEl = document.getElementById('prosNextVisitNoteInput');
        const nextVisitDate = dateEl ? dateEl.value.trim() : '';
        const nextVisitNote = noteEl ? noteEl.value.trim() : '';

        const updated = { ...p, nextVisitDate, nextVisitNote };
        const res = await dataManager.saveProspect(updated);
        if (res && res.success === false) {
            _prosToast(res.message || 'No se pudo guardar el aviso', true);
            return;
        }
        _prosToast(nextVisitDate ? `Aviso guardado para el ${_formatProsDateShort(nextVisitDate)}` : 'Aviso de visita eliminado');
        await openProspectDetailModal(id);
        await _refreshOriginAfterProspectChange();
    } catch (e) {
        console.error('Error guardando aviso de posible:', e);
        _prosToast('Error al guardar aviso: ' + (e?.message || e), true);
    } finally {
        if (saveBtn) saveBtn.disabled = false;
    }
}

async function addProspectNoteEntry(id) {
    const addBtn = document.querySelector('#prospectDetailModal .pros-note-composer-actions .cd-notes-save-btn');
    if (addBtn && addBtn.disabled) return;
    const input = document.getElementById('prosNewNoteInput');
    if (!input) return;
    const text = input.value.trim();
    if (!text) {
        _prosToast('Escribe o dicta una nota primero', true);
        input.focus();
        return;
    }

    if (addBtn) addBtn.disabled = true;
    try {
        if (typeof dataManager.addProspectNote === 'function') {
            const res = await dataManager.addProspectNote(id, text);
            if (res && res.success === false) {
                _prosToast(res.message || 'No se pudo añadir la nota', true);
                return;
            }
        } else {
            const p = await dataManager.getProspectById(id);
            if (!p) return;
            const entry = { id: 'note_' + Date.now(), date: new Date().toISOString(), text };
            const notesHistory = [entry, ...(Array.isArray(p.notesHistory) ? p.notesHistory : [])];
            const res = await dataManager.saveProspect({ ...p, notesHistory, notes: text });
            if (res && res.success === false) {
                _prosToast(res.message || 'No se pudo añadir la nota', true);
                return;
            }
        }

        input.value = '';
        _prosToast('Nota añadida');
        const updated = await dataManager.getProspectById(id);
        if (updated) {
            const listEl = document.getElementById('prosNotesList');
            if (listEl) listEl.innerHTML = _buildProspectNotesListHtml(updated);
            const badge = document.getElementById('prosNotesCountBadge');
            if (badge) badge.textContent = String(Array.isArray(updated.notesHistory) ? updated.notesHistory.length : 0);
        }
        await _refreshOriginAfterProspectChange();
    } catch (e) {
        console.error('Error añadiendo nota de posible:', e);
        _prosToast('Error al añadir nota: ' + (e?.message || e), true);
    } finally {
        if (addBtn) addBtn.disabled = false;
    }
}

async function deleteProspectNoteEntry(prospectId, noteId) {
    if (!confirm('¿Eliminar esta nota del historial?')) return;
    try {
        if (typeof dataManager.deleteProspectNote === 'function') {
            const res = await dataManager.deleteProspectNote(prospectId, noteId);
            if (res && res.success === false) {
                _prosToast(res.message || 'No se pudo eliminar la nota', true);
                return;
            }
        } else {
            const p = await dataManager.getProspectById(prospectId);
            if (!p) return;
            const notesHistory = (Array.isArray(p.notesHistory) ? p.notesHistory : []).filter(n => String(n.id) !== String(noteId));
            const res = await dataManager.saveProspect({ ...p, notesHistory, notes: notesHistory[0]?.text || '' });
            if (res && res.success === false) {
                _prosToast(res.message || 'No se pudo eliminar la nota', true);
                return;
            }
        }
        _prosToast('Nota eliminada');
        const updated = await dataManager.getProspectById(prospectId);
        if (updated) {
            const listEl = document.getElementById('prosNotesList');
            if (listEl) listEl.innerHTML = _buildProspectNotesListHtml(updated);
            const badge = document.getElementById('prosNotesCountBadge');
            if (badge) badge.textContent = String(Array.isArray(updated.notesHistory) ? updated.notesHistory.length : 0);
        }
        await _refreshOriginAfterProspectChange();
    } catch (e) {
        console.error('Error eliminando nota de posible:', e);
        _prosToast('Error al eliminar nota: ' + (e?.message || e), true);
    }
}

async function deleteProspectEntry(id) {
    try {
        const p = await dataManager.getProspectById(id);
        if (!p) return;
        if (!confirm(`¿Eliminar definitivamente el posible cliente "${p.name || 'Sin nombre'}"?`)) return;
        const res = await dataManager.deleteProspect(id);
        if (res && res.success === false) {
            _prosToast(res.message || 'No se pudo eliminar', true);
            return;
        }
        closeProspectDetailModal();
        _prosToast('Posible cliente eliminado');
        await _refreshOriginAfterProspectChange();
    } catch (e) {
        console.error('Error eliminando posible cliente:', e);
        _prosToast('Error al eliminar: ' + (e?.message || e), true);
    }
}

function selectNewProspectRegion(region) {
    const clean = ['ASTURIAS', 'CANTABRIA', 'LEON', 'GALICIA'].includes(region) ? region : 'ASTURIAS';
    const hidden = document.getElementById('npRegion');
    if (hidden) hidden.value = clean;
    document.querySelectorAll('#npRegionPicker .pros-picker-btn').forEach(btn => {
        btn.classList.toggle('is-active', btn.dataset.region === clean);
    });
}

function selectNewProspectStatus(status) {
    const clean = PROSPECTS_STATUSES.some(s => s.key === status) ? status : 'nuevo';
    const hidden = document.getElementById('npStatus');
    if (hidden) hidden.value = clean;
    document.querySelectorAll('#npStatusPicker .pros-picker-btn').forEach(btn => {
        btn.classList.toggle('is-active', btn.dataset.status === clean);
    });
}

function captureProspectGps() {
    if (!navigator.geolocation) {
        _prosToast('GPS no disponible en este dispositivo', true);
        return;
    }
    const btn = document.getElementById('npCaptureGpsBtn');
    if (btn && btn.disabled) return;
    const prevHtml = btn ? btn.innerHTML : '';
    if (btn) {
        btn.disabled = true;
        btn.innerHTML = '<span class="material-icons-round animate-spin" style="font-size: 15px;">sync</span><span>Localizando...</span>';
    }
    const restoreBtn = () => {
        if (btn) { btn.disabled = false; btn.innerHTML = prevHtml; }
    };
    const onSuccess = (pos) => {
        const latEl = document.getElementById('npLat');
        const lngEl = document.getElementById('npLng');
        if (latEl) { latEl.value = pos.coords.latitude.toFixed(6); latEl.dispatchEvent(new Event('input', { bubbles: true })); }
        if (lngEl) { lngEl.value = pos.coords.longitude.toFixed(6); lngEl.dispatchEvent(new Event('input', { bubbles: true })); }
        restoreBtn();
        _prosToast('Ubicación GPS capturada');
    };
    navigator.geolocation.getCurrentPosition(
        onSuccess,
        () => {
            navigator.geolocation.getCurrentPosition(
                onSuccess,
                (err) => {
                    restoreBtn();
                    _prosToast('No se pudo obtener GPS: ' + (err?.message || 'error'), true);
                },
                { enableHighAccuracy: false, timeout: 10000, maximumAge: 300000 }
            );
        },
        { enableHighAccuracy: true, timeout: 8000, maximumAge: 30000 }
    );
}

async function openNewProspectModal(id = null) {
    injectProspectModals();
    const modal = document.getElementById('newProspectModal');
    const detailModal = document.getElementById('prospectDetailModal');
    const form = document.getElementById('newProspectForm');
    if (!modal || !form) return;

    const isDetailOpen = Boolean(detailModal && detailModal.classList.contains('open'));
    modal.style.zIndex = isDetailOpen ? '2500' : '';

    form.reset();
    const titleEl = document.getElementById('newProspectModalTitle');
    const initNoteCard = document.getElementById('npInitialNoteCard');
    const submitBtn = document.getElementById('npSubmitBtn');

    if (id) {
        const p = await dataManager.getProspectById(id);
        if (!p) {
            _prosToast('Posible cliente no encontrado', true);
            return;
        }
        document.getElementById('npId').value = p.id;
        document.getElementById('npName').value = p.name || '';
        document.getElementById('npLocation').value = p.location || '';
        document.getElementById('npAddress').value = p.address || '';
        document.getElementById('npProvince').value = p.province || '';
        document.getElementById('npContact').value = p.contact || '';
        document.getElementById('npPhone').value = p.phone || '';
        document.getElementById('npEmail').value = p.email || '';
        document.getElementById('npLat').value = (p.lat !== null && p.lat !== undefined) ? p.lat : '';
        document.getElementById('npLng').value = (p.lng !== null && p.lng !== undefined) ? p.lng : '';
        document.getElementById('npNextVisitDate').value = p.nextVisitDate ? String(p.nextVisitDate).slice(0, 10) : '';
        document.getElementById('npNextVisitNote').value = p.nextVisitNote || '';
        selectNewProspectRegion(_normalizeProsRegionLocal(p.province, p.location, p.region));
        selectNewProspectStatus(p.status || 'nuevo');
        if (titleEl) titleEl.textContent = 'Editar Posible Cliente';
        if (initNoteCard) initNoteCard.style.display = 'none';
        if (submitBtn) submitBtn.innerHTML = '<span class="material-icons-round">save</span><span>Guardar cambios</span>';
    } else {
        document.getElementById('npId').value = '';
        selectNewProspectRegion(_selectedProspectRegion || 'ASTURIAS');
        selectNewProspectStatus('nuevo');
        if (titleEl) titleEl.textContent = 'Nuevo Posible Cliente';
        if (initNoteCard) initNoteCard.style.display = '';
        if (submitBtn) submitBtn.innerHTML = '<span class="material-icons-round">save</span><span>Guardar posible</span>';
    }

    if (typeof window.initClearableInputs === 'function') window.initClearableInputs(modal);
    modal.classList.add('open');
    _syncProsBodyScroll();
    if (!id) {
        setTimeout(() => {
            if (!modal.classList.contains('open')) return;
            const nameInput = document.getElementById('npName');
            if (nameInput) nameInput.focus();
        }, 150);
    }
}

function closeNewProspectModal() {
    const modal = document.getElementById('newProspectModal');
    if (modal) modal.classList.remove('open');
    _syncProsBodyScroll();
}

async function saveProspectForm() {
    const id = (document.getElementById('npId')?.value || '').trim();
    const name = (document.getElementById('npName')?.value || '').trim();
    const location = (document.getElementById('npLocation')?.value || '').trim();
    const region = (document.getElementById('npRegion')?.value || 'ASTURIAS').trim();

    if (!name || !location || !region) {
        _prosToast('Nombre, población y comunidad son obligatorios', true);
        return;
    }

    const submitBtn = document.getElementById('npSubmitBtn');
    const prevHtml = submitBtn ? submitBtn.innerHTML : '';
    if (submitBtn) {
        submitBtn.disabled = true;
        submitBtn.innerHTML = '<span class="material-icons-round animate-spin">sync</span><span>Guardando...</span>';
    }

    try {
        const existing = id ? await dataManager.getProspectById(id) : null;
        const initialNoteText = !id ? (document.getElementById('npInitialNote')?.value || '').trim() : '';

        let notesHistory = Array.isArray(existing?.notesHistory) ? existing.notesHistory.slice() : [];
        let notesSummary = existing?.notes || '';
        if (!id && initialNoteText) {
            notesHistory = [{
                id: 'note_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6),
                date: new Date().toISOString(),
                text: initialNoteText
            }];
            notesSummary = initialNoteText;
        }

        const payload = {
            ...(existing || {}),
            ...(id ? { id } : {}),
            name,
            location,
            region,
            address: (document.getElementById('npAddress')?.value || '').trim(),
            province: (document.getElementById('npProvince')?.value || '').trim(),
            contact: (document.getElementById('npContact')?.value || '').trim(),
            phone: (document.getElementById('npPhone')?.value || '').trim(),
            email: (document.getElementById('npEmail')?.value || '').trim(),
            status: (document.getElementById('npStatus')?.value || 'nuevo').trim(),
            lat: (document.getElementById('npLat')?.value || '').trim(),
            lng: (document.getElementById('npLng')?.value || '').trim(),
            nextVisitDate: (document.getElementById('npNextVisitDate')?.value || '').trim(),
            nextVisitNote: (document.getElementById('npNextVisitNote')?.value || '').trim(),
            notesHistory,
            notes: notesSummary
        };

        const res = await dataManager.saveProspect(payload);
        if (res && res.success === false) {
            _prosToast(res.message || 'No se pudo guardar', true);
            return;
        }

        closeNewProspectModal();
        _prosToast(id ? 'Posible cliente actualizado' : 'Posible cliente añadido');

        const detailModal = document.getElementById('prospectDetailModal');
        if (id && detailModal && detailModal.classList.contains('open') && _activeProspectDetailId === id) {
            await openProspectDetailModal(id);
        }
        await _refreshOriginAfterProspectChange();
    } catch (e) {
        _prosToast('Error al guardar: ' + (e?.message || e), true);
    } finally {
        if (submitBtn) {
            submitBtn.disabled = false;
            submitBtn.innerHTML = prevHtml;
        }
    }
}

async function convertProspectToClient(id) {
    const p = (typeof dataManager !== 'undefined' && typeof dataManager.getProspectById === 'function')
        ? await dataManager.getProspectById(id)
        : null;
    if (!p) {
        _prosToast('Posible cliente no encontrado', true);
        return;
    }

    const storeName = p.name || 'este posible cliente';
    const confirmed = confirm(
        `¿Convertir "${storeName}" en cliente real?\n\n` +
        `Se abrirá el formulario de Nuevo Cliente con todos sus datos precargados. ` +
        `Solo tendrás que asignar el código de cliente y guardar; al hacerlo se eliminará automáticamente de Posibles Clientes.`
    );
    if (!confirmed) return;

    const parts = [];
    if (Array.isArray(p.notesHistory) && p.notesHistory.length > 0) {
        const sorted = p.notesHistory.slice().sort((a, b) => _getProsNoteTime(b) - _getProsNoteTime(a));
        sorted.forEach(n => {
            if (!n || !n.text) return;
            const dStr = _formatProsNoteDate(n.date);
            parts.push(dStr ? `[${dStr}] ${n.text}` : String(n.text));
        });
    } else if (p.notes && String(p.notes).trim()) {
        parts.push(String(p.notes).trim());
    }
    if (p.nextVisitNote && String(p.nextVisitNote).trim()) {
        const nv = String(p.nextVisitNote).trim();
        if (!parts.some(line => line.includes(nv))) {
            parts.push(`Aviso visita: ${nv}`);
        }
    }
    const combinedNotes = parts.join('\n');

    window._pendingProspectConversion = {
        prospectId: p.id,
        name: p.name || '',
        address: p.address || '',
        location: p.location || '',
        province: p.province || _prosRegionLabel(p.region),
        contact: p.contact || '',
        phone: p.phone || '',
        email: p.email || '',
        lat: (p.lat !== null && p.lat !== undefined) ? p.lat : '',
        lng: (p.lng !== null && p.lng !== undefined) ? p.lng : '',
        notes: combinedNotes
    };

    closeProspectDetailModal();
    if (typeof window.openNewClientModal === 'function') {
        window.openNewClientModal(null, window._pendingProspectConversion, { keepPendingProspect: true });
    } else {
        _prosToast('No se pudo abrir el formulario de Nuevo Cliente', true);
    }
}

// Exposición de funciones globales
window.renderPosibles = renderPosibles;
window.openProspectDetailModal = openProspectDetailModal;
window.closeProspectDetailModal = closeProspectDetailModal;
window.openNewProspectModal = openNewProspectModal;
window.closeNewProspectModal = closeNewProspectModal;
window.saveProspectForm = saveProspectForm;
window.convertProspectToClient = convertProspectToClient;
window.toggleProspectRegionFilter = toggleProspectRegionFilter;
window.toggleProspectStatusFilter = toggleProspectStatusFilter;
window.filterProspects = filterProspects;
window.clearProspectSearch = clearProspectSearch;
window.clearProspectFilters = clearProspectFilters;
window.toggleProspectsSync = toggleProspectsSync;
window.updateProspectQuickStatus = updateProspectQuickStatus;
window.setProspectVisitOffset = setProspectVisitOffset;
window.clearProspectOffsetHighlight = clearProspectOffsetHighlight;
window.focusProspectVisitDate = focusProspectVisitDate;
window.saveProspectVisitAlert = saveProspectVisitAlert;
window.addProspectNoteEntry = addProspectNoteEntry;
window.deleteProspectNoteEntry = deleteProspectNoteEntry;
window.deleteProspectEntry = deleteProspectEntry;
window.selectNewProspectRegion = selectNewProspectRegion;
window.selectNewProspectStatus = selectNewProspectStatus;
window.captureProspectGps = captureProspectGps;
window.copyProspectField = copyProspectField;
window.performProspectAction = performProspectAction;
window.injectProspectModals = injectProspectModals;
