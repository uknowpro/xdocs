import path from "node:path";
import { randomUUID } from "node:crypto";
import { readFile, rename, rm, writeFile } from "node:fs/promises";

const tools={
  "xcode:document-input":{label:"PDF 페이지 선택·로컬 OCR",availability:"Poppler 또는 Tesseract 설치 필요"},
  "office:open-local":{label:"원본을 연결된 앱에서 열기",availability:"설치된 Office 또는 PDF 앱"},
  "word:choose-form":{label:"Word 양식 선택", availability:"파일 선택"},
  "word:capture":{label:"Word 선택 영역 가져오기", availability:"Windows Word에서 내보낸 선택 영역"},
  "word:propose":{label:"Word 변경 제안 저장", availability:"가져온 Word 선택 영역"},
  "word:render-template":{label:"Word 고급 양식 렌더링", availability:"Python과 docxtpl 설치 필요"},
  "office:save-batch":{label:"Office 작성본 일괄 저장",availability:"폴더 선택"},
  "office:save-copy":{label:"Office 결과 사본 내보내기", availability:"파일 저장 위치 선택"},
  "xcode:attachment":{label:"이미지·PDF 첨부 저장", availability:"선택한 첨부 파일"},
  "xcode:skills":{label:".claude 스킬 확인", availability:"사용자·로컬 워크스페이스의 스킬 폴더"},
};
export function localToolHistory(directory) {
  const file=path.join(directory,"local-tool-history.json");
  let updates=Promise.resolve();
  async function read() {
    try {
      const rows=JSON.parse(await readFile(file,"utf8"));
      return Array.isArray(rows)?rows.filter(row=>row && Object.hasOwn(tools,row.tool) && typeof row.at==="string" &&
        ["완료","취소","실패"].includes(row.status)).slice(0,120):[];
    } catch(error) {if(error.code==="ENOENT" || error instanceof SyntaxError) return [];throw error;}
  }
  async function log(tool,status) {
    const item={tool,at:new Date().toISOString(),status};
    const operation=updates.then(async()=>{
      const temp=file+"."+randomUUID();
      try {
        await writeFile(temp,JSON.stringify([item,...await read()].slice(0,120)),{mode:0o600});
        await rename(temp,file);
      } finally {await rm(temp,{force:true});}
    });
    updates=operation.catch(()=>{});
    return operation;
  }
  return {
    async report() {
      await updates;
      return {tools:Object.entries(tools).map(([id,info])=>({id,...info})),
        records:(await read()).map(({tool,at,status})=>({tool,at,status}))};
    },
    async invoke(channel,fn,args) {
      if(!Object.hasOwn(tools,channel)) return fn(...args);
      try {
        const result=await fn(...args);
        await log(channel,result===null || result===false ? "취소":"완료").catch(()=>{});
        return result;
      } catch(error) {
        await log(channel,"실패").catch(()=>{});
        throw error;
      }
    },
  };
}
