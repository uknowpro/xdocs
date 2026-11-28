import { createTwoFilesPatch } from "diff";
import { generateArchitecture, validateArchitecture } from "./architecture.mjs";

export function refreshTerraform(current, incoming, keepConflicts = false) {
  validateArchitecture(current);
  validateArchitecture(incoming);
  const existing = new Map(current.nodes.filter(node => node.imported).map(node => [node.address, node]));
  const addresses = new Set(incoming.nodes.map(node => node.address));
  const added = [];
  const removed = [...existing.keys()].filter(address => !addresses.has(address));
  const reserved = new Set(current.nodes.map(node => node.id));
  const conflicts = [];
  let sequence = 0;
  const merged = incoming.nodes.map(node => {
    const before = existing.get(node.address);
    if (!before) {
      let id = node.id;
      while (reserved.has(id)) id = "n_refresh_" + sequence++;
      reserved.add(id);
      added.push(node.address);
      return { ...node, id };
    }
    const props = { ...node.props };
    for (const [key, value] of Object.entries(before.props)) {
      if (value === before.original[key]) continue;
      if (!Object.hasOwn(props, key)) {
        conflicts.push({ address: node.address, key, available: false });
        continue;
      }
      if (props[key] !== before.original[key] && props[key] !== value) {
        conflicts.push({ address: node.address, key, available: true });
        if (!keepConflicts) continue;
      }
      props[key] = value;
    }
    return { ...node, props, id: before.id, x: before.x, y: before.y, label: before.label };
  });
  const kept = new Set(merged.map(node => node.id));
  const designOnly = current.nodes.filter(node => !node.imported);
  for (const node of designOnly) kept.add(node.id);
  const view = current.presentation;
  const map = view && { ...view,
    folded: view.folded?.filter(id => kept.has(id) || !reserved.has(id)),
    locked: view.locked?.filter(id => kept.has(id) || !reserved.has(id)),
    annotationLinks: view.annotationLinks?.filter(link => kept.has(link.source) && kept.has(link.target)),
  };
  const model = validateArchitecture({ ...current, presentation: map, nodes: [...merged, ...designOnly], sources: incoming.sources, warnings: incoming.warnings, localModules:incoming.localModules });
  return { model, added, removed, conflicts };
}

export function terraformChanges(model, baseline) {
  validateArchitecture(baseline);
  const result = generateArchitecture(model, "terraform");
  if (result.errors.length) throw Error(result.errors.join("\n"));
  const before = Object.fromEntries(baseline.sources.map(source => [source.name, source.content]));
  const after = Object.fromEntries(Object.entries(result.files)
    .filter(([name]) => /^terraform\/.+\.tf(?:\.json)?$/.test(name))
    .map(([name, text]) => [name.slice("terraform/".length), text]));
  return [...new Set([...Object.keys(before), ...Object.keys(after)])].sort()
    .filter(name => before[name] !== after[name])
    .map(name => ({ name, before: before[name], after: after[name] }));
}

export function terraformPatch(model, baseline, names) {
  const changes = terraformChanges(model, baseline).filter(change => names.includes(change.name));
  if (!changes.length) throw Error("추출할 Terraform 변경 파일을 선택하세요.");
  return changes.map(({ name, before, after }) => {
    const patch = createTwoFilesPatch(before === undefined ? "/dev/null" : "a/" + name,
      after === undefined ? "/dev/null" : "b/" + name, before ?? "", after ?? "", undefined, undefined,
      { context: 3, timeout: 500 });
    if (!patch) throw Error("Terraform 변경 파일을 비교할 수 없습니다. 작은 변경 범위를 선택하세요.");
    const modes = before === undefined ? "new file mode 100644\n" : after === undefined ? "deleted file mode 100644\n" : "";
    return `diff --git a/${name} b/${name}\n${modes}` + patch.slice(patch.indexOf("--- "));
  }).join("");
}
