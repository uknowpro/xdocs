import {useEffect,useMemo,useState} from "react";
import {api} from "./api";
import {resolveLink} from "./model";
import {wikiEvidence,noteLinkTarget} from "../shared/note-links.mjs";
import type {Note} from "./types";
export type GraphJump={block?:string;reference?:string;mention?:number};
export default function GraphEvidence({active,notes,edges,onJump}:{
  active:string;notes:Note[];edges:{source:string;target:string}[];onJump:(id:string,jump:GraphJump)=>void;
}) {
  const [selected,setSelected]=useState("");
  const [full,setFull]=useState<Note>();
  const [failed,setFailed]=useState(false);
  const byId=useMemo(()=>new Map(notes.map(note=>[note.id,note])),[notes]);
  const choices=edges.filter(edge=>edge.source===active || edge.target===active);
  const edge=choices.find(edge=>edge.source+"|"+edge.target===selected) || choices[0];
  const source=edge && byId.get(edge.source),target=edge && byId.get(edge.target);
  useEffect(()=>{
    let alive=true;
    setFull(undefined);setFailed(false);
    if(source?.unloaded && api.readNote)void api.readNote(source.id)
      .then(note=>{if(alive)setFull(note);}).catch(()=>{if(alive)setFailed(true);});
    return ()=>{alive=false;};
  },[source?.id,source?.revision,source?.unloaded]);
  if(!source || !target)return null;
  const body=source.unloaded ? full?.id===source.id ? full.body : undefined : source.body;
  const counts=new Map<string,number>();
  const hits=body===undefined?[]:wikiEvidence(body).flatMap(hit=>{
    const mention=counts.get(hit.target) || 0;
    counts.set(hit.target,mention+1);
    return resolveLink(hit.target,notes)?.id===target.id?[{...hit,mention}]:[];
  });
  return <details className="graph-evidence">
    <summary>연결 근거 · {choices.length}개</summary>
    <label>연결 선택<select value={edge.source+"|"+edge.target} onChange={event=>setSelected(event.target.value)}>
      {choices.map(item=><option key={item.source+"|"+item.target} value={item.source+"|"+item.target}>
        {byId.get(item.source)?.title} → {byId.get(item.target)?.title}
      </option>)}
    </select></label>
    {body===undefined && <p>{failed?"연결한 문서를 열지 못했습니다.":"연결 문서 읽는 중…"}</p>}
    {body!==undefined && !hits.length && <p>현재 문서에서 링크 문장을 찾지 못했습니다.</p>}
    {hits.slice(0,20).map(hit=><div key={hit.position}>
      <button onClick={()=>onJump(source.id,{reference:hit.target,mention:hit.mention})}>원문 {hit.line}행</button>
      <p>{hit.excerpt}</p>
      {noteLinkTarget(hit.target).block && <button onClick={()=>onJump(target.id,{block:noteLinkTarget(hit.target).block})}>연결된 블록 열기</button>}
    </div>)}
  </details>;
}
