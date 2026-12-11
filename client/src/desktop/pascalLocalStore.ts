/**
 * Pascal projects kept in the browser, for the web build's in-browser editor.
 *
 * CityZen and the editor page at `pascal/index.html` share one origin, so both
 * read and write this IndexedDB store; no Pascal server is involved. This file
 * is also compiled into the editor page (pascal-embed), so it must stay free of
 * other CityZen imports.
 */

export interface LocalPascalScene {
  id: string;
  name: string;
  version: number;
  graph: { nodes: Record<string, unknown>; rootNodeIds: readonly string[] } & Record<string, unknown>;
  updatedAt: number;
}

const DB_NAME = 'cityzen-pascal-local';
const STORE = 'scenes';

let opening: Promise<IDBDatabase> | undefined;

function open(): Promise<IDBDatabase> {
  opening ??= new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE, { keyPath: 'id' });
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => {
      opening = undefined;
      reject(request.error ?? new Error('Could not open the local building store'));
    };
  });
  return opening;
}

async function run<T>(mode: IDBTransactionMode, work: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await open();
  return new Promise((resolve, reject) => {
    const request = work(db.transaction(STORE, mode).objectStore(STORE));
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('Local building store request failed'));
  });
}

export function getLocalScene(id: string): Promise<LocalPascalScene | undefined> {
  return run('readonly', store => store.get(id) as IDBRequest<LocalPascalScene | undefined>);
}

export async function putLocalScene(scene: LocalPascalScene): Promise<void> {
  await run('readwrite', store => store.put(scene));
}

/** Stores a new revision of a project's graph and returns its version. */
export async function saveLocalScene(id: string, graph: LocalPascalScene['graph']): Promise<number> {
  const current = await getLocalScene(id);
  if (!current) throw new Error(`No local building project ${id}`);
  const version = current.version + 1;
  await putLocalScene({ ...current, graph, version, updatedAt: Date.now() });
  return version;
}
