import path from "node:path";
import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { lstat, readdir, realpath, mkdir, copyFile } from "node:fs/promises";

const skipped = new Set([".git",".terraform",".xdocs","node_modules","vendor","target","dist","build",".venv"]);
const manifestExtension = /\.(?:ya?ml|json)$/i;
const networkExtension = /\.(?:ya?ml|json|toml|ini|conf|cfg|config|properties|xml|java|kt|kts|go|rs|py|cs|js|jsx|ts|tsx|mjs|cjs|rb|php|tf|gradle|groovy|sh|env|proto|sql)$/i;

function normalizePattern(input, glob) {
  if (typeof input!=="string" || input.length>600) throw Error("분석 범위의 경로를 확인하세요.");
  return input.split(",").map(item=>item.trim().replaceAll("\\","/").replace(/^\.\//,"").replace(/\/$/,""))
    .filter(Boolean).map(item=>{
      if (item.startsWith("/") || item.includes(":") || item.split("/").some(part=>!part || part===".." || part===".") ||
          (!glob && /[*?\[\]{}]/.test(item))) throw Error("프로젝트 안의 상대 경로를 사용하세요.");
      return item;
    });
}
export function analyzerScope(request) {
  return {
    include:normalizePattern(request.include || "",false),
    exclude:normalizePattern(request.exclude || "",true),
  };
}
const digest = value => createHash("sha256").update(value).digest("hex");
async function fileDigest(file) {
  const hash=createHash("sha256");
  for await (const data of createReadStream(file)) hash.update(data);
  return hash.digest("hex");
}

export async function analyzerProject(directory, mode, scope, previous) {
  const root=await realpath(directory);
  const helm=mode.startsWith("helm");
  const include=helm ? [] : scope.include;
  const exclude=helm ? [] : scope.exclude;
  const limit=helm ? /./ : mode==="network" ? networkExtension : manifestExtension;
  const files=new Map();
  let bytes=0, scanned=0, skippedLarge=0;
  const within=(file,folder)=>file===folder || file.startsWith(folder+"/");
  function excluded(file) {
    return exclude.some(rule=>within(file,rule) || path.posix.matchesGlob(file,rule));
  }
  async function visit(folder, relative, depth) {
    if (depth>30) throw Error("분석 범위가 30개 폴더 깊이를 넘습니다.");
    const entries=(await readdir(folder,{withFileTypes:true})).sort((a,b)=>a.name.localeCompare(b.name));
    for (const entry of entries) {
      if (++scanned>50000) throw Error("분석 폴더의 항목이 50,000개를 넘습니다. 하위 경로를 지정하세요.");
      const name=relative ? relative+"/"+entry.name : entry.name;
      if (entry.isSymbolicLink() || entry.name===".git" || entry.name===".xdocs" ||
          (!helm && skipped.has(entry.name)) || excluded(name)) continue;
      if (include.length && !include.some(item=>within(name,item) || (entry.isDirectory() && within(item,name)))) continue;
      const full=path.join(folder,entry.name);
      if (entry.isDirectory()) await visit(full,name,depth+1);
      else if (entry.isFile() && (limit.test(name) || (mode==="network" && /(?:^|\/)(?:Dockerfile[^/]*|\.env(?:\.[^/]+)?)$/.test(name)))) {
        const info=await lstat(full);
        if (!info.isFile() || info.isSymbolicLink() || await realpath(full)!==full) continue;
        if (info.size>8*1024*1024 && !helm) { skippedLarge++; continue; }
        bytes+=info.size;
        if (!info.isFile() || bytes>200*1024*1024 || files.size>=15000) throw Error("분석 대상이 200 MiB 또는 15,000개 파일을 넘습니다.");
        const identity=[info.size,info.mtimeMs,info.ctimeMs,info.ino].join("/");
        const earlier=previous?.files.get(name);
        files.set(name,{full,identity,digest:earlier?.identity===identity ? earlier.digest : await fileDigest(full)});
      }
    }
  }
  await visit(root,"",0);
  if (!files.size) throw Error("범위에 분석할 파일이 없습니다.");
  const added=[],changed=[],removed=[];
  for(const [name,file] of files) {
    const old=previous?.files.get(name);
    if (!old) added.push(name);
    else if (old.digest !== file.digest) changed.push(name);
  }
  if(previous) for(const name of previous.files.keys()) if(!files.has(name)) removed.push(name);
  const fingerprint=digest(JSON.stringify([...files].map(([name,file])=>[name,file.digest]).sort(([a],[b])=>a.localeCompare(b))));
  return { root, files, fingerprint, added, changed, removed, skippedLarge };
}

export async function stageAnalyzerProject(project, target) {
  for (const [name,file] of project.files) {
    const destination=path.join(target,name);
    if (await realpath(file.full)!==file.full) throw Error("분석 중 원본 파일의 경로가 변경되었습니다.");
    await mkdir(path.dirname(destination),{recursive:true});
    await copyFile(file.full,destination);
    if (await fileDigest(destination)!==file.digest) throw Error("분석 중 원본 파일이 변경되었습니다. 다시 실행하세요.");
  }
}

export async function analyzerValuesDigest(file) {
  if (!file) return "";
  const info=await lstat(file);
  if (!info.isFile() || info.size>8*1024*1024) throw Error("Helm values는 8 MiB 이하의 일반 파일을 선택하세요.");
  return fileDigest(file);
}

export function localizeAnalyzerReport(report, staged) {
  if (!staged) return report;
  function localize(entry) {
    if (typeof entry?.file==="string" && path.isAbsolute(entry.file)) {
      const relative=path.relative(staged,entry.file);
      if (relative && !relative.startsWith("..") && !path.isAbsolute(relative)) entry.file=relative.split(path.sep).join("/");
    }
  }
  for (const entry of report.findings || report.report?.findings || []) localize(entry);
  for (const entry of report.before?.findings || []) localize(entry);
  for (const edge of report.connections || []) {
    for (const entry of edge.nodes || []) localize(entry);
    for (const entry of edge.evidence || []) localize(entry);
  }
  return report;
}
