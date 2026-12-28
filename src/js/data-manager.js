/**
 * Extrae de forma segura el año de una fecha (soporta YYYY-MM-DD, DD/MM/YYYY, ISO completo)
 * Evitando dependencias de zona horaria del constructor de Date en ciertos formatos.
 */
/**
 * Normaliza un texto para comparaciones tolerantes (sin tildes, minúsculas y sin espacios dobles o extremos)
 */
function normalizeTextKey(str) {
    if (!str) return '';
    return String(str)
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
        .replace(/\s+/g, ' ')
        .trim();
}

window.normalizeTextKey = normalizeTextKey;

function isPlaceholderClient(clientOrName) {
    if (!clientOrName) return false;
    const rawName = typeof clientOrName === 'object'
        ? (clientOrName.name || clientOrName.shop || clientOrName['Cliente'] || '')
        : String(clientOrName);
    const n = normalizeTextKey(rawName);
    if (!n) return false;
    return n.startsWith('cliente error') || n.includes('error lolo');
}
window.isPlaceholderClient = isPlaceholderClient;

/**
 * Normaliza la comunidad/región de un posible cliente a uno de los valores canónicos:
 * 'ASTURIAS' | 'CANTABRIA' | 'LEON' | 'GALICIA' (por defecto 'ASTURIAS').
 */
function normalizeProspectRegion(province, location, explicitRegion) {
    const matchRegion = (raw) => {
        const key = normalizeTextKey(raw);
        if (!key) return null;
        if (key === 'asturias' || key.includes('asturias')) return 'ASTURIAS';
        if (key === 'cantabria' || key.includes('cantabria')) return 'CANTABRIA';
        if (key === 'leon' || key.includes('leon') || key.includes('palencia') || key.includes('zamora') || key.includes('bierzo') || key.includes('castilla y leon')) return 'LEON';
        if (key === 'galicia' || key.includes('galicia') || key.includes('coruna') || key.includes('lugo') || key.includes('ourense') || key.includes('orense') || key.includes('pontevedra')) return 'GALICIA';
        return null;
    };

    const fromExplicit = matchRegion(explicitRegion);
    if (fromExplicit) return fromExplicit;

    const fromProvince = matchRegion(province);
    if (fromProvince) return fromProvince;

    const locKey = normalizeTextKey(location);
    if (locKey) {
        if (/(oviedo|gijon|aviles|mieres|langreo|siero|llanes|ribadesella|luarca|navia|tineo|villaviciosa|grado|pravia|laviana|cangas de onis|cangas del narcea|asturias)/.test(locKey)) {
            return 'ASTURIAS';
        }
        if (/(santander|torrelavega|castro urdiales|camargo|laredo|santona|suances|reinosa|cabezon de la sal|san vicente de la barquera|potes|cantabria)/.test(locKey)) {
            return 'CANTABRIA';
        }
        if (/(leon|ponferrada|astorga|bembibre|la baneza|san andres del rabanedo|villaquilambre|palencia|zamora)/.test(locKey)) {
            return 'LEON';
        }
        if (/(coruna|lugo|ourense|orense|pontevedra|vigo|santiago|ferrol|ribadeo|monforte|viveiro|foz|vilagarcia|cangas do morrazo|galicia)/.test(locKey)) {
            return 'GALICIA';
        }
    }

    return 'ASTURIAS';
}

window.normalizeProspectRegion = normalizeProspectRegion;

const PROSPECTS_FILENAME = 'Posibles_Clientes.json';
const PROSPECTS_VALID_STATUSES = ['nuevo', 'visitado', 'interesado', 'descartado'];
const PROSPECTS_SYNC_META_KEY = 'prospects_sync_meta';

function getYearFromDate(dateStr) {
    if (!dateStr) return null;
    const cleanDate = String(dateStr).trim();
    if (cleanDate.includes('-')) {
        const parts = cleanDate.split('-');
        if (parts[0].length === 4) {
            const y = parseInt(parts[0], 10);
            return Number.isNaN(y) ? null : y;
        }
        if (parts[2] && parts[2].substring(0, 4).length === 4) {
            const y = parseInt(parts[2].substring(0, 4), 10);
            return Number.isNaN(y) ? null : y;
        }
    }
    if (cleanDate.includes('/')) {
        const parts = cleanDate.split('/');
        if (parts[2] && parts[2].substring(0, 4).length === 4) {
            const y = parseInt(parts[2].substring(0, 4), 10);
            return Number.isNaN(y) ? null : y;
        }
    }
    const d = new Date(cleanDate);
    return isNaN(d.getTime()) ? null : d.getFullYear();
}

/**
 * Extrae de forma segura el mes (0-11) de una fecha
 */
function getMonthFromDate(dateStr) {
    if (!dateStr) return null;
    const cleanDate = String(dateStr).trim();
    if (cleanDate.includes('-')) {
        const parts = cleanDate.split('-');
        const m = parseInt(parts[1], 10) - 1;
        return (!Number.isNaN(m) && m >= 0 && m <= 11) ? m : null;
    }
    if (cleanDate.includes('/')) {
        const parts = cleanDate.split('/');
        const m = parseInt(parts[1], 10) - 1;
        return (!Number.isNaN(m) && m >= 0 && m <= 11) ? m : null;
    }
    const d = new Date(cleanDate);
    return isNaN(d.getTime()) ? null : d.getMonth();
}

class DataManager {
    constructor() {
        this.db = new LocalDB();
        this._annualSummaryInFlight = false;
        this._clientSyncNeedsRetry = false;
        this._clientSyncRetryArgs = null;
        this._prospectSyncNeedsRetry = false;
    }

    async init() {
        await this.db.init();
        const currentYear = new Date().getFullYear();

        // Cargar objetivos por defecto si no existen
        const goals = await this.db.get('config', 'goals');
        if (!goals) {
            await this.db.put('config', {
                key: 'goals',
                activeYear: currentYear,
                ...this._getDefaultGoals()
            });
        }

        // Autorreparación segura si la edición de 2027 sobrescribió config.goals de 2026
        await this._repairGoals2027LeakIfNeeded(currentYear);

        // Activar automáticamente los objetivos del año actual al cambiar de año (p.ej. 2026 -> 2027)
        await this._ensureGoalsForCurrentYear(currentYear);

        // Auto-create current year if missing (e.g. first run on Jan 1st)
        const created = await this.ensureYearExists(currentYear);

        // 3. Departments Default Seed
        const depts = await this.getDepartamentos();
        if (depts.length === 0) {
            const defaultDepts = [
                { id: '1', name: 'Joaquín - Pedidos', contactName: 'Joaquín', functions: 'Pedidos - Facturación - R.E. - Cambios en...', phone: '', whatsapp: '', mail: '', createdAt: new Date().toISOString() },
                { id: '2', name: 'Eva - Agencias transporte', contactName: 'Eva', functions: 'Transporte - Ordenes de recogida -...', phone: '', whatsapp: '', mail: '', createdAt: new Date().toISOString() },
                { id: '3', name: 'David - Roturas', contactName: 'David', functions: 'Partes de roturas - Morosos', phone: '', whatsapp: '', mail: '', createdAt: new Date().toISOString() },
                { id: '4', name: 'Sofía - Contabilidad', contactName: 'Sofía', functions: 'Cambios vtos - Domiciliaciones bancarias -...', phone: '', whatsapp: '', mail: '', createdAt: new Date().toISOString() },
                { id: '5', name: 'Vanessa - Gestión', contactName: 'Vanessa', functions: 'Ingresos - Cambios c/c - Baja clientes -...', phone: '', whatsapp: '', mail: '', createdAt: new Date().toISOString() },
                { id: '6', name: 'Alex - Compras internacional', contactName: 'Alex', functions: 'Compras - Fechas de llegadas', phone: '', whatsapp: '', mail: '', createdAt: new Date().toISOString() }
            ];
            await this.db.bulkPut('departments', defaultDepts);
        }

        // 4. Sincronizar Preferencias de Comunicación (WhatsApp y Correo) entre IndexedDB y localStorage
        const storedCommPrefs = await this.db.get('config', 'comm_prefs');
        if (storedCommPrefs) {
            if (!localStorage.getItem('pref_whatsapp_app') && storedCommPrefs.pref_whatsapp_app) {
                localStorage.setItem('pref_whatsapp_app', storedCommPrefs.pref_whatsapp_app);
            }
            if (!localStorage.getItem('pref_email_app') && storedCommPrefs.pref_email_app) {
                localStorage.setItem('pref_email_app', storedCommPrefs.pref_email_app);
            }
            if (!localStorage.getItem('pref_work_email') && storedCommPrefs.pref_work_email) {
                localStorage.setItem('pref_work_email', storedCommPrefs.pref_work_email);
            }
        } else {
            await this.db.put('config', this._getCommPrefsRecord());
        }

        return { created, year: currentYear };
    }

    buildClientLookup(clients) {
        const byCode = new Map();
        const byNormName = new Map();
        (clients || []).forEach(c => {
            if (!c) return;
            if (c.code !== undefined && c.code !== null && String(c.code).trim() !== '') {
                byCode.set(String(c.code).trim(), c);
            }
            if (c.name) {
                byNormName.set(normalizeTextKey(c.name), c);
            }
        });
        return { byCode, byNormName };
    }

    resolveClientForOrder(orderOrShop, lookup) {
        if (!orderOrShop || !lookup) return null;
        if (typeof orderOrShop === 'object') {
            const code = orderOrShop.clientCode !== undefined && orderOrShop.clientCode !== null
                ? String(orderOrShop.clientCode).trim()
                : '';
            if (code && lookup.byCode.has(code)) {
                return lookup.byCode.get(code);
            }
            const shopName = orderOrShop.shop || orderOrShop["Cliente"] || '';
            const norm = normalizeTextKey(shopName);
            if (norm && lookup.byNormName.has(norm)) {
                return lookup.byNormName.get(norm);
            }
            return null;
        } else {
            const raw = String(orderOrShop).trim();
            if (lookup.byCode.has(raw)) return lookup.byCode.get(raw);
            const norm = normalizeTextKey(raw);
            return lookup.byNormName.get(norm) || null;
        }
    }

    isOrderForClient(order, client) {
        if (!order || !client) return false;
        const oCode = order.clientCode !== undefined && order.clientCode !== null ? String(order.clientCode).trim() : '';
        const cCode = client.code !== undefined && client.code !== null ? String(client.code).trim() : '';
        if (oCode && cCode) {
            return oCode === cCode;
        }
        const oName = normalizeTextKey(order.shop || order["Cliente"] || '');
        const cName = normalizeTextKey(client.name || '');
        return oName !== '' && oName === cName;
    }

    async migrateOrdersClientCode() {
        try {
            const [clients, orders] = await Promise.all([
                this.getClients(),
                this.db.getAll('orders')
            ]);
            if (!clients.length || !orders.length) return 0;

            const lookup = this.buildClientLookup(clients);
            const toUpdate = [];

            orders.forEach(o => {
                if (!o) return;
                const currentCode = o.clientCode !== undefined && o.clientCode !== null ? String(o.clientCode).trim() : '';
                const matchedClient = this.resolveClientForOrder(o, lookup);
                if (matchedClient && matchedClient.code) {
                    const targetCode = String(matchedClient.code).trim();
                    if (currentCode !== targetCode || (currentCode === targetCode && matchedClient.name && o.shop !== matchedClient.name.trim())) {
                        o.clientCode = targetCode;
                        if (matchedClient.name) {
                            o.shop = matchedClient.name.trim();
                        }
                        toUpdate.push(o);
                    }
                }
            });

            if (toUpdate.length > 0) {
                await this.db.bulkPut('orders', toUpdate);
                console.log(`[Migración] ${toUpdate.length} pedidos vinculados/actualizados con su código de cliente.`);
            }
            return toUpdate.length;
        } catch (err) {
            console.warn("Error en migrateOrdersClientCode:", err);
            return 0;
        }
    }

    async syncClientOrdersIdentity(originalCode, originalName, updatedClientData) {
        try {
            const orders = await this.db.getAll('orders');
            if (!orders || orders.length === 0) return 0;

            const origCodeStr = originalCode !== undefined && originalCode !== null ? String(originalCode).trim() : '';
            const origNameNorm = normalizeTextKey(originalName);
            const newCodeStr = String(updatedClientData.code || '').trim();
            const newNameStr = String(updatedClientData.name || '').trim();

            const updatedOrders = [];
            orders.forEach(o => {
                if (!o) return;
                const oCode = o.clientCode !== undefined && o.clientCode !== null ? String(o.clientCode).trim() : '';
                const oNameNorm = normalizeTextKey(o.shop || o["Cliente"] || '');

                const matchByCode = origCodeStr && oCode && oCode === origCodeStr;
                const matchByName = !oCode && origNameNorm && oNameNorm === origNameNorm;

                if (matchByCode || matchByName) {
                    let changed = false;
                    if (newCodeStr && o.clientCode !== newCodeStr) {
                        o.clientCode = newCodeStr;
                        changed = true;
                    }
                    if (newNameStr && o.shop !== newNameStr) {
                        o.shop = newNameStr;
                        changed = true;
                    }
                    if (changed) updatedOrders.push(o);
                }
            });

            if (updatedOrders.length > 0) {
                await this.db.bulkPut('orders', updatedOrders);
                console.log(`[Integridad] Actualizados ${updatedOrders.length} pedidos tras editar el cliente ${newCodeStr} - ${newNameStr}`);
            }
            return updatedOrders.length;
        } catch (err) {
            console.warn("Error sincronizando pedidos del cliente editado:", err);
            return 0;
        }
    }

    async ensureYearExists(year) {
        await this.migrateOrdersClientCode();
        let changed = false;

        // 1. Sales History
        let sales = await this.getSalesHistory();
        if (!sales[year]) {
            sales[year] = Array(12).fill(0);
            await this.db.put('config', { key: 'sales_history', data: sales });
            changed = true;
        }

        // 2. Invoice History
        let invoice = await this.getInvoiceHistory();
        if (!invoice[year]) {
            invoice[year] = Array(12).fill(0);
            await this.db.put('config', { key: 'invoice_history', data: invoice });
            changed = true;
        }

        return changed;
    }


    _getDefaultGoals() {
        return {
            data3: [10710, 38039, 57372, 40860, 52467, 58145, 77911, 74852, 44996, 43557, 17640, 12600],
            data4: [11305, 40152, 60560, 43130, 55382, 61376, 82240, 79011, 47496, 45977, 18620, 13300],
            data5: [11900, 42265, 63747, 45400, 58297, 64606, 86568, 83169, 49996, 48397, 19600, 14000]
        };
    }

    _getZeroGoals() {
        return {
            data3: Array(12).fill(0),
            data4: Array(12).fill(0),
            data5: Array(12).fill(0)
        };
    }

    _normalizeGoalsObject(goalsData) {
        const normalizeArr = (arr) => {
            const out = Array(12).fill(0);
            if (Array.isArray(arr)) {
                for (let i = 0; i < 12; i++) {
                    out[i] = parseFloat(arr[i]) || 0;
                }
            }
            return out;
        };
        return {
            data3: normalizeArr(goalsData?.data3),
            data4: normalizeArr(goalsData?.data4),
            data5: normalizeArr(goalsData?.data5)
        };
    }

    async _repairGoals2027LeakIfNeeded(currentYear) {
        const flag = await this.db.get('config', 'goals_2027_leak_repaired_v1');
        if (flag && (flag.done || flag.goals_2027_leak_repaired_v1)) return false;

        const [storedGoals, history] = await Promise.all([
            this.db.get('config', 'goals'),
            this.getGoalsHistory()
        ]);

        const currKey = String(currentYear);
        const nextKey = String(currentYear + 1);
        const snapCurr = history[currKey];
        const snapNext = history[nextKey];

        let repaired = false;
        if (storedGoals && storedGoals.data3 && snapCurr && snapCurr.data3 && snapNext && snapNext.data3) {
            const normStored = JSON.stringify(this._normalizeGoalsObject(storedGoals));
            const normCurr = JSON.stringify(this._normalizeGoalsObject(snapCurr));
            const normNext = JSON.stringify(this._normalizeGoalsObject(snapNext));

            if (normStored === normNext && normCurr !== normNext) {
                const restored = this._normalizeGoalsObject(snapCurr);
                await this.db.put('config', { key: 'goals', ...restored });
                repaired = true;
                console.log(`[Autorreparación] Restaurados objetivos de ${currKey} desde goals_history (sobrescritos por ${nextKey}).`);
            }
        }

        await this.db.put('config', {
            key: 'goals_2027_leak_repaired_v1',
            goals_2027_leak_repaired_v1: true,
            done: true,
            repaired,
            checkedAt: new Date().toISOString()
        });
        return repaired;
    }

    async _ensureGoalsForCurrentYear(currentYear) {
        const targetYear = parseInt(currentYear, 10);
        if (Number.isNaN(targetYear)) return false;

        const [storedGoals, history] = await Promise.all([
            this.db.get('config', 'goals'),
            this.getGoalsHistory()
        ]);

        const currKey = String(targetYear);
        const prevKey = String(targetYear - 1);
        const snapCurr = (history[currKey] && history[currKey].data3) ? this._normalizeGoalsObject(history[currKey]) : null;
        const snapPrev = (history[prevKey] && history[prevKey].data3) ? this._normalizeGoalsObject(history[prevKey]) : null;

        if (!storedGoals || !storedGoals.data3) {
            if (snapCurr) {
                await this.db.put('config', { key: 'goals', activeYear: targetYear, ...snapCurr });
                return true;
            }
            return false;
        }

        const storedYear = parseInt(storedGoals.activeYear, 10);
        const hasValidStoredYear = !Number.isNaN(storedYear);
        const normStored = this._normalizeGoalsObject(storedGoals);
        const normStoredStr = JSON.stringify(normStored);

        if (hasValidStoredYear && storedYear === targetYear) {
            return false;
        }

        if (hasValidStoredYear && storedYear < targetYear) {
            const storedYearKey = String(storedYear);
            if (!history[storedYearKey] || !history[storedYearKey].data3) {
                await this.saveGoalsSnapshot(storedYear, normStored);
            }
            if (snapCurr) {
                await this.db.put('config', { key: 'goals', activeYear: targetYear, ...snapCurr });
                console.log(`[Objetivos] Activados objetivos de ${currKey} desde goals_history (año ${storedYearKey} respaldado).`);
                return true;
            }
            await this.db.put('config', { key: 'goals', activeYear: targetYear, ...normStored });
            return true;
        }

        if (!hasValidStoredYear) {
            // Migración desde versiones sin activeYear: solo promover goals_history[currKey]
            // si hay certeza de que config.goals coincide con el snapshot del año anterior.
            if (snapPrev && snapCurr && JSON.stringify(snapPrev) === normStoredStr && JSON.stringify(snapCurr) !== normStoredStr) {
                await this.db.put('config', { key: 'goals', activeYear: targetYear, ...snapCurr });
                console.log(`[Objetivos] Activados objetivos de ${currKey} desde goals_history (migración sin activeYear).`);
                return true;
            }
            if (!snapCurr) {
                await this.saveGoalsSnapshot(targetYear, normStored);
            }
            await this.db.put('config', { key: 'goals', activeYear: targetYear, ...normStored });
            return true;
        }

        // Si storedYear > targetYear (reloj atrasado), no sobrescribir config.goals
        return false;
    }

    async getDetailedGoals(year = null) {
        const currentYear = new Date().getFullYear();
        const parsedYear = (year !== null && year !== undefined && year !== '') ? parseInt(year, 10) : currentYear;
        const targetYear = Number.isNaN(parsedYear) ? currentYear : parsedYear;

        if (targetYear !== currentYear) {
            const history = await this.getGoalsHistory();
            const yearGoals = history[String(targetYear)];
            if (yearGoals && yearGoals.data3) {
                return this._normalizeGoalsObject(yearGoals);
            }
            return this._getZeroGoals();
        }

        let stored = await this.db.get('config', 'goals');
        if (stored && stored.data3) {
            const storedYear = parseInt(stored.activeYear, 10);
            if (Number.isNaN(storedYear) || storedYear < currentYear) {
                await this._ensureGoalsForCurrentYear(currentYear);
                stored = await this.db.get('config', 'goals');
            } else if (storedYear > currentYear) {
                const history = await this.getGoalsHistory();
                if (history[String(currentYear)] && history[String(currentYear)].data3) {
                    return this._normalizeGoalsObject(history[String(currentYear)]);
                }
                return this._getDefaultGoals();
            }
            if (stored && stored.data3) return this._normalizeGoalsObject(stored);
        }

        const history = await this.getGoalsHistory();
        if (history[String(currentYear)] && history[String(currentYear)].data3) {
            return this._normalizeGoalsObject(history[String(currentYear)]);
        }

        // Fallback defaults if key missing or old structure
        return this._getDefaultGoals();
    }

    async saveGoals(goalsData, year = null) {
        const currentYear = new Date().getFullYear();
        const parsedYear = (year !== null && year !== undefined && year !== '') ? parseInt(year, 10) : currentYear;
        const targetYear = Number.isNaN(parsedYear) ? currentYear : parsedYear;
        const normalized = this._normalizeGoalsObject(goalsData);

        if (targetYear === currentYear) {
            const existingStored = await this.db.get('config', 'goals');
            const storedYear = existingStored ? parseInt(existingStored.activeYear, 10) : NaN;
            if (!Number.isNaN(storedYear) && storedYear > currentYear) {
                await this.saveGoalsSnapshot(currentYear, normalized);
                return;
            }
            await this.db.put('config', { key: 'goals', activeYear: currentYear, ...normalized });
            await this.saveGoalsSnapshot(currentYear, normalized);
        } else {
            // Antes de guardar otro año, asegurar snapshot del año almacenado en config.goals para no perderlo
            const history = await this.getGoalsHistory();
            const storedCurrent = await this.db.get('config', 'goals');
            const storedYear = storedCurrent ? parseInt(storedCurrent.activeYear, 10) : NaN;
            const hasValidStoredYear = !Number.isNaN(storedYear);
            const backupYear = hasValidStoredYear ? storedYear : currentYear;

            if (storedCurrent && storedCurrent.data3) {
                if (backupYear !== targetYear && (!history[String(backupYear)] || !history[String(backupYear)].data3)) {
                    await this.saveGoalsSnapshot(backupYear, this._normalizeGoalsObject(storedCurrent));
                }
            } else if (!history[String(currentYear)] || !history[String(currentYear)].data3) {
                await this.saveGoalsSnapshot(currentYear, this._getDefaultGoals());
            }

            if (hasValidStoredYear && storedYear === targetYear) {
                await this.db.put('config', { key: 'goals', activeYear: targetYear, ...normalized });
            }
            await this.saveGoalsSnapshot(targetYear, normalized);
        }
    }

    async updateGoal(level, monthIdx, value, year = null) {
        const currentYear = new Date().getFullYear();
        const parsedYear = (year !== null && year !== undefined && year !== '') ? parseInt(year, 10) : currentYear;
        const targetYear = Number.isNaN(parsedYear) ? currentYear : parsedYear;
        const goals = await this.getDetailedGoals(targetYear);
        const key = `data${level}`;
        if (goals && goals[key] && monthIdx >= 0 && monthIdx < 12) {
            const copy = this._normalizeGoalsObject(goals);
            copy[key][monthIdx] = parseFloat(value) || 0;
            await this.saveGoals(copy, targetYear);
        }
    }

    // --- GOALS HISTORY (SNAPSHOTS POR AÑO para Facturación Real y Comisiones) ---
    async getGoalsHistory() {
        const stored = await this.db.get('config', 'goals_history');
        return (stored && stored.data) ? stored.data : {};
    }

    async saveGoalsSnapshot(year, goalsData) {
        const yearStr = String(year);
        const history = await this.getGoalsHistory();
        const nextSnapshot = this._normalizeGoalsObject(goalsData);
        const prevSnapshot = history[yearStr];
        if (prevSnapshot && JSON.stringify(prevSnapshot) === JSON.stringify(nextSnapshot)) {
            return;
        }
        history[yearStr] = nextSnapshot;
        await this.db.put('config', { key: 'goals_history', data: history });
    }

    // Devuelve los objetivos para un año concreto:
    //   - Año actual → objetivos activos
    //   - Otro año → snapshot guardada, o null si no existe
    async getGoalsForYear(year) {
        const currentYear = new Date().getFullYear();
        if (parseInt(year, 10) === currentYear) {
            return await this.getDetailedGoals(currentYear);
        }
        const history = await this.getGoalsHistory();
        return history[String(year)] || null;
    }

    // --- QUARTERLY GOALS (OBJETIVOS TRIMESTRALES) ---
    // --- QUARTERLY GOALS (OBJETIVOS TRIMESTRALES POR AÑO) ---
    async getQuarterlyGoals(year) {
        const stored = await this.db.get('config', 'quarterly_goals_v2');
        const yearStr = String(year || new Date().getFullYear());
        
        if (stored && stored.data && stored.data[yearStr]) {
            return stored.data[yearStr];
        }

        // Migración transparente: si no existe v2, buscar en v1 (global)
        if (!stored) {
            const old = await this.db.get('config', 'quarterly_goals');
            if (old && old.data) {
                // Si es el año actual, devolver lo que había en v1 para no perder datos
                const currentYear = new Date().getFullYear();
                if (String(year) === String(currentYear)) {
                    return old.data;
                }
            }
        }

        return {
            q1: { target: 0 }, q2: { target: 0 }, q3: { target: 0 }, q4: { target: 0 }
        };
    }

    async saveQuarterlyGoals(year, yearData) {
        const yearStr = String(year || new Date().getFullYear());
        let stored = await this.db.get('config', 'quarterly_goals_v2');
        
        if (!stored) stored = { key: 'quarterly_goals_v2', data: {} };
        
        // Guardar solo el objetivo (target); el facturado (actual) es siempre dinámico
        const cleanData = {};
        Object.keys(yearData).forEach(q => {
            cleanData[q] = { target: parseFloat(yearData[q].target) || 0 };
        });

        stored.data[yearStr] = cleanData;
        await this.db.put('config', stored);
    }

    async getQuarterlyGoalYears() {
        const currentYear = new Date().getFullYear();
        const yearSet = new Set([currentYear, currentYear + 1]);
        const stored = await this.db.get('config', 'quarterly_goals_v2');
        if (stored && stored.data) {
            Object.keys(stored.data).forEach(y => {
                const parsed = parseInt(y, 10);
                if (!Number.isNaN(parsed) && parsed >= 2000) yearSet.add(parsed);
            });
        }
        return Array.from(yearSet).sort((a, b) => a - b);
    }

    // --- DEPARTAMENTOS ---
    async getDepartamentos() {
        return await this.db.getAll('departments');
    }

    async saveDepartamento(dept) {
        if (!dept.id) {
            dept.id = Date.now().toString(); // Simple ID generation
        }
        await this.db.put('departments', dept);
        return dept;
    }

    async deleteDepartamento(id) {
        await this.db.delete('departments', id);
    }

    // --- COLA DE SINCRONIZACIÓN DE CLIENTES (OFFLINE-FIRST) ---
    async getPendingClientOps() {
        const stored = await this.db.get('config', 'pending_client_ops');
        return (stored && Array.isArray(stored.ops)) ? stored.ops : [];
    }

    async savePendingClientOps(ops) {
        await this.db.put('config', {
            key: 'pending_client_ops',
            ops: Array.isArray(ops) ? ops : [],
            updatedAt: new Date().toISOString()
        });
    }

    async enqueueClientSyncOp(op) {
        let ops = await this.getPendingClientOps();
        const timestamp = new Date().toISOString();

        if (op.type === 'delete') {
            const targetCode = String(op.code || '').trim();
            // Eliminar cualquier alta o edición pendiente sobre ese mismo código
            ops = ops.filter(item => {
                const itemCode = String(item.code || item.data?.code || '').trim();
                const itemOrig = String(item.originalCode || '').trim();
                return itemCode !== targetCode && itemOrig !== targetCode;
            });
            ops.push({ type: 'delete', code: targetCode, timestamp });
        } else if (op.type === 'upsert') {
            const newCode = String(op.data?.code || '').trim();
            const origCode = String(op.originalCode || newCode).trim();
            // Reemplazar operaciones previas sobre el mismo cliente para dejar solo el último estado
            ops = ops.filter(item => {
                const itemCode = String(item.code || item.data?.code || '').trim();
                const itemOrig = String(item.originalCode || '').trim();
                return itemCode !== newCode && itemCode !== origCode && itemOrig !== origCode;
            });
            ops.push({
                type: 'upsert',
                originalCode: origCode,
                data: { ...op.data, updatedAt: timestamp },
                timestamp
            });
        }

        await this.savePendingClientOps(ops);
        return ops.length;
    }

    async clearPendingClientOps() {
        await this.savePendingClientOps([]);
    }

    _clientOpKey(op) {
        if (!op) return '';
        const type = op.type || '';
        const code = String(op.code || op.data?.code || '').trim();
        const orig = String(op.originalCode || '').trim();
        const ts = String(op.timestamp || '');
        return `${type}|${orig}|${code}|${ts}`;
    }

    _clientSyncFingerprint(c) {
        if (!c) return '';
        return JSON.stringify({
            code: String(c.code || '').trim(),
            name: c.name || '',
            nif: c.nif || '',
            email: c.email || '',
            address: c.address || '',
            contact: c.contact || '',
            location: c.location || '',
            province: c.province || '',
            cp: c.cp || '',
            phone: c.phone || '',
            phone2: c.phone2 || '',
            schedule: c.schedule || '',
            notes: c.notes || '',
            lastVisitDate: c.lastVisitDate || '',
            lastVisitNote: c.lastVisitNote || '',
            visitHistory: Array.isArray(c.visitHistory) ? c.visitHistory : [],
            _extraCols: Array.isArray(c._extraCols) ? c._extraCols : null,
            lat: c.lat !== undefined && c.lat !== null ? c.lat : '',
            lng: c.lng !== undefined && c.lng !== null ? c.lng : '',
            updatedAt: c.updatedAt || ''
        });
    }

    /**
     * Sincroniza la cola pendiente con Google Drive en segundo plano (un único envío optimizado sin descargar el Excel)
     */
    async flushPendingClientSync(url = null, filename = 'Clientes_CON_COORDENADAS.xlsx') {
        if (this._isFlushingClientSync) {
            this._clientSyncNeedsRetry = true;
            this._clientSyncRetryArgs = { url, filename };
            return { success: false, busy: true, queuedRetry: true, synced: 0, flushed: 0 };
        }
        const pending = await this.getPendingClientOps();
        if (pending.length === 0) {
            return { success: true, synced: 0, flushed: 0, pendingCount: 0 };
        }

        const scriptUrl = url || localStorage.getItem('apps_script_url') ||
            (typeof DEFAULT_SCRIPT_URL !== 'undefined' ? DEFAULT_SCRIPT_URL : (typeof GOOGLE_SCRIPT_URL !== 'undefined' ? GOOGLE_SCRIPT_URL : ''));

        if (!scriptUrl || (typeof navigator !== 'undefined' && navigator.onLine === false)) {
            return { success: false, offline: true, synced: 0, flushed: 0, pendingCount: pending.length };
        }

        const opsSnapshot = pending.slice();
        const snapshotKeys = new Set(opsSnapshot.map(op => this._clientOpKey(op)));

        this._isFlushingClientSync = true;
        try {
            const res = await this.syncAllClientsToDriveExcel(scriptUrl, filename);
            if (res.success) {
                const latestOps = await this.getPendingClientOps();
                const remainingOps = latestOps.filter(op => !snapshotKeys.has(this._clientOpKey(op)));
                await this.savePendingClientOps(remainingOps);
                const count = opsSnapshot.length;
                console.log(`[Cola Sync] Sincronizados con éxito ${count} cambios pendientes con Google Drive (${remainingOps.length} nuevos en cola).`);
                if (typeof window !== 'undefined' && typeof window.onClientSyncQueueUpdated === 'function') {
                    window.onClientSyncQueueUpdated(remainingOps.length);
                }
                return { success: true, synced: count, flushed: count, pendingCount: remainingOps.length };
            } else {
                return { success: false, synced: 0, flushed: 0, message: res.message, pendingCount: pending.length };
            }
        } catch (err) {
            console.warn("[Cola Sync] No se pudo vaciar la cola aún:", err.message);
            return { success: false, synced: 0, flushed: 0, message: err.message, pendingCount: pending.length };
        } finally {
            this._isFlushingClientSync = false;
            if (this._clientSyncNeedsRetry) {
                const retryArgs = this._clientSyncRetryArgs || {};
                this._clientSyncNeedsRetry = false;
                this._clientSyncRetryArgs = null;
                setTimeout(() => {
                    this.flushPendingClientSync(retryArgs.url || null, retryArgs.filename || 'Clientes_CON_COORDENADAS.xlsx')
                        .catch(e => console.warn('[Cola Sync] Reintento automático aplazado:', e));
                }, 0);
            }
        }
    }

    // --- CLIENTS ---
    async getClients() {
        return await this.db.getAll('clients');
    }

    async getClientByCode(code) {
        // Ensure code is treated as string for lookup robustness
        return await this.db.get('clients', String(code));
    }

    async importClientsFromExcel(input) {
        return new Promise((resolve, reject) => {
            const processData = async (data) => {
                try {
                    const workbook = XLSX.read(data, { type: 'array' });
                    const firstSheet = workbook.Sheets[workbook.SheetNames[0]];
                    let rawData = XLSX.utils.sheet_to_json(firstSheet);

                    if (rawData.length > 0) {
                        console.log("Columnas detectadas:", Object.keys(rawData[0]));
                    }

                    const getValue = (row, ...keys) => {
                        for (let k of keys) {
                            if (row[k] !== undefined) return row[k];
                            const foundKey = Object.keys(row).find(rk => rk.trim().toUpperCase() === k.toUpperCase());
                            if (foundKey) return row[foundKey];
                        }
                        return '';
                    };

                    // Extraer columnas extra 14..20 por posición (AOA) para no perder metadatos de la hoja
                    const extraColsByCode = new Map();
                    try {
                        const rawAoa = XLSX.utils.sheet_to_json(firstSheet, { header: 1 });
                        if (Array.isArray(rawAoa) && rawAoa.length > 1) {
                            let hdrIdx = 0;
                            for (let i = 0; i < Math.min(rawAoa.length, 10); i++) {
                                const rowStr = JSON.stringify(rawAoa[i] || []).toUpperCase();
                                if (rowStr.includes('"CODIGO"') || rowStr.includes('"CÓDIGO"')) {
                                    hdrIdx = i;
                                    break;
                                }
                            }
                            const colMap = this._getColumnMap(rawAoa[hdrIdx]);
                            for (let rIdx = hdrIdx + 1; rIdx < rawAoa.length; rIdx++) {
                                const r = rawAoa[rIdx];
                                if (!Array.isArray(r)) continue;
                                const rowCode = String(r[colMap.code] || '').replace(/^['´]+/, '').trim();
                                if (!rowCode) continue;
                                const slice = [];
                                let hasExtra = false;
                                for (let cIdx = 14; cIdx <= 20; cIdx++) {
                                    const val = r[cIdx] !== undefined && r[cIdx] !== null ? r[cIdx] : '';
                                    if (String(val).trim() !== '') hasExtra = true;
                                    slice.push(val);
                                }
                                if (hasExtra) {
                                    extraColsByCode.set(rowCode, slice);
                                }
                            }
                        }
                    } catch (extraErr) {
                        console.warn("No se pudieron leer columnas extra 14..20:", extraErr);
                    }

                    const clients = rawData.map(row => {
                        const code = String(getValue(row, 'CODIGO', 'CÓDIGO') || '').replace(/^['´]+/, '').trim();
                        const item = {
                            // Trim code and remove leading quotes/accents if present
                            code,
                            name: getValue(row, 'TIENDA', 'NOMBRE', 'CLIENTE'),
                            nif: getValue(row, 'NIF', 'DNI'),
                            email: getValue(row, 'MAIL', 'EMAIL', 'CORREO'),
                            address: getValue(row, 'DIRECCION', 'DIRECCIÓN'),
                            contact: getValue(row, 'CONTACTO'),
                            location: getValue(row, 'POBLACION', 'POBLACIÓN', 'CIUDAD'),
                            province: getValue(row, 'PROVINCIA'),
                            cp: getValue(row, 'CP', 'C.P.', 'C.P', 'C. P.', 'CODIGO POSTAL', 'CÓDIGO POSTAL', 'COD POSTAL', 'COD. POSTAL'),
                            phone: String(getValue(row, 'TELEFONO', 'TELÉFONO', 'MOVIL') || '').replace(/^['´]+/, '').trim(),
                            phone2: String(getValue(row, 'TELEFONO 2', 'TELÉFONO 2', 'MOVIL 2') || '').replace(/^['´]+/, '').trim(),
                            schedule: getValue(row, 'HORARIO', 'HORARIOS', 'SCHEDULE'),
                            notes: getValue(row, 'NOTAS', 'OBSERVACIONES', 'NOTAS CLIENTE') || '',
                            lastVisitDate: getValue(row, 'ULTIMA VISITA', 'ÚLTIMA VISITA', 'FECHA VISITA') || '',
                            lastVisitNote: getValue(row, 'NOTA VISITA', 'COMENTARIO VISITA') || '',
                            lat: getValue(row, 'LATITUD', 'LAT', 'LATITUDE'),
                            lng: getValue(row, 'LONGITUD', 'LNG', 'LONG', 'LON', 'LONGITUDE'),
                            createdAt: new Date().toISOString()
                        };
                        if (code && extraColsByCode.has(code)) {
                            item._extraCols = extraColsByCode.get(code);
                        }
                        return item;
                    }).filter(c => c.code && c.name);

                    if (clients.length > 0) {
                        const existingClients = await this.db.getAll('clients');
                        const pendingOps = await this.getPendingClientOps();

                        if (existingClients.length > 50 && clients.length < 20) {
                            const ok = confirm(`Atención: El Excel contiene solo ${clients.length} clientes, mientras que en tu app tienes ${existingClients.length}.\n\n¿Estás seguro de que quieres continuar?`);
                            if (!ok) {
                                resolve({ success: false, message: 'Importación cancelada por seguridad para no perder tus clientes locales.' });
                                return;
                            }
                        }

                        // FUSIÓN INTELIGENTE (MERGE):
                        // 1. Empezamos con los clientes locales existentes para NO borrar clientes creados en local que aún no estén en el Excel
                        const mergedMap = new Map();
                        existingClients.forEach(c => {
                            if (c && c.code) mergedMap.set(String(c.code).trim(), c);
                        });

                        // 2. Aplicamos los clientes entrantes del Excel (conservando notas, visitas y _extraCols locales si el Excel las trae en blanco)
                        clients.forEach(incoming => {
                            const code = String(incoming.code).trim();
                            const prev = mergedMap.get(code);
                            if (prev) {
                                mergedMap.set(code, {
                                    ...prev,
                                    ...incoming,
                                    notes: incoming.notes || prev.notes || '',
                                    lastVisitDate: incoming.lastVisitDate || prev.lastVisitDate || '',
                                    lastVisitNote: incoming.lastVisitNote || prev.lastVisitNote || '',
                                    visitHistory: prev.visitHistory || [],
                                    _extraCols: incoming._extraCols || prev._extraCols
                                });
                            } else {
                                mergedMap.set(code, incoming);
                            }
                        });

                        // 3. Re-aplicamos encima cualquier operación pendiente en la cola (altas, ediciones o borrados hechos sin cobertura)
                        let protectedChanges = 0;
                        if (pendingOps.length > 0) {
                            pendingOps.forEach(op => {
                                if (op.type === 'delete' && op.code) {
                                    mergedMap.delete(String(op.code).trim());
                                    protectedChanges++;
                                } else if (op.type === 'upsert' && op.data && op.data.code) {
                                    const origCode = String(op.originalCode || op.data.code).trim();
                                    const newCode = String(op.data.code).trim();
                                    if (origCode !== newCode) mergedMap.delete(origCode);
                                    mergedMap.set(newCode, {
                                        ...(mergedMap.get(newCode) || {}),
                                        ...op.data,
                                        pendingSync: true
                                    });
                                    protectedChanges++;
                                }
                            });
                        }

                        const finalClients = Array.from(mergedMap.values());
                        const localOnlyPreserved = Math.max(0, finalClients.length - clients.length);

                        await this.db.replaceStore('clients', finalClients);
                        await this.migrateOrdersClientCode();

                        resolve({
                            success: true,
                            count: finalClients.length,
                            importedCount: clients.length,
                            preserved: localOnlyPreserved,
                            protectedPending: protectedChanges
                        });
                    } else {
                        const foundKeys = rawData.length > 0 ? Object.keys(rawData[0]).join(', ') : 'Ninguna';
                        resolve({
                            success: false,
                            message: `No se encontraron clientes validos. Columnas detectadas: [${foundKeys}].`
                        });
                    }
                } catch (error) {
                    console.error("Error parsing Excel", error);
                    reject(error);
                }
            };

            if (input instanceof File) {
                const reader = new FileReader();
                reader.onload = (e) => processData(new Uint8Array(e.target.result));
                reader.onerror = () => reject(reader.error || new Error("Error al leer el archivo Excel de clientes"));
                reader.readAsArrayBuffer(input);
            } else if (input instanceof Uint8Array || input instanceof ArrayBuffer) {
                processData(new Uint8Array(input));
            } else {
                reject(new Error("Formato de entrada no soportado"));
            }
        });
    }

    _getColumnMap(headerRow) {
        const map = {};
        if (!headerRow) return map;

        headerRow.forEach((val, idx) => {
            const clean = String(val || '').trim().toUpperCase();
            if (['CODIGO', 'CÓDIGO'].includes(clean)) map.code = idx;
            else if (['TIENDA', 'NOMBRE', 'CLIENTE'].includes(clean)) map.name = idx;
            else if (['NIF', 'DNI'].includes(clean)) map.nif = idx;
            else if (['MAIL', 'EMAIL', 'CORREO'].includes(clean)) map.email = idx;
            else if (['DIRECCION', 'DIRECCIÓN'].includes(clean)) map.address = idx;
            else if (['CONTACTO'].includes(clean)) map.contact = idx;
            else if (['POBLACION', 'POBLACIÓN', 'CIUDAD'].includes(clean)) map.location = idx;
            else if (['PROVINCIA'].includes(clean)) map.province = idx;
            else if (['CP', 'C.P.', 'C.P', 'C. P.', 'CODIGO POSTAL', 'CÓDIGO POSTAL', 'COD POSTAL', 'COD. POSTAL'].includes(clean)) map.cp = idx;
            else if (['TELEFONO', 'TELÉFONO', 'MOVIL'].includes(clean)) map.phone = idx;
            else if (['TELEFONO 2', 'TELÉFONO 2', 'MOVIL 2'].includes(clean)) map.phone2 = idx;
            else if (['HORARIO', 'HORARIOS', 'SCHEDULE'].includes(clean)) map.schedule = idx;
            else if (['LATITUD', 'LAT'].includes(clean)) map.lat = idx;
            else if (['LONGITUD', 'LNG', 'LON'].includes(clean)) map.lng = idx;
        });

        const defaults = {
            code: 0, name: 1, nif: 2, email: 3, address: 4, contact: 5,
            location: 6, province: 7, cp: 8, phone: 9, schedule: 10,
            lat: 21, lng: 22, phone2: 23
        };

        Object.keys(defaults).forEach(key => {
            if (map[key] === undefined) map[key] = defaults[key];
        });

        return map;
    }

    _cleanAndSortRows(rows) {
        if (!rows || rows.length === 0) return [];

        // 1. Encontrar la cabecera real (la primera fila que tiene "CODIGO" o "CÓDIGO")
        // Habitualmente es la fila 0, pero buscamos por si acaso hay basura arriba
        let headerIndex = -1;
        for (let i = 0; i < Math.min(rows.length, 10); i++) {
            const rowStr = JSON.stringify(rows[i]).toUpperCase();
            if (rowStr.includes('"CODIGO"') || rowStr.includes('"CÓDIGO"')) {
                headerIndex = i;
                break;
            }
        }

        // Si no se encuentra, asumimos la primera fila como cabecera por defecto
        if (headerIndex === -1) headerIndex = 0;

        const headerRow = rows[headerIndex];
        const colMap = this._getColumnMap(headerRow);

        // 2. Extraer datos (filas por debajo de la cabecera)
        let dataRows = rows.slice(headerIndex + 1);

        // 3. REGLA: Eliminar si A y B están vacíos. Guardar si alguno tiene carácter.
        // Columna A = colMap.code, Columna B = colMap.name
        dataRows = dataRows.filter(r => {
            if (!Array.isArray(r)) return false;
            const colA = String(r[colMap.code] || '').trim();
            const colB = String(r[colMap.name] || '').trim();
            return colA !== '' || colB !== ''; // Conservar si alguno tiene datos
        });

        // 4. Limpieza de trailing cells (evita ghost columns)
        dataRows = dataRows.map(r => {
            const cleaned = r.map(cell => typeof cell === 'string' ? cell.trim() : cell);
            // Cortar el array al último elemento que tenga algo para no engordar el Excel
            let lastIdx = -1;
            for (let i = cleaned.length - 1; i >= 0; i--) {
                if (cleaned[i] !== '' && cleaned[i] !== null && cleaned[i] !== undefined) {
                    lastIdx = i;
                    break;
                }
            }
            return lastIdx === -1 ? [] : cleaned.slice(0, lastIdx + 1);
        });

        // 5. Ordenar alfabéticamente por Población (Columna G / colMap.location)
        dataRows.sort((a, b) => {
            const valA = (a[colMap.location] || "").toString().toLowerCase().trim();
            const valB = (b[colMap.location] || "").toString().toLowerCase().trim();
            if (valA === valB) {
                // Si la población es igual, ordenar por Nombre
                const nameA = (a[colMap.name] || "").toString().toLowerCase().trim();
                const nameB = (b[colMap.name] || "").toString().toLowerCase().trim();
                return nameA.localeCompare(nameB);
            }
            return valA.localeCompare(valB);
        });

        // 6. Devolver con la cabecera en el primer puesto (Fila 1 real)
        return [headerRow, ...dataRows];
    }

    _appendAuthToken(url) {
        try {
            const token = (typeof localStorage !== 'undefined') ? (localStorage.getItem('apps_script_token') || '').trim() : '';
            if (!token || !url) return url;
            const parsed = new URL(url);
            const host = String(parsed.hostname || '').toLowerCase();
            const isGoogleHost = host === 'script.google.com' || host.endsWith('.script.google.com') ||
                host === 'googleusercontent.com' || host.endsWith('.googleusercontent.com');
            if (!isGoogleHost) return url;
            if (parsed.searchParams.has('token')) return url;
            parsed.searchParams.set('token', token);
            return parsed.toString();
        } catch (_) {
            return url;
        }
    }

    async _safeFetchJson(url, options = {}, timeoutMs = null) {
        const finalUrl = this._appendAuthToken(url);
        const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
        let timerId = null;
        const fetchOptions = { ...options };
        const method = String(fetchOptions.method || 'GET').toUpperCase();
        const effectiveTimeout = (timeoutMs !== null && timeoutMs !== undefined)
            ? timeoutMs
            : (method === 'POST' ? 40000 : 15000);

        if (method === 'GET' && fetchOptions.cache === undefined) {
            fetchOptions.cache = 'no-store';
        }

        if (controller && !fetchOptions.signal) {
            fetchOptions.signal = controller.signal;
            timerId = setTimeout(() => controller.abort(), effectiveTimeout);
        }

        try {
            const response = await fetch(finalUrl, fetchOptions);
            if (!response.ok) {
                throw new Error(`Error HTTP ${response.status} al conectar con el servidor.`);
            }
            const text = await response.text();
            if (!text || text.trim() === '') {
                throw new Error("El servidor devolvió una respuesta vacía.");
            }
            if (text.trim().startsWith('<') || text.includes('<!DOCTYPE') || text.includes('<html')) {
                throw new Error("El servidor de Google Apps Script devolvió una página HTML en lugar de JSON. Verifica la URL configurada y los permisos del script.");
            }
            try {
                return JSON.parse(text);
            } catch (e) {
                throw new Error("Respuesta no válida del servidor: " + text.slice(0, 100));
            }
        } catch (err) {
            if (err && err.name === 'AbortError') {
                throw new Error(`Tiempo de espera agotado (${Math.round(effectiveTimeout / 1000)}s) al conectar con Google Drive.`);
            }
            throw err;
        } finally {
            if (timerId) clearTimeout(timerId);
        }
    }

    async syncAllClientsToDriveExcel(url, filename = 'Clientes_CON_COORDENADAS.xlsx') {
        try {
            if (!url) throw new Error("URL de Google Drive no configurada");
            const clients = await this.getClients();
            const snapshotByCode = new Map();
            clients.forEach(c => {
                const codeKey = String(c?.code || '').trim();
                if (codeKey) snapshotByCode.set(codeKey, this._clientSyncFingerprint(c));
            });
            clients.sort((a, b) => {
                const locA = (a.location || "").toString().toLowerCase().trim();
                const locB = (b.location || "").toString().toLowerCase().trim();
                if (locA === locB) return (a.name || "").toString().toLowerCase().localeCompare((b.name || "").toString().toLowerCase());
                return locA.localeCompare(locB);
            });

            const header = [
                "CODIGO", "TIENDA", "NIF", "MAIL", "DIRECCION", "CONTACTO",
                "POBLACION", "PROVINCIA", "CP", "TELEFONO", "HORARIO",
                "NOTAS", "ULTIMA VISITA", "NOTA VISITA", "", "", "", "", "", "", "",
                "LATITUD", "LONGITUD", "TELEFONO 2"
            ];

            const rows = [header];
            clients.forEach(c => {
                const r = new Array(24).fill("");
                r[0] = c.code || "";
                r[1] = c.name || "";
                r[2] = c.nif || "";
                r[3] = c.email || "";
                r[4] = c.address || "";
                r[5] = c.contact || "";
                r[6] = c.location || "";
                r[7] = c.province || "";
                r[8] = c.cp || "";
                r[9] = c.phone || "";
                r[10] = c.schedule || "";
                r[11] = c.notes || "";
                r[12] = c.lastVisitDate || "";
                r[13] = c.lastVisitNote || "";
                // Preservar columnas extra 14..20 si el cliente las tenía en el Excel original
                if (Array.isArray(c._extraCols)) {
                    for (let idx = 0; idx < 7; idx++) {
                        if (c._extraCols[idx] !== undefined && c._extraCols[idx] !== null) {
                            r[14 + idx] = c._extraCols[idx];
                        }
                    }
                }
                r[21] = c.lat !== undefined && c.lat !== null ? c.lat : "";
                r[22] = c.lng !== undefined && c.lng !== null ? c.lng : "";
                r[23] = c.phone2 || "";
                rows.push(r);
            });

            const wb = XLSX.utils.book_new();
            const ws = XLSX.utils.aoa_to_sheet(rows);
            XLSX.utils.book_append_sheet(wb, ws, "Clientes");
            const wbOut = XLSX.write(wb, { bookType: 'xlsx', type: 'base64' });

            const uploadJson = await this._safeFetchJson(url + '?action=save&filename=' + encodeURIComponent(filename), {
                method: 'POST',
                body: wbOut
            });

            if (uploadJson.status === 'success' || uploadJson.success) {
                // Releer clientes actuales para no sobrescribir cambios hechos durante la subida
                const freshClients = await this.getClients();
                const updatedLocal = freshClients
                    .filter(c => {
                        if (!c || !c.pendingSync) return false;
                        const codeKey = String(c.code || '').trim();
                        if (!snapshotByCode.has(codeKey)) return false;
                        return this._clientSyncFingerprint(c) === snapshotByCode.get(codeKey);
                    })
                    .map(c => {
                        const copy = { ...c };
                        delete copy.pendingSync;
                        return copy;
                    });
                if (updatedLocal.length > 0) {
                    await this.db.bulkPut('clients', updatedLocal);
                }
                return { success: true, driveSynced: true, count: clients.length };
            } else {
                throw new Error(uploadJson.message || "Error al subir el Excel de clientes a Drive");
            }
        } catch (err) {
            console.error("Error en syncAllClientsToDriveExcel:", err);
            return { success: false, message: err.message };
        }
    }

    async saveNewClientToDrive(url, filename, newClientData) {
        const trimmedCode = String(newClientData?.code || '').trim();
        const trimmedName = String(newClientData?.name || '').trim();
        if (!trimmedCode) {
            return { success: false, message: 'El código de cliente es obligatorio.' };
        }
        if (!trimmedName) {
            return { success: false, message: 'El nombre del cliente es obligatorio.' };
        }
        const existingByCode = await this.getClientByCode(trimmedCode);
        if (existingByCode) {
            return {
                success: false,
                duplicate: true,
                message: `Ya existe un cliente con el código "${trimmedCode}" (${existingByCode.name || 'sin nombre'}).`
            };
        }

        const nowISO = new Date().toISOString();
        const clientRecord = {
            code: trimmedCode,
            name: trimmedName,
            nif: newClientData.nif || "",
            email: newClientData.email || "",
            address: newClientData.address || "",
            contact: newClientData.contact || "",
            location: newClientData.location || "",
            province: newClientData.province || "",
            cp: newClientData.cp || "",
            phone: newClientData.phone || "",
            phone2: newClientData.phone2 || "",
            schedule: newClientData.schedule || "",
            notes: newClientData.notes || "",
            lastVisitDate: newClientData.lastVisitDate || "",
            lastVisitNote: newClientData.lastVisitNote || "",
            visitHistory: Array.isArray(newClientData.visitHistory) ? newClientData.visitHistory : [],
            _extraCols: Array.isArray(newClientData._extraCols) ? newClientData._extraCols : undefined,
            lat: newClientData.lat,
            lng: newClientData.lng,
            pendingSync: true,
            createdAt: nowISO,
            updatedAt: nowISO
        };

        // 1. Guardar inmediatamente en la BD local (IndexedDB) y registrar en la cola de pendientes
        try {
            await this.db.put('clients', clientRecord);
            await this.enqueueClientSyncOp({ type: 'upsert', originalCode: clientRecord.code, data: clientRecord });
            await this.migrateOrdersClientCode();
        } catch (localErr) {
            console.error("Error guardando cliente localmente:", localErr);
            return { success: false, message: "No se pudo guardar en la base de datos local: " + localErr.message };
        }

        // 2. Sincronizar con Google Drive mediante subida directa (sin descargar el Excel previo)
        try {
            if (!url) throw new Error("URL de Google Drive no configurada");
            if (typeof navigator !== 'undefined' && navigator.onLine === false) {
                throw new Error("Sin conexión a Internet en este momento");
            }

            const syncRes = await this.flushPendingClientSync(url, filename);
            if (syncRes.success) {
                return { success: true, driveSynced: true, pendingCount: 0 };
            } else {
                throw new Error(syncRes.message || "No se pudo completar la subida a Drive");
            }
        } catch (driveErr) {
            const pendingOps = await this.getPendingClientOps();
            console.warn("Cliente guardado en local y añadido a la cola de sincronización:", driveErr);
            return {
                success: true,
                driveSynced: false,
                queued: true,
                pendingCount: pendingOps.length,
                warning: `Guardado en tu dispositivo y añadido a la cola de sincronización (${pendingOps.length} pendiente${pendingOps.length === 1 ? '' : 's'}). Se subirá automáticamente a Drive al recuperar cobertura.`
            };
        }
    }

    async updateClientInDrive(url, filename, originalCode, updatedData) {
        const origCodeStr = String(originalCode || '').trim();
        const newCodeStr = String(updatedData?.code || '').trim();
        const trimmedName = String(updatedData?.name || '').trim();
        if (!newCodeStr) {
            return { success: false, message: 'El código de cliente es obligatorio.' };
        }
        if (!trimmedName) {
            return { success: false, message: 'El nombre del cliente es obligatorio.' };
        }

        const existingClient = await this.getClientByCode(origCodeStr);
        if (!existingClient) {
            return { success: false, message: `No se encontró el cliente con código "${origCodeStr}" para actualizar.` };
        }

        if (newCodeStr !== origCodeStr) {
            const conflictClient = await this.getClientByCode(newCodeStr);
            if (conflictClient) {
                return {
                    success: false,
                    duplicate: true,
                    message: `Ya existe un cliente con el código "${newCodeStr}" (${conflictClient.name || 'sin nombre'}).`
                };
            }
        }

        const originalName = existingClient.name || '';
        const nowISO = new Date().toISOString();

        const clientRecord = {
            code: newCodeStr,
            name: trimmedName,
            nif: updatedData.nif || "",
            email: updatedData.email || "",
            address: updatedData.address || "",
            contact: updatedData.contact || "",
            location: updatedData.location || "",
            province: updatedData.province || "",
            cp: updatedData.cp || "",
            phone: updatedData.phone || "",
            phone2: updatedData.phone2 || "",
            schedule: updatedData.schedule || "",
            notes: updatedData.notes !== undefined ? updatedData.notes : (existingClient.notes || ""),
            lastVisitDate: updatedData.lastVisitDate !== undefined ? updatedData.lastVisitDate : (existingClient.lastVisitDate || ""),
            lastVisitNote: updatedData.lastVisitNote !== undefined ? updatedData.lastVisitNote : (existingClient.lastVisitNote || ""),
            visitHistory: Array.isArray(updatedData.visitHistory) ? updatedData.visitHistory : (existingClient.visitHistory || []),
            _extraCols: Array.isArray(updatedData._extraCols) ? updatedData._extraCols : existingClient._extraCols,
            lat: updatedData.lat,
            lng: updatedData.lng,
            pendingSync: true,
            createdAt: existingClient.createdAt || nowISO,
            updatedAt: nowISO
        };

        // 1. Guardar inmediatamente en la BD local (IndexedDB): put primero para no perder datos si cambia el código
        try {
            await this.db.put('clients', clientRecord);
            if (origCodeStr && origCodeStr !== clientRecord.code) {
                await this.db.delete('clients', origCodeStr);
            }
            await this.enqueueClientSyncOp({ type: 'upsert', originalCode, data: clientRecord });
        } catch (localErr) {
            console.error("Error actualizando cliente localmente:", localErr);
            return { success: false, message: "No se pudo actualizar en la base de datos local: " + localErr.message };
        }

        await this.syncClientOrdersIdentity(originalCode, originalName, clientRecord);

        // 2. Sincronizar con Google Drive en un solo paso (sin descargar el Excel previo)
        try {
            if (!url) throw new Error("URL de Google Drive no configurada");
            if (typeof navigator !== 'undefined' && navigator.onLine === false) {
                throw new Error("Sin conexión a Internet en este momento");
            }

            const syncRes = await this.flushPendingClientSync(url, filename);
            if (syncRes.success) {
                return { success: true, driveSynced: true, pendingCount: 0 };
            } else {
                throw new Error(syncRes.message || "Error al actualizar en Drive");
            }
        } catch (driveErr) {
            const pendingOps = await this.getPendingClientOps();
            console.warn("Cliente actualizado en local y añadido a la cola de sincronización:", driveErr);
            return {
                success: true,
                driveSynced: false,
                queued: true,
                pendingCount: pendingOps.length,
                warning: `Cambios guardados en el dispositivo y encolados (${pendingOps.length} pendiente${pendingOps.length === 1 ? '' : 's'}). Se sincronizarán automáticamente al tener cobertura.`
            };
        }
    }

    async saveClientQuickNotes(clientCode, notesText) {
        const client = await this.getClientByCode(clientCode);
        if (!client) return { success: false, message: "Cliente no encontrado" };

        const updatedClient = {
            ...client,
            notes: String(notesText || '').trim(),
            pendingSync: true,
            updatedAt: new Date().toISOString()
        };

        await this.db.put('clients', updatedClient);
        await this.enqueueClientSyncOp({ type: 'upsert', originalCode: client.code, data: updatedClient });

        // Sincronizar en segundo plano sin bloquear la UI
        this.flushPendingClientSync().catch(err => {
            console.warn('[Cola Sync] Error sincronizando notas rápidas en segundo plano:', err);
        });
        return { success: true, client: updatedClient };
    }

    _getLocalDateISO(dateObj = new Date()) {
        const y = dateObj.getFullYear();
        const m = String(dateObj.getMonth() + 1).padStart(2, '0');
        const d = String(dateObj.getDate()).padStart(2, '0');
        return `${y}-${m}-${d}`;
    }

    async getVisitNotes() {
        const stored = await this.db.get('config', 'visit_notes');
        return Array.isArray(stored?.data) ? stored.data : [];
    }

    async saveVisitNotesList(notes) {
        const list = Array.isArray(notes) ? notes : [];
        await this.db.put('config', { key: 'visit_notes', data: list });
        return list;
    }

    async toggleVisitNoteDone(noteId) {
        const notes = await this.getVisitNotes();
        const updated = notes.map(n => n.id === noteId ? { ...n, done: !n.done, updatedAt: new Date().toISOString() } : n);
        await this.saveVisitNotesList(updated);
        return updated;
    }

    async deleteVisitNote(noteId) {
        const notes = await this.getVisitNotes();
        const updated = notes.filter(n => n.id !== noteId);
        await this.saveVisitNotesList(updated);
        return updated;
    }

    async updateVisitNote(noteId, newNoteText, newAlertDate = '') {
        const notes = await this.getVisitNotes();
        const cleanText = String(newNoteText || '').trim() || 'Visita registrada (sin comentario)';
        const cleanAlert = String(newAlertDate || '').trim();
        const updated = notes.map(n => n.id === noteId ? {
            ...n,
            note: cleanText,
            alertDate: cleanAlert,
            updatedAt: new Date().toISOString()
        } : n);
        await this.saveVisitNotesList(updated);
        return updated;
    }

    async snoozeVisitNoteAlert(noteId, daysToAdd = 7) {
        const notes = await this.getVisitNotes();
        const nextDate = new Date();
        nextDate.setDate(nextDate.getDate() + Number(daysToAdd || 7));
        const nextISO = this._getLocalDateISO(nextDate);
        const updated = notes.map(n => n.id === noteId ? { ...n, alertDate: nextISO, done: false, updatedAt: new Date().toISOString() } : n);
        await this.saveVisitNotesList(updated);
        return updated;
    }

    async getDueVisitAlerts(referenceDateISO = null) {
        const todayISO = referenceDateISO || this._getLocalDateISO();
        const notes = await this.getVisitNotes();
        const clientAlerts = notes
            .filter(n => !n.done && n.alertDate && String(n.alertDate).trim() !== '' && n.alertDate <= todayISO);

        let prospectAlerts = [];
        try {
            const prospects = await this.getProspects();
            prospectAlerts = (prospects || [])
                .filter(p => p && p.status !== 'descartado' && p.nextVisitDate && String(p.nextVisitDate).trim() !== '' && String(p.nextVisitDate).trim() <= todayISO)
                .map(p => {
                    const dueDate = String(p.nextVisitDate).trim();
                    return {
                        id: `pros_alert_${p.id}`,
                        isProspect: true,
                        prospectId: p.id,
                        clientCode: '',
                        clientName: p.name || 'Posible cliente',
                        date: dueDate,
                        note: p.nextVisitNote || ('Visita programada' + (p.location ? ' · ' + p.location : '')),
                        alertDate: dueDate,
                        dueDate: dueDate,
                        location: p.location || '',
                        status: p.status || 'nuevo',
                        done: false
                    };
                });
        } catch (err) {
            console.warn('Error cargando alertas de posibles clientes:', err);
        }

        return [...clientAlerts, ...prospectAlerts]
            .sort((a, b) => String(a.alertDate).localeCompare(String(b.alertDate)));
    }

    // --- POSIBLES CLIENTES (PROSPECTS) ---
    _getScriptUrl() {
        return (typeof localStorage !== 'undefined' ? localStorage.getItem('apps_script_url') : '') ||
            (typeof DEFAULT_SCRIPT_URL !== 'undefined' ? DEFAULT_SCRIPT_URL :
                (typeof GOOGLE_SCRIPT_URL !== 'undefined' ? GOOGLE_SCRIPT_URL : ''));
    }

    _utf8ToBase64(str) {
        const input = String(str || '');
        if (typeof TextEncoder !== 'undefined') {
            const bytes = new TextEncoder().encode(input);
            let binary = '';
            const chunkSize = 0x8000;
            for (let i = 0; i < bytes.length; i += chunkSize) {
                binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunkSize));
            }
            return btoa(binary);
        }
        return btoa(unescape(encodeURIComponent(input)));
    }

    _base64ToUtf8(base64Str) {
        const binary = atob(String(base64Str || '').trim());
        const bytes = new Uint8Array(binary.length);
        for (let i = 0; i < binary.length; i++) {
            bytes[i] = binary.charCodeAt(i);
        }
        if (typeof TextDecoder !== 'undefined') {
            return new TextDecoder('utf-8').decode(bytes);
        }
        return decodeURIComponent(escape(binary));
    }

    normalizeProspectRegion(province, location, explicitRegion) {
        return normalizeProspectRegion(province, location, explicitRegion);
    }

    _normalizeProspectCoord(val, axis = null) {
        if (val === null || val === undefined || String(val).trim() === '') return '';
        const cleaned = String(val).trim().replace(',', '.');
        const num = Number(cleaned);
        if (!Number.isFinite(num)) return '';
        if (axis === 'lat' && (num < -90 || num > 90)) return '';
        if (axis === 'lng' && (num < -180 || num > 180)) return '';
        return num;
    }

    _normalizeProspectStatus(status) {
        const key = normalizeTextKey(status);
        return PROSPECTS_VALID_STATUSES.includes(key) ? key : 'nuevo';
    }

    _normalizeProspectNotesHistory(history) {
        if (!Array.isArray(history)) return [];
        const normalized = history
            .filter(item => item && String(item.text || '').trim() !== '')
            .map((item, idx) => ({
                id: item.id ? String(item.id).trim() : `pn_${Date.now()}_${idx}_${Math.random().toString(36).slice(2, 6)}`,
                date: item.date ? this._normalizeExcelDate(item.date) : this._getLocalDateISO(),
                text: String(item.text).trim()
            }));
        normalized.sort((a, b) => {
            const cmp = String(b.date || '').localeCompare(String(a.date || ''));
            if (cmp !== 0) return cmp;
            return String(b.id || '').localeCompare(String(a.id || ''));
        });
        return normalized;
    }

    _normalizeProspectRecord(prospect, existing = null, opts = {}) {
        const nowISO = new Date().toISOString();
        const base = existing || {};
        const src = prospect || {};

        const id = String(src.id || base.id || `pros_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`).trim();
        const location = src.location !== undefined ? String(src.location || '').trim() : String(base.location || '').trim();
        const province = src.province !== undefined ? String(src.province || '').trim() : String(base.province || '').trim();
        const explicitRegion = src.region !== undefined ? src.region : base.region;
        const region = normalizeProspectRegion(province, location, explicitRegion);

        const rawHistory = src.notesHistory !== undefined ? src.notesHistory : base.notesHistory;
        const notesHistory = this._normalizeProspectNotesHistory(rawHistory);
        const latestNoteText = notesHistory.length > 0 ? notesHistory[0].text : '';

        const rawNotes = src.notes !== undefined ? String(src.notes || '').trim() : String(base.notes || '').trim();
        const notes = rawNotes || latestNoteText;

        const rawNextVisitDate = src.nextVisitDate !== undefined ? src.nextVisitDate : base.nextVisitDate;
        const nextVisitDate = rawNextVisitDate ? this._normalizeExcelDate(rawNextVisitDate) : '';

        const status = src.status !== undefined
            ? this._normalizeProspectStatus(src.status)
            : this._normalizeProspectStatus(base.status);

        const createdAt = base.createdAt || src.createdAt || nowISO;
        const updatedAt = (opts.preserveUpdatedAt && src.updatedAt) ? String(src.updatedAt) : nowISO;

        return {
            id,
            name: src.name !== undefined ? String(src.name || '').trim() : String(base.name || '').trim(),
            address: src.address !== undefined ? String(src.address || '').trim() : String(base.address || '').trim(),
            location,
            province,
            region,
            contact: src.contact !== undefined ? String(src.contact || '').trim() : String(base.contact || '').trim(),
            phone: src.phone !== undefined ? String(src.phone || '').trim() : String(base.phone || '').trim(),
            email: src.email !== undefined ? String(src.email || '').trim() : String(base.email || '').trim(),
            status,
            lat: src.lat !== undefined ? this._normalizeProspectCoord(src.lat, 'lat') : this._normalizeProspectCoord(base.lat, 'lat'),
            lng: src.lng !== undefined ? this._normalizeProspectCoord(src.lng, 'lng') : this._normalizeProspectCoord(base.lng, 'lng'),
            nextVisitDate,
            nextVisitNote: src.nextVisitNote !== undefined ? String(src.nextVisitNote || '').trim() : String(base.nextVisitNote || '').trim(),
            notesHistory,
            notes,
            createdAt,
            updatedAt
        };
    }

    async getProspects() {
        const list = await this.db.getAll('prospects');
        return Array.isArray(list) ? list : [];
    }

    async getProspectById(id) {
        if (!id) return null;
        return (await this.db.get('prospects', String(id).trim())) || null;
    }

    async getProspectsSyncMeta() {
        const stored = await this.db.get('config', PROSPECTS_SYNC_META_KEY);
        return {
            key: PROSPECTS_SYNC_META_KEY,
            pending: Boolean(stored?.pending),
            lastSync: stored?.lastSync || null,
            updatedAt: stored?.updatedAt || null,
            deletedIds: Array.isArray(stored?.deletedIds)
                ? Array.from(new Set(stored.deletedIds.map(id => String(id).trim()).filter(Boolean)))
                : []
        };
    }

    async _saveProspectsSyncMeta(meta) {
        const cleanDeleted = Array.isArray(meta?.deletedIds)
            ? Array.from(new Set(meta.deletedIds.map(id => String(id).trim()).filter(Boolean))).slice(-1000)
            : [];
        const record = {
            key: PROSPECTS_SYNC_META_KEY,
            pending: Boolean(meta?.pending),
            lastSync: meta?.lastSync || null,
            updatedAt: meta?.updatedAt || null,
            deletedIds: cleanDeleted
        };
        await this.db.put('config', record);
        return record;
    }

    async hasPendingProspectSync() {
        const meta = await this.getProspectsSyncMeta();
        return Boolean(meta.pending);
    }

    async saveProspect(prospect, opts = {}) {
        if (!prospect || typeof prospect !== 'object') {
            throw new Error('Datos de posible cliente no válidos.');
        }

        const existing = prospect.id ? await this.getProspectById(prospect.id) : null;
        const record = this._normalizeProspectRecord(prospect, existing, opts);

        if (!record.name) {
            throw new Error('El nombre de la tienda o posible cliente es obligatorio.');
        }

        await this.db.put('prospects', record);

        const prevMeta = await this.getProspectsSyncMeta();
        const deletedIds = prevMeta.deletedIds.filter(did => did !== record.id);
        await this._saveProspectsSyncMeta({
            pending: true,
            lastSync: prevMeta.lastSync,
            updatedAt: record.updatedAt,
            deletedIds
        });

        if (!opts.skipDriveSync) {
            this.syncProspectsWithDrive().catch((err) => {
                console.warn('Error sincronizando posibles clientes en segundo plano:', err);
            });
        }

        return record;
    }

    async deleteProspect(id, opts = {}) {
        const targetId = String(id || '').trim();
        if (!targetId) return false;

        await this.db.delete('prospects', targetId);

        const prevMeta = await this.getProspectsSyncMeta();
        const deletedIds = prevMeta.deletedIds.includes(targetId)
            ? prevMeta.deletedIds
            : [...prevMeta.deletedIds, targetId];
        await this._saveProspectsSyncMeta({
            pending: true,
            lastSync: prevMeta.lastSync,
            updatedAt: new Date().toISOString(),
            deletedIds
        });

        if (!opts.skipDriveSync) {
            this.syncProspectsWithDrive().catch((err) => {
                console.warn('Error sincronizando posibles clientes tras borrado:', err);
            });
        }

        return true;
    }

    async addProspectNote(id, text, dateStr = null) {
        const prospect = await this.getProspectById(id);
        if (!prospect) throw new Error('Posible cliente no encontrado.');

        const cleanText = String(text || '').trim();
        if (!cleanText) throw new Error('El texto de la nota no puede estar vacío.');

        const noteDate = dateStr ? this._normalizeExcelDate(dateStr) : this._getLocalDateISO();
        const newNote = {
            id: `pn_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
            date: noteDate,
            text: cleanText
        };

        const currentHistory = Array.isArray(prospect.notesHistory) ? prospect.notesHistory : [];
        const notesHistory = this._normalizeProspectNotesHistory([newNote, ...currentHistory]);
        const notes = notesHistory.length > 0 ? notesHistory[0].text : '';

        return await this.saveProspect({
            ...prospect,
            notesHistory,
            notes
        });
    }

    async deleteProspectNote(id, noteId) {
        const prospect = await this.getProspectById(id);
        if (!prospect) throw new Error('Posible cliente no encontrado.');

        const targetNoteId = String(noteId || '').trim();
        const currentHistory = Array.isArray(prospect.notesHistory) ? prospect.notesHistory : [];
        const notesHistory = this._normalizeProspectNotesHistory(
            currentHistory.filter(n => n && String(n.id) !== targetNoteId)
        );
        const notes = notesHistory.length > 0 ? notesHistory[0].text : '';

        return await this.saveProspect({
            ...prospect,
            notesHistory,
            notes
        });
    }

    async pushProspectsToDrive() {
        if (this._isPushingProspects) {
            return { success: false, busy: true, message: 'Ya hay una subida de posibles clientes en curso.' };
        }
        const scriptUrl = this._getScriptUrl();
        if (!scriptUrl || (typeof navigator !== 'undefined' && navigator.onLine === false)) {
            return { success: false, offline: true, message: 'Sin conexión o URL de Google Drive no configurada.' };
        }

        this._isPushingProspects = true;
        try {
            const [prospects, meta] = await Promise.all([
                this.getProspects(),
                this.getProspectsSyncMeta()
            ]);
            const pushTimestamp = new Date().toISOString();
            const payload = {
                version: 1,
                updatedAt: pushTimestamp,
                prospects,
                deletedIds: meta.deletedIds || []
            };
            const base64Body = this._utf8ToBase64(JSON.stringify(payload));
            const uploadUrl = `${scriptUrl}?action=save&filename=${encodeURIComponent(PROSPECTS_FILENAME)}`;
            const res = await this._safeFetchJson(uploadUrl, {
                method: 'POST',
                body: base64Body
            });

            if (res.status === 'success' || res.success) {
                const latestMeta = await this.getProspectsSyncMeta();
                const hasConcurrentEdit = latestMeta.updatedAt !== meta.updatedAt;
                await this._saveProspectsSyncMeta({
                    pending: hasConcurrentEdit,
                    lastSync: pushTimestamp,
                    updatedAt: latestMeta.updatedAt,
                    deletedIds: latestMeta.deletedIds
                });
                return { success: true, count: prospects.length, updatedAt: pushTimestamp };
            }
            throw new Error(res.message || 'Error al guardar posibles clientes en Google Drive.');
        } catch (err) {
            console.warn('Error subiendo posibles clientes a Drive:', err.message);
            return { success: false, message: err.message || 'Error de conexión con Google Drive.' };
        } finally {
            this._isPushingProspects = false;
        }
    }

    async pullProspectsFromDrive({ merge = true } = {}) {
        const scriptUrl = this._getScriptUrl();
        if (!scriptUrl || (typeof navigator !== 'undefined' && navigator.onLine === false)) {
            return { success: false, offline: true, message: 'Sin conexión o URL de Google Drive no configurada.' };
        }

        try {
            const res = await this._safeFetchJson(`${scriptUrl}?action=get&filename=${encodeURIComponent(PROSPECTS_FILENAME)}`);

            if (res.status !== 'success' && !res.success) {
                const msg = String(res.message || '');
                if (/no se encontr|not found/i.test(msg)) {
                    return { success: true, count: 0, notFound: true, message: 'Aún no existe archivo de posibles clientes en Drive.' };
                }
                throw new Error(msg || 'Error al descargar posibles clientes de Google Drive.');
            }

            if (!res.data) {
                return { success: true, count: 0, notFound: true, message: 'El archivo de posibles clientes en Drive está vacío.' };
            }

            const decodedText = this._base64ToUtf8(res.data);
            const remotePayload = JSON.parse(decodedText);
            if (!remotePayload || !Array.isArray(remotePayload.prospects)) {
                throw new Error('Formato no válido en Posibles_Clientes.json.');
            }

            const remoteDeletedIds = Array.isArray(remotePayload.deletedIds)
                ? Array.from(new Set(remotePayload.deletedIds.map(id => String(id).trim()).filter(Boolean)))
                : [];
            const remoteList = remotePayload.prospects
                .filter(p => p && p.id)
                .map(p => this._normalizeProspectRecord(p, null, { preserveUpdatedAt: true }));

            let [localList, meta] = await Promise.all([
                this.getProspects(),
                this.getProspectsSyncMeta()
            ]);

            if (!merge) {
                const remoteDeletedSet = new Set(remoteDeletedIds);
                const finalList = remoteList.filter(p => !remoteDeletedSet.has(p.id));
                const nextMeta = {
                    key: PROSPECTS_SYNC_META_KEY,
                    pending: false,
                    lastSync: new Date().toISOString(),
                    updatedAt: remotePayload.updatedAt || new Date().toISOString(),
                    deletedIds: Array.from(new Set(remoteDeletedIds)).slice(-1000)
                };
                // Relectura rápida previa a la escritura atómica
                await this.getProspectsSyncMeta();
                await this.db.replaceStoresAtomic([
                    { storeName: 'prospects', items: finalList, mode: 'replace' },
                    { storeName: 'config', items: [nextMeta], mode: 'put' }
                ]);
                return {
                    success: true,
                    count: finalList.length,
                    pulled: finalList.length,
                    notFound: false,
                    localDiffersFromRemote: false,
                    remoteChangedLocal: true
                };
            }

            const mergeProspectState = (curLocalList, curMeta) => {
                const localDeletedSet = new Set(curMeta.deletedIds || []);
                const remoteDeletedSet = new Set(remoteDeletedIds);
                const combinedDeletedSet = new Set([...localDeletedSet, ...remoteDeletedSet]);

                const localMap = new Map();
                curLocalList.forEach(p => { if (p && p.id) localMap.set(String(p.id).trim(), p); });

                const remoteMap = new Map();
                remoteList.forEach(p => { if (p && p.id) remoteMap.set(String(p.id).trim(), p); });

                const allIds = new Set([...localMap.keys(), ...remoteMap.keys()]);
                const mergedList = [];
                let differs = false;
                let changedLocal = false;

                const toTime = (item) => {
                    const ts = Date.parse(item?.updatedAt || item?.createdAt || '');
                    return Number.isNaN(ts) ? 0 : ts;
                };

                allIds.forEach(id => {
                    if (combinedDeletedSet.has(id)) {
                        if (localMap.has(id)) changedLocal = true;
                        if (remoteMap.has(id)) differs = true;
                        return;
                    }
                    const localItem = localMap.get(id);
                    const remoteItem = remoteMap.get(id);
                    if (localItem && !remoteItem) {
                        mergedList.push(localItem);
                        differs = true;
                    } else if (!localItem && remoteItem) {
                        mergedList.push(remoteItem);
                        changedLocal = true;
                    } else if (localItem && remoteItem) {
                        const localTime = toTime(localItem);
                        const remoteTime = toTime(remoteItem);
                        if (remoteTime > localTime) {
                            mergedList.push(remoteItem);
                            changedLocal = true;
                        } else if (localTime > remoteTime) {
                            mergedList.push(localItem);
                            differs = true;
                        } else {
                            mergedList.push(localItem);
                            if (JSON.stringify(localItem) !== JSON.stringify(remoteItem)) {
                                differs = true;
                            }
                        }
                    }
                });

                // Verificar si hay tombstones locales que aún no conoce Drive
                localDeletedSet.forEach(id => {
                    if (!remoteDeletedSet.has(id)) {
                        differs = true;
                    }
                });

                return {
                    merged: mergedList,
                    localDiffersFromRemote: differs,
                    remoteChangedLocal: changedLocal,
                    combinedDeletedIds: Array.from(combinedDeletedSet)
                };
            };

            let mergeResult = mergeProspectState(localList, meta);

            // Releer justo antes de escribir para no perder cambios locales concurrentes durante la fusión
            const [freshLocalList, freshMeta] = await Promise.all([
                this.getProspects(),
                this.getProspectsSyncMeta()
            ]);
            const localChanged = freshMeta.updatedAt !== meta.updatedAt ||
                freshMeta.deletedIds.length !== meta.deletedIds.length ||
                freshLocalList.length !== localList.length ||
                JSON.stringify(freshLocalList) !== JSON.stringify(localList);
            if (localChanged) {
                localList = freshLocalList;
                meta = freshMeta;
                mergeResult = mergeProspectState(localList, meta);
            }

            const { merged, localDiffersFromRemote, remoteChangedLocal, combinedDeletedIds } = mergeResult;
            const nextMeta = {
                key: PROSPECTS_SYNC_META_KEY,
                pending: localDiffersFromRemote || meta.pending,
                lastSync: new Date().toISOString(),
                updatedAt: meta.updatedAt || remotePayload.updatedAt || new Date().toISOString(),
                deletedIds: Array.from(new Set(combinedDeletedIds.map(id => String(id).trim()).filter(Boolean))).slice(-1000)
            };

            await this.db.replaceStoresAtomic([
                { storeName: 'prospects', items: merged, mode: 'replace' },
                { storeName: 'config', items: [nextMeta], mode: 'put' }
            ]);

            return {
                success: true,
                count: merged.length,
                pulled: merged.length,
                notFound: false,
                localDiffersFromRemote,
                remoteChangedLocal
            };
        } catch (err) {
            console.warn('Error descargando posibles clientes de Drive:', err.message);
            return { success: false, message: err.message || 'Error al descargar posibles clientes de Drive.' };
        }
    }

    async syncProspectsWithDrive() {
        if (this._isSyncingProspects) {
            this._prospectSyncNeedsRetry = true;
            return { success: false, busy: true, queuedRetry: true, count: 0, message: 'Sincronización de posibles clientes ya en curso.', pushed: false, pulled: false };
        }
        const scriptUrl = this._getScriptUrl();
        if (!scriptUrl || (typeof navigator !== 'undefined' && navigator.onLine === false)) {
            const count = (await this.getProspects()).length;
            return {
                success: false,
                offline: true,
                count,
                message: 'Sin conexión o URL de Google Drive no configurada.',
                pushed: false,
                pulled: false
            };
        }

        this._isSyncingProspects = true;
        try {
            const pullRes = await this.pullProspectsFromDrive({ merge: true });
            if (!pullRes.success) {
                const count = (await this.getProspects()).length;
                return {
                    success: false,
                    count,
                    message: pullRes.message || 'No se pudo sincronizar posibles clientes con Drive.',
                    pushed: false,
                    pulled: false
                };
            }

            const [prospects, meta] = await Promise.all([
                this.getProspects(),
                this.getProspectsSyncMeta()
            ]);
            const shouldPush = meta.pending ||
                pullRes.localDiffersFromRemote ||
                (pullRes.notFound && (prospects.length > 0 || (meta.deletedIds && meta.deletedIds.length > 0)));

            let pushed = false;
            if (shouldPush) {
                const pushRes = await this.pushProspectsToDrive();
                if (!pushRes.success) {
                    return {
                        success: false,
                        count: prospects.length,
                        message: pushRes.message || 'Error al subir cambios de posibles clientes a Drive.',
                        pushed: false,
                        pulled: !pullRes.notFound
                    };
                }
                pushed = true;
            }

            const finalCount = (await this.getProspects()).length;
            return {
                success: true,
                count: finalCount,
                message: pushed
                    ? `Posibles clientes sincronizados con Google Drive (${finalCount}).`
                    : (pullRes.notFound ? 'Sin posibles clientes en Drive todavía.' : `Posibles clientes al día (${finalCount}).`),
                pushed,
                pulled: !pullRes.notFound
            };
        } finally {
            this._isSyncingProspects = false;
            if (this._prospectSyncNeedsRetry) {
                this._prospectSyncNeedsRetry = false;
                setTimeout(() => {
                    this.syncProspectsWithDrive().catch(e => {
                        console.warn('[Posibles Sync] Reintento automático aplazado:', e);
                    });
                }, 0);
            }
        }
    }

    async flushPendingProspectSync() {
        const hasPending = await this.hasPendingProspectSync();
        if (!hasPending) {
            return { success: true, flushed: 0, message: 'Sin cambios pendientes de posibles clientes.' };
        }
        const res = await this.syncProspectsWithDrive();
        return {
            ...res,
            flushed: res.pushed ? res.count : 0
        };
    }

    async recordClientVisit(clientCode, visitNote = '', visitDateISO = null, alertDateISO = '') {
        const client = await this.getClientByCode(clientCode);
        if (!client) return { success: false, message: "Cliente no encontrado" };

        const dateISO = visitDateISO || this._getLocalDateISO();
        const cleanNote = String(visitNote || '').trim();
        const cleanAlertDate = String(alertDateISO || '').trim();
        const nowISO = new Date().toISOString();

        const history = Array.isArray(client.visitHistory) ? [...client.visitHistory] : [];
        history.unshift({
            date: dateISO,
            note: cleanNote,
            alertDate: cleanAlertDate,
            timestamp: nowISO
        });

        const updatedClient = {
            ...client,
            lastVisitDate: dateISO,
            lastVisitNote: cleanNote,
            visitHistory: history,
            pendingSync: true,
            updatedAt: nowISO
        };

        await this.db.put('clients', updatedClient);
        await this.enqueueClientSyncOp({ type: 'upsert', originalCode: client.code, data: updatedClient });

        // Guardar también en el listado global de notas de visita (y alertas)
        const visitNotes = await this.getVisitNotes();
        const newNoteEntry = {
            id: `vn_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
            clientCode: String(client.code || ''),
            clientName: client.name || 'Sin Nombre',
            date: dateISO,
            note: cleanNote || 'Visita registrada (sin comentario)',
            alertDate: cleanAlertDate,
            done: false,
            createdAt: nowISO
        };
        visitNotes.unshift(newNoteEntry);
        await this.saveVisitNotesList(visitNotes);

        // Sincronizar en segundo plano sin bloquear la UI
        this.flushPendingClientSync().catch(err => {
            console.warn('[Cola Sync] Error sincronizando visita en segundo plano:', err);
        });
        return { success: true, client: updatedClient, visitNoteEntry: newNoteEntry };
    }

    async deleteClientFromDrive(url, filename, clientCode) {
        // 1. Eliminar localmente en BD primero, limpiar sus notas de visita y registrar borrado en la cola
        try {
            const targetCodeStr = String(clientCode || '').trim();
            const existingClient = await this.getClientByCode(targetCodeStr);
            await this.db.delete('clients', targetCodeStr);
            await this.enqueueClientSyncOp({ type: 'delete', code: targetCodeStr });

            const visitNotes = await this.getVisitNotes();
            if (visitNotes.length > 0) {
                const targetNameNorm = normalizeTextKey(existingClient?.name || '');
                const filteredNotes = visitNotes.filter(n => {
                    const nCode = String(n.clientCode || '').trim();
                    if (nCode && targetCodeStr) return nCode !== targetCodeStr;
                    if (targetNameNorm) return normalizeTextKey(n.clientName || '') !== targetNameNorm;
                    return true;
                });
                if (filteredNotes.length !== visitNotes.length) {
                    await this.saveVisitNotesList(filteredNotes);
                }
            }
        } catch (localErr) {
            console.error("Error eliminando cliente localmente:", localErr);
            return { success: false, message: "No se pudo eliminar en el dispositivo: " + localErr.message };
        }

        // 2. Sincronizar con Google Drive en un solo paso
        try {
            if (!url) throw new Error("URL de Google Drive no configurada");
            if (typeof navigator !== 'undefined' && navigator.onLine === false) {
                throw new Error("Sin conexión a Internet en este momento");
            }

            const syncRes = await this.flushPendingClientSync(url, filename);
            if (syncRes.success) {
                return { success: true, driveSynced: true, pendingCount: 0 };
            } else {
                throw new Error(syncRes.message || "Error al eliminar de Drive");
            }
        } catch (driveErr) {
            const pendingOps = await this.getPendingClientOps();
            console.warn("Cliente eliminado localmente, eliminación encolada para Drive:", driveErr);
            return {
                success: true,
                driveSynced: false,
                queued: true,
                pendingCount: pendingOps.length,
                warning: `Eliminado del dispositivo y encolado (${pendingOps.length} pendiente${pendingOps.length === 1 ? '' : 's'}). Se actualizará en Google Drive cuando haya conexión.`
            };
        }
    }

    async importFromDrive(url, filename) {
        try {
            if (!url) throw new Error("URL de Google Drive no configurada");

            const json = await this._safeFetchJson(`${url}?action=get&filename=${encodeURIComponent(filename)}`);

            if (json.status === 'success' && json.data) {
                const binaryString = atob(json.data);
                const len = binaryString.length;
                const bytes = new Uint8Array(len);
                for (let i = 0; i < len; i++) {
                    bytes[i] = binaryString.charCodeAt(i);
                }
                const importResult = await this.importClientsFromExcel(bytes);
                // Si teníamos cambios pendientes en la cola local, los subimos ahora para que Drive también quede al día
                const pendingOps = await this.getPendingClientOps();
                if (importResult.success && pendingOps.length > 0) {
                    await this.flushPendingClientSync(url, filename);
                }
                return importResult;
            } else {
                throw new Error(json.message || 'Error al descargar el archivo de Drive');
            }
        } catch (error) {
            console.error("Error en importFromDrive", error);
            return { success: false, message: error.message };
        }
    }

    // --- ORDERS (PEDIDOS) ---
    async getOrders() {
        const orders = await this.db.getAll('orders');
        // Ordenar por fecha descendente
        return orders.sort((a, b) => new Date(b.dateISO) - new Date(a.dateISO));
    }

    async createOrder(orderData) {
        // orderData: { clientCode, shopName, amount, dateString (DD/MM/YYYY), ... }

        // Create Order 
        // orderData.date comes from <input type="date"> which is YYYY-MM-DD
        // We need to store it as is for dateISO, or parse if needed.
        // Previously we split by '/' assuming Spanish format, but input date gives '2026-01-20'.

        // If it comes from Excel import it might be different, but from Modal is YYYY-MM-DD.
        let dateISO = String(orderData?.date || '').trim();
        if (!dateISO) {
            throw new Error('La fecha del pedido es obligatoria.');
        }

        // If it happens to be DD/MM/YYYY
        if (dateISO.includes('/') && !dateISO.includes('-')) {
            const parts = dateISO.split('/');
            if (parts.length === 3) {
                const day = String(parts[0]).trim().padStart(2, '0');
                const month = String(parts[1]).trim().padStart(2, '0');
                const year = String(parts[2]).trim().slice(0, 4);
                dateISO = `${year}-${month}-${day}`;
            }
        }

        // No need to redeclare 'dateISO' if we use 'orderData.dateISO' equivalent inside newOrder
        // But 'orderData' has 'date'. Let's ensure consistency.

        const clients = await this.getClients();
        const lookup = this.buildClientLookup(clients);
        const matchedClient = this.resolveClientForOrder(orderData, lookup);
        const resolvedClientCode = orderData.clientCode || (matchedClient ? String(matchedClient.code).trim() : null);
        const resolvedShopName = matchedClient && matchedClient.name ? matchedClient.name.trim() : String(orderData.shop || '').trim();

        const newOrder = {
            ...orderData,
            shop: resolvedShopName,
            clientCode: resolvedClientCode,
            dateISO,
            createdAt: new Date().toISOString()
        };

        return await this.db.put('orders', newOrder);
    }

    async deleteOrder(id) {
        // ID must be string matching key
        return await this.db.delete('orders', String(id));
    }

    async getOrderById(id) {
        if (id === undefined || id === null) return undefined;
        const keyStr = String(id).trim();
        const found = await this.db.get('orders', keyStr);
        if (found) return found;
        if (/^\d+$/.test(keyStr)) {
            return await this.db.get('orders', Number(keyStr));
        }
        return undefined;
    }

    // --- DASHBOARD STATS ---
    async getDashStats(targetMonth, targetYear) {
        const orders = await this.getOrders();
        const clients = await this.getClients();

        const now = new Date();
        const currentMonth = (targetMonth !== undefined) ? targetMonth : now.getMonth();
        const currentYear = (targetYear !== undefined) ? targetYear : now.getFullYear();

        // Ventas del mes
        const ordersThisMonth = orders.filter(o => {
            const dateStr = o.dateISO || o.date;
            return getMonthFromDate(dateStr) === currentMonth && getYearFromDate(dateStr) === currentYear;
        });

        // Ventas mismo mes año anterior (YoY)
        const ordersLastYearMonth = orders.filter(o => {
            const dateStr = o.dateISO || o.date;
            return getMonthFromDate(dateStr) === currentMonth && getYearFromDate(dateStr) === (currentYear - 1);
        });

        // Filtrar solo pedidos con importe > 0 para la estadística de pedidos y media
        const ordersThisMonthValued = ordersThisMonth.filter(o => (parseFloat(o.amount) || 0) > 0);

        const totalVentasMes = ordersThisMonth.reduce((sum, o) => sum + (parseFloat(o.amount) || 0), 0);
        
        // Obtener ventas del año anterior desde el historial consolidado
        const salesHistory = await this.getSalesHistory();
        const prevYear = currentYear - 1;
        const totalVentasMesAnteriorAnio = (salesHistory[prevYear] && salesHistory[prevYear][currentMonth]) || 0;

        // Ventas del año (hasta el mes seleccionado)
        const ordersThisYear = orders.filter(o => {
            const dateStr = o.dateISO || o.date;
            const y = getYearFromDate(dateStr);
            const m = getMonthFromDate(dateStr);
            return y === currentYear && m <= currentMonth;
        });
        const totalVentasAnio = ordersThisYear.reduce((sum, o) => sum + (parseFloat(o.amount) || 0), 0);
        const ordersThisYearValued = ordersThisYear.filter(o => (parseFloat(o.amount) || 0) > 0);

        const lookup = this.buildClientLookup(clients);

        // Clientes activos (MES seleccionado)
        const activeClientsSet = new Set();
        ordersThisMonth.forEach(o => {
            const c = this.resolveClientForOrder(o, lookup);
            activeClientsSet.add(c ? c.code : (o.clientCode || normalizeTextKey(o.shop)));
        });

        // Top Clientes del mes seleccionado
        const clientSales = {};
        ordersThisMonth.forEach(o => {
            const c = this.resolveClientForOrder(o, lookup);
            const displayShop = c ? c.name : o.shop;
            const resolvedCode = c ? c.code : (o.clientCode || null);
            const key = c ? `code_${c.code}` : `shop_${normalizeTextKey(o.shop)}`;
            const amt = parseFloat(o.amount) || 0;
            if (!clientSales[key]) {
                clientSales[key] = { name: displayShop, code: resolvedCode, amount: 0, orders: 0 };
            }
            clientSales[key].amount += amt;
            if (amt > 0) clientSales[key].orders += 1;
        });

        const topClientes = Object.values(clientSales)
            .map(item => ({ name: item.name, code: item.code, amount: item.amount, orders: item.orders, rank: 0 }))
            .sort((a, b) => b.amount - a.amount)
            .slice(0, 20)
            .map((item, index) => ({ ...item, rank: index + 1 }));

        // Objetivos (Dinamizados para el mes y año seleccionados)
        const goals = await this.getDetailedGoals(currentYear);
        const monthIdx = currentMonth;

        const p3 = (goals.data3 && goals.data3[monthIdx]) || 0;
        const p4 = (goals.data4 && goals.data4[monthIdx]) || 0;
        const p5 = (goals.data5 && goals.data5[monthIdx]) || 0;

        let targetAmount = p3;
        if (p4 > 0 && totalVentasMes >= p4) {
            targetAmount = p5 > 0 ? p5 : p4;
        } else if (p3 > 0 && totalVentasMes >= p3) {
            targetAmount = p4 > 0 ? p4 : p3;
        }

        // 12-Month Trend Logic (Relativa al mes seleccionado)
        const tendencia = [];
        const MONTHS_TO_SHOW = 12;
        for (let i = MONTHS_TO_SHOW - 1; i >= 0; i--) {
            const d = new Date(currentYear, currentMonth - i, 1);
            const mIdx = d.getMonth();
            const yInfo = d.getFullYear();
            const monthLabel = d.toLocaleString('es-ES', { month: 'short' }).toUpperCase().replace('.', '');

            const sum = orders.reduce((acc, o) => {
                const dateStr = o.dateISO || o.date;
                if (getMonthFromDate(dateStr) === mIdx && getYearFromDate(dateStr) === yInfo) {
                    return acc + (parseFloat(o.amount) || 0);
                }
                return acc;
            }, 0);

            const sumAnterior = (salesHistory[yInfo - 1] && salesHistory[yInfo - 1][mIdx]) || 0;

            tendencia.push({ 
                mes: monthLabel, 
                ventas: sum,
                ventasAnterior: sumAnterior
            });
        }

        return {
            currentMonth,
            currentYear,
            ventasMes: {
                total: totalVentasMes,
                totalAnterior: totalVentasMesAnteriorAnio,
                objetivo: targetAmount,
                porcentaje: targetAmount > 0 ? ((totalVentasMes / targetAmount) * 100).toFixed(1) : '0.0',
                thresholds: {
                    p3,
                    p4,
                    p5
                }
            },
            stats: {
                clientesActivos: activeClientsSet.size,
                pedidosMes: ordersThisMonthValued.length,
                pedidosAnio: ordersThisYearValued.length
            },
            ventasAnio: {
                total: totalVentasAnio
            },
            topClientes,
            tendencia
        };
    }


    // --- YEARLY RANKING ---
    async getYearlyRanking(year = new Date().getFullYear(), sortBy = 'amount') {
        const orders = await this.getOrders();
        const clients = await this.getClients();
        const lookup = this.buildClientLookup(clients);
        const targetYearNum = parseInt(year, 10);

        // 1. Filter orders for specified year
        const yearlyOrders = orders.filter(o => {
            return getYearFromDate(o.dateISO || o.date) === targetYearNum;
        });

        // 2. Aggregate sales and order count by client
        const clientStats = {};
        yearlyOrders.forEach(o => {
            const c = this.resolveClientForOrder(o, lookup);
            const key = c ? `code_${c.code}` : `shop_${normalizeTextKey(o.shop)}`;
            const displayName = c ? c.name : o.shop;
            if (!clientStats[key]) clientStats[key] = { name: displayName, code: c ? c.code : (o.clientCode || null), amount: 0, orderCount: 0 };
            const amt = parseFloat(o.amount) || 0;
            clientStats[key].amount += amt;
            if (amt > 0) clientStats[key].orderCount += 1;
        });

        // 3. Convert to array and sort
        const ranking = Object.values(clientStats)
            .map(stats => ({ ...stats }))
            .sort((a, b) => {
                if (sortBy === 'orders') {
                    // Mas pedidos primero. Si son iguales, mas importe primero.
                    if (b.orderCount !== a.orderCount) return b.orderCount - a.orderCount;
                    return b.amount - a.amount;
                } else {
                    // Mas importe primero.
                    return b.amount - a.amount;
                }
            })
            .map((item, index) => ({ ...item, rank: index + 1 }));

        return ranking;
    }

    // --- SALES HISTORY (FACTURACION) ---
    async getSalesHistory() {
        // Stored in config as 'sales_history'
        const stored = await this.db.get('config', 'sales_history');
        if (stored && stored.data) return stored.data;

        // Default Data (Preserving historical data provided)
        return {
            "2023": [20207, 48128, 67578, 29569, 51373, 72568, 73656, 77855, 49961, 26468, 18464, 3036],
            "2024": [27667, 53783, 42963, 43800, 64598, 70680, 83019, 82068, 58964, 43046, 22965, 6994],
            "2025": [18099, 57630, 56677, 38101, 58432, 69221, 84573, 80152, 46201, 54948, 20138, 4717],
            "2026": Array(12).fill(0)
        };
    }

    async saveSalesHistory(year, monthIndex, value) {
        let history = await this.getSalesHistory();
        if (!history[year]) history[year] = Array(12).fill(0);

        history[year][monthIndex] = parseFloat(value) || 0;

        await this.db.put('config', { key: 'sales_history', data: history });
        return history;
    }

    async checkAndAutoFillSales() {
        const now = new Date();
        const d = now.getDate();
        const m = now.getMonth(); // 0-11
        const y = now.getFullYear();

        const targets = [];

        // 1. A partir del día 1 de cada mes (Feb-Dic) -> Rellenar mes anterior
        if (d >= 1 && m > 0) {
            targets.push({ year: y, month: m - 1 });
        }
        // 2. A partir del 23 de diciembre -> Rellenar Diciembre (m=11) del año actual
        if (m === 11 && d >= 23) {
            targets.push({ year: y, month: 11 });
        }
        // 3. En enero -> Si no se cerró diciembre del año anterior entre el 23 y 31 dic, rellenarlo ahora
        if (m === 0) {
            targets.push({ year: y - 1, month: 11 });
        }

        if (targets.length === 0) return { updated: false, count: 0 };

        const orders = await this.getOrders();
        if (!Array.isArray(orders) || orders.length === 0) {
            return { updated: false, count: 0 };
        }

        const history = await this.getSalesHistory();
        let updatedCount = 0;

        for (const target of targets) {
            const autofillKey = `autofill_done_${target.year}_${target.month}`;
            const alreadyDone = await this.db.get('config', autofillKey);
            if (alreadyDone) continue;

            // No sobrescribir valores ya introducidos manualmente (> 0)
            const yearArr = history[String(target.year)];
            const existingVal = (Array.isArray(yearArr) && parseFloat(yearArr[target.month])) || 0;
            if (existingVal > 0) {
                await this.db.put('config', {
                    key: autofillKey,
                    done: true,
                    skippedManual: true,
                    timestamp: now.toISOString(),
                    amount: existingVal
                });
                continue;
            }

            console.log(`[AutoFill] Detectado gatillo para ${target.month + 1}/${target.year}. Calculando pedidos...`);

            // Calcular suma de pedidos del mes objetivo
            const totalAmount = orders.reduce((sum, o) => {
                const dateStr = o.dateISO || o.date;
                if (getYearFromDate(dateStr) === target.year && getMonthFromDate(dateStr) === target.month) {
                    return sum + (parseFloat(o.amount) || 0);
                }
                return sum;
            }, 0);

            if (totalAmount > 0) {
                await this.saveSalesHistory(target.year, target.month, totalAmount);
                updatedCount++;
            } else if (target.year === y && target.month === 11) {
                // En diciembre del año en curso, si aún es 0€, no marcar como hecho para poder
                // reintentar si entran pedidos del 24–31 dic o al abrir en enero.
                console.log(`[AutoFill] 0€ en ${target.month + 1}/${target.year}; se reintentará más adelante.`);
                continue;
            }

            // Marcar como completado
            await this.db.put('config', {
                key: autofillKey,
                done: true,
                timestamp: now.toISOString(),
                amount: totalAmount
            });
            console.log(`[AutoFill] Completado: ${totalAmount}€ para el mes ${target.month + 1}/${target.year}`);
        }

        return { updated: updatedCount > 0, count: updatedCount };
    }

    // --- INVOICE HISTORY (FACTURA REAL) ---
    async getInvoiceHistory() {
        const stored = await this.db.get('config', 'invoice_history');
        if (stored && stored.data) return stored.data;

        // Default Data for Factura (Start empty or with defaults)
        return {
            "2023": [20207, 48128, 67578, 29569, 51373, 72568, 73656, 77855, 49961, 26468, 18464, 3036],
            "2024": [27667, 53783, 42963, 43800, 64598, 70680, 83019, 82068, 58964, 43046, 22965, 6994],
            "2025": [18099, 57630, 56677, 38101, 58432, 69221, 84573, 80152, 46201, 54948, 20138, 4717],
            "2026": Array(12).fill(0)
        };
    }

    async saveInvoiceHistory(year, monthIndex, value) {
        let history = await this.getInvoiceHistory();
        if (!history[year]) history[year] = Array(12).fill(0);

        history[year][monthIndex] = parseFloat(value) || 0;

        await this.db.put('config', { key: 'invoice_history', data: history });
        return history;
    }

    _getCommPrefsRecord() {
        return {
            key: 'comm_prefs',
            pref_whatsapp_app: localStorage.getItem('pref_whatsapp_app') || 'business',
            pref_email_app: localStorage.getItem('pref_email_app') || 'default',
            pref_work_email: localStorage.getItem('pref_work_email') || ''
        };
    }

    _applyCommPrefsRecord(prefs) {
        if (!prefs || typeof prefs !== 'object') return;
        if (prefs.pref_whatsapp_app) {
            localStorage.setItem('pref_whatsapp_app', prefs.pref_whatsapp_app);
        }
        if (prefs.pref_email_app) {
            localStorage.setItem('pref_email_app', prefs.pref_email_app);
        }
        if (prefs.pref_work_email !== undefined) {
            localStorage.setItem('pref_work_email', String(prefs.pref_work_email || '').trim());
        }
    }

    async exportFullBackup() {
        // Sincronizar preferencias de WhatsApp y Correo en la tabla config antes de exportar
        const commPrefs = this._getCommPrefsRecord();
        await this.db.put('config', commPrefs);

        // Recolectar todos los datos de todas las tablas
        const clients = await this.db.getAll('clients');
        const orders = await this.db.getAll('orders');
        const departments = await this.db.getAll('departments');
        const prospects = await this.db.getAll('prospects');
        const config = await this.db.getAll('config'); // Exportamos TODA la tabla de configuración

        const backupData = {
            timestamp: new Date().toISOString(),
            appVersion: '1.1',
            clients,
            orders,
            departments,
            prospects,
            config,
            comm_prefs: commPrefs
        };

        return backupData;
    }

    async restoreFullBackup(data) {
        // data structure expected: { clients: [], orders: [], config: {}, sales_history: {}, departments: [] }
        // or a similar structure wrapped in a payload { action: '...', data: { ... } }

        console.log("Restoring backup...", data);

        if (!data || typeof data !== 'object') throw new Error("No data received");

        // Soporte para datos envueltos (Payload de Drive)
        if (!data.orders && !data.clients && !data.prospects && data.data && typeof data.data === 'object') {
            console.log("Detectado backup envuelto en propiedad 'data', desempaquetando...");
            data = data.data;
        }

        const hasKnownPayload = Array.isArray(data.clients) || Array.isArray(data.orders) ||
            Array.isArray(data.departments) || Array.isArray(data.prospects) || data.config ||
            data.sales_history || data.invoice_history || data.quarterly_goals ||
            data.quarterly_goals_v2 || data.goals_history;

        if (!hasKnownPayload) {
            throw new Error("Formato de copia de seguridad no válido o vacío.");
        }

        // Preparar y validar payloads en memoria ANTES de tocar IndexedDB
        const clientsToRestore = (Array.isArray(data.clients) && data.clients.length > 0) ? data.clients : null;
        const ordersToRestore = (Array.isArray(data.orders) && data.orders.length > 0) ? data.orders : null;
        const departmentsToRestore = (Array.isArray(data.departments) && data.departments.length > 0) ? data.departments : null;
        const prospectsToRestore = Array.isArray(data.prospects)
            ? data.prospects.filter(p => p && p.id).map(p => this._normalizeProspectRecord(p, null, { preserveUpdatedAt: true }))
            : null;

        const configMap = new Map();
        const isModernConfigArray = Array.isArray(data.config);

        if (!isModernConfigArray) {
            // Para backups antiguos (sin array config), conservar solo claves no transitorias previas
            const existingConfig = await this.db.getAll('config');
            existingConfig.forEach(item => {
                if (!item || !item.key) return;
                if (item.key === 'pending_client_ops' || item.key === 'visit_notes' ||
                    item.key === 'goals_2027_leak_repaired_v1' || item.key.startsWith('autofill_done_')) {
                    return;
                }
                configMap.set(item.key, item);
            });
            if (data.config && data.config.goals) {
                configMap.set('goals', { key: 'goals', ...data.config.goals });
            }
        } else {
            data.config.forEach(item => {
                if (item && item.key) {
                    // Evitar restaurar cola de sincronización pendiente antigua si estuviera en el backup
                    if (item.key === 'pending_client_ops') return;
                    configMap.set(item.key, item);
                }
            });
        }

        if (data.comm_prefs && typeof data.comm_prefs === 'object') {
            configMap.set('comm_prefs', { key: 'comm_prefs', ...data.comm_prefs });
        }

        // Compatibilidad con backups antiguos (claves fuera de config)
        if (data.sales_history) configMap.set('sales_history', { key: 'sales_history', data: data.sales_history });
        if (data.invoice_history) configMap.set('invoice_history', { key: 'invoice_history', data: data.invoice_history });
        if (data.quarterly_goals) configMap.set('quarterly_goals', { key: 'quarterly_goals', data: data.quarterly_goals });
        if (data.quarterly_goals_v2) configMap.set('quarterly_goals_v2', { key: 'quarterly_goals_v2', data: data.quarterly_goals_v2 });
        if (data.goals_history) configMap.set('goals_history', { key: 'goals_history', data: data.goals_history });

        // Escritura atómica multi-store tras validación completa
        const atomicPayloads = [];
        if (clientsToRestore) {
            atomicPayloads.push({ storeName: 'clients', items: clientsToRestore, mode: 'replace' });
        }
        if (ordersToRestore) {
            atomicPayloads.push({ storeName: 'orders', items: ordersToRestore, mode: 'replace' });
        }
        if (departmentsToRestore) {
            atomicPayloads.push({ storeName: 'departments', items: departmentsToRestore, mode: 'replace' });
        }
        if (prospectsToRestore !== null) {
            atomicPayloads.push({ storeName: 'prospects', items: prospectsToRestore, mode: 'replace' });
        }
        atomicPayloads.push({ storeName: 'config', items: Array.from(configMap.values()), mode: 'replace' });
        await this.db.replaceStoresAtomic(atomicPayloads);

        const restoredCommPrefs = configMap.get('comm_prefs');
        if (restoredCommPrefs) {
            this._applyCommPrefsRecord(restoredCommPrefs);
        }

        await this.migrateOrdersClientCode();

        return { success: true };
    }
    // --- EXCEL BACKUP (LOCAL Y DRIVE) ---
    _normalizeExcelDate(dateVal) {
        if (dateVal === null || dateVal === undefined || dateVal === '') return '';
        if (typeof dateVal === 'number' && Number.isFinite(dateVal)) {
            if (typeof XLSX !== 'undefined' && XLSX.SSF && typeof XLSX.SSF.parse_date_code === 'function') {
                const parsed = XLSX.SSF.parse_date_code(dateVal);
                if (parsed && parsed.y && parsed.m && parsed.d) {
                    return `${parsed.y}-${String(parsed.m).padStart(2, '0')}-${String(parsed.d).padStart(2, '0')}`;
                }
            }
            const utcMs = Math.round((dateVal - 25569) * 86400 * 1000);
            const d = new Date(utcMs);
            if (!Number.isNaN(d.getTime())) {
                return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`;
            }
            return String(dateVal);
        }
        if (dateVal instanceof Date && !Number.isNaN(dateVal.getTime())) {
            return this._getLocalDateISO(dateVal);
        }
        let normalizedDate = String(dateVal).trim();
        if (normalizedDate.includes('/') && !normalizedDate.includes('-')) {
            const parts = normalizedDate.split('/');
            if (parts.length === 3) {
                const [day, month, year] = parts;
                normalizedDate = `${year.slice(0, 4)}-${month.padStart(2, '0')}-${day.padStart(2, '0')}`;
            }
        }
        if (normalizedDate.includes('T')) {
            normalizedDate = normalizedDate.split('T')[0];
        }
        return normalizedDate;
    }

    async _buildExcelBackupWorkbook() {
        const wb = XLSX.utils.book_new();
        const longCellWarnings = [];
        const checkLongCells = (rows, sheetName) => {
            if (!Array.isArray(rows)) return;
            rows.forEach((row, rIdx) => {
                if (!row || typeof row !== 'object') return;
                Object.keys(row).forEach(k => {
                    const v = row[k];
                    if (typeof v === 'string' && v.length > 32000) {
                        longCellWarnings.push(`${sheetName} fila ${rIdx + 2} (${k}: ${v.length} caracteres)`);
                    }
                });
            });
        };

        // 1. Clients Sheet
        const clients = await this.getClients();
        if (clients && clients.length > 0) {
            const clientRows = clients.map(c => {
                const copy = { ...c };
                delete copy.visitHistory;
                delete copy._extraCols;
                copy._visitHistoryJson = JSON.stringify(Array.isArray(c.visitHistory) ? c.visitHistory : []);
                if (Array.isArray(c._extraCols)) {
                    copy._extraColsJson = JSON.stringify(c._extraCols);
                }
                return copy;
            });
            checkLongCells(clientRows, 'Clientes');
            const wsClients = XLSX.utils.json_to_sheet(clientRows);
            XLSX.utils.book_append_sheet(wb, wsClients, "Clientes");
        }

        // 2. Orders Sheet
        const orders = await this.getOrders();
        if (orders && orders.length > 0) {
            const wsOrders = XLSX.utils.json_to_sheet(orders);
            XLSX.utils.book_append_sheet(wb, wsOrders, "Pedidos");
        }

        // 2.1 Departments Sheet
        const departments = await this.getDepartamentos();
        if (departments && departments.length > 0) {
            const wsDepts = XLSX.utils.json_to_sheet(departments);
            XLSX.utils.book_append_sheet(wb, wsDepts, "Departamentos");
        }

        // 2.2 Visit Notes & Alerts Sheet
        const visitNotes = await this.getVisitNotes();
        if (visitNotes && visitNotes.length > 0) {
            const wsVisitNotes = XLSX.utils.json_to_sheet(visitNotes);
            XLSX.utils.book_append_sheet(wb, wsVisitNotes, "NotasVisita");
        }

        // 2.3 Prospects Sheet (Posibles Clientes)
        const prospects = await this.getProspects();
        if (prospects && prospects.length > 0) {
            const prospectRows = prospects.map(p => {
                const row = {};
                Object.keys(p || {}).forEach(k => {
                    if (k === 'notesHistory') return;
                    const v = p[k];
                    row[k] = (v !== null && typeof v === 'object') ? JSON.stringify(v) : v;
                });
                row._notesJson = JSON.stringify(Array.isArray(p?.notesHistory) ? p.notesHistory : []);
                return row;
            });
            checkLongCells(prospectRows, 'PosiblesClientes');
            const wsProspects = XLSX.utils.json_to_sheet(prospectRows);
            XLSX.utils.book_append_sheet(wb, wsProspects, "PosiblesClientes");
        }

        // 3. Goal & History (Config) + Preferencias WhatsApp/Mail + Estados internos
        const [goals, salesHistory, invoiceHistory, goalsHistory, quarterlyGoalsV2, allConfig] = await Promise.all([
            this.db.get('config', 'goals'),
            this.db.get('config', 'sales_history'),
            this.db.get('config', 'invoice_history'),
            this.db.get('config', 'goals_history'),
            this.db.get('config', 'quarterly_goals_v2'),
            this.db.getAll('config')
        ]);
        const commPrefs = this._getCommPrefsRecord();
        await this.db.put('config', commPrefs);

        const configData = [
            { key: 'goals', value: JSON.stringify(goals || {}) },
            { key: 'sales_history', value: JSON.stringify(salesHistory || {}) },
            { key: 'invoice_history', value: JSON.stringify(invoiceHistory || {}) },
            { key: 'goals_history', value: JSON.stringify(goalsHistory || {}) },
            { key: 'quarterly_goals_v2', value: JSON.stringify(quarterlyGoalsV2 || {}) },
            { key: 'comm_prefs', value: JSON.stringify(commPrefs) }
        ];
        (allConfig || []).forEach(cfg => {
            if (!cfg || typeof cfg.key !== 'string') return;
            if (
                cfg.key.startsWith('annual_summary_done_') ||
                cfg.key.startsWith('annual_full_report_dismissed_') ||
                cfg.key.startsWith('autofill_done_') ||
                cfg.key === PROSPECTS_SYNC_META_KEY
            ) {
                configData.push({ key: cfg.key, value: JSON.stringify(cfg) });
            }
        });
        checkLongCells(configData, 'Config');
        const wsConfig = XLSX.utils.json_to_sheet(configData);
        XLSX.utils.book_append_sheet(wb, wsConfig, "Config");

        if (longCellWarnings.length > 0) {
            wb._backupWarning = `Atención: ${longCellWarnings.length} celda(s) superan 32.000 caracteres y Excel podría truncarlas (usa también la copia JSON en Google Drive): ${longCellWarnings.slice(0, 3).join(', ')}.`;
        }

        return wb;
    }

    async exportBackupToExcel() {
        try {
            const wb = await this._buildExcelBackupWorkbook();
            const warning = wb._backupWarning || null;
            XLSX.writeFile(wb, `Backup_Ventas_${this._getLocalDateISO()}.xlsx`);
            return warning ? { success: true, warning } : { success: true };
        } catch (error) {
            console.error("Export Error", error);
            return { success: false, message: error.message };
        }
    }

    async exportBackupToExcelDrive(url) {
        try {
            if (!url) throw new Error("URL de Google Drive no configurada.");
            const wb = await this._buildExcelBackupWorkbook();
            const warning = wb._backupWarning || null;
            const wbOut = XLSX.write(wb, { bookType: 'xlsx', type: 'base64' });
            const filename = `Backup_Ventas_${this._getLocalDateISO()}.xlsx`;

            const uploadJson = await this._safeFetchJson(url + '?action=save&filename=' + encodeURIComponent(filename), {
                method: 'POST',
                body: wbOut
            });

            if (uploadJson.status === 'success' || uploadJson.success) {
                return warning ? { success: true, filename, warning } : { success: true, filename };
            } else {
                throw new Error(uploadJson.message || "Error al guardar el archivo Excel en Drive");
            }
        } catch (error) {
            console.error("Export Excel to Drive Error", error);
            return { success: false, message: error.message };
        }
    }

    async importBackupFromExcel(file) {
        return new Promise((resolve) => {
            const reader = new FileReader();
            reader.onerror = () => {
                resolve({ success: false, message: (reader.error && reader.error.message) || "Error al leer el archivo Excel seleccionado." });
            };
            reader.onload = async (e) => {
                try {
                    const data = new Uint8Array(e.target.result);
                    const wb = XLSX.read(data, { type: 'array' });

                    // 1. Parsear y validar TODAS las hojas en memoria ANTES de tocar IndexedDB
                    let parsedClients = null;
                    if (wb.SheetNames.includes("Clientes")) {
                        const ws = wb.Sheets["Clientes"];
                        const clients = XLSX.utils.sheet_to_json(ws);
                        if (Array.isArray(clients) && clients.length > 0) {
                            parsedClients = clients
                                .filter(c => c && c.code !== undefined && String(c.code).trim() !== '')
                                .map(c => {
                                    const copy = { ...c, code: String(c.code).trim() };
                                    if (copy._visitHistoryJson !== undefined && copy._visitHistoryJson !== '') {
                                        try {
                                            const vh = typeof copy._visitHistoryJson === 'string'
                                                ? JSON.parse(copy._visitHistoryJson)
                                                : copy._visitHistoryJson;
                                            if (Array.isArray(vh)) copy.visitHistory = vh;
                                        } catch (err) {
                                            console.warn("Error parsing _visitHistoryJson:", err);
                                        }
                                    }
                                    if (copy._extraColsJson !== undefined && copy._extraColsJson !== '') {
                                        try {
                                            const ec = typeof copy._extraColsJson === 'string'
                                                ? JSON.parse(copy._extraColsJson)
                                                : copy._extraColsJson;
                                            if (Array.isArray(ec)) copy._extraCols = ec;
                                        } catch (err) {
                                            console.warn("Error parsing _extraColsJson:", err);
                                        }
                                    }
                                    delete copy._visitHistoryJson;
                                    delete copy._extraColsJson;
                                    delete copy.pendingSync;
                                    return copy;
                                });
                        }
                    }

                    let parsedOrders = null;
                    let renumberedCount = 0;
                    if (wb.SheetNames.includes("Pedidos")) {
                        const ws = wb.Sheets["Pedidos"];
                        const rawOrders = XLSX.utils.sheet_to_json(ws);
                        if (Array.isArray(rawOrders) && rawOrders.length > 0) {
                            const usedIdsByYear = new Map();
                            const maxIdByYear = new Map();
                            const prepped = rawOrders.map(o => {
                                const rawNum = o["Nº Pedido"] !== undefined ? o["Nº Pedido"] : (o["displayId"] !== undefined ? o["displayId"] : String(o.id || "").split('-').pop());
                                const parsedNum = parseInt(rawNum, 10);
                                const dateVal = o["Fecha"] !== undefined ? o["Fecha"] : (o["dateISO"] !== undefined ? o["dateISO"] : o["date"]);
                                const normalizedDate = this._normalizeExcelDate(dateVal);
                                const yearVal = getYearFromDate(normalizedDate) || new Date().getFullYear();
                                const validPositive = Number.isInteger(parsedNum) && parsedNum > 0;
                                if (validPositive) {
                                    const prevMax = maxIdByYear.get(yearVal) || 0;
                                    if (parsedNum > prevMax) maxIdByYear.set(yearVal, parsedNum);
                                }
                                return { raw: o, parsedNum, validPositive, normalizedDate, yearVal };
                            });

                            parsedOrders = prepped.map(({ raw: o, parsedNum, validPositive, normalizedDate, yearVal }) => {
                                if (!usedIdsByYear.has(yearVal)) usedIdsByYear.set(yearVal, new Set());
                                const usedSet = usedIdsByYear.get(yearVal);
                                let displayId = parsedNum;
                                if (!validPositive || usedSet.has(displayId)) {
                                    let nextId = (maxIdByYear.get(yearVal) || 0) + 1;
                                    while (usedSet.has(nextId)) nextId++;
                                    displayId = nextId;
                                    maxIdByYear.set(yearVal, displayId);
                                    renumberedCount++;
                                }
                                usedSet.add(displayId);

                                const shopVal = o["Cliente"] || o["shop"] || "";
                                const amountVal = parseFloat(o["Importe"] !== undefined ? o["Importe"] : o["amount"]) || 0;
                                const commentsVal = o["Comentarios"] || o["comments"] || "";

                                let isNewClient = false;
                                if (o["Nuevo Cliente?"] !== undefined) {
                                    isNewClient = o["Nuevo Cliente?"] === "SI" || o["Nuevo Cliente?"] === true;
                                } else if (o["persistedIsNewClient"] !== undefined) {
                                    isNewClient = o["persistedIsNewClient"] === true || o["persistedIsNewClient"] === "true";
                                }

                                const compositeId = `${yearVal}-${displayId}`;
                                const clientCodeVal = o["Código Cliente"] || o["clientCode"] || null;

                                return {
                                    id: compositeId,
                                    displayId,
                                    date: normalizedDate,
                                    dateISO: normalizedDate,
                                    shop: String(shopVal).trim(),
                                    clientCode: clientCodeVal ? String(clientCodeVal).trim() : null,
                                    amount: amountVal,
                                    noTampo: o.noTampo || '',
                                    noTampoAmount: parseFloat(o.noTampoAmount) || 0,
                                    facturadoTodo: o.facturadoTodo || '',
                                    comments: commentsVal,
                                    year: yearVal,
                                    persistedIsNewClient: isNewClient
                                };
                            });
                        }
                    }

                    let parsedDepartments = null;
                    if (wb.SheetNames.includes("Departamentos")) {
                        const ws = wb.Sheets["Departamentos"];
                        const departments = XLSX.utils.sheet_to_json(ws);
                        if (Array.isArray(departments) && departments.length > 0) {
                            parsedDepartments = departments;
                        }
                    }

                    let parsedNotes = null;
                    if (wb.SheetNames.includes("NotasVisita")) {
                        const ws = wb.Sheets["NotasVisita"];
                        const importedNotes = XLSX.utils.sheet_to_json(ws);
                        if (Array.isArray(importedNotes) && importedNotes.length > 0) {
                            parsedNotes = importedNotes.map(n => ({
                                ...n,
                                date: this._normalizeExcelDate(n.date),
                                alertDate: this._normalizeExcelDate(n.alertDate),
                                done: n.done === true || n.done === 'true' || n.done === 1
                            }));
                        }
                    }

                    let parsedProspects = null;
                    if (wb.SheetNames.includes("PosiblesClientes")) {
                        const ws = wb.Sheets["PosiblesClientes"];
                        const rawProspects = XLSX.utils.sheet_to_json(ws);
                        if (Array.isArray(rawProspects) && rawProspects.length > 0) {
                            parsedProspects = rawProspects
                                .filter(p => p && (p.name || p.id))
                                .map(p => {
                                    const copy = { ...p };
                                    if (copy._notesJson !== undefined && copy._notesJson !== '') {
                                        try {
                                            const parsedNotes = typeof copy._notesJson === 'string'
                                                ? JSON.parse(copy._notesJson)
                                                : copy._notesJson;
                                            if (Array.isArray(parsedNotes)) {
                                                copy.notesHistory = parsedNotes;
                                            } else if (parsedNotes && typeof parsedNotes === 'object') {
                                                if (Array.isArray(parsedNotes.notesHistory)) {
                                                    copy.notesHistory = parsedNotes.notesHistory;
                                                }
                                                if (parsedNotes.notes !== undefined && !copy.notes) {
                                                    copy.notes = parsedNotes.notes;
                                                }
                                            }
                                        } catch (err) {
                                            console.warn("Error parsing _notesJson:", err);
                                        }
                                    }
                                    delete copy._notesJson;
                                    return this._normalizeProspectRecord(copy, null, { preserveUpdatedAt: true });
                                });
                        }
                    }

                    const parsedConfigRecords = [];
                    let parsedCommPrefs = null;
                    if (wb.SheetNames.includes("Config")) {
                        const ws = wb.Sheets["Config"];
                        const configRows = XLSX.utils.sheet_to_json(ws);
                        for (const row of configRows) {
                            if (row.key && row.value) {
                                try {
                                    const parsedVal = JSON.parse(row.value);
                                    if (row.key === 'goals') {
                                        if (parsedVal && typeof parsedVal === 'object' && Object.keys(parsedVal).length > 0) {
                                            parsedConfigRecords.push(parsedVal.key ? parsedVal : { key: 'goals', ...parsedVal });
                                        }
                                    } else if (['sales_history', 'invoice_history', 'goals_history', 'quarterly_goals_v2'].includes(row.key)) {
                                        if (parsedVal && typeof parsedVal === 'object' && Object.keys(parsedVal).length > 0) {
                                            parsedConfigRecords.push(parsedVal.key ? parsedVal : { key: row.key, data: parsedVal });
                                        }
                                    } else if (row.key === 'comm_prefs') {
                                        parsedCommPrefs = { key: 'comm_prefs', ...parsedVal };
                                        parsedConfigRecords.push(parsedCommPrefs);
                                    } else if (
                                        row.key.startsWith('annual_summary_done_') ||
                                        row.key.startsWith('annual_full_report_dismissed_') ||
                                        row.key.startsWith('autofill_done_')
                                    ) {
                                        if (parsedVal && typeof parsedVal === 'object') {
                                            parsedConfigRecords.push({ ...parsedVal, key: row.key });
                                        }
                                    } else if (row.key === PROSPECTS_SYNC_META_KEY) {
                                        // Solo restaurar meta de posibles si el Excel incluye la hoja PosiblesClientes
                                        if (parsedProspects && parsedProspects.length > 0 && parsedVal && typeof parsedVal === 'object') {
                                            parsedConfigRecords.push({
                                                ...parsedVal,
                                                key: PROSPECTS_SYNC_META_KEY,
                                                pending: false
                                            });
                                        }
                                    }
                                } catch (err) {
                                    console.warn("Error parsing config", row.key, err);
                                }
                            }
                        }
                    }

                    const hasAnyValidData = Boolean(
                        (parsedClients && parsedClients.length > 0) ||
                        (parsedOrders && parsedOrders.length > 0) ||
                        (parsedDepartments && parsedDepartments.length > 0) ||
                        (parsedNotes && parsedNotes.length > 0) ||
                        (parsedProspects && parsedProspects.length > 0) ||
                        parsedConfigRecords.length > 0
                    );

                    if (!hasAnyValidData) {
                        resolve({ success: false, message: "El archivo Excel no contiene hojas válidas de copia de seguridad." });
                        return;
                    }

                    // 2. Aplicar cambios en IndexedDB en una sola transacción multi-store atómica
                    const atomicPayloads = [];
                    if (parsedClients && parsedClients.length > 0) {
                        atomicPayloads.push({ storeName: 'clients', items: parsedClients, mode: 'replace' });
                    }
                    if (parsedOrders && parsedOrders.length > 0) {
                        atomicPayloads.push({ storeName: 'orders', items: parsedOrders, mode: 'replace' });
                    }
                    if (parsedDepartments && parsedDepartments.length > 0) {
                        atomicPayloads.push({ storeName: 'departments', items: parsedDepartments, mode: 'replace' });
                    }
                    if (parsedProspects && parsedProspects.length > 0) {
                        atomicPayloads.push({ storeName: 'prospects', items: parsedProspects, mode: 'replace' });
                    }

                    const configPuts = [...parsedConfigRecords];
                    if (parsedNotes && parsedNotes.length > 0) {
                        configPuts.push({ key: 'visit_notes', data: parsedNotes });
                    }
                    if (configPuts.length > 0) {
                        atomicPayloads.push({ storeName: 'config', items: configPuts, mode: 'put' });
                    }
                    if (atomicPayloads.length > 0) {
                        await this.db.replaceStoresAtomic(atomicPayloads);
                    }

                    if (parsedCommPrefs) {
                        this._applyCommPrefsRecord(parsedCommPrefs);
                    }

                    if ((parsedClients && parsedClients.length > 0) || (parsedOrders && parsedOrders.length > 0)) {
                        await this.clearPendingClientOps();
                        if (typeof window !== 'undefined' && typeof window.onClientSyncQueueUpdated === 'function') {
                            window.onClientSyncQueueUpdated(0);
                        }
                        await this.migrateOrdersClientCode();
                    }

                    resolve({ success: true, renumberedCount });

                } catch (error) {
                    console.error("Import Error", error);
                    resolve({ success: false, message: error.message });
                }
            };
            reader.readAsArrayBuffer(file);
        });
    }
    async generateAnnualSummaryToDrive(year) {
        try {
            const targetYear = parseInt(year, 10);
            if (!targetYear || Number.isNaN(targetYear) || targetYear < 2000 || targetYear > 2100) {
                return { success: false, message: "Año no válido para el resumen anual (debe estar entre 2000 y 2100)." };
            }
            if (typeof XLSX === 'undefined') {
                return { success: false, message: "La librería Excel no está disponible todavía." };
            }
            console.log(`Generando resumen anual ${targetYear} para Drive...`);
            const wb = XLSX.utils.book_new();

            // --- HOJA 1: PEDIDOS ---
            const allOrders = await this.getOrders();
            const clients = await this.getClients();
            const lookup = this.buildClientLookup(clients);

            const currentYearOrders = allOrders.filter(o => {
                return getYearFromDate(o.dateISO || o.date) === targetYear;
            }).sort((a, b) => {
                const numA = a.displayId || parseInt(String(a.id).split('-').pop(), 10) || 0;
                const numB = b.displayId || parseInt(String(b.id).split('-').pop(), 10) || 0;
                return numA - numB;
            });

            const ordersSheetData = currentYearOrders.map(o => {
                const client = this.resolveClientForOrder(o, lookup) || {};
                return {
                    "Nº Pedido": o.displayId || String(o.id).split('-').pop(),
                    "Fecha": o.dateISO || o.date,
                    "Código Cliente": client.code || o.clientCode || "---",
                    "Cliente": client.name || o.shop || o["Cliente"],
                    "Importe": o.amount !== undefined ? o.amount : o["Importe"],
                    "Población": client.location || "---",
                    "Provincia": client.province || "---",
                    "Nuevo Cliente?": (o.persistedIsNewClient || o["Nuevo Cliente?"] === "SI") ? "SI" : "NO",
                    "Comentarios": o.comments || o["Comentarios"] || ""
                };
            });

            const wsOrders = XLSX.utils.json_to_sheet(ordersSheetData);
            XLSX.utils.book_append_sheet(wb, wsOrders, "Pedidos");

            // --- HOJA 2: RESUMEN POR PROVINCIA Y TOTALES ---
            const PROVINCES_TO_SHOW = ['ASTURIAS', 'CANTABRIA', 'LEÓN', 'GALICIA'];
            const statsByProv = {};
            PROVINCES_TO_SHOW.forEach(p => statsByProv[p] = { Provincia: p, "Ventas Totales": 0, "Nº Pedidos": 0, "Ticket Medio": 0 });

            let totalVentasYear = 0;
            currentYearOrders.forEach(o => {
                const amt = parseFloat(o.amount !== undefined ? o.amount : o["Importe"]) || 0;
                totalVentasYear += amt;
                const client = this.resolveClientForOrder(o, lookup);
                if (client && client.province) {
                    let prov = client.province.trim().toUpperCase();
                    if (prov === 'LEON') prov = 'LEÓN';
                    if (prov === 'PALENCIA' || prov === 'ZAMORA') prov = 'LEÓN';
                    if (
                        prov === 'LUGO' ||
                        prov === 'A CORUÑA' ||
                        prov === 'CORUÑA' ||
                        prov === 'LA CORUÑA' ||
                        prov === 'OURENSE' ||
                        prov === 'ORENSE' ||
                        prov === 'PONTEVEDRA'
                    ) {
                        prov = 'GALICIA';
                    }

                    if (statsByProv[prov]) {
                        statsByProv[prov]["Ventas Totales"] += amt;
                        statsByProv[prov]["Nº Pedidos"] += 1;
                    }
                }
            });

            PROVINCES_TO_SHOW.forEach(p => {
                if (statsByProv[p]["Nº Pedidos"] > 0) {
                    statsByProv[p]["Ticket Medio"] = statsByProv[p]["Ventas Totales"] / statsByProv[p]["Nº Pedidos"];
                }
            });

            const resumenData = Object.values(statsByProv);
            // Añadir fila de totales generales (protegiendo división por cero si no hay pedidos)
            const avgOrderTicket = currentYearOrders.length > 0 ? (totalVentasYear / currentYearOrders.length) : 0;
            resumenData.push({ Provincia: "TOTAL GENERAL", "Ventas Totales": totalVentasYear, "Nº Pedidos": currentYearOrders.length, "Ticket Medio": avgOrderTicket });

            // Clientes nuevos únicos en el año
            const newClientKeys = new Set();
            currentYearOrders.forEach(o => {
                if (o.persistedIsNewClient || o["Nuevo Cliente?"] === "SI") {
                    const matched = this.resolveClientForOrder(o, lookup);
                    const code = matched?.code || o.clientCode || '';
                    const key = code ? `code_${String(code).trim()}` : `shop_${normalizeTextKey(matched?.name || o.shop || o["Cliente"] || '')}`;
                    if (key && key !== 'shop_') newClientKeys.add(key);
                }
            });
            const newClientsCount = newClientKeys.size;
            resumenData.push({});
            resumenData.push({ Provincia: "Clientes Nuevos en el Año", "Ventas Totales": newClientsCount });

            const wsResumen = XLSX.utils.json_to_sheet(resumenData);
            XLSX.utils.book_append_sheet(wb, wsResumen, "Resumen Provincias");

            // --- HOJA 3: RANKING CLIENTES ---
            const ranking = await this.getYearlyRanking(targetYear);
            const rankingRows = ranking.map(r => ({
                "Puesto": r.rank,
                "Cliente": r.name,
                "Importe Total": r.amount
            }));
            const wsRanking = XLSX.utils.json_to_sheet(rankingRows);
            XLSX.utils.book_append_sheet(wb, wsRanking, "Ranking Clientes");

            // --- HOJA 4: VISTA FACTURA (HISTÓRICO) ---
            const invoiceHistory = await this.getInvoiceHistory();
            const months = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];
            const facturaYears = Object.keys(invoiceHistory).sort();

            const facturaRows = months.map((m, mIdx) => {
                const row = { "MES": m };
                facturaYears.forEach(y => {
                    row[y] = (Array.isArray(invoiceHistory[y]) && invoiceHistory[y][mIdx]) || 0;
                });
                return row;
            });
            const wsFactura = XLSX.utils.json_to_sheet(facturaRows);
            XLSX.utils.book_append_sheet(wb, wsFactura, "Vista Factura");

            // --- HOJA 5: VISTA VENTAS (HISTÓRICO) ---
            const salesHistory = await this.getSalesHistory();
            const salesYears = Object.keys(salesHistory).sort();

            const salesRows = months.map((m, mIdx) => {
                const row = { "MES": m };
                salesYears.forEach(y => {
                    row[y] = (Array.isArray(salesHistory[y]) && salesHistory[y][mIdx]) || 0;
                });
                return row;
            });
            const wsSales = XLSX.utils.json_to_sheet(salesRows);
            XLSX.utils.book_append_sheet(wb, wsSales, "Vista Ventas");

            // --- ENVIO A DRIVE ---
            const wbOut = XLSX.write(wb, { bookType: 'xlsx', type: 'base64' });
            const filename = `Resumen_${targetYear}.xlsx`;

            // Usar la URL guardada en localStorage o el respaldo DEFAULT_SCRIPT_URL (common.js)
            let scriptUrl = (localStorage.getItem('apps_script_url') || '').trim();
            if (!scriptUrl || scriptUrl.includes('/edit')) {
                scriptUrl = (typeof DEFAULT_SCRIPT_URL !== 'undefined' ? DEFAULT_SCRIPT_URL : (typeof GOOGLE_SCRIPT_URL !== 'undefined' ? GOOGLE_SCRIPT_URL : '')).trim();
            }

            if (!scriptUrl || scriptUrl.includes('/edit')) {
                throw new Error("URL de Google Drive no configurada correctamente.");
            }

            const uploadUrl = `${scriptUrl}?action=save&filename=${encodeURIComponent(filename)}`;
            const json = await this._safeFetchJson(uploadUrl, {
                method: 'POST',
                body: wbOut
            });

            if (json.status === 'success' || json.success) {
                console.log(`Resumen ${targetYear} guardado con éxito en Drive.`);
                return { success: true, filename, year: targetYear };
            } else {
                throw new Error(json.message || "Error al subir resumen a Drive");
            }

        } catch (error) {
            console.error("Error generating annual summary:", error);
            return { success: false, message: error.message };
        }
    }

    async checkAndAutoGenerateAnnualSummary() {
        if (this._annualSummaryInFlight) return { triggered: false, inFlight: true };
        const now = new Date();
        // Solo se dispara automáticamente en enero para el año ya cerrado
        if (now.getMonth() !== 0) return { triggered: false };
        if (typeof navigator !== 'undefined' && navigator.onLine === false) return { triggered: false };
        if (typeof XLSX === 'undefined') return { triggered: false };

        this._annualSummaryInFlight = true;
        try {
            const targetYear = now.getFullYear() - 1;
            const doneKey = `annual_summary_done_${targetYear}`;
            const alreadyDone = await this.db.get('config', doneKey);
            if (alreadyDone && alreadyDone.done) return { triggered: false, skipped: true };

            const orders = await this.getOrders();
            const hasOrdersInYear = Array.isArray(orders) && orders.some(o => getYearFromDate(o.dateISO || o.date) === targetYear);
            if (!hasOrdersInYear) return { triggered: false, empty: true };

            const res = await this.generateAnnualSummaryToDrive(targetYear);
            if (res && res.success) {
                await this.db.put('config', {
                    key: doneKey,
                    done: true,
                    filename: res.filename,
                    year: targetYear,
                    timestamp: now.toISOString()
                });
            }
            return { triggered: true, ...res };
        } finally {
            this._annualSummaryInFlight = false;
        }
    }

    async getVipClientsAtRisk() {
        try {
            const clients = await this.getClients();
            const orders = await this.getOrders();
            const today = new Date();
            const lookup = this.buildClientLookup(clients);

            const ordersByClientKey = {};
            orders.forEach(o => {
                const matched = this.resolveClientForOrder(o, lookup);
                const key = matched ? `code_${matched.code}` : `shop_${normalizeTextKey(o.shop)}`;
                if (!ordersByClientKey[key]) ordersByClientKey[key] = [];
                ordersByClientKey[key].push(o);
            });

            const vipCandidates = [];

            clients.forEach(client => {
                const key = `code_${client.code}`;
                const fallbackKey = `shop_${normalizeTextKey(client.name)}`;
                const rawClientOrders = ordersByClientKey[key] || ordersByClientKey[fallbackKey] || [];
                const clientOrders = rawClientOrders
                    .filter(o => o.date || o.dateISO)
                    .map(o => ({
                        date: new Date(o.dateISO || o.date),
                        amount: parseFloat(o.amount) || 0
                    }))
                    .sort((a, b) => a.date - b.date);

                if (clientOrders.length === 0) return;

                const totalAmount = clientOrders.reduce((s, o) => s + o.amount, 0);
                const avgAmount = totalAmount / clientOrders.length;
                const lastOrder = clientOrders[clientOrders.length - 1];
                const daysSince = Math.floor((today - lastOrder.date) / (1000 * 60 * 60 * 24));

                let avgFreq = 90;
                if (clientOrders.length >= 2) {
                    const gaps = [];
                    for (let i = 1; i < clientOrders.length; i++) {
                        const diffDays = Math.floor((clientOrders[i].date - clientOrders[i - 1].date) / (1000 * 60 * 60 * 24));
                        if (diffDays > 0) gaps.push(diffDays);
                    }
                    if (gaps.length > 0) {
                        avgFreq = Math.round(gaps.reduce((s, g) => s + g, 0) / gaps.length);
                    }
                }

                // Criterio VIP en riesgo: Alto volumen (avg >= 250€ o total >= 800€) y atrasado >= max(60, freq * 1.6)
                const isHighVolume = avgAmount >= 250 || totalAmount >= 800 || clientOrders.length >= 3;
                const minOverdueThreshold = Math.max(60, Math.round(avgFreq * 1.6));
                const isOverdue = daysSince >= minOverdueThreshold;

                if (isHighVolume && isOverdue) {
                    vipCandidates.push({
                        client,
                        name: client.name,
                        code: client.code,
                        phone: client.phone || '',
                        location: client.location || client.province || '',
                        avgAmount,
                        totalAmount,
                        orderCount: clientOrders.length,
                        lastOrderDate: lastOrder.date,
                        daysSince,
                        avgFreq,
                        overdueDays: daysSince - avgFreq
                    });
                }
            });

            vipCandidates.sort((a, b) => b.totalAmount - a.totalAmount);
            return vipCandidates.slice(0, 5);
        } catch (e) {
            console.error('Error calculando clientes VIP en riesgo:', e);
            return [];
        }
    }
}
// End DataManager

// Global Instance
const dataManager = new DataManager();
