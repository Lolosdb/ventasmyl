class LocalDB {
    constructor(dbName = 'AppVentasDB', version = 3) { // Upgraded to v3
        this.dbName = dbName;
        this.version = version;
        this.db = null;
        this._initPromise = null;
    }

    async init() {
        if (this.db) return this.db;
        if (this._initPromise) return this._initPromise;

        this._initPromise = new Promise((resolve, reject) => {
            const request = indexedDB.open(this.dbName, this.version);

            request.onerror = (event) => {
                console.error('Error opening DB', event);
                this._initPromise = null;
                reject(request.error || new Error('Error opening DB'));
            };

            request.onblocked = (event) => {
                console.warn('DB open/upgrade blocked by another connection', event);
                this._initPromise = null;
                reject(new Error('La base de datos está bloqueada por otra pestaña abierta. Cierra otras instancias e inténtalo de nuevo.'));
            };

            request.onsuccess = (event) => {
                this.db = event.target.result;
                this.db.onversionchange = () => {
                    console.warn('DB version change detected, closing connection...');
                    if (this.db) {
                        this.db.close();
                        this.db = null;
                    }
                    this._initPromise = null;
                };
                this.db.onclose = () => {
                    this.db = null;
                    this._initPromise = null;
                };
                this._initPromise = null;
                console.log('DB Opened successfully');
                resolve(this.db);
            };

            request.onupgradeneeded = (event) => {
                const db = event.target.result;

                // Clients Store
                if (!db.objectStoreNames.contains('clients')) {
                    const clientsStore = db.createObjectStore('clients', { keyPath: 'code' });
                    clientsStore.createIndex('name', 'name', { unique: false });
                }

                // Orders Store
                if (!db.objectStoreNames.contains('orders')) {
                    const ordersStore = db.createObjectStore('orders', { keyPath: 'id', autoIncrement: true });
                    ordersStore.createIndex('date', 'date', { unique: false });
                    ordersStore.createIndex('clientCode', 'clientCode', { unique: false });
                    ordersStore.createIndex('shop', 'shop', { unique: false }); // Store Name denormalized for easier search
                }

                // Config/Meta Store (for goals, last import date, etc.)
                if (!db.objectStoreNames.contains('config')) {
                    db.createObjectStore('config', { keyPath: 'key' });
                }

                // Departments Store (New in v2)
                if (!db.objectStoreNames.contains('departments')) {
                    db.createObjectStore('departments', { keyPath: 'id' });
                }

                // Prospects Store (Posibles Clientes - New in v3)
                if (!db.objectStoreNames.contains('prospects')) {
                    const prospectsStore = db.createObjectStore('prospects', { keyPath: 'id' });
                    prospectsStore.createIndex('region', 'region', { unique: false });
                    prospectsStore.createIndex('status', 'status', { unique: false });
                }
            };
        });

        return this._initPromise;
    }

    async _ensureDbReady() {
        if (!this.db) {
            await this.init();
        }
        if (!this.db) {
            throw new Error('La base de datos local no está inicializada.');
        }
        return this.db;
    }

    // Generic Add/Put
    async put(storeName, data, key = null) {
        const db = await this._ensureDbReady();
        return new Promise((resolve, reject) => {
            const transaction = db.transaction([storeName], 'readwrite');
            const store = transaction.objectStore(storeName);
            const hasKey = key !== undefined && key !== null;
            const request = hasKey ? store.put(data, key) : store.put(data);
            let resultValue = undefined;

            request.onsuccess = () => {
                resultValue = request.result;
            };
            request.onerror = () => reject(request.error);
            transaction.oncomplete = () => resolve(resultValue);
            transaction.onerror = (e) => reject(transaction.error || e.target?.error || new Error('Error en transacción'));
            transaction.onabort = () => reject(transaction.error || new Error('Transacción abortada'));
        });
    }

    /**
     * Generic Delete.
     * Solo en 'orders' (autoIncrement antiguo) se intenta equivalencia string/number.
     */
    async delete(storeName, key) {
        const db = await this._ensureDbReady();
        return new Promise((resolve, reject) => {
            const transaction = db.transaction([storeName], 'readwrite');
            const store = transaction.objectStore(storeName);

            transaction.oncomplete = () => resolve();
            transaction.onerror = (e) => reject(transaction.error || e.target?.error || e);
            transaction.onabort = () => reject(transaction.error || new Error('Transacción abortada'));

            if (storeName !== 'orders') {
                store.delete(key);
                return;
            }

            const checkReq = store.getKey(key);
            checkReq.onsuccess = () => {
                if (checkReq.result !== undefined) {
                    store.delete(checkReq.result);
                } else if (typeof key === 'string' && /^\d+$/.test(key.trim())) {
                    store.delete(Number(key.trim()));
                } else if (typeof key === 'number') {
                    store.delete(String(key));
                } else {
                    store.delete(key);
                }
            };
            checkReq.onerror = () => reject(checkReq.error);
        });
    }

    // Generic Get
    async get(storeName, key) {
        const db = await this._ensureDbReady();
        return new Promise((resolve, reject) => {
            const transaction = db.transaction([storeName], 'readonly');
            const store = transaction.objectStore(storeName);
            const request = store.get(key);

            request.onsuccess = () => resolve(request.result);
            request.onerror = () => reject(request.error);
            transaction.onabort = () => reject(transaction.error || new Error('Transacción abortada'));
        });
    }

    // Generic GetAll
    async getAll(storeName) {
        const db = await this._ensureDbReady();
        return new Promise((resolve, reject) => {
            const transaction = db.transaction([storeName], 'readonly');
            const store = transaction.objectStore(storeName);
            const request = store.getAll();

            request.onsuccess = () => resolve(request.result);
            request.onerror = () => reject(request.error);
            transaction.onabort = () => reject(transaction.error || new Error('Transacción abortada'));
        });
    }

    // Bulk Add (for Excel import)
    async bulkPut(storeName, dataArray) {
        const items = Array.isArray(dataArray) ? dataArray : [];
        if (items.length === 0) return;
        const db = await this._ensureDbReady();
        return new Promise((resolve, reject) => {
            const transaction = db.transaction([storeName], 'readwrite');
            const store = transaction.objectStore(storeName);

            transaction.oncomplete = () => resolve();
            transaction.onerror = (e) => reject(transaction.error || e.target?.error || e);
            transaction.onabort = (e) => reject(transaction.error || e.target?.error || new Error('Transacción abortada'));

            items.forEach(item => {
                store.put(item);
            });
        });
    }

    // Atomic Replace Store (clear + put all items in a single readwrite transaction)
    async replaceStore(storeName, items) {
        const list = Array.isArray(items) ? items : [];
        const db = await this._ensureDbReady();
        return new Promise((resolve, reject) => {
            const transaction = db.transaction([storeName], 'readwrite');
            const store = transaction.objectStore(storeName);

            transaction.oncomplete = () => resolve(list.length);
            transaction.onerror = (e) => reject(transaction.error || e.target?.error || e);
            transaction.onabort = (e) => reject(transaction.error || e.target?.error || new Error('Transacción abortada'));

            store.clear();
            list.forEach(item => {
                store.put(item);
            });
        });
    }

    // Atomic Multi-Store Replace/Put in a single readwrite transaction
    // storePayloads: [{ storeName, items, mode?: 'replace' | 'put' }, ...]
    async replaceStoresAtomic(storePayloads) {
        const payloads = Array.isArray(storePayloads)
            ? storePayloads.filter(p => p && p.storeName)
            : [];
        if (payloads.length === 0) return;

        const storeNames = Array.from(new Set(payloads.map(p => p.storeName)));
        const db = await this._ensureDbReady();

        return new Promise((resolve, reject) => {
            const transaction = db.transaction(storeNames, 'readwrite');

            transaction.oncomplete = () => resolve();
            transaction.onerror = (e) => reject(transaction.error || e.target?.error || new Error('Error en transacción multi-store'));
            transaction.onabort = (e) => reject(transaction.error || e.target?.error || new Error('Transacción multi-store abortada'));

            payloads.forEach(payload => {
                const store = transaction.objectStore(payload.storeName);
                const list = Array.isArray(payload.items) ? payload.items : [];
                if (payload.mode !== 'put') {
                    store.clear();
                }
                list.forEach(item => {
                    store.put(item);
                });
            });
        });
    }

    // Clear Store
    async clearStore(storeName) {
        const db = await this._ensureDbReady();
        return new Promise((resolve, reject) => {
            const transaction = db.transaction([storeName], 'readwrite');
            const store = transaction.objectStore(storeName);
            const request = store.clear();

            request.onerror = () => reject(request.error);
            transaction.oncomplete = () => resolve();
            transaction.onerror = (e) => reject(transaction.error || e.target?.error || new Error('Error en transacción'));
            transaction.onabort = () => reject(transaction.error || new Error('Transacción abortada'));
        });
    }
}
