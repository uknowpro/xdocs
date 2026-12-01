import { getLanguage, translate } from "./locale";
import {useEffect,useState} from "react";
import {api} from "./api";
import type { BackupScheduleState,BackupIndex } from "./types";

export default function BackupSettings({scope,flush}:{scope:string;flush:()=>Promise<boolean>}) {
  const [state,setState]=useState<BackupScheduleState>();
  const [interval,setInterval]=useState<BackupScheduleState["interval"]>("off");
  const [index,setIndex]=useState<BackupIndex>();
  const [snapshot,setSnapshot]=useState("");
  const [checked,setChecked]=useState<string[]>([]),[query,setQuery]=useState(""),[limit,setLimit]=useState(50);
  const [busy,setBusy]=useState(false),[message,setMessage]=useState("");
  function show(next:BackupScheduleState|null) {
    if(next){setState(next);setInterval(next.interval);}
  }
  useEffect(()=>{
    let active=true;
    void api.backupStatus?.().then(next=>{if(active)show(next);}).catch(error=>{if(active)setMessage(String(error));});
    return ()=>{active=false;};
  },[scope]);
  async function operation(task:()=>Promise<void>) {
    if(busy)return;
    setBusy(true);setMessage("");
    try {await task();}catch(error){setMessage(error instanceof Error?error.message:String(error));}
    finally {setBusy(false);}
  }
  const pages=index?.snapshots.find(item=>item.id===snapshot)?.pages || [];
  const filtered=pages.filter(page=>page.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()));
  return <div className="backup-settings">
    <details>
      <summary>{translate("증분 백업 일정")}</summary>
      <fieldset disabled={busy || !state}>
        <label>{translate("백업 주기")}<select value={interval} onChange={event=>setInterval(event.target.value as typeof interval)}>
          <option value="off">{translate("사용 안 함")}</option><option value="daily">{translate("매일")}</option><option value="weekly">{translate("매주")}</option>
        </select></label>
        <small>{state?.destination || translate("저장할 상위 폴더를 선택하세요.")}</small>
        <div className="row">
          <button onClick={()=>void operation(async()=>show(await api.backupSchedule!(interval,true)))}>{translate("백업 폴더 선택")}</button>
          <button disabled={!state?.destination && interval!=="off"} onClick={()=>void operation(async()=>show(await api.backupSchedule!(interval,false)))}>{translate("일정 저장")}</button>
          <button disabled={!state?.destination} onClick={()=>void operation(async()=>{if(await flush())show(await api.backupRun!());})}>{translate("지금 증분 백업")}</button>
        </div>
        <small>{translate("이 워크스페이스를 앱에서 열어 둔 동안 일정을 확인합니다.")}</small>
        {state?.last && <p>{translate("{0} · 파일 {1}개 · 새로 저장 {2} · 재사용 {3}", new Date(state.last.at).toLocaleString(getLanguage()), state.last.count, state.last.stored, state.last.reused)}</p>}
        {state?.error && <p role="status">{state.error}</p>}
      </fieldset>
    </details>
    <details>
      <summary>{translate("증분 백업에서 선택 복원")}</summary>
      <button type="button" disabled={busy} onClick={()=>void operation(async()=>{
        const pack=await api.backupList!();
        if(pack){setIndex(pack);setSnapshot(pack.snapshots[0]?.id || "");setChecked([]);setQuery("");setLimit(50);}
      })}>{translate("증분 백업 열기")}</button>
      {index && <fieldset disabled={busy}>
        <label>{translate("복원할 백업")}<select value={snapshot} onChange={event=>{setSnapshot(event.target.value);setChecked([]);setLimit(50);}}>
          {index.snapshots.map(item=><option key={item.id} value={item.id}>{new Date(item.at).toLocaleString()} · {item.pages.length}{translate("개 페이지")}</option>)}
        </select></label>
        <label>{translate("페이지 파일 검색")}<input value={query} onChange={event=>{setQuery(event.target.value);setLimit(50);}}/></label>
        <div className="backup-page-picker">
          {filtered.slice(0,limit).map(page=><label key={page}><input type="checkbox" checked={checked.includes(page)}
            onChange={event=>setChecked(event.target.checked?[...checked,page]:checked.filter(value=>value!==page))}/>{page}</label>)}
        </div>
        {filtered.length>limit && <button type="button" onClick={()=>setLimit(limit+50)}>{translate("페이지 더 보기")}</button>}
        <button type="button" disabled={!checked.length} onClick={()=>void operation(async()=>{
          const restored=await api.backupPartial!({handle:index.handle,id:snapshot,pages:checked});
          if(restored)setMessage(restored.count+(translate("개 파일을 별도 폴더에 복원했습니다.") + " ")+restored.folder);
        })}>{translate("선택한 {0}개 페이지 복원", checked.length)}</button>
      </fieldset>}
    </details>
    {message && <p role="status">{message}</p>}
  </div>;
}
