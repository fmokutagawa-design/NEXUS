// IndexedDB utilities for persisting File System Access API handles

const DB_NAME = 'NovelEditorDB';
const DB_VERSION = 1;
const STORE_NAME = 'fileHandles';

/**
 * Open IndexedDB database
 */
const openDB = () => {
    return new Promise((resolve, reject) => {
        const request = indexedDB.open(DB_NAME, DB_VERSION);

        request.onerror = () => reject(request.error);
        request.onsuccess = () => resolve(request.result);

        request.onupgradeneeded = (event) => {
            const db = event.target.result;
            if (!db.objectStoreNames.contains(STORE_NAME)) {
                db.createObjectStore(STORE_NAME);
            }
        };
    });
};

/**
 * Save project handle to IndexedDB
 */
export const saveProjectHandle = async (handle) => {
    try {
        const db = await openDB();
        const transaction = db.transaction(STORE_NAME, 'readwrite');
        const store = transaction.objectStore(STORE_NAME);

        await store.put(handle, 'projectHandle');

        return new Promise((resolve, reject) => {
            transaction.oncomplete = () => resolve();
            transaction.onerror = () => reject(transaction.error);
        });
    } catch (error) {
        console.error('Failed to save project handle:', error);
        throw error;
    }
};

/**
 * Load project handle from IndexedDB
 */
export const loadProjectHandle = async () => {
    try {
        const db = await openDB();
        const transaction = db.transaction(STORE_NAME, 'readonly');
        const store = transaction.objectStore(STORE_NAME);
        const request = store.get('projectHandle');

        return new Promise((resolve, reject) => {
            request.onsuccess = () => resolve(request.result);
            request.onerror = () => reject(request.error);
        });
    } catch (error) {
        console.error('Failed to load project handle:', error);
        return null;
    }
};

/**
 * Clear project handle from IndexedDB
 */
export const clearProjectHandle = async () => {
    try {
        const db = await openDB();
        const transaction = db.transaction(STORE_NAME, 'readwrite');
        const store = transaction.objectStore(STORE_NAME);

        await store.delete('projectHandle');

        return new Promise((resolve, reject) => {
            transaction.oncomplete = () => resolve();
            transaction.onerror = () => reject(transaction.error);
        });
    } catch (error) {
        console.error('Failed to clear project handle:', error);
        throw error;
    }
};

const STANDALONE_DRAFT_KEY = 'standaloneDraft';

export async function saveStandaloneDraft(text) {
    const db = await openDB();
    try {
        await new Promise((resolve, reject) => {
            const transaction = db.transaction(STORE_NAME, 'readwrite');
            transaction.oncomplete = () => resolve();
            transaction.onabort = () => reject(transaction.error || new Error('Draft save aborted'));
            transaction.objectStore(STORE_NAME).put(text, STANDALONE_DRAFT_KEY);
        });
    } finally {
        db.close();
    }
}

export async function loadStandaloneDraft() {
    const db = await openDB();
    try {
        return await new Promise((resolve, reject) => {
            const request = db.transaction(STORE_NAME, 'readonly').objectStore(STORE_NAME).get(STANDALONE_DRAFT_KEY);
            request.onsuccess = () => resolve(request.result);
            request.onerror = () => reject(request.error);
        });
    } finally {
        db.close();
    }
}
