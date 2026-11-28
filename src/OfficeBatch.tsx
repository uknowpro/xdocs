import { useRef,useState } from "react";
import type { OfficeTemplate } from "./office-form";
import { inspectForm } from "./office-form";
import { api } from "./api";
import type { FieldReview } from "./review-export";
import { officeOutputHash } from "./review-export";
import { readPageRecovery,writePageRecovery } from "./page-recovery";

type Row={name:string;form?:OfficeTemplate;message:string;include:boolean};
type BatchRecord={savedAt:string;files:{filename:string;fields:number;formulas:number;sha256:string}[]};
export default function OfficeBatch({form,review,sessionKey,disabled}:{
  form:OfficeTemplate;review:FieldReview[];sessionKey:string;disabled:boolean;
}) {
  const [rows,setRows]=useState<Row[]>([]),[busy,setBusy]=useState(false),[status,setStatus]=useState("");
  const version=useRef(0);
  const fields=review.filter(field=>field.included && field.value!==undefined && field.value!=="");
  const key=sessionKey+":office-batch";
  const [history,setHistory]=useState<BatchRecord[]>([]);
  const compatible=rows.filter(row=>row.include && row.form);
  async function inspect(files:File[]) {
    if(files.length>12){setStatus("한 번에 양식 12개 이하를 선택하세요.");return;}
    const revision=++version.current;
    setBusy(true);setStatus("");
    const originals=[...form.baseFields,...form.candidates];
    const items:Row[]=[];
    for(const file of files) {
      try {
        const target=await inspectForm(file);
        const destinations=[...target.baseFields,...target.candidates];
        const missing=fields.filter(field=>{
          const old=originals.find(item=>item.id===field.id);
          return !destinations.some(item=>item.id===old?.id && item.label===old.label);
        });
        if(target.advanced || missing.length) {
          items.push({name:file.name,include:false,message:target.advanced?"별도로 검토할 고급 Word 양식":"대응하지 않는 필드 "+missing.length+"개"});
        } else {
          items.push({name:file.name,include:true,form:target,message:"제안 "+fields.length+"개와 양식 위치 일치"});
        }
      } catch(error) {
        items.push({name:file.name,include:false,message:error instanceof Error?error.message:String(error)});
      }
    }
    if(revision===version.current){setRows(items);setBusy(false);}
  }
  async function save() {
    if(!api.saveOfficeBatch || !compatible.length || !fields.length) return;
    setBusy(true);setStatus("");
    try {
      const values=Object.fromEntries(fields.map(field=>[field.id,field.value])) as Parameters<OfficeTemplate["render"]>[0];
      const staged=[];
      for(const row of compatible) {
        const target=row.form!;
        const bytes=target.render(values);
        const verified=target.verify(bytes,values);
        if(verified.issues.length)throw Error(row.name+" 검증 오류 · "+verified.issues[0]);
        staged.push({filename:target.name.replace(/(\.[^.]+)$/,"-작성본$1"),bytes,fields:verified.total,
          formulas:verified.formulaCount,sha256:await officeOutputHash(bytes)});
      }
      const result=await api.saveOfficeBatch(staged.map(({filename,bytes})=>({filename,bytes})));
      if(!result){setStatus("일괄 저장을 취소했습니다.");return;}
      const record={savedAt:result.savedAt,files:staged.map(({fields,formulas,sha256},index)=>({
        filename:result.files[index],fields,formulas,sha256,
      }))};
      try {
        const latest=[record,...((await readPageRecovery<BatchRecord[]>("reviews",key)) || [])].slice(0,20);
        await writePageRecovery("reviews",key,latest);setHistory(latest);
        setStatus(result.files.length+"개 작성본을 확인하고 저장했습니다.");
      } catch {setStatus(result.files.length+"개 작성본을 저장했습니다. 기기에 일괄 저장 이력을 기록하지 못했습니다.");}
    } catch(error) {setStatus(error instanceof Error?error.message:String(error));}
    finally {setBusy(false);}
  }
  if(!api.saveOfficeBatch || form.advanced) return null;
  return <details className="office-template-review">
    <summary>같은 필드를 여러 양식에 적용</summary>
    <fieldset disabled={disabled || busy || !fields.length}>
      <label>일괄 작성할 원본 양식<input type="file" accept=".docx,.xlsx" multiple onChange={event=>void inspect([...event.target.files || []])}/></label>
      {rows.map((row,i)=><label key={i}><input type="checkbox" disabled={!row.form} checked={row.include}
        onChange={event=>setRows(rows.map((item,index)=>index===i?{...item,include:event.target.checked}:item))}/>{row.name} · {row.message}</label>)}
      <button disabled={!compatible.length} type="button" onClick={()=>void save()}>선택한 작성본 일괄 저장</button>
    </fieldset>
    <button type="button" onClick={()=>void readPageRecovery<BatchRecord[]>("reviews",key).then(rows=>setHistory(rows || []))
      .catch(()=>setStatus("일괄 저장 이력을 열지 못했습니다."))}>일괄 저장 이력 열기</button>
    {status && <p role="status">{status}</p>}
    {history.map((entry,i)=><details key={i}><summary>{new Date(entry.savedAt).toLocaleString()} · {entry.files.length}개</summary>
      <ul>{entry.files.map((file,j)=><li key={j}>{file.filename} · 필드 {file.fields} · 수식 {file.formulas} · SHA-256 {file.sha256.slice(0,12)}</li>)}</ul>
    </details>)}
  </details>;
}
