import {lastAnswer} from "./xcode-harness";
import {harnessRoles,type Harness,type InputFile,type Turn} from "./xcode-session";

const utf8 = new TextEncoder();
const bytes = (value:string) => utf8.encode(value).length;
function fileStats(files:InputFile[]) {
  return files.reduce((sum,file)=>{
    if ("text" in file) sum.text+=bytes(file.name)+bytes(file.text);
    else sum.media++;
    return sum;
  },{text:0,media:0});
}

export function contextBudget(prompt:string, history:Turn[], files:InputFile[], harness:Harness) {
  const historyStats=history.reduce((sum,turn)=>{
    const details=fileStats(turn.files);
    sum.dialogue+=bytes(turn.prompt)+bytes(lastAnswer(turn)?.text || "");
    sum.text+=details.text;
    sum.media+=details.media;
    return sum;
  },{dialogue:0,text:0,media:0});
  const current=fileStats(files);
  const segments=[
    {key:"prompt",label:"현재 요청",bytes:bytes(prompt)},
    {key:"history",label:"이전 대화",bytes:historyStats.dialogue},
    {key:"attachments",label:"첨부 텍스트",bytes:current.text+historyStats.text},
    {key:"stages",label:"단계 지침",bytes:harnessRoles(harness).reduce((total,role)=>total+bytes(role),0)+harness.stages.reduce((count,stage)=>count+bytes(stage),0)},
    {key:"skills",label:"스킬",bytes:harness.skills.reduce((count,skill)=>count+bytes(skill.name)+bytes(skill.instruction),0)},
  ];
  const total=segments.reduce((sum,segment)=>sum+segment.bytes,0);
  // This describes the input before tokenizer-specific formatting and multi-modal encoding.
  return {segments,total,media:current.media+historyStats.media,recentTurns:history.length};
}
