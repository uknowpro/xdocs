import { useState } from "react";
import { Layers, Save } from "lucide-react";
import type { ArchitecturePresentation, DiagramView } from "./ArchitectureDocument";

const displayKeys = ["arrangements","folded","routes","anchors","refs","resources","notes","crossings"] as const;

export function withDiagramView(saved: ArchitecturePresentation): ArchitecturePresentation {
  return Object.fromEntries(displayKeys.map(key => [key,saved[key]]));
}
function preset(source: ArchitecturePresentation) {
  return Object.fromEntries(displayKeys.flatMap(key => source[key] === undefined ? [] : [[key,source[key]]]));
}

export default function ArchitectureViews({ views, current, snapshot, readonly, onChange, onApply }: {
  views: DiagramView[];
  current: string;
  snapshot: () => Omit<DiagramView,"id"|"name">;
  readonly: boolean;
  onChange: (views: DiagramView[]) => boolean | undefined;
  onApply: (view: DiagramView) => void;
}) {
  const [name, setName] = useState("");
  const [deleting, setDeleting] = useState(false);
  const active = views.find(view => view.id === current);
  function save(existing?: DiagramView) {
    const { presentation, ...mode } = snapshot();
    const title = name.trim() || existing?.name;
    if (!title || views.some(view => view.name === title && view.id !== existing?.id)) return;
    const view = { ...mode, id:existing?.id || crypto.randomUUID(), name:title, presentation:preset(presentation) };
    if (onChange(existing ? views.map(item => item.id === view.id ? view : item) : [...views,view])) {
      onApply(view);
      setName("");
    }
  }
  return <details className="compact-actions diagram-views" onToggle={event => { if (!event.currentTarget.open) setDeleting(false); }}>
    <summary><Layers size={13} />{active?.name || "저장된 도면"}</summary>
    <div className="diagram-view-menu">
      {views.length > 0 && <label>도면 선택
        <select aria-label="저장된 도면 선택" value={active?.id || ""} onChange={event => {
          const view = views.find(item => item.id === event.target.value);
          if (view) onApply(view);
          setName("");
          setDeleting(false);
        }}>
          <option value="" disabled>도면 선택</option>
          {views.map(view => <option key={view.id} value={view.id}>{view.name}</option>)}
        </select>
      </label>}
      {!readonly && <>
        <label>도면 이름 <input maxLength={80} value={name} onChange={event=>setName(event.target.value)}
          placeholder={active?.name || "예: 네트워크 검토"} /></label>
        <div className="diagram-view-commands">
          <button type="button" disabled={!name.trim() || views.length >= 20 || views.some(view=>view.name===name.trim())}
            onClick={() => save()}><Save size={13} />새 도면 저장</button>
          {active && <button type="button" onClick={() => save(active)}
            disabled={views.some(view => view.id !== active.id && view.name === name.trim())}>현재 도면 갱신</button>}
          {active && <button type="button" onClick={() => setDeleting(!deleting)}>도면 삭제</button>}
        </div>
      </>}
      {active && deleting && <div className="diagram-view-commands"><span>“{active.name}” 보기를 삭제할까요?</span>
        <button type="button" onClick={() => { onChange(views.filter(view => view.id !== active.id)); setDeleting(false); }}>삭제 확인</button>
      </div>}
      {!views.length && readonly && <small>저장된 도면이 없습니다.</small>}
    </div>
  </details>;
}
