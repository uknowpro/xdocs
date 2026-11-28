import {readFile,rm} from "node:fs/promises";
import {atomicJson} from "./incremental-backup.mjs";

const version=/^\d+\.\d+\.\d+$/;
export function updateJournal(file) {
  return {
    async begin(from,target) {
      if(!version.test(from) || !version.test(target) || from===target)throw Error("업데이트 버전을 확인하세요.");
      await atomicJson(file,{schema:1,from,target,at:new Date().toISOString()});
    },
    async inspect(current) {
      let entry;
      try {entry=JSON.parse(await readFile(file,"utf8"));}
      catch(error){if(error.code==="ENOENT")return undefined;throw error;}
      if(entry?.schema!==1 || !version.test(entry.from) || !version.test(entry.target) || typeof entry.at!=="string")
        throw Error("업데이트 복구 기록의 형식을 확인하세요.");
      const outcome=current===entry.target?"installed":current===entry.from?"previous":"different";
      return {outcome,from:entry.from,target:entry.target,at:entry.at,current};
    },
    async clear() {await rm(file,{force:true});},
  };
}
