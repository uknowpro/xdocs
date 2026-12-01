import { translate } from "./locale";
import { useLayoutEffect, useRef, useState } from "react";
import { api } from "./api";
import type { Note } from "./types";

export type MarkdownFolderImport = { id:string; name:string; pages:number; attachments:number; duplicates:string[]; missing:string[] };

export default function MarkdownFolderPreview({ preview, close }: {
  preview: MarkdownFolderImport; close: (notes?: Note[]) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useLayoutEffect(() => { dialog.current?.showModal(); }, []);
  async function finish(apply: boolean) {
    if (busy) return;
    setBusy(true);
    try { close(await api.finishMarkdownFolder!(preview.id, apply) ?? undefined); }
    catch (cause) { setError(String(cause)); setBusy(false); }
  }
  return <dialog ref={dialog} className="sheet-import-preview" aria-label={translate("Markdown 폴더 미리보기")}
    onCancel={event => { event.preventDefault(); void finish(false); }}>
    <header><h2>{translate("Markdown 폴더 가져오기")}</h2><p>{preview.name}{" " + translate("· 페이지") + " "}{preview.pages}{translate("개 · 첨부") + " "}{preview.attachments}개</p></header>
    {preview.duplicates.length > 0 && <details><summary>{translate("제목이 같은 페이지 ·") + " "}{preview.duplicates.length}개</summary>
      <ul>{preview.duplicates.map(name => <li key={name}>{name}</li>)}</ul></details>}
    {preview.missing.length > 0 && <details open><summary>{translate("확인이 필요한 상대 링크 ·") + " "}{preview.missing.length}개</summary>
      <p>{translate("대상을 찾지 못한 링크는 원문을 유지합니다.")}</p>
      <ul>{preview.missing.map((entry, i) => <li key={i}>{entry}</li>)}</ul></details>}
    {error && <p role="alert">{error}</p>}
    <footer>
      <button type="button" disabled={busy} onClick={() => void finish(false)}>{translate("취소")}</button>
      <button type="button" disabled={busy || !preview.pages} onClick={() => void finish(true)}>{translate("폴더와 페이지 가져오기")}</button>
    </footer>
  </dialog>;
}
