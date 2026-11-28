import path from "node:path";
import {createHash,randomUUID} from "node:crypto";
import {copyFile,lstat,mkdir,mkdtemp,readFile,readdir,realpath,rename,rm,stat,writeFile} from "node:fs/promises";
import {backupDigest,backupFiles} from "./portable-backup.mjs";

const hash=/^[a-f0-9]{64}$/;
const snapshotId=/^\d{4}-\d\d-\d\dT\d\d-\d\d-\d\d-\d{3}Z-[a-f0-9]{8}$/;
const stamp=()=>new Date().toISOString().replaceAll(":","-").replace(".","-")+"-"+randomUUID().slice(0,8);
function inside(parent,child) {
  const relative=path.relative(parent,child);
  return !relative || (relative!==".." && !relative.startsWith(".."+path.sep) && !path.isAbsolute(relative));
}
const safeName=name=>typeof name==="string" && name.length>0 && name.length<=1024 &&
  !/[\\:\x00-\x1f]/.test(name) && name.split("/").every(part=>part && part!=="." && part!=="..") &&
  (/^(assets\/|\.xdocs\/(history|trash|trash-paths)\/|\.claude\/skills\/)/.test(name) || (!name.startsWith(".") && /\.md$/i.test(name)));
async function existing(entry, directory=false) {
  const info=await lstat(entry);
  if((directory ? !info.isDirectory() : !info.isFile()) || info.isSymbolicLink() || (await realpath(entry))!==entry)
    throw Error("백업 경로가 변경되었습니다.");
  return info;
}
async function safeDirectory(dir) {
  await mkdir(dir,{recursive:true});
  return existing(dir,true);
}
export async function atomicJson(filename,data) {
  const temp=filename+"."+randomUUID();
  try {
    await writeFile(temp,JSON.stringify(data),{flag:"wx",mode:0o600});
    await rename(temp,filename);
  } finally {await rm(temp,{force:true});}
}
async function readManifest(repo,id) {
  if(!snapshotId.test(id))throw Error("올바른 증분 백업을 선택하세요.");
  const snapshots=path.join(repo,"snapshots");
  await existing(snapshots,true);
  const file=path.join(snapshots,id+".json");
  if((await existing(file)).size>32*1024*1024)throw Error("백업 목록이 너무 큽니다.");
  const data=JSON.parse(await readFile(file,"utf8"));
  const seen=new Set();
  if(data?.version!==1 || data.id!==id || typeof data.at!=="string" || !Array.isArray(data.files) ||
    data.files.some(item=>{
      if(!item || !safeName(item.name) || !hash.test(item.sha256) || seen.has(item.name.toLowerCase()))return true;
      seen.add(item.name.toLowerCase());return false;
    }))throw Error("백업 목록 형식을 확인하세요.");
  return data;
}
export async function incrementalSnapshot(root,parent) {
  root=await realpath(root);parent=await realpath(parent);
  if(inside(root,parent))throw Error("워크스페이스 바깥의 백업 폴더를 선택하세요.");
  const base=path.join(parent,"xdocs-incremental");
  await safeDirectory(base);
  const repo=path.join(base,createHash("sha256").update(root).digest("hex").slice(0,24));
  await safeDirectory(repo);
  const objects=path.join(repo,"objects"), snapshots=path.join(repo,"snapshots");
  await safeDirectory(objects);await safeDirectory(snapshots);
  const id=stamp(), entries=await backupFiles(root), files=[];
  let stored=0,reused=0;
  const portable=new Set();
  for(const name of entries) {
    if(!safeName(name) || portable.has(name.toLowerCase()))throw Error("다른 운영체제에서도 사용할 수 있도록 백업 파일 이름을 확인하세요.");
    portable.add(name.toLowerCase());
    const source=path.join(root,name);
    await existing(source);
    const sha256=await backupDigest(source);
    const object=path.join(objects,sha256);
    try {
      await existing(object);
      if(await backupDigest(object)!==sha256)throw Error("기존 증분 백업 데이터의 체크섬이 다릅니다.");
      reused++;
    } catch(error) {
      if(error.code!=="ENOENT")throw error;
      const temp=path.join(objects,"."+randomUUID());
      try {
        await copyFile(source,temp);
        if(await backupDigest(temp)!==sha256)throw Error("백업 준비 중 파일이 변경되었습니다.");
        await rename(temp,object);stored++;
      } finally {await rm(temp,{force:true});}
    }
    files.push({name,sha256});
  }
  if(JSON.stringify(entries)!==JSON.stringify(await backupFiles(root)))throw Error("백업 준비 중 파일 목록이 변경되었습니다.");
  for(const {name,sha256} of files) {
    const source=path.join(root,name);
    await existing(source);
    if(await backupDigest(source)!==sha256)throw Error("백업 준비 중 원본이 변경되었습니다.");
  }
  const at=new Date().toISOString();
  await atomicJson(path.join(snapshots,id+".json"),{version:1,id,at,files});
  return {id,at,folder:repo,count:files.length,stored,reused};
}
export async function listIncremental(parent) {
  const repo=await realpath(parent), snapshots=path.join(repo,"snapshots");
  await existing(snapshots,true);
  const names=(await readdir(snapshots)).map(file=>file.replace(/\.json$/,"")).filter(id=>snapshotId.test(id)).sort().reverse().slice(0,90);
  const results=[];
  for(const id of names) {
    const data=await readManifest(repo,id);
    results.push({id,at:data.at,count:data.files.length,pages:data.files.filter(file=>/\.md$/i.test(file.name) && !file.name.startsWith(".") && !file.name.startsWith("assets/")).map(file=>file.name)});
  }
  return results;
}
export async function restoreIncremental(repository,target,id,selected) {
  const repo=await realpath(repository), parent=await realpath(target);
  if(inside(repo,parent))throw Error("증분 백업 폴더 바깥을 선택하세요.");
  if(!Array.isArray(selected) || !selected.length || selected.length>10000 ||
    selected.some(name=>!safeName(name) || name.startsWith(".") || name.startsWith("assets/") || !/\.md$/i.test(name)))
    throw Error("복원할 페이지를 선택하세요.");
  const manifest=await readManifest(repo,id), indexed=new Map(manifest.files.map(file=>[file.name,file]));
  const files=new Map();
  const objects=path.join(repo,"objects");
  await existing(objects,true);
  async function verified(name,file) {
    const object=path.join(objects,file.sha256);
    await existing(object);
    if(await backupDigest(object)!==file.sha256)throw Error("복원할 "+name+"의 체크섬이 다릅니다.");
    return object;
  }
  const assets=manifest.files.filter(file=>file.name.startsWith("assets/"));
  for(const name of [...new Set(selected)]) {
    const file=indexed.get(name);
    if(!file)throw Error("선택한 페이지가 이 백업에 없습니다.");
    const object=await verified(name,file);
    files.set(name,file);
    if((await stat(object)).size>5*1024*1024)continue;
    const body=await readFile(object,"utf8");
    for(const asset of assets)
      if(body.includes(asset.name) || body.includes(encodeURI(asset.name)))files.set(asset.name,asset);
  }
  const temp=await mkdtemp(path.join(parent,".xdocs-restore-"));
  try {
    for(const [name,file] of files) {
      const source=await verified(name,file), out=path.join(temp,name);
      await mkdir(path.dirname(out),{recursive:true});
      await copyFile(source,out);
      if(await backupDigest(out)!==file.sha256)throw Error("복원 중 파일이 변경되었습니다.");
    }
    const folder=path.join(parent,"xdocs-selected-"+stamp());
    await rename(temp,folder);
    return {folder,count:files.size};
  } catch(error) {
    await rm(temp,{recursive:true,force:true});throw error;
  }
}
