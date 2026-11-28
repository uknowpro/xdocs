import { createHash, randomUUID } from "node:crypto";
import { createReadStream } from "node:fs";
import { lstat, mkdir, readFile, readdir, realpath, rename, unlink, writeFile } from "node:fs/promises";
import path from "node:path";
import { decodeWorkbook, validateWorkbook } from "../shared/tabular.mjs";

const digest = value => createHash("sha256").update(value).digest("hex");
const eligible = name => !name.startsWith("~$") && /\.(?:xlsx|xlsm|xlsb|xls|csv|tsv|txt)$/i.test(name);
const safeRelative = (root, file) => {
  const relative = path.relative(root, file);
  return relative && !path.isAbsolute(relative) && relative !== ".." && !relative.startsWith(".." + path.sep);
};

export async function sheetFileDigest(root, file) {
  if (!safeRelative(root,file) || await realpath(file) !== file) throw Error("선택한 폴더 안의 시트 파일을 확인하세요.");
  const info = await lstat(file);
  if (!info.isFile() || info.size > 25*1024*1024) throw Error("25MB 이하 시트 파일을 선택하세요.");
  const hash = createHash("sha256");
  for await (const chunk of createReadStream(file, { end:25*1024*1024 })) hash.update(chunk);
  if ((await lstat(file)).mtimeMs !== info.mtimeMs) throw Error("검사 중 파일이 변경되었습니다.");
  return hash.digest("hex");
}

export async function openSheetFolder(userData, scope, root) {
  const registry = path.join(userData,"sheet-imports",digest(JSON.stringify([scope,root])));
  const index = path.join(registry,"index.json");
  const saved = await readFile(index,"utf8").then(JSON.parse).catch(error => {
    if (error.code === "ENOENT") return { files:[],folders:[] };
    throw error;
  });
  const files = new Map(saved.files);
  const folders = new Map(saved.folders);
  async function writeJson(filename, value) {
    await mkdir(registry,{recursive:true,mode:0o700});
    const temporary = filename + "." + randomUUID() + ".tmp";
    await writeFile(temporary, JSON.stringify(value), { mode:0o600,flag:"wx" });
    await rename(temporary,filename);
  }
  const snapshot = (relative, checksum) => path.join(registry,digest(JSON.stringify([relative,checksum]))+".json");
  return {
    files, folders,
    baseline: relative => readFile(snapshot(relative,files.get(relative)?.checksum),"utf8").then(JSON.parse),
    async record(relative, note, checksum, incoming = decodeWorkbook(note.body)) {
      if (!incoming) return;
      const previous = files.get(relative);
      await writeJson(snapshot(relative,checksum),incoming);
      files.set(relative,{ id:note.id, checksum });
      try { await writeJson(index,{ files:[...files], folders:[...folders] }); }
      catch (error) {
        if (previous) files.set(relative,previous); else files.delete(relative);
        throw error;
      }
      if (previous && previous.checksum !== checksum) await unlink(snapshot(relative,previous.checksum)).catch(() => {});
    },
  };
}

export async function listSheetFolder(root) {
  const matches = [];
  async function walk(directory, depth) {
    if (depth > 30 || await realpath(directory) !== directory) return;
    const files = (await readdir(directory,{withFileTypes:true})).sort((a,b) => a.name.localeCompare(b.name));
    for (const entry of files) {
      if (entry.name.startsWith(".")) continue;
      const filename = path.join(directory,entry.name);
      if (entry.isDirectory()) await walk(filename,depth+1);
      else if (entry.isFile() && eligible(entry.name)) matches.push(filename);
    }
  }
  await walk(root,0);
  return matches;
}

const equal = (first, second) => JSON.stringify(first) === JSON.stringify(second);

export function mergeSheetFolderWorkbook(base, local, next, keyColumn) {
  validateWorkbook(base); validateWorkbook(local); validateWorkbook(next);
  const conflicts = [];
  const nextIds = new Map();
  const originals = new Map(base.sheets.map(sheet => [sheet.name,sheet]));
  const current = new Map(local.sheets.map(sheet => [sheet.id,sheet]));
  const touched = new Set();
  function rowConflict(sheet, detail) { conflicts.push({ sheet,detail }); }
  function mergeCells(name, row, old, edited, incoming) {
    const columns = Math.max(old.length, edited.length, incoming.length);
    return Array.from({ length:columns }, (_, column) => {
      const previous = old[column] ?? "", localValue = edited[column] ?? "", newValue = incoming[column] ?? "";
      if (localValue === previous) return newValue;
      if (newValue !== previous && newValue !== localValue) conflicts.push({ sheet:name,row,column,detail:"양쪽에서 같은 셀을 수정했습니다." });
      return localValue;
    });
  }
  function mergeRows(name, old, edited, incoming, header) {
    if (equal(old, edited)) return incoming;
    if (equal(old, incoming) || equal(edited, incoming)) return edited;
    if (keyColumn === undefined) {
      if (old.length === edited.length && old.length === incoming.length)
        return incoming.map((row,index) => mergeCells(name,index,old[index],edited[index],row));
      rowConflict(name,"행 수가 달라졌습니다. 고유 키 열을 지정하면 행을 대조할 수 있습니다.");
      return edited;
    }
    function map(rows) {
      const values = new Map();
      for (let i = Number(header); i < rows.length; i++) {
        const row = rows[i];
        const key = row[keyColumn]?.trim();
        if (!key || values.has(key)) return;
        values.set(key,row);
      }
      return values;
    }
    const prior = map(old), ours = map(edited), theirs = map(incoming);
    if (!prior || !ours || !theirs) { rowConflict(name,"키 열에 빈 값이나 중복이 있습니다."); return edited; }
    const rows = header ? [mergeCells(name,0,old[0] || [],edited[0] || [],incoming[0] || [])] : [];
    for (const [key, row] of theirs) {
      if (prior.has(key) && !ours.has(key)) {
        if (!equal(prior.get(key),row)) rowConflict(name,"로컬에서 지운 행이 원본에서 바뀌었습니다.");
        continue;
      }
      rows.push(mergeCells(name,rows.length,prior.get(key) || [],ours.get(key) || prior.get(key) || [],row));
    }
    for (const [key, row] of ours) {
      if (theirs.has(key)) continue;
      if (!prior.has(key)) rows.push(row);
      else if (!equal(prior.get(key),row)) { rowConflict(name,"원본에서 지운 행을 이 페이지에서 수정했습니다."); rows.push(row); }
    }
    return rows;
  }
  const sheets = [];
  for (const imported of next.sheets) {
    const original = originals.get(imported.name);
    const id = original?.id || imported.id;
    nextIds.set(imported.name,id);
    const edited = current.get(id);
    touched.add(id);
    if (!edited) {
      if (!original) sheets.push({ ...imported,id });
      else if (!equal(original.rows,imported.rows)) rowConflict(imported.name,"로컬에서 삭제된 탭의 원본이 바뀌었습니다.");
      continue;
    }
    sheets.push({ ...edited, rows:mergeRows(edited.name,original.rows,edited.rows,imported.rows,Boolean(edited.firstRowHeader)) });
  }
  const originalById = new Map(base.sheets.map(sheet => [sheet.id,sheet]));
  for (const edited of local.sheets) {
    if (touched.has(edited.id)) continue;
    const previous = originalById.get(edited.id);
    if (!previous) sheets.push(edited);
    else if (!equal(previous.rows,edited.rows) || previous.name !== edited.name || Boolean(previous.firstRowHeader) !== Boolean(edited.firstRowHeader)) {
      rowConflict(edited.name,"원본에서 삭제된 탭을 이 페이지에서 편집했습니다.");
      sheets.push(edited);
    }
  }
  if (!sheets.length) { rowConflict("워크북","모든 탭을 지우는 변경은 개별 페이지에서 확인하세요."); sheets.push(...local.sheets); }
  return { workbook:validateWorkbook({version:1,sheets}), baseline:{ version:1,sheets:next.sheets.map(sheet => ({ ...sheet,id:nextIds.get(sheet.name) })) }, conflicts };
}
