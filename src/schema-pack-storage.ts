import { loadSchemaPack } from "../shared/schema-pack.mjs";

export type SchemaPack = ReturnType<typeof loadSchemaPack>;
type PackRecord = { digest:string; data:unknown };
const storageKey = "active-schema-pack";
function database(): Promise<IDBDatabase> {
  return new Promise((resolve,reject)=>{
    const request=indexedDB.open("xdocs-local-schema-packs",1);
    request.onupgradeneeded=()=>request.result.createObjectStore(storageKey);
    request.onsuccess=()=>resolve(request.result);
    request.onerror=()=>reject(request.error);
  });
}
export async function getPack(scope:string): Promise<PackRecord | undefined> {
  const db=await database();
  try {
    return await new Promise((resolve,reject)=>{
      const request=db.transaction(storageKey).objectStore(storageKey).get(scope);
      request.onsuccess=()=>resolve(request.result);
      request.onerror=()=>reject(request.error);
    });
  } finally { db.close(); }
}
export async function storePack(scope:string, record?:PackRecord): Promise<void> {
  const db=await database();
  try {
    await new Promise<void>((resolve,reject)=>{
      const tx=db.transaction(storageKey,"readwrite");
      const store=tx.objectStore(storageKey);
      if (record) store.put(record,scope);
      else store.delete(scope);
      tx.oncomplete=()=>resolve();
      tx.onerror=()=>reject(tx.error);
      tx.onabort=()=>reject(tx.error);
    });
  } finally { db.close(); }
}
export async function openPack(file:File) {
  if (file.size>32*1024*1024) throw Error("스키마 팩은 32 MiB 이하로 선택하세요.");
  const bytes=await file.arrayBuffer();
  const data:unknown=JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(bytes));
  const pack=loadSchemaPack(data);
  const digest=Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",bytes)),byte=>byte.toString(16).padStart(2,"0")).join("");
  return {data,pack,digest};
}
