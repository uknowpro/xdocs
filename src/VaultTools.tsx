import { translate } from "./locale";
import { useEffect, useMemo, useState } from "react";
import { X, RotateCcw, History, Trash2 } from "lucide-react";
import { historySelection } from "./history-selection";
import { pageKind } from "../shared/page-kind.mjs";
import { api } from "./api";
import type { Note, HistoryEntry, TrashEntry } from "./types";
export default function VaultTools({
  mode,
  note,
  onClose,
  onRestored,
  readonly = false,
}: {
  mode: "history" | "trash";
  note?: Note;
  onClose: () => void;
  onRestored: (note: Note) => void;
  readonly?: boolean;
}) {
  const [history, setHistory] = useState<HistoryEntry[]>([]),
    [trash, setTrash] = useState<TrashEntry[]>([]),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false),
    [preview, setPreview] = useState(""),[compare,setCompare]=useState<HistoryEntry>(),[parts,setParts]=useState<number[]>([]);
  const change=useMemo(()=>compare && note && pageKind(note)==="note" && pageKind({...note,body:compare.body,pageKind:undefined})==="note"
    ? historySelection(compare.body,note.body) : undefined,[compare,note]);
  async function restoreParts() {
    if(!note || !change || !parts.length || readonly || busy)return;
    setBusy(true);setError("");
    try {onRestored(await api.save({id:note.id,revision:note.revision,body:change.restore(new Set(parts))}));}
    catch(error){setError(String(error));}
    finally {setBusy(false);}
  }
  useEffect(() => {
    (mode === "history" && note
      ? api.history!(note.id).then(setHistory)
      : api.listTrash!().then(setTrash)
    ).catch((e) => setError(String(e)));
  }, [mode, note]);
  async function restore(revisionOrToken: string) {
    setBusy(true);
    try {
      const n =
        mode === "history"
          ? await api.restoreHistory!({
              id: note!.id,
              revision: note!.revision,
              historyRevision: revisionOrToken,
            })
          : await api.restoreTrash!(revisionOrToken);
      onRestored(n);
    } catch (e) {
      setError(String(e));
    } finally {
      setBusy(false);
    }
  }
  async function purge(entries: TrashEntry[], all = false) {
    if (busy || readonly || !api.purgeTrash || !entries.length) return;
    const prompt = all
      ? translate("휴지통의 {0}개 항목을 영구삭제할까요? 삭제 후에는 복원할 수 없습니다.", entries.length)
      : translate("‘{0}’ 항목을 영구삭제할까요? 삭제 후에는 복원할 수 없습니다.", entries[0].title);
    if (!confirm(prompt)) return;
    setBusy(true);
    setError("");
    try {
      await api.purgeTrash(entries.map((n) => n.token));
      setPreview("");
    } catch (err) {
      setError(String(err));
    } finally {
      try {
        setTrash(await api.listTrash!());
      } catch (err) {
        setError(String(err));
      }
      setBusy(false);
    }
  }
  const rows =
    mode === "history"
      ? history.map((n) => ({ ...n, key: n.revision, date: n.savedAt }))
      : trash.map((n) => ({ ...n, key: n.token, date: n.deletedAt }));
  return (
    <div className="overlay" onClick={onClose}>
      <section
        className="dialog recovery-dialog"
        role="dialog"
        aria-modal="true"
        aria-label={mode === "history" ? translate("변경 이력") : translate("휴지통")}
        onClick={(e) => e.stopPropagation()}
      >
        <header>
          <h2>
            {mode === "history" ? <History size={20} /> : <Trash2 size={20} />}{" "}
            {mode === "history" ? translate("변경 이력") : translate("휴지통")}
          </h2>
          <button
            className="icon-button"
            aria-label={translate("복원 창 닫기")}
            onClick={onClose}
          >
            <X size={18} />
          </button>
        </header>
        {mode === "trash" && api.purgeTrash && (
          <button
            className="button"
            disabled={busy || readonly || !trash.length}
            onClick={() => void purge(trash, true)}
          >{translate("휴지통 비우기")}</button>
        )}
        {error && <p role="alert">{error}</p>}
        {!rows.length && <p className="muted">{translate("아직 보관된 항목이 없습니다.")}</p>}
        {rows.map((n) => (
          <div className="recovery-row" key={n.key}>
            <button onClick={() => {
              setPreview(n.body);setParts([]);
              setCompare(mode==="history"?history.find(entry=>entry.revision===n.key):undefined);
            }}>
              <strong>{n.title}</strong>
              <small>{n.date ? new Date(n.date).toLocaleString() : ""}</small>
            </button>
            <button
              className="button"
              disabled={busy || readonly}
              onClick={() => void restore(n.key)}
            >
              <RotateCcw size={14} />{translate("복원")}</button>
            {mode === "trash" && api.purgeTrash && (
              <button
                className="button"
                disabled={busy || readonly}
                aria-label={n.title + (" " + translate("영구삭제"))}
                onClick={() =>
                  void purge(trash.filter((item) => item.token === n.key))
                }
              >{translate("영구삭제")}</button>
            )}
          </div>
        ))}
        {change && change.changes.length>0 ? <section aria-label={translate("변경 구간 선택")} className="history-sections">
          {change.changes.map(part=><details key={part.id}>
            <summary>{translate("현재") + " "}{part.line}{translate("행 부근 · 변경 구간") + " "}{part.id}</summary>
            <div className="conflict-versions">
              <div><small>{translate("현재")}</small><pre>{part.current || translate("(없음)")}</pre></div>
              <div><small>{translate("이력")}</small><pre>{part.older || translate("(없음)")}</pre></div>
            </div>
            <label><input type="checkbox" checked={parts.includes(part.id)} disabled={readonly || busy}
              onChange={event=>setParts(event.target.checked?[...parts,part.id]:parts.filter(id=>id!==part.id))}/>{" " + translate("구간") + " "}{part.id}{" " + translate("복원")}</label>
          </details>)}
          <button disabled={readonly || busy || !parts.length} onClick={()=>void restoreParts()}>{translate("선택 구간만 복원")}</button>
        </section> : preview && <pre className="history-preview">{preview}</pre>}
        <p className="small-text muted">
          {mode === "history"
            ? translate("이력을 복원하면 현재 내용도 보관합니다.")
            : translate("복원하면 페이지를 다시 열 수 있습니다.")}
        </p>
      </section>
    </div>
  );
}
