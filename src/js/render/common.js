/**
 * Componentes comunes y utilidades de UI
 */

// URL de Google Script (Prioriza localStorage si existe y es válida)
const DEFAULT_SCRIPT_URL = 'https://script.google.com/macros/s/AKfycbwqG-wULnEM5VfKuO9xujKVC-3pPcFaTWJLfMymEYhKGiqmCJ1R6MD9Kok8Xvf2SQ0B6w/exec';
const _savedScriptUrl = localStorage.getItem('apps_script_url');
if (!_savedScriptUrl || _savedScriptUrl.includes('/edit') || !_savedScriptUrl.startsWith('http')) {
    localStorage.setItem('apps_script_url', DEFAULT_SCRIPT_URL);
}
const GOOGLE_SCRIPT_URL = localStorage.getItem('apps_script_url') || DEFAULT_SCRIPT_URL;
const APPS_SCRIPT_URL = GOOGLE_SCRIPT_URL; // Alias para compatibilidad

// --- HELPERS GLOBALES DE SEGURIDAD Y PARSEO NUMÉRICO ---
function escapeHtml(str) {
    return String(str ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

function parseLocaleNumber(val) {
    if (typeof val === 'number') {
        return Number.isFinite(val) ? val : NaN;
    }
    let s = String(val ?? '').trim().replace(/[\s€]/g, '');
    if (!s) return NaN;

    const hasDot = s.includes('.');
    const hasComma = s.includes(',');

    if (hasDot && hasComma) {
        if (s.lastIndexOf(',') > s.lastIndexOf('.')) {
            s = s.replace(/\./g, '').replace(',', '.');
        } else {
            s = s.replace(/,/g, '');
        }
    } else if (hasComma) {
        const commaCount = (s.match(/,/g) || []).length;
        s = commaCount > 1 ? s.replace(/,/g, '') : s.replace(',', '.');
    } else if (hasDot) {
        const parts = s.split('.');
        if (parts.length > 2 || (parts.length === 2 && parts[1].length === 3 && parts[0].replace('-', '').length >= 1)) {
            s = parts.join('');
        }
    }

    const num = parseFloat(s);
    return Number.isFinite(num) ? num : NaN;
}

function parseIntegerEuro(val) {
    if (typeof val === 'number') {
        return Number.isFinite(val) ? Math.round(val) : NaN;
    }
    let s = String(val ?? '').trim().replace(/[\s€]/g, '');
    if (!s) return NaN;

    let sign = '';
    if (s.startsWith('-') || s.startsWith('+')) {
        sign = s[0];
        s = s.slice(1);
    }
    if (!s || !/^[\d.,]+$/.test(s)) return NaN;

    const hasComma = s.includes(',');
    const hasDot = s.includes('.');

    if (hasComma && hasDot) {
        // El último separador es decimal; los anteriores son miles
        if (s.lastIndexOf(',') > s.lastIndexOf('.')) {
            s = s.replace(/\./g, '').replace(',', '.');
        } else {
            s = s.replace(/,/g, '');
        }
    } else if (hasComma) {
        const commaCount = (s.match(/,/g) || []).length;
        if (commaCount > 1) {
            const parts = s.split(',');
            const last = parts[parts.length - 1];
            const middleOk = parts.slice(1, -1).every(g => /^\d{3}$/.test(g));
            if (middleOk && /^\d{1,2}$/.test(last)) {
                s = parts.slice(0, -1).join('') + '.' + last;
            } else if (parts.slice(1).every(g => /^\d{3}$/.test(g))) {
                s = parts.join('');
            } else {
                return NaN;
            }
        } else {
            s = s.replace(',', '.');
        }
    } else if (hasDot) {
        const parts = s.split('.');
        const last = parts[parts.length - 1];
        if (parts.length === 2) {
            // 3 dígitos tras el punto -> separador de miles; 1-2 (u otros) -> decimal redondeado
            if (/^\d{3}$/.test(last) && parts[0].length >= 1) {
                s = parts.join('');
            } else if (parts[0].length >= 1 && last.length >= 1) {
                s = `${parts[0]}.${last}`;
            } else {
                return NaN;
            }
        } else {
            const middleOk = parts.slice(1, -1).every(g => /^\d{3}$/.test(g));
            if (parts[0].length >= 1 && middleOk && /^\d{1,2}$/.test(last)) {
                // p.ej. 1.234.50 -> último punto decimal
                s = parts.slice(0, -1).join('') + '.' + last;
            } else if (parts[0].length >= 1 && parts.slice(1).every(g => /^\d{3}$/.test(g))) {
                // p.ej. 1.234.567 -> separadores de miles
                s = parts.join('');
            } else {
                return NaN;
            }
        }
    }

    if (!/^\d+(\.\d+)?$/.test(s)) return NaN;
    const num = parseFloat(sign + s);
    return Number.isFinite(num) ? Math.round(num) : NaN;
}

function extractPrimaryPhone(raw) {
    const str = String(raw ?? '').trim();
    if (!str) return '';
    const primaryPart = str.split(/\s*[\/,;|]\s*|\s+y\s+/i)[0] || '';
    const cleaned = primaryPart.replace(/[^\d+]/g, '');
    if (!cleaned) return '';
    const normalized = cleaned.startsWith('+')
        ? '+' + cleaned.slice(1).replace(/\+/g, '')
        : cleaned.replace(/\+/g, '');
    return /\d/.test(normalized) ? normalized : '';
}

function parseValidCoords(lat, lng) {
    if (lat === null || lat === undefined || lng === null || lng === undefined) return null;
    const latStr = String(lat).trim().replace(',', '.');
    const lngStr = String(lng).trim().replace(',', '.');
    if (!latStr || !lngStr) return null;
    const parsedLat = Number(latStr);
    const parsedLng = Number(lngStr);
    if (!Number.isFinite(parsedLat) || !Number.isFinite(parsedLng)) return null;
    if (parsedLat < -90 || parsedLat > 90 || parsedLng < -180 || parsedLng > 180) return null;
    if (parsedLat === 0 && parsedLng === 0) return null;
    return { lat: parsedLat, lng: parsedLng };
}

function syncModalBodyScroll() {
    if (typeof document === 'undefined' || !document.body) return;
    const hasOpen = Boolean(
        document.querySelector('.modal-overlay.open, #navMenu.open, #navMenuOverlay.open, .nav-menu-overlay.open')
    );
    document.body.style.overflow = '';
    if (hasOpen) {
        document.body.classList.add('no-scroll');
    } else {
        document.body.classList.remove('no-scroll');
    }
}

function applyThemeColorMeta() {
    if (typeof document === 'undefined') return;
    const isDark = Boolean(document.body && document.body.classList.contains('dark-mode'));
    const color = isDark ? '#0f172a' : '#0284c7';
    let meta = document.getElementById('app-theme-color') || document.querySelector('meta[name="theme-color"]');
    if (!meta && document.head) {
        meta = document.createElement('meta');
        meta.setAttribute('name', 'theme-color');
        meta.id = 'app-theme-color';
        document.head.appendChild(meta);
    }
    if (meta) {
        meta.setAttribute('content', color);
    }
}

function stopVoiceDictationIfActive() {
    const rec = window._activeSpeechRecognition;
    const prevRestore = window._activeSpeechRestoreBtn;
    if (!rec && !prevRestore) return false;
    window._activeSpeechSessionId = (window._activeSpeechSessionId || 0) + 1;
    try {
        if (rec) rec.stop();
    } catch (e) {
        // Ignorar si ya estaba detenido
    }
    if (typeof prevRestore === 'function') {
        try { prevRestore(); } catch (e) {}
    }
    window._activeSpeechRecognition = null;
    window._activeSpeechBtn = null;
    window._activeSpeechRestoreBtn = null;
    return true;
}

window.escapeHtml = escapeHtml;
window.parseLocaleNumber = parseLocaleNumber;
window.parseIntegerEuro = parseIntegerEuro;
window.extractPrimaryPhone = extractPrimaryPhone;
window.parseValidCoords = parseValidCoords;
window.syncModalBodyScroll = syncModalBodyScroll;
window.applyThemeColorMeta = applyThemeColorMeta;
window.stopVoiceDictationIfActive = stopVoiceDictationIfActive;
window._pendingClientOpsCount = window._pendingClientOpsCount || 0;

if (typeof document !== 'undefined') {
    const initThemeColorSync = () => {
        applyThemeColorMeta();
        if (document.body && typeof MutationObserver !== 'undefined' && !window._themeColorObserver) {
            window._themeColorObserver = new MutationObserver(() => applyThemeColorMeta());
            window._themeColorObserver.observe(document.body, {
                attributes: true,
                attributeFilter: ['class']
            });
        }
    };
    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', initThemeColorSync);
    } else {
        initThemeColorSync();
    }
}

window.refreshHeaderPendingBadge = async function() {
    try {
        if (typeof dataManager === 'undefined' || !dataManager || !dataManager.db || typeof dataManager.getPendingClientOps !== 'function') {
            return;
        }
        const ops = await dataManager.getPendingClientOps();
        const count = Array.isArray(ops) ? ops.length : 0;
        window._pendingClientOpsCount = count;
        const badge = document.getElementById('headerPendingSyncBadge');
        if (badge) {
            badge.style.display = count > 0 ? 'inline-flex' : 'none';
            const numEl = badge.querySelector('.header-pending-count');
            if (numEl) numEl.textContent = String(count);
        }
    } catch (e) {
        // Silencioso si DB aún no está lista
    }
};

// --- HELPER PARA ENCABEZADO COMÚN ---
function getCommonHeaderHtml(title, options = {}) {
    const showBack = options.showBack || false;
    const backFn = options.backFn || 'renderDash()';
    const extraAction = options.extraAction || '';
    const pendingCount = window._pendingClientOpsCount || 0;

    if (typeof setTimeout === 'function') {
        if (window._headerPendingBadgeTimer) {
            clearTimeout(window._headerPendingBadgeTimer);
        }
        window._headerPendingBadgeTimer = setTimeout(() => {
            window._headerPendingBadgeTimer = null;
            if (typeof window.refreshHeaderPendingBadge === 'function') {
                window.refreshHeaderPendingBadge();
            }
        }, 0);
    }

    return `
        <header class="header">
            <div class="header-container flex justify-between items-center w-full" style="width: 100%; display: flex; justify-content: space-between; align-items: center; padding: 0 1.25rem;">
                <div class="flex items-center gap-3" style="min-width: 0;">
                    ${showBack ? `
                        <button class="icon-btn text-white" onclick="${backFn}">
                            <span class="material-icons-round">arrow_back</span>
                        </button>
                    ` : ''}
                    <h1 class="header-title">${escapeHtml(title)}</h1>
                </div>
                <div class="flex items-center gap-3" style="flex-shrink: 0;">
                    <button type="button" id="headerPendingSyncBadge"
                            onclick="if(typeof renderClientes==='function') renderClientes();"
                            title="Cambios de clientes pendientes de subir a Drive"
                            style="display: ${pendingCount > 0 ? 'inline-flex' : 'none'}; align-items: center; gap: 4px; background: rgba(245, 158, 11, 0.24); border: 1px solid rgba(254, 243, 199, 0.65); color: #fef3c7; border-radius: 999px; padding: 3px 8px; font-size: 11px; font-weight: 800; cursor: pointer; min-height: 28px;">
                        <span class="material-icons-round" style="font-size: 14px;">cloud_off</span>
                        <span class="header-pending-count">${pendingCount}</span>
                    </button>
                    ${extraAction}
                    <button type="button" class="icon-btn text-white" onclick="openNavMenu()" aria-label="Abrir menú">
                        <span class="material-icons-round" style="font-size: 32px;">menu</span>
                    </button>
                </div>
            </div>
        </header>
    `;
}

// Helper para navegación inferior
function renderBottomNav(activeTab) {
    return `
        <nav class="bottom-nav">
             <a href="javascript:void(0)" onclick="renderDash()" class="nav-item ${activeTab === 'dash' ? 'active' : ''}">
                <span class="material-icons-round">grid_view</span>
                <span>Dash</span>
             </a>
             <a href="javascript:void(0)" onclick="renderPedidos()" class="nav-item ${activeTab === 'pedidos' ? 'active' : ''}">
                <span class="material-icons-round">shopping_bag</span>
                <span>Pedidos</span>
             </a>
             <a href="javascript:void(0)" onclick="renderTotales()" class="nav-item ${activeTab === 'totales' ? 'active' : ''}">
                <span class="material-icons-round">euro</span>
                <span>Totales</span>
             </a>
             <a href="javascript:void(0)" onclick="renderClientes()" class="nav-item ${activeTab === 'clientes' ? 'active' : ''}">
                <span class="material-icons-round">people</span>
                <span>Clientes</span>
             </a>
             <a href="javascript:void(0)" onclick="renderAlertas()" class="nav-item ${activeTab === 'alertas' ? 'active' : ''}">
                <span class="material-icons-round">notifications</span>
                <span>Alertas</span>
             </a>
             <a href="javascript:void(0)" onclick="renderMapa()" class="nav-item ${activeTab === 'mapa' ? 'active' : ''}">
                <span class="material-icons-round">map</span>
                <span>Mapa</span>
             </a>
        </nav>
    `;
}

// --- NAV MENU LOGIC ---
function openNavMenu() {
    let menuOverlay = document.getElementById('navMenuOverlay');
    if (!menuOverlay) {
        menuOverlay = document.createElement('div');
        menuOverlay.id = 'navMenuOverlay';
        menuOverlay.className = 'nav-menu-overlay';
        menuOverlay.onclick = (e) => {
            if (e.target.id === 'navMenuOverlay') closeNavMenu();
        };
        menuOverlay.innerHTML = renderNavMenuHTML();
        menuOverlay.dataset.ready = '1';
        document.body.appendChild(menuOverlay);
    } else if (!menuOverlay.dataset.ready) {
        menuOverlay.innerHTML = renderNavMenuHTML();
        menuOverlay.dataset.ready = '1';
    }
    menuOverlay.classList.remove('is-instant');
    requestAnimationFrame(() => {
        menuOverlay.classList.add('open');
        syncModalBodyScroll();
    });
}

function closeNavMenu(instant = false) {
    const menuOverlay = document.getElementById('navMenuOverlay');
    if (menuOverlay) {
        if (instant) {
            menuOverlay.classList.add('is-instant');
        } else {
            menuOverlay.classList.remove('is-instant');
        }
        menuOverlay.classList.remove('open');
        syncModalBodyScroll();
    }
}

function renderNavMenuHTML() {
    const sections = [
        {
            title: 'Cartera',
            items: [
                { icon: 'person_search', label: 'Posibles Clientes', action: 'renderPosibles()', tone: 'amber' },
                { icon: 'emoji_events', label: 'Ránking de Clientes', action: 'openRankingModal()', tone: 'amber' },
                { icon: 'lightbulb', label: 'Ideas de Visita', action: 'renderIdeas()', tone: 'amber' }
            ]
        },
        {
            title: 'Análisis',
            items: [
                { icon: 'trending_up', label: 'Ventas Mensuales', action: 'renderVentas()', tone: 'blue' },
                { icon: 'receipt_long', label: 'Facturación Real', action: 'renderFactura()', tone: 'blue' },
                { icon: 'history_toggle_off', label: 'Medias Mensuales', action: 'renderMedias()', tone: 'indigo' },
                { icon: 'euro_symbol', label: 'Comisiones', action: 'renderComisiones()', tone: 'green' },
                { icon: 'ads_click', label: 'Objetivos Mensuales', action: 'renderObjetivos()', tone: 'indigo' },
                { icon: 'event_repeat', label: 'Objetivos Trimestrales', action: 'renderObjetivosTrimestrales()', tone: 'indigo' }
            ]
        },
        {
            title: 'Sistema y Ayuda',
            items: [
                { icon: 'cloud_upload', label: 'Backups', action: 'renderAjustes()', tone: 'blue' },
                { icon: 'menu_book', label: 'Manual de Usuario', action: 'openInfoModal()', tone: 'slate' }
            ]
        }
    ];

    const bodyHtml = sections.map(sec => `
        <div class="nav-menu-section">${sec.title}</div>
        <div class="nav-menu-group">
            ${sec.items.map(item => `
                <button type="button" class="nav-menu-item tone-${item.tone}" onclick="closeNavMenu(true); ${item.action};">
                    <span class="nav-item-icon-box">
                        <span class="material-icons-round">${item.icon}</span>
                    </span>
                    <span class="nav-item-label">${item.label}</span>
                    <span class="material-icons-round nav-item-chevron">chevron_right</span>
                </button>
            `).join('')}
        </div>
    `).join('');

    return `
        <div class="nav-menu-content">
            <div class="nav-menu-header">
                <div class="nav-menu-head-left">
                    <div class="nav-menu-head-icon">
                        <span class="material-icons-round">explore</span>
                    </div>
                    <div>
                        <h2 class="nav-menu-head-title">Más Opciones</h2>
                        <p class="nav-menu-head-sub">Herramientas comerciales</p>
                    </div>
                </div>
                <button type="button" class="nav-menu-close-btn" onclick="closeNavMenu()" title="Cerrar menú">
                    <span class="material-icons-round">close</span>
                </button>
            </div>
            <div class="nav-menu-body">
                ${bodyHtml}
            </div>
            <div class="nav-menu-footer">
                <p>App Ventas · Lolo Serantes</p>
            </div>
        </div>
    `;
}



// Hacer funciones globales para legacy
window.getCommonHeaderHtml = getCommonHeaderHtml;
window.renderBottomNav = renderBottomNav;
window.openNavMenu = openNavMenu;
window.closeNavMenu = closeNavMenu;


/**
 * Gestiona la visibilidad del botón de borrado (X) en un input.
 */
function toggleClearSearch(inputId, btnId) {
    const input = document.getElementById(inputId);
    const btn = document.getElementById(btnId);
    if (input && btn) {
        btn.style.display = (input.value && input.value.length > 0) ? 'inline-flex' : 'none';
    }
}

/**
 * Limpia un campo de búsqueda y ejecuta una acción de refresco.
 */
function clearSearchField(inputId, btnId, callback = null) {
    const input = document.getElementById(inputId);
    const btn = document.getElementById(btnId);
    if (input) {
        input.value = '';
        if (btn) btn.style.display = 'none';
        if (typeof callback === 'function') {
            callback();
        } else if (typeof input.oninput === 'function') {
            input.dispatchEvent(new Event('input', { bubbles: true }));
        } else if (typeof window.filterPedidos === 'function' && inputId === 'searchPedidosInput') {
            window.filterPedidos();
        } else if (typeof window.filterClients === 'function' && inputId === 'clientSearchInput') {
            window.filterClients('');
        } else if (typeof window.filterAlerts === 'function' && inputId === 'alertSearchInput') {
            window.filterAlerts();
        } else {
            input.dispatchEvent(new Event('input', { bubbles: true }));
        }
        input.focus();
    }
}

window.toggleClearSearch = toggleClearSearch;
window.clearSearchField = clearSearchField;

/**
 * Formatea un importe numérico con separador de miles y símbolo de euro.
 * @param {number|string} amount - El importe a formatear.
 * @param {number} decimals - Número de decimales (por defecto 0).
 * @returns {string} El importe formateado.
 */
function formatCurrency(amount, decimals = 0) {
    let num = typeof amount === 'number' ? amount : parseLocaleNumber(amount);
    if (!Number.isFinite(num)) return '0 €';
    
    // Formateo manual para asegurar puntos de miles (Estilo España)
    let fixedNum = num.toFixed(decimals);
    if (/^-0(\.0+)?$/.test(fixedNum)) {
        fixedNum = fixedNum.slice(1);
    }
    let [integerPart, decimalPart] = fixedNum.split('.');
    
    // Añadir puntos de miles
    integerPart = integerPart.replace(/\B(?=(\d{3})+(?!\d))/g, ".");
    
    let result = integerPart;
    if (decimals > 0 && decimalPart) {
        result += ',' + decimalPart;
    }
    
    return result + ' €';
}

/**
 * Helper para formatear un input al vuelo (onblur)
 */
function formatNumericInput(el) {
    const val = el.value;
    if (!val) return;
    const num = parseIntegerEuro(val);
    el.value = formatCurrency(Number.isNaN(num) ? 0 : num, 0).replace(' €', '');
}

window.formatCurrency = formatCurrency;
window.formatNumericInput = formatNumericInput;

// Inicializar al cargar

// --- MANUAL DE USUARIO ---
const MANUAL_SECTIONS = [
    {
        id: 'manual-sec-nav',
        num: '01 · Primeros Pasos',
        shortTitle: 'Navegación',
        title: 'Cómo moverte por la aplicación',
        icon: 'explore',
        tone: 'blue',
        intro: 'La pantalla principal está pensada para usarla cómodamente con una mano desde el móvil en vertical.',
        items: [
            { label: 'Barra inferior fija', text: 'Tienes acceso directo en cualquier momento a tus 6 vistas principales: Dash, Pedidos, Totales, Clientes, Alertas y Mapa.' },
            { label: 'Menú Más Opciones (≡)', text: 'Arriba a la derecha abre el menú lateral con Cartera (Posibles Clientes, Ránking de Clientes e Ideas de Visita), Análisis (Ventas Mensuales, Facturación Real, Medias Mensuales, Comisiones, Objetivos Mensuales y Objetivos Trimestrales) y Sistema y Ayuda (Backups y este Manual).' },
            { label: 'Búsqueda por voz, teclado y limpieza rápida', text: 'Los buscadores principales incluyen micrófono para dictar en español sin escribir y botón × para borrar al instante. Al escribir en el móvil, la barra inferior se oculta y la caja de búsqueda se coloca automáticamente bajo la cabecera para que siempre veas lo que escribes.' },
            { label: 'Aviso de pendientes en cabecera', text: 'Si haces cambios en clientes sin cobertura, arriba aparece un icono de nube con el contador; al pulsar te lleva a Clientes para subirlos o se sincronizan solos al recuperar conexión.' }
        ]
    },
    {
        id: 'manual-sec-dash',
        num: '02 · Inicio',
        shortTitle: 'Dash',
        title: 'Dash (Panel Principal)',
        icon: 'grid_view',
        tone: 'blue',
        intro: 'Es tu centro de control diario para saber en segundos cuánto llevas vendido este mes y qué tienes pendiente hoy.',
        items: [
            { label: 'Selector de mes (< HOY >)', text: 'Cambia de mes o vuelve rápidamente al mes actual pulsando HOY.' },
            { label: 'Accesos rápidos y aviso semanal', text: 'Abre Departamentos, Calendario (actividad diaria) y Notas visita. Al abrir la app, si hay recordatorios vencidos o de hoy, verás un aviso destacado. Además, cada semana aparece un aviso compacto con los clientes a los que les toca pedir según su ciclo habitual (con botones Ver lista y Ocultar hasta la próxima semana).' },
            { label: 'Tarjeta VENTAS DEL MES', text: 'Muestra el total acumulado, el progreso automático hacia tu objetivo mensual (tramos 3%, 4% y 5%) y la comparativa frente al mismo mes del año anterior.' },
            { label: 'Informe Completo', text: 'Botón en la barra superior que abre el Informe Estratégico (con vista previa y descarga en Excel). Se genera manualmente cuando tú quieras y admite rangos Desde/Hasta que cruzan de un año a otro.' },
            { label: 'Análisis del mes', text: 'Incluye ventas por semanas laborables, gráfico comparativo (Ant. vs Actual), clientes activos y alertas de tiendas VIP que llevan tiempo sin pedir.' }
        ]
    },
    {
        id: 'manual-sec-pedidos',
        num: '03 · Ventas Diarias',
        shortTitle: 'Pedidos',
        title: 'Gestión de Pedidos',
        icon: 'shopping_bag',
        tone: 'green',
        intro: 'Registra cada venta al momento y controla fácilmente qué pedidos siguen pendientes de preparación o facturación.',
        items: [
            { label: 'Resumen fijo superior', text: 'Siempre ves arriba el número e importe de pedidos en Almacén y los de Falta Tampo (calculando el importe pendiente). Puedes pulsarlos para filtrar la lista.' },
            { label: 'Nuevo pedido (+)', text: 'Asigna el número correlativo automático del año empezando en 1 (guardado internamente como AÑO-N, p. ej. AÑO-1) según la fecha elegida. Permite elegir o buscar cliente, anotar importe, marcar S/ Tampo (completo o parcial), añadir notas y señalar si es Nuevo Cliente.' },
            { label: 'Lista del año seleccionado', text: 'Muestra completa toda la lista de pedidos del año que tengas elegido en el Dash (por defecto el año actual, sin mezclar otros años ni botón Mostrar más). Si en Dash cambias a Diciembre 2026, Pedidos te muestra automáticamente los pedidos de 2026 (y la cabecera indica Pedidos · 2026 para que nunca te confundas). El histórico completo sigue guardado en cada Ficha de Cliente, Totales, Cómo voy y el Informe Anual PDF.' },
            { label: 'Buscador e Informe', text: 'Filtra al instante por Nº de pedido o tienda dentro del año actual (también por voz) y usa el botón Informe arriba para exportar listados.' },
            { label: 'Estados de pedido', text: 'Almacén (pendiente normal), S/ Tampo (sin o con parte pendiente de tampografía) y Facturado (todo facturado al 100%). Pulsa cualquier pedido para editarlo o cambiar su estado.' },
            { label: 'Cifras redondas', text: 'Los importes se gestionan siempre en cifras redondas (sin decimales ni negativos).' }
        ]
    },
    {
        id: 'manual-sec-totales',
        num: '04 · Resumen Anual',
        shortTitle: 'Totales',
        title: 'Totales y Zonas',
        icon: 'euro',
        tone: 'indigo',
        intro: 'Revisa de un vistazo cómo va tu facturación acumulada del año actual y cuánto aporta cada zona geográfica.',
        items: [
            { label: 'Facturación Ventas Real', text: 'Tarjeta principal con el total facturado en el año en curso, cuánto te falta para alcanzar la siguiente meta (3%, 4% o 5%) y su barra de progreso.' },
            { label: 'Desglose por provincias', text: 'Cuatro tarjetas claras con las cifras centradas del importe, porcentaje y número de pedidos de Asturias, Cantabria, León y Galicia (y Otras / Sin prov. si existiera).' },
            { label: 'Estadísticas Generales', text: 'Resume con cifras centradas Clientes Nuevos, Clientes con Compra, Total Pedidos del año e Importe Medio Facturado. Pulsa las tarjetas para ver su desglose.' },
            { label: 'Botón Cómo voy (diagnóstico anual)', text: 'Situado en la cabecera azul arriba entre Totales y el menú (≡). Compara tus ventas acumuladas desde el 1 de enero hasta la fecha elegida (por defecto hoy, con atajos inteligentes como Cierre del año anterior en enero, 15 Abr, 30 Jun y 30 Sep) frente al mismo tramo exacto de años anteriores (2022–actual), con semáforo, proyección de cierre por estacionalidad, puntos de Qué va muy bien y Dónde puedes mejorar, análisis por zonas (clientes activos, pedidos e importe medio), gráfico Mes a Mes interactivo (toca un mes para ver su cifra exacta o despliega la tabla completa), salud comercial y pestañas de Clientes clave (Recuperar, Subidas, Caídas y Nuevos) con su total en € en cabecera, acceso directo a Limpieza y a cada ficha, y botón para copiar o compartir el resumen completo con conclusiones.' }
        ]
    },
    {
        id: 'manual-sec-clientes',
        num: '05 · Cartera',
        shortTitle: 'Clientes',
        title: 'Clientes y Fichas',
        icon: 'people',
        tone: 'teal',
        intro: 'Tu agenda comercial completa, preparada para buscar una tienda, contactar en un toque y anotar tus visitas.',
        items: [
            { label: 'Pestañas y acciones rápidas', text: 'Alterna arriba entre Clientes y Posibles, crea un Nuevo Cliente, abre el radar Clientes Cerca o filtra por zona (Asturias, Cantabria, León, Galicia). Si hay cambios pendientes offline verás un aviso para subirlos a Drive.' },
            { label: 'Buscador inteligente', text: 'Localiza cualquier tienda por nombre, código o población mediante texto o dictado por voz.' },
            { label: 'Ficha completa e historial por años', text: 'Cabecera clara con el código arriba, el nombre de la tienda y la persona de contacto. Los datos ocupan todo el ancho (con 2 teléfonos centrados lado a lado numerados como 1 y 2 para copiar en un toque) y debajo tienes en fila los iconos reales de Cómo llegar, Llamar, Whatsapp y Mail. En el Historial de Pedidos ves el Calendario de Calor anual (Ene–Dic) en 4 niveles (Poco probable en gris, Probable en azul, Muy probable en verde claro y Siempre en verde intenso), todas sus fechas habituales y la próxima esperada; el año en curso se muestra en blanco y cada año anterior en su propio bloque de color suave con subtotal anual.' },
            { label: 'Limpieza de cartera (Activo / Cerrado / Jubilado)', text: 'En la cabecera azul de Clientes tienes el botón Limpieza (entre Clientes y ≡). Todos los clientes aparecen como Activo por defecto. Incluye dos pestañas: Sin pedido (tiendas que pidieron el año previo y no el último año cerrado) y Todos (con buscador para marcar cierres ocurridos a mitad de año). Con un toque marcas Activo, Cerrado o Jubilado y se guarda al instante: los totales históricos se mantienen intactos, pero esas fichas dejan de salir en Alertas, Ideas de Visita, Cómo voy y en las listas de Caídas, Recuperar y Oportunidades del Informe Anual PDF (donde aparecen resumidas aparte).' },
            { label: 'Captura GPS', text: 'Al crear o editar un cliente puedes guardar tu ubicación actual para situarlo con exactitud en el mapa y en las rutas.' }
        ],
        tip: 'Para importar un Excel de clientes o bajar/subir la lista de clientes a Google Drive, entra en ≡ → Backups → Clientes (Excel y Drive).'
    },
    {
        id: 'manual-sec-posibles',
        num: '06 · Prospección',
        shortTitle: 'Posibles',
        title: 'Posibles Clientes',
        icon: 'person_search',
        tone: 'amber',
        intro: 'Gestiona tiendas en prospección sin mezclarlas con tu cartera activa hasta que te hagan el primer pedido.',
        items: [
            { label: 'Acceso directo', text: 'Entra desde la pestaña Posibles dentro de Clientes o desde ≡ → Cartera → Posibles Clientes.' },
            { label: 'Filtros y seguimiento', text: 'Filtra por comunidad (Asturias, Cantabria, León, Galicia) y por estado (Nuevo, Visitado, Interesado o Descartado), y controla avisos de próxima visita (vencidos o de hoy).' },
            { label: 'Notas y sincronización', text: 'Registra notas con historial y sincroniza con Google Drive usando el botón de nube; los cambios guardados sin cobertura se suben solos al recuperar red.' },
            { label: 'Convertir en cliente real', text: 'Desde la ficha puedes convertir el posible en cliente: se abre Nuevo Cliente con sus datos precargados (incluidas notas y GPS) y, al guardar con su código, sale automáticamente de Posibles.' }
        ]
    },
    {
        id: 'manual-sec-alertas',
        num: '07 · Seguimiento',
        shortTitle: 'Alertas',
        title: 'Alertas de Clientes',
        icon: 'notifications',
        tone: 'rose',
        intro: 'Detecta a qué clientes les toca hacer pedido usando su Calendario de Calor anual (fechas reales repetidas en varios años), o revisa el corte clásico de +45 días.',
        items: [
            { label: 'Pestaña Les toca (calendario de calor)', text: 'Cruza los pedidos de 2022–actual sobre el calendario para encontrar las fechas habituales de cada cliente (ej. ~20 Ene, ~17 Mar, ~30 May). Muestra una tira de calor Ene–Dic (con el mes actual marcado) y agrupa en Atrasados (se pasó su fecha habitual), Esta semana (±7 días) y Próximos (incluye Fuera de temporada para no avisarte en invierno de clientes solo de verano), con filtro por comunidad.' },
            { label: 'Pestaña +45 días (clásico)', text: 'Muestra los clientes con pedidos del año en curso ordenados de mayor a menor número de días desde su último pedido (Todos, +45 días y Al día).' },
            { label: 'Acción directa', text: 'Busca por tienda, población o provincia (texto o voz), abre la ficha, llama o escribe por WhatsApp en un toque. Las fichas temporales tipo Cliente Error (p. ej. Error Lolo) se excluyen automáticamente de Alertas, Calendario de Calor, Ideas de Visita y listas de Cómo voy.' }
        ]
    },
    {
        id: 'manual-sec-mapa',
        num: '08 · Territorio',
        shortTitle: 'Mapa',
        title: 'Mapa Interactivo y Radar',
        icon: 'map',
        tone: 'blue',
        intro: 'Visualiza tu cartera y tus posibles clientes geolocalizados para planificar desplazamientos y aprovechar cada viaje.',
        items: [
            { label: 'Filtros de estado y buscador', text: 'Filtra marcadores entre Al día, +45d, Sin ped. (calculados con los pedidos del año en curso) y Posibles (chincheta diferenciada), además de buscar tiendas o localidades por texto o voz.' },
            { label: 'Radar Clientes Cerca', text: 'Usa el GPS de tu móvil para mostrarte los clientes más próximos ordenados por distancia real y actuar al instante.' },
            { label: 'Agrupación y navegación', text: 'Los puntos cercanos se agrupan en clusters para mantener el mapa limpio; al tocar un punto puedes abrir su ruta directa en Google Maps.' }
        ],
        tip: 'El mapa almacena en caché las zonas que vas consultando para ayudarte incluso en zonas con cobertura limitada.'
    },
    {
        id: 'manual-sec-analisis',
        num: '09 · Menú ≡',
        shortTitle: 'Análisis',
        title: 'Análisis Comercial Avanzado',
        icon: 'analytics',
        tone: 'amber',
        intro: 'Desde el menú lateral (≡) dispones de herramientas especializadas repartidas entre Cartera y Análisis para estudiar evolución, objetivos, comisiones y rutas.',
        items: [
            { label: 'Ventas Mensuales (Análisis)', text: 'Tabla multi-año con todos los meses a la vista, variación porcentual (verde/rojo) frente al año anterior y edición táctil por mes (con suma automática de pedidos).' },
            { label: 'Facturación Real (Análisis)', text: 'Tabla editable por mes y año con barra de progreso y color automático según el tramo de objetivo alcanzado.' },
            { label: 'Medias Mensuales (Análisis)', text: 'Calcula tu media histórica de años cerrados, la media anual, la media mensual, el mes pico y el peso estacional (%) de cada mes.' },
            { label: 'Comisiones (Análisis)', text: 'Vista automática de solo lectura que calcula la comisión mensual y el total anual aplicando el porcentaje alcanzado sobre tu Facturación Real.' },
            { label: 'Ideas de Visita (Cartera)', text: 'Motor inteligente que analiza TODO tu historial de pedidos cargado (sin recortes) con dos pestañas: Planificador (rutas de 1 a 5 días por Asturias, Cantabria, León o Galicia priorizando fechas reales repetidas en varios años; en modo Mixto + Prosp. reserva 1–2 huecos por día para Reactivación de clientes con ≥90 días sin compra y Prospección de clientes sin pedidos) y Previsión Mes (elige cualquier mes de Enero a Diciembre para ver clientes con fechas repetidas, ej. 3 de 4 años en enero, fechas cercanas ±10 días, avisos y potencial estimado).' },
            { label: 'Ránking de Clientes (Cartera)', text: 'Clasificación por año alternando entre Por Ventas (€) y Por Pedidos, con top 3 destacado, buscador por voz y salto directo a cada ficha.' }
        ],
        tiers: true
    },
    {
        id: 'manual-sec-objetivos',
        num: '10 · Metas y Equipo',
        shortTitle: 'Objetivos',
        title: 'Objetivos y Departamentos',
        icon: 'ads_click',
        tone: 'indigo',
        intro: 'Define tus metas económicas anuales y ten siempre a mano el directorio interno de la empresa.',
        items: [
            { label: 'Objetivos Mensuales (≡ → Análisis)', text: 'Configura mes a mes los importes objetivo de cada tramo (3%, 4% y 5%) para el año elegido. Cada año conserva su propio histórico sin alterar años anteriores.' },
            { label: 'Objetivos Trimestrales (≡ → Análisis)', text: 'Selector de año y tarjetas para 1er Trimestre (Ene–Mar), 2º (Abr–Jun), 3er (Jul–Sep) y 4º (Oct–Dic), con cálculo automático de facturado y estado (Conseguido, En curso, No conseguido o Pendiente).' },
            { label: 'Departamentos (desde Dash)', text: 'Agenda interna con buscador por voz, copia rápida de datos y botones para llamar, escribir por WhatsApp, enviar correo o consultar funciones.' }
        ]
    },
    {
        id: 'manual-sec-cambio-ano',
        num: '11 · Automatismos',
        shortTitle: 'Cambio año',
        title: 'Qué hace la app al cambiar de año',
        icon: 'event_repeat',
        tone: 'green',
        intro: 'Al cerrar un año y empezar uno nuevo, la app realiza estos pasos automáticamente al abrirla para ahorrarte trabajo y evitar errores:',
        items: [
            { label: 'Autorrelleno de ventas', text: 'Del 1 de febrero a diciembre rellena el mes anterior sumando sus pedidos. Para diciembre se activa a partir del 23 de diciembre (y si aún suma 0 € o quedó pendiente, vuelve a intentarlo al abrir en los últimos días o en enero). Nunca pisa un importe manual mayor que 0 ni rellena si no hay pedidos.' },
            { label: 'Nuevo ejercicio automático', text: 'Al arrancar por primera vez en enero crea automáticamente las columnas del nuevo año en Ventas Mensuales (sales_history) y Facturación Real (invoice_history).' },
            { label: 'Objetivos del nuevo año', text: 'Si ya habías guardado los objetivos del año entrante, se activan solos en enero y los objetivos del año anterior quedan respaldados en el historial para que no se pierdan.' },
            { label: 'Numeración de pedidos a 1', text: 'La numeración se reinicia automáticamente a 1 para el nuevo año (identificador interno AÑO-1, p. ej. 2027-1), respetando siempre la fecha local del móvil.' },
            { label: 'Reinicio esperado de Alertas y Mapa', text: 'Es normal que en enero Alertas empiece vacía y en el Mapa los clientes pasen a Sin ped.: ambas vistas muestran solo la actividad (pedidos) del año en curso.' },
            { label: 'Informe Anual PDF a Drive', text: 'Durante enero (una sola vez, con conexión a internet y si hubo pedidos el año cerrado), genera y sube automáticamente Informe_Anual_AÑO.pdf a Google Drive (7 páginas A4 legibles con KPIs, objetivos 3%/4%/5%, comisiones, evolución multi-año, salud de cartera, diagnóstico Bien/Regular/Mal/Oportunidades, mes a mes con Importe medio, trimestres, comunidades con diagnóstico claro sin cortes, Top 15, subidas, caídas, sin pedido con teléfono, nuevos clientes, conclusiones, escenarios de objetivo, Top 5 acciones, guía estacional, metas por comunidad, checklist de enero y notas de seguimiento). Si en enero ya existía una copia antigua en Excel, se regenera en PDF. También puedes descargarlo al móvil o subirlo manualmente en ≡ → Backups → Años Comerciales → Informe Anual PDF.' },
            { label: 'Informe de Cierre Anual en Dashboard', text: 'En enero aparece en el Dashboard el aviso Informe anual AÑO en PDF con botón Descargar PDF directo (y opción Ocultar). Además, desde el botón Informe de la cabecera del Dashboard puedes descargar el Informe Ejecutivo PDF completo para cualquier año, previsualizar ventas o exportar los datos en Excel.' },
            { label: 'Auto-Backup diario', text: 'La copia automática en Google Drive sigue funcionando igual todo el año: de lunes a viernes a partir de las 20:30 h (una sola copia automática al día, sin distinguir festivos).' }
        ],
        tip: 'Si en enero abriste la app sin cobertura, el Resumen Anual a Drive se intentará subir automáticamente en cuanto tu móvil recupere conexión.'
    },
    {
        id: 'manual-sec-backups',
        num: '12 · Seguridad y PWA',
        shortTitle: 'Backups',
        title: 'Backups, Preferencias y Uso Offline',
        icon: 'cloud_done',
        tone: 'slate',
        intro: 'En ≡ → Backups proteges toda tu información en la nube y adaptas la app a tu forma habitual de trabajar.',
        items: [
            { label: 'Copia en la Nube (Google Drive)', text: 'Auto-Backup de lunes a viernes desde las 20:30 h (una copia al día, sin distinguir festivos), subida manual con Guardar Ahora y botón Ver Historial para restaurar o eliminar copias anteriores.' },
            { label: 'Copia en Excel (.XLSX)', text: 'Descarga copia local en Excel, importa un archivo Excel o pulsa Subir copia Excel a Google Drive. Incluye también Posibles Clientes e historial de visitas.' },
            { label: 'Clientes (Excel y Drive)', text: 'Usa Bajar Drive, Subir Drive o Importar Excel de Clientes (incluye la columna ESTADO para guardar Activo, Cerrado o Jubilado en la nube). Muestra un indicador si tienes cambios de clientes pendientes de subir.' },
            { label: 'Histórico 2022–2025 (JSON)', text: 'Permite añadir pedidos históricos desde un archivo JSON limpio sin borrar ni sobrescribir tus pedidos actuales (muestra resumen por año y evita duplicados). Incluye el botón Quitar histórico importado para revertir solo ese bloque si lo necesitas.' },
            { label: 'WhatsApp y Correo', text: 'Elige tu app preferida (WhatsApp Business, Personal o Preguntar; Predeterminada, Gmail, Outlook o Preguntar) y guarda tu correo de trabajo opcional.' },
            { label: 'Servidor Google Drive y Token', text: 'Configura la URL de Apps Script, añade una Clave secreta (Token opcional) si usas API_SECRET en tu script y comprueba el acceso con Probar enlace.' },
            { label: 'Años Comerciales', text: 'Consulta los ejercicios activos, añade años nuevos con Añadir y genera cuando quieras el archivo Resumen Anual a Drive.' },
            { label: 'Modo Offline / PWA y actualización', text: 'Instala la app en la pantalla de inicio para usarla a pantalla completa (con pantalla de arranque bicolor App Ventas) y sin cobertura. Cuando haya mejoras publicadas verás el aviso Nueva versión disponible con el botón Actualizar.' }
        ],
        tip: 'Pulsa Actualizar cuando veas el aviso de nueva versión para cargar siempre las últimas mejoras sin perder tus datos guardados en el móvil.'
    }
];

function buildManualSectionHtml(section) {
    const itemsHtml = section.items.map(item => `
        <li class="manual-item-row">
            <span class="manual-item-dot"></span>
            <div><strong>${item.label}:</strong> ${item.text}</div>
        </li>
    `).join('');

    const tiersHtml = section.tiers ? `
        <div class="manual-tier-chips">
            <span class="manual-chip is-red"><span class="manual-chip-dot"></span>Rojo · 2% (bajo 3%)</span>
            <span class="manual-chip is-amber"><span class="manual-chip-dot"></span>Ámbar · 3%</span>
            <span class="manual-chip is-blue"><span class="manual-chip-dot"></span>Azul · 4%</span>
            <span class="manual-chip is-green"><span class="manual-chip-dot"></span>Verde · 5%</span>
        </div>
    ` : '';

    const tipHtml = section.tip ? `
        <div class="manual-tip-box">
            <span class="material-icons-round">tips_and_updates</span>
            <span>${section.tip}</span>
        </div>
    ` : '';

    return `
        <section id="${section.id}" class="manual-section-card">
            <div class="manual-sec-head">
                <span class="manual-sec-icon tone-${section.tone}">
                    <span class="material-icons-round">${section.icon}</span>
                </span>
                <div class="manual-sec-heading">
                    <span class="manual-sec-num">${section.num}</span>
                    <h3 class="manual-sec-title">${section.title}</h3>
                </div>
            </div>
            <p class="manual-sec-intro">${section.intro}</p>
            <ul class="manual-item-list">${itemsHtml}</ul>
            ${tiersHtml}
            ${tipHtml}
        </section>
    `;
}

function scrollToManualSection(sectionId) {
    const target = document.getElementById(sectionId);
    if (target) {
        target.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
}

function openInfoModal() {
    let modal = document.getElementById('infoModal');
    if (!modal) {
        modal = document.createElement('div');
        modal.id = 'infoModal';
        modal.className = 'modal-overlay';
        modal.onclick = (e) => {
            if (e.target && e.target.id === 'infoModal') closeInfoModal();
        };
        document.body.appendChild(modal);
    }

    // Bloquear scroll de fondo
    document.body.style.overflow = 'hidden';

    const tocPillsHtml = MANUAL_SECTIONS.map(sec => `
        <button type="button" class="manual-toc-pill" onclick="scrollToManualSection('${sec.id}')">
            <span class="material-icons-round">${sec.icon}</span>
            <span>${sec.shortTitle}</span>
        </button>
    `).join('');

    const sectionsHtml = MANUAL_SECTIONS.map(buildManualSectionHtml).join('');

    const manualContent = `
        <div class="manual-modal-card" role="dialog" aria-modal="true" aria-labelledby="manualModalTitle">
            <div class="manual-modal-header">
                <div class="manual-head-left">
                    <span class="manual-head-icon">
                        <span class="material-icons-round">menu_book</span>
                    </span>
                    <div class="manual-head-titles">
                        <h2 id="manualModalTitle" class="manual-head-title">Manual de Usuario</h2>
                        <p class="manual-head-sub">Guía completa paso a paso · App Ventas</p>
                    </div>
                </div>
                <button type="button" class="ana-modal-close" onclick="closeInfoModal()" title="Cerrar manual" aria-label="Cerrar manual">
                    <span class="material-icons-round">close</span>
                </button>
            </div>

            <div class="manual-scroll-body">
                <div class="manual-hero-card">
                    <div class="manual-hero-eyebrow">
                        <span class="material-icons-round">auto_awesome</span>
                        <span>Guía de bienvenida</span>
                    </div>
                    <p class="manual-author-label">Aplicación creada por</p>
                    <p class="manual-author-name">Manuel F. Serantes Pérez</p>
                    <p class="manual-hero-desc">
                        Todo lo que necesitas para controlar tus pedidos, clientes, rutas GPS, facturación y objetivos comerciales desde el móvil.
                    </p>
                    <div class="manual-quickstart-grid">
                        <div class="manual-step-chip">
                            <span class="manual-step-num">Paso 1</span>
                            <span class="manual-step-text">Revisa Backups y Drive en ≡</span>
                        </div>
                        <div class="manual-step-chip">
                            <span class="manual-step-num">Paso 2</span>
                            <span class="manual-step-text">Consulta Dash, Clientes y Mapa</span>
                        </div>
                        <div class="manual-step-chip">
                            <span class="manual-step-num">Paso 3</span>
                            <span class="manual-step-text">Anota pedidos y rutas al vuelo</span>
                        </div>
                    </div>
                </div>

                <div class="manual-toc-card">
                    <p class="manual-toc-title">
                        <span class="material-icons-round">bolt</span>
                        <span>Acceso rápido a capítulos</span>
                    </p>
                    <div class="manual-toc-pills">
                        ${tocPillsHtml}
                    </div>
                </div>

                ${sectionsHtml}

                <div class="manual-footer-card">
                    <div>
                        <p class="manual-footer-credit-label">Aplicación diseñada y desarrollada por</p>
                        <p class="manual-footer-credit-name">Manuel F. Serantes Pérez</p>
                    </div>
                    <button type="button" class="manual-close-cta" onclick="closeInfoModal()">
                        <span class="material-icons-round" style="font-size: 18px;">check_circle</span>
                        <span>Entendido, volver a la app</span>
                    </button>
                </div>
            </div>
        </div>
    `;

    modal.innerHTML = manualContent;
    modal.classList.add('open');
    syncModalBodyScroll();
}

function closeInfoModal() {
    const modal = document.getElementById('infoModal');
    if (modal) {
        modal.classList.remove('open');
        syncModalBodyScroll();
    }
}

window.openInfoModal = openInfoModal;
window.closeInfoModal = closeInfoModal;
window.scrollToManualSection = scrollToManualSection;

if (typeof document !== 'undefined' && !window._commonEscListenerAttached) {
    window._commonEscListenerAttached = true;
    document.addEventListener('keydown', (e) => {
        if (e.key !== 'Escape') return;
        const infoModal = document.getElementById('infoModal');
        if (infoModal && infoModal.classList.contains('open')) {
            closeInfoModal();
            return;
        }
        const navOverlay = document.getElementById('navMenuOverlay') || document.getElementById('navMenu');
        if (navOverlay && navOverlay.classList.contains('open')) {
            closeNavMenu();
        }
    });
}

// --- 🎙️ DICTADO POR VOZ A TEXTO (ES-ES) ---
window._activeSpeechRecognition = null;
window._activeSpeechBtn = null;
window._activeSpeechSessionId = 0;
window._activeSpeechRestoreBtn = null;

window.toggleVoiceDictation = function(targetId, btnEl, onCompleteCallback = null) {
    const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechRec) {
        alert("Tu navegador no soporta dictado directo por voz. Puedes usar el micrófono del teclado de tu móvil.");
        return;
    }

    const targetEl = document.getElementById(targetId);
    if (!targetEl) return;

    // Si ya estaba escuchando, detener limpiamente sin contaminar una posible nueva sesión
    if (window._activeSpeechRecognition) {
        const wasSameBtn = window._activeSpeechBtn === btnEl;
        stopVoiceDictationIfActive();
        if (wasSameBtn) return;
    }

    const isTextarea = targetEl.tagName === 'TEXTAREA';
    const recognition = new SpeechRec();
    recognition.lang = 'es-ES';
    recognition.interimResults = !isTextarea;
    recognition.maxAlternatives = 1;
    recognition.continuous = false;

    const sessionId = ++window._activeSpeechSessionId;
    const originalHtml = btnEl ? btnEl.innerHTML : '';
    const originalBg = btnEl ? btnEl.style.background : '';
    const originalColor = btnEl ? btnEl.style.color : '';
    const originalBorder = btnEl ? btnEl.style.borderColor : '';

    const restoreVisualBtn = () => {
        if (btnEl) {
            btnEl.innerHTML = originalHtml;
            btnEl.style.background = originalBg;
            btnEl.style.color = originalColor;
            btnEl.style.borderColor = originalBorder;
            btnEl.classList.remove('voice-recording-pulse');
        }
    };

    const restoreSession = () => {
        restoreVisualBtn();
        if (window._activeSpeechSessionId === sessionId) {
            window._activeSpeechRecognition = null;
            window._activeSpeechBtn = null;
            window._activeSpeechRestoreBtn = null;
        }
    };

    const isIconOnlyBtn = btnEl && (
        btnEl.classList.contains('pro-search-mic-btn') ||
        btnEl.dataset.iconOnly === 'true'
    );

    if (btnEl) {
        if (isIconOnlyBtn) {
            btnEl.innerHTML = '<span class="material-icons-round">graphic_eq</span>';
        } else {
            btnEl.innerHTML = '<span class="material-icons-round" style="font-size: 16px;">graphic_eq</span><span>Escuchando...</span>';
        }
        btnEl.style.background = '#fee2e2';
        btnEl.style.color = '#dc2626';
        btnEl.style.borderColor = '#fca5a5';
        btnEl.classList.add('voice-recording-pulse');
    }

    window._activeSpeechRecognition = recognition;
    window._activeSpeechBtn = btnEl;
    window._activeSpeechRestoreBtn = restoreVisualBtn;

    recognition.onresult = (event) => {
        if (window._activeSpeechSessionId !== sessionId) return;
        let transcript = '';
        let hasFinal = false;
        if (event.results) {
            for (let i = 0; i < event.results.length; i++) {
                transcript += event.results[i][0]?.transcript || '';
                if (event.results[i].isFinal) hasFinal = true;
            }
        }
        if (transcript.trim()) {
            const cleanText = transcript.trim().replace(/[.,;!?]+$/, '');

            if (isTextarea) {
                if (!hasFinal) return;
                const capitalized = cleanText.charAt(0).toUpperCase() + cleanText.slice(1);
                const currentVal = (targetEl.value || '').trim();
                targetEl.value = currentVal
                    ? (currentVal.endsWith('.') || currentVal.endsWith(',') ? `${currentVal} ${capitalized}` : `${currentVal}. ${capitalized}`)
                    : capitalized;
            } else {
                // En buscadores e inputs de una línea, escribir el texto limpio directamente en tiempo real
                targetEl.value = cleanText;
            }

            targetEl.dispatchEvent(new Event('input', { bubbles: true }));
            targetEl.dispatchEvent(new Event('keyup', { bubbles: true }));

            if (targetId === 'clientSearchInput' && typeof window.filterClients === 'function') {
                window.filterClients(targetEl.value);
            } else if (targetId === 'searchPedidosInput' && typeof window.filterPedidos === 'function') {
                window.filterPedidos();
            } else if (targetId === 'alertSearchInput' && typeof window.filterAlerts === 'function') {
                window.filterAlerts();
            } else if (targetId === 'mapSearchInput') {
                if (typeof window.toggleMapClearBtn === 'function') window.toggleMapClearBtn();
                if (hasFinal && typeof window.searchLocation === 'function') window.searchLocation();
            }

            if (hasFinal && typeof onCompleteCallback === 'function') {
                onCompleteCallback(targetEl.value);
            }
        }
    };

    recognition.onerror = (event) => {
        console.warn("Aviso dictado por voz:", event.error);
        restoreSession();
        if (event.error === 'not-allowed') {
            alert("Permiso de micrófono denegado. Activa el permiso de micrófono en el navegador para usar el dictado por voz.");
        }
    };

    recognition.onend = () => {
        restoreSession();
    };

    try {
        recognition.start();
    } catch (e) {
        restoreSession();
    }
};

// --- 🧭 RADAR "¿QUIÉN TENGO CERCA AHORA MISMO?" ---
function _calcRadarDistanceKm(lat1, lng1, lat2, lng2) {
    const R = 6371;
    const toRad = d => d * Math.PI / 180;
    const dLat = toRad(lat2 - lat1);
    const dLng = toRad(lng2 - lng1);
    const a = Math.sin(dLat / 2) ** 2 +
              Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) *
              Math.sin(dLng / 2) ** 2;
    return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

window._radarFilterMode = window._radarFilterMode || 'all'; // 'all' | 'clients' | 'prospects'
window._radarLastRenderer = null;
window._radarRequestToken = window._radarRequestToken || 0;

window.setNearbyRadarFilter = function(mode) {
    if (!['all', 'clients', 'prospects'].includes(mode)) mode = 'all';
    window._radarFilterMode = mode;
    if (typeof window._radarLastRenderer === 'function' && window.lastUserCoords) {
        const coords = parseValidCoords(window.lastUserCoords.lat, window.lastUserCoords.lng);
        if (coords) {
            window._radarLastRenderer(coords.lat, coords.lng, Boolean(window._radarLastIsCached));
        }
    }
};

window.openNearbyRadarModal = async function() {
    const requestToken = ++window._radarRequestToken;
    window._radarLastIsCached = false;

    let modal = document.getElementById('nearbyRadarModal');
    if (!modal) {
        modal = document.createElement('div');
        modal.id = 'nearbyRadarModal';
        modal.className = 'modal-overlay';
        document.body.appendChild(modal);
    }
    modal.onclick = (e) => {
        if (e.target && e.target.id === 'nearbyRadarModal') {
            closeNearbyRadarModal();
        }
    };
    modal.style.zIndex = '2600';

    const isDark = document.body.classList.contains('dark-mode');
    const shellBg = isDark ? '#0f172a' : '#f8fafc';
    const cardBg = isDark ? '#1e293b' : '#ffffff';
    const borderCol = isDark ? '#334155' : '#e2e8f0';
    const titleCol = isDark ? '#f8fafc' : '#0f172a';
    const mutedCol = isDark ? '#94a3b8' : '#64748b';
    const barBg = isDark ? '#1e293b' : '#ffffff';
    const locCol = isDark ? '#38bdf8' : '#0369a1';
    const distBg = isDark ? 'rgba(14, 165, 233, 0.16)' : '#f0f9ff';
    const distBorder = isDark ? 'rgba(56, 189, 248, 0.35)' : '#bae6fd';
    const distCol = isDark ? '#7dd3fc' : '#0284c7';
    const sepCol = isDark ? '#334155' : '#f1f5f9';

    modal.innerHTML = `
        <div class="modal-content" style="max-width: 520px; width: 96%; max-height: 90vh; border-radius: 24px; overflow: hidden; padding: 0; background: ${shellBg}; margin: auto;">
            <div style="background: linear-gradient(135deg, #009ee3 0%, #0284c7 100%); padding: 1.05rem 1.25rem; display: flex; justify-content: space-between; align-items: center; color: white;">
                <div style="display: flex; align-items: center; gap: 10px; min-width: 0;">
                    <div style="width: 36px; height: 36px; border-radius: 10px; background: rgba(255, 255, 255, 0.2); display: flex; align-items: center; justify-content: center; color: #ffffff; flex-shrink: 0;">
                        <span class="material-icons-round" style="font-size: 21px;">my_location</span>
                    </div>
                    <div style="min-width: 0;">
                        <h2 style="font-size: 1rem; font-weight: 800; margin: 0; letter-spacing: -0.2px; text-transform: uppercase;">Cerca de Mí</h2>
                        <p id="radarSubtitleStatus" style="font-size: 11px; color: rgba(255,255,255,0.88); margin: 2px 0 0; font-weight: 600;">Obteniendo tu posición GPS...</p>
                    </div>
                </div>
                <button type="button" onclick="closeNearbyRadarModal()" style="background: rgba(255,255,255,0.18); border: 1px solid rgba(255,255,255,0.25); color: white; width: 38px; height: 38px; border-radius: 10px; display: flex; align-items: center; justify-content: center; cursor: pointer; flex-shrink: 0;" aria-label="Cerrar">
                    <span class="material-icons-round" style="font-size: 20px;">close</span>
                </button>
            </div>
            <div id="nearbyRadarFilterBar" style="display: flex; gap: 6px; padding: 10px 14px 8px; background: ${barBg}; border-bottom: 1px solid ${borderCol};"></div>
            <div id="nearbyRadarBody" style="padding: 0.9rem 1rem 1.15rem; overflow-y: auto; max-height: calc(90vh - 134px);">
                <div style="text-align: center; padding: 3rem 1rem; color: ${mutedCol};">
                    <span class="material-icons-round animate-spin" style="font-size: 36px; color: #0ea5e9; margin-bottom: 10px;">my_location</span>
                    <p style="font-weight: 800; font-size: 14px; margin: 0;">Localizando tu vehículo por GPS...</p>
                    <p style="font-size: 12px; color: ${mutedCol}; margin-top: 4px;">Calculando distancia a clientes y posibles más cercanos</p>
                </div>
            </div>
        </div>
    `;
    modal.classList.add('open');
    syncModalBodyScroll();

    const renderFilterBar = (counts) => {
        const bar = document.getElementById('nearbyRadarFilterBar');
        if (!bar) return;
        const mode = window._radarFilterMode || 'all';
        const tabs = [
            { id: 'all', label: `Todos (${counts.all})`, activeBg: '#0284c7', activeBorder: '#0284c7', activeColor: '#ffffff' },
            { id: 'clients', label: `Clientes (${counts.clients})`, activeBg: '#0f172a', activeBorder: '#0f172a', activeColor: '#ffffff' },
            { id: 'prospects', label: `Posibles (${counts.prospects})`, activeBg: '#f59e0b', activeBorder: '#d97706', activeColor: '#ffffff' }
        ];
        bar.innerHTML = tabs.map(t => {
            const active = mode === t.id;
            const bg = active ? t.activeBg : (isDark ? '#0f172a' : '#f1f5f9');
            const bd = active ? t.activeBorder : borderCol;
            const col = active ? t.activeColor : (isDark ? '#cbd5e1' : '#475569');
            return `<button type="button" onclick="window.setNearbyRadarFilter('${t.id}')" style="flex: 1; min-height: 40px; border-radius: 12px; border: 1.5px solid ${bd}; background: ${bg}; color: ${col}; font-size: 12px; font-weight: 800; cursor: pointer; padding: 4px 6px; white-space: nowrap; transition: transform 0.12s ease;">${t.label}</button>`;
        }).join('');
    };

    const renderRadarResults = async (userLat, userLng, isCached = false, cachedFailed = false) => {
        if (requestToken !== window._radarRequestToken) return;
        const validUserCoords = parseValidCoords(userLat, userLng);
        if (!validUserCoords) return;
        userLat = validUserCoords.lat;
        userLng = validUserCoords.lng;

        window.lastUserCoords = { lat: userLat, lng: userLng };
        window._radarLastIsCached = Boolean(isCached);
        const subtitle = document.getElementById('radarSubtitleStatus');
        const mode = window._radarFilterMode || 'all';

        const clients = await dataManager.getClients();
        const orders = await dataManager.getOrders();
        const rawProspects = (typeof dataManager.getProspects === 'function')
            ? await dataManager.getProspects()
            : [];
        if (requestToken !== window._radarRequestToken) return;

        const prospects = Array.isArray(rawProspects)
            ? rawProspects.filter(p => p && p.status !== 'descartado')
            : [];
        const now = new Date();
        const prospectStatusLabels = {
            nuevo: 'Nuevo',
            visitado: 'Visitado',
            interesado: 'Interesado',
            descartado: 'Descartado'
        };

        const normRadarKey = (val) => (typeof normalizeTextKey === 'function')
            ? normalizeTextKey(val || '')
            : String(val || '').trim().toLowerCase();

        // Indexar pedidos por cliente en O(n + m) respetando la semántica exacta de isOrderForClient
        const ordersByCode = new Map();
        const ordersByNameNoCode = new Map();
        const ordersByNameAll = new Map();
        for (const o of orders) {
            if (!o) continue;
            const oCode = o.clientCode !== undefined && o.clientCode !== null ? String(o.clientCode).trim() : '';
            const oName = normRadarKey(o.shop || o['Cliente'] || '');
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
        }

        const getOrdersForClientIndexed = (c) => {
            if (!c) return [];
            const cCode = c.code !== undefined && c.code !== null ? String(c.code).trim() : '';
            const cName = normRadarKey(c.name || '');
            if (cCode) {
                const byCode = ordersByCode.get(cCode) || [];
                const byName = cName ? (ordersByNameNoCode.get(cName) || []) : [];
                if (byCode.length && byName.length) return byCode.concat(byName);
                return byCode.length ? byCode : byName;
            }
            return cName ? (ordersByNameAll.get(cName) || []) : [];
        };

        const buildClientRadarItem = (c, lat, lng, distKm) => {
            const cOrders = getOrdersForClientIndexed(c)
                .slice()
                .sort((a, b) => new Date(b.dateISO || b.date) - new Date(a.dateISO || a.date));

            let lastOrderDays = null;
            let lastOrderAmount = 0;
            let lastOrderDateStr = '';
            if (cOrders.length > 0) {
                const lastOrder = cOrders[0];
                const d = new Date(lastOrder.dateISO || lastOrder.date);
                if (!isNaN(d.getTime())) {
                    lastOrderDays = Math.max(0, Math.floor((now - d) / (1000 * 60 * 60 * 24)));
                    lastOrderAmount = Math.round(parseFloat(lastOrder.amount) || 0);
                    lastOrderDateStr = d.toLocaleDateString('es-ES');
                }
            }

            let lastVisitDays = null;
            if (c.lastVisitDate) {
                const vd = new Date(c.lastVisitDate);
                if (!isNaN(vd.getTime())) {
                    lastVisitDays = Math.max(0, Math.floor((now - vd) / (1000 * 60 * 60 * 24)));
                }
            }

            const locNorm = normRadarKey(c.location || '');

            return {
                isProspect: false,
                client: c,
                lat,
                lng,
                distKm,
                locNorm,
                lastOrderDays,
                lastOrderAmount,
                lastOrderDateStr,
                lastVisitDays
            };
        };

        const buildProspectRadarItem = (p, lat, lng, distKm) => {
            const locNorm = normRadarKey(p.location || '');
            return {
                isProspect: true,
                prospect: p,
                lat,
                lng,
                distKm,
                locNorm
            };
        };

        const clientsWithDist = [];
        clients.forEach(c => {
            if (!c) return;
            const coords = parseValidCoords(c.lat, c.lng);
            if (!coords) return;

            const distKm = _calcRadarDistanceKm(userLat, userLng, coords.lat, coords.lng);
            clientsWithDist.push(buildClientRadarItem(c, coords.lat, coords.lng, distKm));
        });
        clientsWithDist.sort((a, b) => a.distKm - b.distKm);

        const prospectsWithDist = [];
        prospects.forEach(p => {
            if (!p) return;
            const coords = parseValidCoords(p.lat, p.lng);
            if (!coords) return;

            const distKm = _calcRadarDistanceKm(userLat, userLng, coords.lat, coords.lng);
            prospectsWithDist.push(buildProspectRadarItem(p, coords.lat, coords.lng, distKm));
        });
        prospectsWithDist.sort((a, b) => a.distKm - b.distKm);

        // Construir grupo cercano de clientes (comportamiento histórico intacto)
        const seedClients = clientsWithDist.slice(0, 10);
        const includedCodes = new Set(seedClients.map(item => String(item.client.code)));
        const nearbyLocations = new Set();
        const locationMaxDist = new Map();

        seedClients.forEach(item => {
            if (item.locNorm) {
                nearbyLocations.add(item.locNorm);
                const prevMax = locationMaxDist.get(item.locNorm) || 0;
                if (item.distKm > prevMax) locationMaxDist.set(item.locNorm, item.distKm);
            }
        });

        const nearbyClients = [...seedClients];
        clientsWithDist.forEach(item => {
            const codeStr = String(item.client.code);
            if (!includedCodes.has(codeStr) && item.locNorm && nearbyLocations.has(item.locNorm)) {
                includedCodes.add(codeStr);
                nearbyClients.push(item);
            }
        });

        clients.forEach(c => {
            if (!c) return;
            const codeStr = String(c.code);
            if (includedCodes.has(codeStr)) return;
            const locNorm = (typeof normalizeTextKey === 'function')
                ? normalizeTextKey(c.location || '')
                : String(c.location || '').trim().toLowerCase();
            if (locNorm && nearbyLocations.has(locNorm)) {
                includedCodes.add(codeStr);
                const refDist = (locationMaxDist.get(locNorm) || 0) + 0.05;
                nearbyClients.push(buildClientRadarItem(c, null, null, refDist));
            }
        });

        // Incluir posibles cercanos (los que caen en las mismas poblaciones o dentro del radio máximo seed)
        const maxSeedClientDist = seedClients.length > 0 ? seedClients[seedClients.length - 1].distKm : Infinity;
        const includedProspectIds = new Set();
        const nearbyProspectsForAll = [];

        prospectsWithDist.forEach(item => {
            const pid = String(item.prospect.id || '');
            if (item.distKm <= maxSeedClientDist || (item.locNorm && nearbyLocations.has(item.locNorm))) {
                includedProspectIds.add(pid);
                nearbyProspectsForAll.push(item);
            }
        });

        // En pestaña "Posibles", mostrar siempre los 15 más próximos con GPS (+ mismas poblaciones)
        const prospectSeed = prospectsWithDist.slice(0, 15);
        const prospectTabItems = [...prospectSeed];
        const prospectTabIds = new Set(prospectSeed.map(x => String(x.prospect.id || '')));
        const prospectTowns = new Set(prospectSeed.map(x => x.locNorm).filter(Boolean));
        prospectsWithDist.forEach(item => {
            const pid = String(item.prospect.id || '');
            if (!prospectTabIds.has(pid) && item.locNorm && prospectTowns.has(item.locNorm)) {
                prospectTabIds.add(pid);
                prospectTabItems.push(item);
            }
        });

        let finalResults = [];
        if (mode === 'clients') {
            finalResults = [...nearbyClients];
        } else if (mode === 'prospects') {
            finalResults = [...prospectTabItems];
        } else {
            finalResults = [...nearbyClients, ...nearbyProspectsForAll];
        }
        finalResults.sort((a, b) => a.distKm - b.distKm);

        const countInfo = {
            all: nearbyClients.length + nearbyProspectsForAll.length,
            clients: nearbyClients.length,
            prospects: prospectsWithDist.length
        };
        renderFilterBar(countInfo);

        if (subtitle) {
            const numTowns = nearbyLocations.size;
            const cacheLabel = cachedFailed ? 'última ubicación guardada' : 'ubicación en caché · afinando GPS...';
            if (mode === 'prospects') {
                subtitle.textContent = isCached
                    ? `${finalResults.length} posibles cercanos (${cacheLabel})`
                    : `${finalResults.length} ${finalResults.length === 1 ? 'posible cliente cercano' : 'posibles clientes cercanos'} con GPS`;
            } else if (mode === 'clients') {
                subtitle.textContent = isCached
                    ? `${finalResults.length} clientes cercanos (${cacheLabel})`
                    : `${finalResults.length} clientes en ${numTowns || 1} ${numTowns === 1 ? 'población cercana' : 'poblaciones cercanas'}`;
            } else {
                const pCount = nearbyProspectsForAll.length;
                const pSuffix = pCount > 0 ? ` · ${pCount} ${pCount === 1 ? 'posible' : 'posibles'}` : '';
                subtitle.textContent = isCached
                    ? `${finalResults.length} resultados cercanos (${cacheLabel})`
                    : `${nearbyClients.length} clientes${pSuffix} cerca de ti`;
            }
        }

        const bodyEl = document.getElementById('nearbyRadarBody');
        if (!bodyEl) return;

        const cachedBannerHtml = isCached ? `
            <div style="display: flex; align-items: center; gap: 8px; padding: 9px 12px; margin-bottom: 10px; border-radius: 12px; background: ${isDark ? 'rgba(245, 158, 11, 0.14)' : '#fffbeb'}; border: 1px solid ${isDark ? 'rgba(245, 158, 11, 0.35)' : '#fde68a'}; color: ${isDark ? '#fcd34d' : '#92400e'}; font-size: 11.5px; font-weight: 700; line-height: 1.35;">
                <span class="material-icons-round" style="font-size: 17px; flex-shrink: 0;">gps_not_fixed</span>
                <span>${cachedFailed
                    ? 'No se pudo actualizar el GPS. Mostrando resultados con tu última ubicación guardada.'
                    : 'Mostrando resultados con tu última ubicación guardada mientras se actualiza el GPS.'}</span>
            </div>
        ` : '';

        if (finalResults.length === 0) {
            const emptyMsg = mode === 'prospects'
                ? 'No hay posibles clientes con coordenadas GPS registradas.'
                : 'No hay clientes con coordenadas GPS registradas.';
            bodyEl.innerHTML = cachedBannerHtml + `<div style="text-align: center; padding: 3rem 1rem; color: ${mutedCol}; font-weight: 700;">${emptyMsg}</div>`;
            return;
        }

        bodyEl.innerHTML = cachedBannerHtml + `<div style="display: flex; flex-direction: column; gap: 10px;">` + finalResults.map((item, idx) => {
            if (item.isProspect) {
                const p = item.prospect;
                const pidStr = String(p.id || '');
                const safePidAttr = escapeHtml(pidStr);
                const distFormatted = item.distKm < 1
                    ? `${Math.round(item.distKm * 1000)} m`
                    : `${item.distKm.toFixed(1).replace('.', ',')} km`;
                const pStatus = String(p.status || 'nuevo').toLowerCase();
                const pStatusLabel = prospectStatusLabels[pStatus] || 'Nuevo';
                const mapsAction = `window.open('https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(item.lat)},${encodeURIComponent(item.lng)}', '_blank', 'noopener,noreferrer')`;
                const cleanRadarPhone = extractPrimaryPhone(p.phone);
                const hasPhoneDigits = cleanRadarPhone.length > 0;

                return `
                    <div data-prospect-id="${safePidAttr}"
                         onclick="closeNearbyRadarModal(); if(typeof window.openProspectDetailModal==='function') window.openProspectDetailModal(this.dataset.prospectId)"
                         style="background: ${cardBg}; border: 1.5px solid ${isDark ? 'rgba(245, 158, 11, 0.45)' : '#fcd34d'}; border-radius: 18px; padding: 12px 14px; box-shadow: 0 3px 10px rgba(245, 158, 11, 0.08); cursor: pointer;">
                        <div style="display: flex; justify-content: space-between; align-items: flex-start; gap: 8px; margin-bottom: 6px;">
                            <div style="min-width: 0; flex: 1;">
                                <div style="display: flex; align-items: center; gap: 6px; flex-wrap: nowrap;">
                                    <span style="background: #d97706; color: white; font-size: 10px; font-weight: 900; padding: 2px 6px; border-radius: 6px; flex-shrink: 0;">${idx + 1}</span>
                                    <span style="background: ${isDark ? 'rgba(245, 158, 11, 0.22)' : '#fef3c7'}; color: ${isDark ? '#fbbf24' : '#b45309'}; border: 1px solid ${isDark ? 'rgba(245, 158, 11, 0.45)' : '#fcd34d'}; font-size: 9.5px; font-weight: 900; padding: 2px 6px; border-radius: 999px; letter-spacing: 0.3px; flex-shrink: 0;">POSIBLE</span>
                                    <span style="font-size: 14px; font-weight: 900; color: ${titleCol}; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; text-transform: uppercase;">${escapeHtml(p.name || 'Posible cliente')}</span>
                                </div>
                                <div style="font-size: 11px; font-weight: 700; color: ${locCol}; margin-top: 3px; display: flex; align-items: center; gap: 4px;">
                                    <span class="material-icons-round" style="font-size: 13px;">place</span>
                                    <span>${escapeHtml(p.location || 'Sin localidad')}${p.address ? ' · ' + escapeHtml(p.address) : ''}</span>
                                </div>
                            </div>
                            <div style="background: ${isDark ? 'rgba(245, 158, 11, 0.16)' : '#fffbeb'}; color: ${isDark ? '#fbbf24' : '#b45309'}; border: 1px solid ${isDark ? 'rgba(245, 158, 11, 0.35)' : '#fde68a'}; padding: 4px 9px; border-radius: 10px; font-size: 12px; font-weight: 900; white-space: nowrap; flex-shrink: 0;">
                                📍 ${distFormatted}
                            </div>
                        </div>

                        <div style="display: flex; flex-wrap: wrap; gap: 6px; margin-bottom: 8px;">
                            <span style="background: ${isDark ? 'rgba(245, 158, 11, 0.16)' : '#fffbeb'}; color: ${isDark ? '#fcd34d' : '#92400e'}; border: 1px solid ${isDark ? 'rgba(245, 158, 11, 0.35)' : '#fde68a'}; padding: 3px 8px; border-radius: 999px; font-size: 10px; font-weight: 800;">Estado: ${escapeHtml(pStatusLabel)}</span>
                            ${p.nextVisitDate ? `<span style="background: ${isDark ? 'rgba(14, 165, 233, 0.16)' : '#f0f9ff'}; color: ${isDark ? '#7dd3fc' : '#0369a1'}; border: 1px solid ${isDark ? 'rgba(56, 189, 248, 0.3)' : '#bae6fd'}; padding: 3px 8px; border-radius: 999px; font-size: 10px; font-weight: 800;">📅 Visita: ${escapeHtml(p.nextVisitDate)}</span>` : ''}
                        </div>

                        ${p.notes ? `
                            <div style="background: ${isDark ? 'rgba(245, 158, 11, 0.12)' : '#fffbeb'}; border-left: 3px solid #f59e0b; padding: 5px 8px; border-radius: 6px; font-size: 11px; color: ${isDark ? '#fde68a' : '#92400e'}; font-weight: 600; margin-bottom: 8px;">
                                📝 ${escapeHtml(p.notes)}
                            </div>
                        ` : ''}

                        <div class="app-corp-row" style="margin-top: 8px; padding-top: 10px; border-top: 1px solid ${sepCol};">
                            ${window.renderCorpActionBtn({ type: 'maps', onclick: mapsAction, label: 'Cómo llegar', compact: true, stopPropagation: true })}
                            ${window.renderCorpActionBtn({ type: 'phone', onclick: hasPhoneDigits ? `window.location.href=${JSON.stringify('tel:' + cleanRadarPhone)}` : '', label: 'Llamar', disabled: !hasPhoneDigits, compact: true, stopPropagation: true })}
                            ${window.renderCorpActionBtn({ type: 'detail', onclick: `closeNearbyRadarModal(); if(typeof window.openProspectDetailModal==='function') window.openProspectDetailModal(${JSON.stringify(pidStr)})`, label: 'Ficha', compact: true, stopPropagation: true })}
                        </div>
                    </div>
                `;
            }

            const c = item.client;
            const hasCoords = item.lat !== null && item.lng !== null;
            const distFormatted = !hasCoords
                ? `Misma población`
                : (item.distKm < 1
                    ? `${Math.round(item.distKm * 1000)} m`
                    : `${item.distKm.toFixed(1).replace('.', ',')} km`);

            let statusBadge = `<span style="background: ${isDark ? 'rgba(59,130,246,0.16)' : '#eff6ff'}; color: ${isDark ? '#93c5fd' : '#2563eb'}; border: 1px solid ${isDark ? 'rgba(59,130,246,0.35)' : '#bfdbfe'}; padding: 3px 8px; border-radius: 999px; font-size: 10px; font-weight: 800;">🔵 Sin compras registradas</span>`;
            if (item.lastOrderDays !== null) {
                const isRecent = item.lastOrderDays <= 45;
                statusBadge = isRecent
                    ? `<span style="background: ${isDark ? 'rgba(22,163,74,0.18)' : '#f0fdf4'}; color: ${isDark ? '#86efac' : '#15803d'}; border: 1px solid ${isDark ? 'rgba(34,197,94,0.35)' : '#bbf7d0'}; padding: 3px 8px; border-radius: 999px; font-size: 10px; font-weight: 800;">🟢 Últ. pedido hace ${item.lastOrderDays}d (${item.lastOrderAmount} €)</span>`
                    : `<span style="background: ${isDark ? 'rgba(239,68,68,0.18)' : '#fef2f2'}; color: ${isDark ? '#fca5a5' : '#dc2626'}; border: 1px solid ${isDark ? 'rgba(239,68,68,0.35)' : '#fecaca'}; padding: 3px 8px; border-radius: 999px; font-size: 10px; font-weight: 800;">🔴 Hace ${item.lastOrderDays} días (${item.lastOrderAmount} €)</span>`;
            }

            const visitBadge = c.lastVisitDate
                ? `<span style="background: ${isDark ? 'rgba(139,92,246,0.18)' : '#f5f3ff'}; color: ${isDark ? '#c4b5fd' : '#6d28d9'}; border: 1px solid ${isDark ? 'rgba(139,92,246,0.35)' : '#ddd6fe'}; padding: 3px 8px; border-radius: 999px; font-size: 10px; font-weight: 800;">👁️ Visitado ${item.lastVisitDays === 0 ? 'HOY' : `hace ${item.lastVisitDays}d`}</span>`
                : '';

            const clientCodeStr = String(c.code || '');
            const safeCodeJson = JSON.stringify(clientCodeStr);
            const mapsQuery = encodeURIComponent(`${c.address || ''} ${c.location || ''}`.trim());
            const mapsAction = hasCoords
                ? `window.open('https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(item.lat)},${encodeURIComponent(item.lng)}', '_blank', 'noopener,noreferrer')`
                : `window.open('https://www.google.com/maps/search/?api=1&query=' + ${JSON.stringify(mapsQuery)}, '_blank', 'noopener,noreferrer')`;
            const cleanRadarPhone = extractPrimaryPhone(c.phone);
            const hasPhoneDigits = cleanRadarPhone.length > 0;

            return `
                <div style="background: ${cardBg}; border: 1px solid ${borderCol}; border-radius: 18px; padding: 12px 14px; box-shadow: 0 3px 10px rgba(15, 23, 42, 0.04);">
                    <div style="display: flex; justify-content: space-between; align-items: flex-start; gap: 8px; margin-bottom: 6px;">
                        <div style="min-width: 0; flex: 1;">
                            <div style="display: flex; align-items: center; gap: 6px;">
                                <span style="background: #0f172a; color: white; font-size: 10px; font-weight: 900; padding: 2px 6px; border-radius: 6px;">${idx + 1}</span>
                                <span style="font-size: 11px; font-weight: 800; color: ${mutedCol};">${escapeHtml(c.code || '')}</span>
                                <span style="font-size: 14px; font-weight: 900; color: ${titleCol}; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; text-transform: uppercase;">${escapeHtml(c.name || '')}</span>
                            </div>
                            <div style="font-size: 11px; font-weight: 700; color: ${locCol}; margin-top: 2px; display: flex; align-items: center; gap: 4px;">
                                <span class="material-icons-round" style="font-size: 13px;">place</span>
                                <span>${escapeHtml(c.location || 'Sin localidad')}${c.address ? ' · ' + escapeHtml(c.address) : ''}</span>
                            </div>
                        </div>
                        <div style="background: ${distBg}; color: ${distCol}; border: 1px solid ${distBorder}; padding: 4px 9px; border-radius: 10px; font-size: 12px; font-weight: 900; white-space: nowrap; flex-shrink: 0;">
                            📍 ${distFormatted}
                        </div>
                    </div>

                    <div style="display: flex; flex-wrap: wrap; gap: 6px; margin-bottom: 8px;">
                        ${statusBadge}
                        ${visitBadge}
                        ${c.schedule ? `<span style="background: ${isDark ? '#0f172a' : '#f8fafc'}; color: ${isDark ? '#cbd5e1' : '#475569'}; border: 1px solid ${borderCol}; padding: 3px 8px; border-radius: 999px; font-size: 10px; font-weight: 800;">🕒 ${escapeHtml(c.schedule)}</span>` : ''}
                    </div>

                    ${c.notes ? `
                        <div style="background: ${isDark ? 'rgba(245, 158, 11, 0.12)' : '#fffbeb'}; border-left: 3px solid #f59e0b; padding: 5px 8px; border-radius: 6px; font-size: 11px; color: ${isDark ? '#fde68a' : '#92400e'}; font-weight: 600; margin-bottom: 8px;">
                            📝 ${escapeHtml(c.notes)}
                        </div>
                    ` : ''}

                    <div class="app-corp-row" style="margin-top: 8px; padding-top: 10px; border-top: 1px solid ${sepCol};">
                        ${window.renderCorpActionBtn({ type: 'maps', onclick: mapsAction, label: 'Cómo llegar', compact: true })}
                        ${window.renderCorpActionBtn({ type: 'phone', onclick: hasPhoneDigits ? `window.location.href=${JSON.stringify('tel:' + cleanRadarPhone)}` : '', label: 'Llamar', disabled: !hasPhoneDigits, compact: true })}
                        ${window.renderCorpActionBtn({ type: 'order', onclick: `closeNearbyRadarModal(); window.openNewOrderForClient(${safeCodeJson})`, label: 'Pedido', compact: true })}
                        ${window.renderCorpActionBtn({ type: 'detail', onclick: `closeNearbyRadarModal(); window.openClientDetailModal(${safeCodeJson})`, label: 'Ficha', compact: true })}
                    </div>
                </div>
            `;
        }).join('') + `</div>`;
    };

    window._radarLastRenderer = renderRadarResults;

    const cachedCoords = window.lastUserCoords
        ? parseValidCoords(window.lastUserCoords.lat, window.lastUserCoords.lng)
        : null;
    if (cachedCoords) {
        await renderRadarResults(cachedCoords.lat, cachedCoords.lng, true, false);
        if (requestToken !== window._radarRequestToken) return;
    }

    if (!navigator.geolocation) {
        if (!cachedCoords) {
            const bodyEl = document.getElementById('nearbyRadarBody');
            if (bodyEl) bodyEl.innerHTML = `<div style="text-align: center; padding: 2.5rem 1rem; color: #ef4444; font-weight: 700;">El GPS no está disponible en este dispositivo.</div>`;
        } else {
            await renderRadarResults(cachedCoords.lat, cachedCoords.lng, true, true);
        }
        return;
    }

    navigator.geolocation.getCurrentPosition(
        (pos) => {
            if (requestToken !== window._radarRequestToken) return;
            renderRadarResults(pos.coords.latitude, pos.coords.longitude, false, false);
        },
        () => {
            if (requestToken !== window._radarRequestToken) return;
            navigator.geolocation.getCurrentPosition(
                (pos) => {
                    if (requestToken !== window._radarRequestToken) return;
                    renderRadarResults(pos.coords.latitude, pos.coords.longitude, false, false);
                },
                () => {
                    if (requestToken !== window._radarRequestToken) return;
                    if (cachedCoords) {
                        renderRadarResults(cachedCoords.lat, cachedCoords.lng, true, true);
                    } else {
                        const bodyEl = document.getElementById('nearbyRadarBody');
                        if (bodyEl) {
                            bodyEl.innerHTML = `
                                <div style="text-align: center; padding: 2.5rem 1rem; color: #ef4444;">
                                    <span class="material-icons-round" style="font-size: 40px; margin-bottom: 8px;">location_disabled</span>
                                    <p style="font-weight: 800; font-size: 14px; margin: 0;">No se pudo obtener tu ubicación GPS</p>
                                    <p style="font-size: 12px; color: #64748b; margin-top: 6px;">Comprueba que tienes activada la Ubicación en el teléfono y vuelve a intentarlo.</p>
                                </div>
                            `;
                        }
                    }
                },
                { enableHighAccuracy: false, timeout: 10000, maximumAge: 300000 }
            );
        },
        { enableHighAccuracy: true, timeout: 6000, maximumAge: 20000 }
    );
};

window.closeNearbyRadarModal = function() {
    window._radarRequestToken = (window._radarRequestToken || 0) + 1;
    const modal = document.getElementById('nearbyRadarModal');
    if (modal) {
        modal.classList.remove('open');
        syncModalBodyScroll();
    }
};

// ============================================================================
// PREFERENCIAS DE COMUNICACIÓN: WHATSAPP BUSINESS Y CORREO ELECTRÓNICO
// ============================================================================

window.getWhatsAppPref = function() {
    return localStorage.getItem('pref_whatsapp_app') || 'business'; // 'business' | 'personal' | 'ask'
};

window.syncCommPrefsToDb = function() {
    try {
        if (typeof dataManager !== 'undefined' && dataManager && dataManager.db) {
            dataManager.db.put('config', {
                key: 'comm_prefs',
                pref_whatsapp_app: window.getWhatsAppPref(),
                pref_email_app: window.getEmailPref(),
                pref_work_email: window.getWorkEmailAddress()
            });
        }
    } catch (e) {
        console.warn('No se pudo sincronizar comm_prefs en IndexedDB:', e);
    }
};

window.setWhatsAppPref = function(mode) {
    localStorage.setItem('pref_whatsapp_app', mode);
    window.syncCommPrefsToDb();
};

window.getEmailPref = function() {
    return localStorage.getItem('pref_email_app') || 'default'; // 'default' | 'gmail' | 'outlook' | 'ask'
};

window.setEmailPref = function(mode) {
    localStorage.setItem('pref_email_app', mode);
    window.syncCommPrefsToDb();
};

window.getWorkEmailAddress = function() {
    return localStorage.getItem('pref_work_email') || '';
};

window.setWorkEmailAddress = function(email) {
    localStorage.setItem('pref_work_email', (email || '').trim());
    window.syncCommPrefsToDb();
};

window.getWhatsAppPrefLabel = function() {
    const pref = window.getWhatsAppPref();
    if (pref === 'business') return 'WhatsApp Business';
    if (pref === 'personal') return 'WhatsApp Personal';
    return 'Preguntar al enviar';
};

window.getEmailPrefLabel = function() {
    const pref = window.getEmailPref();
    if (pref === 'gmail') return 'Gmail';
    if (pref === 'outlook') return 'Outlook';
    if (pref === 'ask') return 'Preguntar al enviar';
    return 'App predeterminada';
};

window.openAppWhatsApp = function(phone = '', text = '', forcedMode = null) {
    const cleanDigits = String(phone || '').replace(/[^0-9]/g, '');
    let fullPhone = cleanDigits;
    if (cleanDigits.length === 9) {
        fullPhone = '34' + cleanDigits;
    }

    if (!fullPhone && !text) {
        alert('No hay un número de teléfono válido registrado.');
        return;
    }

    const mode = forcedMode || window.getWhatsAppPref();
    if (mode === 'ask') {
        window.openWhatsAppSelectorModal(fullPhone, text);
        return;
    }

    const params = [];
    if (fullPhone) params.push(`phone=${fullPhone}`);
    if (text) params.push(`text=${encodeURIComponent(text)}`);
    const queryString = params.join('&');

    const fallbackUrl = fullPhone
        ? `https://wa.me/${fullPhone}${text ? '?text=' + encodeURIComponent(text) : ''}`
        : `https://wa.me/?text=${encodeURIComponent(text)}`;

    const isAndroid = /Android/i.test(navigator.userAgent || '');
    const isIOS = /iPhone|iPad|iPod/i.test(navigator.userAgent || '');

    if (isAndroid) {
        const pkg = (mode === 'personal') ? 'com.whatsapp' : 'com.whatsapp.w4b';
        const intentUrl = `intent://send?${queryString}#Intent;scheme=whatsapp;package=${pkg};S.browser_fallback_url=${encodeURIComponent(fallbackUrl)};end`;
        window.location.href = intentUrl;
        return;
    }

    if (isIOS && mode === 'business') {
        window.location.href = `whatsapp-business://send?${queryString}`;
        return;
    }

    window.open(fallbackUrl, '_blank', 'noopener,noreferrer');
};

window.openAppEmail = function(email = '', subject = '', body = '', forcedMode = null) {
    const cleanEmail = String(email || '').trim();
    if (!cleanEmail) {
        alert('No hay una dirección de correo registrada.');
        return;
    }

    const mode = forcedMode || window.getEmailPref();
    if (mode === 'ask') {
        window.openEmailSelectorModal(cleanEmail, subject, body);
        return;
    }

    const workEmail = window.getWorkEmailAddress();
    // En mailto: la dirección va justo tras el esquema sin "//" y manteniendo "@" sin codificar
    const safeMailtoAddress = encodeURI(cleanEmail.replace(/\s*([,;])\s*/g, '$1'))
        .replace(/[#?&]/g, c => encodeURIComponent(c));
    const queryParts = [];
    if (subject) queryParts.push(`subject=${encodeURIComponent(subject)}`);
    if (body) queryParts.push(`body=${encodeURIComponent(body)}`);
    const mailtoPath = `${safeMailtoAddress}${queryParts.length ? '?' + queryParts.join('&') : ''}`;
    const mailtoUrl = `mailto:${mailtoPath}`;

    const isAndroid = /Android/i.test(navigator.userAgent || '');

    if (mode === 'gmail' && !isAndroid) {
        const gmailWeb = `https://mail.google.com/mail/?view=cm&fs=1&to=${encodeURIComponent(cleanEmail)}${workEmail ? '&authuser=' + encodeURIComponent(workEmail) : ''}${subject ? '&su=' + encodeURIComponent(subject) : ''}${body ? '&body=' + encodeURIComponent(body) : ''}`;
        window.open(gmailWeb, '_blank', 'noopener,noreferrer');
        return;
    }

    // En Android abrir mailto: directamente evita el error de intent:// con S.browser_fallback_url anidando mailto:
    window.location.href = mailtoUrl;
};

window.openWhatsAppSelectorModal = function(fullPhone, text) {
    let modal = document.getElementById('commSelectorModal');
    if (!modal) {
        modal = document.createElement('div');
        modal.id = 'commSelectorModal';
        modal.className = 'modal-overlay';
        modal.onclick = (e) => { if (e.target === modal) modal.classList.remove('open'); };
        document.body.appendChild(modal);
    }
    modal.style.zIndex = '2900';

    window._pendingWaPayload = { fullPhone, text };

    modal.innerHTML = `
        <div class="modal-content" style="max-width: 380px !important; width: 92% !important; padding: 0; border-radius: 24px; overflow: hidden; background: #ffffff;">
            <div style="padding: 1.25rem 1.5rem; background: #0f172a; color: white; display: flex; justify-content: space-between; align-items: center;">
                <div style="display: flex; align-items: center; gap: 10px;">
                    <span class="material-icons-round" style="color: #10b981;">chat</span>
                    <h3 style="margin: 0; font-size: 15px; font-weight: 800;">Elegir WhatsApp</h3>
                </div>
                <button onclick="document.getElementById('commSelectorModal').classList.remove('open')" style="background: rgba(255,255,255,0.1); border: none; color: white; width: 30px; height: 30px; border-radius: 50%; display: flex; align-items: center; justify-content: center; cursor: pointer;">
                    <span class="material-icons-round" style="font-size: 18px;">close</span>
                </button>
            </div>
            <div style="padding: 1.25rem 1.5rem; display: flex; flex-direction: column; gap: 10px;">
                <p style="margin: 0 0 4px; font-size: 12.5px; color: #64748b; font-weight: 600;">¿Desde qué cuenta deseas enviar el mensaje?</p>
                <button onclick="document.getElementById('commSelectorModal').classList.remove('open'); window.openAppWhatsApp(window._pendingWaPayload.fullPhone, window._pendingWaPayload.text, 'business')"
                        style="display: flex; align-items: center; justify-content: space-between; padding: 14px 16px; border-radius: 14px; border: 1.5px solid #10b981; background: #f0fdf4; color: #065f46; font-weight: 800; font-size: 13.5px; cursor: pointer;">
                    <span style="display: flex; align-items: center; gap: 10px;">
                        <span class="material-icons-round" style="color: #059669;">storefront</span>
                        <span>WhatsApp Business (Trabajo)</span>
                    </span>
                    <span class="material-icons-round" style="font-size: 18px;">chevron_right</span>
                </button>
                <button onclick="document.getElementById('commSelectorModal').classList.remove('open'); window.openAppWhatsApp(window._pendingWaPayload.fullPhone, window._pendingWaPayload.text, 'personal')"
                        style="display: flex; align-items: center; justify-content: space-between; padding: 14px 16px; border-radius: 14px; border: 1px solid #e2e8f0; background: #f8fafc; color: #334155; font-weight: 700; font-size: 13.5px; cursor: pointer;">
                    <span style="display: flex; align-items: center; gap: 10px;">
                        <span class="material-icons-round" style="color: #64748b;">person</span>
                        <span>WhatsApp Personal</span>
                    </span>
                    <span class="material-icons-round" style="font-size: 18px; color: #94a3b8;">chevron_right</span>
                </button>
            </div>
        </div>
    `;
    modal.classList.add('open');
};

window.openEmailSelectorModal = function(email, subject, body) {
    let modal = document.getElementById('commSelectorModal');
    if (!modal) {
        modal = document.createElement('div');
        modal.id = 'commSelectorModal';
        modal.className = 'modal-overlay';
        modal.onclick = (e) => { if (e.target === modal) modal.classList.remove('open'); };
        document.body.appendChild(modal);
    }
    modal.style.zIndex = '2900';

    window._pendingEmailPayload = { email, subject, body };

    modal.innerHTML = `
        <div class="modal-content" style="max-width: 380px !important; width: 92% !important; padding: 0; border-radius: 24px; overflow: hidden; background: #ffffff;">
            <div style="padding: 1.25rem 1.5rem; background: #0f172a; color: white; display: flex; justify-content: space-between; align-items: center;">
                <div style="display: flex; align-items: center; gap: 10px;">
                    <span class="material-icons-round" style="color: #38bdf8;">mail</span>
                    <h3 style="margin: 0; font-size: 15px; font-weight: 800;">Elegir aplicación de correo</h3>
                </div>
                <button onclick="document.getElementById('commSelectorModal').classList.remove('open')" style="background: rgba(255,255,255,0.1); border: none; color: white; width: 30px; height: 30px; border-radius: 50%; display: flex; align-items: center; justify-content: center; cursor: pointer;">
                    <span class="material-icons-round" style="font-size: 18px;">close</span>
                </button>
            </div>
            <div style="padding: 1.25rem 1.5rem; display: flex; flex-direction: column; gap: 10px;">
                <p style="margin: 0 0 4px; font-size: 12.5px; color: #64748b; font-weight: 600;">Destinatario: <strong>${escapeHtml(email)}</strong></p>
                <button onclick="document.getElementById('commSelectorModal').classList.remove('open'); window.openAppEmail(window._pendingEmailPayload.email, window._pendingEmailPayload.subject, window._pendingEmailPayload.body, 'gmail')"
                        style="display: flex; align-items: center; justify-content: space-between; padding: 13px 16px; border-radius: 14px; border: 1.5px solid #bae6fd; background: #f0f9ff; color: #0369a1; font-weight: 800; font-size: 13.5px; cursor: pointer;">
                    <span style="display: flex; align-items: center; gap: 10px;">
                        <span class="material-icons-round" style="color: #0284c7;">mail</span>
                        <span>Gmail</span>
                    </span>
                    <span class="material-icons-round" style="font-size: 18px;">chevron_right</span>
                </button>
                <button onclick="document.getElementById('commSelectorModal').classList.remove('open'); window.openAppEmail(window._pendingEmailPayload.email, window._pendingEmailPayload.subject, window._pendingEmailPayload.body, 'outlook')"
                        style="display: flex; align-items: center; justify-content: space-between; padding: 13px 16px; border-radius: 14px; border: 1px solid #e2e8f0; background: #f8fafc; color: #1e293b; font-weight: 700; font-size: 13.5px; cursor: pointer;">
                    <span style="display: flex; align-items: center; gap: 10px;">
                        <span class="material-icons-round" style="color: #2563eb;">business_center</span>
                        <span>Microsoft Outlook</span>
                    </span>
                    <span class="material-icons-round" style="font-size: 18px; color: #94a3b8;">chevron_right</span>
                </button>
                <button onclick="document.getElementById('commSelectorModal').classList.remove('open'); window.openAppEmail(window._pendingEmailPayload.email, window._pendingEmailPayload.subject, window._pendingEmailPayload.body, 'default')"
                        style="display: flex; align-items: center; justify-content: space-between; padding: 13px 16px; border-radius: 14px; border: 1px solid #e2e8f0; background: #ffffff; color: #475569; font-weight: 700; font-size: 13.5px; cursor: pointer;">
                    <span style="display: flex; align-items: center; gap: 10px;">
                        <span class="material-icons-round" style="color: #64748b;">forward_to_inbox</span>
                        <span>App de correo predeterminada</span>
                    </span>
                    <span class="material-icons-round" style="font-size: 18px; color: #94a3b8;">chevron_right</span>
                </button>
            </div>
        </div>
    `;
    modal.classList.add('open');
};

window.openCommPrefsModal = function(clientCodeToRefresh = null) {
    let modal = document.getElementById('commPrefsModal');
    if (!modal) {
        modal = document.createElement('div');
        modal.id = 'commPrefsModal';
        modal.className = 'modal-overlay';
        modal.onclick = (e) => { if (e.target === modal) modal.classList.remove('open'); };
        document.body.appendChild(modal);
    }
    modal.style.zIndex = '2800';

    const currentWa = window.getWhatsAppPref();
    const currentEmail = window.getEmailPref();
    const currentWorkEmail = window.getWorkEmailAddress();
    const safeClientCodeArg = escapeHtml(JSON.stringify(String(clientCodeToRefresh || '')));

    modal.innerHTML = `
        <div class="modal-content" style="max-width: 440px !important; width: 93% !important; padding: 0; border-radius: 24px; overflow: hidden; background: #ffffff;">
            <div style="padding: 1.25rem 1.5rem; background: linear-gradient(135deg, #0f172a 0%, #1e293b 100%); color: white; display: flex; justify-content: space-between; align-items: center;">
                <div style="display: flex; align-items: center; gap: 10px;">
                    <span class="material-icons-round" style="color: #38bdf8; font-size: 22px;">tune</span>
                    <div>
                        <h3 style="margin: 0; font-size: 15px; font-weight: 800;">Canales de Comunicación</h3>
                        <p style="margin: 2px 0 0; font-size: 11px; color: #94a3b8; font-weight: 500;">Configura desde dónde enviar WhatsApp y correos</p>
                    </div>
                </div>
                <button onclick="document.getElementById('commPrefsModal').classList.remove('open')" style="background: rgba(255,255,255,0.12); border: none; color: white; width: 32px; height: 32px; border-radius: 50%; display: flex; align-items: center; justify-content: center; cursor: pointer;">
                    <span class="material-icons-round" style="font-size: 18px;">close</span>
                </button>
            </div>
            <div style="padding: 1.35rem 1.5rem; display: flex; flex-direction: column; gap: 16px;">
                <div>
                    <label style="display: flex; align-items: center; gap: 6px; font-size: 11px; font-weight: 800; color: #475569; text-transform: uppercase; letter-spacing: 0.4px; margin-bottom: 8px;">
                        <span class="material-icons-round" style="font-size: 16px; color: #10b981;">chat</span>
                        <span>Aplicación de WhatsApp al pulsar enviar</span>
                    </label>
                    <select id="modalPrefWaSelect" style="width: 100%; padding: 12px 14px; border-radius: 12px; border: 1.5px solid #e2e8f0; background: #f8fafc; font-size: 13.5px; font-weight: 700; color: #0f172a; outline: none;">
                        <option value="business" ${currentWa === 'business' ? 'selected' : ''}>WhatsApp Business (Trabajo - Recomendado)</option>
                        <option value="personal" ${currentWa === 'personal' ? 'selected' : ''}>WhatsApp Personal</option>
                        <option value="ask" ${currentWa === 'ask' ? 'selected' : ''}>Preguntar siempre antes de abrir</option>
                    </select>
                </div>

                <div>
                    <label style="display: flex; align-items: center; gap: 6px; font-size: 11px; font-weight: 800; color: #475569; text-transform: uppercase; letter-spacing: 0.4px; margin-bottom: 8px;">
                        <span class="material-icons-round" style="font-size: 16px; color: #0284c7;">mail</span>
                        <span>Aplicación de Correo Electrónico</span>
                    </label>
                    <select id="modalPrefEmailSelect" style="width: 100%; padding: 12px 14px; border-radius: 12px; border: 1.5px solid #e2e8f0; background: #f8fafc; font-size: 13.5px; font-weight: 700; color: #0f172a; outline: none;">
                        <option value="default" ${currentEmail === 'default' ? 'selected' : ''}>App de correo predeterminada</option>
                        <option value="gmail" ${currentEmail === 'gmail' ? 'selected' : ''}>Abrir siempre en Gmail</option>
                        <option value="outlook" ${currentEmail === 'outlook' ? 'selected' : ''}>Abrir siempre en Microsoft Outlook</option>
                        <option value="ask" ${currentEmail === 'ask' ? 'selected' : ''}>Preguntar siempre antes de abrir</option>
                    </select>
                </div>

                <div>
                    <label style="display: block; font-size: 10.5px; font-weight: 800; color: #64748b; text-transform: uppercase; letter-spacing: 0.4px; margin-bottom: 6px;">
                        Tu Correo de Trabajo (Opcional, para Gmail en Web/PC)
                    </label>
                    <input type="email" id="modalPrefWorkEmailInput" value="${escapeHtml(currentWorkEmail)}" placeholder="Ej: tu.correo@empresa.com"
                           style="width: 100%; padding: 11px 14px; border-radius: 12px; border: 1.5px solid #e2e8f0; background: #f8fafc; font-size: 13px; font-weight: 600; color: #0f172a; outline: none;">
                </div>

                <button type="button" onclick="window.saveCommPrefsFromModal(${safeClientCodeArg})"
                        style="width: 100%; margin-top: 4px; padding: 13px; border-radius: 14px; border: none; background: #0284c7; color: white; font-size: 13.5px; font-weight: 800; cursor: pointer; display: flex; align-items: center; justify-content: center; gap: 8px; box-shadow: 0 4px 12px rgba(2, 132, 199, 0.25);">
                    <span class="material-icons-round" style="font-size: 18px;">check_circle</span>
                    <span>Guardar Preferencias</span>
                </button>
            </div>
        </div>
    `;
    modal.classList.add('open');
};

window.saveCommPrefsFromModal = function(clientCodeToRefresh = '') {
    const waSelect = document.getElementById('modalPrefWaSelect');
    const emailSelect = document.getElementById('modalPrefEmailSelect');
    const workEmailInput = document.getElementById('modalPrefWorkEmailInput');

    if (waSelect) window.setWhatsAppPref(waSelect.value);
    if (emailSelect) window.setEmailPref(emailSelect.value);
    if (workEmailInput) window.setWorkEmailAddress(workEmailInput.value);

    const modal = document.getElementById('commPrefsModal');
    if (modal) modal.classList.remove('open');

    if (clientCodeToRefresh && typeof window.openClientDetailModal === 'function') {
        window.openClientDetailModal(clientCodeToRefresh);
    } else if (window.currentView === 'ajustes' && typeof window.renderAjustes === 'function') {
        window.renderAjustes(true);
    }
};

// ============================================================================
// BOTÓN 'X' UNIVERSAL DE BORRADO RÁPIDO PARA TODOS LOS CUADROS DE TEXTO
// ============================================================================

window.initClearableInputs = function(root = document) {
    if (!root || !root.querySelectorAll) return;
    const candidates = root.querySelectorAll(
        'input[type="text"], input[type="tel"], input[type="email"], input[type="number"], input[type="search"], textarea'
    );

    candidates.forEach(el => {
        if (el.dataset.clearEnhanced === 'true') {
            if (el._syncClearBtn) el._syncClearBtn();
            return;
        }
        if (el.readOnly || el.disabled) return;
        if (el.dataset && el.dataset.noClear === 'true') return;
        if (el.id === 'orderId' || el.id === 'rankSearch') return;
        if (
            el.classList.contains('v-input-premium') ||
            el.classList.contains('v7-input') ||
            el.classList.contains('v7-factura-input') ||
            el.closest('.analysis-table-wrapper') ||
            el.closest('.v7-obj-table') ||
            el.closest('.v7-factura-table') ||
            el.closest('.search-container') ||
            el.closest('.pro-search-bar') ||
            el.closest('.client-search-wrapper') ||
            el.closest('.trim-input-group') ||
            el.closest('.order-input-wrapper')
        ) {
            return;
        }

        el.dataset.clearEnhanced = 'true';

        const wrapper = document.createElement('div');
        wrapper.className = 'pro-clearable-wrapper';
        const isTextarea = el.tagName === 'TEXTAREA';
        if (isTextarea) wrapper.classList.add('is-textarea');

        // Conservar margen inferior si lo tenía el input directo
        const computedMb = el.style.marginBottom;
        if (computedMb) {
            wrapper.style.marginBottom = computedMb;
            el.style.marginBottom = '0';
        }

        const parent = el.parentNode;
        if (!parent) return;
        parent.insertBefore(wrapper, el);
        wrapper.appendChild(el);

        const clearBtn = document.createElement('button');
        clearBtn.type = 'button';
        clearBtn.className = 'pro-input-clear-x';
        clearBtn.title = 'Borrar texto';
        clearBtn.tabIndex = -1;
        clearBtn.innerHTML = '<span class="material-icons-round">close</span>';
        wrapper.appendChild(clearBtn);

        const syncVisibility = () => {
            const hasVal = el.value && String(el.value).length > 0;
            clearBtn.style.display = hasVal ? 'inline-flex' : 'none';
        };

        el._syncClearBtn = syncVisibility;
        el.addEventListener('input', syncVisibility);
        el.addEventListener('focus', syncVisibility);
        el.addEventListener('change', syncVisibility);

        clearBtn.addEventListener('click', (e) => {
            e.preventDefault();
            e.stopPropagation();
            el.value = '';
            syncVisibility();
            el.dispatchEvent(new Event('input', { bubbles: true }));
            el.dispatchEvent(new Event('change', { bubbles: true }));
            el.focus();
        });

        syncVisibility();
    });
};

// Alias de compatibilidad hacia atrás
window.enhanceClearableInputs = window.initClearableInputs;

if (typeof document !== 'undefined') {
    const startClearableInputs = () => {
        window.initClearableInputs(document);
        if (!window._clearableFocusListenerAttached) {
            window._clearableFocusListenerAttached = true;
            document.addEventListener('focusin', (e) => {
                if (e.target && e.target._syncClearBtn) e.target._syncClearBtn();
            });
        }
    };

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', startClearableInputs);
    } else {
        startClearableInputs();
    }
}

// =========================================================================
// COMPONENTE GLOBAL UNIFICADO DE BOTONES CORPORATIVOS (MAPS, CALL, WA, MAIL)
// =========================================================================
window.APP_ACTION_SVGS = {
    maps: `<svg viewBox="0 0 48 48" width="26" height="26" aria-hidden="true">
        <path fill="#1a73e8" d="M24 4c-7.73 0-14 6.27-14 14 0 3.09 1.01 5.95 2.71 8.27L24 44l11.29-17.73A13.92 13.92 0 0 0 38 18c0-7.73-6.27-14-14-14z"/>
        <path fill="#ea4335" d="M24 4c-5.21 0-9.75 2.85-12.16 7.08L20.1 18h7.8L36.16 11.08C33.75 6.85 29.21 4 24 4z"/>
        <path fill="#fbbc04" d="M11.84 11.08A13.94 13.94 0 0 0 10 18c0 3.09 1.01 5.95 2.71 8.27L20.1 18l-8.26-6.92z"/>
        <path fill="#34a853" d="M24 44l11.29-17.73A13.94 13.94 0 0 0 38 18c0-2.5-.66-4.85-1.84-6.92L24 25.5V44z"/>
        <circle cx="24" cy="18" r="5.5" fill="#ffffff"/>
    </svg>`,
    phone: `<svg viewBox="0 0 24 24" width="22" height="22" fill="#ffffff" aria-hidden="true">
        <path d="M6.62 10.79a15.05 15.05 0 0 0 6.59 6.59l2.2-2.2a1 1 0 0 1 1.01-.24c1.12.37 2.33.57 3.58.57a1 1 0 0 1 1 1V20a1 1 0 0 1-1 1C10.61 21 3 13.39 3 4a1 1 0 0 1 1-1h3.5a1 1 0 0 1 1 1c0 1.25.2 2.46.57 3.58a1 1 0 0 1-.25 1.01l-2.2 2.2z"/>
    </svg>`,
    whatsapp: `<svg viewBox="0 0 32 32" width="24" height="24" fill="#ffffff" aria-hidden="true">
        <path d="M16 3C8.82 3 3 8.82 3 16c0 2.48.7 4.8 1.91 6.77L3.4 28.6l6-1.48A12.93 12.93 0 0 0 16 29c7.18 0 13-5.82 13-13S23.18 3 16 3zm7.58 18.23c-.32.9-1.87 1.72-2.6 1.83-.66.1-1.5.14-2.42-.15-.56-.18-1.28-.42-2.2-.82-3.87-1.67-6.4-5.58-6.6-5.84-.2-.26-1.57-2.09-1.57-3.99s.99-2.83 1.35-3.22c.35-.39.77-.49 1.03-.49.26 0 .51 0 .74.01.24.01.56-.09.87.67.32.77 1.09 2.66 1.18 2.86.1.19.16.42.03.68-.13.26-.2.42-.39.64-.19.23-.41.51-.58.68-.19.19-.4.4-.17.79.23.39 1.01 1.66 2.17 2.69 1.49 1.33 2.75 1.74 3.14 1.94.39.19.62.16.85-.1.23-.26.97-1.13 1.23-1.52.26-.39.52-.32.87-.19.35.13 2.25 1.06 2.64 1.25.39.19.64.29.74.45.1.16.1.94-.22 1.84z"/>
    </svg>`,
    mail: `<svg viewBox="0 0 48 48" width="26" height="26" aria-hidden="true">
        <rect x="17" y="10" width="23" height="28" rx="3" fill="#0364b8"/>
        <path fill="#28a8ea" d="M40 16H17v18c0 2.21 1.79 4 4 4h15c2.21 0 4-1.79 4-4V16z"/>
        <path fill="#0078d4" d="M17 16l11.5 8.2L40 16v-2.5c0-1.93-1.57-3.5-3.5-3.5h-16c-1.93 0-3.5 1.57-3.5 3.5V16z"/>
        <path fill="#50d9ff" d="M17 16l11.5 8.2L40 16H17z" opacity="0.45"/>
        <rect x="6" y="14" width="20" height="20" rx="3.5" fill="#0a58ca"/>
        <ellipse cx="16" cy="24" rx="4.8" ry="5.6" fill="none" stroke="#ffffff" stroke-width="2.6"/>
    </svg>`
};

window.renderCorpActionBtn = function({
    type = 'phone',
    onclick = '',
    href = '',
    label = '',
    title = '',
    disabled = false,
    compact = false,
    showLabel = true,
    done = false,
    stopPropagation = false,
    extraClass = ''
} = {}) {
    const defaults = {
        maps: 'Cómo llegar',
        phone: 'Llamar',
        whatsapp: 'Whatsapp',
        mail: 'Mail',
        visit: 'Visitado',
        order: 'Pedido',
        detail: 'Ficha'
    };
    const finalLabel = label !== undefined && label !== null && label !== '' ? label : (defaults[type] || '');
    const finalTitle = title || finalLabel || type;

    let iconHtml = window.APP_ACTION_SVGS[type] || '';
    if (!iconHtml) {
        const matIcons = {
            visit: done ? 'check_circle' : 'add_task',
            order: 'add_shopping_cart',
            detail: 'badge'
        };
        iconHtml = `<span class="material-icons-round">${matIcons[type] || 'touch_app'}</span>`;
    }

    const escAttr = (v) => escapeHtml(v);

    const cls = [
        'app-corp-btn',
        compact ? 'is-compact' : '',
        disabled ? 'is-disabled' : '',
        done ? 'is-done' : '',
        extraClass || ''
    ].filter(Boolean).join(' ');

    const innerHtml = `
        <span class="app-corp-circle is-${escAttr(type)}">${iconHtml}</span>
        ${showLabel && finalLabel ? `<span class="app-corp-label">${escapeHtml(finalLabel)}</span>` : ''}
    `;

    if (href && !disabled) {
        const stopAttr = stopPropagation ? ' onclick="event.stopPropagation()"' : '';
        return `<a href="${escAttr(href)}" target="_blank" rel="noopener noreferrer" class="${cls}" title="${escAttr(finalTitle)}"${stopAttr}>${innerHtml}</a>`;
    }

    const rawClick = String(onclick || '').trim();
    const clickCode = !disabled && rawClick
        ? (stopPropagation ? `event.stopPropagation(); ${rawClick}` : rawClick)
        : '';
    const onclickAttr = clickCode ? ` onclick="${escAttr(clickCode)}"` : '';
    const disabledAttr = disabled ? ' disabled aria-disabled="true"' : '';

    return `<button type="button" class="${cls}" title="${escAttr(finalTitle)}"${onclickAttr}${disabledAttr}>${innerHtml}</button>`;
};



