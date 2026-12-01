import { translate } from "./locale";
import type { Harness } from "./xcode-session";
import { stageGroups,type StagePolicy } from "./xcode-harness";

export default function HarnessPlan({harness,edit}: {
  harness:Harness;edit?:(policies:StagePolicy[])=>void;
}) {
  function patch(index:number,change:Partial<StagePolicy>) {
    edit?.(harness.stages.map((_,i)=>({...harness.policies?.[i],...(i===index ? change : {})})));
  }
  return <details className="harness-plan">
    <summary>{translate("실행 순서와 승인")}</summary>
    <ol aria-label={translate("하네스 실행 순서")}>
      {stageGroups(harness).map(group=><li key={group.start}>
        <strong>{group.parallel ? (translate("병렬") + " ")+group.parallel : (translate("단계") + " ")+(group.start+1)}</strong>
        {group.requireReview && <small>{" " + translate("· 시작 전 승인")}</small>}
        <ul>{harness.stages.slice(group.start,group.end).map((stage,i)=><li key={i}>
          <span>{group.parallel && (translate("단계 {0} ·", group.start+i+1) + " ")}{stage.split(/\r?\n/)[0].slice(0,140) || translate("지침 입력 필요")}</span>
          {harness.policies?.[group.start+i]?.condition==="previous-result" && <small>{" " + translate("· 이전 결과 있을 때")}</small>}
          {harness.policies?.[group.start+i]?.condition==="previous-empty" && <small>{" " + translate("· 이전 결과 없을 때")}</small>}
        </li>)}</ul>
      </li>)}
    </ol>
    {edit && harness.stages.map((_,index)=>{
      const policy=harness.policies?.[index] || {};
      return <details key={index} className="harness-stage-policy">
        <summary>{translate("단계") + " "}{index+1}{" " + translate("실행 조건")}</summary>
        <label>{translate("단계") + " "}{index+1}{" " + translate("입력")}<select value={policy.input || "all"} onChange={event=>patch(index,{input:event.target.value as StagePolicy["input"]})}>
            <option value="all">{translate("원래 요청과 앞선 단계")}</option><option value="request">{translate("원래 요청")}</option><option value="previous">{translate("직전 단계 결과")}</option>
          </select>
        </label>
        <label>{translate("단계") + " "}{index+1}{" " + translate("조건")}<select value={policy.condition || "always"} onChange={event=>patch(index,{condition:event.target.value as StagePolicy["condition"]})}>
            <option value="always">{translate("항상")}</option><option value="previous-result">{translate("이전 결과가 있을 때")}</option><option value="previous-empty">{translate("이전 결과가 없을 때")}</option>
          </select>
        </label>
        <label>{translate("병렬 그룹 이름")}<input value={policy.parallel || ""} maxLength={16} spellCheck={false}
          placeholder={translate("연속된 단계의 같은 이름")} onChange={event=>patch(index,{parallel:event.target.value.replace(/[^a-zA-Z0-9_-]/g,"")})}/></label>
        <label><input type="checkbox" checked={!!policy.requireReview} onChange={event=>patch(index,{requireReview:event.target.checked})}/>{" " + translate("시작 전에 사용자 승인")}</label>
        <label><input type="checkbox" checked={!!policy.stopOnEmpty} onChange={event=>patch(index,{stopOnEmpty:event.target.checked})}/>{" " + translate("결과가 없으면 이후 단계 중단")}</label>
      </details>;
    })}
  </details>;
}
