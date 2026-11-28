import path from "node:path";
import { readdir, realpath } from "node:fs/promises";
import { parse } from "@cdktn/hcl2json";

export async function projectSources(root, read) {
  const base = await realpath(root);
  const configurations = new Map();
  const files = [];
  async function visit(dir, ancestors) {
    if (ancestors.has(dir)) throw Error("로컬 Terraform 모듈 경로가 순환합니다: " + dir);
    if (configurations.has(dir)) return;
    if (ancestors.size >= 20) throw Error("로컬 Terraform 모듈 깊이는 20단계까지 지원합니다.");
    const folder = path.resolve(base, dir);
    if ((await realpath(folder)) !== folder)
      throw Error("심볼릭 링크로 연결된 모듈은 가져올 수 없습니다.");
    const paths = await readdir(folder, { withFileTypes: true });
    const config = [];
    for (const entry of paths.sort((a,b)=>a.name.localeCompare(b.name))) {
      if (!entry.isFile() || !/^[A-Za-z0-9_-][A-Za-z0-9_.-]*\.tf(?:\.json)?$/.test(entry.name)) continue;
      const loaded = await read(path.join(folder,entry.name),path.posix.join(dir,entry.name));
      config.push(loaded);
      files.push(loaded);
    }
    configurations.set(dir,config);
    for (const file of config) {
      const parsed = await parseSource(file);
      for (const value of Object.values(parsed.module || {})) {
        const source = first(value)?.source;
        const target = localDir(source,dir);
        if (target) await visit(target,new Set([...ancestors,dir]));
        else if (isLocalSource(source)) throw Error("선택한 프로젝트 폴더 안의 로컬 모듈만 읽을 수 있습니다.");
      }
    }
  }
  await visit(".",new Set());
  return files;
}
const first = value => Array.isArray(value) ? value[0] : value;
const indexed = value => value?.count !== undefined || value?.for_each !== undefined;
const isLocalSource = source => typeof source === "string" && /^(?:\.{1,2})(?:\/|$)/.test(source);
export function localDir(source, parent = ".") {
  if (!isLocalSource(source) || !source.split("/").every(part => /^(?:\.{1,2}|[a-z0-9_-][\w.-]*)$/i.test(part))) return;
  const target = path.posix.normalize(path.posix.join(parent,source));
  if (target === ".." || target.startsWith("../") || target.startsWith("/")) return;
  return target;
}
export function parseSource(file) {
  return file.name.endsWith(".json") ? JSON.parse(file.content) : parse(file.name,file.content);
}

export async function attachModuleTraces(model, calls, declarationLines) {
  if (model.sources.some(file => !file.name.includes("/") && /^(?:[^/]*_)?override\.tf(?:\.json)?$/.test(file.name))) return;
  const definitions = new Map();
  for (const file of model.sources.filter(file=>file.name.includes("/"))) {
    const dir = path.posix.dirname(file.name);
    const defs = definitions.get(dir) || { outputs:new Map(), resources:new Map(), calls:new Map(), files:[], override:false };
    definitions.set(dir,defs);
    defs.files.push(file.name);
    if (/^(?:.*_)?override\.tf(?:\.json)?$/.test(path.posix.basename(file.name))) {
      defs.override = true;
      continue;
    }
    const parsed = await parseSource(file);
    file.declarationLines = Object.fromEntries(await declarationLines(file));
    file.preservedDeclarations = [];
    function append(declarations, prefix, into, trans = value => value) {
      for (const [key, value] of Object.entries(declarations)) {
        const name = prefix + key;
        if (into.has(name)) throw Error("로컬 모듈에 중복 선언이 있습니다: " + name);
        into.set(name,{file:file.name,value:trans(first(value))});
        file.preservedDeclarations.push(name);
      }
    }
    append(parsed.output || {}, "output.", defs.outputs, block => block?.value);
    append(parsed.module || {}, "module.", defs.calls);
    for (const block of ["resource","data"]) {
      for (const [kind, items] of Object.entries(parsed[block] || {})) {
        append(items,(block==="data" ? "data." : "")+kind+".",defs.resources);
      }
    }
  }
  const root = { dir:".", address:"", node:null };
  function enter(raw, relative, parent, callFile) {
    const dir = localDir(raw?.source,parent.dir);
    const defs = definitions.get(dir);
    if (!defs || defs.override) return;
    const address = parent.address ? parent.address + "." + relative : relative;
    return { dir, defs, address, parent, args:raw, callFile };
  }
  const listing = [];
  function catalog(context, trail) {
    if (!context || trail.has(context.dir) || trail.size>=20) return;
    if (listing.length>=500) throw Error("로컬 모듈 호출 위치는 500개까지 지원합니다.");
    listing.push({ address:context.address, files:context.defs.files, indexed:indexed(context.args),
      ...(context.callFile ? { callFile:context.callFile } : {}) });
    for (const [name,call] of context.defs.calls) {
      catalog(enter(call.value,name,context,call.file),new Set([...trail,context.dir]));
    }
  }
  for (const [address,call] of calls) catalog(enter(call,address,root,model.nodes.find(node=>node.address===address)?.sourceFile),new Set());
  if (listing.length) model.localModules = listing;

  const outputExpr = /^\$\{(module\.[\w-]+)\.([\w-]+)\}$/;
  const variableExpr = /^\$\{var\.([\w-]+)\}$/;
  const targetExpr = /^\$\{((?:data\.)?[\w-]+\.[\w-]+)\.(?:id|name|self_link)\}$/;
  function resolve(expression, context, trace, depth) {
    if (typeof expression !== "string" || depth>=20) return;
    const variable = variableExpr.exec(expression);
    if (variable && context.parent) return resolve(context.args[variable[1]],context.parent,trace,depth+1);
    const output = outputExpr.exec(expression);
    if (output) {
      const name = output[1], raw = context.defs ? context.defs.calls.get(name)?.value : calls.get(name);
      const next = enter(raw,name,context);
      const def = next?.defs.outputs.get("output."+output[2]);
      if (!def || indexed(raw)) return;
      trace.steps.push({ address:next.address+"."+output[2], file:def.file, expression:JSON.stringify(def.value ?? null) });
      return resolve(def.value,next,trace,depth+1);
    }
    const target = targetExpr.exec(expression)?.[1];
    if (!target) return;
    if (!context.defs && model.nodes.some(node=>node.address===target && !node.multipleInstances)) trace.target=target;
    const entry = context.defs?.resources.get(target);
    if (entry && !indexed(entry.value)) {
      trace.target=context.address+"."+target;
      trace.targetFile=entry.file;
    }
  }
  for (const node of model.nodes) {
    if (!outputExpr.test(node.placementValue || "")) continue;
    const trace = { steps:[] };
    resolve(node.placementValue,root,trace,0);
    const [first,...more] = trace.steps;
    if (first) node.moduleTrace = { ...first, ...(more.length ? {steps:more} : {}),
      ...(trace.target ? {target:trace.target} : {}), ...(trace.targetFile ? {targetFile:trace.targetFile} : {}) };
  }
}
