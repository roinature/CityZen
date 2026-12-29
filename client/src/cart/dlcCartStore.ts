/**
 * Persists user-installed DLC .cart.png blobs in IndexedDB so DLCs imported from
 * the Carts Registry or from a local .cart.png file stay mounted across reloads.
 */

const DB_NAME = 'cityzen-dlc-carts';
const STORE_NAME = 'carts';
const DB_VERSION = 1;

export interface StoredDlcCart {
  id: string;
  bytes: Uint8Array;
  installedAt: number;
}

function openDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  return new Promise(resolve => {
    try {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME, { keyPath: 'id' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function saveInstalledDlcCart(id: string, bytes: Uint8Array): Promise<void> {
  const db = await openDb();
  if (!db) return;
  await new Promise<void>(resolve => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put({ id, bytes, installedAt: Date.now() } satisfies StoredDlcCart);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
      tx.onabort = () => resolve();
    } catch {
      resolve();
    }
  });
  db.close();
}

export async function loadInstalledDlcCarts(): Promise<StoredDlcCart[]> {
  const db = await openDb();
  if (!db) return [];
  const rows = await new Promise<StoredDlcCart[]>(resolve => {
    try {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).getAll();
      req.onsuccess = () => resolve(Array.isArray(req.result) ? (req.result as StoredDlcCart[]) : []);
      req.onerror = () => resolve([]);
    } catch {
      resolve([]);
    }
  });
  db.close();
  return rows;
}
