import { translate } from "./locale";
import { useEffect,useRef,useState } from "react";
import { Clock, Star, X } from "lucide-react";
import type { Note } from "./types";
import { pageKind } from "../shared/page-kind.mjs";
type Properties={status?:string;priority?:string;labels?:string;owner?:string};
type Rule={kind:string;status:string;label:string};
type SavedView=Rule & {id:string; name:string};
type Preferences={favorites:string[]; recent:string[]; properties:Record<string,Properties>; views:SavedView[]};
const baseRule:Rule={kind:"",status:"",label:""};
const empty=():Preferences=>({favorites:[],recent:[],properties:{},views:[]});
const storageKey=(scope:string)=>"xdocs.workspace.organizer."+JSON.stringify(scope);
function preferences(scope:string):Preferences {
  try {
    const data=JSON.parse(localStorage.getItem(storageKey(scope)) || "null");
    if(data && Array.isArray(data.favorites) && Array.isArray(data.recent) && Array.isArray(data.views) && data.properties && typeof data.properties==="object")
      return data;
  } catch { /* Keep the workspace usable when local preferences are unavailable. */ }
  return empty();
}
export function useOrganizer(scope:string,active:string) {
  const [record,setRecord]=useState(()=>({scope,value:preferences(scope)}));
  const value=record.scope===scope ? record.value : preferences(scope);
  function update(change:(value:Preferences)=>Preferences) {
    setRecord(current=>{
      const next=change(current.scope===scope ? current.value : preferences(scope));
      try{localStorage.setItem(storageKey(scope),JSON.stringify(next));}catch{}
      return {scope,value:next};
    });
  }
  useEffect(()=>{
    if(!scope || !active) return;
    update(current=>current.recent[0]===active ? current : {...current,recent:[active,...current.recent.filter(id=>id!==active)].slice(0,30)});
  },[scope,active]);
  return {
    value,
    toggle:(id:string)=>update(current=>({...current,favorites:current.favorites.includes(id)
      ? current.favorites.filter(item=>item!==id) : [id,...current.favorites].slice(0,120)})),
    saveProperties:(id:string,properties:Properties)=>update(current=>({...current,properties:{...current.properties,[id]:properties}})),
    saveView:(view:SavedView)=>update(current=>({...current,views:[...current.views.filter(item=>item.id!==view.id),view].slice(-30)})),
    removeView:(id:string)=>update(current=>({...current,views:current.views.filter(view=>view.id!==id)})),
  };
}
type Organizer=ReturnType<typeof useOrganizer>;
export function WorkspacePointers({value,notes,open}: {value:Preferences;notes:Note[];open:(id:string)=>void}) {
  const byId=new Map(notes.map(note=>[note.id,note]));
  return <details className="workspace-pointers">
    <summary>{translate("즐겨찾기·최근")}</summary>
    {([
      [translate("즐겨찾기"),value.favorites,Star],
      [translate("최근 페이지"),value.recent,Clock],
    ] as const).map(([label,ids,Icon])=>{
      const visible=ids.flatMap(id=>byId.has(id) ? [byId.get(id)!] : []);
      return <section key={label} aria-label={label}>
        <small>{label}</small>
        {visible.length ? visible.slice(0,8).map(note=><button className="nav-item" key={note.id} onClick={()=>open(note.id)}
          title={note.title}><Icon size={13}/><span>{note.title}</span></button>) : <small>{translate("표시할 페이지가 없습니다.")}</small>}
      </section>;
    })}
  </details>;
}
const labels:Record<string,string>={note:"노트",sheets:"시트",architecture:"xinfra",infra:"인프라 문서",xcode:"xcode",analyzer:"Analyzer",
  builder:"Harness",actions:"GitHub Actions",jenkins:"Jenkins",ansible:"Ansible",cloudformation:"CloudFormation"};
const states=["계획","진행 중","검토","완료"];
const priorities=["높음","보통","낮음"];
export function WorkspaceViews({organizer,notes,active,close,open}: {
  organizer:Organizer;notes:Note[];active:string;close:()=>void;open:(id:string)=>void;
}) {
  const dialog=useRef<HTMLElement>(null);
  useEffect(()=>{
    const trigger=document.activeElement instanceof HTMLElement ? document.activeElement : null;
    dialog.current?.querySelector("select")?.focus();
    return ()=>trigger?.focus();
  },[]);
  const [rule,setRule]=useState<Rule>(baseRule);
  const [selected,setSelected]=useState("");
  const [name,setName]=useState("");
  const [page,setPage]=useState(active);
  const [limit,setLimit]=useState(30);
  const [deleteView,setDeleteView]=useState(false);
  const props=organizer.value.properties[page] || {};
  const list=notes.filter(note=>pageKind(note)!=="folder");
  const matches=list.filter(note=>{
    const data=organizer.value.properties[note.id];
    return (!rule.kind || rule.kind===pageKind(note)) && (!rule.status || data?.status===rule.status) &&
      (!rule.label.trim() || [data?.labels, ...(note.tags || [])].filter(Boolean).join(" ").toLowerCase().includes(rule.label.trim().toLowerCase()));
  });
  function update(change:Partial<Rule>) {setRule({...rule,...change});setLimit(30);}
  return <div className="overlay">
    <section ref={dialog} className="dialog workspace-views" role="dialog" aria-modal="true" aria-label={translate("워크스페이스 보기")} onKeyDown={event=>{
      if(event.key==="Escape"){event.stopPropagation();close();}
      if(event.key!=="Tab") return;
      const focusable=[...event.currentTarget.querySelectorAll<HTMLElement>("button:not(:disabled),input:not(:disabled),select:not(:disabled)")].filter(node=>node.getClientRects().length);
      const first=focusable[0],last=focusable.at(-1);
      if(event.shiftKey && document.activeElement===first){event.preventDefault();last?.focus();}
      if(!event.shiftKey && document.activeElement===last){event.preventDefault();first?.focus();}
    }}>
      <header><h2>{translate("워크스페이스 보기")}</h2><button aria-label={translate("보기 닫기")} onClick={close}><X size={16}/></button></header>
      <div className="workspace-view-controls">
        <label>{translate("저장된 보기")}<select value={selected} onChange={event=>{
          const id=event.target.value, view=organizer.value.views.find(item=>item.id===id);
          setSelected(id);setRule(view || baseRule);setName(view?.name || "");setLimit(30);setDeleteView(false);
        }}><option value="">{translate("새 보기")}</option>{organizer.value.views.map(view=><option key={view.id} value={view.id}>{view.name}</option>)}</select></label>
        <label>{translate("페이지 종류")}<select value={rule.kind} onChange={event=>update({kind:event.target.value})}>
          <option value="">{translate("전체")}</option>{Object.entries(labels).map(([key,label])=><option key={key} value={key}>{label}</option>)}
        </select></label>
        <label>{translate("상태 필터")}<select value={rule.status} onChange={event=>update({status:event.target.value})}>
          <option value="">{translate("전체")}</option>{states.map(item=><option key={item}>{item}</option>)}
        </select></label>
        <label>{translate("태그·라벨 검색")}<input value={rule.label} maxLength={100} onChange={event=>update({label:event.target.value})}/></label>
      </div>
      <div className="workspace-view-save">
        <input aria-label={translate("보기 이름")} value={name} maxLength={60} onChange={event=>setName(event.target.value)} placeholder={translate("보기 이름")}/>
        <button disabled={!name.trim()} onClick={()=>{
          const id=selected || crypto.randomUUID();
          organizer.saveView({...rule,id,name:name.trim()});setSelected(id);
        }}>{translate("보기 저장")}</button>
        {selected && <button onClick={()=>setDeleteView(!deleteView)}>{deleteView?translate("취소"):translate("보기 삭제")}</button>}
        {selected && deleteView && <button onClick={()=>{organizer.removeView(selected);setSelected("");setName("");setDeleteView(false);}}>{translate("삭제 확인")}</button>}
      </div>
      <div className="workspace-view-table">
        <table><thead><tr><th>{translate("페이지")}</th><th>{translate("유형")}</th><th>{translate("상태")}</th><th>{translate("우선순위")}</th><th>{translate("담당")}</th><th>{translate("라벨")}</th></tr></thead>
          <tbody>{matches.slice(0,limit).map(note=>{
            const data=organizer.value.properties[note.id];
            return <tr key={note.id}><td><button onClick={()=>{close();open(note.id);}}>{note.title}</button>
              <button title={translate("속성 편집")} aria-label={note.title+(" " + translate("속성 편집"))} onClick={()=>setPage(note.id)}>{translate("편집")}</button></td>
              <td>{labels[pageKind(note)]}</td><td>{data?.status}</td><td>{data?.priority}</td><td>{data?.owner}</td><td>{data?.labels}</td></tr>;
          })}</tbody></table>
        {!matches.length && <p>{translate("일치하는 페이지가 없습니다.")}</p>}
        {matches.length>limit && <button onClick={()=>setLimit(limit+30)}>{translate("더 보기 (")}{limit}/{matches.length})</button>}
      </div>
      <details open className="workspace-page-properties">
        <summary>{translate("페이지 속성 · 기기에 저장")}</summary>
        <div className="workspace-view-controls">
          <label>{translate("속성을 편집할 페이지")}<select value={page} onChange={event=>setPage(event.target.value)}>
            <option value="">{translate("페이지 선택")}</option>{list.map(note=><option key={note.id} value={note.id}>{note.title}</option>)}</select></label>
          {list.some(note=>note.id===page) && <>
            <label>{translate("페이지 상태")}<select value={props.status || ""} onChange={event=>organizer.saveProperties(page,{...props,status:event.target.value})}>
              <option value="">{translate("없음")}</option>{states.map(item=><option key={item}>{item}</option>)}
            </select></label>
            <label>{translate("우선순위")}<select value={props.priority || ""} onChange={event=>organizer.saveProperties(page,{...props,priority:event.target.value})}>
              <option value="">{translate("없음")}</option>{priorities.map(item=><option key={item}>{item}</option>)}
            </select></label>
            <label>{translate("담당")}<input maxLength={80} value={props.owner || ""} onChange={event=>organizer.saveProperties(page,{...props,owner:event.target.value})}/></label>
            <label>{translate("라벨")}<input maxLength={100} value={props.labels || ""} onChange={event=>organizer.saveProperties(page,{...props,labels:event.target.value})}/></label>
          </>}
        </div>
      </details>
    </section>
  </div>;
}
