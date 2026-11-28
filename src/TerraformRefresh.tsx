import { useMemo, useState } from "react";
import type { ArchitectureModel } from "./ArchitectureDocument";
import { refreshTerraform, terraformChanges, terraformPatch } from "../shared/terraform-refresh.mjs";
import { api } from "./api";

export default function TerraformRefresh({ current, incoming, apply, cancel }: {
  current: ArchitectureModel;
  incoming: ArchitectureModel;
  apply: (model: ArchitectureModel) => void;
  cancel: () => void;
}) {
  const [keep, setKeep] = useState(false);
  const preview = useMemo(() => {
    try { return { result: refreshTerraform(current, incoming, keep) }; }
    catch (error) { return { error: String(error) }; }
  }, [current, incoming, keep]);
  const changedFiles = [...new Set([...current.sources, ...incoming.sources].map(source => source.name))]
    .filter(name => current.sources.find(source => source.name === name)?.content !== incoming.sources.find(source => source.name === name)?.content);
  return <section className="terraform-refresh" aria-label="Terraform 다시 가져오기 검토">
    <h3>Terraform 다시 가져오기 검토</h3>
    <p>같은 리소스 주소의 위치와 이름을 유지합니다. 경계 참조와 원문은 선택한 프로젝트를 기준으로 갱신합니다.</p>
    {preview.error && <p role="alert">{preview.error}</p>}
    {preview.result && <>
      <p>리소스 추가 {preview.result.added.length}개 · 제거 {preview.result.removed.length}개 · 원문 변경 {changedFiles.length}개</p>
      {[["추가", preview.result.added], ["제거", preview.result.removed], ["원문 변경", changedFiles]].map(([label, entries]) => {
        const items = entries as string[];
        return items.length ? <details key={String(label)}><summary>{label} · {items.length}개</summary><ul>{items.map(item => <li key={item}>{item}</li>)}</ul></details> : null;
      })}
      {preview.result.conflicts.length > 0 && <>
        <p>기존 편집과 새 원문이 겹치는 속성</p>
        <ul>{preview.result.conflicts.map(item => <li key={item.address + ":" + item.key}>{item.address} · {item.key}{!item.available && " · 새 원문에서 편집 불가"}</li>)}</ul>
        {preview.result.conflicts.some(item => item.available) && <label><input type="checkbox" checked={keep} onChange={event => setKeep(event.target.checked)} />편집 가능한 충돌 속성에 기존 값을 유지</label>}
      </>}
    </>}
    <div className="row">
      <button type="button" onClick={cancel}>취소</button>
      <button type="button" disabled={!preview.result} onClick={() => { if (preview.result) apply(preview.result.model); }}>이 도면에 반영</button>
    </div>
  </section>;
}

export function TerraformPatchPanel({ model, baseline }: { model: ArchitectureModel; baseline: ArchitectureModel }) {
  const [excluded, setExcluded] = useState<string[]>([]);
  const [file, setFile] = useState("");
  const [message, setMessage] = useState("");
  const [saving, setSaving] = useState(false);
  const review = useMemo(() => {
    try { return { changes: terraformChanges(model, baseline) }; }
    catch (error) { return { error: String(error) }; }
  }, [model, baseline]);
  const changes = review.changes || [];
  const selection = changes.filter(change => !excluded.includes(change.name)).map(change => change.name);
  const active = changes.some(change => change.name === file) ? file : changes[0]?.name;
  const patch = useMemo(() => {
    if (!active) return "";
    try { return terraformPatch(model, baseline, [active]); }
    catch (error) { return String(error); }
  }, [model, baseline, active]);
  async function save() {
    setMessage("");
    setSaving(true);
    try {
      if (await api.exportTerraformPatch!(model, baseline, selection)) setMessage("Terraform 변경 파일을 내보냈습니다.");
    } catch (error) { setMessage(String(error)); }
    finally { setSaving(false); }
  }
  return <div className="terraform-patch">
    <p>페이지를 열었을 때의 Terraform 원문과 비교합니다. 선택한 변경만 .patch 파일로 저장합니다.</p>
    {review.error && <p role="alert">{review.error}</p>}
    {!changes.length && !review.error && <p>추출할 Terraform 변경이 없습니다.</p>}
    {changes.length > 0 && <>
      <fieldset>
        <legend>추출할 파일</legend>
        {changes.map(change => <label key={change.name}><input type="checkbox" checked={!excluded.includes(change.name)} onChange={event => setExcluded(list => event.target.checked ? list.filter(name => name !== change.name) : [...list, change.name])} />{change.name}</label>)}
      </fieldset>
      <label>변경 파일 보기<select value={active || ""} onChange={event => setFile(event.target.value)}>{changes.map(change => <option key={change.name}>{change.name}</option>)}</select></label>
      <pre aria-label="Terraform 변경 미리보기">{patch}</pre>
      <button type="button" className="button" disabled={saving || !selection.length || !api.exportTerraformPatch} onClick={() => void save()}>선택한 변경을 패치로 저장</button>
      {message && <p role="status">{message}</p>}
    </>}
  </div>;
}
