import path from "node:path";
import { createHash } from "node:crypto";
import { readFile, readdir, lstat, realpath } from "node:fs/promises";

export async function analyzerManifest(folder, platform, arch, assets, versions) {
  const suffix = platform === "win32" ? ".exe" : "";
  const root=await realpath(folder);
  async function inventory(directory) {
    const output=[];
    for (const item of (await readdir(directory,{withFileTypes:true})).sort((a,b)=>a.name.localeCompare(b.name))) {
      const full=path.join(directory,item.name);
      if (item.isDirectory()) output.push(...await inventory(full));
      else if (item.isFile()) output.push(await record(path.relative(root,full).split(path.sep).join("/")));
    }
    return output;
  }
  async function record(name) {
    const data=await readFile(path.join(root,name));
    return {file:name,bytes:data.length,sha256:createHash("sha256").update(data).digest("hex")};
  }
  const tools=await Promise.all(Object.entries(assets).map(async ([name,asset])=>({
    name,version:versions[name],source:asset.url,archiveSha256:asset.sha256,
    executable:await record(name+suffix),notices:await inventory(path.join(root,"licenses",name)),
  })));
  return {format:1,platform,arch,tools};
}

export async function checkAnalyzerManifest(folder) {
  const root=await realpath(folder);
  const manifest=JSON.parse(await readFile(path.join(root,"manifest.json"),"utf8"));
  if (manifest?.format!==1 || !Array.isArray(manifest.tools) || manifest.tools.length>8) throw Error("Analyzer 엔진 목록을 읽을 수 없습니다.");
  async function check(record) {
    if (typeof record?.file!=="string" || !/^[a-z0-9_.-]+(?:\/[a-z0-9_.-]+)*$/i.test(record.file) ||
        record.file.split("/").some(segment=>segment===".." || segment===".")) return false;
    const file=path.join(root,record.file);
    try {
      const info=await lstat(file);
      if (!info.isFile() || info.size!==record.bytes || await realpath(file)!==file) return false;
      return createHash("sha256").update(await readFile(file)).digest("hex")===record.sha256;
    } catch { return false; }
  }
  return { ...manifest, tools: await Promise.all(manifest.tools.map(async tool=>({
    ...tool, executableMatches:await check(tool.executable),
    noticesMatch:(await Promise.all(tool.notices.map(check))).every(Boolean),
  }))) };
}
