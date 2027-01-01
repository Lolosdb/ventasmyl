/**
 * Lógica de Sistema, Ajustes, Backups e Información
 */

function _sysEscapeHtml(str) {
    if (typeof window.escapeHtml === 'function') {
        return window.escapeHtml(str);
    }
    return String(str ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

function _sysSyncScroll() {
    if (typeof window.syncModalBodyScroll === 'function') {
        window.syncModalBodyScroll();
    } else if (typeof document !== 'undefined' && document.body) {
        const hasOpen = Boolean(document.querySelector('.modal-overlay.open, #navMenu.open, #navMenuOverlay.open'));
        document.body.style.overflow = '';
        document.body.classList.toggle('no-scroll', hasOpen);
    }
}

function _showSysToast(message, tone = 'info', durationMs = 3200) {
    if (typeof document === 'undefined' || !document.body) return;
    let toast = document.getElementById('sysFloatingToast');
    if (!toast) {
        toast = document.createElement('div');
        toast.id = 'sysFloatingToast';
        toast.setAttribute('role', 'status');
        toast.setAttribute('aria-live', 'polite');
        document.body.appendChild(toast);
    }
    const palette = {
        info: { bg: '#0f172a', border: '#38bdf8', color: '#f8fafc' },
        success: { bg: '#065f46', border: '#34d399', color: '#ecfdf5' },
        warn: { bg: '#78350f', border: '#fbbf24', color: '#fef3c7' },
        error: { bg: '#7f1d1d', border: '#f87171', color: '#fef2f2' }
    };
    const p = palette[tone] || palette.info;
    toast.textContent = String(message || '');
    toast.style.cssText = `
        position: fixed;
        left: 50%;
        bottom: calc(84px + env(safe-area-inset-bottom, 0px));
        transform: translateX(-50%);
        z-index: 4200;
        background: ${p.bg};
        color: ${p.color};
        border: 1px solid ${p.border};
        border-radius: 14px;
        padding: 10px 16px;
        font-size: 13px;
        font-weight: 700;
        box-shadow: 0 12px 28px rgba(15, 23, 42, 0.35);
        max-width: calc(100vw - 32px);
        text-align: center;
        pointer-events: none;
        opacity: 1;
        transition: opacity 0.25s ease;
    `;
    if (window._sysToastTimer) clearTimeout(window._sysToastTimer);
    window._sysToastTimer = setTimeout(() => {
        if (toast) toast.style.opacity = '0';
    }, durationMs);
}

function _getScriptToken() {
    return (localStorage.getItem('apps_script_token') || '').trim();
}

function _buildAppsScriptUrl(baseUrl, params = {}) {
    const cleanBase = String(baseUrl || '').trim();
    const sep = cleanBase.includes('?') ? '&' : '?';
    const qs = new URLSearchParams();
    Object.entries(params).forEach(([k, v]) => {
        if (v !== undefined && v !== null) qs.append(k, String(v));
    });
    const token = _getScriptToken();
    if (token) qs.append('token', token);
    const query = qs.toString();
    return query ? `${cleanBase}${sep}${query}` : cleanBase;
}

async function _fetchWithTimeout(url, options = {}, timeoutMs = 15000) {
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timerId = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;
    try {
        const fetchOpts = controller ? { ...options, signal: controller.signal } : options;
        return await fetch(url, fetchOpts);
    } catch (err) {
        if (err && err.name === 'AbortError') {
            throw new Error('Tiempo de espera agotado (15s) al conectar con el servidor.');
        }
        throw err;
    } finally {
        if (timerId) clearTimeout(timerId);
    }
}

// --- AJUSTES Y BACKUPS (DISEÑO EJECUTIVO UNIFICADO) ---
async function renderAjustes(isBack = false) {
    if (typeof updateHistoryState === 'function') updateHistoryState('ajustes', isBack);
    const app = document.getElementById('app');
    const headerHtml = getCommonHeaderHtml('Backups', { showBack: true });

    const currentUrl = localStorage.getItem('apps_script_url') || DEFAULT_SCRIPT_URL;
    const currentToken = _getScriptToken();
    const rawBackupTs = parseInt(localStorage.getItem('last_auto_backup') || '', 10);
    let lastBackup = localStorage.getItem('last_auto_backup_str') || 'Sin copias';
    if (!Number.isNaN(rawBackupTs) && rawBackupTs > 0) {
        const d = new Date(rawBackupTs);
        if (!Number.isNaN(d.getTime())) {
            const dd = String(d.getDate()).padStart(2, '0');
            const mm = String(d.getMonth() + 1).padStart(2, '0');
            const hh = String(d.getHours()).padStart(2, '0');
            const min = String(d.getMinutes()).padStart(2, '0');
            lastBackup = `${dd}/${mm} · ${hh}:${min}`;
        }
    }

    const orders = await dataManager.getOrders();
    const clients = await dataManager.getClients();
    const importedHistCount = orders.filter(o => o && o.importBatch === 'historico_2022_2025').length;
    const visitNotes = typeof dataManager.getVisitNotes === 'function' ? await dataManager.getVisitNotes() : [];
    const pendingClientOps = typeof dataManager.getPendingClientOps === 'function' ? await dataManager.getPendingClientOps() : [];
    const pendingClientCount = Array.isArray(pendingClientOps) ? pendingClientOps.length : 0;
    const salesHistory = await dataManager.getSalesHistory();
    const configuredYears = Object.keys(salesHistory).sort((a, b) => a - b);
    const currentYearStr = String(new Date().getFullYear());

    const currentWaPref = window.getWhatsAppPref ? window.getWhatsAppPref() : 'business';
    const currentEmailPref = window.getEmailPref ? window.getEmailPref() : 'default';
    const currentWorkEmail = window.getWorkEmailAddress ? window.getWorkEmailAddress() : '';

    let contentHtml = `<main class="ajustes-container">`;

    contentHtml += `<div class="sys-section-eyebrow">Copias de seguridad</div>`;

    // 1. COPIA DE SEGURIDAD EN LA NUBE (TARJETA PROTAGONISTA AZUL)
    contentHtml += `
        <section class="sys-pro-card sys-card-cloud-hero">
            <div class="sys-hero-banner">
                <div class="sys-card-head-left">
                    <div class="sys-icon-box sys-icon-hero">
                        <span class="material-icons-round">cloud_done</span>
                    </div>
                    <div>
                        <h3 class="sys-card-title sys-title-white">Copia en la Nube</h3>
                        <p class="sys-card-subtitle sys-sub-white">Respaldo completo en Google Drive</p>
                    </div>
                </div>
                <span class="sys-hero-badge">Auto 20:30</span>
            </div>

            <div class="sys-hero-stats-grid">
                <div class="sys-hero-stat">
                    <span class="sys-hero-stat-val">${orders.length}</span>
                    <span class="sys-hero-stat-lbl">Pedidos</span>
                </div>
                <div class="sys-hero-stat">
                    <span class="sys-hero-stat-val">${clients.length}</span>
                    <span class="sys-hero-stat-lbl">Clientes</span>
                </div>
                <div class="sys-hero-stat">
                    <span class="sys-hero-stat-val">${visitNotes.length}</span>
                    <span class="sys-hero-stat-lbl">Notas</span>
                </div>
            </div>

            <div class="sys-btn-grid-2">
                <button type="button" class="sys-btn-primary" onclick="initiateDriveBackup(this)">
                    <span class="material-icons-round">cloud_upload</span>
                    <span>Guardar Ahora</span>
                </button>
                <button type="button" class="sys-btn-secondary" onclick="openBackupsModal()">
                    <span class="material-icons-round">history</span>
                    <span>Ver Historial</span>
                </button>
            </div>

            <div class="sys-info-strip">
                <div class="sys-info-strip-left">
                    <span class="material-icons-round">schedule</span>
                    <span>Auto-Backup L–V</span>
                </div>
                <span class="sys-info-strip-badge">Última: ${_sysEscapeHtml(lastBackup)}</span>
            </div>
        </section>
    `;

    // 2. COPIA EN ARCHIVO EXCEL (.XLSX) - ACENTO VERDE EXCEL
    contentHtml += `
        <section class="sys-pro-card sys-card-excel">
            <div class="sys-card-head">
                <div class="sys-card-head-left">
                    <div class="sys-icon-box sys-icon-excel">
                        <span class="material-icons-round">table_view</span>
                    </div>
                    <div>
                        <h3 class="sys-card-title">Copia en Excel (.XLSX)</h3>
                        <p class="sys-card-subtitle">Exporta o restaura tus hojas de cálculo</p>
                    </div>
                </div>
            </div>

            <div class="sys-btn-grid-2">
                <button type="button" class="sys-btn-excel" onclick="handleExcelExport()">
                    <span class="material-icons-round">file_download</span>
                    <span>Descargar</span>
                </button>
                <button type="button" class="sys-btn-secondary sys-btn-excel-sec" onclick="document.getElementById('excelBackupInput').click()">
                    <span class="material-icons-round">file_upload</span>
                    <span>Importar</span>
                </button>
            </div>

            <button type="button" class="sys-btn-soft-excel" onclick="handleExcelDriveExport(this)">
                <span class="material-icons-round">cloud_upload</span>
                <span>Subir copia Excel a Google Drive</span>
            </button>
            <input type="file" id="excelBackupInput" accept=".xlsx,.xls" style="display:none;" onchange="handleExcelImport(this)">
        </section>
    `;

    // 2B. CLIENTES (EXCEL Y DRIVE) - ACENTO AZUL/ÍNDIGO
    contentHtml += `
        <section class="sys-pro-card sys-card-clients">
            <div class="sys-card-head">
                <div class="sys-card-head-left">
                    <div class="sys-icon-box sys-icon-clients">
                        <span class="material-icons-round">people</span>
                    </div>
                    <div>
                        <h3 class="sys-card-title">Clientes (Excel y Drive)</h3>
                        <p class="sys-card-subtitle">Importa o sincroniza tu lista de clientes</p>
                    </div>
                </div>
                ${pendingClientCount > 0 ? `<span class="sys-clients-pending-badge">${pendingClientCount} pend.</span>` : ''}
            </div>

            <div class="sys-btn-grid-2">
                <button type="button" class="sys-btn-secondary sys-btn-clients-down" onclick="handleDriveImport(this)">
                    <span class="material-icons-round">cloud_download</span>
                    <span>Bajar Drive</span>
                </button>
                <button type="button" class="sys-btn-primary sys-btn-clients-up" onclick="handleDriveExportClients(this)">
                    <span class="material-icons-round">cloud_upload</span>
                    <span>Subir Drive</span>
                </button>
            </div>

            <button type="button" class="sys-btn-soft-clients" onclick="document.getElementById('clientImportInput').click()">
                <span class="material-icons-round">upload_file</span>
                <span>Importar Excel de Clientes</span>
            </button>
            <input type="file" id="clientImportInput" accept=".xlsx, .xls" style="display: none;" onchange="handleClientImport(this)">
        </section>
    `;

    // 2C. HISTÓRICO DE PEDIDOS (2022-2025) - AÑADIR SIN SOBRESCRIBIR
    contentHtml += `
        <section class="sys-pro-card sys-card-clients">
            <div class="sys-card-head">
                <div class="sys-card-head-left">
                    <div class="sys-icon-box sys-icon-clients">
                        <span class="material-icons-round">history_edu</span>
                    </div>
                    <div>
                        <h3 class="sys-card-title">Histórico 2022–2025 (JSON)</h3>
                        <p class="sys-card-subtitle">Añade pedidos antiguos sin borrar tus datos actuales</p>
                    </div>
                </div>
                ${importedHistCount > 0 ? `<span class="sys-clients-pending-badge" style="background:#dcfce7;color:#166534;border-color:#bbf7d0;">${importedHistCount.toLocaleString('de-DE')} imp.</span>` : ''}
            </div>

            <button type="button" class="sys-btn-primary" style="width:100%;" onclick="document.getElementById('historicoJsonInput').click()">
                <span class="material-icons-round">upload_file</span>
                <span>Importar Histórico (JSON)</span>
            </button>
            <input type="file" id="historicoJsonInput" accept=".json,application/json" style="display:none;" onchange="handleHistoricoJsonImport(this)">

            ${importedHistCount > 0 ? `
            <button type="button" class="sys-btn-secondary" style="width:100%;margin-top:8px;color:#b91c1c;border-color:#fecaca;background:#fef2f2;" onclick="handleRemoveImportedHistorico()">
                <span class="material-icons-round">delete_sweep</span>
                <span>Quitar histórico importado (${importedHistCount.toLocaleString('de-DE')})</span>
            </button>` : ''}
        </section>
    `;

    contentHtml += `<div class="sys-section-eyebrow">Preferencias y sistema</div>`;

    // 3. CANALES DE COMUNICACIÓN (WHATSAPP Y CORREO) - ACENTO ÍNDIGO
    contentHtml += `
        <section class="sys-pro-card sys-card-comm">
            <div class="sys-card-head">
                <div class="sys-card-head-left">
                    <div class="sys-icon-box sys-icon-comm">
                        <span class="material-icons-round">forum</span>
                    </div>
                    <div>
                        <h3 class="sys-card-title">WhatsApp y Correo</h3>
                        <p class="sys-card-subtitle">Apps predeterminadas para contactar clientes</p>
                    </div>
                </div>
            </div>

            <div class="sys-field-group">
                <label class="sys-field-label">Aplicación de WhatsApp</label>
                <select class="sys-select-control" style="cursor: pointer;" onchange="window.setWhatsAppPref(this.value)">
                    <option value="business" ${currentWaPref === 'business' ? 'selected' : ''}>WhatsApp Business (Por defecto)</option>
                    <option value="personal" ${currentWaPref === 'personal' ? 'selected' : ''}>WhatsApp Personal</option>
                    <option value="ask" ${currentWaPref === 'ask' ? 'selected' : ''}>Preguntar siempre</option>
                </select>
            </div>

            <div class="sys-field-group">
                <label class="sys-field-label">Aplicación de Correo</label>
                <select class="sys-select-control" style="cursor: pointer;" onchange="window.setEmailPref(this.value)">
                    <option value="default" ${currentEmailPref === 'default' ? 'selected' : ''}>App de correo predeterminada</option>
                    <option value="gmail" ${currentEmailPref === 'gmail' ? 'selected' : ''}>Gmail</option>
                    <option value="outlook" ${currentEmailPref === 'outlook' ? 'selected' : ''}>Microsoft Outlook</option>
                    <option value="ask" ${currentEmailPref === 'ask' ? 'selected' : ''}>Preguntar siempre</option>
                </select>
            </div>

            <div class="sys-field-group">
                <label class="sys-field-label">Tu Correo de Trabajo (Opcional)</label>
                <input type="email" class="sys-input-control" data-no-clear="true"
                       value="${_sysEscapeHtml(currentWorkEmail)}"
                       placeholder="Ej: comercial@tuempresa.com"
                       onchange="window.setWorkEmailAddress(this.value)">
            </div>
        </section>
    `;

    // 4. CONECTIVIDAD CON GOOGLE APPS SCRIPT
    contentHtml += `
        <section class="sys-pro-card sys-card-tech">
            <div class="sys-card-head">
                <div class="sys-card-head-left">
                    <div class="sys-icon-box sys-icon-tech">
                        <span class="material-icons-round">cloud_sync</span>
                    </div>
                    <div>
                        <h3 class="sys-card-title">Servidor Google Drive</h3>
                        <p class="sys-card-subtitle">Enlace técnico de Google Apps Script</p>
                    </div>
                </div>
            </div>

            <div class="sys-field-group">
                <label class="sys-field-label" for="scriptUrlInput">URL del Servidor</label>
                <input type="text" id="scriptUrlInput" class="sys-input-control sys-input-mono" data-no-clear="true"
                       value="${_sysEscapeHtml(currentUrl)}" 
                       placeholder="https://script.google.com/..."
                       onchange="updateScriptUrl(this.value)">
            </div>

            <div class="sys-field-group">
                <label class="sys-field-label" for="scriptTokenInput">Clave secreta (Token opcional)</label>
                <input type="password" id="scriptTokenInput" class="sys-input-control sys-input-mono" data-no-clear="true"
                       value="${_sysEscapeHtml(currentToken)}"
                       placeholder="Opcional (si usas API_SECRET en Apps Script)"
                       onchange="updateScriptToken(this.value)">
            </div>

            <div class="sys-conn-bar">
                <div id="syncStatus" class="sync-status-indicator" style="color: #64748b;">
                    <span class="material-icons-round" style="font-size: 16px;">sensors</span>
                    <span>Comprobando...</span>
                </div>
                <button type="button" class="btn-test-conn" onclick="testConnection(this)">
                    <span class="material-icons-round" style="font-size: 15px;">refresh</span>
                    <span>Probar enlace</span>
                </button>
            </div>
        </section>
    `;

    // 5. GESTIÓN DE AÑOS COMERCIALES
    contentHtml += `
        <section class="sys-pro-card sys-card-years">
            <div class="sys-card-head">
                <div class="sys-card-head-left">
                    <div class="sys-icon-box sys-icon-years">
                        <span class="material-icons-round">date_range</span>
                    </div>
                    <div>
                        <h3 class="sys-card-title">Años Comerciales</h3>
                        <p class="sys-card-subtitle">Ejercicios activos en ventas</p>
                    </div>
                </div>
                <button type="button" class="btn-add-year-pro" onclick="openManagementYearsModal()">
                    <span class="material-icons-round" style="font-size: 16px;">add</span>
                    <span>Añadir</span>
                </button>
            </div>

            <div class="years-pill-cloud">
                ${configuredYears.map(y => `<span class="pill-year ${String(y) === currentYearStr ? 'is-current-year' : ''}">${_sysEscapeHtml(y)}</span>`).join('')}
            </div>

            <button type="button" class="sys-btn-secondary" style="width: 100%;" onclick="handleGenerateAnnualSummary(this)">
                <span class="material-icons-round">picture_as_pdf</span>
                <span>Informe Anual PDF (Descargar / Drive)</span>
            </button>
        </section>
    `;

    // Pie de versión
    contentHtml += `
        <div class="app-version-footer">
            <p>App Ventas · Sistema de Seguridad y Sincronización Cloud</p>
        </div>
    `;

    contentHtml += `</main>`;
    contentHtml += renderBottomNav(null);
    app.innerHTML = headerHtml + contentHtml; if(window.restoreScroll) window.restoreScroll();
    if (typeof window.initClearableInputs === 'function') {
        window.initClearableInputs(app);
    }
    
    injectManagementYearsModal();

    // Verificación automática de la conexión al abrir los ajustes
    setTimeout(() => {
        if (typeof checkConnectionStatus === 'function') checkConnectionStatus(true);
    }, 100);
}

// --- HELPERS INTERNOS DE BACKUP (SIN DUPLICACIÓN Y BLOQUEO ÚNICO DIARIO) ---
let _autoBackupInFlight = false;
let _anyBackupInFlight = false;

function _getBackupScriptUrl() {
    let url = localStorage.getItem('apps_script_url');
    if (!url || url.includes('/edit')) {
        url = DEFAULT_SCRIPT_URL;
        localStorage.setItem('apps_script_url', DEFAULT_SCRIPT_URL);
    }
    return url;
}

function _getLocalDateKey(date = new Date()) {
    const pad = (n) => String(n).padStart(2, '0');
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function _extractBackupDateTime(file) {
    const rawName = String(file?.name || '');
    const match = rawName.match(/(\d{4})-(\d{2})-(\d{2})[_T-](\d{2})-(\d{2})/);
    if (match) {
        const [, yyyy, mm, dd, hh, min] = match;
        const parsedDate = new Date(
            parseInt(yyyy, 10),
            parseInt(mm, 10) - 1,
            parseInt(dd, 10),
            parseInt(hh, 10),
            parseInt(min, 10),
            0,
            0
        );
        return {
            dateKey: `${yyyy}-${mm}-${dd}`,
            hours: parseInt(hh, 10),
            minutes: parseInt(min, 10),
            timestamp: Number.isNaN(parsedDate.getTime()) ? null : parsedDate.getTime()
        };
    }
    const d = file?.date ? new Date(file.date) : null;
    if (d && !Number.isNaN(d.getTime())) {
        return {
            dateKey: _getLocalDateKey(d),
            hours: d.getHours(),
            minutes: d.getMinutes(),
            timestamp: d.getTime()
        };
    }
    return null;
}

async function _fetchRemoteBackupFiles(url) {
    const parseJsonSafe = (text) => {
        try {
            return JSON.parse(text);
        } catch (jsonErr) {
            if (text && text.trim().startsWith('<')) {
                throw new Error("El servidor de Google devolvió una página HTML en lugar de datos JSON. Esto ocurre cuando la URL es incorrecta o la Aplicación Web en Google Apps Script no está configurada para 'Cualquier persona' (Anyone).");
            }
            throw jsonErr;
        }
    };

    let response = await _fetchWithTimeout(_buildAppsScriptUrl(url, { action: 'list' }), {}, 15000);
    if (!response.ok) {
        throw new Error(`Error HTTP ${response.status} al consultar copias en Drive.`);
    }
    let result = parseJsonSafe(await response.text());
    let isSuccess = result.status === "success" || result.success;

    if (!isSuccess && !result.files) {
        response = await _fetchWithTimeout(_buildAppsScriptUrl(url, { action: 'getBackups' }), {}, 15000);
        if (!response.ok) {
            throw new Error(`Error HTTP ${response.status} al consultar copias en Drive.`);
        }
        result = parseJsonSafe(await response.text());
        isSuccess = result.status === "success" || result.success;
    }

    if (!isSuccess) {
        throw new Error(result.message || "El servidor no devolvió copias válidas.");
    }

    const files = Array.isArray(result.files) ? result.files : [];
    return files.filter(f => !String(f.name || '').toLowerCase().endsWith('.xlsx'));
}

async function _markAutoBackupDoneForDate(dateKey, displayTimestamp = null) {
    localStorage.setItem('last_auto_backup_date', dateKey);

    if (displayTimestamp && !Number.isNaN(displayTimestamp)) {
        const currentStoredTs = parseInt(localStorage.getItem('last_auto_backup') || '0', 10) || 0;
        if (displayTimestamp >= currentStoredTs) {
            const d = new Date(displayTimestamp);
            localStorage.setItem('last_auto_backup', String(displayTimestamp));
            localStorage.setItem('last_auto_backup_str', d.toLocaleString());
        }
    }

    try {
        if (typeof dataManager !== 'undefined' && dataManager.db) {
            await dataManager.db.put('config', {
                key: 'auto_backup_log',
                lastAutoDate: dateKey,
                updatedAt: new Date().toISOString()
            });
        }
    } catch (e) {
        console.warn("[Auto-Backup] No se pudo guardar marca en IndexedDB:", e);
    }
}

// --- LOGICA DE BACKUP EN DRIVE (manual o automática) ---
async function performDriveBackup(isSilent = false) {
    if (_anyBackupInFlight) {
        console.warn("[Backup] Ya hay una copia de seguridad en curso. Omitiendo llamada simultánea.");
        if (!isSilent) {
            alert("Ya hay una copia de seguridad en curso. Espera unos segundos a que termine.");
        }
        return false;
    }

    _anyBackupInFlight = true;
    try {
        const fullData = await dataManager.exportFullBackup();
        const totalOrders = Array.isArray(fullData.orders) ? fullData.orders.length : 0;
        const totalClients = Array.isArray(fullData.clients) ? fullData.clients.length : 0;

        // Protección anti-copias vacías (2.6 KB): si la base de datos local está vacía (p.ej. al abrir en un navegador nuevo o de prueba),
        // bloquear la subida automática para no ensuciar Google Drive con copias sin pedidos ni clientes.
        if (totalOrders === 0 && totalClients === 0) {
            console.warn("[Backup] Cancelada subida de copia vacía (0 pedidos y 0 clientes).");
            if (!isSilent) {
                alert("No hay pedidos ni clientes cargados en este dispositivo para hacer copia de seguridad.");
            }
            return false;
        }

        console.log(`[Backup] Exportando ${totalOrders} pedidos, ${totalClients} clientes...`);

        const token = _getScriptToken();
        const payload = {
            action: 'fullBackup',
            isAuto: Boolean(isSilent),
            data: {
                ...fullData,
                timestamp: new Date().toISOString()
            }
        };
        if (token) payload.token = token;

        const url = _getBackupScriptUrl();
        const res = await _fetchWithTimeout(url, {
            method: 'POST',
            headers: { 'Content-Type': 'text/plain;charset=utf-8' },
            body: JSON.stringify(payload)
        }, 15000);
        if (!res.ok) {
            throw new Error(`Error HTTP ${res.status} al subir la copia.`);
        }
        const text = await res.text();
        let result;
        try {
            result = JSON.parse(text);
        } catch (jsonErr) {
            if (text.trim().startsWith('<')) {
                throw new Error("El servidor de Google devolvió una respuesta HTML en lugar de JSON. Revisa la URL y los permisos del Apps Script.");
            }
            throw jsonErr;
        }

        if (result.success || result.status === 'success') {
            const now = new Date();
            const nowStr = now.toLocaleString();
            localStorage.setItem('last_auto_backup', now.getTime().toString());
            localStorage.setItem('last_auto_backup_str', nowStr);

            if (isSilent) {
                await _markAutoBackupDoneForDate(_getLocalDateKey(now), now.getTime());
            }

            const backups = JSON.parse(localStorage.getItem('app_backups') || '[]');
            backups.unshift({ date: now.toISOString(), status: 'OK', count: fullData.orders.length });
            localStorage.setItem('app_backups', JSON.stringify(backups.slice(0, 10)));

            if (!isSilent) alert(`Copia de seguridad en la nube completada (${fullData.orders.length} pedidos, ${fullData.clients.length} clientes).`);
            if (window.currentView === 'ajustes') renderAjustes();
            return true;
        } else {
            if (!isSilent) alert("Fallo en Drive: " + (result.message || "Error al guardar la copia."));
            return false;
        }
    } catch (e) {
        console.error("Backup Error", e);
        if (!isSilent) alert("Error al realizar la copia de seguridad: " + e.message);
        return false;
    } finally {
        _anyBackupInFlight = false;
    }
}

// Interfaz manual (con botón y confirmación)
async function initiateDriveBackup(btn = null) {
    if (!confirm("Se guardará una copia de tus pedidos, clientes y departamentos en Google Drive. ¿Continuar?")) return;
    
    const safeBtn = (btn && btn.tagName === 'BUTTON') ? btn : null;
    const originalContent = safeBtn ? safeBtn.innerHTML : '';
    if (safeBtn) {
        safeBtn.innerHTML = '<span class="material-icons-round animate-spin">sync</span> Procesando...';
        safeBtn.disabled = true;
    }
    try {
        await performDriveBackup(false);
    } finally {
        if (safeBtn) {
            safeBtn.innerHTML = originalContent;
            safeBtn.disabled = false;
        }
    }
}

function _formatBackupDisplay(file) {
    const rawName = String(file?.name || 'Copia');
    const match = rawName.match(/(\d{4})-(\d{2})-(\d{2})[_T-](\d{2})-(\d{2})/);
    const months = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
    if (match) {
        const [, yyyy, mm, dd, hh, min] = match;
        const mLabel = months[Math.max(0, parseInt(mm, 10) - 1)] || mm;
        return {
            title: `${parseInt(dd, 10)} ${mLabel} ${yyyy} · ${hh}:${min}`,
            subtitle: rawName
        };
    }
    const d = file?.date ? new Date(file.date) : null;
    if (d && !Number.isNaN(d.getTime())) {
        const mLabel = months[d.getMonth()] || '';
        const hh = String(d.getHours()).padStart(2, '0');
        const min = String(d.getMinutes()).padStart(2, '0');
        return {
            title: `${d.getDate()} ${mLabel} ${d.getFullYear()} · ${hh}:${min}`,
            subtitle: rawName
        };
    }
    return { title: rawName, subtitle: '' };
}

async function openBackupsModal() {
    let modal = document.getElementById('backupsModal');
    if (!modal) {
        modal = document.createElement('div');
        modal.id = 'backupsModal';
        modal.className = 'modal-overlay sys-backups-overlay';
        document.body.appendChild(modal);
    } else {
        modal.classList.add('sys-backups-overlay');
    }

    // Lock background scroll
    modal.classList.add('open');
    _sysSyncScroll();

    // Modal Structure (Executive Pro Design)
    modal.innerHTML = `
        <div class="modal-content sys-backups-modal-content">
            <!-- Header (Fixed at top) -->
            <div class="sys-backups-modal-header">
                <div class="sys-backups-head-left">
                    <div class="sys-backups-head-icon">
                        <span class="material-icons-round">cloud_queue</span>
                    </div>
                    <div>
                        <h2 class="sys-backups-head-title">Copias Disponibles</h2>
                        <p class="sys-backups-head-sub">Historial en Google Drive</p>
                    </div>
                </div>
                <button type="button" class="sys-backups-close-btn" onclick="closeBackupsModal()" title="Cerrar">
                    <span class="material-icons-round">close</span>
                </button>
            </div>
            
            <!-- List Body Container with Internal Scroll -->
            <div id="backupsListContainer" class="sys-backups-body">
                <!-- Loading State -->
                <div class="sys-backups-loading">
                    <span class="material-icons-round">cloud_sync</span>
                    <p class="sys-backups-loading-title">Consultando copias en Google Drive...</p>
                    <p class="sys-backups-loading-sub">Esto puede tardar unos segundos</p>
                </div>
            </div>
        </div>
    `;
    if (!modal.classList.contains('open')) {
        modal.classList.add('open');
        _sysSyncScroll();
    }

    // Separar error de Drive del caso "no hay copias" para dar feedback claro al usuario
    let driveError = null;
    let driveFiles = null;

    try {
        const url = _getBackupScriptUrl();
        driveFiles = await _fetchRemoteBackupFiles(url);
    } catch (e) {
        console.error("Error al obtener copias de Drive:", e);
        driveError = e.message || "Error de conexión con Google Drive.";
    }

    const container = document.getElementById('backupsListContainer');
    let html = '';

    // --- SECCIÓN NUBE ---
    if (driveError) {
        html += `
            <div style="background-color: #fff7ed; border: 1.5px solid #fed7aa; border-radius: 16px; padding: 14px 16px; display: flex; gap: 12px; align-items: flex-start;">
                <span class="material-icons-round" style="color: #ea580c; font-size: 22px; margin-top: 2px; flex-shrink: 0;">cloud_off</span>
                <div style="flex: 1;">
                    <p style="font-size: 0.82rem; font-weight: 800; color: #9a3412; margin: 0 0 4px;">No se pudo conectar con Google Drive</p>
                    <p style="font-size: 0.75rem; color: #c2410c; font-weight: 600; margin: 0; word-break: break-word;">${_sysEscapeHtml(driveError)}</p>
                    <button onclick="openBackupsModal()" style="margin-top: 10px; display: inline-flex; align-items: center; gap: 6px; background-color: #0284c7; color: #fff; border: none; border-radius: 10px; padding: 8px 14px; font-size: 0.75rem; font-weight: 800; cursor: pointer;">
                        <span class="material-icons-round" style="font-size: 16px;">refresh</span> Reintentar
                    </button>
                </div>
            </div>
        `;
    } else if (!driveFiles || driveFiles.length === 0) {
        html += `
            <div style="text-align: center; padding: 2.5rem 1rem; background: #ffffff; border: 1.5px solid #e2e8f0; border-radius: 16px;">
                <span class="material-icons-round" style="font-size: 42px; color: #94a3b8;">cloud_done</span>
                <p style="font-size: 0.88rem; font-weight: 800; color: #334155; margin: 8px 0 2px;">No hay copias en Google Drive</p>
                <p style="font-size: 0.75rem; font-weight: 600; color: #64748b; margin: 0;">Usa el botón «Guardar Ahora» para crear tu primera copia en la nube.</p>
            </div>
        `;
    } else {
        html += `
            <div class="sys-backups-toolbar">
                <span class="sys-backups-count-lbl">Copias guardadas (${driveFiles.length})</span>
                <button type="button" onclick="handleDeleteMultipleRemoteFiles()" id="btnBulkDelete" class="sys-backups-bulk-del" style="display: none;">
                    <span class="material-icons-round" style="font-size: 15px;">delete_sweep</span>
                    <span id="bulkDeleteCount">Borrar</span>
                </button>
            </div>
            <div class="sys-backups-list">
                ${driveFiles.map((f, idx) => {
                    const sizeKB = f.size ? (f.size / 1024) : 0;
                    const sizeStr = f.size ? `${sizeKB.toFixed(1)} KB` : '—';
                    const isSmallWarning = sizeKB > 0 && sizeKB < 10;
                    const info = _formatBackupDisplay(f);
                    const fileIdAttr = _sysEscapeHtml(f.id || '');
                    const fileNameAttr = _sysEscapeHtml(f.name || '');
                    return `
                    <div class="sys-backup-item ${idx === 0 ? 'is-latest' : ''}">
                        <div class="sys-backup-top-row">
                            <label class="sys-backup-check-wrap" title="Seleccionar copia">
                                <input type="checkbox" class="backup-checkbox" value="${fileIdAttr}" data-file-id="${fileIdAttr}" data-name="${fileNameAttr}" onchange="toggleBulkDeleteBtn()">
                            </label>
                            <div class="sys-backup-meta">
                                <div class="sys-backup-title-row">
                                    <span class="sys-backup-name">${_sysEscapeHtml(info.title)}</span>
                                    ${idx === 0 ? '<span class="sys-backup-latest-pill">Más reciente</span>' : ''}
                                </div>
                                <div class="sys-backup-sub">
                                    ${info.subtitle ? `<span class="sys-backup-filename">${_sysEscapeHtml(info.subtitle)}</span>` : ''}
                                    <span class="sys-backup-size-pill ${isSmallWarning ? 'is-warn' : ''}">${sizeStr}</span>
                                </div>
                            </div>
                        </div>
                        <div class="sys-backup-actions-row">
                            <button type="button" class="sys-backup-del-btn" data-file-id="${fileIdAttr}" data-file-name="${fileNameAttr}" onclick="handleDeleteRemoteFile(this.dataset.fileId, this.dataset.fileName)">
                                <span class="material-icons-round">close</span>
                                <span>Eliminar</span>
                            </button>
                            <button type="button" class="sys-backup-restore-btn" data-file-id="${fileIdAttr}" data-file-name="${fileNameAttr}" onclick="handleRemoteRestore(this.dataset.fileId, this.dataset.fileName)">
                                <span class="material-icons-round">cloud_download</span>
                                <span>Restaurar copia</span>
                            </button>
                        </div>
                    </div>
                    `;
                }).join('')}
            </div>
        `;
    }

    if (container) container.innerHTML = html;
}

function closeBackupsModal() {
    const modal = document.getElementById('backupsModal');
    if (modal) {
        modal.classList.remove('open');
        _sysSyncScroll();
    }
}

async function handleDeleteRemoteFile(fileId, fileName) {
    if (!confirm(`¿Seguro que quieres eliminar definitivamente la copia "${fileName}" de Google Drive?`)) return;
    
    try {
        const url = _getBackupScriptUrl();
        const deleteUrl = _buildAppsScriptUrl(url, { action: 'delete', id: fileId });
        
        // Mostrar carga temporal
        const container = document.getElementById('backupsListContainer');
        if (container) {
            container.innerHTML = `<div style="text-align:center; padding: 4rem 0; color: #ef4444; font-weight: 700;">Eliminando de Drive...</div>`;
        }

        const response = await _fetchWithTimeout(deleteUrl, {}, 15000);
        if (!response.ok) {
            throw new Error(`Error HTTP ${response.status} al eliminar la copia.`);
        }
        const text = await response.text();
        let result;
        try {
            result = JSON.parse(text);
        } catch (jsonErr) {
            if (text.trim().startsWith('<')) {
                throw new Error("Respuesta HTML de Google Apps Script. Revisa la URL y permisos.");
            }
            throw jsonErr;
        }

        if (result.status === "success" || result.success) {
            // Esperar a que Apps Script cierre su ejecución antes de pedir la lista nueva,
            // de lo contrario puede devolver HTML en lugar de JSON.
            if (container) {
                container.innerHTML = `<div style="text-align:center; padding: 4rem 0; color: #64748b; font-weight: 700;">Actualizando lista...</div>`;
            }
            await new Promise(resolve => setTimeout(resolve, 900));
            const modal = document.getElementById('backupsModal');
            if (modal && modal.classList.contains('open')) {
                await openBackupsModal();
            }
        } else {
            throw new Error(result.message || "Fallo al borrar");
        }
    } catch (e) {
        console.error("Delete Error:", e);
        alert("Error al eliminar la copia: " + e.message);
        const modal = document.getElementById('backupsModal');
        if (modal && modal.classList.contains('open')) {
            await openBackupsModal(); // Restaurar vista original
        }
    }
}


async function handleRemoteRestore(fileId, fileName) {
    if (!confirm(`¿Deseas descargar y restaurar la copia "${fileName}"? Se perderán los cambios locales no guardados.`)) return;
    
    _showSysToast("Iniciando descarga de copia remota...", 'info', 4000);
    const url = _getBackupScriptUrl();
    
    try {
        console.log(`Solicitando descarga de backup ID: ${fileId} (${fileName})...`);
        const getUrl = _buildAppsScriptUrl(url, { action: 'get', id: fileId });
        const response = await _fetchWithTimeout(getUrl, {}, 15000);
        if (!response.ok) {
            throw new Error(`Error HTTP ${response.status} al descargar la copia.`);
        }
        const text = await response.text();
        let result;
        try {
            result = JSON.parse(text);
        } catch (jsonErr) {
            if (text.trim().startsWith('<')) {
                throw new Error("Respuesta HTML de Google Apps Script. Revisa la URL y permisos.");
            }
            throw jsonErr;
        }
        
        if ((result.status === "success" || result.success) && result.data) {
            let backupData = result.data;

            // Si los datos vienen en Base64 (estándar de Drive en este script), los decodificamos
            if (typeof backupData === 'string' && !backupData.trim().startsWith('{')) {
                try {
                    // Decodificar Base64 manejando caracteres especiales (UTF-8)
                    const binaryString = atob(backupData);
                    const bytes = new Uint8Array(binaryString.length);
                    for (let i = 0; i < binaryString.length; i++) {
                        bytes[i] = binaryString.charCodeAt(i);
                    }
                    const decodedData = new TextDecoder().decode(bytes);
                    backupData = JSON.parse(decodedData);
                } catch (e) {
                    console.error("Error decodificando Base64:", e);
                }
            } else if (typeof backupData === 'string') {
                try { backupData = JSON.parse(backupData); } catch(e) {}
            }
            
            if (!backupData || (typeof backupData === 'object' && Object.keys(backupData).length === 0)) {
                throw new Error("El archivo de copia está vacío o no es válido.");
            }

            // Validar que tiene estructura de backup real (no es un Excel u otro archivo)
            const hasBackupStructure = backupData.clients || backupData.orders ||
                                       backupData.config || backupData.departments ||
                                       (backupData.data && (backupData.data.clients || backupData.data.orders));
            if (!hasBackupStructure) {
                throw new Error("El archivo seleccionado no es una copia de seguridad válida. Solo se pueden restaurar copias generadas por la aplicación.");
            }

            await dataManager.restoreFullBackup(backupData);
            alert("Restauración completada con éxito. La página se recargará para mostrar los datos.");
            window.location.reload();
        } else {
            throw new Error(result.message || "Error en la descarga desde Drive");
        }

    } catch (e) {
        alert("Error al restaurar: " + e.message);
    }
}

// --- EXCEL LOGIC ---
async function handleExcelExport() {
    try {
        const res = await dataManager.exportBackupToExcel();
        if (!res || !res.success) {
            alert("Error al generar Excel: " + ((res && res.message) || "Fallo desconocido."));
            return;
        }
        if (res.warning) {
            alert("Excel generado con aviso:\n\n" + res.warning);
        } else {
            alert("Excel generado con éxito");
        }
    } catch (e) {
        alert("Error al generar Excel: " + (e.message || e));
    }
}

async function handleExcelDriveExport(btn = null) {
    if (!confirm("Se guardará una copia completa en formato Excel (con todos los pedidos, clientes y departamentos) directamente en Google Drive. ¿Continuar?")) return;
    const safeBtn = (btn && btn.tagName === 'BUTTON') ? btn : null;
    let orig = '';
    if (safeBtn) {
        orig = safeBtn.innerHTML;
        safeBtn.innerHTML = '<span class="material-icons-round animate-spin">sync</span> Subiendo Excel...';
        safeBtn.disabled = true;
    }

    try {
        const url = _getBackupScriptUrl();
        const res = await dataManager.exportBackupToExcelDrive(url);
        if (res && res.success) {
            if (res.warning) {
                alert(`Copia completa en Excel (${res.filename}) guardada en Google Drive con aviso:\n\n${res.warning}`);
            } else {
                alert(`Copia completa en Excel (${res.filename}) guardada con éxito en Google Drive.`);
            }
        } else {
            alert("Error al guardar Excel en Drive: " + ((res && res.message) || "Fallo desconocido."));
        }
    } catch (e) {
        alert("Error de conexión: " + e.message);
    } finally {
        if (safeBtn) {
            safeBtn.innerHTML = orig;
            safeBtn.disabled = false;
        }
    }
}

async function handleExcelImport(input) {
    if (!input || !input.files || input.files.length === 0) return;
    try {
        if (!confirm("Se reemplazarán todos los datos actuales por los del archivo. ¿Confirmar?")) return;

        const res = await dataManager.importBackupFromExcel(input.files[0]);
        if (res && res.success) {
            const renumMsg = (res.renumberedCount && res.renumberedCount > 0)
                ? `\n\nAviso: se renumeraron ${res.renumberedCount} ${res.renumberedCount === 1 ? 'pedido duplicado' : 'pedidos duplicados'} para evitar colisiones.`
                : '';
            alert("Datos restaurados con éxito" + renumMsg);
            window.location.reload();
        } else {
            alert("Error al importar: " + ((res && res.message) || "Fallo desconocido."));
        }
    } catch (e) {
        alert("Error al importar: " + (e.message || e));
    } finally {
        input.value = '';
    }
}

async function handleHistoricoJsonImport(input) {
    if (!input || !input.files || input.files.length === 0) return;
    try {
        const file = input.files[0];
        const rawText = await file.text();
        const parsed = JSON.parse(rawText);
        const incoming = Array.isArray(parsed) ? parsed : (parsed && Array.isArray(parsed.orders) ? parsed.orders : null);
        if (!incoming || incoming.length === 0) {
            alert("El archivo JSON no contiene una lista válida de pedidos.");
            return;
        }

        const existingOrders = await dataManager.getOrders();
        const existingIds = new Set(existingOrders.map(o => String(o.id)));

        const toAdd = [];
        const statsByYear = {};
        let skippedDup = 0;
        let skippedInvalid = 0;

        incoming.forEach(o => {
            if (!o || !o.id || !o.date || !(Number(o.amount) > 0)) {
                skippedInvalid++;
                return;
            }
            const idStr = String(o.id).trim();
            if (existingIds.has(idStr)) {
                skippedDup++;
                return;
            }
            existingIds.add(idStr);
            const yearNum = Number(o.year) || parseInt(String(o.date).slice(0, 4), 10) || 0;
            const amountNum = Math.round(Number(o.amount));
            const cleanOrder = {
                ...o,
                id: idStr,
                displayId: String(o.displayId || idStr.split('-').pop()),
                year: yearNum,
                amount: amountNum,
                dateISO: o.dateISO || `${o.date}T12:00:00.000Z`,
                importBatch: o.importBatch || 'historico_2022_2025'
            };
            toAdd.push(cleanOrder);
            if (!statsByYear[yearNum]) statsByYear[yearNum] = { count: 0, sum: 0 };
            statsByYear[yearNum].count++;
            statsByYear[yearNum].sum += amountNum;
        });

        if (toAdd.length === 0) {
            alert(`No hay pedidos nuevos para importar.\n\n• Duplicados omitidos: ${skippedDup}\n• Inválidos omitidos: ${skippedInvalid}`);
            return;
        }

        const lines = Object.keys(statsByYear)
            .sort((a, b) => Number(a) - Number(b))
            .map(y => `• ${y}: ${statsByYear[y].count.toLocaleString('de-DE')} ped. · ${statsByYear[y].sum.toLocaleString('de-DE')} €`);

        const confirmMsg =
            `Se van a AÑADIR ${toAdd.length.toLocaleString('de-DE')} pedidos históricos:\n\n` +
            lines.join('\n') +
            `\n\n• Duplicados omitidos: ${skippedDup}` +
            (skippedInvalid > 0 ? `\n• Inválidos omitidos: ${skippedInvalid}` : '') +
            `\n\nNO se borrarán ni modificarán tus pedidos de 2026, clientes ni backups.\n¿Confirmar importación?`;

        if (!confirm(confirmMsg)) return;

        await dataManager.db.bulkPut('orders', toAdd);
        if (typeof window._totalesDrilldownCache !== 'undefined') window._totalesDrilldownCache = null;

        alert(`Histórico importado correctamente.\n\nSe añadieron ${toAdd.length.toLocaleString('de-DE')} pedidos.\nPuedes comprobarlos ya en la ficha de cada cliente y en Pedidos.`);
        await renderAjustes(true);
    } catch (e) {
        console.error('Error importando histórico JSON:', e);
        alert("Error al importar el archivo JSON: " + (e && e.message ? e.message : e));
    } finally {
        input.value = '';
    }
}

async function handleRemoveImportedHistorico() {
    try {
        const allOrders = await dataManager.getOrders();
        const batchOrders = allOrders.filter(o => o && o.importBatch === 'historico_2022_2025');
        if (batchOrders.length === 0) {
            alert("No hay pedidos del histórico importado para quitar.");
            return;
        }
        const ok = confirm(
            `Se eliminarán únicamente los ${batchOrders.length.toLocaleString('de-DE')} pedidos importados del histórico 2022–2025.\n\n` +
            `NO se tocarán tus pedidos de 2026 ni ningún pedido creado manualmente.\n¿Confirmar?`
        );
        if (!ok) return;

        const remaining = allOrders.filter(o => !(o && o.importBatch === 'historico_2022_2025'));
        await dataManager.db.replaceStore('orders', remaining);
        if (typeof window._totalesDrilldownCache !== 'undefined') window._totalesDrilldownCache = null;

        alert(`Se quitaron ${batchOrders.length.toLocaleString('de-DE')} pedidos del histórico importado.`);
        await renderAjustes(true);
    } catch (e) {
        console.error('Error quitando histórico:', e);
        alert("Error al quitar el histórico: " + (e && e.message ? e.message : e));
    }
}

// --- CONFIGURACIÓN DINÁMICA ---
function updateScriptUrl(url) {
    if (!url) return;
    localStorage.setItem('apps_script_url', url.trim());
    console.log("Script URL updated:", url);
    checkConnectionStatus(true);
}

function updateScriptToken(token) {
    const clean = String(token || '').trim();
    if (clean) {
        localStorage.setItem('apps_script_token', clean);
    } else {
        localStorage.removeItem('apps_script_token');
    }
    checkConnectionStatus(true);
}

async function checkConnectionStatus(isSilent = true) {
    const statusEl = document.getElementById('syncStatus');
    const urlInput = document.getElementById('scriptUrlInput');
    let url = urlInput ? urlInput.value.trim() : '';
    if (!url || url.includes('/edit')) url = _getBackupScriptUrl();

    if (!url) {
        if (statusEl) {
            statusEl.innerHTML = `
                <span class="material-icons-round" style="color: #ef4444; font-size: 17px;">error</span>
                <span style="color: #dc2626; font-weight: 800;">URL no configurada</span>
            `;
        }
        return false;
    }

    if (statusEl) {
        statusEl.innerHTML = `
            <span class="material-icons-round animate-spin" style="color: #0284c7; font-size: 17px;">sync</span>
            <span style="color: #64748b; font-weight: 700;">Comprobando...</span>
        `;
    }

    try {
        const testUrl = _buildAppsScriptUrl(url, { action: 'ping' });
        const response = await _fetchWithTimeout(testUrl, { method: 'GET', cache: 'no-cache' }, 15000);
        const text = await response.text();
        const trimmed = (text || '').trim();

        let json = null;
        if (trimmed.startsWith('{')) {
            try {
                json = JSON.parse(trimmed);
            } catch (e) {
                json = null;
            }
        }

        const isOk = Boolean(response.ok && json && (json.status === 'success' || json.success === true || json.pong === true));
        if (!isOk) {
            const detail = (json && json.message)
                ? json.message
                : (trimmed.startsWith('<')
                    ? 'Respuesta HTML (revisa permisos o URL del script).'
                    : `Respuesta inválida (HTTP ${response.status}).`);
            throw new Error(detail);
        }

        if (statusEl) {
            statusEl.innerHTML = `
                <span class="material-icons-round" style="color: #10b981; font-size: 17px;">check_circle</span>
                <span style="color: #059669; font-weight: 800;">Sincronización activa</span>
            `;
        }
        if (!isSilent) alert("Conexión activa. La URL es válida y el servidor responde correctamente.");
        return true;
    } catch (e) {
        console.warn("Connection Status Check Error:", e);
        if (statusEl) {
            statusEl.innerHTML = `
                <span class="material-icons-round" style="color: #ef4444; font-size: 17px;">error</span>
                <span style="color: #dc2626; font-weight: 800;">Error de conexión</span>
            `;
        }
        if (!isSilent) alert("No se pudo validar el enlace: " + (e.message || "Verifica la conexión, el token o la URL."));
        return false;
    }
}

async function testConnection(btn = null) {
    const safeBtn = (btn && btn.tagName === 'BUTTON') ? btn : null;
    let originalContent = '';
    if (safeBtn) {
        originalContent = safeBtn.innerHTML;
        safeBtn.innerHTML = '<span class="material-icons-round animate-spin">sync</span>';
        safeBtn.disabled = true;
    }

    try {
        await checkConnectionStatus(false);
    } finally {
        if (safeBtn) {
            safeBtn.innerHTML = originalContent;
            safeBtn.disabled = false;
        }
    }
}

// Periódico Automático: ÚNICA copia automática al día de Lunes a Viernes desde las 20:30
function startBackupScheduler() {
    if (window._backupSchedulerStarted) return;
    window._backupSchedulerStarted = true;

    const checkAndRun = async () => {
        if (_autoBackupInFlight || _anyBackupInFlight) return;

        const now = new Date();
        const day = now.getDay();
        const hours = now.getHours();
        const minutes = now.getMinutes();

        // Configuración: Lunes (1) a Viernes (5) desde las 20:30 en adelante
        const isWorkDay = (day >= 1 && day <= 5);
        const isAfterTime = (hours > 20 || (hours === 20 && minutes >= 30));
        if (!isWorkDay || !isAfterTime) return;

        const todayKey = _getLocalDateKey(now);

        // Capa 1: comprobar marca rápida en localStorage
        if (localStorage.getItem('last_auto_backup_date') === todayKey) {
            return;
        }

        // Migración suave desde la marca anterior last_auto_backup (solo si fue hoy >= 20:30)
        const legacyTs = parseInt(localStorage.getItem('last_auto_backup') || '', 10);
        if (!Number.isNaN(legacyTs) && legacyTs > 0) {
            const legacyDate = new Date(legacyTs);
            if (_getLocalDateKey(legacyDate) === todayKey) {
                const lh = legacyDate.getHours();
                const lm = legacyDate.getMinutes();
                if (lh > 20 || (lh === 20 && lm >= 30)) {
                    await _markAutoBackupDoneForDate(todayKey, legacyTs);
                    return;
                }
            }
        }

        if (typeof navigator !== 'undefined' && navigator.onLine === false) {
            return;
        }

        _autoBackupInFlight = true;
        try {
            // Capa 2: comprobar marca persistente en IndexedDB (resiste resets de localStorage)
            if (typeof dataManager !== 'undefined' && dataManager.db) {
                const logRecord = await dataManager.db.get('config', 'auto_backup_log');
                if (logRecord && logRecord.lastAutoDate === todayKey) {
                    localStorage.setItem('last_auto_backup_date', todayKey);
                    return;
                }
            }

            // Capa 3: comprobar en Google Drive si ya existe una copia de hoy desde las 20:30
            // (evita duplicados entre distintos navegadores, PWA o sesiones)
            const url = _getBackupScriptUrl();
            const remoteFiles = await _fetchRemoteBackupFiles(url);
            const existingEveningBackup = remoteFiles
                .map(f => _extractBackupDateTime(f))
                .find(info => info && info.dateKey === todayKey && (info.hours > 20 || (info.hours === 20 && info.minutes >= 30)));

            if (existingEveningBackup) {
                console.log("[Auto-Backup] Ya existe una copia en Drive de hoy desde las 20:30. Omitiendo subida automática.");
                await _markAutoBackupDoneForDate(todayKey, existingEveningBackup.timestamp);
                return;
            }

            console.log("[Auto-Backup] Primera entrada tras las 20:30: ejecutando única copia automática del día...");
            await performDriveBackup(true);
        } catch (err) {
            console.warn("[Auto-Backup] Comprobación omitida temporalmente:", err);
        } finally {
            _autoBackupInFlight = false;
        }
    };

    // Ejecutar inmediatamente al abrir la app
    checkAndRun();

    // Vigilante cada 15 minutos por si la app se queda abierta al llegar las 20:30
    setInterval(checkAndRun, 15 * 60 * 1000);
}

function injectManagementYearsModal() {
    if (document.getElementById('yearsModal')) return;
    const html = `
        <div id="yearsModal" class="modal-overlay">
            <div class="modal-content" style="border-radius: 22px; overflow: hidden; padding: 0; max-width: 420px; width: 92%; border: 1px solid #e2e8f0; box-shadow: 0 25px 50px -12px rgba(15, 23, 42, 0.25);">
                <div style="background: linear-gradient(135deg, #0284c7 0%, #0369a1 100%); padding: 16px 20px; display: flex; justify-content: space-between; align-items: center;">
                    <div style="display: flex; align-items: center; gap: 10px;">
                        <div style="width: 34px; height: 34px; border-radius: 10px; background: rgba(255,255,255,0.16); display: flex; align-items: center; justify-content: center; color: #ffffff;">
                            <span class="material-icons-round" style="font-size: 19px;">date_range</span>
                        </div>
                        <h2 style="font-size: 1.02rem; font-weight: 800; color: #ffffff; margin: 0;">Añadir Nuevo Año</h2>
                    </div>
                    <button style="background: rgba(255,255,255,0.15); border: 1px solid rgba(255,255,255,0.22); color: #ffffff; cursor: pointer; width: 34px; height: 34px; border-radius: 10px; display: flex; align-items: center; justify-content: center;" onclick="closeManagementYearsModal()">
                        <span class="material-icons-round" style="font-size: 20px;">close</span>
                    </button>
                </div>
                <div style="padding: 20px; background: #ffffff;">
                    <p style="font-size: 0.82rem; color: #64748b; margin: 0 0 14px; font-weight: 600; line-height: 1.45;">
                        Introduce el año que deseas habilitar en el sistema para el registro de pedidos y facturación.
                    </p>
                    <div class="sys-field-group" style="margin-bottom: 16px;">
                        <label class="sys-field-label" for="newYearInput">Año contable (YYYY)</label>
                        <input type="number" id="newYearInput" class="sys-input-control" style="font-size: 1rem;"
                               value="${new Date().getFullYear() + 1}" placeholder="Ej: 2027">
                    </div>
                    <div class="sys-actions-grid">
                        <button class="sys-btn-secondary" onclick="closeManagementYearsModal()">
                            <span class="material-icons-round">close</span>
                            <span>Cancelar</span>
                        </button>
                        <button class="sys-btn-primary" onclick="handleAddNewYear()">
                            <span class="material-icons-round">check</span>
                            <span>Habilitar Año</span>
                        </button>
                    </div>
                </div>
            </div>
        </div>
    `;
    document.body.insertAdjacentHTML('beforeend', html);
}

function openManagementYearsModal() {
    injectManagementYearsModal();
    const modal = document.getElementById('yearsModal');
    if (modal) {
        modal.classList.add('open');
        _sysSyncScroll();
        if (typeof window.initClearableInputs === 'function') {
            window.initClearableInputs(modal);
        }
    }
}

function closeManagementYearsModal() {
    const modal = document.getElementById('yearsModal');
    if (modal) {
        modal.classList.remove('open');
        _sysSyncScroll();
    }
}

async function handleAddNewYear() {
    try {
        const inputEl = document.getElementById('newYearInput');
        const year = parseInt(inputEl ? inputEl.value : '', 10);
        if (!year || year < 2000 || year > 2100) return alert("Año no válido");
        
        if (confirm(`¿Habilitar el año ${year} en el sistema?`)) {
            await dataManager.ensureYearExists(year);
            alert(`Año ${year} configurado con éxito.`);
            closeManagementYearsModal();
            renderAjustes();
        }
    } catch (e) {
        console.error("Error al añadir nuevo año:", e);
        alert("Error al habilitar el año: " + (e.message || e));
    }
}

function injectAnnualSummaryModal() {
    if (document.getElementById('annualSummaryModal')) return;
    const now = new Date();
    const defaultYear = now.getMonth() === 0 ? (now.getFullYear() - 1) : now.getFullYear();
    const html = `
        <div id="annualSummaryModal" class="modal-overlay" onclick="if(event.target && event.target.id === 'annualSummaryModal') closeAnnualSummaryModal()">
            <div class="modal-content" style="border-radius: 22px; overflow: hidden; padding: 0; max-width: 420px; width: 92%; border: 1px solid #e2e8f0; box-shadow: 0 25px 50px -12px rgba(15, 23, 42, 0.25);">
                <div style="background: linear-gradient(135deg, #0284c7 0%, #0369a1 100%); padding: 16px 20px; display: flex; justify-content: space-between; align-items: center;">
                    <div style="display: flex; align-items: center; gap: 10px;">
                        <div style="width: 34px; height: 34px; border-radius: 10px; background: rgba(255,255,255,0.16); display: flex; align-items: center; justify-content: center; color: #ffffff;">
                            <span class="material-icons-round" style="font-size: 19px;">summarize</span>
                        </div>
                        <h2 style="font-size: 1.02rem; font-weight: 800; color: #ffffff; margin: 0;">Resumen Anual a Drive</h2>
                    </div>
                    <button type="button" style="background: rgba(255,255,255,0.15); border: 1px solid rgba(255,255,255,0.22); color: #ffffff; cursor: pointer; min-width: 44px; min-height: 44px; border-radius: 10px; display: flex; align-items: center; justify-content: center;" onclick="closeAnnualSummaryModal()" aria-label="Cerrar">
                        <span class="material-icons-round" style="font-size: 20px;">close</span>
                    </button>
                </div>
                <div style="padding: 20px; background: var(--surface-card, #ffffff);">
                    <p style="font-size: 0.85rem; color: var(--text-muted, #64748b); margin: 0 0 14px; font-weight: 600; line-height: 1.45;">
                        ¿De qué año deseas generar el <strong>Informe Ejecutivo Anual en PDF</strong> (7 páginas A4: balance, salud de cartera, diagnóstico, trimestres, zonas, subidas/caídas/sin pedido y hoja de ruta con consejos para el año siguiente)?
                    </p>
                    <div class="sys-field-group" style="margin-bottom: 16px;">
                        <label class="sys-field-label" for="annualSummaryYearInput">Año del informe (YYYY)</label>
                        <input type="number" id="annualSummaryYearInput" inputmode="numeric" min="2000" max="2100" step="1"
                               class="sys-input-control" data-no-clear="true"
                               style="font-size: 1rem; min-height: 44px;"
                               value="${defaultYear}" placeholder="Ej: ${defaultYear}">
                    </div>
                    <div class="sys-actions-grid" style="margin-bottom: 8px;">
                        <button type="button" class="sys-btn-secondary" style="min-height: 44px;" onclick="downloadAnnualSummaryPdf()">
                            <span class="material-icons-round">download</span>
                            <span>Descargar PDF</span>
                        </button>
                        <button type="button" class="sys-btn-primary" style="min-height: 44px;" onclick="confirmGenerateAnnualSummary()">
                            <span class="material-icons-round">cloud_upload</span>
                            <span>Subir a Drive</span>
                        </button>
                    </div>
                    <button type="button" class="sys-btn-secondary" style="width: 100%; min-height: 42px;" onclick="closeAnnualSummaryModal()">
                        <span class="material-icons-round">close</span>
                        <span>Cancelar</span>
                    </button>
                </div>
            </div>
        </div>
    `;
    document.body.insertAdjacentHTML('beforeend', html);
}

function closeAnnualSummaryModal() {
    const modal = document.getElementById('annualSummaryModal');
    if (modal) {
        modal.classList.remove('open');
        _sysSyncScroll();
    }
}

async function handleGenerateAnnualSummary(btn = null) {
    injectAnnualSummaryModal();
    window._annualSummaryTriggerBtn = (btn && btn.tagName === 'BUTTON') ? btn : null;
    const now = new Date();
    const defaultYear = now.getMonth() === 0 ? (now.getFullYear() - 1) : now.getFullYear();
    const inputEl = document.getElementById('annualSummaryYearInput');
    if (inputEl) inputEl.value = String(defaultYear);

    const modal = document.getElementById('annualSummaryModal');
    if (modal) {
        modal.classList.add('open');
        _sysSyncScroll();
        setTimeout(() => {
            if (inputEl) {
                inputEl.focus();
                if (typeof inputEl.select === 'function') inputEl.select();
            }
        }, 50);
    }
}

async function confirmGenerateAnnualSummary() {
    const inputEl = document.getElementById('annualSummaryYearInput');
    const trimmedYear = String(inputEl ? inputEl.value : '').trim();
    if (!/^\d{4}$/.test(trimmedYear)) {
        alert("Año no válido. Introduce 4 dígitos (entre 2000 y 2100).");
        return;
    }
    const year = parseInt(trimmedYear, 10);
    if (!year || year < 2000 || year > 2100) {
        alert("Año no válido. Debe estar entre 2000 y 2100.");
        return;
    }

    closeAnnualSummaryModal();

    const safeBtn = (window._annualSummaryTriggerBtn && window._annualSummaryTriggerBtn.tagName === 'BUTTON')
        ? window._annualSummaryTriggerBtn
        : null;
    const orig = safeBtn ? safeBtn.innerHTML : '';
    if (safeBtn) {
        safeBtn.innerHTML = '<span class="material-icons-round animate-spin">sync</span> Generando...';
        safeBtn.disabled = true;
    }

    const now = new Date();
    try {
        const res = await dataManager.generateAnnualSummaryToDrive(year);
        if (res && res.success) {
            if (dataManager && dataManager.db && year < now.getFullYear()) {
                await dataManager.db.put('config', {
                    key: `annual_summary_done_${year}`,
                    done: true,
                    filename: res.filename,
                    year,
                    timestamp: now.toISOString()
                });
            }
            alert(`Resumen anual (${res.filename}) guardado con éxito en Google Drive.`);
        } else {
            alert("Error al generar el resumen anual: " + ((res && res.message) || "Fallo desconocido."));
        }
    } catch (e) {
        alert("Error de conexión: " + (e.message || e));
    } finally {
        if (safeBtn) {
            safeBtn.innerHTML = orig;
            safeBtn.disabled = false;
        }
    }
}

// Globales
window.renderAjustes = renderAjustes;
window.initiateDriveBackup = initiateDriveBackup;
window.performDriveBackup = performDriveBackup;
window.startBackupScheduler = startBackupScheduler;
window.openBackupsModal = openBackupsModal;
window.handleExcelExport = handleExcelExport;
window.handleExcelDriveExport = handleExcelDriveExport;
window.handleExcelImport = handleExcelImport;
window.updateScriptUrl = updateScriptUrl;
window.updateScriptToken = updateScriptToken;
window.checkConnectionStatus = checkConnectionStatus;
window.testConnection = testConnection;
window.openManagementYearsModal = openManagementYearsModal;
window.closeManagementYearsModal = closeManagementYearsModal;
window.handleAddNewYear = handleAddNewYear;
async function downloadAnnualSummaryPdf() {
    const inputEl = document.getElementById('annualSummaryYearInput');
    const trimmedYear = String(inputEl ? inputEl.value : '').trim();
    if (!/^\d{4}$/.test(trimmedYear)) {
        alert("Año no válido. Introduce 4 dígitos (entre 2000 y 2100).");
        return;
    }
    const year = parseInt(trimmedYear, 10);
    if (!year || year < 2000 || year > 2100) {
        alert("Año no válido. Debe estar entre 2000 y 2100.");
        return;
    }
    closeAnnualSummaryModal();
    try {
        if (typeof window.downloadAnnualReportPdf !== 'function') {
            alert("El generador de PDF no está disponible todavía.");
            return;
        }
        const res = await window.downloadAnnualReportPdf(year);
        if (res && res.success) {
            alert(`Informe PDF (${res.filename}) descargado correctamente.`);
        }
    } catch (e) {
        alert("Error al generar el PDF: " + (e.message || e));
    }
}

window.downloadAnnualSummaryPdf = downloadAnnualSummaryPdf;
window.handleGenerateAnnualSummary = handleGenerateAnnualSummary;
window.closeAnnualSummaryModal = closeAnnualSummaryModal;
window.confirmGenerateAnnualSummary = confirmGenerateAnnualSummary;
window.closeBackupsModal = closeBackupsModal;

// Iniciar se gestiona desde main.js






window.toggleBulkDeleteBtn = function() {
    const checkboxes = document.querySelectorAll('.backup-checkbox:checked');
    const btn = document.getElementById('btnBulkDelete');
    const countSpan = document.getElementById('bulkDeleteCount');
    if (checkboxes.length > 0) {
        btn.style.display = 'inline-flex';
        countSpan.innerText = 'Borrar (' + checkboxes.length + ')';
    } else {
        btn.style.display = 'none';
    }
};

window.handleDeleteMultipleRemoteFiles = async function() {
    const checkboxes = Array.from(document.querySelectorAll('.backup-checkbox:checked'));
    if (checkboxes.length === 0) return;
    if (!confirm(`¿Seguro que quieres eliminar definitivamente ${checkboxes.length} copias de Google Drive?`)) return;

    const container = document.getElementById('backupsListContainer');
    let failedCount = 0;

    try {
        const url = _getBackupScriptUrl();
        if (container) {
            container.innerHTML = `<div style="text-align:center; padding: 4rem 0; color: #ef4444; font-weight: 700;">Eliminando ${checkboxes.length} copias...</div>`;
        }

        for (let i = 0; i < checkboxes.length; i++) {
            const fileId = checkboxes[i].dataset.fileId || checkboxes[i].value;
            const deleteUrl = _buildAppsScriptUrl(url, { action: 'delete', id: fileId });
            try {
                const response = await _fetchWithTimeout(deleteUrl, {}, 15000);
                if (!response.ok) {
                    failedCount++;
                    continue;
                }
                const text = await response.text();
                let result = null;
                try {
                    result = JSON.parse(text);
                } catch (jsonErr) {
                    failedCount++;
                    continue;
                }
                if (!(result && (result.status === 'success' || result.success))) {
                    failedCount++;
                }
            } catch (fileErr) {
                console.warn(`Error al eliminar copia ${fileId}:`, fileErr);
                failedCount++;
            }
        }

        if (failedCount > 0) {
            alert(`Se completó el proceso con ${failedCount} ${failedCount === 1 ? 'error' : 'errores'} al eliminar copias.`);
        }
    } catch (e) {
        alert("Error al eliminar múltiples copias: " + e.message);
    } finally {
        if (container) {
            container.innerHTML = `<div style="text-align:center; padding: 4rem 0; color: #64748b; font-weight: 700;">Actualizando lista...</div>`;
        }
        await new Promise(resolve => setTimeout(resolve, 900));
        const modal = document.getElementById('backupsModal');
        if (modal && modal.classList.contains('open')) {
            await openBackupsModal();
        }
    }
};

