import { terraformAddress } from "./architecture.mjs";
const actions = new Map([
  ["create", "생성"],
  ["update", "수정"],
  ["delete", "삭제"],
  ["delete,create", "교체"],
  ["create,delete", "교체"],
  ["read", "조회"],
  ["no-op", "변경 없음"],
  ["forget", "관리 해제"],
]);
const marked = (mask) =>
  mask === true ||
  Boolean(mask && typeof mask === "object" && Object.values(mask).some(marked));
const object = (value) =>
  value !== null && typeof value === "object" && !Array.isArray(value);
const display = (value) =>
  value === undefined ? "없음" : JSON.stringify(value);

// Terraform quoted instance keys may contain brackets, dots and escaped quotes.
const indexSuffix = /\[(?:\d+|"(?:\\.|[^"\\])*")\]$/;
function addressParts(address) {
  const module =
    address.match(
      /^(?:module\.[\w-]+(?:\[(?:\d+|"(?:\\.|[^"\\])*")\])?\.)+/,
    )?.[0] || "";
  const local = address.slice(module.length);
  const index = local.match(indexSuffix)?.[0] || "";
  return {
    module: module.slice(0, -1),
    declaration: local.slice(0, local.length - index.length),
    index,
  };
}
function pathLabel(path) {
  return path
    .map((part, i) =>
      typeof part === "number"
        ? "[" + part + "]"
        : /^[a-zA-Z_][\w-]*$/.test(part)
          ? (i ? "." : "") + part
          : "[" + JSON.stringify(part) + "]",
    )
    .join("");
}

export function reviewPlan(plan) {
  if (
    !object(plan) ||
    !/^1\.\d+$/.test(plan.format_version) ||
    !(
      Array.isArray(plan.resource_changes) ||
      (plan.resource_changes === undefined && object(plan.planned_values))
    )
  )
    throw Error("지원되는 Terraform/OpenTofu plan JSON을 선택하세요.");
  return (plan.resource_changes || []).map((item) => {
    const change = item?.change;
    if (
      typeof item?.address !== "string" ||
      !Array.isArray(change?.actions) ||
      !change.actions.every((a) => typeof a === "string")
    )
      throw Error("리소스 변경 항목을 읽을 수 없습니다.");
    const replaced = Array.isArray(change.replace_paths)
      ? change.replace_paths.filter(
          (path) =>
            Array.isArray(path) &&
            path.every((p) => typeof p === "string" || Number.isInteger(p)),
        )
      : [];
    const pathsFor = (key) => replaced.filter((path) => path[0] === key);
    const fields = [];
    const masks = [change.before_sensitive, change.after_sensitive];
    const hiddenAll = masks.includes(true);
    const sensitiveKeys = new Set(masks.flatMap(mask => object(mask) ? Object.keys(mask).filter(key=>marked(mask[key])) : []));
    const keys = new Set(
      [change.before, change.after, change.after_unknown].flatMap((v) =>
        object(v) ? Object.keys(v) : [],
      ),
    );
    for (const path of replaced)
      if (typeof path[0] === "string") keys.add(path[0]);
    for (const key of keys) {
      const hidden = hiddenAll || sensitiveKeys.has(key);
      const unknown =
        change.after_unknown === true || marked(change.after_unknown?.[key]);
      const before = change.before?.[key],
        after = change.after?.[key];
      if (
        !pathsFor(key).length &&
        !unknown &&
        JSON.stringify(before) === JSON.stringify(after)
      )
        continue;
      fields.push({
        key,
        replacementPaths: [
          ...new Set(
            pathsFor(key).map((path) => (hidden ? key : pathLabel(path))),
          ),
        ],
        before: hidden ? "민감 값" : display(before),
        after: hidden ? "민감 값" : unknown ? "적용 후 결정" : display(after),
      });
    }
    return {
      address: item.address,
      ...addressParts(item.address),
      reason: typeof item.action_reason === "string" ? item.action_reason : "",
      wholeReplacement: replaced.some((path) => path.length === 0),
      action: actions.get(change.actions.join(",")) || "기타",
      hiddenAll,
      sensitiveKeys:[...sensitiveKeys],
      fields,
    };
  });
}

// Only a root instance index may be stripped. Never match a child module to a root declaration.
export function planNode(address, nodes) {
  const base = address.replace(indexSuffix, "");
  return nodes.find((n) => terraformAddress(n) === base)?.id;
}

// A module call represents its instances on the declaration-level canvas.
export function planModuleTarget(row, model) {
  const firstCall = row.module.match(/^module\.[\w-]+/)?.[0];
  if (!firstCall) return;
  const call = model.nodes.find(
    (n) => n.kind === "module" && n.address === firstCall,
  );
  if (!call) return;
  const normalize = row.module.replace(/\[(?:\d+|"(?:\\.|[^"\\])*")\]/g,"");
  const nested = model.localModules?.find(module => module.address === normalize);
  const sources = nested
    ? model.sources.filter(file=>nested.files.includes(file.name))
    : normalize === firstCall && call.moduleDirectory
      ? model.sources.filter(file => file.name.slice(0,file.name.lastIndexOf("/")) === call.moduleDirectory && file.name.includes("/"))
      : [];
  const source = sources.find(file=>file.preservedDeclarations?.includes(row.declaration));
  return { id:call.id, address:normalize, file:source?.name };
}

export function comparePlanReviews(before, after) {
  const left = new Map(before.map(row=>[row.address,row]));
  const right = new Map(after.map(row=>[row.address,row]));
  const differences=[];
  for (const address of new Set([...left.keys(),...right.keys()])) {
    const a=left.get(address), b=right.get(address);
    const mask=new Set([...(a?.sensitiveKeys || []),...(b?.sensitiveKeys || [])]);
    const prior=new Map((a?.fields || []).map(field=>[field.key,field]));
    const next=new Map((b?.fields || []).map(field=>[field.key,field]));
    const fields=[];
    for (const key of new Set([...prior.keys(),...next.keys()])) {
      const old=prior.get(key), updated=next.get(key);
      const hidden=a?.hiddenAll || b?.hiddenAll || mask.has(key);
      const visible = field => field && ({
        before:hidden ? "민감 값" : field.before,
        after:hidden ? "민감 값" : field.after,
        replacementPaths:hidden ? (field.replacementPaths.length ? [key] : []) : field.replacementPaths,
      });
      const from=visible(old), to=visible(updated);
      if (JSON.stringify(from)!==JSON.stringify(to)) fields.push({key,from,to});
    }
    if (a?.action!==b?.action || fields.length || a?.wholeReplacement!==b?.wholeReplacement)
      differences.push({address,before:a?.action || "",after:b?.action || "",fields});
  }
  return differences;
}
