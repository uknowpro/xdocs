import { copyFragment } from "../shared/architecture-fragment.mjs";
import { useMemo, useState } from "react";
import {
  allComponents as COMPONENTS,
  fragmentIssues,
  architectureIssues,
  validateArchitecture,
  newArchitecture,
} from "../shared/architecture.mjs";
import { boundaryLayout } from "../shared/network-boundaries.mjs";
import type {
  ArchitectureModel,
  ArchitectureNode,
} from "./ArchitectureDocument";
import type { Note } from "./types";
import { api } from "./api";

export const fragmentMarker = "<!-- xdocs-design-fragment-v1 -->";
type Fragment = { nodes: ArchitectureNode[] };
type Props = {
  model: ArchitectureModel;
  selected: string;
  readonly: boolean;
  notes: Note[];
  save: (name: string, body: string) => Promise<void>;
  insert: (m: ArchitectureModel) => void;
};
function readFragment(body: string): Fragment {
  const encoded = body.match(/^```xdocs-fragment\n([^\n]+)\n```/m)?.[1];
  if (!encoded) throw Error("템플릿 내용을 읽을 수 없습니다.");
  const fragment = JSON.parse(encoded);
  validateArchitecture({ ...newArchitecture(), nodes: fragment.nodes });
  if (
    !fragment.nodes.length ||
    fragment.nodes.some((n: ArchitectureNode) => n.imported)
  )
    throw Error("지원되지 않는 설계 조각입니다.");
  return fragment;
}
export default function DesignFragments({
  model,
  selected,
  readonly,
  notes,
  save,
  insert,
}: Props) {
  const [name, setName] = useState(""),
    [message, setMessage] = useState(""),
    [busy, setBusy] = useState(false);
  const [fragment, setFragment] = useState<Fragment>(),
    [choice, setChoice] = useState(""),
    [bindings, setBindings] = useState<Record<string, string>>({});
  const saved = notes.filter((n) => n.body.includes(fragmentMarker));
  const group = useMemo(() => {
    const { parents } = boundaryLayout(model);
    const ids = new Set([selected]);
    for (const ancestor of ids)
      for (const [child, parent] of parents)
        if (parent === ancestor) ids.add(child);
    return model.nodes.filter((n) => ids.has(n.id));
  }, [model, selected]);
  const ids = new Set(fragment?.nodes.map((n) => n.id));
  const external = (fragment?.nodes || []).flatMap((n) =>
    Object.entries(COMPONENTS[n.kind]?.fields || {}).flatMap(
      ([field, spec]: [string, any]) =>
        spec.ref &&
        (spec.required || n.props[field]) &&
        !ids.has(n.props[field])
          ? [
              {
                key: n.id + "." + field,
                label: n.label + " · " + spec.label,
                kind: spec.ref,
              },
            ]
          : [],
    ),
  );
  const preview = (fragment?.nodes || []).map((n) => {
    const props = { ...n.props };
    for (const ref of external)
      if (ref.key.startsWith(n.id + "."))
        props[ref.key.slice(n.id.length + 1)] = bindings[ref.key] || "";
    return { ...n, props };
  });
  const issues = preview.length ? [...new Set([
    ...fragmentIssues(model.nodes, preview),
    ...architectureIssues({ ...model, nodes:[...model.nodes,...preview] }).flatMap(issue =>
      preview.some(node => node.id === issue.id && COMPONENTS[node.kind].generic)
        ? [preview.find(node=>node.id===issue.id)?.label + " · " + issue.message] : []),
  ])] : [];
  const networkRanges = preview.filter(n => /^(?:aws_vpc|avm_virtual_network|azurerm_virtual_network)$/.test(n.kind))
    .flatMap(n => model.nodes.some(existing => existing.props.cidr && existing.props.cidr === n.props.cidr)
      ? [n.label + " · " + n.props.cidr] : []);
  const duplicateLabels = preview
    .filter((n) => model.nodes.some((existing) => existing.label === n.label))
    .map((n) => n.label);
  function edit(id: string, field: string, value: string) {
    setFragment(
      (current) =>
        current && {
          nodes: current.nodes.map((n) =>
            n.id !== id
              ? n
              : field === "label"
                ? { ...n, label: value }
                : { ...n, props: { ...n.props, [field]: value } },
          ),
        },
    );
  }
  async function store() {
    if (!name.trim() || busy) return;
    setBusy(true);
    try {
      if (saved.some((n) => n.title === name.trim()))
        throw Error("같은 이름의 템플릿이 있습니다.");
      await save(
        name.trim(),
        fragmentMarker +
          "\n\n```xdocs-fragment\n" +
          JSON.stringify({ nodes: group }).replaceAll("`", "\\u0060") +
          "\n```",
      );
      setMessage("워크스페이스에 저장했습니다.");
      setName("");
    } catch (e) {
      setMessage(String(e));
    } finally {
      setBusy(false);
    }
  }
  async function load(id: string) {
    setChoice(id);
    setBindings({});
    setFragment(undefined);
    setMessage("");
    if (!id) return;
    setBusy(true);
    try {
      const note = saved.find((n) => n.id === id)!;
      const source = readFragment(
        (note.unloaded && api.readNote ? await api.readNote(id) : note).body,
      );
      setFragment({ nodes: copyFragment(source.nodes,model.nodes) });
    } catch (e) {
      setMessage(String(e));
    } finally {
      setBusy(false);
    }
  }
  function apply() {
    if (
      !fragment ||
      issues.length ||
      external.some(
        (ref) =>
          !model.nodes.some(
            (n) => n.id === bindings[ref.key] && n.kind === ref.kind,
          ),
      )
    )
      return;
    try {
      const next = { ...model, nodes: [...model.nodes, ...preview] };
      validateArchitecture(next);
      insert(next);
      setChoice("");
      setFragment(undefined);
      setMessage("설계에 삽입했습니다.");
    } catch (e) {
      setMessage(String(e));
    }
  }
  return (
    <details className="arch-review-issues">
      <summary>워크스페이스 설계 템플릿</summary>
      {model.sources.length > 0 && (
        <p>워크스페이스 템플릿은 새 캔버스에서 조합할 수 있습니다.</p>
      )}
      <fieldset disabled={readonly || busy || model.sources.length > 0}>
        <label>
          템플릿 이름
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            maxLength={90}
          />
        </label>
        <button
          disabled={
            !name.trim() || !group.length || group.some((n) => n.imported)
          }
          onClick={store}
        >
          선택 영역 저장 ({group.length})
        </button>
        <button disabled={!selected || !group.length || group.some(n=>n.imported)} onClick={()=>{
          setChoice("");
          const nodes: ArchitectureNode[] = copyFragment(group,model.nodes,true);
          const copied = new Set(nodes.map(node=>node.id));
          setBindings(Object.fromEntries(nodes.flatMap(node => Object.entries(COMPONENTS[node.kind].fields)
            .flatMap(([field, spec]:[string,any]) => spec.ref && node.props[field] && !copied.has(node.props[field])
              ? [[node.id + "." + field,node.props[field]]] : []))));
          setFragment({nodes});
          setMessage("복제할 경계의 이름, CIDR과 외부 참조를 검토하세요.");
        }}>선택 영역 복제 검토 ({group.length})</button>
        {group.some((n) => n.imported) && (
          <p>
            원본 Terraform 선언은 원본 파일과 함께 보관됩니다. 이 기능은
            캔버스에서 만든 컴포넌트를 지원합니다.
          </p>
        )}
        <label>
          저장된 설계
          <select value={choice} onChange={(e) => void load(e.target.value)}>
            <option value="">템플릿 선택</option>
            {saved.map((n) => (
              <option key={n.id} value={n.id}>
                {n.title}
              </option>
            ))}
          </select>
        </label>
        {fragment && (
          <>
            <p>
              {fragment.nodes.length}개 리소스 · 외부 참조 {external.length}개
            </p>
            {fragment.nodes.map((n) => (
              <details key={n.id}>
                <summary>{n.label || n.kind} · 삽입 속성</summary>
                <label>
                  표시 이름
                  <input
                    maxLength={200}
                    value={n.label}
                    onChange={(e) => edit(n.id, "label", e.target.value)}
                  />
                </label>
                {n.props.arguments !== undefined && <label>Terraform 속성 (JSON)
                  <textarea value={n.props.arguments} onChange={event=>edit(n.id,"arguments",event.target.value)} maxLength={20000}/>
                </label>}
                {Object.keys(n.props)
                  .filter(
                    (k) => k === "name" || COMPONENTS[n.kind].fields[k]?.cidr,
                  )
                  .map((k) => (
                    <label key={k}>
                      {k === "name"
                        ? "배포 이름"
                        : k === "cidr"
                          ? "CIDR"
                          : "서브넷 CIDR"}
                      <input
                        value={n.props[k]}
                        onChange={(e) => edit(n.id, k, e.target.value)}
                      />
                    </label>
                  ))}
              </details>
            ))}
            {networkRanges.length > 0 && <p>기존 네트워크와 같은 대역 · {networkRanges.join(", ")}. 연결할 네트워크라면 대역을 변경하세요.</p>}
            {!!duplicateLabels.length && (
              <p>
                기존 리소스와 같은 표시 이름 ·{" "}
                {[...new Set(duplicateLabels)].join(", ")}
              </p>
            )}
            {issues.map((message) => (
              <p key={message}>{message}</p>
            ))}
            {external.map((ref) => (
              <label key={ref.key}>
                {ref.label}
                <select
                  value={bindings[ref.key] || ""}
                  onChange={(e) =>
                    setBindings({ ...bindings, [ref.key]: e.target.value })
                  }
                >
                  <option value="">연결 대상 선택</option>
                  {model.nodes
                    .filter((n) => n.kind === ref.kind && !n.imported)
                    .map((n) => (
                      <option key={n.id} value={n.id}>
                        {n.label}
                      </option>
                    ))}
                </select>
              </label>
            ))}
            <button
              onClick={() => {
                setChoice("");
                setFragment(undefined);
                setBindings({});
                setMessage("");
              }}
            >
              삽입 취소
            </button>
            <button
              disabled={
                !!issues.length ||
                external.some(
                  (r) =>
                    !model.nodes.some(
                      (n) => n.id === bindings[r.key] && n.kind === r.kind,
                    ),
                )
              }
              onClick={apply}
            >
              설계에 삽입
            </button>
          </>
        )}
      </fieldset>
      {message && <p role="status">{message}</p>}
    </details>
  );
}
