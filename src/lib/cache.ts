import type { AppData, User } from '../types';

/**
 * Salinan data terakhir di perangkat (IndexedDB), agar aplikasi langsung terbuka dan tetap bisa dibaca
 * saat sinyal hilang. localStorage tidak dipakai lagi: batasnya ~5 MB dan menulisnya memblokir layar.
 */
export interface CachedSession { user: User; snap: string; data: AppData }

const DB = 'mbm', STORE = 'cache', KEY = 'session';

function withStore<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T | null> {
  return new Promise((resolve) => {
    try {
      const open = indexedDB.open(DB, 1);
      open.onupgradeneeded = () => open.result.createObjectStore(STORE);
      open.onerror = () => resolve(null);
      open.onblocked = () => resolve(null);
      open.onsuccess = () => {
        const db = open.result;
        try {
          const tx = db.transaction(STORE, mode);
          const rq = fn(tx.objectStore(STORE));
          tx.oncomplete = () => { db.close(); resolve(rq.result ?? null); };
          tx.onerror = tx.onabort = () => { db.close(); resolve(null); };
        } catch { db.close(); resolve(null); }
      };
    } catch { resolve(null); } // mode privat / IndexedDB tidak tersedia: berjalan tanpa cache
  });
}

export const readCache = () => withStore<CachedSession>('readonly', (s) => s.get(KEY));
export const writeCache = (c: CachedSession) => withStore('readwrite', (s) => s.put(c, KEY));
export const clearCache = () => withStore('readwrite', (s) => s.delete(KEY));
