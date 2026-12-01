import { translate } from "./locale";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { api } from "./api";
import type { Note } from "./types";

export type SheetImport = { id: string; name: string; delimiter: string };

export default function SheetImportPreview({ source, close }: {
  source: SheetImport;
  close: (result?: { note: Note; warnings: string[] }) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [encoding, setEncoding] = useState("utf-8");
  const [delimiter, setDelimiter] = useState(source.delimiter);
  const [header, setHeader] = useState(false);
  const [result, setResult] = useState<{ rows: string[][]; count: number }>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const reset = () => { setResult(undefined); setError(""); };
  useLayoutEffect(() => { dialog.current?.showModal(); }, []);
  useEffect(() => {
    let current = true;
    const timer = window.setTimeout(() => {
      void api.previewSpreadsheet!(source.id, { encoding, delimiter, header }).then(
        next => { if (current) setResult(next); },
        cause => { if (current) setError(cause instanceof Error ? cause.message : String(cause)); },
      );
    }, 120);
    return () => { current = false; window.clearTimeout(timer); };
  }, [source.id, encoding, delimiter, header]);
  async function finish(action: "save" | "discard" | "fallback") {
    if (busy) return;
    setBusy(true);
    try { close(await api.finishSpreadsheetPreview!(source.id, action) ?? undefined); }
    catch (cause) { setError(cause instanceof Error ? cause.message : String(cause)); setBusy(false); }
  }
  const rows = result?.rows ?? [];
  const columns = Math.max(0, ...rows.map(row => row.length));
  return <dialog ref={dialog} className="sheet-import-preview" aria-label={translate("시트 가져오기 미리보기")}
    onCancel={event => { event.preventDefault(); void finish("discard"); }}>
    <header><h2>{translate("시트 가져오기 미리보기")}</h2><p>{source.name}</p></header>
    <fieldset disabled={busy}>
      <label>{translate("문자 인코딩")}<select value={encoding} onChange={event => { reset(); setEncoding(event.target.value); }}>
          <option value="utf-8">UTF-8</option><option value="euc-kr">{translate("한국어 (CP949)")}</option>
          <option value="utf-16le">UTF-16 LE</option><option value="windows-1252">{translate("Windows 서유럽어")}</option>
        </select>
      </label>
      <label>{translate("구분자")}<select value={delimiter} onChange={event => { reset(); setDelimiter(event.target.value); }}>
          <option value=",">{translate("쉼표")}</option><option value={"\t"}>{translate("탭")}</option><option value=";">{translate("세미콜론")}</option>
        </select>
      </label>
      <label><input type="checkbox" checked={header} onChange={event => { reset(); setHeader(event.target.checked); }} />{translate("첫 행을 헤더로 사용")}</label>
    </fieldset>
    {result && <>
      <p role="status">{result.count.toLocaleString()}{translate("행 · 앞") + " "}{rows.length}{translate("행, 최대 8열")}</p>
      <div className="sheet-import-sample" tabIndex={0} aria-label={translate("가져올 셀 예시")}><table>
        {header && <thead><tr>{Array.from({ length: columns }, (_, i) => <th scope="col" key={i}>{rows[0]?.[i]}</th>)}</tr></thead>}
        <tbody>{(header ? rows.slice(1) : rows).map((row, index) => <tr key={index}>
          {Array.from({ length: columns }, (_, i) => <td key={i}>{row[i]}</td>)}
        </tr>)}</tbody>
      </table></div>
    </>}
    {!result && !error && <p role="status">{translate("파일을 읽고 있습니다.")}</p>}
    {error && <p role="alert">{error.replace(/^Error invoking remote method '[^']+': (?:Error: )?/, "")}</p>}
    <footer>
      <button type="button" disabled={busy} onClick={() => void finish("discard")}>{translate("취소")}</button>
      {error && !result && <button type="button" disabled={busy} onClick={() => void finish("fallback")}>{translate("기본 앱·원본 처리 옵션")}</button>}
      <button type="button" disabled={busy || !result} onClick={() => void finish("save")}>{translate("미리본 시트 가져오기")}</button>
    </footer>
  </dialog>;
}
