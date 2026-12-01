import { translate } from "./locale";
import { useRef,useState } from "react";
import { diffLines } from "diff";
import { api } from "./api";
import { decode,type Session } from "./xcode-session";
import { compareSessions,exportSession,importSession } from "./xcode-exchange";
import type { WorkspaceAccess } from "./workspace-input";

export default function XcodeSessionTools({session,page,access,readonly,onImport}: {
  session:Session;page:string;access:WorkspaceAccess;readonly:boolean;
  onImport:(input:ReturnType<typeof importSession>)=>Promise<void>;
}) {
  const [attachments,setAttachments]=useState(false);
  const [other,setOther]=useState("");
  const [comparison,setComparison]=useState<ReturnType<typeof compareSessions>>();
  const [index,setIndex]=useState(0);
  const [busy,setBusy]=useState(false);
  const [status,setStatus]=useState("");
  const file=useRef<HTMLInputElement>(null);
  const turn=comparison?.rows[index];
  function download() {
    setStatus("");
    try {
      const title=access.notes.find(note=>note.id===page)?.title || translate("xcode 세션");
      const url=URL.createObjectURL(new Blob([exportSession(session,title,attachments)],{type:"application/json"}));
      const link=document.createElement("a");
      link.href=url;link.download="xcode-session.xdocs.json";link.click();
      setTimeout(()=>URL.revokeObjectURL(url),1000);
    } catch(error) {setStatus(String(error));}
  }
  async function compare(id:string) {
    setOther(id);setComparison(undefined);setIndex(0);setStatus("");
    if(!id)return;
    setBusy(true);
    try {
      const n=access.notes.find(note=>note.id===id);
      const full=n?.unloaded && api.readNote ? await api.readNote(id) : n;
      const chosen=full && decode(full.body);
      if(!chosen)throw Error(translate("비교할 세션을 읽을 수 없습니다."));
      setComparison(compareSessions(session,chosen));
    } catch(error){setStatus(String(error));}
    finally{setBusy(false);}
  }
  const changes=turn ? diffLines(turn.leftAnswer,turn.rightAnswer,{timeout:120}) : undefined;
  return <details className="xcode-session-tools" onToggle={event=>{
    if(!event.currentTarget.open) return;
    const left=event.currentTarget.getBoundingClientRect().left;
    const width=Math.min(320,window.innerWidth-30);
    const offset=Math.max(12,Math.min(left,window.innerWidth-12-width))-left;
    event.currentTarget.style.setProperty("--session-menu-left",offset+"px");
  }}>
    <summary>{translate("세션 관리")}</summary>
    <div className="xcode-session-menu">
      <strong>{translate("대화 교환")}</strong>
      <label><input type="checkbox" checked={attachments} onChange={event=>setAttachments(event.target.checked)}/>{" " + translate("첨부 텍스트 포함")}</label>
      <button type="button" onClick={download}>{translate("세션 파일 내보내기")}</button>
      {!readonly && <button type="button" disabled={busy} onClick={()=>file.current?.click()}>{translate("파일에서 새 세션 만들기")}</button>}
      <input ref={file} type="file" accept=".json" aria-label={translate("가져올 세션 파일")} hidden onChange={async event=>{
        const selected=event.currentTarget.files?.[0];
        event.currentTarget.value="";
        if(!selected)return;
        setBusy(true);setStatus("");
        try {
          if(selected.size>6_000_000)throw Error(translate("교환 파일은 6 MB 이하를 선택하세요."));
          await onImport(importSession(await selected.text()));
        } catch(error){setStatus(String(error));}
        finally{setBusy(false);}
      }}/>
      <label>{translate("분기·세션 비교")}<select value={other} disabled={busy} onChange={event=>void compare(event.target.value)}>
        <option value="">{translate("세션 선택")}</option>
        {access.notes.filter(note=>note.id!==page && (note.pageKind==="xcode" || note.body.includes("```xdocs-xcode"))).map(note=>
          <option key={note.id} value={note.id}>{note.title}</option>)}
      </select></label>
      {comparison && <div className="session-branch-comparison">
        <p>{translate("같은 대화") + " "}{comparison.shared}{translate("개 · 이후 비교") + " "}{comparison.rows.length}개</p>
        {turn && <><label>{translate("비교할 대화")}<select value={index} onChange={event=>setIndex(Number(event.target.value))}>
          {comparison.rows.map((row,i)=><option value={i} key={row.position}>{row.position+1}{translate("번째 대화")}</option>)}
        </select></label>
          <p>{translate("현재 ·") + " "}{turn.left.slice(0,140) || translate("대화 없음")}</p><p>{translate("비교 ·") + " "}{turn.right.slice(0,140) || translate("대화 없음")}</p>
          {changes ? <pre aria-label={translate("답변 차이")}>{changes.filter(change=>change.added || change.removed).slice(0,100).map((change,i)=>
            <span key={i} className={change.added?"live-added":"live-removed"}>{change.value}</span>)}</pre>
            : <p>{translate("답변이 길어 차이 계산 시간을 초과했습니다.")}</p>}
        </>}
      </div>}
      {status && <p role="alert">{status}</p>}
    </div>
  </details>;
}
