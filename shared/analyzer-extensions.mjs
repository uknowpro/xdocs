import { parseAllDocuments, parse } from "yaml";

const string = value => typeof value === "string" ? value : "";
const entries = value => value && typeof value === "object" && !Array.isArray(value) ? Object.entries(value) : [];
const array = value => Array.isArray(value) ? value : [];
const namePattern = /^[\w.:[\]-]{1,200}$/;
const mapKey = value => typeof value === "string" && namePattern.test(value) ? value : "";

export function documents(text) {
  const parsed=parseAllDocuments(text,{strict:true,uniqueKeys:true});
  if (parsed.length>10000) throw Error("한 파일에 너무 많은 YAML 문서가 있습니다.");
  if (parsed.some(doc=>doc.errors.length)) throw Error(parsed.find(doc=>doc.errors.length).errors[0].message);
  return parsed.map(doc=>doc.toJS({maxAliasCount:32})).filter(Boolean);
}

export function argoOverview(text) {
  const apps=[];
  const notes=[];
  for (const doc of documents(text)) {
    if (!/^argoproj\.io\//.test(doc.apiVersion || "") || !["Application","ApplicationSet"].includes(doc.kind)) continue;
    const spec=doc.kind==="ApplicationSet" ? (doc.spec?.template?.spec || {}) : doc.spec || {};
    const generators=array(doc.spec?.generators).flatMap(generator => entries(generator).map(([kind,value])=>({
      kind, count: kind==="list" ? array(value?.elements).length : null,
    })));
    const source=array(spec.sources).length ? spec.sources : spec.source ? [spec.source] : [];
    const clean = value => String(value || "").slice(0,220);
    apps.push({
      kind: doc.kind, name:clean(doc.metadata?.name), namespace:clean(doc.metadata?.namespace),
      project:clean(spec.project), destination:clean(spec.destination?.name || spec.destination?.server).replace(/\/\/[^/\s]*@/,"//"),
      destinationNamespace:clean(spec.destination?.namespace),
      sources:source.map(item=>({
        repo:clean(item?.repoURL).replace(/\/\/[^/\s]*@/,"//").replace(/([?#]).*$/,""),
        path:clean(item?.path || item?.chart), version:clean(item?.targetRevision),
      })),
      generators,
      automated:Boolean(spec.syncPolicy?.automated && spec.syncPolicy.automated.enabled!==false),
      prune:spec.syncPolicy?.automated?.prune===true,
    });
    if (generators.some(item=>item.kind!=="list")) notes.push(clean(doc.metadata?.name) + " · 동적 생성기는 선언된 종류만 표시합니다.");
    if (apps.length>500) throw Error("Argo CD 선언은 500개까지 지원합니다.");
  }
  if (!apps.length) throw Error("Application 또는 ApplicationSet 선언이 있는 YAML을 선택하세요.");
  return {title:"Argo CD 애플리케이션",apps,notes};
}

export function inventoryGraph(text, format) {
  const groups=new Map();
  function group(name) {
    if (!mapKey(name)) return;
    if (!groups.has(name)) {
      if (groups.size>=500) throw Error("인벤토리 그룹은 500개까지 지원합니다.");
      groups.set(name,{name,hosts:new Set(),children:new Set(),vars:new Set()});
    }
    return groups.get(name);
  }
  let discovered=0;
  function addHost(row,name) {
    if (mapKey(name)) row.hosts.add(name);
    if (++discovered>10000) throw Error("인벤토리 호스트는 10,000개까지 검사합니다.");
  }
  if (format==="ini") {
    let current=group("ungrouped"), mode="hosts";
    for (const line of text.split(/\r?\n/)) {
      const value=line.trim();
      if (!value || /^[#;]/.test(value)) continue;
      const heading=/^\[([^\]:]+)(?::(vars|children))?\]\s*(?:[#;].*)?$/.exec(value);
      if (heading) {
        current=group(heading[1]); mode=heading[2] || "hosts";
        continue;
      }
      if (!current || /^\[/.test(value)) continue;
      if (mode==="vars") {
        const variable=/^([A-Za-z_][\w-]*)\s*=/.exec(value)?.[1];
        if (variable) current.vars.add(variable);
      } else if (mode==="children") {
        const child=group(value.split(/\s+/)[0]);
        if(child) current.children.add(child.name);
      } else addHost(current,value.split(/\s+/)[0]);
    }
  } else {
    const doc=parse(text,{maxAliasCount:20});
    if(doc?.plugin) throw Error("동적 인벤토리 플러그인입니다. 정적 YAML 또는 INI 인벤토리를 선택하세요.");
    function walk(declarations,parent,depth) {
      if (depth>18) throw Error("인벤토리 그룹 구조가 너무 깊습니다.");
      for(const [name,spec] of entries(declarations)) {
        const row=group(name);
        if(!row) continue;
        parent?.children.add(name);
        for (const [host] of entries(spec?.hosts)) addHost(row,host);
        for (const [variable] of entries(spec?.vars)) if (mapKey(variable)) row.vars.add(variable);
        walk(spec?.children,row,depth+1);
      }
    }
    walk(doc,null,0);
  }
  if (groups.size===0 || ![...groups.values()].some(row=>row.hosts.size || row.children.size)) throw Error("정적 인벤토리의 그룹과 호스트를 찾지 못했습니다.");
  const notes=[];
  const visited=new Set();
  function check(groupName, running) {
    if (running.has(groupName)) { notes.push(groupName + " · 하위 그룹 경로가 순환합니다."); return; }
    if (visited.has(groupName)) return;
    for (const child of groups.get(groupName)?.children || []) check(child,new Set([...running,groupName]));
    visited.add(groupName);
  }
  for (const groupName of groups.keys()) check(groupName,new Set());
  return {title:"Ansible · Kubespray 인벤토리",notes:[...new Set(notes)],groups:[...groups.values()].map(group=>({
    name:group.name,hosts:[...group.hosts],children:[...group.children],variables:[...group.vars],
  }))};
}

function splitFlow(line, delimiter) {
  if (delimiter===" ") return line.trim().split(/\s+/);
  const values=[];
  let value="", quoted=false;
  for(let i=0;i<line.length;i++) {
    const character=line[i];
    if (character==='"' && quoted && line[i+1]==='"') { value+='"'; i++; }
    else if(character==='"') quoted=!quoted;
    else if(character===delimiter && !quoted) { values.push(value.trim());value=""; }
    else value+=character;
  }
  values.push(value.trim());
  return values;
}
const awsColumns="version account-id interface-id srcaddr dstaddr srcport dstport protocol packets bytes start end action log-status".split(" ");
export function observedFlows(text) {
  const lines=text.trim().split(/\r?\n/).filter(line=>line.trim() && !line.trim().startsWith("#"));
  if(lines.length>50001) throw Error("흐름 로그는 한 번에 50,000행까지 지원합니다.");
  let records=[];
  if (/^\s*\[/.test(text)) records=array(JSON.parse(text)).map(item=>item?.jsonPayload || item);
  else if (lines[0]?.trim().startsWith("{")) records=lines.map(line=>JSON.parse(line)).map(item=>item.jsonPayload || item);
  else if(lines.length) {
    const delimiter=lines[0].includes("\t") ? "\t" : lines[0].includes(",") ? "," : " ";
    const first=splitFlow(lines[0],delimiter);
    const defaultAws=delimiter===" " && first.length>=14 && /^\d+$/.test(first[0]);
    const header=defaultAws ? awsColumns : first.map(value=>value.toLowerCase().replace(/^\ufeff/,""));
    records=(defaultAws ? lines : lines.slice(1)).map(line=>{
      const values=splitFlow(line,delimiter);
      return Object.fromEntries(header.map((key,i)=>[key,values[i]]));
    });
  }
  if (records.length>50000) throw Error("흐름 로그는 한 번에 50,000행까지 지원합니다.");
  const flows=new Map();
  let skipped=0;
  for(const item of records) {
    const connection=item?.connection || item || {};
    const source=String(connection.src_ip ?? connection.srcaddr ?? connection.source ?? connection.src ?? "");
    const target=String(connection.dest_ip ?? connection.dstaddr ?? connection.destination ?? connection.dst ?? "");
    const port=String(connection.dest_port ?? connection.dstport ?? connection.port ?? "");
    const rawProtocol=String(connection.protocol || "");
    const protocol=({"6":"TCP","17":"UDP","1":"ICMP","58":"ICMPv6"})[rawProtocol] || rawProtocol.toUpperCase();
    const decision=String(item?.action || item?.disposition || "OBSERVED").toUpperCase();
    if (!mapKey(source) || !mapKey(target) || source==="-" || target==="-" || !/^\d{0,5}$/.test(port) ||
        Number(port)>65535 || !mapKey(protocol) || !mapKey(decision)) { skipped++; continue; }
    const signature=JSON.stringify([source,target,port,protocol,decision]);
    const row=flows.get(signature) || {source,target,port,protocol,decision,records:0,packets:0,bytes:0};
    row.records++;
    const count = input => { const n=Number(input);return Number.isFinite(n) && n>0 ? n : 0; };
    row.packets+=count(item?.packets ?? item?.packets_sent);
    row.bytes+=count(item?.bytes ?? item?.bytes_sent);
    flows.set(signature,row);
  }
  if(!flows.size) throw Error("출발지·목적지·프로토콜이 있는 흐름 레코드를 찾지 못했습니다.");
  return {title:"관측 네트워크 흐름", flows:[...flows.values()].sort((a,b)=>b.records-a.records), skipped};
}

export function analyzerSettingsDiff(before, after) {
  return [...new Set([...Object.keys(before || {}),...Object.keys(after || {})])].flatMap(key=>{
    const old=before?.[key], next=after?.[key];
    const format = input => Array.isArray(input) ? input.join(", ") : input == null ? "" : String(input);
    return format(old)===format(next) ? [] : [{key,before:format(old),after:format(next)}];
  });
}
