import path from "node:path";
import {parse} from "yaml";
import {createHash} from "node:crypto";
import {createReadStream} from "node:fs";
import {readFile,lstat,readdir} from "node:fs/promises";
import {fileURLToPath} from "node:url";

const required={
  linux:{metadata:"latest-linux.yml",installer:[/\.AppImage$/i,/\.deb$/i],updater:/\.AppImage$/i},
  win32:{metadata:"latest.yml",installer:[/\.exe$/i],updater:/\.exe$/i},
  darwin:{metadata:"latest-mac.yml",installer:[/\.dmg$/i,/\.zip$/i],updater:/\.zip$/i},
};
function requireValue(value,message) {
  if(!value)throw Error(message);
}
async function sha512(file) {
  const hash=createHash("sha512");
  for await (const chunk of createReadStream(file))hash.update(chunk);
  return hash.digest("base64");
}
export async function verifyReleaseSource(root,tag) {
  const json=async name=>JSON.parse(await readFile(path.join(root,name),"utf8"));
  const manifest=await json("package.json"),lock=await json("package-lock.json");
  const version=manifest.version;
  requireValue(/^\d+\.\d+\.\d+$/.test(version) && tag==="v"+version,"Expected a stable tag matching package.json");
  requireValue(lock.version===version && lock.packages?.[""]?.version===version,"Package lock versions do not match");
  const changelog=await readFile(path.join(root,"CHANGELOG.md"),"utf8");
  requireValue(changelog.split(/\r?\n/).includes("## "+version),"The release has no matching changelog section");
  const license=await readFile(path.join(root,"LICENSE"),"utf8");
  requireValue(license.includes("PolyForm Internal Use License 1.0.0"),"Release license header does not match");
  return version;
}
export async function verifyReleaseAssets(directory,version,platforms) {
  directory=path.resolve(directory);
  const names=await readdir(directory);
  requireValue(!names.some(name=>/^(alpha|beta)\b.*\.ya?ml$/i.test(name)),"Prerelease update metadata is present");
  for(const platform of platforms) {
    const target=required[platform];
    requireValue(target,"Unknown platform "+platform);
    requireValue(target.installer.every(ext=>names.some(name=>ext.test(name)&&name.includes(version))),"Missing "+platform+" installer");
    const metadata=path.join(directory,target.metadata);
    requireValue((await lstat(metadata)).isFile(),"Missing "+target.metadata);
    const parsed=parse(await readFile(metadata,"utf8"));
    const paths=new Set();
    requireValue(parsed?.version===version && Array.isArray(parsed.files) && parsed.files.length &&
      parsed.files.some(entry=>typeof entry.url==="string" && target.updater.test(entry.url)),
      target.metadata+" has no matching stable updater file");
    for(const entry of parsed.files) {
      requireValue(typeof entry?.url==="string" && /^[A-Za-z0-9+/_=]+$/.test(entry.sha512 || ""),"Invalid updater file metadata");
      const name=decodeURIComponent(entry.url);
      requireValue(name===path.basename(name) && !/[\\/:\x00-\x1f]/.test(name) && names.includes(name) && !paths.has(name),
        "Invalid or missing updater artifact "+name);
      paths.add(name);
      const file=path.join(directory,name);
      const meta=await lstat(file);
      requireValue(meta.isFile() && meta.size>0 && (entry.size===undefined || entry.size===meta.size)
        && await sha512(file)===entry.sha512,"Updater checksum or size differs for "+name);
    }
    const legacy=decodeURIComponent(parsed.path || "");
    if(legacy) {
      const primary=parsed.files.find(entry=>decodeURIComponent(entry.url)===legacy);
      requireValue(primary && (!parsed.sha512 || parsed.sha512===primary.sha512),"Legacy updater path differs from the checked files");
    }
  }
}
if(process.argv[1] && path.resolve(process.argv[1])===fileURLToPath(import.meta.url)) {
  const [tag,directory,platform]=process.argv.slice(2);
  const version=await verifyReleaseSource(process.cwd(),tag);
  if(directory) await verifyReleaseAssets(directory,version,platform==="all"?Object.keys(required):[platform || process.platform]);
  console.log("Verified stable release "+tag+(directory?" and updater assets":" source"));
}
