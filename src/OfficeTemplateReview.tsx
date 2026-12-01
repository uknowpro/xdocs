import { translate } from "./locale";
import {useState} from "react";
import type { OfficeTemplate,FormField } from "./office-form";

export type OfficeMapping={name:string;fields:{id:string;originalLabel:string;alias:string}[]};
const storageKey=(scope:string)=>"xdocs.office.mappings."+scope;
function saved(scope:string):OfficeMapping[] {
  try {
    const items=JSON.parse(localStorage.getItem(storageKey(scope)) || "[]");
    return Array.isArray(items)?items:[];
  } catch {return [];}
}
export function applyOfficeMapping(form:OfficeTemplate,mapping:OfficeMapping):OfficeTemplate {
  const known=[...form.baseFields,...form.candidates];
  const mapped=new Map(mapping.fields.flatMap(item=>{
    const field=known.find(row=>row.id===item.id && row.label===item.originalLabel);
    return field ? [[field.id,{...field,label:item.alias || field.label}] as const] : [];
  }));
  return {...form,fields:[...form.baseFields.map(field=>mapped.get(field.id) || field),
    ...[...mapped.values()].filter(field=>!form.baseFields.some(base=>base.id===field.id))]};
}
export default function OfficeTemplateReview({scope,form,apply,values}:{scope:string;form:OfficeTemplate;
  apply:(template:OfficeTemplate)=>void;values:Record<string,unknown>}) {
  const [profiles,setProfiles]=useState(()=>saved(scope));
  const [name,setName]=useState(""),[selection,setSelection]=useState("");
  const [picked,setPicked]=useState<Record<string,string>>({});
  const [message,setMessage]=useState("");
  const [limit,setLimit]=useState(30);
  const mappingFields=[...form.baseFields,...form.candidates];
  const repeated=Object.entries(values).filter((entry):entry is [string,unknown[]]=>Array.isArray(entry[1]));
  function save() {
    const fields=mappingFields.filter(field=>Object.hasOwn(picked,field.id))
      .map(field=>({id:field.id,originalLabel:field.label,alias:picked[field.id].trim().slice(0,100)}));
    if(!fields.length || !name.trim())return;
    const profile={name:name.trim(),fields};
    const next=[...profiles.filter(item=>item.name!==profile.name),profile].slice(-30);
    try {localStorage.setItem(storageKey(scope),JSON.stringify(next));}
    catch {setMessage(translate("이 기기에 매핑을 저장할 수 없습니다."));return;}
    setProfiles(next);setSelection(profile.name);
    apply(applyOfficeMapping(form,profile));
    setMessage(translate("이 기기에 필드 매핑을 저장했습니다."));
  }
  function row(field:FormField) {
    const included=Object.hasOwn(picked,field.id);
    return <div key={field.id} className="office-mapping-row">
      <label><input type="checkbox" aria-label={field.label+(" " + translate("매핑"))} checked={included} onChange={event=>setPicked(previous=>{
        const next={...previous};if(event.target.checked)next[field.id]=field.label;else delete next[field.id];return next;
      })}/>{field.label}</label>
      {included && <input value={picked[field.id]} maxLength={100} aria-label={field.label+(" " + translate("필드 이름"))}
        onChange={e=>setPicked({...picked,[field.id]:e.target.value})}/>}
    </div>;
  }
  return <>
    <details className="office-template-review">
      <summary>{translate("양식 구조 미리보기")}</summary>
      <ol>{form.layout.map(({place,text},i)=><li key={i}><small>{place}</small><p>{text}</p></li>)}</ol>
      {!form.layout.length && <p>{translate("표시할 구조가 없습니다.")}</p>}
      {repeated.map(([id,rows])=>{
        const columns=[...new Set(rows.slice(0,20).flatMap(item=>item && typeof item==="object" && !Array.isArray(item)?Object.keys(item):[]))].slice(0,12);
        return <section key={id}>
          <h4>{id} · {translate("반복 {0}행", rows.length)}</h4>
          {columns.length?<div className="office-repeat-table"><table><thead><tr>{columns.map(key=><th key={key} scope="col">{key}</th>)}</tr></thead>
            <tbody>{rows.slice(0,20).map((item,i)=><tr key={i}>{columns.map(key=><td key={key}>
              {item && typeof item==="object" && Object.hasOwn(item,key) ? String((item as Record<string,unknown>)[key] ?? "") : ""}
            </td>)}</tr>)}</tbody></table></div>:<ol>{rows.slice(0,20).map((item,i)=><li key={i}>{String(item)}</li>)}</ol>}
          {rows.length>20 && <small>{translate("처음 20행을 표시합니다.")}</small>}
        </section>;
      })}
    </details>
    {!form.advanced && <details className="office-template-review">
      <summary>{translate("재사용할 필드 매핑")}</summary>
      <label>{translate("저장된 필드 매핑")}<select value={selection} onChange={e=>setSelection(e.target.value)}>
        <option value="">{translate("매핑 선택")}</option>{profiles.map(profile=><option key={profile.name}>{profile.name}</option>)}
      </select></label>
      <button type="button" disabled={!selection} onClick={()=>{
        const profile=profiles.find(item=>item.name===selection);
        if(!profile)return;
        const updated=applyOfficeMapping(form,profile);
        const compatible=profile.fields.filter(item=>mappingFields.some(field=>field.id===item.id && field.label===item.originalLabel));
        if(!compatible.length){setMessage(translate("이 양식에서 일치하는 위치를 찾지 못했습니다."));return;}
        setName(profile.name);setPicked(Object.fromEntries(compatible.map(item=>[item.id,item.alias])));
        apply(updated);setMessage(compatible.length+"/"+profile.fields.length+translate("개 위치에 필드 매핑을 적용했습니다."));
      }}>{translate("선택한 매핑 적용")}</button>
      <label>{translate("매핑 이름")}<input maxLength={80} value={name} onChange={e=>setName(e.target.value)}/></label>
      {mappingFields.slice(0,limit).map(row)}
      {limit<mappingFields.length && <button type="button" onClick={()=>setLimit(limit+30)}>{translate("필드 더 보기")}</button>}
      <button type="button" disabled={!name.trim() || !Object.keys(picked).length} onClick={save}>{translate("필드 매핑 저장")}</button>
      {message && <p role="status">{message}</p>}
    </details>}
  </>;
}
