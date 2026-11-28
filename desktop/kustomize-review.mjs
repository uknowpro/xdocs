import path from "node:path";
import { lstat, realpath, readFile } from "node:fs/promises";
import { documents } from "../shared/analyzer-extensions.mjs";

const configFiles=["kustomization.yaml","kustomization.yml","Kustomization"];
const clusterKinds=new Set(["Namespace","Node","PersistentVolume","ClusterRole","ClusterRoleBinding","CustomResourceDefinition","StorageClass","APIService","MutatingWebhookConfiguration","ValidatingWebhookConfiguration","PriorityClass","IngressClass","RuntimeClass"]);
const configOptions=new Set(["apiVersion","kind","resources","bases","components","namespace","namePrefix","nameSuffix","images","replicas","patches","patchesStrategicMerge","patchesJson6902","commonLabels","labels","commonAnnotations"]);
const mappings = value => value && typeof value==="object" && !Array.isArray(value);
const list = value => Array.isArray(value) ? value : [];
const unsafe = new Set(["__proto__","prototype","constructor"]);
const stable = value => Array.isArray(value) ? value.map(stable) : mappings(value)
  ? Object.fromEntries(Object.keys(value).sort().map(key=>[key,stable(value[key])])) : value;
const objectId = doc => [doc.apiVersion?.split("/")[0] || "",doc.kind,doc.metadata?.namespace || "",doc.metadata?.name].join("/");
const caption = doc => [doc.kind,doc.metadata?.namespace,doc.metadata?.name].filter(Boolean).join(" / ");
const redactPaths = doc => doc.kind==="Secret" ? ["data","stringData"] : [];

function merge(base, patch) {
  if (mappings(patch)) {
    if (patch.$patch==="delete") return undefined;
    if (patch.$patch==="replace") base={};
    const next={...(mappings(base) ? base : {})};
    for (const [key,value] of Object.entries(patch)) {
      if (key==="$patch" || unsafe.has(key)) continue;
      const updated=merge(next[key],value);
      if (value===null || updated===undefined) delete next[key];
      else next[key]=updated;
    }
    return next;
  }
  if (Array.isArray(patch) && Array.isArray(base) && patch.every(item=>typeof item?.name==="string")
      && base.every(item=>typeof item?.name==="string")) {
    const result=new Map(base.map(item=>[item.name,item]));
    for(const item of patch) {
      const updated=merge(result.get(item.name),item);
      if (updated===undefined) result.delete(item.name);
      else result.set(item.name,updated);
    }
    return [...result.values()];
  }
  return structuredClone(patch);
}

function jsonPatch(doc, operations) {
  const updated=structuredClone(doc);
  for (const step of operations) {
    if (typeof step?.path!=="string" || !step.path.startsWith("/") || !["add","remove","replace","test"].includes(step.op))
      throw Error("지원하는 JSON 패치는 add, replace, remove, test입니다.");
    const segments=step.path.slice(1).split("/").map(segment=>segment.replaceAll("~1","/").replaceAll("~0","~"));
    if (segments.length>40 || segments.some(segment=>unsafe.has(segment))) throw Error("JSON 패치 경로를 확인하세요.");
    const field=segments.pop();
    const scope=segments.reduce((target,key)=>Object.hasOwn(target || {},key)?target[key]:undefined,updated);
    if (!scope || typeof scope!=="object") throw Error("JSON 패치 대상이 없습니다.");
    const existing=Object.hasOwn(scope,field);
    if (step.op==="test") {
      if (!existing || JSON.stringify(stable(scope[field]))!==JSON.stringify(stable(step.value))) throw Error("JSON 패치 test 조건이 일치하지 않습니다.");
      continue;
    }
    if (Array.isArray(scope)) {
      const index=field==="-" && step.op==="add" ? scope.length : Number(field);
      if (!Number.isSafeInteger(index) || index<0 || index>scope.length || (step.op!=="add" && index===scope.length) ||
          (field!=="-" && String(index)!==field)) throw Error("JSON 패치 배열 위치를 확인하세요.");
      scope.splice(index,step.op==="add"?0:1,...(step.op==="remove"?[]:[structuredClone(step.value)]));
    } else if (step.op==="add" || existing) {
      if (step.op==="remove") delete scope[field];
      else scope[field]=structuredClone(step.value);
    } else throw Error("JSON 패치 필드를 찾을 수 없습니다.");
  }
  return updated;
}

function namedSelector(target, doc) {
  const [group,version] = doc.apiVersion?.includes("/") ? doc.apiVersion.split("/") : ["",doc.apiVersion];
  if (target.labelSelector || target.annotationSelector) return false;
  return [["group",group],["version",version],["kind",doc.kind],["name",doc.metadata?.name],["namespace",doc.metadata?.namespace]]
    .every(([key,value])=>!target[key] || target[key]===value);
}

function classify(old,next) {
  if(!old) return "추가";
  if(!next) return "제거";
  return JSON.stringify(stable(old))===JSON.stringify(stable(next)) ? "" : "변경";
}
export async function reviewKustomize(directory, first, second) {
  const root=await realpath(directory);
  let consumed=0;
  const resolve=(base,item) => {
    if (typeof item!=="string" || !item || item.length>400 || /[\\:\0]/.test(item) || path.posix.isAbsolute(item))
      throw Error("오버레이의 참조는 프로젝트 안 상대 경로여야 합니다.");
    const joined=path.posix.normalize(path.posix.join(base,item));
    if(joined===".." || joined.startsWith("../")) throw Error("프로젝트 바깥 오버레이는 분석할 수 없습니다.");
    return joined;
  };
  async function info(item) {
    const filename=path.join(root,item);
    const stat=await lstat(filename);
    if (stat.isSymbolicLink() || await realpath(filename)!==filename) throw Error("심볼릭 링크가 있는 오버레이는 읽지 않습니다.");
    return {filename,stat};
  }
  async function text(item) {
    const {filename,stat}=await info(item);
    consumed+=stat.size;
    if(!stat.isFile() || stat.size>2*1024*1024 || consumed>20*1024*1024) throw Error("오버레이 파일은 각 2 MiB, 합계 20 MiB까지 분석합니다.");
    return readFile(filename,"utf8");
  }
  async function build(dir, trail, notes, shared = []) {
    if(trail.has(dir) || trail.size>=20) throw Error("오버레이의 참조 순환 또는 폴더 깊이를 확인하세요.");
    const chain=new Set([...trail,dir]);
    let definition;
    for(const file of configFiles) {
      const candidate=resolve(dir,file);
      try { definition=documents(await text(candidate))[0]; break; }
      catch (error) { if (error.code!=="ENOENT") throw error; }
    }
    if (!definition) throw Error("kustomization.yaml 또는 Kustomization이 없습니다: "+dir);
    const resources=[...shared];
    for (const item of [...list(definition.resources),...list(definition.bases)]) {
      const filename=resolve(dir,item);
      if((await info(filename)).stat.isDirectory()) resources.push(...await build(filename,chain,notes));
      else resources.push(...documents(await text(filename)).flatMap(doc=>doc?.kind==="List" ? list(doc.items) : [doc]));
      if(resources.length>5000) throw Error("오버레이는 5,000개 리소스까지 분석합니다.");
    }
    for (const item of list(definition.components)) {
      const combined=await build(resolve(dir,item),chain,notes,resources);
      resources.splice(0,resources.length,...combined);
    }
    for (const key of Object.keys(definition)) if(!configOptions.has(key))
      notes.add(dir+" · "+key+" 변환은 미해석");
    for (const item of [...list(definition.patches),...list(definition.patchesJson6902),...list(definition.patchesStrategicMerge)]) {
      const patchFile=typeof item==="string" ? item : item.path;
      const source=patchFile ? await text(resolve(dir,patchFile)) : item.patch;
      if (typeof source!=="string") continue;
      const data=documents(source);
      for (const patch of data) {
        const target=item.target || {kind:patch.kind,name:patch.metadata?.name,namespace:patch.metadata?.namespace};
        const indices=resources.flatMap((doc,index)=>namedSelector(target,doc) ? [index] : []);
        if (target.labelSelector || target.annotationSelector || indices.length!==1) {
          notes.add(dir+" · 패치 대상이 단일 선언으로 확인되지 않음: "+(patchFile || "인라인 패치"));
          continue;
        }
        try {
          const index=indices[0];
          const next=Array.isArray(patch) ? jsonPatch(resources[index],patch) : merge(resources[index],patch);
          if (next===undefined) resources.splice(index,1);
          else resources[index]=next;
        } catch (error) { notes.add(dir+" · "+error.message); }
      }
    }
    for (const doc of resources) {
      if (!doc?.apiVersion || !doc.kind || !doc.metadata?.name) throw Error("Manifest의 apiVersion, kind, metadata.name을 확인하세요.");
      if (definition.namespace && !clusterKinds.has(doc.kind)) doc.metadata.namespace=definition.namespace;
      if (definition.namePrefix || definition.nameSuffix) {
        doc.metadata.name=String(definition.namePrefix || "")+doc.metadata.name+String(definition.nameSuffix || "");
        notes.add(dir+" · 이름 접두·접미사를 표시했습니다. 리소스 내부 참조 이름은 별도로 확인하세요.");
      }
      for (const [key,value] of Object.entries(definition.commonAnnotations || {})) {
        doc.metadata.annotations=Object.fromEntries([...Object.entries(doc.metadata.annotations || {}),[key,value]]);
      }
      const labels=Object.assign({},definition.commonLabels || {},...list(definition.labels).map(entry=>entry?.pairs || {}));
      if(Object.keys(labels).length) {
        doc.metadata.labels={...doc.metadata.labels,...labels};
        notes.add(dir+" · 공통 라벨은 리소스 메타데이터에 표시했습니다. 셀렉터는 확인이 필요합니다.");
      }
      for(const replica of list(definition.replicas)) if(replica.name===doc.metadata.name && Number.isInteger(replica.count)) {
        doc.spec ??= {};
        doc.spec.replicas=replica.count;
      }
      const containers=[...list(doc.spec?.containers),...list(doc.spec?.initContainers),
        ...list(doc.spec?.template?.spec?.containers),...list(doc.spec?.template?.spec?.initContainers)];
      for(const container of containers) for(const image of list(definition.images)) {
        if(typeof container?.image!=="string") continue;
        const match=/^(.+?)(?::([^:/@]+))?(?:@(.+))?$/.exec(container.image);
        if(match?.[1]!==image.name) continue;
        const digest=image.digest || (image.newTag ? "" : match[3]);
        const tag=image.newTag || match[2];
        container.image=(image.newName || match[1])+(digest ? "@"+digest : tag ? ":"+tag : "");
      }
    }
    return resources;
  }
  const notes=new Set();
  const [a,b]=[resolve(".",first),resolve(".",second)];
  const left=await build(a,new Set(),notes);
  const right=await build(b,new Set(),notes);
  const map=resources=>new Map(resources.map(doc=>[objectId(doc),doc]));
  const old=map(left), next=map(right);
  if(old.size!==left.length || next.size!==right.length) throw Error("오버레이에 같은 리소스 ID가 중복됩니다.");
  const changes=[...new Set([...old.keys(),...next.keys()])].flatMap(id=>{
    const before=old.get(id), after=next.get(id), state=classify(before,after);
    if(!state) return [];
    const redact=redactPaths(after || before);
    const fields=before && after ? [...new Set([...Object.keys(before),...Object.keys(after)])]
      .filter(key=>JSON.stringify(stable(before[key]))!==JSON.stringify(stable(after[key])))
      .map(key=>redact.includes(key) ? key+" · 민감 값" : key) : [];
    return [{id,name:caption(after || before),state,fields}];
  });
  return {title:"Kustomize 오버레이 비교",before:a,after:b,beforeCount:left.length,afterCount:right.length,changes,notes:[...notes]};
}
