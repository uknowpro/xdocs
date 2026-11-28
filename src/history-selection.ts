import { diffLines } from "diff";
import {parentHeader} from "../shared/page-parent.mjs";

type Part={kind:"same";text:string}|{kind:"change";id:number;current:string;older:string;line:number};
export function historySelection(before:string,current:string) {
  const strip=(text:string)=>text.replace(parentHeader,"");
  const currentText=strip(current);
  const changes=diffLines(currentText,strip(before),{timeout:180,maxEditLength:2000});
  if(!changes)return;
  const parts:Part[]=[];
  let line=1,id=0;
  for(const change of changes) {
    if(!change.added && !change.removed)parts.push({kind:"same",text:change.value});
    else {
      const last=parts.at(-1);
      const item=last?.kind==="change"?last:{kind:"change" as const,id:++id,line,current:"",older:""};
      if(last!==item)parts.push(item);
      if(change.added)item.older+=change.value;
      else item.current+=change.value;
    }
    if(!change.added)line+=change.count || 0;
  }
  if(id>150)return;
  const metadata=(current.match(parentHeader)?.[0] || "");
  return {
    changes:parts.filter((part):part is Extract<Part,{kind:"change"}>=>part.kind==="change"),
    restore:(checked:Set<number>)=>metadata+parts.map(part=>part.kind==="same"?part.text:checked.has(part.id)?part.older:part.current).join(""),
  };
}
