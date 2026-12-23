class LocalDB {
    constructor(dbName = 'AppVentasDB', version = 3) { // Upgraded to v3
        this.dbName = dbName;
        this.version = version;
        this.db = null;
    }

    async init() {
        return new Promise((resolve, reject) => {
            const request = indexedDB.open(this.dbName, this.version);

            request.onerror = (event) => {
                console.error('Error opening DB', event);
                reject(request.error || new Error('Error opening DB'));
            };

            request.onblocked = (event) => {
                console.warn('DB open/upgrade blocked by another connection', event);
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
                };
                this.db.onclose = () => {
                    this.db = null;
                };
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
    }

    _ensureDb(reject) {
        if (!this.db) {
            const err = new Error('La base de datos local no está inicializada.');
            if (typeof reject === 'function') reject(err);
            return false;
        }
        return true;
    }

    // Generic Add/Put
    async put(storeName, data, key = null) {
        return new Promise((resolve, reject) => {
            if (!this._ensureDb(reject)) return;
            const transaction = this.db.transaction([storeName], 'readwrite');
            const store = transaction.objectStore(storeName);
            const request = key ? store.put(data, key) : store.put(data);

            request.onsuccess = () => resolve(request.result);
            request.onerror = () => reject(request.error);
            transaction.onabort = () => reject(transaction.error || new Error('Transacción abortada'));
        });
    }

    /**
     * Generic Delete.
     * En 'orders' (autoIncrement), las claves antiguas pueden ser numéricas mientras
     * los callers pasan String(id); si la clave exacta no existe y representa dígitos,
     * se intenta el borrado con la clave numérica (y viceversa) dentro de la misma transacción.
     */
    async delete(storeName, key) {
        return new Promise((resolve, reject) => {
            if (!this._ensureDb(reject)) return;
            const transaction = this.db.transaction([storeName], 'readwrite');
            const store = transaction.objectStore(storeName);

            transaction.oncomplete = () => resolve();
            transaction.onerror = (e) => reject(transaction.error || e.target?.error || e);
            transaction.onabort = () => reject(transaction.error || new Error('Transacción abortada'));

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
        return new Promise((resolve, reject) => {
            if (!this._ensureDb(reject)) return;
            const transaction = this.db.transaction([storeName], 'readonly');
            const store = transaction.objectStore(storeName);
            const request = store.get(key);

            request.onsuccess = () => resolve(request.result);
            request.onerror = () => reject(request.error);
            transaction.onabort = () => reject(transaction.error || new Error('Transacción abortada'));
        });
    }

    // Generic GetAll
    async getAll(storeName) {
        return new Promise((resolve, reject) => {
            if (!this._ensureDb(reject)) return;
            const transaction = this.db.transaction([storeName], 'readonly');
            const store = transaction.objectStore(storeName);
            const request = store.getAll();

            request.onsuccess = () => resolve(request.result);
            request.onerror = () => reject(request.error);
            transaction.onabort = () => reject(transaction.error || new Error('Transacción abortada'));
        });
    }

    // Bulk Add (for Excel import)
    async bulkPut(storeName, dataArray) {
        return new Promise((resolve, reject) => {
            if (!this._ensureDb(reject)) return;
            const items = Array.isArray(dataArray) ? dataArray : [];
            if (items.length === 0) {
                resolve();
                return;
            }
            const transaction = this.db.transaction([storeName], 'readwrite');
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
        return new Promise((resolve, reject) => {
            if (!this._ensureDb(reject)) return;
            const list = Array.isArray(items) ? items : [];
            const transaction = this.db.transaction([storeName], 'readwrite');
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

    // Clear Store
    async clearStore(storeName) {
        return new Promise((resolve, reject) => {
            if (!this._ensureDb(reject)) return;
            const transaction = this.db.transaction([storeName], 'readwrite');
            const store = transaction.objectStore(storeName);
            const request = store.clear();

            request.onsuccess = () => resolve();
            request.onerror = () => reject(request.error);
            transaction.onabort = () => reject(transaction.error || new Error('Transacción abortada'));
        });
    }
}
