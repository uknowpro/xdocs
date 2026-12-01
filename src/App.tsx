import { setLanguage, translate, useLanguage } from "./locale";
import BackupSettings from "./BackupSettings";
import type {GraphJump} from "./GraphEvidence";
import { searchPageTargets, type SearchMatch } from "./workspace-search-targets";
import {useOrganizer,WorkspacePointers,WorkspaceViews} from "./workspace-organizer";
import { lastAnswer } from "./xcode-harness";
import XcodeDefaults, { readXcodeDefaults } from "./XcodeDefaults";
import WorkspaceReviewSearch from "./WorkspaceReviewSearch";
import { pageKind } from "../shared/page-kind.mjs";
import {sessionStatus,sessionRun,leaveWorkspace,stopWorkspaceRuns,useSessionActivity} from "./xcode-run";
import Xcode from "./Xcode";
import {indexExistingApplications,readApplicationLinks,readNoteApplication,type NoteApplication,type NoteApplicationLink} from "./xcode-checkpoint";
import {coordinates,workbook as readWorkbook,architecture as readArchitecture,type WorkspaceOrigin} from "./workspace-input";
import {decode as decodeXcode, fresh as freshXcode, pack as packXcode, replaceSession} from "./xcode-session";
import { LicensePage } from "./LicensePage";
import Analyzer from "./Analyzer";
import { clearPageRecovery, readPageRecovery, recoveryKey, writePageRecovery, type PageDraft } from "./page-recovery";
import {readAnalyzerSettings,writeAnalyzerSettings,analyzerMarker} from "../shared/analyzer.mjs";
import Builder from "./Builder";
import {
  publishedHarness,
  newBuilder,
  encodeBuilder,
  decodeBuilder,
  replaceBuilder,
} from "../shared/builder.mjs";
import { version as appVersion } from "../package.json";
import {useReadingPosition} from "./useReadingPosition";
import PageTree, { type PageKind } from "./PageTree";
import {
  folderBody,
  isFolderPage,
  parentHeader,
  withParent,
} from "../shared/page-parent.mjs";
import { isCanvas } from "./canvasPreview";
import { WorkflowCanvas, blankFlow } from "./WorkflowCanvas";
import {
  templates,
  encodeWorkflow,
  decodeWorkflow,
  replaceWorkflow,
} from "../shared/workflows.mjs";
import ArchitectureDocument, {
  ArchitectureStart,
  type ArchitectureModel,
} from "./ArchitectureDocument";
import {
  decodeArchitecture,
  encodeArchitecture,
  replaceArchitecture,
} from "../shared/architecture.mjs";
import DocumentPermissions from "./DocumentPermissions";
import InfrastructureDocument, {
  InfrastructureStart,
  type InfrastructureSnapshot,
} from "./InfrastructureDocument";
import {
  decodeInfrastructure,
  encodeInfrastructure,
  replaceInfrastructure,
} from "../shared/infrastructure.mjs";
import SheetTable from "./SheetTable";
import SheetImportPreview, { type SheetImport } from "./SheetImportPreview";
import MarkdownFolderPreview, { type MarkdownFolderImport } from "./MarkdownFolderPreview";
import SheetFolderReview, { type FolderReview } from "./SheetFolderReview";
import { PanelResize, usePanelWidth } from "./PanelResize";
import {
  decodeWorkbook,
  encodeWorkbook,
  replaceWorkbook,
} from "../shared/tabular.mjs";
import OrganizationPanel from "./OrganizationPanel";

import VaultTools from "./VaultTools";
import Attachments from "./Attachments";
import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  FileStack,
  Workflow,
  Blocks,
  AlignLeft,
  ArrowDownToLine,
  ArrowUpRight,
  BookOpen,
  Check,
  ChevronDown,
  ChevronRight,
  FileText,
  FolderOpen,
  HardDrive,
  List,
  Loader2,
  Moon,
  Network,
  Waypoints,
  ScanSearch,
  ChevronsLeft,
  ChevronsRight,
  Plus,
  RefreshCw,
  Search,
  Settings2,
  Sun,
  Star,
  Trash2,
  Upload,
  X,
  Bold,
  Heading2,
  ListTodo,
  Link2,
  Code2,
  Monitor,
  Pencil,
  Eye,
  Copy,
  Building2,
} from "lucide-react";
import { api, isDesktop } from "./api";
import type { Note, Workspace, UpdateState } from "./types";
import { linksIn, resolveLink } from "./model";
import Markdown from "./Markdown";
import Graph from "./Graph";

const BlockEditor = lazy(() => import("./BlockEditor"));
const CollaborationEditor = lazy(() => import("./CollaborationEditor"));
type Theme = "light" | "gray" | "dark" | "system";
const settingsSections = [["general", "일반"], ["workspace", "워크스페이스"], ["xcode", "xcode 기본 연결"],
  ["organization", "조직 연결"], ["about", "앱 정보"]] as const;
type SettingsSection = typeof settingsSections[number][0];
const settingEntries: { section: SettingsSection; label: string; keywords: string; target: string; desktop?: boolean }[] = [
  { section: "general", label: "앱 언어", keywords: "언어 한국어 영어 language Korean English", target: "settings-language" },
  { section: "general", label: "화면 테마", keywords: "색상 다크 화이트 그레이 theme", target: "settings-theme" },
  { section: "general", label: "화면 밀도", keywords: "컴팩트 간격 sidebar compact density", target: "settings-density" },
  { section: "workspace", label: "워크스페이스 폴더", keywords: "보관함 경로 로컬 workspace directory", target: "settings-vault" },
  { section: "workspace", label: "백업 및 복원", keywords: "보관함 backup restore", target: "settings-backup", desktop: true },
  { section: "workspace", label: "Markdown / HTML 가져오기", keywords: "노트 가져오기 import", target: "settings-import" },
  { section: "xcode", label: "xcode 기본 API 주소", keywords: "모델 endpoint api url 서버 주소", target: "settings-model-endpoint" },
  { section: "xcode", label: "xcode 기본 모델명", keywords: "모델 id model deepseek", target: "settings-model-name" },
  { section: "xcode", label: "xcode 기본 API 토큰", keywords: "모델 api token 인증 키 secret", target: "settings-model-token" },
  { section: "organization", label: "조직 연결", keywords: "sso 로그인 회사 서버 organization", target: "settings-organization" },
  { section: "about", label: "앱 업데이트", keywords: "갱신 최신 버전 update release", target: "settings-update", desktop: true },
  { section: "about", label: "라이선스 정보", keywords: "저작권 license", target: "license-button" },
];
export default function App() {
  const language = useLanguage();
  useLayoutEffect(() => {
    document.documentElement.lang = language;
    document.title = translate("xdocs — 생각을 연결하는 공간");
    void api.setAppLanguage?.(language).catch(error => console.warn("Could not update the native dialog language", error));
  }, [language]);
  const [workspace, setWorkspace] = useState<Workspace | null>(null);
  const workspaceRoot = useRef(workspace?.root);
  workspaceRoot.current = workspace?.root;
  const [active, setActive] = useState("");
  const mainPane = useRef<HTMLElement>(null);
  useLayoutEffect(() => { mainPane.current?.scrollTo(0, 0); }, [active]);
  const [body, setBody] = useState("");
  const [view, setView] = useState<"note" | "graph">("note");
  const [edit, setEdit] = useState(false);
  const [preferredEditor, setEditorMode] = useState<"source" | "blocks">("blocks");
  const requiresSource = /^---\s*$|<(?!br[ \t]*\/?>)\/?[a-z]|!\[|^\[\^/im.test(body);
  const editorMode = requiresSource ? "source" : preferredEditor;
  const [catalogFocus,setCatalogFocus] = useState<{id:string;template:string}>();
  const [architectureStart, setArchitectureStart] = useState(false);
  const [infrastructureStart, setInfrastructureStart] = useState(false);
  const [permissions, setPermissions] = useState(false);
  const [recovery, setRecovery] = useState<"history" | "trash" | null>(null);
  const titleBar = useRef<HTMLElement>(null);
  const [theme, setTheme] = useState<Theme>(
    () => (localStorage.getItem("xdocs.theme") as Theme) || "light",
  );
  const [updateState, setUpdateState] = useState<UpdateState | null>(null);
  const [settings, setSettings] = useState<boolean | "license">(false);
  const [settingsSection, setSettingsSection] = useState<SettingsSection>("general");
  const [settingsQuery, setSettingsQuery] = useState("");
  const [settingTarget, setSettingTarget] = useState("");
  const sidebarWidth = usePanelWidth("xdocs.layout.sidebarWidth", "--saved-sidebar-width");
  const [density, setDensity] = useState(() => localStorage.getItem("xdocs.density") === "compact" ? "compact" : "normal");
  useEffect(() => {
    if (settings === false) {
      setSettingsSection("general");
      setSettingsQuery("");
      setSettingTarget("");
    }
  }, [settings]);
  useLayoutEffect(() => {
    if (!settingTarget || settings !== true) return;
    const field = document.getElementById(settingTarget);
    field?.scrollIntoView({ block: "nearest" });
    field?.focus({ preventScroll: true });
    setSettingTarget("");
  }, [settingsSection, settingTarget, settings]);
  const returningFromLicense = useRef(false);
  const [organizationPanel, setOrganizationPanel] = useState(false);
  const [collaborating, setCollaborating] = useState(false);
  const collaborationNote = useRef<Note | null>(null);
  const [searchOpen, setSearchOpen] = useState(false);
  const [workspaceViews,setWorkspaceViews] = useState(false);
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<Note[]>([]);
  const [blockJump,setBlockJump]=useState<{id:string;scope:string;jump:GraphJump}>();
  const [targets,setTargets]=useState<SearchMatch[]>([]);
  const [targetJump,setTargetJump]=useState<{scope:string;id:string;target:SearchMatch["target"]}>();
  const [status, setStatus] = useState<
    "saved" | "pending" | "saving" | "error"
  >("saved");
  const [error, setError] = useState("");
  const [recoverableDraft, setRecoverableDraft] = useState<PageDraft>();
  const [draftProtected, setDraftProtected] = useState(false);
  const [sheetFailures, setSheetFailures] = useState<{id:string; name:string; reason:string}[]>([]);
  const [sheetImport, setSheetImport] = useState<SheetImport>();
  const [markdownFolder, setMarkdownFolder] = useState<MarkdownFolderImport>();
  const [sheetFolderReview, setSheetFolderReview] = useState<FolderReview>();
  useEffect(() => setSheetFailures([]), [workspace?.root]);
  const [notice, setNotice] = useState("");
  const [exportOpen, setExportOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [desktopSidebar, setDesktopSidebar] = useState(
    () => localStorage.getItem("xdocs.sidebar") !== "closed",
  );
  const [compactNav, setCompactNav] = useState(
    () => matchMedia("(max-width: 600px)").matches,
  );
  const [drawer, setDrawer] = useState(false);
  const sidebar = compactNav ? drawer : desktopSidebar;
  useEffect(() => {
    const query = matchMedia("(max-width: 600px)");
    const resize = () => {
      setCompactNav(query.matches);
      setDrawer(false);
    };
    query.addEventListener("change", resize);
    return () => query.removeEventListener("change", resize);
  }, []);
  const sidebarToggle = useRef<HTMLButtonElement>(null);
  function dismissSidebarAction(event: React.MouseEvent<HTMLDivElement>) {
    if ((event.target as Element).closest("button")) event.currentTarget.hidePopover();
  }
  function toggleSidebar() {
    requestAnimationFrame(() =>
      sidebarToggle.current?.focus({ preventScroll: true }),
    );
    if (compactNav) setDrawer(!drawer);
    else {
      localStorage.setItem("xdocs.sidebar", desktopSidebar ? "closed" : "open");
      setDesktopSidebar(!desktopSidebar);
    }
  }
  const architectureName = useRef<string | undefined>(undefined);
  const architectureParent = useRef<string | undefined>(undefined);
  const current = useRef<Note | null>(null);
  const draft = useRef("");
  const ownedRecovery = useRef("");
  const saving = useRef<Promise<boolean> | null>(null);
  const closeGuard = useRef<(() => Promise<boolean>) | null>(null);
  const registerCloseGuard = useCallback(
    (guard: (() => Promise<boolean>) | null) => {
      closeGuard.current = guard;
    },
    [],
  );
  const composing = useRef(false);
  const textarea = useRef<HTMLTextAreaElement>(null);
  const [loadingNote, setLoadingNote] = useState(false);
  const [naming, setNaming] = useState<{
    parent?: string;
    existing?: Note;
    kind?: PageKind;
  } | null>(null);
  const [folderName, setFolderName] = useState("");
  useEffect(()=>{const scope=workspace?.root;return ()=>{if(scope)leaveWorkspace(scope);};},[workspace?.root]);
  useEffect(() => setNaming(null), [workspace?.root]);
  function nameFolder(parent?: string, existing?: Note) {
    setFolderName(existing?.title || "");
    setNaming({ parent, existing });
  }
  async function submitFolder() {
    const title = folderName.trim();
    if (!title || !naming || !(await flush())) return;
    const { parent, existing, kind } = naming;
    if (kind) {
      setNaming(null);
      setDrawer(false);
      await createPage(kind, parent, title);
      return;
    }
    await action(async () => {
      const full =
        existing && current.current?.id===existing.id ? current.current : existing?.unloaded && api.readNote
          ? await api.readNote(existing.id)
          : existing;
      const saved =
        existing && full
          ? await api.save({
              id: existing.id,
              revision: full.revision,
              body: /^# .+$/m.test(full.body) ? full.body.replace(/^# .+$/m, () => "# " + title) : (full.body.match(parentHeader)?.[0] || "") + "# " + title + "\n\n" + full.body.replace(parentHeader,""),
            })
          : await api.create(title, folderBody(parent, title));
      update(saved);
      if (current.current?.id === saved.id) select(saved);
      setNaming(null);
    });
  }
  const [creatingNote, setCreatingNote] = useState(false);
  const selectionVersion = useRef(0);
  const draftVersion = useRef(0);
  const loadingRef = useRef(false);
  const shared = workspace?.kind === "server";
  const sheetData = useMemo(() => {
    try {
      return decodeWorkbook(body);
    } catch {
      return null;
    }
  }, [body]);
  const xcode = useMemo(() => decodeXcode(body), [body]);
  const analyzer = /^<!-- xdocs:analyzer -->$/m.test(body);
  const builder = useMemo(() => decodeBuilder(body), [body]);
  const flow = useMemo(() => {
    try {
      return decodeWorkflow(body);
    } catch {
      return null;
    }
  }, [body]);
  const architectureData = useMemo(() => {
    try {
      return decodeArchitecture(body) as ArchitectureModel | null;
    } catch {
      return null;
    }
  }, [body]);
  const infraData = useMemo(() => {
    try {
      return decodeInfrastructure(body) as InfrastructureSnapshot | null;
    } catch {
      return null;
    }
  }, [body]);
  const readonly =
    loadingNote ||
    creatingNote ||
    workspace?.role === "reader" ||
    workspace?.notes.find((n) => n.id === active)?.role === "reader";
  const activeNote = workspace?.notes.find((n) => n.id === active);
  const [reviewSearch,setReviewSearch]=useState(false);
  const [answerJump,setAnswerJump]=useState<{scope:string;session:string;turn:number;record?:NoteApplication}>();
  const [noteLinks,setNoteLinks]=useState<{page:string;scope:string;items:NoteApplicationLink[]}>();
  useEffect(()=>{
    const scope=workspace?.root;
    if(!scope || !activeNote || pageKind(activeNote)!=="note")return;
    let live=true;
    void indexExistingApplications(scope).then(()=>readApplicationLinks(scope,active))
      .then(items=>{if(live)setNoteLinks({page:active,scope,items:items.sort((a,b)=>b.date.localeCompare(a.date))});})
      .catch(()=>{if(live)setNoteLinks(undefined);});
    return ()=>{live=false;};
  },[workspace?.root,active,activeNote?.revision]);
  const activity=useSessionActivity(workspace?.root);
  const runningPages=activity.filter(item=>item.busy);
  const notes = useMemo(() => workspace?.notes || [], [workspace]);
  const organizer=useOrganizer(workspace?.root || "",active);
  const listedSessions = activity.flatMap(item => {
    const note = notes.find(note => note.id === item.page);
    return note ? [{ ...item, title: note.title, status: sessionStatus(item) }] : [];
  });
  const sessionGroups = [
    { label: translate("실패"), entries: listedSessions.filter(item => item.status.state === "failed") },
    { label: translate("실행 중"), entries: listedSessions.filter(item => item.busy && item.status.state === "running") },
    { label: translate("대기"), entries: listedSessions.filter(item => item.status.state === "waiting") },
  ];
  const canvases = useMemo(() => notes.filter(isCanvas), [notes]);
  const outgoing = useMemo(
    () =>
      linksIn(body)
        .map((t) => resolveLink(t, notes))
        .filter((n): n is Note => Boolean(n)),
    [body, notes],
  );
  const backlinks = useMemo(
    () =>
      notes.filter(
        (n) =>
          n.id !== active &&
          (n.links || linksIn(n.body)).some(
            (t) => resolveLink(t, notes)?.id === active,
          ),
      ),
    [notes, active],
  );
  const readingKey = workspace && active && !loadingNote && !edit && view === "note" && !sheetData && !infraData && !architectureData && !flow && !builder && !analyzer && !xcode
    ? JSON.stringify([workspace.root,active]) : "";
  const reading=useReadingPosition(mainPane,readingKey,body);
  const outline=<nav className="toc" aria-label={translate("노트 목차")}>{reading.titles.length ? reading.titles.map((h,i)=>
    <button key={i} aria-current={reading.current===i?"location":undefined} onClick={e=>{
      const menu=e.currentTarget.closest("details"); if(menu)menu.open=false;
      reading.jump(i);
    }}>{h}</button>) : <span>{translate("소제목을 추가하면 표시됩니다.")}</span>}</nav>;
  const tags = [
    ...new Set([...body.matchAll(/(?:^|\s)#([^\s#]+)/g)].map((m) => m[1])),
  ].slice(0, 4);

  function select(note: Note | undefined) {
    const ticket = ++selectionVersion.current;
    if (note?.unloaded && api.readNote) {
      const same = note.id === current.current?.id;
      if (same && note.revision === current.current?.revision) return;
      const draftAtRequest = draftVersion.current;
      if (!same) {
        loadingRef.current = true;
        setLoadingNote(true);
        setActive(note.id);
        current.current = null;
        draft.current = "";
        setBody("");
      }
      void api
        .readNote(note.id)
        .then((full) => {
          if (ticket !== selectionVersion.current) return;
          if (same && draftAtRequest !== draftVersion.current) {
            setNotice(translate("외부 변경을 감지했습니다. 편집 중인 내용은 유지합니다."));
            return;
          }
          select(full);
        })
        .catch((e) => {
          if (ticket === selectionVersion.current) {
            setError(String(e));
            loadingRef.current = false;
            setLoadingNote(false);
          }
        });
      return;
    }
    loadingRef.current = false;
    setLoadingNote(false);
    current.current = note || null;
    draft.current = note?.body || "";
    setActive(note?.id || "");
    setBody((note?.body || "").replace(parentHeader, ""));
    setStatus("saved");
    setError("");
    setDraftProtected(false);
  }
  const update = useCallback((full: Note) => {
    const note = isDesktop
      ? {
          ...full,
          pageKind: pageKind(full),
          sheet: /^```xdocs-sheets\r?$/m.test(full.body),
          canvas: Boolean(isCanvas(full)),
          body: JSON.parse(JSON.stringify(full.body.slice(0, 240))),
          links: linksIn(full.body),
          tags: [...full.body.matchAll(/(?:^|\s)#([^\s#]+)/g)].map((m) => m[1]),
          unloaded: true,
        }
      : full;
    return setWorkspace((w) =>
      w
        ? {
            ...w,
            notes: w.notes.some((n) => n.id === note.id)
              ? w.notes.map((n) => (n.id === note.id ? note : n))
              : [...w.notes, note],
          }
        : w,
    );
  }, []);
  const flush = useCallback(async (): Promise<boolean> => {
    while (saving.current) {
      if (!(await saving.current)) return false;
    }
    const note = current.current;
    if (!note || draft.current === note.body) return true;
    const nextBody = draft.current;
    const savedDraftKey = workspaceRoot.current ? recoveryKey(workspaceRoot.current, note.id) : undefined;
    setStatus("saving");
    const task = (async () => {
      try {
        const saved = await api.save({
          id: note.id,
          body: nextBody,
          revision: note.revision,
        });
        current.current = saved;
        update(saved);
        setStatus(draft.current === saved.body ? "saved" : "pending");
        setError("");
        setDraftProtected(false);
        if (savedDraftKey && ownedRecovery.current === savedDraftKey) {
          await clearPageRecovery("drafts", savedDraftKey).catch(() => {});
          ownedRecovery.current = "";
        }
        return true;
      } catch (e) {
        setStatus("error");
        setError(String(e instanceof Error ? e.message : e));
        if (savedDraftKey) {
          try {
            const previous = await readPageRecovery<PageDraft>("drafts", savedDraftKey);
            if (!previous || ownedRecovery.current === savedDraftKey || previous.body === nextBody) {
              await writePageRecovery("drafts", savedDraftKey, { body: draft.current, revision: note.revision });
              ownedRecovery.current = savedDraftKey;
              setDraftProtected(true);
            }
          } catch { setDraftProtected(false); }
        }
        return false;
      }
    })();
    saving.current = task;
    const ok = await task;
    saving.current = null;
    if (ok && draft.current !== current.current?.body) return flush();
    return ok;
  }, [update]);
  useEffect(() => {
    setRecoverableDraft(undefined);
    const note = current.current;
    if (!workspace?.root || !active || loadingNote || !note || note.id !== active) return;
    const key = recoveryKey(workspace.root, active);
    let currentSelection = true;
    void readPageRecovery<PageDraft>("drafts", key).then(saved => {
      if (!currentSelection || typeof saved?.body !== "string" || draft.current !== current.current?.body) return;
      if (saved.body === current.current.body) void clearPageRecovery("drafts", key).catch(() => {});
      else setRecoverableDraft(saved);
    }).catch(() => {});
    return () => { currentSelection = false; };
  }, [workspace?.root, active, loadingNote]);
  useEffect(() => {
    api
      .load()
      .then((w) => {
        setWorkspace(w);
        select(w?.notes[0]);
      })
      .catch((e) => setError(String(e)));
  }, []);
  useEffect(() => {
    api
      .updateStatus?.()
      .then(setUpdateState)
      .catch(() => {});
    return api.onUpdate?.(setUpdateState);
  }, []);
  useEffect(
    () =>
      api.onChanged?.((w) => {
        setWorkspace(w);
        if (saving.current || loadingRef.current) return;
        const existing = current.current;
        const incoming = w.notes.find((n) => n.id === existing?.id);
        if (existing && incoming?.revision === existing.revision) return;
        if (existing && draft.current !== existing.body) {
          setNotice(translate("외부 변경을 감지했습니다. 편집 중인 내용은 유지합니다."));
          return;
        }
        select(incoming || w.notes[0]);
      }),
    [],
  );
  useEffect(() => api.onWatchError?.((message) => setError(message)), []);
  useEffect(() => {
    const media = matchMedia("(prefers-color-scheme: dark)");
    const forcedColors = matchMedia("(forced-colors: active)");
    const apply = () => {
      document.documentElement.dataset.theme =
        theme === "system" ? (media.matches ? "dark" : "light") : theme;
      if (api.setWindowTitleBar && titleBar.current) {
        const { backgroundColor, color } = getComputedStyle(titleBar.current);
        void api.setWindowTitleBar(backgroundColor, color).catch((error) =>
          console.warn("Could not update the window title bar", error),
        );
      }
    };
    apply();
    localStorage.setItem("xdocs.theme", theme);
    media.addEventListener("change", apply);
    forcedColors.addEventListener("change", apply);
    return () => {
      media.removeEventListener("change", apply);
      forcedColors.removeEventListener("change", apply);
    };
  }, [theme]);
  useEffect(() => {
    if (status !== "pending") return;
    const timer = setTimeout(() => {
      if (!composing.current) void flush();
    }, 700);
    return () => clearTimeout(timer);
  }, [body, status, flush]);
  useEffect(
    () =>
      api.onClose?.(() => {
        void (async () => {
          if (closeGuard.current && !(await closeGuard.current())) return false;
          return flush();
        })().then((ok) => {
          if (ok) api.confirmClose?.();
        });
      }),
    [flush],
  );
  useEffect(() => {
    const listener = (e: BeforeUnloadEvent) => {
      if (draft.current !== current.current?.body && current.current) {
        e.preventDefault();
      }
    };
    window.addEventListener("beforeunload", listener);
    return () => window.removeEventListener("beforeunload", listener);
  }, []);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setSearchOpen((v) => !v);
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
        e.preventDefault();
        void flush();
      }
      if (e.key === "Escape") {
        setDrawer(false);
        setSearchOpen(false);
        setSettings(false);
        setRecovery(null);
        setOrganizationPanel(false);
        setExportOpen(false);
      }
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [flush]);
  useEffect(() => {
    if (
      !searchOpen &&
      !settings &&
      !organizationPanel &&
      !recovery &&
      !collaborating
    )
      return;
    const previous = document.activeElement as HTMLElement | null;
    const timer = setTimeout(() => {
      const dialog = document.querySelector<HTMLElement>(".dialog");
      const selector = returningFromLicense.current
        ? "#license-button"
        : settings === "license" ? "#license-title" : "input,button";
      returningFromLicense.current = false;
      dialog?.querySelector<HTMLElement>(selector)?.focus();
    }, 0);
    const trap = (e: KeyboardEvent) => {
      if (e.key !== "Tab") return;
      const dialog = document.activeElement?.closest(".dialog") ?? document.querySelector(".dialog");
      const elements = Array.from(dialog?.querySelectorAll<HTMLElement>(
        "button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), summary, a[href], [tabindex='0']",
      ) ?? []).filter(element => element.tabIndex >= 0 && element.getClientRects().length > 0);
      const first = elements[0],
        last = elements.at(-1);
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last?.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first?.focus();
      }
    };
    document.addEventListener("keydown", trap);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("keydown", trap);
      previous?.focus();
    };
  }, [searchOpen, settings, organizationPanel, recovery, collaborating]);
  useEffect(() => {
    let ignore = false;
    const timer = setTimeout(() => {
      if (workspace && searchOpen)
        api.search(query)
          .then(async r => {
            if (ignore) return;
            setResults(r);
            const anchored=await searchPageTargets(workspace.root,query,notes,r,async id=>api.readNote ? api.readNote(id) : notes.find(note=>note.id===id)!);
            if (!ignore) setTargets(anchored);
          })
          .catch((e) => {
            if (!ignore) setError(String(e));
          });
    }, 100);
    return () => {
      ignore = true;
      clearTimeout(timer);
    };
  }, [query, searchOpen, workspace]);
  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(""), 4500);
    return () => clearTimeout(timer);
  }, [notice]);
  const [sourceJump,setSourceJump]=useState<{origin:WorkspaceOrigin;session:string;scope:string}>();
  const navigate = async (id: string, target?:SearchMatch["target"]) => {
    if (!(await flush())) return;
    select(
      current.current?.id === id
        ? current.current
        : notes.find((n) => n.id === id),
    );
    setView("note");
    setSearchOpen(false);
    setTargetJump(target && workspace ? {scope:workspace.root,id,target} : undefined);
    setBlockJump(undefined);
    return true;
  };
  async function navigateBlock(id:string,jump:GraphJump) {
    if(!(await navigate(id)) || !workspace) return;
    setEdit(false);setBlockJump({id,scope:workspace.root,jump});
  }
  const searchTarget=targetJump && targetJump.scope===workspace?.root && targetJump.id===active ? targetJump.target : undefined;
  async function action(fn: () => Promise<void>) {
    setBusy(true);
    try {
      await fn();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }
  async function openReviewedAnswer(link:{id:string;session:string;turn:number;runId?:string}){
    if(!(await flush())) return;
    const entry=api.readNote?await api.readNote(link.session):notes.find(n=>n.id===link.session);
    const session=entry && decodeXcode(entry.body);
    const index=link.runId?session?.turns.findIndex(t=>t.runId===link.runId):link.turn;
    if(!entry || !session || index===undefined || !session.turns[index])throw Error(translate("원래 답변을 찾을 수 없습니다."));
    const record=await readNoteApplication(JSON.stringify([workspace!.root,entry.id]),link.id);
    setAnswerJump({scope:workspace!.root,session:entry.id,turn:index,record});
    select(entry);setEdit(false);setView("note");
  }
  async function openVault() {
    if (!(await flush())) return;
    await action(async () => {
      const w = await api.open();
      if (w) {
        setWorkspace(w);
        select(w.notes[0]);
      }
    });
  }
  async function createNote(parent?: string, title = translate("새 노트"), directory?:string) {
    if (readonly) return;
    setCreatingNote(true);
    try {
      if (!(await flush())) return;
      await action(async () => {
        const n = await api.create(
          title,
          parent ? withParent(parent, "# " + title + "\n\n") : undefined, directory,
        );
        update(n);
        select(n);
        setView("note");
        setEditorMode("blocks");
        setEdit(true);
      });
    } finally {
      setCreatingNote(false);
    }
  }
  async function placePage(id: string, expected: string, next: string) {
    if (!(await flush())) return false;
    const w = await api.refresh();
    const summary = w.notes.find((n) => n.id === id);
    if (!summary || w.role === "reader" || summary.role === "reader")
      throw Error(translate("이 페이지를 이동할 수 없습니다."));
    const full =
      summary.unloaded && api.readNote ? await api.readNote(id) : summary;
    if ((full.body.match(parentHeader)?.[0] || "") !== expected)
      throw Error(
        translate("다른 편집에서 페이지 위치가 변경되었습니다. 보관함을 새로고침하세요."),
      );
    const target = next.match(parentHeader)?.[1];
    if (target && target !== "@") {
      const parents = new Map(
        w.notes.map((n) => [n.id, n.body.match(parentHeader)?.[1]]),
      );
      if (!parents.has(target)) throw Error(translate("대상 페이지를 찾을 수 없습니다."));
      const seen = new Set([id]);
      for (
        let p: string | undefined = target;
        p && parents.has(p);
        p = parents.get(p)
      ) {
        if (seen.has(p))
          throw Error(translate("자기 자신이나 하위 페이지로 이동할 수 없습니다."));
        seen.add(p);
      }
    }
    const saved = await api.save({
      id,
      revision: full.revision,
      body: next + full.body.replace(parentHeader, ""),
    });
    if (current.current?.id === id) {
      if (draft.current === current.current.body) select(saved);
      else {
        current.current = saved;
        draft.current = next + draft.current.replace(parentHeader, "");
      }
    }
    update(saved);
    return true;
  }
  async function createPage(kind: PageKind, parent?: string, name?: string, directory?:string) {
    if (kind === "folder") return nameFolder(parent);
    if (kind === "sheet") return createSheets(parent, name);
    if (kind === "note") return createNote(parent, name, directory);
    if (!(await flush())) return;
    if (kind === "architecture") {
      architectureParent.current = parent;
      architectureName.current = name;
      setArchitectureStart(true);
      return;
    }
    await action(async () => {
      let sessionTitle=translate("새 xcode 세션");
      if(kind==="xcode"){
        const titles=new Set(notes.map(n=>n.title));
        for(let i=2;titles.has(sessionTitle);i++)sessionTitle=(translate("새 xcode 세션") + " ")+i;
      }
      const title =
        name ||
        (kind === "xcode" ? sessionTitle : kind === "analyzer" ? translate("새 Analyzer") : kind === "builder" ? translate("새 Builder") : templates[kind].label + (" " + translate("캔버스")));
      const n = await api.create(
        title,
        withParent(
          parent,
          "# " +
            title +
            "\n\n" +
            (kind === "xcode" ? packXcode(freshXcode(readXcodeDefaults())) : kind === "analyzer" ? analyzerMarker : kind === "builder"
              ? encodeBuilder(newBuilder())
              : encodeWorkflow(blankFlow(kind))) +
            "\n",
        ),
        directory,
      );
      setWorkspace(await api.refresh());
      select(n);
      setView("note");
      setEdit(false);
    });
  }
  async function refresh() {
    if (!(await flush())) return;
    await action(async () => {
      const w = await api.refresh();
      setWorkspace(w);
      select(w.notes.find((n) => n.id === active) || w.notes[0]);
      setNotice(translate("보관함과 SQLite 색인을 새로고침했습니다."));
    });
  }
  async function attach() {
    await action(async () => {
      const a = await api.addAttachment?.();
      if (a)
        changeBody(
          draft.current +
            "\n\n" +
            (a.kind === "image" ? "!" : "") +
            "[" +
            a.name.replace(/[\[\]]/g, "") +
            "](" +
            a.path +
            ")\n",
        );
    });
  }
  async function openRecovery(mode: "history" | "trash") {
    if (await flush()) setRecovery(mode);
  }
  async function createSheets(parent?: string, title = translate("새 시트")) {
    if (!(await flush())) return;
    await action(async () => {
      const n = await api.create(
        title,
        withParent(
          parent,
          "# " +
            title +
            "\n\n" +
            encodeWorkbook({
              version: 1,
              sheets: [
                {
                  id: crypto.randomUUID(),
                  name: translate("시트 1"),
                  rows: Array.from({length:10},()=>["","","",""]),
                },
              ],
            }) +
            "\n",
        ),
      );
      setWorkspace(await api.refresh());
      select(n);
      setView("note");
      setEdit(false);
    });
  }
  async function importSheets(directory = false, retryId?: string) {
    if (!(await flush())) return;
    await action(async () => {
      const result = retryId ? await api.retrySheetFile?.(retryId) : directory
        ? await api.importSheetDirectory?.()
        : await api.importSpreadsheet?.();
      if (result) {
        if ("preview" in result) { setSheetImport(result.preview); return; }
        if ("folderReview" in result && result.folderReview) { setSheetFolderReview(result.folderReview); return; }
        setWorkspace(await api.refresh());
        if (result.note) {
          select(result.note);
          setView("note");
          setEdit(false);
        }
        if (retryId) setSheetFailures(items => items.filter(item => item.id !== retryId));
        const warnings = [...result.warnings];
        if ("failed" in result && Array.isArray(result.failed)) {
          setSheetFailures(result.failed);
          if (result.failed.length) warnings.push(translate("{0}개 실패 · 새로 만들기에서 파일별로 다시 가져올 수 있습니다.", result.failed.length));
        }
        setNotice(warnings.join(" ") || translate("시트를 가져왔습니다."));
      }
    });
  }
  async function importNotes() {
    if (!(await flush())) return;
    await action(async () => {
      const imported = await api.importMarkdown();
      if (imported.length) {
        const w = await api.refresh();
        setWorkspace(w);
        select(w.notes.find((n) => n.id === imported[0].id));
        setNotice(translate("{0}개 노트를 가져왔습니다.", imported.length));
      }
    });
  }
  async function openMarkdownFolder() {
    if (!(await flush()) || !api.previewMarkdownFolder) return;
    await action(async () => {
      const preview = await api.previewMarkdownFolder!();
      if (preview) setMarkdownFolder(preview);
    });
  }
  async function exportNote(format: "md" | "html" | "pdf") {
    setExportOpen(false);
    if (!(await flush())) return;
    await action(async () => {
      if (await api.export({ id: active, format }))
        setNotice(translate("{0} 내보내기를 완료했습니다.", format.toUpperCase()));
    });
  }
  async function trashPages(name:string, targets:Note[], folder:boolean) {
    if(!targets.length || workspace?.role==="reader" || targets.some(n=>n.role==="reader")){setError(translate("삭제할 수 없는 페이지가 있습니다."));return;}
    if(!confirm(folder ? translate("‘{0}’ 폴더와 그 안의 페이지를 휴지통으로 이동할까요? 대상 {1}개", name, targets.length) : translate("‘{0}’ 페이지를 휴지통으로 이동할까요?", name)))return;
    if(!(await flush()))return;
    await action(async()=>{
      try {
        const items=targets.map(n=>({id:n.id,revision:current.current?.id===n.id?current.current.revision:n.revision}));
        if(!shared && api.trashPages && items.length>1)await api.trashPages(items);
        else for(const item of items)await api.trash(item);
      } finally {
        const w=await api.refresh();setWorkspace(w);
        if(!w.notes.some(n=>n.id===current.current?.id))select(w.notes[0]);
      }
    });
  }
  async function conflictCopy() {
    await action(async () => {
      const n = await api.create(
        (current.current?.title || translate("노트")) + (" " + translate("충돌 사본")),
        draft.current,
      );
      update(n);
      select(n);
      setNotice(translate("변경 내용을 별도 파일로 보존했습니다."));
    });
  }
  async function useRecoveredDraft(asCopy: boolean) {
    const note = current.current;
    if (!recoverableDraft || !note || !workspace?.root || readonly) return;
    const key = recoveryKey(workspace.root, note.id);
    if (!asCopy) {
      if (note.revision !== recoverableDraft.revision || draft.current !== note.body) return;
      ownedRecovery.current = key;
      changeBody(recoverableDraft.body);
      setRecoverableDraft(undefined);
      setDraftProtected(true);
      return;
    }
    await action(async () => {
      const copy = await api.create(note.title + (" " + translate("복구 사본")), recoverableDraft.body);
      await clearPageRecovery("drafts", key).catch(() => {});
      setRecoverableDraft(undefined);
      update(copy);
      select(copy);
      setNotice(translate("초안을 별도 페이지로 복구했습니다."));
    });
  }
  async function discardRecoveredDraft() {
    if (!workspace?.root) return;
    await action(async () => {
      await clearPageRecovery("drafts", recoveryKey(workspace.root, active));
      setRecoverableDraft(undefined);
    });
  }
  function changeBody(value: string) {
    draftVersion.current++;
    const header = current.current?.body.match(parentHeader)?.[0] || "";
    const content = value.replace(parentHeader, "");
    draft.current = header + content;
    setBody(content);
    setStatus("pending");
  }
  function insert(prefix: string, suffix = "") {
    const el = textarea.current;
    if (!el) return;
    const start = el.selectionStart,
      end = el.selectionEnd;
    const value =
      body.slice(0, start) +
      prefix +
      body.slice(start, end) +
      suffix +
      body.slice(end);
    changeBody(value);
    requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(start + prefix.length, end + prefix.length);
    });
  }
  const saveLabel =
    status === "saving"
      ? translate("저장 중…")
      : status === "pending"
        ? translate("저장 대기 중")
        : status === "error"
          ? translate("저장 실패")
          : isDesktop
            ? shared
              ? translate("이 기기에 저장됨")
              : translate("로컬에 저장됨")
            : translate("브라우저에 저장됨");

  const sessionTabs = !sidebar && view==="note" && xcode
    ? notes.filter(n=>n.id===active || pageKind(n)==="xcode") : [];
  const nameFieldLabel = naming?.existing
    ? (isFolderPage(naming.existing) ? translate("폴더 이름 변경") : translate("페이지 이름 변경"))
    : (naming?.kind ? translate("페이지 이름") : translate("폴더 이름"));
  const isToolPage = Boolean(sheetData || infraData || architectureData || xcode || analyzer || builder || flow);
  const settingsTerms = settingsQuery.trim().toLocaleLowerCase().split(/\s+/).filter(Boolean);
  const settingResults = settingEntries.filter(entry =>
    (entry.section !== "xcode" || Boolean(api.saveXcodeProfile)) &&
    (entry.target !== "settings-backup" || (!shared && Boolean(api.backupWorkspace || api.restoreBackupCopy))) &&
    (entry.target !== "settings-update" || Boolean(updateState)) &&
    (!entry.desktop || isDesktop) && settingsTerms.every(term => (entry.label + " " + translate(entry.label) + " " + entry.keywords).toLocaleLowerCase().includes(term)));
  return (
    <div className={`app ${sidebar ? "" : "sidebar-hidden"}`} data-density={density} style={sidebarWidth.style}>
      <header ref={titleBar} className={api.setWindowTitleBar ? "titlebar titlebar-overlay" : "titlebar"}>
        <div className="wordmark">
          xdocs<span>.</span>
        </div>
        <span className="titlebar-center">{translate("생각을 쓰고, 지식을 연결하다")}</span>
        <span className="version">
          LOCAL FIRST <span>v{appVersion}</span>
        </span>
      </header>
      {!sidebar && (
        <div className="sidebar-rail">
          <button
            className="sidebar-switch"
            aria-label={translate("왼쪽 메뉴 펼치기")}
            title={translate("왼쪽 메뉴 펼치기")}
            aria-controls="workspace-navigation"
            aria-expanded={false}
            ref={sidebarToggle}
            onClick={toggleSidebar}
          >
            <ChevronsRight size={19} />
          </button>
        </div>
      )}
      {compactNav && drawer && (
        <button
          className="nav-backdrop"
          aria-label={translate("왼쪽 메뉴 닫기")}
          tabIndex={-1}
          onClick={() => setDrawer(false)}
        />
      )}
      <aside
        className="sidebar"
        id="workspace-navigation"
        inert={!sidebar}
        onClick={(e) => {
          if (
            compactNav &&
            (e.target as Element).closest(
              "button.nav-item:not(.note-item):not([data-keep-drawer])",
            )
          )
            setDrawer(false);
        }}
      >
        <div className="sidebar-heading">
          <button
            className="workspace-switch"
            popoverTarget="workspace-options"
            aria-label={translate("워크스페이스 전환")}
            disabled={busy}
          >
            <span className="workspace-icon">
              <BookOpen size={19} />
            </span>
            <span>
              <strong>{!isDesktop || !workspace?.name ? translate("워크스페이스") : workspace.name}</strong>
            </span>
            <ChevronDown size={14} />
          </button>
          <div
            id="workspace-options"
            popover="auto"
            className="sidebar-popover"
            onClick={dismissSidebarAction}
          >
            <button className="nav-item" disabled={busy} onClick={openVault}>
              <FolderOpen size={16} />{translate("개인 워크스페이스 열기")}</button>
            <button
              className="nav-item"
              onClick={async () => {
                if (await flush()) setOrganizationPanel(true);
              }}
            >
              <Building2 size={16} />
              <span>{translate("조직 보관함")}</span>
              <small>SSO</small>
            </button>
            <div className="vault-state">
              <span className="status-dot" />
              {isDesktop
                ? workspace
                  ? shared
                    ? translate("조직 보관함 연결됨")
                    : translate("로컬 보관함 연결됨")
                  : translate("보관함을 선택하세요")
                : translate("브라우저 미리보기")}
              <button
                onClick={refresh}
                disabled={!workspace || busy}
                aria-label={translate("보관함 새로고침")}
              >
                <RefreshCw size={13} />
              </button>
            </div>
            {isDesktop && (
              <div className="vault-path" title={workspace?.root}>
                {workspace?.root || translate("내 파일에서 시작하기")}
              </div>
            )}
          </div>
          {sidebar && (
            <button
              className="sidebar-switch"
              aria-label={translate("왼쪽 메뉴 접기")}
              title={translate("왼쪽 메뉴 접기")}
              aria-controls="workspace-navigation"
              aria-expanded
              ref={sidebarToggle}
              onClick={toggleSidebar}
            >
              <ChevronsLeft size={19} />
            </button>
          )}
        </div>
        <button
          className="nav-item search-nav"
          onClick={() => setSearchOpen(true)}
        >
          <Search size={16} />
          <span>{translate("빠른 검색")}</span>
          <kbd>⌘ K</kbd>
        </button>
        {workspace && <div className="workspace-quick">
          <button className="nav-item" aria-label={translate("검토 이력")} title={translate("검토 이력")} onClick={()=>setReviewSearch(true)}><FileText size={15}/></button>
          <WorkspacePointers value={organizer.value} notes={notes} open={id=>{setDrawer(false);void navigate(id);}}/>
          <button type="button" className="nav-item" onClick={()=>{setDrawer(false);setWorkspaceViews(true);}}>{translate("페이지 보기")}</button>
        </div>}

        <div className="create-shortcuts">
          <button
            className="create-trigger"
            popoverTarget="create-options"
            disabled={!workspace || readonly || busy}
          >
            <Plus size={16} />{translate("새로 만들기")}</button>
          <button
            className="nav-item"
            disabled={!workspace || workspace.role === "reader" || busy}
            onClick={() => void createNote()}
          >
            <FileText size={16} />{translate("새 노트")}</button>
        </div>
        <div
          popover="auto"
          id="create-options"
          className="sidebar-popover"
          aria-label={translate("새로 만들기")}
          onClick={dismissSidebarAction}
        >
          <strong>{translate("페이지")}</strong>
          <button className="nav-item" onClick={() => void createNote()}>
            <FileText size={16} />{translate("일반 노트")}</button>
          <button
            className="nav-item"
            data-keep-drawer
            onClick={() => nameFolder()}
          >
            <FolderOpen size={16} />{translate("새 폴더")}</button>
          <button
            className="nav-item"
            disabled={!workspace || readonly || busy}
            onClick={() => void createSheets()}
          >
            <Plus size={16} />{translate("새 시트 테이블")}</button>
          <strong>{translate("설계 및 도구")}</strong>
          <button
            className="nav-item"
            disabled={!workspace || readonly || busy}
            onClick={async () => {
              if (await flush()) setInfrastructureStart(true);
            }}
          >
            <FileStack size={16} />{translate("인프라 문서")}</button>
          <button
            className="nav-item"
            disabled={!workspace || readonly || busy}
            onClick={async () => {
              await createPage("architecture");
            }}
          >
            <Workflow size={16} />{translate("xinfra 캔버스")}</button>
          <button
            className="nav-item"
            disabled={!workspace || readonly || busy}
            onClick={() => void createPage("xcode")}
          >
            <Code2 size={16} />{translate("xcode 세션 만들기")}</button>
          <button
            className="nav-item"
            disabled={!workspace || readonly || busy}
            onClick={() => void createPage("analyzer")}
          >
            <ScanSearch size={16} aria-hidden="true" />{translate("Analyzer 만들기")}</button>
          <button
            className="nav-item"
            disabled={!workspace || readonly || busy}
            onClick={() => void createPage("builder")}
          >
            <Blocks size={16} />{translate("Harness 만들기")}</button>
          <select
            className="nav-item"
            aria-label={translate("자동화 캔버스 만들기")}
            value=""
            disabled={!workspace || readonly || busy}
            onChange={(e) => {
              const k = e.target.value as keyof typeof templates;
              if (k) {
                e.currentTarget
                  .closest<HTMLElement>("[popover]")
                  ?.hidePopover();
                setDrawer(false);
                void createPage(k);
              }
            }}
          >
            <option value="">{translate("새 자동화·스택 캔버스")}</option>
            {Object.entries(templates).map(([k, t]) => (
              <option key={k} value={k}>
                {t.label}
              </option>
            ))}
          </select>
          {(api.importSheetDirectory || api.importSpreadsheet) && (
            <strong>{translate("가져오기")}</strong>
          )}
          {api.importSheetDirectory && (
            <button
              className="nav-item"
              disabled={!workspace || readonly || busy}
              onClick={() => void importSheets(true)}
            >
              <FolderOpen size={16} />{translate("Excel·CSV 폴더 가져오기")}</button>
          )}
          {sheetFailures.length > 0 && <details>
            <summary>{translate("가져오기 실패 (")}{sheetFailures.length})</summary>
            {sheetFailures.map(item => <button key={item.id} className="nav-item"
              title={item.reason} disabled={readonly || busy}
              onClick={() => void importSheets(false, item.id)}>
              {item.name}{" " + translate("다시 가져오기")}</button>)}
          </details>}
          {api.importSpreadsheet && (
            <button
              className="nav-item"
              disabled={!workspace || readonly || busy}
              onClick={() => void importSheets()}
            >
              <Upload size={16} />{translate("Excel·CSV 시트 가져오기")}</button>
          )}
          {api.previewMarkdownFolder && !shared && <button type="button" className="nav-item"
            disabled={!workspace || readonly || busy} onClick={() => void openMarkdownFolder()}>
            <FolderOpen size={16} />{" " + translate("Markdown 폴더 가져오기")}</button>}
        </div>
        <button
          className={`nav-item ${view === "graph" ? "active" : ""}`}
          onClick={() => setView("graph")}
        >
          <Network size={16} />
          <span>{translate("지식 그래프")}</span>
        </button>
        <div className="nav-label">
          <span>{shared ? translate("조직 보관함") : translate("개인 보관함")}</span>
          <button
            aria-label={shared ? translate("조직 보관함 새 폴더") : translate("개인 보관함 새 폴더")}
            title={translate("새 폴더")}
            onClick={() => {
              nameFolder();
            }}
            disabled={!workspace || workspace.role === "reader" || busy}
          >
            <Plus size={15} />
          </button>
        </div>
        {naming && (
          <form
            className="folder-name-form"
            onSubmit={(e) => {
              e.preventDefault();
              void submitFolder();
            }}
          >
            <input
              autoFocus
              required
              maxLength={100}
              aria-label={nameFieldLabel}
              placeholder={naming.existing ? nameFieldLabel : translate("{0} 입력", nameFieldLabel)}
              value={folderName}
              onChange={e => setFolderName(e.target.value)}
              onKeyDown={e => {
                if (e.nativeEvent.isComposing || e.nativeEvent.keyCode === 229) {
                  if (e.key === "Enter") e.preventDefault();
                  return;
                }
                if (e.key === "Escape") {
                  e.stopPropagation();
                  e.preventDefault();
                  setNaming(null);
                }
              }}
            />
            <button type="submit" disabled={busy || !folderName.trim()}>
              {naming.existing ? translate("저장") : translate("만들기")}
            </button>
            <button type="button" onClick={() => setNaming(null)}>{translate("취소")}</button>
          </form>
        )}
        {sessionGroups.some(group => group.entries.length) && (
          <details className="xcode-running">
            <summary aria-label={translate("xcode 세션 작업 상태")}>
              <span className="status-dot" />{" " + translate("xcode 작업 ·") + " "}{sessionGroups.reduce((total, group) => total + group.entries.length, 0)}
            </summary>
            {runningPages.length > 1 && <button className="nav-item" onClick={() => stopWorkspaceRuns(workspace?.root)}>{translate("실행 중인 세션 모두 중지")}</button>}
            {sessionGroups.map(group => group.entries.length > 0 && (
              <section key={group.label} aria-label={group.label}>
                <strong>{group.label} · {group.entries.length}</strong>
                {group.entries.map(({ page: id, busy, status, title, next, held }) => (
                  <div key={id} className="xcode-running-row">
                    <button className="nav-item" aria-label={title} title={title + " · " + status.label}
                      onClick={() => void navigate(id)}>
                      <span className="xcode-queue-summary">
                        <span>{title}</span>
                        <small>{status.label}</small>
                        {next && <small title={next.text}>{translate("다음 ·") + " "}{next.text}{next.attachments ? " " + translate("· 첨부 {0}개", next.attachments) : ""}</small>}
                      </span>
                    </button>
                    {next && !held && workspace?.role !== "reader" &&
                      <button type="button" aria-label={title + (" " + translate("대기열 일시정지"))}
                        onClick={() => void sessionRun(workspace!.root, id).holdQueue().catch(e => setError(String(e)))}>{translate("일시정지")}</button>}
                    {busy && <button aria-label={title + (" " + translate("실행 중지"))}
                      onClick={() => sessionRun(workspace!.root, id).cancel()}>{translate("중지")}</button>}
                  </div>
                ))}
              </section>
            ))}
          </details>
        )}
        <PageTree
          runningPages={activity}
          workspaceKey={workspace?.root || ""}
          onQuickCreate={(kind,id,dir) => void createPage(kind,id,undefined,dir)}
          onQuickTemplate={(template,parent,directory)=>void action(async()=>{
            if (!(await flush()) || workspace?.role==="reader") return;
            const candidate=notes.find(note=>note.id===template);
            const original=candidate?.unloaded && api.readNote ? await api.readNote(template) : candidate;
            if(!original || isFolderPage(original))throw Error(translate("폴더 기본 템플릿을 다시 선택하세요."));
            const title=original.title+(" " + translate("사본"));
            const session=decodeXcode(original.body);
            const body=session ? "# "+title+"\n\n"+packXcode({...freshXcode(readXcodeDefaults()),harness:session.harness})+"\n"
              : original.body.replace(parentHeader,"").replace(/^# [^\r\n]+$/m,()=>"# "+title);
            const created=await api.create(title,withParent(parent,body),directory);
            update(created);select(created);setView("note");setEdit(false);setDrawer(false);
          })}
          onTrash={(name, items, folder) =>
            void trashPages(name, items, folder)
          }
          onRename={(note) => nameFolder(undefined, note)}
          onMove={placePage}
          onTag={async (ids, tag) => {
            if (workspace?.role === "reader" || !(await flush())) throw Error(translate("현재 페이지를 먼저 저장하세요."));
            const scope = workspaceRoot.current;
            const failed:string[] = [];
            let savedCount = 0;
            for (const id of ids) {
              const item = notes.find(note => note.id === id);
              try {
                if (!item || item.role === "reader" || workspaceRoot.current !== scope) throw Error(translate("페이지를 편집할 수 없습니다."));
                const note = api.readNote ? await api.readNote(id) : (await api.refresh()).notes.find(note => note.id === id);
                if (!note || note.role === "reader" || workspaceRoot.current !== scope) throw Error(translate("페이지를 다시 열어 주세요."));
                if ([...note.body.matchAll(/(?:^|\s)#([^\s#]+)/g)].some(match => match[1] === tag)) { savedCount++; continue; }
                const saved = await api.save({ id, revision:note.revision, body:note.body.trimEnd() + "\n\n#" + tag + "\n" });
                update(saved);
                if (current.current?.id === id && draft.current === current.current.body) select(saved);
                savedCount++;
              } catch { failed.push(item?.title || id); }
            }
            return { saved:savedCount, failed };
          }}
          key={workspace?.root}
          notes={notes}
          active={view === "note" ? active : ""}
          readonly={busy || workspace?.role === "reader"}
          onOpen={(id) => {
            setDrawer(false);
            void navigate(id);
          }}
          onCreate={(parent, kind) => {
            const target = notes.find((n) => n.id === parent);
            if (kind !== "folder" && target && isFolderPage(target)) {
              setFolderName("");
              setNaming({ parent, kind });
              return;
            }
            if (kind !== "folder") setDrawer(false);
            void createPage(kind, parent);
          }}
        />
        <div className="sidebar-bottom">
          {api.listTrash && !shared && (
            <button
              className="nav-item"
              onClick={() => void openRecovery("trash")}
            >
              <Trash2 size={16} />
              <span>{translate("휴지통")}</span>
            </button>
          )}
          <button className="nav-item" onClick={() => setSettings(true)}>
            <Settings2 size={16} />
            <span>{translate("환경 설정")}</span>
          </button>
        </div>
        {sidebar && !compactNav && <PanelResize label={translate("왼쪽 메뉴 너비")} edge="right" min={165} max={420} width={sidebarWidth.width} resize={sidebarWidth.resize} />}
      </aside>
      <main ref={mainPane} className="main" inert={compactNav && drawer}>
        {sessionTabs.length > 1 && (
          <nav className="session-tabs" aria-label={translate("xcode 세션 전환")}>
            {sessionTabs.map((n, i) => {
              const {state,label,badge} = sessionStatus(activity.find(item => item.page === n.id));
              return (
              <button
                key={n.id}
                aria-current={active === n.id ? "page" : undefined}
                title={n.path + " · " + label}
                aria-description={label}
                onClick={() => void navigate(n.id)}
              >
                <i className="session-state-dot" data-state={state} title={label} aria-hidden="true"/>
                {n.title}
                {sessionTabs.some((t) => t !== n && t.title === n.title)
                  ? " · " + (i + 1)
                  : ""}
                {badge && <small className="session-queue-count" aria-hidden="true">{badge}</small>}
              </button>
            );})}
          </nav>
        )}
        {sourceJump?.scope===workspace?.root && sourceJump?.origin.page===active && <button className="source-return" onClick={()=>void navigate(sourceJump.session).then(()=>setSourceJump(undefined))}>{translate("대화로 돌아가기")}</button>}
        <div className="toolbar">
          <div className="breadcrumb">
            <span>{shared ? translate("조직 보관함") : translate("개인 보관함")}</span>
            <ChevronRight size={12} />
            <strong>
              {view === "graph" ? translate("연결 탐색") : activeNote?.title || translate("시작하기")}
            </strong>
          </div>
          <div className="toolbar-actions">
            <span
              className={`save-state ${status === "error" ? "error-text" : ""}`}
            >
              {status === "saving" ? (
                <Loader2 size={13} className="spin" />
              ) : (
                <Check size={13} />
              )}
              <span>{saveLabel}</span>
            </span>
            {activeNote && <button type="button" className="icon-button page-favorite" aria-pressed={organizer.value.favorites.includes(active)}
              aria-label={organizer.value.favorites.includes(active) ? translate("즐겨찾기 제거") : translate("즐겨찾기에 추가")}
              title={organizer.value.favorites.includes(active) ? translate("즐겨찾기 제거") : translate("즐겨찾기에 추가")} onClick={()=>organizer.toggle(active)}>
              <Star size={14} fill={organizer.value.favorites.includes(active) ? "currentColor" : "none"}/>
            </button>}
            <div className="export-wrap">
              <button
                className="button small"
                disabled={!activeNote || busy}
                onClick={() => setExportOpen((s) => !s)}
              >{translate("내보내기")}<ArrowUpRight size={14} />
              </button>
              {exportOpen && (
                <div className="dropdown">
                  {(["md", "pdf", "html"] as const).map((f) => (
                    <button key={f} onClick={() => void exportNote(f)}>
                      <ArrowDownToLine size={14} />
                      {f === "md" ? "Markdown" : f.toUpperCase()}
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
        {!isDesktop && (
          <div className="preview-banner">
            <Monitor size={13} />{translate("브라우저 미리보기 · 실제 파일 저장은 데스크톱 앱에서 지원합니다.")}</div>
        )}
        {error && (
          <div className="error-banner" role="alert">
            <span>{error}</span>
            {status === "error" && draftProtected && <small>{translate("이 기기에 복구용 초안을 저장했습니다.")}</small>}
            {status === "error" && (
              <button onClick={conflictCopy}>
                <Copy size={14} />{translate("충돌 사본 저장")}</button>
            )}
            <button aria-label={translate("오류 닫기")} onClick={() => setError("")}>
              <X size={15} />
            </button>
          </div>
        )}
        {recoverableDraft && current.current && <section className="page-draft-recovery" aria-label={translate("저장되지 않은 초안 복구")}>
          <p>{translate("이 기기에 저장 실패 당시 초안이 있습니다.")}</p>
          <details><summary>{translate("초안과 최근 저장본 보기")}</summary>
            <div className="draft-comparison">
              <div><strong>{translate("최근 저장본")}</strong><pre>{current.current.body}</pre></div>
              <div><strong>{translate("복구 초안")}</strong><pre>{recoverableDraft.body}</pre></div>
            </div>
          </details>
          <div className="row">
            {current.current.revision === recoverableDraft.revision && draft.current === current.current.body && <button type="button" disabled={readonly || busy} onClick={() => void useRecoveredDraft(false)}>{translate("초안 이어서 편집")}</button>}
            <button type="button" disabled={readonly || busy} onClick={() => void useRecoveredDraft(true)}>{translate("복구 사본 만들기")}</button>
            <button type="button" disabled={busy} onClick={() => {
              if (confirm(translate("이 기기에 보관한 복구 초안을 지울까요?"))) void discardRecoveredDraft();
            }}>{translate("복구 기록 지우기")}</button>
          </div>
        </section>}
        {workspace && (
          <div className="view-tabs">
            <button
              className={view === "note" ? "active" : ""}
              onClick={() => setView("note")}
            >
              {flow || architectureData ? (
                <Workflow size={15} />
              ) : (
                <AlignLeft size={15} />
              )}
              {flow || architectureData ? translate("캔버스") : translate("노트")}
            </button>
            <button
              className={view === "graph" ? "active" : ""}
              onClick={() => setView("graph")}
            >
              <Waypoints size={15} aria-hidden="true" />{translate("연결 탐색")}<span>{outgoing.length + backlinks.length}</span>
            </button>
            <div className="view-tools">
              {view === "note" && activeNote && (
                <div className="note-utilities">
                  {!edit &&
                    !readonly &&
                    !sheetData &&
                    !infraData &&
                    !architectureData &&
                    !xcode &&
                    !analyzer &&
                    !builder &&
                    !flow &&
                    canvases.length > 0 && (
                      <select
                        className="button small"
                        aria-label={translate("캔버스 미리보기 삽입")}
                        value=""
                        onChange={(e) => {
                          const n = canvases.find(
                            (n) => n.id === e.target.value,
                          );
                          if (n)
                            changeBody(
                              draft.current.trimEnd() +
                                "\n\n![[" +
                                n.id +
                                "]]\n",
                            );
                        }}
                      >
                        <option value="">{translate("캔버스 미리보기 삽입")}</option>
                        {canvases.map((n) => (
                          <option key={n.id} value={n.id}>
                            {n.title}
                          </option>
                        ))}
                      </select>
                    )}
                  {shared &&
                    !readonly &&
                    !sheetData &&
                    !infraData &&
                    !architectureData &&
                    !xcode &&
                    !analyzer &&
                    !builder &&
                    !flow && (
                      <button
                        className="button small"
                        onClick={async () => {
                          if (await flush()) {
                            collaborationNote.current = current.current;
                            setCollaborating(true);
                          }
                        }}
                      >{translate("공동 편집")}</button>
                    )}
                  {edit &&
                    !sheetData &&
                    !infraData &&
                    !architectureData &&
                    !xcode &&
                    !analyzer &&
                    !builder &&
                    !flow && (
                      <div className="segmented">
                        <button
                          className={editorMode === "source" ? "selected" : ""}
                          onClick={() => setEditorMode("source")}
                        >{translate("Markdown 원문")}</button>
                        <button
                          className={editorMode === "blocks" ? "selected" : ""}
                          disabled={requiresSource}
                          title={translate("HTML·첨부 이미지·프런트매터 등 확장 문법은 원문 모드를 사용하세요")}
                          onClick={() => setEditorMode("blocks")}
                        >{translate("블록 편집")}</button>
                      </div>
                    )}
                  {api.addAttachment && !readonly && (
                    <button
                      className="text-button"
                      onClick={() => void attach()}
                    >
                      <Upload size={14} />{translate("첨부")}</button>
                  )}
                  {shared && (
                    <button
                      className="text-button"
                      onClick={() => setPermissions(true)}
                    >{translate("문서 권한")}</button>
                  )}
                  {noteLinks?.page===active && noteLinks.scope===workspace?.root && noteLinks.items.length>0 &&
                    <details className="note-answer-links"><summary>{translate("반영 출처 (")}{noteLinks.items.length})</summary>
                      {noteLinks.items.map(link=><button key={link.id} onClick={()=>void action(()=>openReviewedAnswer(link))}>
                        {notes.find(n=>n.id===link.session)?.title || translate("xcode 세션")}{" " + translate("· 답변") + " "}{link.turn+1}</button>)}
                    </details>}
                  {api.history && (
                    <button
                      className="text-button"
                      onClick={() => void openRecovery("history")}
                    >{translate("변경 이력")}</button>
                  )}
                </div>
              )}
              {view === "note" &&
                activeNote &&
                !readonly &&
                !sheetData &&
                !infraData &&
                !architectureData &&
                !xcode &&
                !analyzer &&
                !builder &&
                !flow && (
                  <button
                    className="mode-switch"
                    onClick={() => setEdit((s) => !s)}
                  >
                    {edit ? <Eye size={14} /> : <Pencil size={14} />}{" "}
                    {edit ? translate("읽기 모드") : translate("편집하기")}
                  </button>
                )}
            </div>
          </div>
        )}
        {!workspace ? (
          <section className="welcome">
            <span className="welcome-symbol">
              <BookOpen size={38} />
            </span>
            <span className="eyebrow">YOUR NOTES. YOUR SPACE.</span>
            <h1>{translate("생각이 머무는")}<br />{translate("나만의 공간.")}</h1>
            <p>{translate("내 폴더에 기록하고, 노트를 연결하세요.")}<br />{translate("계정 없이, 인터넷 없이 시작할 수 있습니다.")}</p>
            <button
              className="button primary"
              onClick={openVault}
              disabled={busy}
            >
              <FolderOpen size={16} />{translate("보관함 폴더 열기")}</button>
            <small>{translate("기존 Markdown 폴더 또는 빈 폴더를 선택하세요.")}</small>
          </section>
        ) : view === "graph" ? (
          <Graph
            onJump={(id,jump)=>void navigateBlock(id,jump)}
            notes={notes}
            active={active}
            onOpen={(id) => void navigate(id)}
          />
        ) : !activeNote ? (
          <section className="welcome">
            <FileText size={35} />
            <h1>{translate("첫 생각을 기록해 보세요.")}</h1>
            <p>{translate("새 노트를 만들거나 Markdown 파일을 가져오세요.")}</p>
            <div className="row">
              <button
                className="button primary"
                onClick={() => void createNote()}
              >
                <Plus size={16} />{translate("새 노트")}</button>
              <button
                className="button"
                onClick={importNotes}
                disabled={!isDesktop}
              >
                <Upload size={16} />{translate("가져오기")}</button>
            </div>
          </section>
        ) : (
          <div
            className={`document-layout ${edit ? "editing" : ""} ${isToolPage ? "sheet-layout" : ""}`}
          >
            <article className="document">
              {readingKey && reading.titles.length > 0 && (
                <details className="compact-outline">
                  <summary>{translate("이 노트의 목차")}</summary>
                  {outline}
                </details>
              )}
              {loadingNote || creatingNote ? (
                <p className="muted">{translate("노트 불러오는 중…")}</p>
              ) : xcode ? (
                <Xcode
                  local={!shared}
                  key={JSON.stringify([workspace?.root, active])}
                  page={active}
                  focusTurn={searchTarget?.kind==="xcode"?searchTarget.turn:answerJump?.scope===workspace?.root && answerJump?.session===active?answerJump.turn:undefined}
                  scope={workspace!.root}
                  prepare={flush}
                  finish={async (turn) => {
                    if (current.current?.id === active && !(await flush()))
                      throw Error(translate("세션 변경을 저장하지 못했습니다."));
                    const saved = await api.xcodeAppend!({
                      scope: workspace!.root,
                      page: active,
                      turn,
                    });
                    update(saved);
                    if (
                      current.current?.id === active &&
                      draft.current === current.current.body
                    )
                      select(saved);
                    else setNotice(saved.title + (" " + translate("· xcode 응답 저장 완료")));
                  }}
                  appliedRecord={answerJump?.scope===workspace?.root && answerJump?.session===active?answerJump.record:undefined}
                  access={{notes,openNote:async id=>{
                    if(!(await flush()))throw Error(translate("현재 세션을 저장할 수 없습니다."));
                    const n=api.readNote?await api.readNote(id):notes.find(item=>item.id===id);
                    if(!n)throw Error(translate("노트를 찾을 수 없습니다."));select(n);setView("note");setEdit(false);
                  },open:async(origin,cited)=>{
                    if(!(await flush())) throw Error(translate("현재 세션을 저장할 수 없습니다."));
                    const n=api.readNote ? await api.readNote(origin.page) : notes.find(entry=>entry.id===origin.page);
                    if(!n || pageKind(n)!==origin.selection.kind) throw Error(translate("해당 원본 페이지를 찾을 수 없습니다."));
                    let selection=origin.selection;
                    if(selection.kind==="sheets"){
                      const sheet=readWorkbook(n)?.sheets.find(s=>s.id===(origin.selection.kind==="sheets"?origin.selection.sheet:""));
                      const range=cited?.match(/!([A-Z]+\d+(?::[A-Z]+\d+)?)$/)?.[1] || selection.range;
                      if(!sheet || !range.split(":").every(cell=>{
                        const point=coordinates(cell);return point && point[1]<=sheet.rows.length && point[0]<=Math.max(0,...sheet.rows.map(row=>row.length));
                      })) throw Error(translate("원본의 시트 또는 셀 범위가 변경되었습니다."));
                      selection={...selection,range};
                    }
                    if(selection.kind==="architecture" && !readArchitecture(n)?.nodes.some(node=>node.id===(origin.selection.kind==="architecture"?origin.selection.resource:"")))
                      throw Error(translate("원본에서 선택했던 리소스를 찾을 수 없습니다."));
                    setSourceJump({origin:{...origin,selection},session:active,scope:workspace!.root});
                    select(n);setView("note");setEdit(false);
                    if(n.revision!==origin.revision) setNotice(translate("최신 원본을 열었습니다."));
                  },read:async id=>{
                    const n=api.readNote?await api.readNote(id):(await api.refresh()).notes.find(entry=>entry.id===id);
                    if(!n) throw Error(translate("페이지를 찾을 수 없습니다."));
                    if(notes.find(entry=>entry.id===id)?.revision!==n.revision) update(n);
                    return n;
                  },save:async(n,body)=>{
                    if(readonly || n.role==="reader" || pageKind(n)!=="note") throw Error(translate("편집 가능한 노트를 선택하세요."));
                    const fresh=api.readNote?await api.readNote(n.id):(await api.refresh()).notes.find(entry=>entry.id===n.id);
                    if(!fresh || fresh.revision!==n.revision) throw Error(translate("원본이 변경되었습니다. 다시 불러온 뒤 확인하세요."));
                    update(await api.save({id:n.id,revision:n.revision,body}));
                  }}}
                  folders={notes.filter(isFolderPage).map(n=>({id:n.id,title:n.title}))}
                  defaultFolder={notes.find(n=>n.id===body.match(parentHeader)?.[1] && isFolderPage(n))?.id || "@"}
                  onImport={async data=>{
                    if (readonly || !(await flush())) throw Error(translate("세션을 먼저 저장해 주세요."));
                    const defaults=readXcodeDefaults();
                    const session={...freshXcode(defaults),harness:data.harness,turns:data.turns,
                      ...(!defaults && data.model ? {model:data.model} : {})};
                    const created=await api.create(data.title,withParent("@","# "+data.title+"\n\n"+packXcode(session)+"\n"));
                    update(created);select(created);setView("note");setEdit(false);
                  }}
                  savePage={async(index,kind,title,parent)=>{
                    if(readonly || !(await flush())) throw Error(translate("페이지를 먼저 저장해 주세요."));
                    const turn=xcode.turns[index];
                    const content=kind==="note"
                      ? (lastAnswer(turn)?.text || "")+"\n\n[["+active+translate("|원래 대화]]")
                      : packXcode({...xcode,harness:turn.execution?.configuration || xcode.harness,turns:xcode.turns.slice(0,index+1)});
                    const created=await api.create(title,withParent(parent,"# "+title+"\n\n"+content+"\n"));
                    update(created);select(created);setView("note");setEdit(false);
                  }}
                  session={xcode}
                  readonly={readonly}
                  commitSettings={async (patch) => {
                    if (readonly || !(await flush())) return false;
                    const note = current.current;
                    const session = note && decodeXcode(note.body);
                    if (!session || !note || note.id !== active || workspaceRoot.current !== workspace?.root) return false;
                    setStatus("saving");
                    const task = api.save({
                      id: note.id,
                      revision: note.revision,
                      body: replaceSession(note.body, { ...session, ...patch }),
                    }).then(saved => {
                      update(saved);
                      if (current.current?.id === saved.id && workspaceRoot.current === workspace?.root) {
                        if (draft.current === note.body) select(saved);
                        else {
                          current.current = saved;
                          const pendingSession = decodeXcode(draft.current);
                          if (pendingSession) {
                            draft.current = replaceSession(draft.current, { ...pendingSession, ...patch });
                            setBody(draft.current);
                          }
                          setStatus("pending");
                        }
                      }
                      return true;
                    }, cause => {
                      setError(cause instanceof Error ? cause.message : String(cause));
                      setStatus("error");
                      return false;
                    });
                    saving.current = task;
                    try { return await task; }
                    finally { if (saving.current === task) saving.current = null; }
                  }}
                />
              ) : analyzer ? (
                <Analyzer
                  notes={notes}
                  key={recoveryKey(workspace?.root || "", active)}
                  historyKey={recoveryKey(workspace?.root || "", active)}
                  focusResult={searchTarget?.kind==="analyzer"?searchTarget:undefined}
                  readonly={readonly}
                  settings={readAnalyzerSettings(body)}
                  onSettings={(settings) =>
                    changeBody(writeAnalyzerSettings(draft.current, settings))
                  }
                  onSave={async (title, content) => {
                    if (readonly || !(await flush())) return;
                    const n = await api.create(
                      title,
                      withParent(active, content),
                    );
                    update(n);
                    select(n);
                    setEdit(false);
                  }}
                />
              ) : builder ? (
                <Builder
                  key={active}
                  config={builder}
                  notes={notes}
                  readonly={readonly}
                  onChange={(c) => changeBody(replaceBuilder(draft.current, c))}
                  onSession={async harness=>{
                    if(readonly || !(await flush())) throw Error(translate("하네스를 먼저 저장해 주세요."));
                    const title=harness.name+" · xcode";
                    const session={...freshXcode(readXcodeDefaults()),harness};
                    const n=await api.create(title,withParent(active,"# "+title+"\n\n"+packXcode(session)+"\n"));
                    update(n);select(n);setView("note");setEdit(false);
                  }}
                  onCopy={async (name, c, publish = false) => {
                    if (readonly || !(await flush())) return;
                    const n = await api.create(
                      name,
                      withParent(
                        active,
                        (publish ? publishedHarness + "\n" : "") +
                          "# " +
                          name +
                          "\n\n" +
                          encodeBuilder({
                            ...c,
                            origin: {
                              page: active,
                              revision: current.current!.revision,
                            },
                          }) +
                          "\n",
                      ),
                    );
                    update(n);
                    select(n);
                    setEdit(false);
                  }}
                  onSave={async (content) => {
                    if (readonly || !(await flush())) return;
                    const n = await api.create(
                      translate("업무 검토 결과"),
                      withParent(active, content),
                    );
                    update(n);
                    select(n);
                    setEdit(false);
                  }}
                />
              ) : flow ? (
                <WorkflowCanvas
                  key={active}
                  model={flow}
                  readonly={readonly}
                  onChange={(v) =>
                    changeBody(replaceWorkflow(draft.current, v))
                  }
                />
              ) : architectureData ? (
                <ArchitectureDocument
                  workspaceScope={workspace?.root || ""}
                  focusSource={searchTarget?.kind==="terraform" && searchTarget.file && searchTarget.line ? {file:searchTarget.file,line:searchTarget.line} : undefined}
                  focusResource={searchTarget?.kind==="terraform" && searchTarget.resource ? searchTarget.resource : sourceJump?.origin.page===active && sourceJump.origin.selection.kind==="architecture"?sourceJump.origin.selection.resource:undefined}
                  focusTemplate={catalogFocus?.id === active ? catalogFocus?.template : undefined}
                  key={JSON.stringify([workspace?.root, active])}
                  notes={notes}
                  saveReview={async (text) => {
                    if (readonly || !(await flush()))
                      throw Error(translate("검토 노트를 저장할 수 없습니다."));
                    const title = translate("Terraform 변경 검토");
                    const note = await api.create(
                      title,
                      withParent(
                        active,
                        "# " +
                          title +
                          ("\n\n" + translate("원본 캔버스 · [[")) +
                          active +
                          "]]\n\n" +
                          text,
                      ),
                    );
                    update(note);
                    select(note);
                    setEditorMode("blocks");
                    setEdit(true);
                  }}
                  saveFragment={async (name, text) => {
                    if (readonly || !(await flush()))
                      throw Error(translate("워크스페이스에 저장할 수 없습니다."));
                    update(await api.create(name, text));
                  }}
                  model={architectureData}
                  readonly={readonly}
                  onChange={(m) =>
                    changeBody(replaceArchitecture(draft.current, m))
                  }
                />
              ) : infraData ? (
                <InfrastructureDocument
                  key={active}
                  snapshot={infraData}
                  readonly={readonly}
                  onChange={(value) =>
                    changeBody(replaceInfrastructure(draft.current, value))
                  }
                  onCreateNote={async (title, content) => {
                    if (!(await flush())) return;
                    const origin = current.current?.id;
                    const n = await api.create(
                      title,
                      content +
                        (origin ? "\n\n[[" + origin + (translate("|인프라 문서]]") + "\n") : ""),
                    );
                    setWorkspace(await api.refresh());
                    select(n);
                    setEdit(false);
                  }}
                />
              ) : sheetData ? (
                <SheetTable
                  key={active}
                  focusRange={searchTarget?.kind==="sheet" ? searchTarget : sourceJump?.origin.page===active && sourceJump.origin.selection.kind==="sheets"?sourceJump.origin.selection:undefined}
                  workbook={sheetData}
                  readonly={readonly}
                  onChange={(book) =>
                    changeBody(replaceWorkbook(draft.current, book))
                  }
                  onNote={(title, content) => {
                    void (async () => {
                      if (!(await flush())) return;
                      await action(async () => {
                        const n = await api.create(title, content);
                        setWorkspace(await api.refresh());
                        select(n);
                        setEdit(false);
                      });
                    })();
                  }}
                />
              ) : edit && !readonly && editorMode === "blocks" ? (
                <Suspense
                  fallback={<p className="muted">{translate("편집기 불러오는 중…")}</p>}
                >
                  <BlockEditor
                    key={active}
                    page={{id:active,title:activeNote.title}}
                    value={body}
                    onChange={changeBody}
                    notes={notes}
                    onComposition={(v) => {
                      composing.current = v;
                      if (!v) void flush();
                    }}
                  />
                </Suspense>
              ) : edit && !readonly ? (
                <>
                  <div className="editor-toolbar" aria-label={translate("Markdown 서식")}>
                    <button
                      title={translate("굵게")}
                      aria-label={translate("굵게")}
                      onClick={() => insert("**", "**")}
                    >
                      <Bold size={16} />
                    </button>
                    <button
                      title={translate("소제목")}
                      aria-label={translate("소제목")}
                      onClick={() => insert("\n## ")}
                    >
                      <Heading2 size={17} />
                    </button>
                    <button
                      title={translate("할 일")}
                      aria-label={translate("할 일")}
                      onClick={() => insert("\n- [ ] ")}
                    >
                      <ListTodo size={17} />
                    </button>
                    <button
                      title={translate("노트 연결")}
                      aria-label={translate("노트 연결")}
                      onClick={() => insert("[[", "]]")}
                    >
                      <Link2 size={16} />
                    </button>
                    <button
                      title={translate("코드")}
                      aria-label={translate("코드")}
                      onClick={() => insert("`", "`")}
                    >
                      <Code2 size={16} />
                    </button>
                    <span>Markdown</span>
                  </div>
                  <textarea
                    ref={textarea}
                    className="editor"
                    aria-label={translate("노트 본문")}
                    value={body}
                    spellCheck={false}
                    onChange={(e) => changeBody(e.target.value)}
                    onCompositionStart={() => {
                      composing.current = true;
                    }}
                    onCompositionEnd={() => {
                      composing.current = false;
                      void flush();
                    }}
                    placeholder={translate("# 제목을 입력하세요")}
                  />
                  <div className="editor-hint">{translate("[[노트 제목]] 또는 [[노트 ID|표시 이름]]으로 연결 · Ctrl / ⌘ S 저장")}</div>
                </>
              ) : (
                <Markdown
                  body={body}
                  notes={notes}
                  jump={blockJump?.scope===workspace?.root && blockJump?.id===active?blockJump.jump:undefined}
                  onOpen={(id,block) => block?void navigateBlock(id,{block}):void navigate(id)}
                />
              )}
              <Attachments body={body} />
              {!isToolPage && <div className="document-end">
                <span className="document-tags">
                  {tags.map((t) => (
                    <span className="tag" key={t}>
                      #{t}
                    </span>
                  ))}
                </span>
                <span>{translate("{0}자", body.length.toLocaleString(language))}</span>
              </div>}
            </article>
            <aside className="context">
              <div className="context-heading">{translate("이 노트의 목차")}<List size={14} />
              </div>
              {outline}
              <div className="context-heading">{translate("주변 연결")}<span>{outgoing.length + backlinks.length}</span>
              </div>
              <Graph
                compact
                notes={notes}
                active={active}
                onOpen={(id) => void navigate(id)}
              />
              <button className="text-button" onClick={() => setView("graph")}>{translate("그래프 펼쳐보기")}<ArrowUpRight size={13} />
              </button>
              <div className="context-heading backlink-heading">{translate("이 노트를 언급한 문서")}<span>{backlinks.length}</span>
              </div>
              {backlinks.length ? (
                backlinks.map((n) => (
                  <button
                    className="backlink"
                    key={n.id}
                    onClick={() => void navigate(n.id)}
                  >
                    <span>
                      <FileText size={13} />
                      {n.title}
                    </span>
                    <small>
                      {n.body
                        .split("\n")
                        .find((l) => l.includes("[["))
                        ?.replace(/\[\[|\]\]/g, "")}
                    </small>
                  </button>
                ))
              ) : (
                <p className="muted small-text">{translate("다른 노트에서 이 노트를 연결하면 여기에 표시됩니다.")}</p>
              )}
              <div className="file-info">
                <HardDrive size={13} />
                <span title={activeNote.path}>{activeNote.path}</span>
              </div>
            </aside>
          </div>
        )}
      </main>
      <footer className="statusbar">
        <span>
          <HardDrive size={11} />
          {isDesktop ? (shared ? translate("조직 캐시") : translate("로컬 파일")) : translate("미리보기")}
          <i />
          Markdown
        </span>
        <span>
          {translate("{0}개 노트", notes.length)}<i />
          {isDesktop ? translate("SQLite 색인") : translate("브라우저 저장소")}
          <i />{translate("오프라인 사용 가능")}</span>
        <button onClick={() => setSettings(true)}>
          {theme === "dark" ? <Moon size={12} /> : <Sun size={12} />}{" "}
          {
            (
              {
                light: translate("화이트"),
                gray: translate("그레이"),
                dark: translate("다크"),
                system: translate("시스템"),
              } as const
            )[theme]
          }
        </button>
      </footer>
      {notice && (
        <div className="toast" role="status">
          <Check size={16} />
          {notice}
        </div>
      )}
      {collaborating && collaborationNote.current && (
        <Suspense
          fallback={<div className="overlay">{translate("공동 편집기 불러오는 중…")}</div>}
        >
          <CollaborationEditor
            registerGuard={registerCloseGuard}
            note={collaborationNote.current}
            onClose={() => {
              setCollaborating(false);
              void refresh();
            }}
            onCopy={(n) => {
              update(n);
              select(n);
              setCollaborating(false);
            }}
          />
        </Suspense>
      )}
      {organizationPanel && (
        <OrganizationPanel
          connectedWorkspace={shared ? workspace?.name : undefined}
          onClose={() => setOrganizationPanel(false)}
          onOpen={(w) => {
            setWorkspace(w);
            select(w?.notes[0]);
            setOrganizationPanel(false);
            setView("note");
            setEdit(false);
          }}
        />
      )}
      {architectureStart && (
        <ArchitectureStart
          onClose={() => setArchitectureStart(false)}
          onCreate={async (source, focusTemplate) => {
            const model = architectureName.current
              ? { ...source, title: architectureName.current }
              : source;
            if (!(await flush())) return;
            const n = await api.create(
              model.title,
              withParent(
                architectureParent.current,
                "# " + model.title + "\n\n" + encodeArchitecture(model) + "\n",
              ),
            );
            setCatalogFocus(focusTemplate ? {id:n.id,template:focusTemplate} : undefined);
            setWorkspace(await api.refresh());
            select(n);
            setView("note");
            setEdit(false);
            setArchitectureStart(false);
          }}
        />
      )}
      {infrastructureStart && (
        <InfrastructureStart
          onClose={() => setInfrastructureStart(false)}
          onCreate={async (snapshot) => {
            if (!(await flush())) return;
            const title =
              (translate("인프라 ·") + " ") +
              snapshot.source.slice(0, 160).replace(/[\r\n]/g, " ");
            const n = await api.create(
              title,
              "# " + title + "\n\n" + encodeInfrastructure(snapshot) + "\n",
            );
            setWorkspace(await api.refresh());
            select(n);
            setView("note");
            setEdit(false);
            setInfrastructureStart(false);
          }}
        />
      )}
      {permissions && activeNote && (
        <DocumentPermissions
          id={active}
          workspaceRole={workspace?.role}
          pageRole={activeNote.role}
          canManage={workspace?.role==="owner"}
          onClose={() => setPermissions(false)}
        />
      )}
      {recovery && (
        <VaultTools
          mode={recovery}
          readonly={readonly}
          note={current.current || undefined}
          onClose={() => setRecovery(null)}
          onRestored={(n) => {
            update(n);
            select(n);
            setRecovery(null);
            setView("note");
            setNotice(translate("노트를 복원했습니다."));
          }}
        />
      )}
      {workspaceViews && workspace && <WorkspaceViews organizer={organizer} notes={notes} active={active}
        close={()=>setWorkspaceViews(false)} open={id=>void navigate(id)}/>}
      {searchOpen && (
        <div className="overlay" onClick={() => setSearchOpen(false)}>
          <section
            className="dialog search-dialog"
            role="dialog"
            aria-modal="true"
            aria-labelledby="search-title"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="search-field">
              <Search size={20} />
              <label
                className="sr-only"
                id="search-title"
                htmlFor="search-input"
              >{translate("빠른 검색")}</label>
              <input
                id="search-input"
                autoFocus
                value={query}
                onChange={(e) => {
                  setResults([]);
                  setTargets([]);
                  setQuery(e.target.value);
                }}
                placeholder={translate("어떤 생각을 찾고 있나요?")}
              />
              <button
                className="icon-button"
                aria-label={translate("검색 닫기")}
                onClick={() => setSearchOpen(false)}
              >
                <X size={18} />
              </button>
            </div>
            <div className="search-results">
              {results.map((n) => (
                <button key={n.id} onClick={() => void navigate(n.id)}>
                  <FileText size={18} />
                  <span>
                    <strong>{n.title}</strong>
                    <small>
                      {n.body.replace(/[#\[\]*]/g, "").slice(0, 95)}
                    </small>
                  </span>
                  <ArrowUpRight size={15} />
                </button>
              ))}
              {targets.map((match,index)=><button key={match.note.id+":"+index} onClick={()=>void navigate(match.note.id,match.target)}>
                <Search size={15}/><span><strong>{match.note.title} · {match.label}</strong><small>{match.excerpt}</small></span><ArrowUpRight size={15}/>
              </button>)}
              {!results.length && !targets.length && <p>{translate("일치하는 노트가 없습니다.")}</p>}
            </div>
            <footer>{translate("제목과 본문에서 검색") + " "}<kbd>{translate("ESC 닫기")}</kbd>
            </footer>
          </section>
        </div>
      )}
      {reviewSearch && workspace && <WorkspaceReviewSearch scope={workspace.root} notes={notes} readonly={workspace.role==="reader"}
        close={()=>setReviewSearch(false)} open={entry=>{
          setReviewSearch(false);
          if(entry.kind==="office") void navigate(entry.session);
          else void action(()=>openReviewedAnswer({session:entry.session,id:entry.record.id,turn:entry.record.turn,runId:entry.record.runId}));
        }}/>}
      {settings === "license" && (
        <LicensePage
          close={() => setSettings(false)}
          back={() => {
            returningFromLicense.current = true;
            setSettings(true);
          }}
        />
      )}
      {settings === true && (
        <div className="overlay" onClick={() => setSettings(false)}>
          <section
            className="dialog settings-dialog"
            role="dialog"
            aria-modal="true"
            aria-labelledby="settings-title"
            onClick={(e) => e.stopPropagation()}
          >
            <header>
              <h2 id="settings-title">{translate("환경 설정")}</h2>
              <button
                className="icon-button"
                aria-label={translate("설정 닫기")}
                onClick={() => setSettings(false)}
              >
                <X size={20} />
              </button>
            </header>
            <div className="settings-search">
              <label htmlFor="settings-search">{translate("설정 검색")}</label>
              <input id="settings-search" type="search" value={settingsQuery} onChange={event => setSettingsQuery(event.target.value)} />
              {!!settingsTerms.length && <div className="settings-matches">
                {settingResults.length ? settingResults.map(entry => <button type="button" key={entry.target} onClick={() => {
                  setSettingsSection(entry.section);
                  setSettingsQuery("");
                  setSettingTarget(entry.target);
                }}>{translate(entry.label)}</button>) : <p role="status">{translate("일치하는 설정이 없습니다.")}</p>}
              </div>}
            </div>
            <nav className="settings-sections" aria-label={translate("환경 설정 항목")}>
              {settingsSections.filter(([id]) => id !== "xcode" || api.saveXcodeProfile).map(([id, label]) => (
                <button type="button" key={id} aria-pressed={settingsSection === id}
                  onClick={() => setSettingsSection(id)}>{translate(label)}</button>
              ))}
            </nav>
            <div className="settings-content" key={settingsSection}>
            {settingsSection === "xcode" && <XcodeDefaults />}
            {settingsSection === "general" && <>
            <label className="settings-language" htmlFor="settings-language">
              <span>{translate("앱 언어")}</span>
              <select id="settings-language" value={language} onChange={event => setLanguage(event.target.value === "en" ? "en" : "ko")}>
                <option value="ko" lang="ko">한국어</option>
                <option value="en" lang="en">English</option>
              </select>
            </label>
            <h3 id="settings-theme" tabIndex={-1}>{translate("화면 테마")}</h3>
            <div className="theme-options">
              {(["light", "gray", "dark", "system"] as const).map((t) => (
                <button
                  aria-pressed={theme === t}
                  className={`theme-option ${theme === t ? "chosen" : ""}`}
                  key={t}
                  onClick={() => setTheme(t)}
                >
                  <span className={`theme-preview theme-${t}`}>
                    <i />
                    <i />
                    <i />
                  </span>
                  <span>
                    {
                      (
                        {
                          light: translate("화이트"),
                          gray: translate("그레이"),
                          dark: translate("다크"),
                          system: translate("시스템"),
                        } as const
                      )[t]
                    }
                    {theme === t && <Check size={13} />}
                  </span>
                </button>
              ))}
            </div>
            <label className="settings-density">{translate("화면 밀도")}<select id="settings-density" value={density} onChange={event => {
                const next = event.target.value === "compact" ? "compact" : "normal";
                setDensity(next);
                localStorage.setItem("xdocs.density", next);
              }}><option value="normal">{translate("기본")}</option><option value="compact">{translate("컴팩트")}</option></select>
            </label>
            </>}
            {settingsSection === "workspace" && <>
            <h3 id="settings-vault" tabIndex={-1}>{translate("워크스페이스")}</h3>
            <p className="settings-path">
              {!isDesktop ? translate("브라우저 미리보기") : workspace?.root || translate("아직 연결된 폴더가 없습니다.")}
            </p>
            <div className="row">
              <button
                className="button"
                onClick={() => {
                  setSettings(false);
                  void openVault();
                }}
              >
                <FolderOpen size={15} />{translate("폴더 변경")}</button>
            </div>
            {!shared && (api.backupWorkspace || api.restoreBackupCopy) && <>
            <h3 className="settings-subheading" id="settings-backup" tabIndex={-1}>{translate("백업 및 복원")}</h3>
            <div className="row">
              {workspace && !shared && api.backupWorkspace && (
                <button
                  className="button"
                  onClick={async () => {
                    try {
                      if (!(await flush())) return;
                      const backup = await api.backupWorkspace!();
                      if (backup)
                        setNotice(
                          translate("{0}개 파일 검증 완료 · {1}", backup.count, backup.folder),
                        );
                    } catch (e) {
                      setError(String(e));
                    }
                  }}
                >
                  {translate("워크스페이스 백업")}
                </button>
              )}
              {workspace && !shared && api.restoreBackupCopy && (
                <button
                  className="button"
                  onClick={async () => {
                    try {
                      const copy = await api.restoreBackupCopy!();
                      if (copy)
                        setNotice(
                          translate("{0}개 파일 검증 · 복원 폴더: {1}", copy.count, copy.folder),
                        );
                    } catch (e) {
                      setError(String(e));
                    }
                  }}
                >{translate("새 폴더에 시험 복원")}</button>
              )}
            </div>
            {workspace && api.backupStatus && <BackupSettings key={workspace.root} scope={workspace.root} flush={flush}/>}

            </>}
            <h3 className="settings-subheading" id="settings-import" tabIndex={-1}>{translate("가져오기")}</h3>
              <button
                className="button"
                disabled={!workspace || !isDesktop || shared}
                onClick={() => {
                  setSettings(false);
                  void importNotes();
                }}
              >
                <Upload size={15} />{translate("Markdown / HTML 가져오기")}</button>
              {api.previewMarkdownFolder && !shared && <button type="button" className="button"
                disabled={!workspace || readonly || busy} onClick={() => { setSettings(false); void openMarkdownFolder(); }}>{translate("Markdown 폴더 가져오기")}</button>}
            </>}
            {settingsSection === "about" && <>
            <div className="license-setting">
              <h3>xdocs · {appVersion}</h3>
              <button
                id="license-button"
                className="button"
                onClick={() => setSettings("license")}
              >{translate("라이선스 정보")}</button>
            </div>
            {updateState && (
              <>
                <h3 id="settings-update" tabIndex={-1}>{translate("앱 업데이트 ·") + " "}{updateState.version}</h3>
                <p role="status">{updateState.message.startsWith("다운로드 ") && updateState.status === "downloading"
                  ? translate("다운로드 {0}%", updateState.message.slice("다운로드 ".length, -1))
                  : translate(updateState.message)}</p>
                {updateState.recovery && <details className="update-recovery">
                  <summary>{translate("마지막 업데이트 ·") + " "}{updateState.recovery.outcome==="installed"?translate("새 버전 실행"):updateState.recovery.outcome==="previous"?translate("이전 버전 유지"):translate("다른 버전 실행")}</summary>
                  <p>{translate("현재") + " "}{updateState.recovery.current}{" " + translate("· 설치 시도") + " "}{updateState.recovery.from} → {updateState.recovery.target}</p>
                  <small>{new Date(updateState.recovery.at).toLocaleString()}</small>
                  {api.dismissUpdateRecovery && <button type="button" disabled={updateState.status==="installing"}
                    onClick={()=>void action(async()=>setUpdateState(await api.dismissUpdateRecovery!()))}>{translate("확인 완료")}</button>}
                </details>}
                <div
                  className="row"
                  style={{ marginTop: 10, marginBottom: 20 }}
                >
                  <button
                    className="button"
                    disabled={
                      busy ||
                      ["checking", "downloading","installing"].includes(updateState.status)
                    }
                    onClick={() =>
                      void action(async () =>
                        setUpdateState(await api.checkUpdate!()),
                      )
                    }
                  >{translate("업데이트 확인")}</button>
                  {updateState.status === "available" && (
                    <button
                      className="button"
                      onClick={() =>
                        void action(async () =>
                          setUpdateState(await api.downloadUpdate!()),
                        )
                      }
                    >{translate("다운로드")}</button>
                  )}
                  {updateState.status === "ready" && (
                    <button
                      className="button"
                      onClick={async () => {
                        if (await flush())
                          await action(async () => api.installUpdate!());
                      }}
                    >{translate("저장하고 다시 시작")}</button>
                  )}
                </div>
              </>
            )}
            </>}
            {settingsSection === "organization" && <>
            <div className="planned">
              <Building2 size={19} />
              <div>
                <h3 id="settings-organization" tabIndex={-1}>{translate("조직 연결")}</h3>
                <p>{shared ? workspace?.name + (" " + translate("· 사용 중")) : translate("SSO로 조직 워크스페이스에 연결")}</p>
              </div>
              <button
                className="button"
                onClick={async () => {
                  if (await flush()) {
                    setSettings(false);
                    setOrganizationPanel(true);
                  }
                }}
              >{translate("연결 관리")}</button>
            </div>
            <p className="small-text">{translate("조직 문서는 기기의 별도 캐시와 변경 대기열에 저장됩니다.")}</p>
            </>}
            </div>
          </section>
        </div>
      )}
      {sheetImport && <SheetImportPreview source={sheetImport} close={result => {
        setSheetImport(undefined);
        if (!result) return;
        update(result.note);
        select(result.note);
        setView("note");
        setEdit(false);
        setNotice(result.warnings.join(" ") || translate("시트를 가져왔습니다."));
      }} />}
      {markdownFolder && <MarkdownFolderPreview preview={markdownFolder} close={imported => {
        setMarkdownFolder(undefined);
        if (!imported?.length) return;
        void action(async () => {
          const next = await api.refresh();
          setWorkspace(next);
          select(next.notes.find(note => note.id === imported[0].id) || imported[0]);
          setView("note");
          setEdit(false);
          setNotice(translate("{0}개 페이지를 가져왔습니다.", imported.length));
        });
      }} />}
      {sheetFolderReview && <SheetFolderReview review={sheetFolderReview} close={result => {
        setSheetFolderReview(undefined);
        if (!result) return;
        void action(async () => {
          setWorkspace(await api.refresh());
          if (result.note) { select(result.note); setView("note"); setEdit(false); }
          setNotice([translate("{0}개 페이지 갱신", result.saved), ...result.messages].join(" · "));
        });
      }} />}
    </div>
  );
}
