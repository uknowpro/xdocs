import path from "node:path";
import {readFile,realpath} from "node:fs/promises";
import {atomicJson,incrementalSnapshot} from "./incremental-backup.mjs";

const day=86_400_000;
const intervals={daily:day,weekly:7*day};
export function backupSchedule(directory,{clock=()=>Date.now(),snapshot=incrementalSnapshot}={}) {
  const file=path.join(directory,"backup-schedules.json");
  let pending=Promise.resolve();
  async function all() {
    try {return JSON.parse(await readFile(file,"utf8"));}
    catch(error){if(error.code==="ENOENT")return {};throw error;}
  }
  function serialize(fn) {
    const result=pending.then(fn);
    pending=result.catch(()=>{});
    return result;
  }
  function empty(){return {interval:"off",destination:""};}
  async function run(root, scheduled) {
    const settings=await all(),entry=settings[root];
    if(!entry?.destination || (scheduled && (!Object.hasOwn(intervals,entry.interval) ||
      (clock()-(Date.parse(entry.last?.at) || 0))<intervals[entry.interval] ||
      (clock()-(Date.parse(entry.checkedAt) || 0))<60*60*1000)))return entry || empty();
    const checkedAt=new Date(clock()).toISOString();
    try {
      const last=await snapshot(root,entry.destination);
      settings[root]={...entry,checkedAt,last,error:undefined};
    } catch(error){
      settings[root]={...entry,checkedAt,error:error instanceof Error?error.message:String(error)};
    }
    await atomicJson(file,settings);
    return settings[root];
  }
  return {
    read:root=>serialize(async()=> (await all())[root] || empty()),
    configure:(root,interval,destination)=>serialize(async()=>{
      if(interval!=="off" && !Object.hasOwn(intervals,interval))throw Error("백업 일정을 확인하세요.");
      const settings=await all(), prior=settings[root] || empty();
      const parent=destination ? await realpath(destination) : prior.destination;
      if(interval!=="off" && !parent)throw Error("백업 상위 폴더를 선택하세요.");
      if(parent) {
        const relative=path.relative(root,parent);
        if(!relative || (relative!==".." && !relative.startsWith(".."+path.sep) && !path.isAbsolute(relative)))
          throw Error("워크스페이스 밖의 백업 폴더를 선택하세요.");
      }
      settings[root]={...prior,interval,destination:parent,...(parent!==prior.destination ? {last:undefined,checkedAt:undefined,error:undefined}: {})};
      await atomicJson(file,settings);
      return settings[root];
    }),
    run:(root,scheduled=false)=>serialize(()=>run(root,scheduled)),
  };
}
