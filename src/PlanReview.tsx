import { translate } from "./locale";
import { useEffect, useMemo, useRef, useState } from "react";
import PlanComparison from "./PlanComparison";
import { architectureEdges } from "../shared/architecture.mjs";
import {
  reviewPlan,
  planNode,
  planModuleTarget,
} from "../shared/plan-review.mjs";
import type { ArchitectureModel } from "./ArchitectureDocument";

export type PlanRows = {
  address: string;
  action: string;
  module: string;
  declaration: string;
  index: string;
  reason: string;
  wholeReplacement: boolean;
  hiddenAll?:boolean;
  sensitiveKeys?:string[];
  fields: {
    key: string;
    before: string;
    after: string;
    replacementPaths: string[];
  }[];
}[];
export default function PlanReview({
  model,
  selected,
  rows,
  setRows,
  display,
  onDisplay,
  onNode,
  onSource,
  saveReview,
  readonly,
}: {
  saveReview: (text: string) => Promise<void>;
  readonly: boolean;
  selected: string;
  model: ArchitectureModel;
  rows: PlanRows;
  setRows: (r: PlanRows) => void;
  display:"instances"|"declarations";
  onDisplay:(value:"instances"|"declarations")=>void;
  onNode: (id: string) => void;
  onSource: (id: string, file: string, address: string) => void;
}) {
  const [status, setStatus] = useState("");
  const [moduleFilter, setModuleFilter] = useState("*"),
    [actionFilter, setActionFilter] = useState(""),
    [search, setSearch] = useState("");
  const [checked, setChecked] = useState<Set<number>>(new Set()),
    [checklist, setChecklist] = useState(""),
    [saving, setSaving] = useState(false);
  const visible = rows
    .map((row, index) => ({ row, index }))
    .filter(
      ({ row }) =>
        (moduleFilter === "*" || row.module === moduleFilter) &&
        (!actionFilter || row.action === actionFilter) &&
        row.address.toLowerCase().includes(search.trim().toLowerCase()),
    );
  const groups = useMemo(()=>{
    const byDeclaration = new Map<string, typeof visible>();
    for (const item of visible) {
      const address = item.row.module.replace(/\[(?:\d+|"(?:\\.|[^"\\])*")\]/g,"");
      const name = address ? address + "." + item.row.declaration : item.row.declaration;
      const entries = byDeclaration.get(name) || [];
      entries.push(item);
      byDeclaration.set(name,entries);
    }
    return [...byDeclaration];
  },[visible]);
  const [limit,setLimit] = useState(40);
  useEffect(()=>setLimit(40),[moduleFilter,actionFilter,search,display]);
  const summary = [
    translate("생성"),
    translate("수정"),
    translate("교체"),
    translate("삭제"),
    ...new Set(rows.map((row) => row.action)),
  ].filter((v, i, a) => a.indexOf(v) === i);
  function clearSelection() {
    setChecked(new Set());
    setChecklist("");
    setSearch("");
    setModuleFilter("*");
    setActionFilter("");
    setLimit(40);
  }
  async function save() {
    if (saving || readonly || !checked.size) return;
    setSaving(true);
    try {
      const lines: string[] = [];
      const text = (value: string) =>
        value
          .replace(/[\r\n]+/g, " ")
          .replaceAll("&", "&amp;")
          .replaceAll("<", "&lt;")
          .replaceAll(">", "&gt;")
          .replace(/([\\`*_{}\[\]#!|])/g, "\\$1");
      const edges = architectureEdges(model);
      for (const index of checked) {
        const row = rows[index];
        if (!row) continue;
        lines.push("## " + text(row.action + " · " + row.address), "");
        const id = planNode(row.address, model.nodes);
        const call = planModuleTarget(row, model);
        const neighbours = new Set(
          edges.filter((edge) => edge.target === id).map((edge) => edge.source),
        );
        const linked = model.nodes
          .filter((n) => neighbours.has(n.id))
          .map((n) => n.label);
        lines.push(
          id
            ? (translate("도면 리소스 ·") + " ") +
                text(model.nodes.find((n) => n.id === id)!.label)
            : call
              ? (translate("도면 모듈 ·") + " ") + text(call.address)
              : translate("도면에 대응하는 리소스 없음"),
          "",
        );
        if (linked.length)
          lines.push((translate("직접 참조하는 리소스 ·") + " ") + text(linked.join(", ")), "");
        if (row.action === "교체")
          lines.push((translate("교체 근거 ·") + " ") + text(reason(row)), "");
        for (const f of row.fields)
          lines.push(
            "- " + text(f.key) + " · " + text(f.before) + " → " + text(f.after),
          );
        lines.push("");
      }
      lines.push(
        translate("## 확인할 사항"),
        "",
        ...checklist
          .split("\n")
          .filter((s) => s.trim())
          .map((s) => "- [ ] " + text(s)),
      );
      await saveReview(lines.join("\n"));
      setChecked(new Set());
      setStatus(translate("검토 노트를 저장했습니다."));
    } catch (e) {
      setStatus(String(e));
    } finally {
      setSaving(false);
    }
  }
  function reason(row: PlanRows[number]) {
    const paths = row.fields.flatMap((f) => f.replacementPaths);
    return (
      [
        ...paths,
        ...(row.wholeReplacement ? [translate("리소스 전체")] : []),
        ...(row.reason ? [row.reason] : []),
      ].join(" · ") || translate("계획에 사유 없음")
    );
  }
  const generation = useRef(0);
  const panel = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    const items =
      panel.current?.querySelectorAll<HTMLDetailsElement>("[data-plan-node]");
    if (!items || !panel.current || !rows.length) return;
    for (const item of items) {
      item.open = item.dataset.planNode === selected;
      if (item.open) panel.current.open = true;
    }
  }, [rows, selected]);
  return (
    <details ref={panel} className="arch-review-issues">
      <summary>{translate("Terraform plan 검토")}</summary>
      <label>{translate("로컬 plan JSON")}<input
          type="file"
          accept=".json"
          onChange={async (e) => {
            const file = e.target.files?.[0];
            e.target.value = "";
            if (!file) return;
            const ticket = ++generation.current;
            clearSelection();
            setRows([]);
            setStatus(translate("읽는 중…"));
            try {
              if (file.size > 32 * 1024 * 1024) throw Error();
              const next = reviewPlan(JSON.parse(await file.text()));
              if (ticket === generation.current) {
                setRows(next);
                setStatus(file.name + " · " + next.length + translate("개 항목"));
              }
            } catch {
              if (ticket === generation.current)
                setStatus(
                  translate("plan JSON을 읽지 못했습니다. 형식과 크기(최대 32 MiB)를 확인하세요."),
                );
            }
          }}
        />
      </label>
      {status && <p role="status">{status}</p>}
      {rows.length > 0 && (
        <button
          onClick={() => {
            generation.current++;
            clearSelection();
            setRows([]);
            setStatus("");
          }}
        >{translate("계획 닫기")}</button>
      )}
      {rows.length > 0 && (
        <>
          <div className="segmented" role="group" aria-label={translate("plan 표시 단위")}>
            <button type="button" className={display==="declarations"?"selected":""} aria-pressed={display==="declarations"}
              onClick={()=>onDisplay("declarations")}>{translate("선언별")}</button>
            <button type="button" className={display==="instances"?"selected":""} aria-pressed={display==="instances"}
              onClick={()=>onDisplay("instances")}>{translate("인스턴스별")}</button>
          </div>
          <PlanComparison key={generation.current} before={rows}/>
          <p aria-label={translate("작업 건수")}>
            {summary
              .map(
                (action) =>
                  action +
                  " " +
                  rows.filter((row) => row.action === action).length,
              )
              .join(" · ")}
          </p>
          <label>{translate("모듈 경로")}<select
              aria-label={translate("모듈 경로")}
              value={moduleFilter}
              onChange={(e) => setModuleFilter(e.target.value)}
            >
              <option value="*">{translate("전체 모듈")}</option>
              {[...new Set(rows.map((r) => r.module))].map((m) => (
                <option key={m} value={m}>
                  {m || translate("루트 모듈")}
                </option>
              ))}
            </select>
          </label>
          <label>{translate("작업 필터")}<select
              aria-label={translate("작업 필터")}
              value={actionFilter}
              onChange={(e) => setActionFilter(e.target.value)}
            >
              <option value="">{translate("전체 작업")}</option>
              {summary.map((a) => (
                <option key={a}>{a}</option>
              ))}
            </select>
          </label>
          <label>{translate("인스턴스 주소 검색")}<input value={search} onChange={(e) => setSearch(e.target.value)} />
          </label>
          {!visible.length && <p>{translate("일치하는 인스턴스가 없습니다.")}</p>}
        </>
      )}
      {display==="declarations" && groups.slice(0,limit).map(([address,entries])=>{
        const first=entries[0].row;
        const id=planNode(first.address,model.nodes);
        const call=planModuleTarget(first,model);
        const counts=[...new Set(entries.map(entry=>entry.row.action))].map(action=>
          action + " " + entries.filter(entry=>entry.row.action===action).length).join(" · ");
        return <details key={address}>
          <summary>{address}{" " + translate("· 인스턴스") + " "}{entries.length}개</summary>
          <p>{counts}</p>
          {(id || call) && <button type="button" onClick={()=>onNode((id || call?.id)!)}>{translate("도면에서 선언 보기")}</button>}
          {call?.file && <button type="button" onClick={()=>onSource(call.id,call.file!,first.declaration)}>{translate("원본 모듈 선언 열기")}</button>}
          <ul>{entries.slice(0,10).map(entry=><li key={entry.row.address}>{entry.row.action} · {entry.row.address}</li>)}</ul>
          <button type="button" onClick={()=>{setSearch(first.declaration);onDisplay("instances");}}>{translate("인스턴스 상세 보기")}</button>
        </details>;
      })}
      {display==="instances" && visible.slice(0,limit).map(({ row, index }) => {
        const id = planNode(row.address, model.nodes);
        const call = planModuleTarget(row, model);
        return (
          <details key={index} data-plan-node={id || call?.id || ""}>
            <summary>
              {row.action} · {row.address}
            </summary>
            <label>
              <input
                type="checkbox"
                checked={checked.has(index)}
                onChange={(e) => {
                  const next = new Set(checked);
                  if (e.target.checked) next.add(index);
                  else next.delete(index);
                  setChecked(next);
                }}
              />{translate("검토에 포함 ·") + " "}{row.address}
            </label>
            <p>
              {row.module || translate("루트 모듈")} · {row.declaration} ·{" "}
              {row.index
                ? (row.index.startsWith('["') ? "for_each " : "count ") +
                  row.index
                : translate("단일 인스턴스")}
            </p>
            {row.action === "교체" && <p>{translate("교체 근거 ·") + " "}{reason(row)}</p>}
            {id ? (
              <button onClick={() => onNode(id)}>{translate("도면에서 보기")}</button>
            ) : call ? (
              <div>
                <button onClick={() => onNode(call.id)}>{translate("도면에서 모듈 보기 ·") + " "}{call.address}
                </button>
                {call.file && (
                  <button
                    onClick={() =>
                      onSource(call.id, call.file, row.declaration)
                    }
                  >{translate("선언 열기 ·") + " "}{row.declaration} · {call.file}
                  </button>
                )}
              </div>
            ) : (
              <p>{translate("대응하는 도면 리소스 없음")}</p>
            )}
            {row.fields.map((field) => (
              <div key={field.key}>
                <strong>{field.key}</strong>
                {field.replacementPaths.length > 0 && (
                  <mark>{translate("교체 유발 ·") + " "}{field.replacementPaths.join(", ")}</mark>
                )}
                <pre>
                  {field.before} → {field.after}
                </pre>
              </div>
            ))}
          </details>
        );
      })}
      {(display==="declarations" ? groups.length : visible.length)>limit &&
        <button onClick={()=>setLimit(limit+40)}>{translate("plan 항목 더 보기 (")}{limit}/{display==="declarations" ? groups.length : visible.length})</button>}
      {rows.length > 0 && !readonly && (
        <fieldset disabled={saving}>
          <label>{translate("확인할 사항")}<textarea
              value={checklist}
              onChange={(e) => setChecklist(e.target.value)}
            />
          </label>
          <button disabled={!checked.size} onClick={save}>{translate("검토 노트 저장 (")}{checked.size})
          </button>
        </fieldset>
      )}
    </details>
  );
}
