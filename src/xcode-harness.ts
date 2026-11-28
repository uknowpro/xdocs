import type { Harness, Turn } from "./xcode-session";

export type StagePolicy = {
  input?: "request" | "previous" | "all";
  condition?: "always" | "previous-result" | "previous-empty";
  parallel?: string;
  requireReview?: boolean;
  stopOnEmpty?: boolean;
};
export type StageGroup={start:number;end:number;parallel?:string;requireReview:boolean};

export function validPolicies(policies:unknown, count:number): boolean {
  if (policies===undefined) return true;
  if(!Array.isArray(policies) || policies.length!==count) return false;
  const groups=new Set<string>();
  let previous="";
  for (const policy of policies) {
    if (!policy || typeof policy!=="object" || Array.isArray(policy) ||
        (policy.input!==undefined && !["request","previous","all"].includes(policy.input)) ||
        (policy.condition!==undefined && !["always","previous-result","previous-empty"].includes(policy.condition)) ||
        (policy.parallel!==undefined && (typeof policy.parallel!=="string" || !/^[a-zA-Z0-9_-]{0,16}$/.test(policy.parallel))) ||
        (policy.requireReview!==undefined && typeof policy.requireReview!=="boolean") ||
        (policy.stopOnEmpty!==undefined && typeof policy.stopOnEmpty!=="boolean")) return false;
    const next=policy.parallel || "";
    if (next && next!==previous && groups.has(next)) return false;
    if(next) groups.add(next);
    previous=next;
  }
  return true;
}

export function stageGroups(harness:Harness):StageGroup[] {
  const groups:StageGroup[]=[];
  for(let i=0;i<harness.stages.length;) {
    const group=harness.policies?.[i]?.parallel || "";
    let end=i+1;
    while(group && harness.policies?.[end]?.parallel===group) end++;
    groups.push({start:i,end,...(group && end-i>1 ? {parallel:group}:{}),
      requireReview:harness.policies?.slice(i,end).some(policy=>policy.requireReview) || false});
    i=end;
  }
  return groups;
}
export const hasHarnessResult=(value?:string)=>!!value?.trim() && !/^(?:```(?:text|markdown)?\s*)?(?:NO_RESULT|\[NO_RESULT\])\s*(?:```)?$/i.test(value.trim());
export function stageAllowed(policy:StagePolicy|undefined, previous?:string) {
  return policy?.condition==="previous-result" ? hasHarnessResult(previous) :
    policy?.condition==="previous-empty" ? !hasHarnessResult(previous) : true;
}

export function builderHarness(name:string, config:{
  prompt:string;
  origin?:{page:string;revision:string};
  outputFormat?:string;
  rules:{label:string;instruction:string;kind:string;column:number;threshold:number;keyword?:string;input?:string;stopOnEmpty?:boolean}[];
}):Harness {
  const resultFormat=config.outputFormat==="evidence-json"
    ? "근거와 결론을 서로 다른 필드로 구분한 JSON을 반환하세요. 제공한 행 번호를 인용하세요."
    : "근거가 있는 판단을 정리하고 원문 행 번호를 표시하세요.";
  return {
    origin:config.origin && {...config.origin},
    name:name.trim().slice(0,120) || "Builder 작업",
    stages:config.rules.map(rule=>[
      rule.label,rule.instruction,"검토 방식: "+rule.kind,"검토 열: "+(rule.column+1),
      "기준값: "+rule.threshold,rule.keyword && "검색어: "+rule.keyword,
      resultFormat,"적용할 행 또는 근거가 하나도 없다면 NO_RESULT만 반환하세요.",
    ].filter(Boolean).join("\n")),
    policies:config.rules.map((rule,index)=>({
      input:index>0 && rule.input==="previous" ? "previous" : "request",
      stopOnEmpty:rule.stopOnEmpty===true,
    })),
    skills:config.prompt.trim() ? [{name:"Builder 결과 작성 지침",instruction:config.prompt}] : [],
  };
}

export function lastAnswer(turn?:Turn) {
  if (!turn) return;
  for (let i=turn.answers.length-1;i>=0;i--) {
    const answer=turn.answers[i];
    if (!answer.skipped && answer.text) return answer;
  }
}

export type StageExpectation = "run" | "skip" | "review" | "stop";
export type HarnessExample = {name:string;outputs:string[];expected:StageExpectation[]};
export function simulateHarness(harness:Harness, outputs:string[]):StageExpectation[] {
  const result:StageExpectation[]=[];
  let previous:string|undefined, stopped=false;
  for(const group of stageGroups(harness)) {
    const last=previous;
    for(let i=group.start;i<group.end;i++) {
      const policy=harness.policies?.[i];
      const state=stopped?"stop":!stageAllowed(policy,last)?"skip":group.requireReview?"review":"run";
      result.push(state);
      previous=(state==="run" || state==="review") ? outputs[i] || "" : "";
    }
    if(result.slice(group.start,group.end).some((state,index)=>
      (state==="run" || state==="review") && harness.policies?.[group.start+index]?.stopOnEmpty &&
      !hasHarnessResult(outputs[group.start+index]))) stopped=true;
  }
  return result;
}
