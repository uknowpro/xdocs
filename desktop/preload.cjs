const { contextBridge, ipcRenderer } = require("electron");
contextBridge.exposeInMainWorld("xdocs", {
  setAppLanguage: (language) => ipcRenderer.invoke("appearance:language", language),
  ...(process.platform === "win32" ? {
    setWindowTitleBar: (color, symbolColor) =>
      ipcRenderer.invoke("appearance:title-bar", color, symbolColor),
  } : {}),
  updateStatus: () => ipcRenderer.invoke("update:status"),
  checkUpdate: () => ipcRenderer.invoke("update:check"),
  downloadUpdate: () => ipcRenderer.invoke("update:download"),
  dismissUpdateRecovery:()=>ipcRenderer.invoke("update:clear-recovery"),
  installUpdate: () => ipcRenderer.invoke("update:install"),
  onUpdate: (callback) => {
    const listener = (_event, state) => callback(state);
    ipcRenderer.on("update:status", listener);
    return () => ipcRenderer.removeListener("update:status", listener);
  },
  collaborationStart: (id) => ipcRenderer.invoke("collab:start", id),
  collaborationUpdate: (packet) => ipcRenderer.invoke("collab:update", packet),
  collaborationSync: (id, presence) =>
    ipcRenderer.invoke("collab:sync", id, presence),
  collaborationCopy: (id) => ipcRenderer.invoke("collab:copy", id),
  restoreBackupCopy:()=>ipcRenderer.invoke("vault:restore-copy"),
  backupStatus:()=>ipcRenderer.invoke("vault:backup-status"),
  backupSchedule:(interval,pick)=>ipcRenderer.invoke("vault:backup-schedule",interval,pick),
  backupRun:()=>ipcRenderer.invoke("vault:backup-run"),
  backupList:()=>ipcRenderer.invoke("vault:backup-list"),
  backupPartial:data=>ipcRenderer.invoke("vault:backup-partial",data),
  backupWorkspace:()=>ipcRenderer.invoke("vault:backup"),
  organizationLogin: (server) => ipcRenderer.invoke("org:login", server),
  organizationOpen: (id) => ipcRenderer.invoke("org:open", id),
  organizationConflicts: () => ipcRenderer.invoke("org:conflicts"),
  organizationRetryConflict:(id,version)=>ipcRenderer.invoke("org:retry-conflict",id,version),
  organizationResolve: (id, choice) =>
    ipcRenderer.invoke("org:resolve", id, choice),
  organizationLogout: () => ipcRenderer.invoke("org:logout"),
  open: () => ipcRenderer.invoke("vault:open"),
  load: () => ipcRenderer.invoke("vault:load"),
  refresh: () => ipcRenderer.invoke("vault:refresh"),
  create: (title, body, directory) => ipcRenderer.invoke("note:create", title, body, directory),
  save: (data) => ipcRenderer.invoke("note:save", data),
  trashPages: (items) => ipcRenderer.invoke("vault:trash-pages",items),
  trash: (data) => ipcRenderer.invoke("note:trash", data),
  readNote: (id) => ipcRenderer.invoke("note:read", id),
  search: (query) => ipcRenderer.invoke("note:search", query),
  export: (data) => ipcRenderer.invoke("note:export", data),
  importArchitecture: (project = false) =>
    ipcRenderer.invoke("architecture:import", project),
  exportWorkflow: (kind, source) =>
    ipcRenderer.invoke("workflow:export", { kind, source }),
  checkTerraform: model => ipcRenderer.invoke("architecture:validate",model),
  exportArchitecture: (model, format, ids) =>
    ipcRenderer.invoke("architecture:export", { model, format, ids }),
  exportTerraformPatch: (model, baseline, names) => ipcRenderer.invoke("architecture:patch", model, baseline, names),
  analyzerSource: (source) => ipcRenderer.invoke("analyzer:source", source),
  analyzerIntegrity: () => ipcRenderer.invoke("analyzer:integrity"),
  analyzerNotices: () => ipcRenderer.invoke("analyzer:notices"),
  analyzeDirectory: request => ipcRenderer.invoke("analyzer:directory",request),
  analyzeOverlay: (before,after) => ipcRenderer.invoke("analyzer:overlay",before,after),
  importInfrastructure: () => ipcRenderer.invoke("infra:import"),
  retrySheetFile: id => ipcRenderer.invoke("sheet:retry", id),
  importSheetDirectory: () => ipcRenderer.invoke("sheet:directory"),
  builderResources:request=>ipcRenderer.invoke("builder:resources",request),
  localDocumentInput:data=>ipcRenderer.invoke("xcode:document-input",data),
  openOfficeLocal:()=>ipcRenderer.invoke("office:open-local"),
  saveOfficeBatch:files=>ipcRenderer.invoke("office:save-batch",files),
  xcodeAttachment:data=>ipcRenderer.invoke("xcode:attachment",data),
  chooseWordForm: path => ipcRenderer.invoke("word:choose-form",path),
  renderWordTemplate:(bytes,context)=>ipcRenderer.invoke("word:render-template",bytes,context),
  wordHelper:()=>ipcRenderer.invoke("word:helper"),
  wordCapture:()=>ipcRenderer.invoke("word:capture"),
  wordPropose:(handle,text)=>ipcRenderer.invoke("word:propose",handle,text),
  xcodeAppend:data=>ipcRenderer.invoke("xcode:append",data),
  xcodeLocalTools:()=>ipcRenderer.invoke("xcode:local-tools"),
  xcodeSkills:()=>ipcRenderer.invoke("xcode:skills"),
  xcodeAuthorize:endpoint=>ipcRenderer.invoke("xcode:authorize",endpoint),
  saveXcodeProfile:data=>ipcRenderer.invoke("xcode:profile-save",data),
  xcodeChat:request=>ipcRenderer.invoke("xcode:chat",request),
  xcodeCancel:id=>ipcRenderer.invoke("xcode:cancel",id),
  onXcodeDelta:callback=>{
    const listener=(_event,chunk)=>callback(chunk);
    ipcRenderer.on("xcode:delta",listener);
    return ()=>ipcRenderer.removeListener("xcode:delta",listener);
  },
  builderProfiles:()=>ipcRenderer.invoke("builder:profiles"),
  saveBuilderProfile:data=>ipcRenderer.invoke("builder:profile-save",data),
  builderModel: request => ipcRenderer.invoke("builder:model",request),
  importSpreadsheet: () => ipcRenderer.invoke("sheet:import"),
  checkSheetFolder: (id, key) => ipcRenderer.invoke("sheet:folder-check", id, key),
  applySheetFolder: (id, mode) => ipcRenderer.invoke("sheet:folder-apply", id, mode),
  previewMarkdownFolder: () => ipcRenderer.invoke("note:folder-preview"),
  finishMarkdownFolder: (id, apply) => ipcRenderer.invoke("note:folder-import", id, apply),
  exportSpreadsheet: workbook => ipcRenderer.invoke("sheet:export", workbook),
  previewSpreadsheet: (id, options) => ipcRenderer.invoke("sheet:preview", id, options),
  finishSpreadsheetPreview: (id, save) => ipcRenderer.invoke("sheet:preview-finish", id, save),
  openAttachment: (relative) => ipcRenderer.invoke("asset:open", relative),
  importMarkdown: () => ipcRenderer.invoke("note:import"),
  documentPermissions: (id, principal, readOnly) =>
    ipcRenderer.invoke("note:permissions", id, principal, readOnly),
  saveOfficeCopy: (data) => ipcRenderer.invoke("office:save-copy", data),
  history: (id) => ipcRenderer.invoke("note:history", id),
  restoreHistory: (data) => ipcRenderer.invoke("note:restore-history", data),
  purgeTrash: (tokens) => ipcRenderer.invoke("vault:purge-trash", tokens),
  listTrash: () => ipcRenderer.invoke("vault:trash"),
  restoreTrash: (token) => ipcRenderer.invoke("vault:restore", token),
  addAttachment: () => ipcRenderer.invoke("asset:add"),
  readAttachment: (relative) => ipcRenderer.invoke("asset:read", relative),
  onChanged: (callback) => {
    const listener = (_event, snapshot) => callback(snapshot);
    ipcRenderer.on("vault:changed", listener);
    return () => ipcRenderer.removeListener("vault:changed", listener);
  },
  onWatchError: (callback) => {
    const listener = (_event, message) => callback(message);
    ipcRenderer.on("vault:watch-error", listener);
    return () => ipcRenderer.removeListener("vault:watch-error", listener);
  },
  onClose: (callback) => {
    const listener = () => callback();
    ipcRenderer.on("app:close-request", listener);
    return () => ipcRenderer.removeListener("app:close-request", listener);
  },
  confirmClose: () => ipcRenderer.send("app:close-confirmed"),
});
