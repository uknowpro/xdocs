import { translate } from "./locale";
import { useState } from "react";
import { api } from "./api";
import type { InputFile } from "./xcode-session";

export default function LocalDocumentInput({mode,disabled,close,add}:{
  mode:"pages"|"ocr";disabled:boolean;close:()=>void;add:(input:InputFile)=>void;
}) {
  const [file,setFile]=useState<File>();
  const [first,setFirst]=useState("1"),[last,setLast]=useState("");
  const [language,setLanguage]=useState("kor+eng"),[busy,setBusy]=useState(false),[error,setError]=useState("");
  const pdf=!!file?.name.toLowerCase().endsWith(".pdf");
  async function attach() {
    if(!file || !api.localDocumentInput || busy) return;
    if(file.size>12*1024*1024){setError(translate("12MB 이하 문서를 선택하세요."));return;}
    setBusy(true);setError("");
    try {
      const input=await api.localDocumentInput({name:file.name,bytes:new Uint8Array(await file.arrayBuffer()),mode,
        first:pdf?Number(first):1,last:pdf?Number(last || first):1,language:mode==="ocr"?language:"eng"});
      add(input);close();
    } catch(error) {setError(error instanceof Error ? error.message : String(error));}
    finally {setBusy(false);}
  }
  const label=mode==="pages"?translate("PDF 페이지 첨부"):translate("로컬 OCR 첨부");
  return <section className="office-form" aria-label={label}>
    <header><strong>{label}</strong><button disabled={busy} onClick={close} aria-label={label+(" " + translate("닫기"))}>{translate("닫기")}</button></header>
    <fieldset disabled={disabled || busy}>
      <label>{mode==="pages"?translate("PDF 파일"):translate("이미지 또는 PDF")}
        <input autoFocus type="file" accept={mode==="pages"?".pdf":".pdf,.png,.jpg,.jpeg,.webp,.tif,.tiff"}
          onChange={event=>{setFile(event.target.files?.[0]);setFirst("1");setLast("");setError("");}}/>
      </label>
      {pdf && <div className="workspace-view-controls">
        <label>{translate("첫 페이지")}<input type="number" min="1" value={first} onChange={e=>setFirst(e.target.value)}/></label>
        <label>{translate("마지막 페이지")}<input type="number" min={first} placeholder={first} value={last} onChange={e=>setLast(e.target.value)}/></label>
      </div>}
      {mode==="ocr" && <label>{translate("OCR 언어")}<select value={language} onChange={event=>setLanguage(event.target.value)}>
        <option value="kor+eng">{translate("한국어 + 영어")}</option><option value="kor">{translate("한국어")}</option><option value="eng">{translate("영어")}</option>
      </select></label>}
      <small>{mode==="pages"?translate("최대 12쪽을 첨부합니다. 로컬 Poppler를 사용합니다."):translate("로컬 Tesseract와 선택 언어를 사용합니다. 첨부 전 모델 서버로 전송하지 않습니다.")}</small>
      <button type="button" disabled={!file} onClick={()=>void attach()}>{busy?translate("문서 처리 중…"):translate("첨부에 추가")}</button>
    </fieldset>
    {error && <p role="alert">{error}</p>}
  </section>;
}
