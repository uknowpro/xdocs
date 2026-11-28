type Collection = "drafts" | "analysis" | "reviews";
export type PageDraft = { body: string; revision: string };

let connection: Promise<IDBDatabase> | undefined;
function openRecovery() {
  return connection ??= new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open("xdocs-page-recovery", 2);
    request.onupgradeneeded=()=>{
      for(const store of ["drafts","analysis","reviews"]) {
        if(!request.result.objectStoreNames.contains(store))request.result.createObjectStore(store);
      }
    };
    request.onsuccess = () => {
      request.result.onversionchange = () => { request.result.close(); connection = undefined; };
      resolve(request.result);
    };
    request.onerror = () => { connection = undefined; reject(request.error); };
  });
}

async function access<T>(collection: Collection, mode: IDBTransactionMode, operation: (store: IDBObjectStore) => IDBRequest<T>) {
  const db = await openRecovery();
  return new Promise<T>((resolve, reject) => {
    const transaction = db.transaction(collection, mode);
    const request = operation(transaction.objectStore(collection));
    transaction.oncomplete = () => resolve(request.result);
    transaction.onabort = () => reject(transaction.error ?? Error("기기 복구 기록을 저장하지 못했습니다."));
  });
}

export const recoveryKey = (root: string, page: string) => JSON.stringify([root, page]);
export const readPageRecovery = <T,>(collection: Collection, key: string) => access<T | undefined>(collection, "readonly", store => store.get(key));
export const writePageRecovery = (collection: Collection, key: string, value: unknown) => access(collection, "readwrite", store => store.put(value, key));
export const clearPageRecovery = (collection: Collection, key: string) => access(collection, "readwrite", store => store.delete(key));
