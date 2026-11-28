import { pageKind } from "../shared/page-kind.mjs";
import { terraformAddress } from "../shared/architecture.mjs";
import { columnName, workbook, architecture } from "./workspace-input";
import { readPageRecovery, recoveryKey } from "./page-recovery";
import { decode } from "./xcode-session";
import type { Note } from "./types";

type Target =
  | {kind:"sheet";sheet:string;range:string}
  | {kind:"terraform";resource?:string;file?:string;line?:number}
  | {kind:"analyzer";run:string;finding?:number;path?:number}
  | {kind:"xcode";turn:number};
export type SearchMatch={note:Note;label:string;excerpt:string;target:Target};
const typed=new Set(["architecture","sheets","analyzer","xcode"]);
type AnalysisSearch = {id:string;report:{rows:string[][];paths:{nodes:string[];evidence:string[]}[]}};
export async function searchPageTargets(scope:string, query:string, notes:Note[], first:Note[], read:(id:string)=>Promise<Note>):Promise<SearchMatch[]> {
  const term=query.trim().toLocaleLowerCase();
  if(term.length<2) return [];
  const matching=(text:string)=>text.toLocaleLowerCase().includes(term);
  const byId=new Map(notes.map(note=>[note.id,note]));
  const candidates=new Map<string,Note>();
  for(const source of [...first,...notes]) {
    const note=byId.get(source.id) || source;
    if(typed.has(pageKind(note))) candidates.set(note.id,note);
  }
  const batches=await Promise.allSettled([...candidates.values()].slice(0,24).map(async unloaded=>{
    const hits:SearchMatch[]=[];
    const add=(label:string,excerpt:string,target:Target)=>{if(hits.length<3)hits.push({note:unloaded,label,excerpt:excerpt.trim().slice(0,180),target});};
    if(pageKind(unloaded)==="analyzer") {
      const runs=(await readPageRecovery<AnalysisSearch[]>("analysis",recoveryKey(scope,unloaded.id))) || [];
      for(const {id,report} of runs) {
        if(hits.length>=3) break;
        for(let finding=0;finding<report.rows.length && hits.length<3;finding++) {
          const details=report.rows[finding].filter(Boolean).join(" · ");
          if(matching(details)) add("발견 "+(finding+1),details,{kind:"analyzer",run:id,finding});
        }
        for(let path=0;path<report.paths.length && hits.length<3;path++) {
          const text=report.paths[path].nodes.join(" → ");
          if(matching(text) || report.paths[path].evidence.some(matching)) add("경로 "+(path+1),text,{kind:"analyzer",run:id,path});
        }
      }
      return hits;
    }
    const note=unloaded.unloaded ? await read(unloaded.id) : unloaded;
    const book=workbook(note);
    if(book) for(const sheet of book.sheets) {
      if(hits.length>=3) break;
      for(let row=0;row<sheet.rows.length && hits.length<3;row++)
        for(let column=0;column<sheet.rows[row].length && hits.length<3;column++) {
          const cell=String(sheet.rows[row][column] ?? "");
          const range=columnName(column+1)+(row+1);
          if(matching(cell) || matching(sheet.name+" "+range))
            add(sheet.name+" · "+range,cell,{kind:"sheet",sheet:sheet.id,range});
        }
    }
    const model=architecture(note);
    if(model) {
      for(const node of model.nodes) {
        if(hits.length>=3) break;
        const address=String(terraformAddress(node));
        if(matching([node.label,address,node.sourceFile || ""].join(" ")))
          add(address,node.label,{kind:"terraform",resource:node.id,file:node.sourceFile,line:node.sourceLine});
      }
      for(const file of model.sources) {
        if(hits.length>=3) break;
        const rows=file.content.split("\n");
        for(let line=0;line<rows.length && hits.length<3;line++)
          if(matching(rows[line]) && !hits.some(hit=>hit.target.kind==="terraform" && hit.target.file===file.name && hit.target.line===line+1))
            add(file.name+":"+(line+1),rows[line],{kind:"terraform",file:file.name,line:line+1});
      }
    }
    const session=decode(note.body);
    session?.turns.forEach((turn,index)=>{
      const text=[turn.prompt,...turn.answers.map(answer=>answer.text)].find(matching);
      if(text) {const offset=Math.max(0,text.toLocaleLowerCase().indexOf(term)-30);add("대화 "+(index+1),text.slice(offset),{kind:"xcode",turn:index});}
    });
    return hits;
  }));
  return batches.flatMap(batch=>batch.status==="fulfilled"?batch.value:[]).slice(0,18);
}
