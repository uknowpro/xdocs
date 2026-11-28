import { useState } from "react";
import { expandStages, harnessRoles, jobRoles, parameterNames, type Harness, type SkillSnapshot } from "./xcode-session";
import { simulateHarness, type StageExpectation } from "./xcode-harness";
import { api } from "./api";
import type { LocalToolHistory, Note } from "./types";

const states:Record<StageExpectation,string>={run:"실행",skip:"건너뜀",review:"승인 후 실행",stop:"중단"};
type Props={value:Harness;onChange:(patch:Partial<Harness>)=>void;skillFiles:(SkillSnapshot & {scope:string})[];pages:Note[]};

export default function HarnessReview({value,onChange,skillFiles,pages}:Props) {
  const [checked,setChecked]=useState<string>();
  const [log,setLog]=useState<LocalToolHistory>();
  const [logError,setLogError]=useState("");
  const names=parameterNames(value.stages).slice(0,48);
  const cases=value.examples || [];
  const snapshot=JSON.stringify([value.stages,value.policies,cases]);
  const origin=pages.find(page=>page.id===value.origin?.page);
  return <>
    <label>보조 직무 역할<select value={value.supportRole || ""} onChange={e=>onChange({supportRole:jobRoles.find(role=>role.name===e.target.value)?.name})}>
      <option value="">없음</option>{jobRoles.filter(role=>role.name!==value.jobRole).map(role=><option key={role.name}>{role.name}</option>)}
    </select></label>
    <details className="harness-preview">
      <summary>단계 매개변수 · {names.length}개</summary>
      {!names.length && <p>단계 지침에 {"{{scope}}"}처럼 이름을 적으면 세션마다 값을 지정할 수 있습니다.</p>}
      {names.map(name=><label key={name}>{name}<input value={value.parameters?.[name] || ""} maxLength={4000}
        onChange={e=>onChange({parameters:{...Object.fromEntries(Object.entries(value.parameters || {}).filter(([key])=>names.includes(key))),[name]:e.target.value}})}/></label>)}
      {names.length>0 && <ol aria-label="치환한 지침 미리보기">{expandStages(value.stages,value.parameters).map((stage,i)=><li key={i}>{stage}</li>)}</ol>}
    </details>
    <details className="harness-preview">
      <summary>하네스 회귀 예제 · {cases.length}개</summary>
      <p>모델 호출 없이 조건, 병렬 그룹, 승인과 중단을 검사합니다.</p>
      {cases.map((example,index)=>{
        const update=(patch:Partial<typeof example>)=>onChange({examples:cases.map((item,i)=>i===index?{...item,...patch}:item)});
        const actual=simulateHarness(value,example.outputs);
        return <fieldset key={index}>
          <legend>예제 {index+1}</legend>
          <label>예제 이름<input value={example.name} maxLength={100} onChange={e=>update({name:e.target.value})}/></label>
          {value.stages.map((_,stage)=><div key={stage} className="harness-case-row">
            <label>단계 {stage+1} 가상 응답<input value={example.outputs[stage] || ""} maxLength={1000}
              onChange={e=>update({outputs:value.stages.map((__,i)=>i===stage?e.target.value:example.outputs[i] || "")})}/></label>
            <label>단계 {stage+1} 기대 상태<select value={example.expected[stage] || "run"} onChange={e=>update({
              expected:value.stages.map((__,i)=>i===stage?e.target.value as StageExpectation:example.expected[i] || "run")
            })}>{Object.entries(states).map(([id,name])=><option key={id} value={id}>{name}</option>)}</select></label>
          </div>)}
          {checked===snapshot && <p role="status">{actual.every((state,i)=>state===(example.expected[i] || "run"))?"통과":"기대 상태와 다름"} · {actual.map(state=>states[state]).join(" → ")}</p>}
          <button type="button" onClick={()=>onChange({examples:cases.filter((_,i)=>i!==index)})}>예제 제거</button>
        </fieldset>;
      })}
      <button type="button" disabled={cases.length>=12} onClick={()=>onChange({examples:[...cases,{name:"",outputs:[],expected:[]}]})}>예제 추가</button>
      <button type="button" disabled={!cases.length} onClick={()=>setChecked(snapshot)}>로컬 회귀 검사</button>
    </details>
    {(value.origin || value.supportRole || value.skills.some(skill=>skill.source)) && <details className="harness-preview">
      <summary>고정된 하네스 의존성</summary>
      {harnessRoles(value).map(role=><p key={role}>{role}</p>)}
      {value.origin && <p>{origin?.title || "저장한 워크스페이스 템플릿"} · {value.origin.revision.slice(0,12)}{origin && origin.revision!==value.origin.revision?" · 원본 이후 변경됨":""}</p>}
      {value.skills.map((skill,index)=>{
        if(!skill.source) return null;
        const latest=skillFiles.find(file=>file.source?.scope===skill.source?.scope && file.source?.path===skill.source?.path);
        const changed=!!latest && latest.source?.sha256!==skill.source.sha256;
        return <div key={index}>
          <p>{skill.name} · {skill.source.scope} · {skill.source.version || skill.source.sha256.slice(0,12)}</p>
          <small>{skill.source.path} · {changed?"원본 이후 변경됨":latest?"원본 확인됨":"선택한 스냅샷"}</small>
          {changed && latest && <details>
            <summary>스킬 지침 비교</summary>
            <label>현재 지침<textarea readOnly value={skill.instruction}/></label>
            <label>새 지침<textarea readOnly value={latest.instruction}/></label>
            <button type="button" onClick={()=>onChange({skills:value.skills.map((item,i)=>i===index?{
              name:latest.name,instruction:latest.instruction,source:latest.source
            }:item)})}>새 버전 고정</button>
          </details>}
        </div>;
      })}
    </details>}
    {api.xcodeLocalTools && <details className="harness-preview">
      <summary>로컬 도구 · 사용 기록</summary>
      <button type="button" onClick={()=>void api.xcodeLocalTools!().then(report=>{setLog(report);setLogError("");})
        .catch(()=>setLogError("로컬 도구 기록을 열지 못했습니다."))}>도구와 기록 불러오기</button>
      {logError && <p role="status">{logError}</p>}
      {log && <>
        <ul>{log.tools.map(tool=><li key={tool.id}>{tool.label} · {tool.availability}</li>)}</ul>
        <p>도구 이름, 시각과 결과를 이 기기에 저장합니다.</p>
        {log.records.length ? <ol>{log.records.slice(0,20).map((record,i)=><li key={i}>
          {new Date(record.at).toLocaleString()} · {log.tools.find(tool=>tool.id===record.tool)?.label} · {record.status}
        </li>)}</ol> : <p>최근 사용 기록이 없습니다.</p>}
      </>}
    </details>}
  </>;
}
