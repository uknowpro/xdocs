type AnalyzerDigest = {file:string;bytes:number;sha256:string};
export type AnalyzerIntegrity = {format:number;platform:string;arch:string;tools:{
  name:string;version:string;source:string;archiveSha256:string;executable:AnalyzerDigest;notices:AnalyzerDigest[];
  executableMatches:boolean;noticesMatch:boolean;
}[]};
export type AnalyzerOverlayReport = {title:string;before:string;after:string;beforeCount:number;afterCount:number;
  notes:string[];changes:{id:string;name:string;state:string;fields:string[]}[]};
export interface Note {
  pageKind?: string;
  sheet?: boolean | 0 | 1;
  canvas?: boolean | 0 | 1;
  unloaded?: boolean;
  links?: string[];
  tags?: string[];
  role?: "owner" | "editor" | "reader";
  id: string;
  title: string;
  body: string;
  path: string;
  revision: string;
}
export interface Workspace {
  kind?: "local" | "server";
  role?: "owner" | "editor" | "reader";
  pending?: number;
  root: string;
  name: string;
  notes: Note[];
}
export interface HistoryEntry {
  title: string;
  body: string;
  path: string;
  savedAt: string;
  revision: string;
}
export interface TrashEntry extends Note {
  token: string;
  deletedAt: string;
}
export interface Attachment {
  path: string;
  name: string;
  kind: "pdf" | "image" | "file";
}
export interface OrganizationInfo {
  id: string;
  name: string;
  role: "owner" | "editor" | "reader";
}
export interface OrganizationConflict {
  id: string;
  title: string;
  body: string;
  server: { body?:string;version?:number;deleted?:boolean };
}
export interface UpdateState {
  recovery?:{outcome:"installed"|"previous"|"different";from:string;target:string;current:string;at:string};
  status: string;
  version: string;
  message: string;
}
export interface CollaborationPacket {
  participants?: {
    id: string;
    label: string;
    client?: string;
    block?: string;
    offset?: number;
  }[];
  id: string;
  generation: string;
  state: string;
  pending?: boolean;
  error?: string;
}
export type ModelProfile = {
  name: string;
  endpoint: string;
  model: string;
  hasKey: boolean;
};
type ModelProfileInput = {
  name: string;
  endpoint: string;
  model: string;
  key: string;
  remember: boolean;
};

export type LocalToolHistory={tools:{id:string;label:string;availability:string}[];records:{tool:string;at:string;status:string}[]};
export type BackupScheduleState={interval:"off"|"daily"|"weekly";destination:string;error?:string;
  last?:{id:string;folder:string;at:string;count:number;stored:number;reused:number}};
export type BackupIndex={handle:string;snapshots:{id:string;at:string;count:number;pages:string[]}[]};
export interface NoteAPI {
  backupStatus?():Promise<BackupScheduleState>;
  backupSchedule?(interval:BackupScheduleState["interval"],pick:boolean):Promise<BackupScheduleState|null>;
  backupRun?():Promise<BackupScheduleState>;
  backupList?():Promise<BackupIndex|null>;
  backupPartial?(request:{handle:string;id:string;pages:string[]}):Promise<{folder:string;count:number}|null>;
  xcodeLocalTools?():Promise<LocalToolHistory>;
  setAppLanguage?(language: import("./locale").AppLanguage): Promise<void>;
  setWindowTitleBar?(color: string, symbolColor: string): Promise<void>;
  analyzerSource?(source: {session:string; file:string}): Promise<string>;
  analyzerIntegrity?():Promise<AnalyzerIntegrity>;
  analyzerNotices?(): Promise<{ name: string; text: string }[]>;
  analyzeDirectory?(request: { mode:string;from:string;to:string;namespace:string;release:string;customValues:boolean;include?:string;exclude?:string }):Promise<unknown>;
  analyzeOverlay?(before:string,after:string):Promise<AnalyzerOverlayReport|null>;
  openOfficeLocal?():Promise<boolean>;
  localDocumentInput?(data:{name:string;bytes:Uint8Array;mode:"pages"|"ocr";first:number;last:number;language:string}):Promise<import("./xcode-session").InputFile>;
  xcodeAttachment?(data:{name:string;bytes:Uint8Array}):Promise<Attachment>;
  restoreBackupCopy?():Promise<{folder:string;count:number}|null>;
  backupWorkspace?():Promise<{folder:string;count:number}|null>;
  xcodeAppend?(data:{scope:string;page:string;turn:unknown}):Promise<Note>;
  xcodeSkills?():Promise<(import("./xcode-session").SkillSnapshot & {scope:string})[]>;
  xcodeAuthorize?(endpoint:string):Promise<boolean>;
  saveXcodeProfile?(data: ModelProfileInput): Promise<ModelProfile[]>;
  xcodeChat?(request:{id:string;profile:string;endpoint:string;model:string;key:string;effort?:string;messages:unknown[]}):Promise<string>;
  xcodeCancel?(id:string):Promise<void>;
  onXcodeDelta?(callback:(chunk:{id:string;token:string})=>void):()=>void;
  saveOfficeBatch?(files:{filename:string;bytes:Uint8Array}[]):Promise<{savedAt:string;files:string[]}|null>;
  saveOfficeCopy?(data:{filename:string;bytes:Uint8Array}):Promise<{filename:string;savedAt:string}|null>;
  chooseWordForm?(path:string):Promise<{name:string;bytes:Uint8Array}|null>;
  renderWordTemplate?(bytes:Uint8Array, context:unknown):Promise<Uint8Array|null>;
  wordHelper?():Promise<boolean>;
  wordCapture?():Promise<{handle:string;name:string;text:string}|null>;
  wordPropose?(handle:string,text:string):Promise<void>;
  builderProfiles?(): Promise<ModelProfile[]>;
  saveBuilderProfile?(data: ModelProfileInput): Promise<ModelProfile[]>;
  builderResources?(request: {
    endpoint: string;
    uri?: string;
    key?: string;
    listTools?: boolean;
    tool?: string;
    args?: Record<string, unknown>;
  }): Promise<{
    tools?: {
      name: string;
      description?: string;
      schema: Record<string, unknown>;
    }[];
    resources?: { uri: string; name: string }[];
    text?: string;
  }>;
  builderModel?(request: {
    endpoint: string;
    model: string;
    key: string;
    prompt: string;
    profile?: string;
  }): Promise<string>;
  exportWorkflow?(kind: string, source: string): Promise<boolean>;
  importArchitecture?(
    project?: boolean,
  ): Promise<import("./ArchitectureDocument").ArchitectureModel | null>;
  checkTerraform?(model:import("./ArchitectureDocument").ArchitectureModel):Promise<{tool:string;valid:boolean;diagnostics:{message:string;address:string;file:string;line:number}[]}|null>;
  exportArchitecture?(
    model: import("./ArchitectureDocument").ArchitectureModel,
    format: string,
    ids: string[],
  ): Promise<boolean>;
  exportTerraformPatch?(model: import("./ArchitectureDocument").ArchitectureModel, baseline: import("./ArchitectureDocument").ArchitectureModel, names: string[]): Promise<boolean>;
  readNote?(id: string): Promise<Note>;
  documentPermissions?(
    id: string,
    principal?: string,
    readOnly?: boolean,
  ): Promise<{ principal: string; role: string; read_only: boolean }[]>;
  importInfrastructure?(): Promise<
    import("./InfrastructureDocument").InfrastructureSnapshot | null
  >;
  retrySheetFile?(id: string): Promise<{ note: Note; warnings: string[] } | null>;
  importSheetDirectory?(): Promise<{ note?: Note; warnings: string[]; failed: {id:string; name:string; reason:string}[]; folderReview?: import("./SheetFolderReview").FolderReview } | null>;
  checkSheetFolder?(id: string, key: string): Promise<import("./SheetFolderReview").FolderCheck[]>;
  applySheetFolder?(id: string, mode: "cancel" | "clean" | "local"): Promise<{ note?: Note; saved:number; messages:string[] } | null>;
  importSpreadsheet?(): Promise<{ note: Note; warnings: string[] } | { preview: import("./SheetImportPreview").SheetImport } | null>;
  exportSpreadsheet?(workbook: import("./SheetTable").SheetBook): Promise<boolean>;
  previewMarkdownFolder?(): Promise<import("./MarkdownFolderPreview").MarkdownFolderImport | null>;
  finishMarkdownFolder?(id: string, apply: boolean): Promise<Note[] | null>;
  previewSpreadsheet?(id: string, options: { encoding: string; delimiter: string; header: boolean }): Promise<{ rows: string[][]; count: number }>;
  finishSpreadsheetPreview?(id: string, action: "save" | "discard" | "fallback"): Promise<{ note: Note; warnings: string[] } | null>;
  openAttachment?(relative: string): Promise<void>;
  collaborationStart?(id: string): Promise<CollaborationPacket>;
  collaborationUpdate?(
    packet: CollaborationPacket,
  ): Promise<{ saved: boolean }>;
  collaborationSync?(
    id: string,
    presence?: { client: string; block: string; offset: number },
  ): Promise<CollaborationPacket>;
  collaborationCopy?(id: string): Promise<Note>;
  updateStatus?(): Promise<UpdateState>;
  checkUpdate?(): Promise<UpdateState>;
  downloadUpdate?(): Promise<UpdateState>;
  dismissUpdateRecovery?():Promise<UpdateState>;
  installUpdate?(): Promise<void>;
  onUpdate?(callback: (state: UpdateState) => void): () => void;
  organizationLogin?(server: string): Promise<OrganizationInfo[]>;
  organizationOpen?(id: string): Promise<Workspace>;
  organizationConflicts?(): Promise<OrganizationConflict[]>;
  organizationRetryConflict?(id:string,version:number):Promise<Workspace>;
  organizationResolve?(
    id: string,
    choice: "server" | "copy",
  ): Promise<Workspace>;
  organizationLogout?(): Promise<Workspace | null>;
  history?(id: string): Promise<HistoryEntry[]>;
  restoreHistory?(data: {
    id: string;
    revision: string;
    historyRevision: string;
  }): Promise<Note>;
  listTrash?(): Promise<TrashEntry[]>;
  purgeTrash?(tokens:string[]):Promise<void>;
  restoreTrash?(token: string): Promise<Note>;
  addAttachment?(): Promise<Attachment | null>;
  readAttachment?(relative: string): Promise<{ mime: string; data: string }>;
  onChanged?(callback: (workspace: Workspace) => void): () => void;
  onWatchError?(callback: (message: string) => void): () => void;
  open(): Promise<Workspace | null>;
  load(): Promise<Workspace | null>;
  refresh(): Promise<Workspace>;
  create(title: string, body?: string, directory?:string): Promise<Note>;
  save(data: Pick<Note, "id" | "body" | "revision">): Promise<Note>;
  trashPages?(items:Pick<Note,"id"|"revision">[]):Promise<void>;
  trash(data: Pick<Note, "id" | "revision">): Promise<void>;
  search(query: string): Promise<Note[]>;
  export(data: { id: string; format: "md" | "html" | "pdf" }): Promise<boolean>;
  importMarkdown(): Promise<Note[]>;
  onClose?(callback: () => void): () => void;
  confirmClose?(): void;
}
declare global {
  interface Window {
    xdocs?: NoteAPI;
  }
}
