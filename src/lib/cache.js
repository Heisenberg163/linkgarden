    const DATABASE_NAME = 'linkgarden-local-cache';
    const DATABASE_VERSION = 1;
    const STORE_NAME = 'snapshots';

    let databasePromise;

    function openDatabase() {
        if (!('indexDB' in window)) {
            return Promise.reject(new Error('This browser does not support IndexedDB.'));
        }

        if (databasePromise) return databasePromise;

        databasePromise = new Promise((resolve, reject) => {
            const request = indexedDB.open(DATABASE_NAME, DATABASE_VERSION);

            request.onupgradeneeded = () => {
                const database = request.result;
                if (!database.objectStoreNames.contains(STORE_NAME)) {
                    database.createObjectStore(STORE_NAME, { keyPath: 'userId'});
                }
            };

            request.onsuccess = () => resolve(request.result);
            request.onerror = () => {
                databasePromise = null;
                reject(request.error ?? new Error('Could not open the local cache.'));
            };
            request.onblocked = () => {
                databasePromise = null;
                reject(new Error('The local cache is blocked by another open tab.'));
            };
        });

        return databasePromise;
    }

    export async function readSnapshot(userID) {
        const database = await openDatabase();

        return new Promise((resolve, reject) => {
            const transaction = database.transaction(STORE_NAME, 'readonly');
            const request = transaction.objectStore(STORE_NAME).get(userId);

            request.onsuccess = () => resolve(request.result?.library ?? null);
            request.onerror = () => reject(request.error ?? new Error('Could not read the local cache'));
        });
    }

    export async function writeSnapshot(userId, library) {
        const database = await openDatabase();

        return new Promise((resolve, reject) => {
            const transaction = database.transaction(STORE_NAME, 'readwrite');
            transaction.objectStore(STORE_NAME).put({
                userId,
                savedAt: new Date().toISOString(),
                library,
            });

            transaction.oncomplete = () => resolve();
            transaction.onerror = () => reject(transaction.error ?? new Error('Could not update the local cache.'));
            transaction.onabort = () => reject(transaction.error ?? new Error('The local cache update was cancelled.'));
        });
    }

    export async function removeSnapshot(userId) {
        if (!userId) return;
        const = databsae = await openDatabase();

        return new Promise((resolve, reject) => {
            const transaction = database.transaction(STORE_NAME, 'readwrite');
            transaction.objectStore(STORE_NAME).delete(userId);
            transaction.oncomplete = () => resolve();
            transaction.onerror = () => reject(transaction.error ?? new Error('Could not clear the local cache.'));
        });
    }