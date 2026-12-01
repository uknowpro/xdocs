import { translate } from "./locale";
import { useState } from "react";
import { api } from "./api";
import type { SheetBook } from "./SheetTable";

export default function SheetExport({ book, current, visibleRows, filtered }: {
  book: SheetBook; current: string; visibleRows: number[]; filtered: boolean;
}) {
  const [selected, setSelected] = useState([current]);
  const [visibleOnly, setVisibleOnly] = useState(false);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");
  if (!api.exportSpreadsheet) return null;
  async function save() {
    setSaving(true);
    setMessage("");
    try {
      const sheets = book.sheets.filter(sheet => selected.includes(sheet.id)).map(sheet =>
        visibleOnly && filtered && sheet.id === current
          ? { ...sheet, rows:visibleRows.map(row => sheet.rows[row]).filter(Boolean) } : sheet);
      if (await api.exportSpreadsheet!({ version:1, sheets })) setMessage(translate("선택한 시트를 XLSX로 저장했습니다."));
    } catch (error) { setMessage(error instanceof Error ? error.message : String(error)); }
    finally { setSaving(false); }
  }
  return <details className="sheet-export"><summary>{translate("XLSX 내보내기")}</summary>
    <fieldset disabled={saving}><legend>{translate("포함할 시트")}</legend>{book.sheets.map(sheet => <label key={sheet.id}>
      <input type="checkbox" checked={selected.includes(sheet.id)} onChange={event => setSelected(items =>
        event.target.checked ? [...items, sheet.id] : items.filter(id => id !== sheet.id))} />{sheet.name}
    </label>)}</fieldset>
    {filtered && selected.includes(current) && <label><input type="checkbox" checked={visibleOnly} onChange={event => setVisibleOnly(event.target.checked)} />{translate("현재 탭의 보기 결과만 포함")}</label>}
    <button type="button" disabled={!selected.length || saving} onClick={() => void save()}>{translate("선택한 시트 저장")}</button>
    {message && <p role="status">{message}</p>}
  </details>;
}
