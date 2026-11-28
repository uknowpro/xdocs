import { useMemo, useRef, useState } from "react";
import { api } from "./api";
import { argoOverview, inventoryGraph, observedFlows } from "../shared/analyzer-extensions.mjs";
import { compareNetworkIntents } from "../shared/network-intents.mjs";
import { decodeArchitecture } from "../shared/architecture.mjs";
import type { AnalyzerOverlayReport, Note } from "./types";
import type { NetworkIntent } from "./NetworkIntentEditor";

type Paths = { nodes:string[]; ports?:number[]; protocols?:string[] }[];
type FileReport = { kind:"argo"; report:ReturnType<typeof argoOverview> } | { kind:"inventory"; report:ReturnType<typeof inventoryGraph> }
  | { kind:"overlay"; report:AnalyzerOverlayReport };
type Choice = FileReport["kind"] | "flows";

export default function AnalyzerExtras({ notes, paths, visit, readonly, save }: {
  notes:Note[];paths:Paths;visit:(index:number)=>void;readonly:boolean;save:(title:string,body:string)=>Promise<void>;
}) {
  const [choice,setChoice]=useState<Choice>("flows");
  const [result,setResult]=useState<FileReport>();
  const [flows,setFlows]=useState<ReturnType<typeof observedFlows>>();
  const [limit,setLimit]=useState(40);
  const [base,setBase]=useState("overlays/staging"), [target,setTarget]=useState("overlays/production");
  const [scope,setScope]=useState("");
  const [intents,setIntents]=useState<NetworkIntent[]>([]);
  const [loaded,setLoaded]=useState("");
  const [busy,setBusy]=useState(false);
  const [message,setMessage]=useState("");
  const intentVersion=useRef(0);
  const comparison=useMemo(()=>compareNetworkIntents(intents,paths,flows?.flows),[intents,paths,flows]);
  const designs=notes.filter(note=>note.pageKind==="architecture" || note.body.includes("```xdocs-architecture"));
  async function read(file:File) {
    setBusy(true);
    setMessage("");
    setLimit(40);
    try {
      if(file.size>8*1024*1024) throw Error("8 MiB 이하의 로컬 파일을 선택하세요.");
      const text=await file.text();
      if(choice==="flows") setFlows(observedFlows(text));
      if(choice==="argo") setResult({kind:"argo",report:argoOverview(text)});
      if(choice==="inventory") setResult({kind:"inventory",report:inventoryGraph(text,/\.(?:ini|inventory)$/i.test(file.name) || (!file.name.includes(".") && !/^\s*(?:---|all:)/.test(text)) ? "ini" : "yaml")});
    } catch(error){setMessage(String(error));}
    finally{setBusy(false);}
  }
  async function overlay() {
    if (!api.analyzeOverlay) return;
    setBusy(true);
    setMessage("");
    setLimit(40);
    try {
      const report=await api.analyzeOverlay(base.trim(),target.trim());
      if(report)setResult({kind:"overlay",report});
    } catch(error){setMessage(String(error));}
    finally{setBusy(false);}
  }
  async function design(id:string) {
    const ticket=++intentVersion.current;
    setScope(id);setIntents([]);setLoaded("");
    if(!id) return;
    setMessage("");
    try {
      const note=notes.find(item=>item.id===id);
      const full=note?.unloaded && api.readNote ? await api.readNote(id) : note;
      if(ticket!==intentVersion.current) return;
      const model=full && decodeArchitecture(full.body);
      if(!model) throw Error("캔버스의 네트워크 경로를 읽을 수 없습니다.");
      setLoaded(model.title);
      setIntents(model.networkIntents || []);
    } catch(error) { if(ticket===intentVersion.current)setMessage(String(error)); }
  }
  async function saveReport(current:FileReport | {kind:"flows";report:NonNullable<typeof flows>}) {
    setBusy(true);
    setMessage("");
    const title=current.report.title;
    const string=(input:unknown)=>String(input).replace(/[\r\n]+/g," ").replaceAll("<","&lt;").replaceAll("[","&#91;");
    const sent = current.kind==="flows" ? current.report.flows.map(row=>row.source+" → "+row.target+" · "+row.protocol+"/"+row.port+" · "+row.decision)
      : current.kind==="argo" ? current.report.apps.map(app=>app.kind+" · "+app.name+" → "+app.destinationNamespace)
      : current.kind==="inventory" ? current.report.groups.map(group=>group.name+" → "+[...group.children,...group.hosts].join(", "))
      : current.report.changes.map(change=>change.state+" · "+change.name+" · "+change.fields.join(", "));
    try { await save(title,"# "+title+"\n\n"+sent.slice(0,500).map(row=>"- "+string(row)).join("\n")); }
    catch(error){setMessage(String(error));}
    finally{setBusy(false);}
  }
  return <details className="analyzer-auxiliary">
    <summary>네트워크·배포 보조 분석</summary>
    <fieldset disabled={busy}>
      <legend>로컬 자료 분석</legend>
      <label>파일 종류<select value={choice} onChange={event=>{setChoice(event.target.value as Choice);setMessage("");setLimit(40);}}>
        <option value="flows">관측 네트워크 흐름</option><option value="overlay">Kustomize 오버레이 비교</option>
        <option value="argo">Argo CD 애플리케이션</option><option value="inventory">Ansible · Kubespray 인벤토리</option>
      </select></label>
      {choice==="overlay" ? (api.analyzeOverlay ? <>
        <div className="analyzer-analysis-fields">
          <label>기준 오버레이<input value={base} onChange={event=>setBase(event.target.value)} maxLength={400}/></label>
          <label>비교 오버레이<input value={target} onChange={event=>setTarget(event.target.value)} maxLength={400}/></label>
        </div>
        <button type="button" disabled={!base.trim() || !target.trim()} onClick={()=>void overlay()}>프로젝트 폴더 선택 및 비교</button>
      </> : <p>폴더의 오버레이 비교는 데스크톱 앱에서 실행합니다.</p>) : <label>
        보조 분석 파일 <input type="file" accept={choice==="flows"?".csv,.tsv,.txt,.log,.json,.jsonl":".yaml,.yml,.ini,.inventory,text/plain"}
          onChange={event=>{const file=event.currentTarget.files?.[0];event.currentTarget.value="";if(file)void read(file);}}/>
      </label>}
    </fieldset>
    {message && <p role="alert">{message}</p>}
    {choice==="flows" && flows && <>
      <p>고유 흐름 {flows.flows.length}개 · 읽지 못한 레코드 {flows.skipped}개</p>
      <ul>{flows.flows.slice(0,limit).map((row,index)=><li key={index}>
        {row.source} → {row.target} · {row.protocol}{row.port ? "/"+row.port : ""} · {row.decision} · {row.records}건 · {row.bytes.toLocaleString()} B
      </li>)}</ul>
      {flows.flows.length>limit && <button type="button" onClick={()=>setLimit(limit+40)}>흐름 더 보기</button>}
      {!readonly && <button type="button" disabled={busy} onClick={()=>void saveReport({kind:"flows",report:flows})}>보조 보고서 저장</button>}
    </>}
    {result?.kind===choice && <>
      {result.kind==="overlay" && <>
        <p>{result.report.before} ({result.report.beforeCount}) → {result.report.after} ({result.report.afterCount}) · 변경 {result.report.changes.length}건</p>
        <ul>{result.report.changes.slice(0,limit).map(item=><li key={item.id}>{item.state} · {item.name}{item.fields.length>0 && " · "+item.fields.join(", ")}</li>)}</ul>
        {result.report.changes.length>limit && <button type="button" onClick={()=>setLimit(limit+40)}>오버레이 결과 더 보기</button>}
      </>}
      {result.kind==="argo" && <ul>{result.report.apps.slice(0,limit).map((app,index)=><li key={index}>
        <details><summary>{app.kind} · {app.name} → {app.destinationNamespace || "기본 네임스페이스"}</summary>
          <p>{[app.project,app.destination,app.automated ? "자동 동기화" : "수동 동기화",app.prune ? "삭제 적용" : ""].filter(Boolean).join(" · ")}</p>
          {app.sources.map((source:{repo:string;path:string;version:string},i:number)=><p key={i}>{[source.repo,source.path,source.version].filter(Boolean).join(" · ")}</p>)}
          {app.generators.map((generator,i)=><p key={i}>{generator.kind} {generator.count!==null && "· "+generator.count+"개 항목"}</p>)}
        </details>
      </li>)}</ul>}
      {result.kind==="inventory" && <ul>{result.report.groups.slice(0,limit).map(group=><li key={group.name}>
        <details><summary>{group.name} · 호스트 {group.hosts.length}개</summary>
          {group.children.length>0 && <p>하위 그룹 · {group.children.join(", ")}</p>}
          {group.hosts.length>0 && <p>호스트 · {group.hosts.join(", ")}</p>}
          {group.variables.length>0 && <p>변수 이름 · {group.variables.join(", ")}</p>}
        </details>
      </li>)}</ul>}
      {((result.kind==="argo" && result.report.apps.length>limit) || (result.kind==="inventory" && result.report.groups.length>limit)) &&
        <button type="button" onClick={()=>setLimit(limit+40)}>보조 결과 더 보기</button>}
      {result.report.notes.map(note=><p key={note}>{note}</p>)}
      {!readonly && <button type="button" disabled={busy} onClick={()=>void saveReport(result)}>보조 보고서 저장</button>}
    </>}
    {designs.length>0 && <div className="network-intent-review">
      <h3>설계 경로 대조</h3>
      <label>xinfra 설계 선택<select value={scope} onChange={event=>void design(event.target.value)}>
        <option value="">설계 선택</option>{designs.map(note=><option key={note.id} value={note.id}>{note.title}</option>)}
      </select></label>
      {loaded && <p>{loaded} · 계획 {intents.length}개 · 분석 경로 {paths.length}개</p>}
      {comparison.results.map(({intent,indexes,observed}:{intent:NetworkIntent;indexes:number[];observed:number})=><p key={intent.id}>
        {intent.source} → {intent.target} · {indexes.length ? "분석 근거 있음" : "분석 근거 없음"}
        {observed>0 && " · 관측 "+observed+"건"}
        {indexes.map((i:number)=><button key={i} type="button" onClick={()=>visit(i)}>근거 경로 {i+1}</button>)}
      </p>)}
      {loaded && comparison.unplanned.length>0 && <p>설계에 대응하지 않은 분석 경로 {comparison.unplanned.length}개</p>}
    </div>}
  </details>;
}
