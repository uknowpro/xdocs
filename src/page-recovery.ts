type Collection = "drafts" | "analysis" | "reviews";
export type PageDraft = { body: string; revision: string };

const connections=new Map<string,Promise<IDBDatabase>>();
function openRecovery(name:string, stores:Collection[]) {
  if(connections.has(name))return connections.get(name)!;
  const opening=new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(name);
    request.onupgradeneeded=()=>{
      for(const store of stores) {
        if(!request.result.objectStoreNames.contains(store))request.result.createObjectStore(store);
      }
    };
    request.onsuccess = () => {
      request.result.onversionchange = () => { request.result.close();connections.delete(name); };
      resolve(request.result);
    };
    request.onerror = () => { connections.delete(name);reject(request.error); };
  });
  connections.set(name,opening);
  return opening;
}

async function access<T>(collection: Collection, mode: IDBTransactionMode, operation: (store: IDBObjectStore) => IDBRequest<T>,legacy=false) {
  const db = collection==="reviews" && !legacy
    ?await openRecovery("xdocs-office-batch-reviews",["reviews"])
    :await openRecovery("xdocs-page-recovery",["drafts","analysis"]);
  if(!db.objectStoreNames.contains(collection))return undefined as T;
  return new Promise<T>((resolve, reject) => {
    const transaction = db.transaction(collection, mode);
    const request = operation(transaction.objectStore(collection));
    transaction.oncomplete = () => resolve(request.result);
    transaction.onabort = () => reject(transaction.error ?? Error("기기 복구 기록을 저장하지 못했습니다."));
  });
}

export const recoveryKey = (root: string, page: string) => JSON.stringify([root, page]);
export async function readPageRecovery<T>(collection:Collection,key:string) {
  const result=await access<T|undefined>(collection,"readonly",store=>store.get(key));
  if(result!==undefined || collection!=="reviews")return result;
  return access<T|undefined>(collection,"readonly",store=>store.get(key),true);
}
export const writePageRecovery = (collection: Collection, key: string, value: unknown) => access(collection, "readwrite", store => store.put(value, key));
export const clearPageRecovery = (collection: Collection, key: string) => access(collection, "readwrite", store => store.delete(key));
