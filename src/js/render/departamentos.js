/**
 * Lógica de Directorio de Departamentos — Diseño Unificado Móvil
 */

function escapeDeptHtml(str) {
    if (typeof window.escapeHtml === 'function') return window.escapeHtml(str);
    return String(str ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

function _normDeptSearch(str) {
    if (typeof window.normalizeTextKey === 'function') return window.normalizeTextKey(str);
    return String(str || '')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
        .replace(/\s+/g, ' ')
        .trim();
}

function getDeptVisualTheme(dept) {
    const text = `${dept?.name || ''} ${dept?.functions || ''}`.toLowerCase();
    if (text.includes('pedido') || text.includes('factur')) {
        return { icon: 'receipt_long', bg: '#e0f2fe', color: '#0284c7', accent: '#0284c7' };
    }
    if (text.includes('transport') || text.includes('agencia') || text.includes('recogida')) {
        return { icon: 'local_shipping', bg: '#eef2ff', color: '#4f46e5', accent: '#4f46e5' };
    }
    if (text.includes('rotura') || text.includes('inciden') || text.includes('moros')) {
        return { icon: 'report_problem', bg: '#fef3c7', color: '#d97706', accent: '#d97706' };
    }
    if (text.includes('contab') || text.includes('vto') || text.includes('banc')) {
        return { icon: 'account_balance', bg: '#dcfce7', color: '#15803d', accent: '#16a34a' };
    }
    if (text.includes('gesti') || text.includes('ingreso') || text.includes('baja')) {
        return { icon: 'manage_accounts', bg: '#f3e8ff', color: '#7c3aed', accent: '#7c3aed' };
    }
    if (text.includes('internacional') || text.includes('compra') || text.includes('import')) {
        return { icon: 'public', bg: '#ccfbf1', color: '#0f766e', accent: '#0d9488' };
    }
    if (text.includes('catálogo') || text.includes('catalogo') || text.includes('muestra')) {
        return { icon: 'menu_book', bg: '#fce7f3', color: '#be185d', accent: '#db2777' };
    }
    if (text.includes('tampo') || text.includes('serigraf') || text.includes('grab')) {
        return { icon: 'brush', bg: '#cffafe', color: '#0e7490', accent: '#0891b2' };
    }
    return { icon: 'business_center', bg: '#f1f5f9', color: '#334155', accent: '#009ee3' };
}

function _syncDeptBodyScroll() {
    if (typeof window.syncModalBodyScroll === 'function') {
        window.syncModalBodyScroll();
        return;
    }
    const hasOpen = Boolean(document.querySelector('.modal-overlay.open, #navMenu.open'));
    document.body.classList.toggle('no-scroll', hasOpen);
    if (!hasOpen) document.body.style.overflow = '';
}

function _extractDeptPrimaryPhone(raw) {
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

function parseDeptFunctionsList(raw) {
    const text = String(raw || '').trim();
    if (!text) return [];
    const result = [];
    const lines = text.split(/\r?\n|\s*[|>•]\s*/);
    lines.forEach(line => {
        const stripped = line.replace(/^\s*-\s+/, '').trim();
        if (!stripped) return;
        // Dividir por " - " solo cuando no sea un rango horario/numérico (ej. "9 - 14" o "9:00 - 14:00")
        const parts = [];
        let start = 0;
        const re = /\s+-\s+/g;
        let m;
        while ((m = re.exec(stripped)) !== null) {
            const before = stripped.slice(0, m.index).trimEnd();
            const after = stripped.slice(m.index + m[0].length).trimStart();
            const isRange = /\d$/.test(before) && /^\d/.test(after);
            if (!isRange) {
                parts.push(stripped.slice(start, m.index));
                start = m.index + m[0].length;
            }
        }
        parts.push(stripped.slice(start));
        parts.forEach(p => {
            const item = p.trim();
            if (item.length > 0 && item !== '...' && item !== '…') {
                result.push(item);
            }
        });
    });
    return result;
}

function splitDeptDisplayTitle(rawName, contactName = '') {
    const clean = String(rawName || '').trim();
    const contact = _normDeptSearch(contactName);
    const idx = clean.indexOf(' - ');
    if (contact && idx > 0 && idx < clean.length - 3) {
        const prefix = _normDeptSearch(clean.slice(0, idx));
        if (prefix && (prefix === contact || prefix.startsWith(contact) || contact.startsWith(prefix))) {
            return clean.slice(idx + 3).trim();
        }
    }
    return clean;
}

function formatDeptPhoneDisplay(raw) {
    const digits = String(raw || '').replace(/[^0-9+]/g, '');
    if (digits.length === 9 && !digits.startsWith('+')) {
        return `${digits.slice(0, 3)} ${digits.slice(3, 6)} ${digits.slice(6)}`;
    }
    return String(raw || '').trim();
}

async function copyDeptField(text, label, el) {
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
            el.classList.add('is-copied');
            setTimeout(() => el.classList.remove('is-copied'), 900);
        }
    } catch (e) {
        console.warn('No se pudo copiar:', e);
    }
}

async function renderDepartamentos(isBack = false) {
    if (typeof updateHistoryState === 'function') updateHistoryState('departamentos', isBack);
    const app = document.getElementById('app');
    const headerHtml = getCommonHeaderHtml('Departamentos', {
        showBack: true,
        extraAction: `
            <button type="button" class="btn-header-pill" onclick="openDeptModal()">
                <span class="material-icons-round">add</span>
                <span>Nuevo</span>
            </button>
        `
    });

    const depts = await dataManager.getDepartamentos();
    let contentHtml = '<main class="dept-view-main view-enter">';

    if (!depts || depts.length === 0) {
        contentHtml += `
            <div class="dept-empty-state">
                <div class="dept-empty-icon">
                    <span class="material-icons-round">contact_mail</span>
                </div>
                <h3 class="dept-empty-title">Directorio vacío</h3>
                <p class="dept-empty-sub">Añade los departamentos y personas de contacto para tener sus teléfonos, WhatsApp, correos y funciones siempre a mano.</p>
                <button type="button" class="dept-empty-btn" onclick="openDeptModal()">
                    <span class="material-icons-round">add</span>
                    <span>Añadir Departamento</span>
                </button>
            </div>
        `;
    } else {
        contentHtml += `
            <div class="pro-search-bar dept-search-bar">
                <span class="material-icons-round pro-search-icon">search</span>
                <input type="text" id="deptSearchInput" class="pro-search-input"
                       placeholder="Buscar área, persona o gestión (ej: roturas, vtos)..."
                       oninput="filterDepartamentos()"
                       onkeydown="if(event.key==='Enter') this.blur()">
                <div class="pro-search-actions">
                    <button type="button" id="clearDeptSearchBtn" class="pro-search-clear-btn"
                            style="display: none;"
                            onclick="clearDeptSearch()"
                            title="Borrar búsqueda">
                        <span class="material-icons-round">close</span>
                    </button>
                    <button type="button" class="pro-search-mic-btn"
                            onclick="window.toggleVoiceDictation('deptSearchInput', this)"
                            title="Buscar por voz">
                        <span class="material-icons-round">mic</span>
                    </button>
                </div>
            </div>

            <div class="dept-summary-bar">
                <span id="deptCountLabel" class="dept-summary-count">${depts.length} ${depts.length === 1 ? 'departamento' : 'departamentos'}</span>
                <span class="dept-summary-hint">Toca una tarjeta para ver Mail y funciones</span>
            </div>

            <div id="deptListContainer" class="dept-container">
        `;

        depts.forEach(dept => {
            const theme = getDeptVisualTheme(dept);
            const displayArea = splitDeptDisplayTitle(dept.name, dept.contactName) || dept.name || 'Departamento';
            const contactName = String(dept.contactName || '').trim() || 'Sin asignar';
            const fnItems = parseDeptFunctionsList(dept.functions);
            const fnPreview = fnItems.length > 0 ? fnItems.join(' · ') : (dept.functions || 'Sin funciones especificadas');

            const cleanPhone = _extractDeptPrimaryPhone(dept.phone);
            const hasPhone = /\d{6,}/.test(cleanPhone.replace(/\D/g, ''));
            const cleanWa = _extractDeptPrimaryPhone(dept.whatsapp || dept.phone).replace(/\D/g, '');
            const hasWa = /\d{6,}/.test(cleanWa);
            const searchKey = escapeDeptHtml(_normDeptSearch(`${dept.name || ''} ${displayArea} ${contactName} ${dept.functions || ''}`));
            const safeIdAttr = escapeDeptHtml(dept.id);

            contentHtml += `
                <div class="dept-card"
                     role="button"
                     tabindex="0"
                     style="--dept-accent: ${theme.accent};"
                     data-search="${searchKey}"
                     data-dept-id="${safeIdAttr}"
                     onclick="openDeptDetailModal(this.dataset.deptId)"
                     onkeydown="if(event.key==='Enter'||event.key===' '){event.preventDefault();openDeptDetailModal(this.dataset.deptId);}">
                    <div class="dept-card-icon" style="background: ${theme.bg}; color: ${theme.color};">
                        <span class="material-icons-round">${theme.icon}</span>
                    </div>

                    <div class="dept-card-body">
                        <div class="dept-card-head">
                            <h3 class="dept-card-title">${escapeDeptHtml(displayArea)}</h3>
                            <span class="dept-card-person">${escapeDeptHtml(contactName)}</span>
                        </div>
                        <p class="dept-card-preview">${escapeDeptHtml(fnPreview)}</p>
                    </div>

                    <div class="dept-card-actions">
                        ${window.renderCorpActionBtn({
                            type: 'phone',
                            onclick: hasPhone ? `window.location.href=${JSON.stringify('tel:' + cleanPhone)}` : '',
                            label: 'Llamar',
                            title: hasPhone ? `Llamar a ${contactName}` : 'Sin teléfono',
                            disabled: !hasPhone,
                            compact: true,
                            stopPropagation: true
                        })}
                        ${window.renderCorpActionBtn({
                            type: 'whatsapp',
                            onclick: hasWa ? `window.openAppWhatsApp(${JSON.stringify(cleanWa)})` : '',
                            label: 'Whatsapp',
                            title: hasWa ? `Whatsapp a ${contactName}` : 'Sin WhatsApp',
                            disabled: !hasWa,
                            compact: true,
                            stopPropagation: true
                        })}
                    </div>
                </div>
            `;
        });

        contentHtml += `
            </div>
            <div id="deptNoMatchMsg" class="dept-no-match" style="display: none;">
                No hay departamentos que coincidan con tu búsqueda
            </div>
        `;
    }

    injectDeptModals();

    contentHtml += '</main>';
    contentHtml += renderBottomNav(null);
    app.innerHTML = headerHtml + contentHtml;
    if (window.restoreScroll) window.restoreScroll();
}

function filterDepartamentos() {
    const input = document.getElementById('deptSearchInput');
    const clearBtn = document.getElementById('clearDeptSearchBtn');
    const countLabel = document.getElementById('deptCountLabel');
    const noMatch = document.getElementById('deptNoMatchMsg');
    if (!input) return;

    const query = _normDeptSearch(input.value);
    if (clearBtn) clearBtn.style.display = query ? 'inline-flex' : 'none';

    const cards = document.querySelectorAll('#deptListContainer .dept-card');
    let visible = 0;
    cards.forEach(card => {
        const hay = _normDeptSearch(card.getAttribute('data-search') || '');
        const match = !query || hay.includes(query);
        card.style.display = match ? '' : 'none';
        if (match) visible++;
    });

    if (countLabel) {
        countLabel.textContent = `${visible} ${visible === 1 ? 'departamento' : 'departamentos'}`;
    }
    if (noMatch) {
        noMatch.style.display = visible === 0 && cards.length > 0 ? 'block' : 'none';
    }
}

function clearDeptSearch() {
    const input = document.getElementById('deptSearchInput');
    if (!input) return;
    input.value = '';
    filterDepartamentos();
    input.focus();
}

function injectDeptModals() {
    if (document.getElementById('newDeptModal')) return;

    const html = `
    <div id="newDeptModal" class="modal-overlay" onclick="if(event.target.id==='newDeptModal') closeDeptModal()">
        <div class="modal-content dept-form-modal-content">
            <div class="dept-modal-header">
                <div class="dept-modal-header-info">
                    <div class="dept-modal-header-badge">
                        <span class="material-icons-round">business_center</span>
                    </div>
                    <div>
                        <h2 id="deptFormModalTitle" class="dept-modal-title">Nuevo Departamento</h2>
                        <p class="dept-modal-sub">Contacto interno y responsabilidades</p>
                    </div>
                </div>
                <button type="button" class="dept-modal-close" onclick="closeDeptModal()" aria-label="Cerrar">
                    <span class="material-icons-round">close</span>
                </button>
            </div>

            <form id="newDeptForm" class="dept-form-body" onsubmit="event.preventDefault(); saveNewDepartment();">
                <input type="hidden" id="deptId">
                <input type="hidden" id="deptCreatedAt">

                <div class="dept-form-group">
                    <label class="dept-form-label" for="deptName">Nombre del Departamento *</label>
                    <input type="text" id="deptName" class="dept-form-input" required placeholder="Ej: Pedidos, Transporte, Roturas...">
                </div>

                <div class="dept-form-group">
                    <label class="dept-form-label" for="deptContactName">Persona de Contacto</label>
                    <input type="text" id="deptContactName" class="dept-form-input" placeholder="Ej: Joaquín, Susana...">
                </div>

                <div class="dept-form-row-2">
                    <div class="dept-form-group">
                        <label class="dept-form-label" for="deptPhone">Teléfono</label>
                        <input type="tel" id="deptPhone" class="dept-form-input" placeholder="600 000 000">
                    </div>
                    <div class="dept-form-group">
                        <label class="dept-form-label" for="deptWhatsapp">WhatsApp</label>
                        <input type="tel" id="deptWhatsapp" class="dept-form-input" placeholder="600 000 000">
                    </div>
                </div>

                <div class="dept-form-group">
                    <label class="dept-form-label" for="deptMail">Correo Electrónico</label>
                    <input type="email" id="deptMail" class="dept-form-input" placeholder="departamento@empresa.com">
                </div>

                <div class="dept-form-group">
                    <label class="dept-form-label" for="deptFunctions">Funciones y Gestiones</label>
                    <textarea id="deptFunctions" class="dept-form-input dept-form-textarea" rows="3"
                              placeholder="Separa cada función con guiones o saltos de línea..."></textarea>
                </div>

                <div class="dept-form-footer">
                    <button type="button" class="dept-btn-cancel" onclick="closeDeptModal()">Cancelar</button>
                    <button type="submit" class="dept-btn-save">
                        <span class="material-icons-round">check</span>
                        <span>Guardar</span>
                    </button>
                </div>
            </form>
        </div>
    </div>

    <div id="deptDetailModal" class="modal-overlay" onclick="if(event.target.id==='deptDetailModal') closeDeptDetailModal()">
        <div class="modal-content dept-detail-modal-content">
            <div id="detailContent" class="dept-detail-shell"></div>
        </div>
    </div>
    `;
    document.body.insertAdjacentHTML('beforeend', html);
}

async function openDeptDetailModal(id) {
    const depts = await dataManager.getDepartamentos();
    const dept = depts.find(d => String(d.id) === String(id));
    if (!dept) return;

    const content = document.getElementById('detailContent');
    if (!content) return;

    const theme = getDeptVisualTheme(dept);
    const displayArea = splitDeptDisplayTitle(dept.name, dept.contactName) || dept.name || 'Departamento';
    const contactName = String(dept.contactName || '').trim() || 'Responsable no asignado';

    const rawPhone = String(dept.phone || '').trim();
    const cleanPhone = _extractDeptPrimaryPhone(rawPhone);
    const hasPhone = /\d{6,}/.test(cleanPhone.replace(/\D/g, ''));
    const rawWa = String(dept.whatsapp || dept.phone || '').trim();
    const cleanWa = _extractDeptPrimaryPhone(rawWa).replace(/\D/g, '');
    const hasWa = /\d{6,}/.test(cleanWa);
    const cleanMail = String(dept.mail || '').trim();
    const safeIdAttr = escapeDeptHtml(dept.id);

    const fnItems = parseDeptFunctionsList(dept.functions);

    content.innerHTML = `
        <div class="dept-modal-header">
            <div class="dept-modal-header-info">
                <div class="dept-modal-header-badge">
                    <span class="material-icons-round">${theme.icon}</span>
                </div>
                <div class="dept-modal-header-text">
                    <h2 class="dept-modal-title">${escapeDeptHtml(displayArea)}</h2>
                    <div class="dept-modal-person">${escapeDeptHtml(contactName)}</div>
                    <div class="dept-modal-person-sub">Persona de contacto</div>
                </div>
            </div>
            <button type="button" class="dept-modal-close" onclick="closeDeptDetailModal()" aria-label="Cerrar ficha">
                <span class="material-icons-round">close</span>
            </button>
        </div>

        <div class="dept-detail-body">
            <div class="dept-channels-card">
                <div class="dept-channel-row">
                    <div class="dept-channel-main">
                        <span class="dept-channel-label">Teléfono</span>
                        ${rawPhone
                            ? `<button type="button" class="dept-channel-value dept-copyable" data-copy-value="${escapeDeptHtml(rawPhone)}" data-copy-label="Teléfono" onclick="copyDeptField(this.dataset.copyValue, this.dataset.copyLabel, this)" title="Pulsa para copiar">
                                   <span>${escapeDeptHtml(formatDeptPhoneDisplay(rawPhone))}</span>
                                   <span class="material-icons-round dept-copy-mini">content_copy</span>
                               </button>`
                            : `<span class="dept-channel-value dept-muted">Sin teléfono</span>`}
                    </div>
                    <div class="dept-channel-action">
                        ${window.renderCorpActionBtn({
                            type: 'phone',
                            onclick: hasPhone ? `window.location.href=${JSON.stringify('tel:' + cleanPhone)}` : '',
                            label: 'Llamar',
                            title: hasPhone ? `Llamar a ${rawPhone}` : 'Sin teléfono',
                            disabled: !hasPhone,
                            compact: true
                        })}
                    </div>
                </div>

                <div class="dept-channel-row">
                    <div class="dept-channel-main">
                        <span class="dept-channel-label">WhatsApp</span>
                        ${rawWa
                            ? `<button type="button" class="dept-channel-value dept-copyable" data-copy-value="${escapeDeptHtml(rawWa)}" data-copy-label="WhatsApp" onclick="copyDeptField(this.dataset.copyValue, this.dataset.copyLabel, this)" title="Pulsa para copiar">
                                   <span>${escapeDeptHtml(formatDeptPhoneDisplay(rawWa))}</span>
                                   <span class="material-icons-round dept-copy-mini">content_copy</span>
                               </button>`
                            : `<span class="dept-channel-value dept-muted">Sin WhatsApp</span>`}
                    </div>
                    <div class="dept-channel-action">
                        ${window.renderCorpActionBtn({
                            type: 'whatsapp',
                            onclick: hasWa ? `window.openAppWhatsApp(${JSON.stringify(cleanWa)})` : '',
                            label: 'Whatsapp',
                            title: hasWa ? `Whatsapp a ${rawWa}` : 'Sin WhatsApp',
                            disabled: !hasWa,
                            compact: true
                        })}
                    </div>
                </div>

                <div class="dept-channel-row">
                    <div class="dept-channel-main">
                        <span class="dept-channel-label">Correo electrónico</span>
                        ${cleanMail
                            ? `<button type="button" class="dept-channel-value dept-channel-email dept-copyable" data-copy-value="${escapeDeptHtml(cleanMail)}" data-copy-label="Correo" onclick="copyDeptField(this.dataset.copyValue, this.dataset.copyLabel, this)" title="Pulsa para copiar">
                                   <span>${escapeDeptHtml(cleanMail)}</span>
                                   <span class="material-icons-round dept-copy-mini">content_copy</span>
                               </button>`
                            : `<span class="dept-channel-value dept-muted">Sin correo</span>`}
                    </div>
                    <div class="dept-channel-action">
                        ${window.renderCorpActionBtn({
                            type: 'mail',
                            onclick: cleanMail ? `window.openAppEmail(${JSON.stringify(cleanMail)})` : '',
                            label: 'Mail',
                            title: cleanMail ? `Enviar correo a ${cleanMail}` : 'Sin correo',
                            disabled: !cleanMail,
                            compact: true
                        })}
                    </div>
                </div>
            </div>

            <div class="dept-functions-card">
                <div class="dept-section-head">
                    <div class="dept-section-title">
                        <span class="material-icons-round">assignment</span>
                        <span>Funciones y gestiones</span>
                    </div>
                    ${fnItems.length > 0 ? `<span class="dept-section-count">${fnItems.length}</span>` : ''}
                </div>
                ${fnItems.length > 0 ? `
                    <ul class="dept-fn-list">
                        ${fnItems.map(item => `
                            <li class="dept-fn-item">
                                <span class="material-icons-round">check_circle</span>
                                <span>${escapeDeptHtml(item)}</span>
                            </li>
                        `).join('')}
                    </ul>
                ` : `
                    <p class="dept-functions-empty">${escapeDeptHtml(dept.functions || 'Sin descripción detallada de funciones.')}</p>
                `}
            </div>
        </div>

        <div class="dept-detail-footer-bar">
            <button type="button" class="dept-footer-btn dept-footer-delete" data-dept-id="${safeIdAttr}" onclick="handleDeleteDept(this.dataset.deptId)">Borrar</button>
            <button type="button" class="dept-footer-btn dept-footer-edit" data-dept-id="${safeIdAttr}" onclick="openDeptModal(this.dataset.deptId)">Editar</button>
            <button type="button" class="dept-footer-btn dept-footer-close" onclick="closeDeptDetailModal()">Cerrar</button>
        </div>
    `;

    document.getElementById('deptDetailModal').classList.add('open');
    _syncDeptBodyScroll();
}

async function openDeptModal(id = null) {
    injectDeptModals();
    const modal = document.getElementById('newDeptModal');
    const form = document.getElementById('newDeptForm');
    const saveBtn = form ? form.querySelector('.dept-btn-save') : null;
    const titleEl = document.getElementById('deptFormModalTitle');

    if (saveBtn) saveBtn.disabled = true;

    try {
        let data = null;
        if (id) {
            const depts = await dataManager.getDepartamentos();
            data = depts.find(d => String(d.id) === String(id)) || null;
            if (!data) {
                alert('Departamento no encontrado.');
                return;
            }
            closeDeptDetailModal();
        }

        if (form) form.reset();
        document.getElementById('deptId').value = data ? data.id : '';
        document.getElementById('deptCreatedAt').value = data ? (data.createdAt || '') : '';
        if (titleEl) titleEl.textContent = data ? 'Editar Departamento' : 'Nuevo Departamento';

        if (data) {
            document.getElementById('deptName').value = data.name || '';
            document.getElementById('deptContactName').value = data.contactName || '';
            document.getElementById('deptFunctions').value = data.functions || '';
            document.getElementById('deptPhone').value = data.phone || '';
            document.getElementById('deptWhatsapp').value = data.whatsapp || '';
            document.getElementById('deptMail').value = data.mail || '';
        }

        if (modal) {
            modal.classList.add('open');
            _syncDeptBodyScroll();
        }
    } catch (e) {
        console.error('Error abriendo modal departamento:', e);
        alert('No se pudo cargar el departamento: ' + (e && e.message ? e.message : e));
    } finally {
        if (saveBtn) saveBtn.disabled = false;
    }
}

async function saveNewDepartment() {
    const form = document.getElementById('newDeptForm');
    const saveBtn = form ? form.querySelector('.dept-btn-save') : null;
    if (saveBtn && saveBtn.disabled) return;

    const name = document.getElementById('deptName').value.trim();
    if (!name) {
        alert('El nombre del departamento es obligatorio.');
        const nameEl = document.getElementById('deptName');
        if (nameEl) nameEl.focus();
        return;
    }

    const id = document.getElementById('deptId').value;
    const existingCreatedAt = document.getElementById('deptCreatedAt').value;
    const nowIso = new Date().toISOString();
    const data = {
        id: id || undefined,
        name,
        contactName: document.getElementById('deptContactName').value.trim(),
        functions: document.getElementById('deptFunctions').value.trim(),
        phone: document.getElementById('deptPhone').value.trim(),
        whatsapp: document.getElementById('deptWhatsapp').value.trim(),
        mail: document.getElementById('deptMail').value.trim(),
        createdAt: existingCreatedAt || nowIso,
        updatedAt: nowIso
    };

    const prevHtml = saveBtn ? saveBtn.innerHTML : '';
    if (saveBtn) {
        saveBtn.disabled = true;
        saveBtn.innerHTML = '<span class="material-icons-round animate-spin">sync</span><span>Guardando...</span>';
    }
    try {
        await dataManager.saveDepartamento(data);
        closeDeptModal();
        closeDeptDetailModal();
        await renderDepartamentos(true);
    } catch (e) {
        console.error('Error guardando departamento:', e);
        alert('No se pudo guardar el departamento: ' + (e && e.message ? e.message : e));
    } finally {
        if (saveBtn) {
            saveBtn.disabled = false;
            saveBtn.innerHTML = prevHtml;
        }
    }
}

async function handleDeleteDept(id) {
    const delBtn = document.querySelector('#deptDetailModal .dept-footer-delete');
    if (delBtn && delBtn.disabled) return;
    if (!confirm('¿Deseas eliminar este departamento?')) return;
    if (delBtn) delBtn.disabled = true;
    try {
        await dataManager.deleteDepartamento(id);
        closeDeptDetailModal();
        await renderDepartamentos(true);
    } catch (e) {
        console.error('Error eliminando departamento:', e);
        alert('No se pudo eliminar el departamento: ' + (e && e.message ? e.message : e));
    } finally {
        if (delBtn) delBtn.disabled = false;
    }
}

function closeDeptModal() {
    const el = document.getElementById('newDeptModal');
    if (el) el.classList.remove('open');
    _syncDeptBodyScroll();
}

function closeDeptDetailModal() {
    const el = document.getElementById('deptDetailModal');
    if (el) el.classList.remove('open');
    _syncDeptBodyScroll();
}

// Globales
window.renderDepartamentos = renderDepartamentos;
window.filterDepartamentos = filterDepartamentos;
window.clearDeptSearch = clearDeptSearch;
window.copyDeptField = copyDeptField;
window.openDeptDetailModal = openDeptDetailModal;
window.closeDeptDetailModal = closeDeptDetailModal;
window.openDeptModal = openDeptModal;
window.closeDeptModal = closeDeptModal;
window.saveNewDepartment = saveNewDepartment;
window.handleDeleteDept = handleDeleteDept;
