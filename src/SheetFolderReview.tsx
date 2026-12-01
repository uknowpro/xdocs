import { translate } from "./locale";
import { useLayoutEffect, useRef, useState } from "react";
import { api } from "./api";
import type { Note } from "./types";

export type FolderReview = { id:string; name:string; removed:string[]; files:{ name:string; kind:"added"|"changed" }[] };
export type FolderCheck = { name:string; count:number; error?:string; conflicts:{ sheet:string; detail:string; row?:number; column?:number }[] };

export default function SheetFolderReview({ review, close }: {
  review: FolderReview; close: (value?: {note?:Note; saved:number; messages:string[]}) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [key, setKey] = useState("");
  const [checked, setChecked] = useState<FolderCheck[]>();
  const [busy, setBusy] = useState(false);
  const [keep, setKeep] = useState(false);
  const [error, setError] = useState("");
  useLayoutEffect(() => { dialog.current?.showModal(); }, []);
  async function check() {
    setBusy(true);
    setError("");
    try { setChecked(await api.checkSheetFolder!(review.id,key.trim())); }
    catch (cause) { setChecked(undefined); setError(String(cause)); }
    finally { setBusy(false); }
  }
  async function finish(save: boolean) {
    if (busy) return;
    setBusy(true);
    try { close(await api.applySheetFolder!(review.id,save ? keep ? "local" : "clean" : "cancel") ?? undefined); }
    catch (cause) { setError(String(cause)); setBusy(false); }
  }
  return <dialog ref={dialog} className="sheet-import-preview" aria-label={translate("시트 폴더 변경 검토")}
    onCancel={event => { event.preventDefault(); void finish(false); }}>
    <header><h2>{translate("시트 폴더 변경 검토")}</h2><p>{review.name}</p></header>
    <ul>{review.files.map(file => <li key={file.name}>{file.kind === "added" ? translate("추가됨") : translate("변경됨")} · {file.name}</li>)}</ul>
    {review.removed.length > 0 && <details><summary>{translate("사라진 원본 ·") + " "}{review.removed.length}개</summary>
      <p>{translate("해당 파일의 기존 페이지를 보존합니다.")}</p><ul>{review.removed.map(file => <li key={file}>{file}</li>)}</ul>
    </details>}
    {!!review.files.length && <div className="sheet-view-fields">
      <label>{translate("고유 키 열 (선택)")}<input value={key} maxLength={2} placeholder="A" disabled={busy}
        onChange={event => { setKey(event.target.value.toUpperCase()); setChecked(undefined); }} /></label>
      <button type="button" disabled={busy} onClick={() => void check()}>{translate("변경 파일 검사")}</button>
    </div>}
    {checked && <div className="sheet-folder-results">{checked.map(file => <details key={file.name}>
      <summary>{file.name} · {file.error ? translate("확인 필요") : file.count ? (translate("충돌") + " ") + file.count + "건" : translate("반영 가능")}</summary>
      {file.error && <p>{file.error}</p>}
      {file.conflicts.length > 0 && <ul>{file.conflicts.map((item,i) => <li key={i}>{item.sheet}
        {item.row !== undefined && item.column !== undefined && (" " + translate("· {0}행 {1}열", item.row+1, item.column+1))} · {item.detail}</li>)}</ul>}
    </details>)}</div>}
    {checked?.some(file => file.count) && <label><input type="checkbox" checked={keep} disabled={busy} onChange={event => setKeep(event.target.checked)}/>{translate("충돌 위치는 내 값으로 유지하고 반영")}</label>}
    {error && <p role="alert">{error}</p>}
    <footer>
      <button type="button" disabled={busy} onClick={() => void finish(false)}>{review.files.length ? translate("취소") : translate("닫기")}</button>
      {!!review.files.length && <button type="button" disabled={busy || !checked?.some(file => !file.error && (keep || !file.count))}
        onClick={() => void finish(true)}>{translate("검토한 변경 반영")}</button>}
    </footer>
  </dialog>;
}
