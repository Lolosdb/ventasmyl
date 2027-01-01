/**
 * main.js - Punto de entrada y orquestación
 */

// La instancia dataManager ya se crea globalmente en data-manager.js
// Solo nos aseguramos de que esté disponible para otros scripts
// Gestión de Navegación y Botón Atrás
window.currentView = 'dash';
window.viewScrollPositions = {};

window.restoreScroll = function() {
    const app = document.getElementById('app');
    if (!app) return;
    const targetView = window.currentView;
    if (window.viewScrollPositions[targetView] !== undefined) {
        app.scrollTop = window.viewScrollPositions[targetView];
    } else {
        app.scrollTop = 0;
    }
};

/**
 * Actualiza el estado del historial del navegador.
 * @param {string} viewName - Nombre de la vista actual.
 * @param {boolean} isBack - Si el cambio viene de una acción de retroceso.
 */
function updateHistoryState(viewName, isBack = false) {
    const prevView = window.currentView;
    const app = document.getElementById('app');
    if (app && prevView && prevView !== viewName) {
        window.viewScrollPositions[prevView] = app.scrollTop;
    }

    // Limpieza de recursos al salir de la vista anterior
    if (prevView && prevView !== viewName) {
        if (prevView === 'mapa' && typeof window.destroyLeafletMap === 'function') {
            window.destroyLeafletMap();
        }
        if (prevView === 'dash' && typeof window.destroyDashCharts === 'function') {
            window.destroyDashCharts();
        }
        if (typeof window.stopVoiceDictationIfActive === 'function') {
            window.stopVoiceDictationIfActive();
        }
    }

    if (isBack) {
        window.currentView = viewName;
        return;
    }

    if (viewName === 'dash') {
        window.currentView = 'dash';
        return;
    }

    // Si pasamos de Dash a una Subvista -> Creamos una nueva entrada en el historial
    if (window.currentView === 'dash') {
        history.pushState({ view: viewName }, '', '#' + viewName);
    } else {
        // Si ya estamos en una subvista, reemplazamos para que 'atrás' siempre vaya al Dash
        history.replaceState({ view: viewName }, '', '#' + viewName);
    }
    window.currentView = viewName;
}

function _syncScrollAfterModalClose() {
    if (typeof window.syncModalBodyScroll === 'function') {
        window.syncModalBodyScroll();
        return;
    }
    const anyOpen = document.querySelector('.modal-overlay.open, #navMenu.open, #navMenuOverlay.open, .nav-menu-overlay.open');
    if (!anyOpen) {
        document.body.classList.remove('no-scroll');
        document.body.style.overflow = '';
    }
}

function _tryCloseTopModalForBack() {
    const navMenu = document.getElementById('navMenuOverlay') || document.getElementById('navMenu');
    if (navMenu && navMenu.classList.contains('open')) {
        if (typeof window.closeNavMenu === 'function') window.closeNavMenu();
        else navMenu.classList.remove('open');
        _syncScrollAfterModalClose();
        return true;
    }

    const modalOrder = [
        ['annualSummaryModal', 'closeAnnualSummaryModal'],
        ['yearsModal', 'closeManagementYearsModal'],
        ['nearbyRadarModal', 'closeNearbyRadarModal'],
        ['infoModal', 'closeInfoModal'],
        ['backupsModal', 'closeBackupsModal'],
        ['analyticsEditModal', 'closeAnalyticsEditModal'],
        ['reportModal', 'closeReportModal'],
        ['calendarModal', 'closeCalendarModal'],
        ['visitNotesModal', 'closeVisitNotesModal'],
        ['startupVisitAlertsModal', 'closeStartupVisitAlertsModal'],
        ['deptModal', 'closeDeptModal'],
        ['deptDetailModal', 'closeDeptDetailModal'],
        ['prospectModal', 'closeProspectModal'],
        ['prospectDetailModal', 'closeProspectDetailModal'],
        ['clientCleanupModal', 'closeClientCleanupModal'],
        ['newClientModal', 'closeNewClientModal'],
        ['clientDetailModal', 'closeClientDetailModal'],
        ['newOrderModal', 'closeNewOrderModal'],
        ['mapClusterSheet', 'closeMapClusterSheet']
    ];

    for (let i = 0; i < modalOrder.length; i++) {
        const [id, fnName] = modalOrder[i];
        const el = document.getElementById(id);
        if (el && el.classList.contains('open')) {
            if (typeof window.stopVoiceDictationIfActive === 'function') {
                window.stopVoiceDictationIfActive();
            }
            if (id === 'newClientModal') {
                window._pendingProspectConversion = null;
            }
            if (typeof window[fnName] === 'function') {
                window[fnName]();
            } else {
                el.classList.remove('open');
            }
            _syncScrollAfterModalClose();
            return true;
        }
    }

    const fallbackOpen = document.querySelectorAll('.modal-overlay.open');
    if (fallbackOpen && fallbackOpen.length > 0) {
        const topEl = fallbackOpen[fallbackOpen.length - 1];
        if (typeof window.stopVoiceDictationIfActive === 'function') {
            window.stopVoiceDictationIfActive();
        }
        topEl.classList.remove('open');
        _syncScrollAfterModalClose();
        return true;
    }

    return false;
}

function _runBackgroundSyncAndChecks(sourceLabel = 'sync') {
    if (typeof dataManager === 'undefined' || !dataManager) return;

    if (typeof dataManager.flushPendingClientSync === 'function') {
        dataManager.flushPendingClientSync().then(res => {
            const syncedCount = (res && (res.flushed || res.synced)) || 0;
            if (syncedCount > 0) {
                console.log(`[${sourceLabel}] Subidos automáticamente ${syncedCount} cambios pendientes de clientes a Drive.`);
            }
        }).catch(err => console.warn(`[${sourceLabel}] Sincronización de clientes aplazada:`, err));
    }
    if (typeof dataManager.flushPendingProspectSync === 'function') {
        try {
            const prosSync = dataManager.flushPendingProspectSync();
            if (prosSync && typeof prosSync.then === 'function') {
                prosSync.then(res => {
                    if (res && res.pushed) {
                        console.log(`[${sourceLabel}] Subidos automáticamente posibles clientes pendientes a Drive.`);
                    }
                }).catch(err => console.warn(`[${sourceLabel}] Sincronización de posibles clientes aplazada:`, err));
            }
        } catch (err) {
            console.warn(`[${sourceLabel}] Error iniciando sincronización de posibles clientes:`, err);
        }
    }
    if (typeof dataManager.checkAndAutoFillSales === 'function') {
        dataManager.checkAndAutoFillSales().catch(err => {
            console.warn(`[${sourceLabel}] Autorrelleno mensual aplazado:`, err);
        });
    }
    if (typeof dataManager.checkAndAutoGenerateAnnualSummary === 'function') {
        dataManager.checkAndAutoGenerateAnnualSummary().catch(err => {
            console.warn(`[${sourceLabel}] Resumen anual automático aplazado:`, err);
        });
    }
}

// Escuchar el botón/gesto de retroceso de Android
window.addEventListener('popstate', () => {
    if (_tryCloseTopModalForBack()) {
        const hash = window.currentView && window.currentView !== 'dash' ? ('#' + window.currentView) : '';
        try {
            history.pushState({ view: window.currentView || 'dash' }, '', hash || window.location.pathname);
        } catch (e) {
            console.warn('No se pudo resincronizar el historial tras cerrar modal:', e);
        }
        return;
    }

    if (window.currentView === 'diagnostico') {
        if (typeof renderTotales === 'function') renderTotales(true);
        return;
    }

    if (window.currentView !== 'dash') {
        if (window.currentView === 'mapa' && typeof window.destroyLeafletMap === 'function') {
            window.destroyLeafletMap();
        }
        if (typeof window.stopVoiceDictationIfActive === 'function') {
            window.stopVoiceDictationIfActive();
        }
        if (typeof renderDash === 'function') renderDash(true);
    }
});

// Captura global de promesas rechazadas no manejadas
window.addEventListener('unhandledrejection', (event) => {
    console.warn('[App] Promesa rechazada no capturada:', event?.reason || event);
});

// Al volver a primer plano en Android (tras WhatsApp, Maps, cámara o cambio de día/mes)
document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible') return;
    _runBackgroundSyncAndChecks('primer plano');
    if (window._swReg && typeof window._swReg.update === 'function') {
        window._swReg.update().catch(err => console.warn('[SW] Error comprobando actualización:', err));
    }
});

// Escuchar cuando el móvil recupera la cobertura (3G/4G/5G/Wi-Fi) en ruta
window.addEventListener('online', () => {
    console.log("Cobertura recuperada: revisando cola de cambios pendientes...");
    _runBackgroundSyncAndChecks('red recuperada');
});

window.updateHistoryState = updateHistoryState;

if (typeof dataManager === 'undefined') {
    console.warn("dataManager no detectado. Re-instanciando...");
    window.dataManager = new DataManager();
}

function hideSplashScreen() {
    const splash = document.getElementById('splash-screen');
    if (splash) splash.classList.add('splash-hidden');
}

function showSwUpdateBanner(reg, targetWorker = null) {
    if (document.getElementById('sw-update-banner')) return;

    const banner = document.createElement('div');
    banner.id = 'sw-update-banner';
    banner.className = 'sw-update-banner';
    banner.setAttribute('role', 'status');
    banner.setAttribute('aria-live', 'polite');

    banner.innerHTML = [
        '<div class="sw-update-text">',
            '<span class="material-icons-round" style="font-size:20px;color:#38bdf8;">system_update</span>',
            '<span>Nueva versión disponible</span>',
        '</div>',
        '<div class="sw-update-actions">',
            '<button type="button" id="sw-update-btn" class="sw-update-btn">Actualizar</button>',
            '<button type="button" id="sw-update-dismiss" class="sw-update-dismiss" aria-label="Cerrar aviso">✕</button>',
        '</div>'
    ].join('');

    document.body.appendChild(banner);

    const updateBtn = document.getElementById('sw-update-btn');
    const dismissBtn = document.getElementById('sw-update-dismiss');

    if (dismissBtn) {
        dismissBtn.addEventListener('click', () => {
            banner.remove();
        });
    }

    if (updateBtn) {
        updateBtn.addEventListener('click', () => {
            window._swUpdateUserTriggered = true;
            updateBtn.disabled = true;
            updateBtn.textContent = 'Actualizando...';
            const worker = reg.waiting || targetWorker;
            if (worker) {
                worker.postMessage({ type: 'SKIP_WAITING' });
                setTimeout(() => {
                    if (!window._swReloadingNow) {
                        window._swReloadingNow = true;
                        window.location.reload();
                    }
                }, 4000);
            } else {
                window.location.reload();
            }
        });
    }
}

document.addEventListener('DOMContentLoaded', async () => {
    console.log("Iniciando Aplicación...");

    // Timeout de seguridad para garantizar que #splash-screen nunca bloquee la app
    const splashSafetyTimer = setTimeout(hideSplashScreen, 8000);

    // Registrar Service Worker para funcionamiento 100% Offline en ruta
    if ('serviceWorker' in navigator && (window.location.protocol === 'https:' || window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1')) {
        const hadController = !!navigator.serviceWorker.controller;
        let refreshingForSw = false;

        navigator.serviceWorker.addEventListener('controllerchange', () => {
            if (refreshingForSw) return;
            if (!hadController && !window._swUpdateUserTriggered) return;
            refreshingForSw = true;
            window._swReloadingNow = true;
            window.location.reload();
        });

        navigator.serviceWorker.register('./sw.js')
            .then(reg => {
                window._swReg = reg;
                console.log('[SW] Modo Offline activo:', reg.scope);
                if (reg.waiting && navigator.serviceWorker.controller) {
                    showSwUpdateBanner(reg, reg.waiting);
                }
                reg.addEventListener('updatefound', () => {
                    const newWorker = reg.installing;
                    if (!newWorker) return;
                    newWorker.addEventListener('statechange', () => {
                        if (newWorker.state === 'installed' && navigator.serviceWorker.controller) {
                            showSwUpdateBanner(reg, newWorker);
                        }
                    });
                });
            })
            .catch(err => console.warn('[SW] No se pudo registrar el Service Worker:', err));
    }

    // Intentar bloquear la orientación en vertical solo en modo PWA instalada (standalone)
    const isStandalone = window.matchMedia && window.matchMedia('(display-mode: standalone)').matches;
    if (isStandalone && screen.orientation && screen.orientation.lock) {
        screen.orientation.lock('portrait').catch(err => {
            console.log("El bloqueo de orientación no es soportado o requiere interacción previa:", err);
        });
    }

    try {
        // 1. Inicializar Base de Datos Local
        await dataManager.init();

        // 1a. Solicitar almacenamiento persistente en Android para evitar borrado automático de IndexedDB
        if (navigator.storage && typeof navigator.storage.persist === 'function') {
            navigator.storage.persist().catch(err => {
                console.warn("No se pudo solicitar almacenamiento persistente:", err);
            });
        }

        // 1b. Autorrelleno mensual de ventas (23 dic para Diciembre, día 1 feb-dic mes anterior, o enero si quedó pendiente dic)
        if (typeof dataManager.checkAndAutoFillSales === 'function') {
            try {
                await dataManager.checkAndAutoFillSales();
            } catch (autoFillErr) {
                console.warn("No se pudo ejecutar el autorrelleno mensual de ventas:", autoFillErr);
            }
        }

        // 2. Iniciar programador de backups si está disponible
        if (typeof window.startBackupScheduler === 'function') {
            window.startBackupScheduler();
        }

        // 3. Activar y verificar automáticamente la conexión con Google Script al iniciar
        if (typeof window.checkConnectionStatus === 'function') {
            window.checkConnectionStatus(true);
        }

        // 3b. Sincronizar en segundo plano cambios de clientes pendientes si hay cobertura
        if (dataManager && typeof dataManager.flushPendingClientSync === 'function') {
            dataManager.flushPendingClientSync().then(res => {
                const syncedCount = (res && (res.flushed || res.synced)) || 0;
                if (syncedCount > 0) {
                    console.log(`Sincronizados automáticamente ${syncedCount} cambios pendientes de clientes con Drive.`);
                }
            }).catch(err => console.warn("No se pudo vaciar la cola de clientes al iniciar:", err));
        }

        // 3c. En enero, generar y subir automáticamente a Drive el resumen del año cerrado (una sola vez)
        if (dataManager && typeof dataManager.checkAndAutoGenerateAnnualSummary === 'function') {
            dataManager.checkAndAutoGenerateAnnualSummary().then(res => {
                if (res && res.triggered && res.success) {
                    console.log(`Resumen anual automático subido a Drive: ${res.filename}`);
                }
            }).catch(err => console.warn("No se pudo generar el resumen anual automático:", err));
        }

        // 4. Renderizar vista inicial (Dashboard)
        if (typeof renderDash === 'function') {
            try {
                await renderDash();
            } catch (err) {
                console.error("Error al renderizar el Dashboard:", err);
                const appContainer = document.getElementById('app');
                if (appContainer) {
                    appContainer.innerHTML = [
                        '<div style="padding: 2rem; text-align: center;">',
                            '<div style="color: #ef4444; font-size: 40px; margin-bottom: 1rem;">⚠️</div>',
                            '<h2 style="color: #1e293b; font-weight: 800; margin-bottom: 0.5rem;">Error al cargar el Dashboard</h2>',
                            '<p style="color: #64748b; font-size: 14px; margin-bottom: 1.5rem;">No se pudo mostrar la pantalla inicial. Pulsa reintentar.</p>',
                            '<button type="button" onclick="window.location.reload()" style="background: #0284c7; color: white; border: none; padding: 12px 24px; border-radius: 12px; font-weight: 700; cursor: pointer; min-height: 44px;">Reintentar</button>',
                        '</div>'
                    ].join('');
                }
                hideSplashScreen();
            }
            clearTimeout(splashSafetyTimer);
        } else {
            clearTimeout(splashSafetyTimer);
            hideSplashScreen();
        }

    } catch (error) {
        clearTimeout(splashSafetyTimer);
        hideSplashScreen();
        console.error('Error crítico durante la inicialización:', error);
        
        const appContainer = document.getElementById('app');
        if (appContainer) {
            appContainer.innerHTML = [
                '<div style="padding: 2rem; text-align: center;">',
                    '<div style="color: #ef4444; font-size: 40px; margin-bottom: 1rem;">⚠️</div>',
                    '<h2 style="color: #1e293b; font-weight: 800; margin-bottom: 0.5rem;">Fallo de Inicialización</h2>',
                    '<p style="color: #64748b; font-size: 14px; margin-bottom: 1.5rem;">',
                        'No se ha podido conectar con la base de datos local. Por favor, intenta recargar la página.',
                    '</p>',
                    '<button onclick="window.location.reload()" style="background: #009ee3; color: white; border: none; padding: 12px 24px; border-radius: 12px; font-weight: 700; cursor: pointer; min-height: 44px;">',
                        'Recargar Ahora',
                    '</button>',
                '</div>'
            ].join("");
        }
    }
});

/**
 * Utilidad Premium: Ajusta automáticamente el tamaño de la fuente para que el texto quepa en una sola línea.
 * Usa búsqueda binaria (precisión 0.5px) para minimizar reflows forzados.
 */
function autoShrinkText(element, minFontSize = 8) {
    if (!element) return;
    const clientWidth = element.clientWidth;
    if (!clientWidth) return;

    if (!element.dataset.originalSize) {
        element.dataset.originalSize = window.getComputedStyle(element).fontSize;
    }

    const originalSize = parseFloat(element.dataset.originalSize);
    if (!Number.isFinite(originalSize) || originalSize <= minFontSize) return;

    element.style.fontSize = originalSize + "px";
    if (element.scrollWidth <= clientWidth + 2) return;

    let low = minFontSize;
    let high = originalSize;
    let best = minFontSize;

    for (let i = 0; i < 10 && low <= high; i++) {
        const mid = Math.round(((low + high) / 2) * 2) / 2;
        element.style.fontSize = mid + "px";
        if (element.scrollWidth <= element.clientWidth + 2) {
            best = mid;
            low = mid + 0.5;
        } else {
            high = mid - 0.5;
        }
    }

    element.style.fontSize = best + "px";
}

window.autoShrinkText = autoShrinkText;

/**
 * Gestión global de teclado móvil para que las cajas de búsqueda (y cualquier campo
 * de texto) queden siempre visibles por encima del teclado y sin que las tape la
 * barra de navegación inferior.
 */
(function initGlobalMobileKeyboardFix() {
    if (typeof window === 'undefined' || typeof document === 'undefined') return;

    const NON_TEXT_INPUT_TYPES = new Set([
        'checkbox', 'radio', 'button', 'submit', 'reset',
        'file', 'hidden', 'range', 'color', 'date',
        'time', 'month', 'week', 'datetime-local', 'image'
    ]);

    let baselineHeight = Math.max(
        window.innerHeight || 0,
        window.visualViewport ? window.visualViewport.height : 0
    );
    let blurTimer = null;
    let scrollTimer1 = null;
    let scrollTimer2 = null;

    function isEditableTextField(el) {
        if (!el || el.disabled || el.readOnly) return false;
        const tag = el.tagName;
        if (tag === 'TEXTAREA') return true;
        if (tag !== 'INPUT') return false;
        const type = String(el.type || 'text').toLowerCase();
        return !NON_TEXT_INPUT_TYPES.has(type);
    }

    function isSearchField(el) {
        if (!el) return false;
        return Boolean(
            (el.classList && el.classList.contains('pro-search-input')) ||
            (typeof el.closest === 'function' && el.closest('.pro-search-bar'))
        );
    }

    function ensureSearchVisible(el, behavior = 'smooth', onlyIfHidden = false) {
        if (!el || !document.body.contains(el)) return;
        const bar = (typeof el.closest === 'function' && el.closest('.pro-search-bar')) || el;
        const inModal = typeof bar.closest === 'function' && Boolean(bar.closest('.modal-overlay.open, .modal-body, .modal-content'));
        if (inModal) {
            try { bar.scrollIntoView({ behavior, block: 'nearest' }); } catch (_) {}
            return;
        }

        const app = document.getElementById('app');
        if (!app || !app.contains(bar)) {
            try { bar.scrollIntoView({ behavior, block: 'start' }); } catch (_) {}
            return;
        }

        const header = document.querySelector('.header, header');
        const headerBottom = header ? Math.max(0, header.getBoundingClientRect().bottom) : 0;
        const vvHeight = window.visualViewport ? window.visualViewport.height : window.innerHeight;
        const desiredTop = headerBottom + 10;
        const barRect = bar.getBoundingClientRect();

        if (onlyIfHidden && barRect.top >= headerBottom + 2 && barRect.bottom <= vvHeight - 8) {
            return;
        }

        // En pantallas con toolbar arriba (Clientes, Posibles...), subimos la caja justo bajo la cabecera
        // para que siempre se vea lo escrito y también los resultados debajo.
        const delta = barRect.top - desiredTop;
        if (Math.abs(delta) > 4) {
            const targetTop = Math.max(0, app.scrollTop + delta);
            try {
                app.scrollTo({ top: targetTop, behavior });
            } catch (_) {
                app.scrollTop = targetTop;
            }
        }
    }

    function setKeyboardOpen(open) {
        document.body.classList.toggle('keyboard-open', Boolean(open));
    }

    function clearScrollTimers() {
        if (scrollTimer1) { clearTimeout(scrollTimer1); scrollTimer1 = null; }
        if (scrollTimer2) { clearTimeout(scrollTimer2); scrollTimer2 = null; }
    }

    document.addEventListener('focusin', (e) => {
        const target = e.target;
        if (!isEditableTextField(target)) return;
        if (blurTimer) { clearTimeout(blurTimer); blurTimer = null; }
        setKeyboardOpen(true);

        if (isSearchField(target)) {
            clearScrollTimers();
            // Dos pasadas para acompañar la animación de subida del teclado en Android/iOS
            scrollTimer1 = setTimeout(() => {
                if (document.activeElement === target) ensureSearchVisible(target, 'smooth', false);
            }, 160);
            scrollTimer2 = setTimeout(() => {
                if (document.activeElement === target) ensureSearchVisible(target, 'smooth', true);
            }, 380);
        }
    }, true);

    document.addEventListener('focusout', () => {
        if (blurTimer) clearTimeout(blurTimer);
        blurTimer = setTimeout(() => {
            blurTimer = null;
            if (!isEditableTextField(document.activeElement)) {
                clearScrollTimers();
                setKeyboardOpen(false);
            }
        }, 120);
    }, true);

    document.addEventListener('input', (e) => {
        const target = e.target;
        if (!isSearchField(target)) return;
        setKeyboardOpen(true);
        ensureSearchVisible(target, 'auto', true);
    }, true);

    if (window.visualViewport) {
        window.visualViewport.addEventListener('resize', () => {
            const vvH = window.visualViewport.height;
            const active = document.activeElement;
            if (!isEditableTextField(active) && vvH > baselineHeight) {
                baselineHeight = vvH;
            }
            const kbLikelyOpen = vvH < (baselineHeight - 90);
            if (!kbLikelyOpen) {
                // El usuario cerró el teclado con la flecha inferior sin quitar foco
                setKeyboardOpen(false);
            } else if (isEditableTextField(active)) {
                setKeyboardOpen(true);
                if (isSearchField(active)) {
                    ensureSearchVisible(active, 'auto', false);
                }
            }
        });
    }
})();



