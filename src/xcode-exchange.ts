import { validHarness, type Harness, type Session, type Turn } from "./xcode-session";
import { lastAnswer } from "./xcode-harness";
export const exchangeFormat="xdocs.session/v1";

function portableTurn(turn:Turn, includeAttachments:boolean):Turn {
  return {
    prompt:turn.prompt,
    files: turn.files.map(file=>"text" in file && includeAttachments ? {name:file.name,text:file.text}
      : {name:file.name,text:"[이 세션 파일에는 원본 첨부가 포함되지 않았습니다.]"}),
    answers:turn.answers.map(answer=>({
      stage:answer.stage,text:answer.text,
      elapsedMs:Number.isFinite(answer.elapsedMs) ? answer.elapsedMs : undefined,
      effort:typeof answer.effort==="string" ? answer.effort.slice(0,12) : undefined,
      retries:Number.isSafeInteger(answer.retries) ? answer.retries : undefined,
      ...(typeof answer.skipped==="string" && answer.skipped ? {skipped:answer.skipped.slice(0,100)} : {}),
    })),
    ...(turn.execution ? {execution:{model:turn.execution.model,harness:turn.execution.harness,skills:[...turn.execution.skills],
      configuration:validHarness(turn.execution.configuration!) ? portableHarness(turn.execution.configuration!) : undefined}} : {}),
  };
}
function portableHarness(harness:Harness):Harness {
  return {
    name:harness.name, stages:[...harness.stages], skills:harness.skills.map(skill=>({name:skill.name,instruction:skill.instruction})),
    jobRole:harness.jobRole, supportRole:harness.supportRole, parameters:harness.parameters, examples:harness.examples, effort:harness.effort, stageEfforts:harness.stageEfforts?.slice(),historyTurns:harness.historyTurns,
    policies:harness.policies?.map(policy=>({input:policy.input,condition:policy.condition,parallel:policy.parallel,
      requireReview:policy.requireReview,stopOnEmpty:policy.stopOnEmpty})),
  };
}
export function exportSession(session:Session, title:string, includeAttachments:boolean) {
  const data=JSON.stringify({format:exchangeFormat,title:title.trim().slice(0,120),model:session.model,
    harness:portableHarness(session.harness),turns:session.turns.map(turn=>portableTurn(turn,includeAttachments))},null,2);
  if (new Blob([data]).size>6_000_000) throw Error("교환 파일이 6 MB를 넘습니다. 첨부 텍스트를 제외하거나 다른 세션을 선택하세요.");
  return data;
}
export function importSession(text:string) {
  if (new Blob([text]).size>6_000_000) throw Error("교환 파일은 6 MB 이하를 선택하세요.");
  const data=JSON.parse(text);
  if (data?.format!==exchangeFormat || typeof data.title!=="string" || data.title.length>120 ||
      typeof data.model!=="string" || data.model.length>300 || !validHarness(data.harness) ||
      !Array.isArray(data.turns) || data.turns.length>500 ||
      data.turns.some((turn:Turn)=>typeof turn?.prompt!=="string" || !Array.isArray(turn.answers) || turn.answers.length>12 ||
        turn.answers.some(answer=>typeof answer?.stage!=="string" || typeof answer.text!=="string") ||
        !Array.isArray(turn.files) || turn.files.length>40 ||
        turn.files.some(file=>typeof file?.name!=="string" || !("text" in file) || typeof file.text!=="string") ||
        (turn.execution!==undefined && (typeof turn.execution?.model!=="string" || typeof turn.execution.harness!=="string" ||
          !Array.isArray(turn.execution.skills) || turn.execution.skills.some(skill=>typeof skill!=="string")))))
    throw Error("xdocs 세션 교환 파일 형식을 확인하세요.");
  const result={title:data.title.replace(/[\r\n]+/g," ").trim() || "가져온 xcode 세션",model:data.model,harness:portableHarness(data.harness),
    turns:data.turns.map((turn:Turn)=>portableTurn(turn,true)) as Turn[]};
  if (new Blob([JSON.stringify(result)]).size>4_700_000) throw Error("새 세션에 저장할 수 있는 대화 크기를 넘었습니다.");
  return result;
}
function last(turn?:Turn) {return lastAnswer(turn)?.text || "";}
export function compareSessions(left:Session,right:Session) {
  const common=(turn:Turn,other?:Turn)=>other && turn.prompt===other.prompt &&
    JSON.stringify(turn.answers.map(answer=>[answer.stage,answer.text]))===JSON.stringify(other.answers.map(answer=>[answer.stage,answer.text])) &&
    JSON.stringify(turn.files.map(file=>file.name))===JSON.stringify(other.files.map(file=>file.name));
  let shared=0;
  while (shared<left.turns.length && common(left.turns[shared],right.turns[shared])) shared++;
  return {
    shared,
    rows:Array.from({length:Math.max(left.turns.length,right.turns.length)-shared},(_,index)=>{
      const position=shared+index, a=left.turns[position], b=right.turns[position];
      return { position,left:a?.prompt || "",right:b?.prompt || "",leftAnswer:last(a),rightAnswer:last(b) };
    }),
  };
}
