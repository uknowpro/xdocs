import { dialogText } from "./dialog-language.mjs";
import { backupSchedule } from "./backup-schedule.mjs";
import { listIncremental,restoreIncremental,atomicJson } from "./incremental-backup.mjs";
import { localDocumentInput } from "./document-input-tools.mjs";
import { localToolHistory } from "./local-tool-history.mjs";
import {wordRenderer} from "./docxtpl.mjs";
import {wordSelections} from "./word-selection.mjs";
import {portableBackup} from "./portable-backup.mjs";
import { streamChat, readSkills } from "./xcode.mjs";
import { homedir, tmpdir } from "node:os";
import { readAnalyzerSource } from "./analyzer-source.mjs";
import { analyzeDirectory } from "./analyzer.mjs";
import {modelProfiles} from "./builder-profiles.mjs";
import {builderResources} from "./builder-mcp.mjs";
import { chatCompletionsEndpoint, isRemoteHttpEndpoint, sameChatEndpoint, runBuilderModel } from "./builder-model.mjs";
import { templates, workflowNodes } from "../shared/workflows.mjs";
import { importArchitecture } from "./architecture-import.mjs";
import { terraformPatch } from "../shared/terraform-refresh.mjs";
import {
  generateArchitecture,
  decodeArchitecture,
} from "../shared/architecture.mjs";
import { zipSync, strToU8 } from "fflate";
import { importInfrastructure } from "./infrastructure-import.mjs";
import {
  decodeInfrastructure,
  infrastructureMarkdown,
} from "../shared/infrastructure.mjs";
import { importWithExcel } from "./excel-bridge.mjs";
import { exportSpreadsheet, importSpreadsheet } from "./spreadsheet-import.mjs";
import { markdownFolderPreview, importMarkdownFolder } from "./markdown-folder.mjs";
import { listSheetFolder, mergeSheetFolderWorkbook, openSheetFolder, sheetFileDigest } from "./sheet-folder.mjs";
import {
  encodeWorkbook,
  decodeWorkbook,
  replaceWorkbook,
  sheetMarkdown,
} from "../shared/tabular.mjs";
import { updateJournal } from "./update-journal.mjs";
import { initializeUpdates } from "./updates.mjs";
import { OrganizationSession, OrganizationVault } from "./organization.mjs";
import {
  app,
  BrowserWindow,
  dialog,
  ipcMain,
  Menu,
  net,
  safeStorage,
  shell,
} from "electron";
import { folderBody, withParent } from "../shared/page-parent.mjs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { fileURLToPath, pathToFileURL } from "node:url";
import { readFile, writeFile, mkdir, readdir, stat, realpath, mkdtemp, rm } from "node:fs/promises";
import { VaultClient } from "./vault-client.mjs";
import { watch } from "chokidar";
import TurndownService from "turndown";
import { marked } from "marked";
import sanitizeHtml from "sanitize-html";
let watcher, refreshTimer, organization, orgVault, syncTimer, toolHistory, schedule;
const directory = path.dirname(fileURLToPath(import.meta.url));
let window,
  vault,
  closeAllowed = false;
const pageURL = pathToFileURL(path.join(directory, "../dist/index.html")).href;
const configPath = () => path.join(app.getPath("userData"), "workspace.json");
const mustVault = () => {
  if (orgVault) return orgVault;
  if (!vault) throw new Error("먼저 보관함을 열어 주세요.");
  return vault;
};
const register = (channel, fn) =>
  ipcMain.handle(channel, async (event, ...args) => {
    if (
      event.sender !== window.webContents ||
      event.senderFrame !== window.webContents.mainFrame ||
      event.senderFrame.url !== pageURL
    )
      throw new Error("허용되지 않은 요청입니다.");
    return toolHistory ? toolHistory.invoke(channel,fn,args) : fn(...args);
  });
async function chooseVault(root) {
  const next = await VaultClient.open(root);
  clearInterval(syncTimer);
  await orgVault?.close();
  orgVault = null;
  await watcher?.close();
  clearTimeout(refreshTimer);
  await vault?.close();
  vault = next;
  watcher = watch(root, {
    ignoreInitial: true,
    ignored: (file, stats) =>
      file.split(/[\\/]/).some((p) => p.startsWith(".")) ||
      (stats?.isFile() && !file.toLowerCase().endsWith(".md")),
    awaitWriteFinish: { stabilityThreshold: 350, pollInterval: 100 },
  });
  watcher.on("all", () => {
    clearTimeout(refreshTimer);
    refreshTimer = setTimeout(async () => {
      try {
        const snapshot = await next.refresh();
        if (vault === next && !orgVault && !window.isDestroyed())
          window.webContents.send("vault:changed", snapshot);
      } catch (e) {
        if (!window.isDestroyed())
          window.webContents.send("vault:watch-error", e.message);
      }
    }, 400);
  });
  await mkdir(app.getPath("userData"), { recursive: true });
  await atomicJson(configPath(),{root:next.root,schema:1});
  if(schedule)void schedule.run(next.root,true).catch(()=>{});
  return vault.snapshot();
}
function exportHtml(note) {
  let body = note.body;
  try {
    const workbook = decodeWorkbook(body);
    if (workbook)
      body = body.replace(/^```xdocs-sheets\r?\n[^]*?\r?\n```$/m, () =>
        workbook.sheets
          .map(
            (sheet) =>
              "## " +
              sheet.name.replace(/[\r\n]/g, " ") +
              "\n\n" +
              sheetMarkdown(sheet),
          )
          .join("\n\n"),
      );
  } catch {}
  try {
    const infrastructure = decodeInfrastructure(body);
    if (infrastructure)
      body = body.replace(/^```xdocs-infra\r?\n[^]*?\r?\n```$/m, () =>
        infrastructureMarkdown(infrastructure),
      );
  } catch {}
  try {
    const m = decodeArchitecture(body);
    if (m)
      body = body.replace(/^```xdocs-architecture\r?\n[^]*?\r?\n```$/m, () =>
        sheetMarkdown({
          firstRowHeader: true,
          rows: [
            ["컴포넌트", "종류"],
            ...m.nodes.map((n) => [n.label, n.kind]),
          ],
        }),
      );
  } catch {}
  const safe = sanitizeHtml(marked.parse(body), {
    allowedTags: sanitizeHtml.defaults.allowedTags.concat([
      "img",
      "h1",
      "h2",
      "input",
    ]),
    allowedAttributes: {
      ...sanitizeHtml.defaults.allowedAttributes,
      input: ["type", "checked", "disabled"],
      img: ["src", "alt"],
    },
    allowedSchemes: ["https", "http", "mailto"],
    allowProtocolRelative: false,
  });
  const title = sanitizeHtml(note.title, {
    allowedTags: [],
    allowedAttributes: {},
  }).replace(
    /[<>&"]/g,
    (c) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", '"': "&quot;" })[c],
  );
  return `<!doctype html><html lang="ko"><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:"><title>${title}</title><style>body{font:15px/1.9 system-ui,sans-serif;color:#222;max-width:760px;margin:60px auto;padding:0 28px}h1,h2,h3{line-height:1.4}pre,blockquote{background:#f3f3f3;padding:16px;white-space:pre-wrap}table{border-collapse:collapse;width:100%}td,th{border:1px solid #ddd;padding:8px}img{max-width:100%}@page{margin:20mm}@media print{body{margin:0;padding:0}pre,blockquote,tr{break-inside:avoid}}</style><body>${safe}</body></html>`;
}
app.whenReady().then(async () => {
  if (process.env.XDOCS_TEST_DATA)
    app.setPath("userData", process.env.XDOCS_TEST_DATA);
  const useTitleBarOverlay = process.platform === "win32";
  window = new BrowserWindow({
    width: 1400,
    height: 920,
    minWidth: 780,
    minHeight: 600,
    backgroundColor: "#fafafa",
    title: "xdocs",
    ...(useTitleBarOverlay ? {
      titleBarStyle: "hidden",
      titleBarOverlay: { color: "#f6f6f6", symbolColor: "#292929", height: 42 },
    } : {}),
    webPreferences: {
      preload: path.join(directory, "preload.cjs"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  let language = "ko";
  register("appearance:language", (value) => {
    if (value === "ko" || value === "en") language = value;
  });
  const localize = (message, ...values) => dialogText(language, message, ...values);
  const pickerOptions = ({ title, filters, ...options }) => ({
    ...options,
    ...(title ? { title: localize(title) } : {}),
    ...(filters ? { filters: filters.map(filter => ({ ...filter, name: localize(filter.name) })) } : {}),
  });
  const showOpenDialog = (options) => dialog.showOpenDialog(window, pickerOptions(options));
  const showSaveDialog = (options) => dialog.showSaveDialog(window, pickerOptions(options));
  const showMessageBox = ({ message, buttons, ...options }) =>
    dialog.showMessageBox(window, { ...options, message: localize(message), buttons: buttons.map(button => localize(button)) });
  Menu.setApplicationMenu(null);
  if (useTitleBarOverlay) {
    register("appearance:title-bar", (color, symbolColor) => {
      const isRgb = (value) =>
        typeof value === "string" && /^rgb\(\d{1,3}, \d{1,3}, \d{1,3}\)$/.test(value);
      if (isRgb(color) && isRgb(symbolColor))
        window.setTitleBarOverlay({ color, symbolColor });
    });
  }
  window.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  window.webContents.on("will-navigate", (event) => event.preventDefault());
  window.webContents.session.setPermissionRequestHandler(
    (_wc, _permission, callback) => callback(false),
  );
  const updates = initializeUpdates({
    app,
    notify: (state) => {
      if (!window.isDestroyed())
        window.webContents.send("update:status", state);
    },
    prepareInstall: () => { closeAllowed = true; },
    cancelInstall: () => { closeAllowed = false; },
    journal:updateJournal(path.join(app.getPath("userData"),"update-attempt.json")),
  });
  register("update:status", () => updates.status());
  register("update:check", () => updates.check());
  register("update:download", () => updates.download());
  register("update:install", () => updates.install());
  register("update:clear-recovery",()=>updates.dismissRecovery());
  organization = new OrganizationSession({
    directory: path.join(app.getPath("userData"), "accounts"),
    safeStorage,
    openExternal: (url) => shell.openExternal(url),
  });
  register("org:login", (server) => {
    if (orgVault) {
      if (server.replace(/\/$/, "") !== organization.server)
        throw Error("다른 서버에 연결하려면 먼저 로그아웃해 주세요.");
      return organization.list();
    }
    return organization.login(server);
  });
  register("org:open", async (id) => {
    const list = await organization.list();
    const selected = list.find((w) => w.id === id);
    if (!selected) throw Error("접근할 수 없는 조직 보관함입니다.");
    const next = await OrganizationVault.open(
      path.join(app.getPath("userData"), "organization-data"),
      organization,
      selected,
    );
    clearInterval(syncTimer);
    await orgVault?.close();
    orgVault = next;
    next.metadataOnly = true;
    syncTimer = setInterval(async () => {
      try {
        const snapshot = await next.sync();
        if (orgVault === next && !window.isDestroyed())
          window.webContents.send("vault:changed", snapshot);
      } catch (e) {
        if (orgVault === next && !window.isDestroyed())
          window.webContents.send(
            "vault:watch-error",
            "조직 동기화 대기: " + e.message,
          );
      }
    }, 15000);
    return next.snapshot();
  });
  register("collab:start", (id) => {
    if (!orgVault) throw Error("조직 보관함을 열어 주세요.");
    return orgVault.collaborationStart(id);
  });
  register("collab:update", (packet) => {
    if (!orgVault) throw Error("조직 보관함을 열어 주세요.");
    return orgVault.collaborationUpdate(packet);
  });
  register("collab:sync", (id, presence) => {
    if (!orgVault) throw Error("조직 보관함을 열어 주세요.");
    return orgVault.collaborationSync(id, presence);
  });
  register("collab:copy", (id) => {
    if (!orgVault) throw Error("조직 보관함을 열어 주세요.");
    return orgVault.collaborationCopy(id);
  });
  register("org:conflicts", () => orgVault?.conflicts() || []);
  register("org:retry-conflict",(id,version)=>{
    if(!orgVault)throw Error("조직 보관함을 열어 주세요.");
    return orgVault.retryConflict(id,version);
  });
  register("org:resolve", async (id, choice) => {
    if (!orgVault) throw Error("조직 보관함을 열어 주세요.");
    return orgVault.resolveConflict(id, choice);
  });
  register("org:logout", async () => {
    clearInterval(syncTimer);
    await orgVault?.close();
    orgVault = null;
    await organization.logout();
    return vault?.snapshot() || null;
  });
  register("vault:load", async () => {
    if (vault) return vault.snapshot();
    try {
      const config = JSON.parse(await readFile(configPath(), "utf8"));
      if(!config || typeof config.root!=="string" || !path.isAbsolute(config.root) || (config.schema!==undefined && config.schema!==1))
        throw Error("워크스페이스 설정 형식을 확인하세요.");
      return await chooseVault(config.root);
    } catch (e) {
      if (e.code === "ENOENT") return null;
      throw e;
    }
  });
  register("vault:open", async () => {
    const result = await showOpenDialog({
      title: "Markdown 보관함 선택",
      properties: ["openDirectory", "createDirectory"],
    });
    return result.canceled ? null : chooseVault(result.filePaths[0]);
  });
  schedule=backupSchedule(app.getPath("userData"));
  const ensureLocal=()=>{
    if(!vault || orgVault)throw Error("개인 워크스페이스에서 사용할 수 있습니다.");
    return vault.root;
  };
  const backupRestores=new Map();
  register("vault:backup-status",()=>schedule.read(ensureLocal()));
  register("vault:backup-schedule",async (interval,pickFolder)=>{
    const root=ensureLocal();
    let destination;
    if(pickFolder) {
      const choice=await showOpenDialog({title:"증분 백업을 저장할 상위 폴더",properties:["openDirectory","createDirectory"]});
      if(choice.canceled || !choice.filePaths.length)return null;
      destination=choice.filePaths[0];
    }
    if(root!==ensureLocal())throw Error("워크스페이스가 변경되었습니다.");
    return schedule.configure(root,interval,destination);
  });
  register("vault:backup-run",()=>schedule.run(ensureLocal()));
  register("vault:backup-list",async()=>{
    const root=ensureLocal();
    const state=await schedule.read(root);
    const choice=await showOpenDialog({title:"증분 백업 저장소 선택",properties:["openDirectory"],defaultPath:state.last?.folder});
    if(choice.canceled || !choice.filePaths.length)return null;
    const repository=await realpath(choice.filePaths[0]);
    const snapshots=await listIncremental(repository);
    const handle=randomUUID();
    backupRestores.clear();backupRestores.set(handle,{root,repository});
    return {handle,snapshots};
  });
  register("vault:backup-partial",async ({handle,id,pages})=>{
    const root=ensureLocal(),entry=backupRestores.get(handle);
    if(!entry || entry.root!==root)throw Error("증분 백업 선택을 다시 열어 주세요.");
    const choice=await showOpenDialog({title:"복원한 페이지 사본을 저장할 상위 폴더",properties:["openDirectory","createDirectory"]});
    if(choice.canceled || !choice.filePaths.length)return null;
    if(root!==ensureLocal())throw Error("워크스페이스가 변경되었습니다.");
    const destination=await realpath(choice.filePaths[0]),relative=path.relative(root,destination);
    if(!relative || (relative!==".." && !relative.startsWith(".."+path.sep) && !path.isAbsolute(relative)))
      throw Error("현재 워크스페이스 바깥을 선택하세요.");
    return restoreIncremental(entry.repository,destination,id,pages);
  });
  const scheduledTimer=setInterval(()=>{
    if(vault && !orgVault)void schedule.run(vault.root,true).catch(()=>{});
  },15*60*1000);
  scheduledTimer.unref();
  app.once("will-quit",()=>clearInterval(scheduledTimer));
  register("vault:restore-copy",async()=>{
    if(!vault || orgVault) throw Error("개인 워크스페이스에서 사용할 수 있습니다.");
    const pick=async(title)=>{const choice=await showOpenDialog({title,properties:["openDirectory","createDirectory"]});return !choice.canceled && choice.filePaths[0];};
    const source=await pick("검증할 xdocs 백업 선택");if(!source)return null;
    const target=await pick("시험 복원 사본을 저장할 상위 폴더");if(!target)return null;
    const relative=path.relative(vault.root,await realpath(target));
    if(!relative || (relative!==".." && !relative.startsWith(".."+path.sep) && !path.isAbsolute(relative)))throw Error("현재 워크스페이스 바깥을 선택하세요.");
    return portableBackup(source,target,true);
  });
  register("vault:backup",async()=>{
    const store=mustVault();
    if(store===orgVault) throw Error("개인 워크스페이스에서 사용할 수 있습니다.");
    const pick=await showOpenDialog({title:"백업 사본을 저장할 상위 폴더",properties:["openDirectory","createDirectory"]});
    if(pick.canceled || !pick.filePaths.length) return null;
    return store.backup(pick.filePaths[0]);
  });
  register("vault:refresh", () => mustVault().refresh());
  register("note:create", (title, body, directory) => mustVault().create(title, body, directory));
  register("note:save", (data) => mustVault().save(data));
  register("vault:trash-pages", items=>{if(orgVault || !vault)throw Error("로컬 보관함을 선택하세요.");return vault.trashPages(items);});
  register("note:trash", (data) => mustVault().trash(data));
  register("note:read", (id) => mustVault().readNote(id));
  register("note:search", (query) => mustVault().search(query));
  register("note:history", (id) => mustVault().history(id));
  register("note:restore-history", (data) => mustVault().restoreHistory(data));
  register("vault:purge-trash", (tokens) => { if (orgVault || !vault) throw Error("로컬 휴지통을 선택하세요."); return vault.purgeTrash(tokens); });
  register("vault:trash", () => mustVault().listTrash());
  register("vault:restore", (token) => mustVault().restoreTrash(token));
  register("note:permissions", (id, principal, readOnly) => {
    if (!orgVault) throw Error("조직 문서에서만 사용할 수 있습니다.");
    return orgVault.permissions(id, principal, readOnly);
  });
  register("asset:read", (relative) => mustVault().readAttachment(relative));
  register("asset:add", async () => {
    const result = await showOpenDialog({
      properties: ["openFile"],
      filters: [
        {
          name: "이미지 / PDF",
          extensions: [
            "png",
            "jpg",
            "jpeg",
            "webp",
            "gif",
            "pdf",
            "xlsx",
            "xlsm",
            "xls",
            "xlsb",
            "csv",
            "tsv",
            "txt",
          ],
        },
      ],
    });
    return result.canceled
      ? null
      : mustVault().addAttachment(result.filePaths[0]);
  });
  register("architecture:import", async (project = false) => {
    mustVault();
    const result = await showOpenDialog({
      properties:
        project === true ? ["openDirectory"] : ["openFile", "multiSelections"],
      filters: [
        { name: "Terraform configuration", extensions: ["tf", "json"] },
      ],
    });
    if (result.canceled) return null;
    return importArchitecture(result.filePaths, project === true);
  });
  register("office:open-local",async () => {
    mustVault();
    const choice=await showOpenDialog({title:"설치된 앱에서 원본 문서 열기",properties:["openFile"],
      filters:[{name:"Office 및 PDF",extensions:["doc","docx","xls","xlsx","pdf"]}]});
    if(choice.canceled || !choice.filePaths.length) return false;
    const file=choice.filePaths[0];
    if(!/\.(?:docx?|xlsx?|pdf)$/i.test(file) || !(await stat(file)).isFile())throw Error("Office 또는 PDF 원본을 선택하세요.");
    const error=await shell.openPath(file);
    if(error)throw Error("이 형식을 열 수 있는 로컬 앱을 확인해 주세요.");
    return true;
  });
  register("office:save-batch",async files=>{
    mustVault();
    if(!Array.isArray(files) || !files.length || files.length>12 ||
      files.some(file=>!file || typeof file.filename!=="string" || !/\.(docx|xlsx)$/i.test(file.filename) ||
       !(file.bytes instanceof Uint8Array) || file.bytes.byteLength>16*1024*1024) ||
      files.reduce((size,{bytes})=>size+bytes.byteLength,0)>64*1024*1024)
      throw Error("일괄 작성본 12개, 전체 64MB 이내를 선택하세요.");
    const destination=await showOpenDialog({title:"작성본 사본을 저장할 상위 폴더",properties:["openDirectory"]});
    if(destination.canceled || !destination.filePaths.length)return null;
    const root=await mkdtemp(path.join(destination.filePaths[0],"xdocs-office-"));
    const names=files.map(({filename},index)=>{
      const ext=path.extname(filename).toLowerCase();
      return String(index+1).padStart(2,"0")+"-"+path.basename(filename,path.extname(filename)).replace(/[<>:"/\\|?*\r\n]/g,"-").slice(0,100)+ext;
    });
    try {
      for(const [index,{bytes}] of files.entries())await writeFile(path.join(root,names[index]),bytes,{flag:"wx",mode:0o600});
      return {savedAt:new Date().toISOString(),files:names};
    } catch(error) {
      await rm(root,{recursive:true,force:true});
      throw error;
    }
  });
  register("office:save-copy",async ({filename,bytes})=>{
    mustVault();
    if(typeof filename!=="string" || !/\.(docx|xlsx)$/i.test(filename) || !(bytes instanceof Uint8Array) || bytes.byteLength>32*1024*1024)
      throw Error("32MB 이하 Word·Excel 작성본을 선택하세요.");
    const extension=path.extname(filename).slice(1).toLowerCase();
    const target=await showSaveDialog({
      defaultPath:path.basename(filename).replace(/[<>:"/\\|?*]/g,"-"),
      filters:[{name:extension.toUpperCase(),extensions:[extension]}],
    });
    if(target.canceled)return null;
    await writeFile(target.filePath,bytes);
    return {filename:path.basename(target.filePath),savedAt:new Date().toISOString()};
  });
  register("workflow:export", async ({ kind, source }) => {
    mustVault();
    if (!Object.hasOwn(templates, kind) || typeof source !== "string")
      throw Error("지원하지 않는 캔버스입니다.");
    workflowNodes(kind, source);
    const target = await showSaveDialog({
      defaultPath: templates[kind].name,
    });
    if (target.canceled) return false;
    await writeFile(target.filePath, source, "utf8");
    return true;
  });
  register("architecture:validate",async model=>{
    mustVault();
    const pick=await showOpenDialog({title:"현재 도면에서 추출하고 init한 Terraform 디렉터리",properties:["openDirectory"]});
    if(pick.canceled)return null;
    return (await import("./terraform-check.mjs")).checkTerraform(model,pick.filePaths[0]);
  });
  register("architecture:patch", async (model, baseline, names) => {
    mustVault();
    if (!Array.isArray(names) || names.length > 200 || names.some(name => typeof name !== "string"))
      throw Error("변경 파일 선택을 확인하세요.");
    const patch = terraformPatch(model, baseline, names);
    const target = await showSaveDialog({
      defaultPath: "xdocs-terraform.patch", filters: [{ name: "Terraform patch", extensions: ["patch"] }],
    });
    if (target.canceled) return false;
    if (!/\.patch$/i.test(target.filePath)) throw Error(".patch 파일로 저장하세요.");
    await writeFile(target.filePath, patch, "utf8");
    return true;
  });
  register("architecture:export", async ({ model, format, ids }) => {
    mustVault();
    if (!Array.isArray(ids) || ids.some((id) => typeof id !== "string"))
      throw Error("컴포넌트 선택 형식이 잘못되었습니다.");
    const result = generateArchitecture(model, format, ids);
    if (result.errors.length) throw Error(result.errors.join("\n"));
    const target = await showSaveDialog({
      defaultPath: "xdocs-architecture.zip",
      filters: [{ name: "Architecture code bundle", extensions: ["zip"] }],
    });
    if (target.canceled) return false;
    await writeFile(
      target.filePath,
      zipSync(
        Object.fromEntries(
          Object.entries(result.files).map(([name, content]) => [
            name,
            strToU8(content),
          ]),
        ),
      ),
    );
    return true;
  });
  register("infra:import", async () => {
    mustVault();
    const result = await showOpenDialog({
      properties: ["openFile"],
      filters: [
        {
          name: "Infrastructure JSON / YAML",
          extensions: ["json", "yaml", "yml"],
        },
      ],
    });
    if (result.canceled || !result.filePaths[0]) return null;
    return importInfrastructure(result.filePaths[0]);
  });
  register("analyzer:source", readAnalyzerSource);
  register("analyzer:integrity", async () => {
    const root = app.isPackaged ? path.join(process.resourcesPath,"analyzer-tools")
      : path.join(directory,"../.cache/analyzers",process.platform+"-"+process.arch);
    return (await import("./analyzer-integrity.mjs")).checkAnalyzerManifest(root);
  });
  register("analyzer:notices", async () => {
    const root = app.isPackaged
      ? path.join(process.resourcesPath, "analyzer-tools", "licenses")
      : path.join(directory, "../.cache/analyzers", process.platform + "-" + process.arch, "licenses");
    async function collect(folder) {
      const result = [];
      for (const entry of await readdir(folder, { withFileTypes: true })) {
        const file = path.join(folder, entry.name);
        if (entry.isDirectory()) result.push(...await collect(file));
        else if (entry.isFile() && entry.name !== "BUILD-INFO.txt")
          result.push({ name: path.relative(root, file).split(path.sep).join(" / "), text: await readFile(file, "utf8") });
      }
      return result;
    }
    return (await collect(root)).sort((a, b) => a.name.localeCompare(b.name));
  });
  register("analyzer:overlay", async (before,after) => {
    mustVault();
    const choice=await showOpenDialog({title:"Kustomize 프로젝트 폴더 선택",properties:["openDirectory"]});
    if(choice.canceled || !choice.filePaths[0]) return null;
    return (await import("./kustomize-review.mjs")).reviewKustomize(choice.filePaths[0],before,after);
  });
  register("analyzer:directory", async request => {
    mustVault();
    const choice = await showOpenDialog({title:"분석할 프로젝트 폴더 선택",properties:["openDirectory"]});
    if(choice.canceled || !choice.filePaths.length) return null;
    let values;
    if(request.customValues && request.mode.startsWith("helm")) {
      const file=await showOpenDialog({title:"Helm values 파일",properties:["openFile"],filters:[{name:"YAML",extensions:["yaml","yml"]}]});
      if(file.canceled || !file.filePaths[0]) return null;
      values=file.filePaths[0];
    }
    return analyzeDirectory(choice.filePaths[0], request, values, app.isPackaged ? path.join(process.resourcesPath,"analyzer-tools") : undefined);
  });
  register("builder:resources",async request=>{mustVault();return builderResources(request)});
  const profiles=modelProfiles(app.getPath("userData"),safeStorage);
  const chats = new Map();
  const trustedEndpoints = new Set();
  const word = wordSelections();
  register("word:helper",async () => {
    const choice = await showSaveDialog({title:"Windows Word 도우미 저장",defaultPath:"xdocs-word.ps1",filters:[{name:"Windows PowerShell",extensions:["ps1"]}]});
    if(choice.canceled || !choice.filePath) return false;
    if(path.extname(choice.filePath).toLowerCase() !== ".ps1") throw Error(".ps1 확장자로 저장하세요.");
    await writeFile(choice.filePath,await readFile(path.join(directory,"word-selection.ps1")));
    return true;
  });
  const renderDocx = wordRenderer(path.join(app.getPath("userData"),"word-python"), async root => {
    const result = await showMessageBox({
      type:"question", buttons:["취소","로컬 휠로 설치","PyPI에서 설치"], defaultId:0,cancelId:0,
      message:"고급 Word 양식에 python-docx-template가 필요합니다.",
      detail:localize("Python 3로 앱 전용 환경을 만듭니다. 로컬 설치는 신뢰하는 docxtpl 0.20.2와 의존성 .whl 파일이 있는 폴더를 사용합니다. 설치 위치: {0}", root)
    });
    if(result.response===2) return {network:true};
    if(result.response!==1) return null;
    const source=await showOpenDialog({title:"docxtpl과 의존성 휠 폴더 선택",properties:["openDirectory"]});
    if(source.canceled || !source.filePaths.length) return null;
    const wheels=await realpath(source.filePaths[0]);
    if(!(await stat(wheels)).isDirectory()) throw Error("로컬 휠 폴더를 선택하세요.");
    return {wheels};
  });
  register("word:choose-form", async suggested => {
    if (typeof suggested !== "string" || !path.isAbsolute(suggested) || !/\.docx$/i.test(suggested)) throw Error("Word 양식 경로를 확인하세요.");
    const choice = await showOpenDialog({title:"이 Word 양식을 사용하시겠습니까?",defaultPath:suggested,properties:["openFile"],filters:[{name:"Word",extensions:["docx"]}]});
    if (choice.canceled || !choice.filePaths.length) return null;
    const file = choice.filePaths[0];
    const info = await stat(file);
    if (!info.isFile() || !/\.docx$/i.test(file) || info.size > 8*1024*1024) throw Error("8MB 이하 Word 양식을 선택하세요.");
    return {name:path.basename(file),bytes:await readFile(file)};
  });
  register("word:render-template",renderDocx);
  register("word:capture",async () => {
    const choice = await showOpenDialog({title:"Word 선택 영역 가져오기",properties:["openFile"],filters:[{name:"xdocs Word",extensions:["json"]}]});
    return choice.canceled ? null : word.capture(choice.filePaths[0]);
  });
  register("word:propose",(handle,text) => word.propose(handle,text));
  register("xcode:authorize", async endpoint => {
    const url = chatCompletionsEndpoint(endpoint);
    const address = url.href;
    const plainHttp = isRemoteHttpEndpoint(url);
    if (trustedEndpoints.has(address)) return true;
    const {response} = await showMessageBox({
      type: "question", buttons: ["취소", plainHttp ? "HTTP로 전송 허용" : "이 주소 허용"], defaultId: 0, cancelId: 0,
      message: "이 서버로 세션 내용을 전송할까요?",
      detail: address + "\n\n" + localize(plainHttp
        ? "API 토큰, 대화 기록, 선택한 첨부와 스킬이 HTTP 평문으로 전송됩니다. 신뢰하는 사내망에서만 허용하세요."
        : "대화 기록, 선택한 첨부와 스킬, 설정한 API 키를 전송합니다.") +
        "\n" + localize("이 허용은 앱을 종료할 때까지 유지됩니다.")
    });
    if (response === 1) trustedEndpoints.add(address);
    return response === 1;
  });
  async function saveChatAttachment({name,bytes}) {
    const store = mustVault();
    const ext=path.extname(path.basename(name)).toLowerCase();
    if (![".png",".jpg",".jpeg",".webp",".gif",".pdf"].includes(ext) || !(bytes instanceof Uint8Array) || bytes.byteLength>12*1024*1024)
      throw Error("12MB 이하의 이미지 또는 PDF를 선택하세요.");
    const folder=await mkdtemp(path.join(tmpdir(),"xdocs-input-"));
    try {
      const file=path.join(folder,"input"+ext);
      await writeFile(file,bytes,{mode:0o600});
      return {...await store.addAttachment(file),name:path.basename(name)};
    } finally {await rm(folder,{recursive:true,force:true});}
  }
  register("xcode:attachment",saveChatAttachment);
  register("xcode:document-input",async request=>{
    mustVault();
    const result=await localDocumentInput(request);
    if(result.kind==="pdf")return saveChatAttachment(result);
    const {name,text,sources}=result;
    return {name,text,sources};
  });
  register("xcode:append", async ({scope,page,turn})=>{
    const store=mustVault();
    const root=store===orgVault ? orgVault.session.server+" / "+orgVault.workspace.name : store.root;
    if(scope!==root)throw Error("워크스페이스가 변경되었습니다.");
    const note=await store.readNote(page);
    const pattern=/^```xdocs-xcode\r?\n([^]*?)\r?\n```$/m;
    const match=note.body.match(pattern);
    if(!match)throw Error("원래 xcode 세션을 찾을 수 없습니다.");
    const session=JSON.parse(match[1]);
    if (turn.runId && session.turns.some(t=>t.runId===turn.runId)) return note;
    session.turns.push(turn);
    const body=note.body.replace(pattern,()=>"```xdocs-xcode\n"+JSON.stringify(session).replaceAll("`","\\u0060")+"\n```");
    return store.save({id:page,revision:note.revision,body});
  });
  toolHistory=localToolHistory(app.getPath("userData"));
  register("xcode:local-tools",()=>toolHistory.report());
  register("xcode:skills",()=>readSkills([["사용자",homedir()],...(vault?.root ? [["워크스페이스",vault.root]] : [])]));
  register("xcode:cancel",id=>chats.get(id)?.abort());
  register("xcode:chat",async ({id,profile,...request})=>{
    if(typeof id !== "string" || chats.has(id)) throw Error("중복된 세션 요청입니다.");
    if (!trustedEndpoints.has(chatCompletionsEndpoint(request.endpoint).href))
      throw Error("모델 서버 주소를 먼저 확인하세요.");
    const controller=new AbortController(); chats.set(id,controller);
    try {
      const key=request.key || await profiles.keyFor(profile, request.endpoint, request.model, sameChatEndpoint);
      return await streamChat({...request,key},AbortSignal.any([controller.signal,AbortSignal.timeout(600000)]),
        token=>{if(window && !window.isDestroyed()) window.webContents.send("xcode:delta",{id,token});},
        net.fetch);
    } finally {chats.delete(id);}
  });
  register("xcode:profile-save", data =>
    profiles.save(data, chatCompletionsEndpoint));
  register("builder:profiles",()=>profiles.list());
  register("builder:profile-save",data=>profiles.save(data));
  register("builder:model",async request=>{
    mustVault();
    const key=request.key || await profiles.keyFor(request.profile,request.endpoint,request.model);
    return runBuilderModel({...request,key});
  });
  let sheetPreview;
  register("sheet:export", async (workbook) => {
    mustVault();
    const target = await showSaveDialog({
      defaultPath: "xdocs-시트.xlsx", filters: [{ name: "Excel Workbook", extensions: ["xlsx"] }],
    });
    if (target.canceled) return false;
    if (!/\.xlsx$/i.test(target.filePath)) throw Error(".xlsx 파일로 저장하세요.");
    const bytes = await exportSpreadsheet(workbook);
    await writeFile(target.filePath, bytes);
    return true;
  });
  register("sheet:import", async () => {
    const store = mustVault();
    const result = await showOpenDialog({
      title: "시트 테이블 가져오기",
      properties: ["openFile", "multiSelections"],
      filters: [
        {
          name: "Excel / CSV / TSV / xl2txt",
          extensions: ["xlsx", "xlsm", "xls", "xlsb", "csv", "tsv", "txt"],
        },
      ],
    });
    if (result.canceled || !result.filePaths.length) return null;
    sheetPreview = undefined;
    const [file] = result.filePaths;
    const ext = path.extname(file).toLowerCase();
    if (result.filePaths.length === 1 && [".csv", ".tsv", ".txt"].includes(ext)) {
      const id = randomUUID();
      sheetPreview = { id, file, store };
      return { preview: { id, name: path.basename(file), delimiter: ext === ".csv" ? "," : "\t" } };
    }
    return importSheetFiles(store, result.filePaths);
  });
  register("sheet:preview", async (id, options) => {
    const preview = sheetPreview;
    if (!preview || preview.id !== id || preview.store !== mustVault()) throw Error("파일을 다시 선택하세요.");
    preview.workbook = undefined;
    const sequence = preview.sequence = (preview.sequence || 0) + 1;
    const { workbook } = await importSpreadsheet(preview.file, options);
    if (sheetPreview !== preview || preview.sequence !== sequence) throw Error("미리보기 선택이 변경되었습니다.");
    preview.workbook = workbook;
    const [{ rows }] = workbook.sheets;
    return { rows: rows.slice(0, 8).map(row => row.slice(0, 8).map(value => value.slice(0, 250))), count: rows.length };
  });
  register("sheet:preview-finish", async (id, action) => {
    const preview = sheetPreview;
    if (!preview || preview.id !== id) return null;
    if (action === "discard") { sheetPreview = undefined; return null; }
    if (!["save", "fallback"].includes(action) || preview.store !== mustVault() || preview.saving || (action === "save" && !preview.workbook))
      throw Error("유효한 시트 미리보기를 확인하세요.");
    preview.saving = true;
    try {
      const title = preview.workbook?.sheets[0].name;
      const result = action === "fallback" ? await importSheetFiles(preview.store, [preview.file]) : {
        note: await preview.store.create(title, "# " + title + "\n\n" + encodeWorkbook(preview.workbook) + "\n"),
        warnings: [],
      };
      if (sheetPreview === preview) sheetPreview = undefined;
      return result;
    } finally { preview.saving = false; }
  });
  const pendingSheetFiles = new Map();
  let sheetFolderPlan;
  register("sheet:retry", async (id) => {
    const item = pendingSheetFiles.get(id);
    if (!item || item.store !== mustVault()) throw Error("이 워크스페이스에서 다시 가져올 파일이 없습니다.");
    if (item.running) throw Error("이미 가져오는 중입니다.");
    item.running = true;
    try {
      const result = await item.retry();
      if (result) pendingSheetFiles.delete(id);
      return result;
    } finally {
      item.running = false;
    }
  });
  register("sheet:directory", async () => {
    const store = mustVault();
    const choice = await showOpenDialog({
      title: "Excel·CSV 폴더 가져오기",
      properties: ["openDirectory"],
    });
    if (choice.canceled || !choice.filePaths.length) return null;
    const root = await realpath(choice.filePaths[0]);
    pendingSheetFiles.clear();
    const failed = [];
    const scope = store === orgVault ? organization.server + " / " + orgVault.workspace.id : store.root;
    const registry = await openSheetFolder(app.getPath("userData"), scope, root);
    const folders = registry.folders;
    const warnings = [];
    let count = 0,
      first;
    async function folder(dir) {
      if (!folders.has(dir)) {
        const parent =
          dir === root ? undefined : await folder(path.dirname(dir));
        const title = path.basename(dir) || "가져온 시트";
        folders.set(
          dir,
          (await store.create(title, folderBody(parent, title))).id,
        );
      }
      return folders.get(dir);
    }
    if (registry.files.size) {
      const paths = await listSheetFolder(root);
      const present = new Set(paths.map(file => path.relative(root,file)));
      const removed = [...registry.files.keys()].filter(relative => !present.has(relative));
      const entries = [];
      for (const file of paths) {
        const name = path.relative(root,file);
        const tracked = registry.files.get(name);
        try {
          const checksum = await sheetFileDigest(root,file);
          if (!tracked || tracked.checksum !== checksum) entries.push({ file,name,tracked,checksum });
        } catch (cause) { warnings.push(name + " · " + cause.message); }
      }
      if (!entries.length && !removed.length) return { warnings:["원본 파일 변경이 없습니다.",...warnings],failed:[] };
      sheetFolderPlan = { id:randomUUID(), root, store, registry, entries, removed, warnings, folder };
      return { warnings:[], failed:[], folderReview: { id:sheetFolderPlan.id, name:path.basename(root), removed,
        files:entries.map(entry => ({ name:entry.name, kind:entry.tracked ? "changed" : "added" })) } };
    }
    async function visit(dir) {
      const entries = await readdir(dir, { withFileTypes: true });
      for (const entry of entries.sort((a, b) =>
        a.name.localeCompare(b.name),
      )) {
        const file = path.join(dir, entry.name);
        try {
          if (entry.isDirectory()) await visit(file);
          else if (
            entry.isFile() &&
            !entry.name.startsWith("~$") &&
            /\.(xlsx|xlsm|xlsb|xls|csv|tsv|txt)$/i.test(entry.name)
          ) {
            const label = path.relative(root, file);
            async function readFilePage(interactive) {
              const checksum = await sheetFileDigest(root,file);
              const result = await importSheetFiles(store, [file], await folder(dir), interactive);
              if (result?.note) await registry.record(label,result.note,checksum);
              return result;
            }
            try {
              const result = await readFilePage(false);
              first ??= result.note;
              count++;
              warnings.push(...result.warnings.map(w => label + " · " + w));
            } catch (error) {
              const id = randomUUID();
              pendingSheetFiles.set(id, {store, retry: () => readFilePage(true)});
              failed.push({id, name: label, reason: error.message});
            }
          }
        } catch (error) {
          warnings.push(path.relative(root, file) + " · " + error.message);
        }
      }
    }
    await visit(root);
    return {
      note: first,
      failed,
      warnings: [count + "개 파일을 페이지로 가져왔습니다.", ...warnings],
    };
  });
  async function prepareFolderFile(plan, entry, column) {
    if (await sheetFileDigest(plan.root,entry.file) !== entry.checksum) throw Error("원본 파일이 변경되었습니다. 폴더를 다시 선택하세요.");
    const { workbook } = await importSpreadsheet(entry.file);
    if (!entry.tracked) return { workbook, baseline:workbook, conflicts:[] };
    const note = await plan.store.readNote(entry.tracked.id);
    const current = note && decodeWorkbook(note.body);
    if (!current) throw Error("연결된 시트 페이지를 찾을 수 없습니다.");
    return { ...mergeSheetFolderWorkbook(await plan.registry.baseline(entry.name),current,workbook,column), note };
  }
  register("sheet:folder-check", async (id,key) => {
    const plan = sheetFolderPlan;
    if (!plan || plan.id !== id || plan.store !== mustVault() || plan.busy) throw Error("가져올 폴더를 다시 선택하세요.");
    if (typeof key !== "string" || !/^[A-Z]{0,2}$/i.test(key)) throw Error("고유 키 열을 A, B, AA 형식으로 입력하세요.");
    const column = key ? [...key.toUpperCase()].reduce((n,c) => 26*n+c.charCodeAt(0)-64,0)-1 : undefined;
    if (column !== undefined && column >= 256) throw Error("IV 이내의 열 주소를 입력하세요.");
    plan.busy = true;
    try {
      const checks = [];
      for (const entry of plan.entries) {
        try {
          const result = await prepareFolderFile(plan,entry,column);
          checks.push({ name:entry.name, revision:result.note?.revision, count:result.conflicts.length, conflicts:result.conflicts.slice(0,10) });
        } catch (cause) { checks.push({name:entry.name,error:cause.message,count:0,conflicts:[]}); }
      }
      plan.checks = checks;
      plan.column = column;
      return checks;
    } finally { plan.busy = false; }
  });
  register("sheet:folder-apply", async (id,mode) => {
    const plan = sheetFolderPlan;
    if (!plan || plan.id !== id || plan.store !== mustVault() || plan.busy) return null;
    if (mode === "cancel") { sheetFolderPlan = undefined; return null; }
    if (!["clean", "local"].includes(mode) || !plan.checks) throw Error("변경 검토를 먼저 실행하세요.");
    plan.busy = true;
    const messages = [...plan.warnings];
    let note;
    let saved = 0;
    try {
      for (const entry of plan.entries) {
        const check = plan.checks.find(item => item.name === entry.name);
        if (!check || check.error || (check.count && mode === "clean")) { messages.push(entry.name + " · 검토 필요"); continue; }
        try {
          const result = await prepareFolderFile(plan,entry,plan.column);
          if (result.note?.revision !== check.revision || result.conflicts.length !== check.count) throw Error("검토 이후 내용이 변경되었습니다.");
          const title = path.basename(entry.file,path.extname(entry.file));
          const nextBody = result.note && replaceWorkbook(result.note.body,result.workbook);
          const current = result.note ? nextBody === result.note.body ? result.note :
            await plan.store.save({ id:result.note.id, revision:result.note.revision, body:nextBody }) :
            await plan.store.create(title,withParent(await plan.folder(path.dirname(entry.file)),"# " + title + "\n\n" + encodeWorkbook(result.workbook) + "\n"));
          await plan.registry.record(entry.name,current,entry.checksum,result.baseline);
          note ??= current;
          saved++;
        } catch (cause) { messages.push(entry.name + " · " + cause.message); }
      }
      sheetFolderPlan = undefined;
      return { note, saved, messages };
    } finally { plan.busy = false; }
  });
  async function importSheetFiles(store, paths, parent, interactive = true) {
    const sheets = [],
      warnings = [];
    for (const file of paths) {
      try {
        const data = await importSpreadsheet(file);
        sheets.push(...data.workbook.sheets);
        warnings.push(...data.warnings);
      } catch (error) {
        if (!interactive) throw error;
        const answer = await showMessageBox({
          type: "info",
          message: localize("{0} 파일을 직접 읽을 수 없습니다.", path.basename(file)),
          detail:
            error.message +
            "\n" + localize("권한·암호·DRM은 우회하지 않습니다. 로컬 앱에서 인증 후 허용되는 CSV/탭 구분 UTF-8 TXT로 내보내고 다시 가져오세요."),
          buttons: [
            "취소",
            "로컬 Excel / 기본 앱으로 열기",
            "원본만 노트에 첨부",
            ...(process.platform === "win32"
              ? ["Excel에서 읽기 전용으로 가져오기"]
              : []),
          ],
          defaultId: 0,
          cancelId: 0,
        });
        if (answer.response === 3) {
          const data = await importWithExcel(file);
          sheets.push(...data.workbook.sheets);
          warnings.push(...data.warnings);
          continue;
        }
        if (answer.response === 1) {
          const failure = await shell.openPath(file);
          if (failure) throw Error(failure);
        }
        if (answer.response === 2) {
          const attachment = await store.addAttachment(file);
          return {
            note: await store.create(
              path.basename(file),
              withParent(
                parent,
                "# " +
                  path.basename(file) +
                  "\n\n[원본 파일](" +
                  attachment.path +
                  ")\n",
              ),
            ),
            warnings: ["원본 파일을 첨부했습니다. 표 변환은 하지 않았습니다."],
          };
        }
        return null;
      }
    }
    const title = path.basename(paths[0], path.extname(paths[0]));
    const note = await store.create(
      title,
      withParent(
        parent,
        "# " + title + "\n\n" + encodeWorkbook({ version: 1, sheets }) + "\n",
      ),
    );
    return { note, warnings: [...new Set(warnings)] };
  }
  register("asset:open", async (relative) => {
    const store = mustVault();
    await store.readAttachment(relative);
    if (orgVault) {
      const result = await showSaveDialog({
        title: "첨부파일 저장 후 열기",
        defaultPath: path.basename(relative),
      });
      if (result.canceled || !result.filePath) return;
      const asset = await store.readAttachment(relative);
      await writeFile(result.filePath, Buffer.from(asset.data, "base64"));
      const failure = await shell.openPath(result.filePath);
      if (failure) throw Error(failure);
      return;
    }
    const failure = await shell.openPath(path.join(store.root, relative));
    if (failure) throw Error(failure);
  });
  let pendingMarkdownFolder;
  register("note:folder-preview", async () => {
    const store = mustVault();
    const selected = await showOpenDialog({ title:"Markdown 폴더 가져오기", properties:["openDirectory"] });
    if (selected.canceled || !selected.filePaths[0]) return null;
    const plan = await markdownFolderPreview(selected.filePaths[0]);
    pendingMarkdownFolder = { id:randomUUID(), plan, store };
    return { id:pendingMarkdownFolder.id, ...plan.report };
  });
  register("note:folder-import", async (id, apply) => {
    const pending = pendingMarkdownFolder;
    if (!pending || pending.id !== id || pending.store !== mustVault() || pending.busy) return null;
    if (apply !== true) { pendingMarkdownFolder = undefined; return null; }
    pending.busy = true;
    try {
      const notes = await importMarkdownFolder(pending.plan, pending.store);
      if (pendingMarkdownFolder === pending) pendingMarkdownFolder = undefined;
      return notes;
    } finally { pending.busy = false; }
  });
  register("note:import", async () => {
    const store = mustVault();
    const result = await showOpenDialog({
      properties: ["openFile", "multiSelections"],
      filters: [{ name: "Markdown / HTML", extensions: ["md", "html", "htm"] }],
    });
    if (result.canceled) return [];
    const imported = [];
    for (const file of result.filePaths) {
      const raw = await readFile(file, "utf8");
      let body = raw.replace(/^<!-- xdocs:id=[a-f0-9-]{36} -->\r?\n/i, "");
      if (/\.html?$/i.test(file))
        body = new TurndownService({
          headingStyle: "atx",
          codeBlockStyle: "fenced",
        }).turndown(
          sanitizeHtml(raw, {
            allowedTags: sanitizeHtml.defaults.allowedTags,
            allowedAttributes: { a: ["href"] },
            allowedSchemes: ["https", "http", "mailto"],
          }),
        );
      imported.push(
        await store.create(path.basename(file, path.extname(file)), body),
      );
    }
    return imported;
  });
  register("note:export", async ({ id, format }) => {
    if (!["md", "html", "pdf"].includes(format))
      throw new Error("지원하지 않는 내보내기 형식입니다.");
    const note = await mustVault().readNote(id);
    if (!note) throw new Error("노트를 찾을 수 없습니다.");
    const result = await showSaveDialog({
      defaultPath: note.title.replace(/[<>:"/\\|?*]/g, "-") + "." + format,
      filters: [{ name: format.toUpperCase(), extensions: [format] }],
    });
    if (result.canceled) return false;
    if (format === "md") await writeFile(result.filePath, note.body);
    else if (format === "html")
      await writeFile(result.filePath, exportHtml(note));
    else {
      const print = new BrowserWindow({
        show: false,
        webPreferences: {
          sandbox: true,
          contextIsolation: true,
          nodeIntegration: false,
          javascript: false,
        },
      });
      try {
        await print.loadURL(
          "data:text/html;charset=utf-8," +
            encodeURIComponent(exportHtml(note)),
        );
        const pdf = await print.webContents.printToPDF({
          printBackground: true,
          pageSize: "A4",
        });
        await writeFile(result.filePath, pdf);
      } finally {
        print.destroy();
      }
    }
    return true;
  });
  window.on("close", (event) => {
    if (!closeAllowed) {
      event.preventDefault();
      window.webContents.send("app:close-request");
    }
  });
  ipcMain.on("app:close-confirmed", (event) => {
    if (event.sender === window.webContents) {
      closeAllowed = true;
      window.close();
    }
  });
  await window.loadURL(pageURL);
});
app.on("window-all-closed", async () => {
  clearTimeout(refreshTimer);
  clearInterval(syncTimer);
  await orgVault?.close();
  await watcher?.close();
  await vault?.close();
  app.quit();
});
