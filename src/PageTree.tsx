import { translate } from "./locale";
import {sessionStatus,type SessionActivity} from "./xcode-run";
import { useEffect, useLayoutEffect, useMemo, useState, useRef } from "react";
import { placePopup } from "./popup-position";
import {
  ChevronDown,
  ChevronRight,
  FileText,
  Folder,
  Workflow,
  Plus,
  MoreHorizontal,
  Table2,
  Terminal,
  Blocks,
  ScanSearch,
  Network,
  Layers,
  GitBranch,
  Boxes,
  Cloud,
  ListTree,
} from "lucide-react";
import type { Note } from "./types";
import { pageKind } from "../shared/page-kind.mjs";
import { isCanvas } from "./canvasPreview";
import { templates } from "../shared/workflows.mjs";
import {
  isFolderPage,
  orderBetween,
  pageOrder,
  withParent,
  parentHeader,
} from "../shared/page-parent.mjs";
type PageMove = { id: string; before: string; after: string };
type Entry = {
  key: string;
  name: string;
  page?: Note;
  parent?: Entry;
  children: Entry[];
};
function displayPath(entry: Entry) {
  const parts = [];
  for (let item: Entry | undefined=entry; item?.key; item=item.parent) parts.unshift(item.name);
  return parts.join(" / ");
}
function tree(notes: Note[]) {
  const root: Entry = { key: "", name: "", children: [] },
    folders = new Map([["", root]]);
  const pages = new Map<string, Entry>(
    notes.map((page) => [
      page.id,
      { key: "p:" + page.id, name: page.title, page, children: [] },
    ]),
  );
  for (const page of notes) {
    let path = "",
      dir = root;
    for (const segment of page.path
      .split(/[\\/]/)
      .slice(0, -1)
      .filter(Boolean)) {
      path += "/" + segment;
      if (!folders.has(path)) {
        const f = {
          key: "f:" + path,
          name: segment,
          parent: dir,
          children: [],
        };
        folders.set(path, f);
        dir.children.push(f);
      }
      dir = folders.get(path)!;
    }
    const entry = pages.get(page.id)!;
    const id = page.body.match(parentHeader)?.[1];
    let parent = id ? pages.get(id) : undefined;
    for (let n = parent; n; n = n.parent) {
      if (n === entry) {
        parent = undefined;
        break;
      }
    }
    entry.parent = parent || (id === "@" ? root : dir);
    entry.parent.children.push(entry);
  }
  for (const group of [...folders.values(), ...pages.values()])
    group.children.sort((a, b) => {
      if (!a.page || !b.page)
        return (
          Number(!!a.page) - Number(!!b.page) || a.name.localeCompare(b.name)
        );
      const x = pageOrder(a.page),
        y = pageOrder(b.page);
      return x < y ? -1 : x > y ? 1 : 0;
    });
  return { root, pages };
}
const icons: Record<string, typeof FileText> = {
  note: FileText,
  sheets: Table2,
  folder: Folder,
  xcode: Terminal,
  analyzer: ScanSearch,
  builder: Blocks,
  infra: Network,
  architecture: Layers,
  workflow: Workflow,
  actions: GitBranch,
  ansible: ListTree,
  jenkins: Boxes,
  cloudformation: Cloud,
};
export type PageKind =
  | "xcode"
  | "analyzer"
  | "builder"
  | "folder"
  | "sheet"
  | "note"
  | "architecture"
  | keyof typeof templates;
export default function PageTree({
  notes,
  active,
  readonly,
  onOpen,
  onCreate,
  onMove,
  onRename,
  onTrash,
  onTag,
  onQuickCreate,
  onQuickTemplate,
  runningPages,
  workspaceKey,
}: {
  notes: Note[];
  active: string;
  readonly: boolean;
  workspaceKey: string;
  runningPages: SessionActivity[];
  onQuickCreate: (kind:"note"|"xcode",parent?: string, directory?: string) => void;
  onQuickTemplate:(template:string,parent?:string,directory?:string)=>void;
  onTrash: (name: string, notes: Note[], folder: boolean) => void;
  onTag: (ids: string[], tag: string) => Promise<{ saved: number; failed: string[] }>;
  onRename: (note: Note) => void;
  onOpen: (id: string) => void;
  onMove: (id: string, expected: string, next: string) => Promise<boolean>;
  onCreate: (parent: string, kind: PageKind) => void;
}) {
  const phases = new Map(runningPages.map(item => [item.page, item]));
  const { root, pages } = useMemo(() => tree(notes), [notes]);
  const [closed, setClosed] = useState<Set<string>>(() => new Set());
  const limit = 100;
  const [menu, setMenu] = useState("");
  const preferenceKey = "xdocs.folderQuickCreate." + workspaceKey;
  const [sessionFolders,setSessionFolders] = useState<Set<string>>(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(preferenceKey) || "[]");
      return new Set(Array.isArray(saved) ? saved.filter(k => typeof k === "string") : []);
    } catch { return new Set(); }
  });
  const templateKey="xdocs.folderTemplates."+workspaceKey;
  const [folderTemplates,setFolderTemplates]=useState<Record<string,string>>(()=>{
    try {
      const saved=JSON.parse(localStorage.getItem(templateKey) || "{}");
      return saved && typeof saved==="object" && !Array.isArray(saved) ? saved : {};
    } catch {return {};}
  });
  function storeTemplate(folder:string,template:string) {
    const next={...folderTemplates};
    if(template)next[folder]=template;
    else delete next[folder];
    try {localStorage.setItem(templateKey,JSON.stringify(next));setFolderTemplates(next);}
    catch {setMessage(translate("기본 페이지 템플릿을 저장할 수 없습니다."));}
  }
  function configureFolder(key:string, sessions:boolean) {
    const next = new Set(sessionFolders);
    if (sessions) next.add(key); else next.delete(key);
    try {
      localStorage.setItem(preferenceKey,JSON.stringify([...next]));
      setSessionFolders(next);
      setMoving("");
    } catch { setMessage(translate("폴더 기본 동작을 저장할 수 없습니다.")); }
  }
  const activePath = useMemo(() => {
    const chain = [];
    for (let n = pages.get(active)?.parent; n && n !== root; n = n.parent)
      chain.push(n.key);
    return JSON.stringify(chain);
  }, [pages, root, active]);
  useEffect(() => {
    setMenu("");
    setMoving("");
    setClosed((prev) => {
      const next = new Set(prev);
      for (const key of JSON.parse(activePath)) next.delete(key);
      return next;
    });
  }, [active, activePath]);
  const rows: { entry: Entry; depth: number }[] = [];
  const stack = root.children.map((entry) => ({ entry, depth: 0 })).reverse();
  while (stack.length) {
    const row = stack.pop()!;
    rows.push(row);
    if (!closed.has(row.entry.key))
      for (let i = row.entry.children.length - 1; i >= 0; i--)
        stack.push({ entry: row.entry.children[i], depth: row.depth + 1 });
  }
  const idx = rows.findIndex((r) => r.entry.page?.id === active);
  const [page, setPage] = useState(0);
  const current = Math.min(
    page,
    Math.max(0, Math.ceil(rows.length / limit) - 1),
  );
  useEffect(() => {
    if (idx >= 0) setPage(Math.floor(idx / limit));
  }, [active, idx, limit]);
  function toggle(key: string) {
    setClosed((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }
  const [moving, setMoving] = useState(""),
    [message, setMessage] = useState("");
  const [bulkEnabled, setBulkEnabled] = useState(false);
  const [bulkPages, setBulkPages] = useState<Set<string>>(new Set());
  const [bulkFolder, setBulkFolder] = useState("@");
  const [bulkTag, setBulkTag] = useState("");
  const [bulkBusy, setBulkBusy] = useState(false);
  const popup = useRef<HTMLDivElement>(null);
  const popupTrigger = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => {
    if (!moving || !popup.current || !popupTrigger.current) return;
    const anchor = popupTrigger.current.getBoundingClientRect();
    placePopup(popup.current, anchor.right - popup.current.offsetWidth, anchor.bottom + 3, anchor.top - 3);
    popup.current.querySelector<HTMLElement>("button,select")?.focus({ preventScroll: true });
  }, [moving]);
  function closePopup() {
    setMoving("");
    popupTrigger.current?.focus({ preventScroll: true });
  }
  useEffect(() => {
    if (!moving) return;
    const dismiss = (ev: Event) => {
      if (!(
        ev.target instanceof Element &&
        ev.target.closest(".page-popup,.page-add")
      ))
        setMoving("");
    };
    document.addEventListener("pointerdown", dismiss);
    window.addEventListener("resize", dismiss);
    return () => {
      document.removeEventListener("pointerdown", dismiss);
      window.removeEventListener("resize", dismiss);
    };
  }, [moving]);
  const lock = useRef(false);
  const history = useRef<{ undo: PageMove[][]; redo: PageMove[][] }>({ undo: [], redo: [] });
  function allowed(source: Entry, target: Entry) {
    for (let n: Entry | undefined = target; n; n = n.parent)
      if (n === source) return false;
    return true;
  }
  async function savePositions(moves: PageMove[], action: "move" | "undo" | "redo" = "move") {
    if (lock.current || readonly) return false;
    moves = moves.filter(move => move.before !== move.after);
    if (!moves.length) return false;
    lock.current = true;
    const applied: PageMove[] = [];
    try {
      for (const original of action === "undo" ? moves.slice().reverse() : moves) {
        const move = action === "undo" ? { id:original.id, before:original.after, after:original.before } : original;
        if (!(await onMove(move.id, move.before, move.after))) throw Error(translate("페이지 위치가 변경되었습니다. 현재 트리를 확인하세요."));
        applied.push(move);
      }
      const { undo, redo } = history.current;
      if (action === "undo") redo.push(undo.pop()!);
      else if (action === "redo") undo.push(redo.pop()!);
      else { undo.push(moves); redo.length = 0; }
      setMoving("");
      setMessage("");
      return true;
    } catch (err) {
      let unreverted = 0;
      for (const move of applied.reverse()) {
        try { if (!(await onMove(move.id, move.after, move.before))) unreverted++; }
        catch { unreverted++; }
      }
      setMessage(unreverted ? translate("{0} {1}개 페이지를 되돌리지 못했습니다.", String(err), unreverted) : String(err));
      return false;
    } finally {
      lock.current = false;
    }
  }
  async function moveSelection() {
    if (bulkBusy || readonly) return;
    const dest = bulkFolder === "@" ? root : pages.get(bulkFolder);
    if (!dest || dest.page?.role === "reader") return;
    const selected = [...bulkPages].map(id => pages.get(id)).filter((entry): entry is Entry => Boolean(entry?.page && entry.page.role !== "reader"));
    const top = selected.filter(entry => {
      for (let parent = entry.parent; parent; parent = parent.parent)
        if (parent.page && bulkPages.has(parent.page.id)) return false;
      return true;
    });
    if (!top.length) return;
    if (top.some(entry => !allowed(entry, dest))) { setMessage(translate("선택한 폴더의 하위에는 이동할 수 없습니다.")); return; }
    setBulkBusy(true);
    try {
      const names = new Set(top.map(entry => entry.page!.id));
      const last = dest.children.filter(entry => entry.page && !names.has(entry.page.id)).at(-1)?.page;
      let prior = last && pageOrder(last);
      const moves = top.map(entry => {
        const note = entry.page!;
        const order = orderBetween(prior, undefined);
        prior = order;
        return { id:note.id, before:note.body.match(parentHeader)?.[0] || "", after:withParent(dest.page?.id ?? "@", "", order) };
      });
      if (await savePositions(moves)) {
        setBulkEnabled(false);
        setBulkPages(new Set());
      }
    } catch (cause) { setMessage(String(cause)); }
    finally { setBulkBusy(false); }
  }
  async function tagSelection() {
    const tag = bulkTag.trim().replace(/^#/, "");
    if (!/^[\p{L}\p{N}_-]{1,48}$/u.test(tag)) { setMessage(translate("공백 없이 글자, 숫자, 밑줄, 하이픈으로 태그를 입력하세요.")); return; }
    setBulkBusy(true);
    try {
      const { saved, failed } = await onTag([...bulkPages], tag);
      setMessage([translate("{0}개 페이지에 태그를 반영했습니다.", saved), failed.length ? translate("실패 · {0}", failed.join(", ")) : ""].filter(Boolean).join(" "));
    } catch (cause) { setMessage(String(cause)); }
    finally { setBulkBusy(false); }
  }
  function place(source: Entry, dest: Entry, index: number) {
    if (!source.page || source.page.role === "reader" || !allowed(source, dest))
      return;
    const siblings = dest.children.filter((n) => n.page && n !== source);
    const parent = dest.page?.id ?? (dest === root ? "@" : "");
    try {
      const order = orderBetween(
        siblings[index - 1]?.page && pageOrder(siblings[index - 1].page),
        siblings[index]?.page && pageOrder(siblings[index].page),
      );
      void savePositions([{ id:source.page.id, before:source.page.body.match(parentHeader)?.[0] || "", after:withParent(parent, "", order) }]);
    } catch (err) {
      setMessage(String(err));
    }
  }
  function append(source: Entry, dest: Entry) {
    place(
      source,
      dest,
      dest.children.filter((n) => n.page && n !== source).length,
    );
  }
  function togglePopup(button:HTMLButtonElement,key:string) {
    popupTrigger.current = button;
    setMenu("");
    setMoving(moving === key ? "" : key);
  }
  const [hint,setHint]=useState<{text:string;x:number;y:number}>();
  function showPath(button:HTMLButtonElement,entry:Entry) {
    const label=button.querySelector("span");
    if (!label || label.scrollWidth<=label.clientWidth) {setHint(undefined);return;}
    const rect=button.getBoundingClientRect();
    setHint({text:displayPath(entry),x:Math.min(rect.left,Math.max(8,window.innerWidth-300)),y:Math.max(8,Math.min(rect.bottom+3,window.innerHeight-84))});
  }
  return (
    <nav onScroll={()=>{ setHint(undefined); setMoving(""); }} className="note-list page-tree" aria-label={translate("보관함 페이지")} tabIndex={-1}
      onKeyDown={event => {
        if (readonly || event.defaultPrevented || !(event.ctrlKey || event.metaKey) || event.altKey ||
          (event.target instanceof HTMLElement && (event.target.isContentEditable || event.target.closest("input, textarea, select")))) return;
        if (event.key.toLowerCase() !== "z") return;
        const redo = event.shiftKey;
        const move = history.current[redo ? "redo" : "undo"].at(-1);
        if (!move) return;
        event.preventDefault();
        if (!event.repeat) void savePositions(move, redo ? "redo" : "undo");
      }}>
      {!readonly && notes.length > 1 && <div className="tree-bulk">
        <button type="button" aria-pressed={bulkEnabled} onClick={() => {
          setBulkEnabled(!bulkEnabled); setBulkPages(new Set()); setBulkFolder("@");
        }} disabled={bulkBusy}>{bulkEnabled ? translate("여러 페이지 선택 닫기") : translate("여러 페이지 선택")}</button>
        {bulkEnabled && <div className="tree-bulk-controls">
          <span aria-live="polite">{bulkPages.size}{translate("개 선택")}</span>
          {[...bulkPages].some(id => { const note = pages.get(id)?.page; return note && isFolderPage(note); }) && <small>{translate("폴더를 이동하면 하위 페이지도 함께 이동합니다.")}</small>}
          <label>{translate("이동할 폴더")}<select value={bulkFolder} disabled={bulkBusy} onChange={event => setBulkFolder(event.target.value)}>
            <option value="@">{translate("개인 보관함")}</option>{[...pages.values()].filter(entry => entry.page && isFolderPage(entry.page) && entry.page.role !== "reader").map(entry =>
              <option value={entry.page!.id} key={entry.key}>{displayPath(entry)}</option>)}
          </select></label>
          <button type="button" disabled={!bulkPages.size || bulkBusy} onClick={() => void moveSelection()}>{translate("선택한 페이지 이동")}</button>
          <label>{translate("일괄 태그")}<input value={bulkTag} maxLength={49} disabled={bulkBusy} onChange={event => setBulkTag(event.target.value)} /></label>
          <button type="button" disabled={!bulkPages.size || bulkBusy || !bulkTag.trim()} onClick={() => void tagSelection()}>{translate("선택한 페이지에 태그 추가")}</button>
        </div>}
      </div>}
      {rows
        .slice(current * limit, (current + 1) * limit)
        .map(({ entry: e, depth }) => {
          const n = e.page,
            open = !closed.has(e.key),
            folder = !n || isFolderPage(n),
            quickLabel = notes.some(note=>note.id===folderTemplates[e.key] && !isFolderPage(note)) ? translate("기본 템플릿으로 추가") : sessionFolders.has(e.key) ? translate("새 xcode 세션") : translate("새 노트"),
            kind = folder ? "folder" : pageKind(n!),
            Icon = icons[kind] || FileText;
          const activity = n && phases.get(n.id);
          const {state:status, label:statusLabel,badge} = sessionStatus(activity || undefined);
          return (
            <div key={e.key} style={{ paddingLeft: Math.min(depth, 10) * 12 }}>
              <div
                onDragLeave={(ev) => {
                  if (!ev.currentTarget.contains(ev.relatedTarget as Node))
                    delete ev.currentTarget.dataset.drop;
                }}
                onDragEnd={() =>
                  document
                    .querySelectorAll(".page-row[data-drop]")
                    .forEach((el) => el.removeAttribute("data-drop"))
                }
                onDragStart={(ev) => {
                  if (n)
                    ev.dataTransfer.setData("application/x-xdocs-page", n.id);
                }}
                onDragOver={(ev) => {
                  if (
                    n &&
                    !readonly &&
                    ev.dataTransfer.types.includes("application/x-xdocs-page")
                  ) {
                    ev.preventDefault();
                    const rect = ev.currentTarget.getBoundingClientRect(),
                      ratio = (ev.clientY - rect.top) / rect.height;
                    ev.currentTarget.dataset.drop =
                      ratio < 0.23
                        ? "before"
                        : ratio > 0.77
                          ? "after"
                          : "inside";
                  }
                }}
                onDrop={(ev) => {
                  ev.preventDefault();
                  const source = pages.get(
                    ev.dataTransfer.getData("application/x-xdocs-page"),
                  );
                  const mode = ev.currentTarget.dataset.drop;
                  delete ev.currentTarget.dataset.drop;
                  if (!source || source === e || !n || readonly) return;
                  ev.currentTarget.closest("nav")?.focus({ preventScroll: true });
                  if (mode === "before" || mode === "after") {
                    const dest = e.parent!;
                    if (dest.key.startsWith("f:") && dest !== source.parent) {
                      setMessage(
                        translate("파일 폴더 사이에서는 대상 페이지 안으로 끌어 이동하세요."),
                      );
                      return;
                    }
                    const index = dest.children
                      .filter((t) => t.page && t !== source)
                      .indexOf(e);
                    place(source, dest, index + Number(mode === "after"));
                  } else append(source, e);
                }}
                className={"page-row " + (n?.id === active ? "current" : "")}
              >
                {e.children.length > 0 ? (
                  <button
                    className="page-toggle"
                    aria-label={e.name + (open ? (" " + translate("접기")) : (" " + translate("펼치기")))}
                    aria-expanded={open}
                    onClick={() => toggle(e.key)}
                  >
                    {open ? (
                      <ChevronDown size={13} />
                    ) : (
                      <ChevronRight size={13} />
                    )}
                  </button>
                ) : (
                  <span className="page-toggle" />
                )}
                <button
                  data-entry-key={e.key}
                  onFocus={event=>showPath(event.currentTarget,e)} onBlur={()=>setHint(undefined)}
                  onMouseEnter={event=>showPath(event.currentTarget,e)} onMouseLeave={()=>setHint(undefined)}
                  aria-description={[displayPath(e),kind==="xcode"?statusLabel:""].filter(Boolean).join(" · ")}
                  onKeyDown={event => {
                    const key = event.key;
                    const tree = event.currentTarget.closest("nav")!;
                    const index = rows.findIndex(row => row.entry === e);
                    let next = index;
                    if (key === "ArrowDown") next++;
                    else if (key === "ArrowUp") next--;
                    else if (key === "ArrowRight") {
                      if (e.children.length && !open) toggle(e.key);
                      else if (e.children.length) next++;
                    } else if (key === "ArrowLeft") {
                      if (open && e.children.length) toggle(e.key);
                      else next = rows.findIndex(row => row.entry === e.parent);
                    } else if (key === "F2" && n && !readonly && n.role !== "reader") onRename(n);
                    else if (key === "F10" && event.shiftKey) {
                      event.currentTarget.parentElement?.querySelector<HTMLButtonElement>("[data-page-menu]")?.click();
                    } else return;
                    event.preventDefault();
                    if (next !== index && rows[next]) {
                      setPage(Math.floor(next / limit));
                      const dest = rows[next].entry.key;
                      requestAnimationFrame(() => tree.querySelector<HTMLButtonElement>(`[data-entry-key="${CSS.escape(dest)}"]`)?.focus());
                    }
                  }}
                  draggable={!!n && !readonly && n.role !== "reader"}
                  className="nav-item note-item"
                  title={
                    n
                      ? (isFolderPage(n)
                          ? (translate("폴더 ·") + " ")
                          : isCanvas(n)
                            ? (translate("캔버스 ·") + " ")
                            : (translate("노트 ·") + " ")) + n.path
                      : e.name
                  }

                  aria-current={n?.id === active ? "page" : undefined}
                  aria-pressed={bulkEnabled && n && n.role !== "reader" ? bulkPages.has(n.id) : undefined}
                  onClick={() => {
                    if (bulkEnabled && n && n.role !== "reader" && !bulkBusy) {
                      setBulkPages(items => {
                        const updated = new Set(items);
                        if (updated.has(n.id)) updated.delete(n.id); else updated.add(n.id);
                        return updated;
                      });
                    } else if (n && !isFolderPage(n)) onOpen(n.id);
                    else toggle(e.key);
                  }}
                >
                  <Icon size={15} />
                  <span>{e.name}</span>
                  {kind === "xcode" && badge && <small className="session-queue-count" aria-hidden="true">{badge}</small>}
                  {kind === "xcode" && (
                    <i className="session-state-dot" data-state={status} title={statusLabel} aria-hidden="true" />
                  )}
                </button>
                {!readonly && n?.role !== "reader" && (
                  <button
                    className="page-add"
                    data-page-menu
                    title={translate("페이지 메뉴")}
                    aria-label={e.name + (" " + translate("페이지 메뉴"))}
                    aria-expanded={moving === e.key}
                    onClick={event => togglePopup(event.currentTarget,e.key)}
                  >
                    <MoreHorizontal size={15} />
                  </button>
                )}
                {!readonly && n?.role !== "reader" && (
                  <button
                    className="page-add"
                    title={folder ? quickLabel : translate("하위 페이지 추가")}
                    aria-label={
                      e.name + (folder ? " " + quickLabel : (" " + translate("하위 페이지 추가")))
                    }
                    onClick={() => {
                      setMoving("");
                      if (folder && notes.some(note=>note.id===folderTemplates[e.key] && !isFolderPage(note)))
                        onQuickTemplate(folderTemplates[e.key],n?.id,n ? undefined : e.key.slice(3));
                      else if (folder)
                        onQuickCreate(sessionFolders.has(e.key) ? "xcode" : "note", n?.id, n ? undefined : e.key.slice(3));
                      else if (n) setMenu(menu === n.id ? "" : n.id);
                    }}
                  >
                    <Plus size={14} />
                  </button>
                )}
                {folder && !readonly && n?.role !== "reader" && <button className="page-add"
                  title={translate("폴더 추가 옵션")} aria-label={e.name+(" " + translate("추가 옵션"))} aria-expanded={moving === "options:"+e.key}
                  onClick={event => togglePopup(event.currentTarget,"options:"+e.key)}><ChevronDown size={12}/></button>}
              </div>
              {moving === e.key && (
                <div
                  className="page-move page-popup"
                  role="group"
                  aria-label={e.name + (" " + translate("작업"))}
                  ref={popup}
                  onKeyDown={(ev) => {
                    if (ev.key === "Escape") {
                      ev.stopPropagation();
                      closePopup();
                    }
                  }}
                >
                  {n && (
                    <button
                      onClick={() => {
                        setMoving("");
                        onRename(n);
                      }}
                    >
                      {folder ? translate("폴더 이름 변경") : translate("이름 변경")}
                    </button>
                  )}
                  <button
                    onClick={() => {
                      setMoving("");
                      const items: Note[] = [];
                      const stack = [e];
                      while (stack.length) {
                        const item = stack.pop()!;
                        if (item.page) items.push(item.page);
                        if (folder) stack.push(...item.children);
                      }
                      onTrash(e.name, items.reverse(), folder);
                    }}
                  >{translate("휴지통으로 이동")}</button>
                </div>
              )}
              {moving === "options:"+e.key && <div className="page-popup" ref={popup} role="group" aria-label={translate("폴더 추가 옵션")}
                onKeyDown={event => { if (event.key === "Escape") { event.stopPropagation(); closePopup(); } }}>
                <label>{translate("+ 기본 동작")}<select aria-label={translate("+ 기본 동작")} value={sessionFolders.has(e.key) ? "xcode" : "note"}
                    onChange={event => configureFolder(e.key,event.target.value === "xcode")}>
                    <option value="note">{translate("새 노트")}</option><option value="xcode">{translate("새 xcode 세션")}</option>
                  </select>
                </label>
                <label>{translate("기본 페이지 템플릿")}<select aria-label={translate("기본 페이지 템플릿")} value={folderTemplates[e.key] || ""} onChange={event=>storeTemplate(e.key,event.target.value)}>
                    <option value="">{translate("사용 안 함")}</option>
                    {notes.filter(note=>!isFolderPage(note)).map(note=><option key={note.id} value={note.id}>{note.title}</option>)}
                  </select>
                </label>
                {n && <button onClick={() => {setMoving("");setMenu(n.id);}}>{translate("하위 페이지 추가")}</button>}
              </div>}
              {n && menu === n.id && (
                <select
                  autoFocus
                  className="nav-item"
                  aria-label={translate("하위 페이지 유형")}
                  value=""
                  onChange={(e) => {
                    const kind = e.target.value as PageKind;
                    if (kind) {
                      setMenu("");
                      onCreate(n.id, kind);
                    }
                  }}
                >
                  <option value="">{translate("하위 페이지 유형 선택")}</option>
                  <option value="folder">{translate("폴더")}</option>
                  <option value="note">{translate("노트")}</option>
                  <option value="sheet">{translate("시트 테이블")}</option>
                  <option value="xcode">{translate("xcode 세션")}</option>
                  <option value="analyzer">Analyzer</option>
                  <option value="builder">Harness</option>
                  <option value="architecture">{translate("xinfra 캔버스")}</option>
                  {Object.entries(templates).map(([k, t]) => (
                    <option key={k} value={k}>
                      {t.label}
                    </option>
                  ))}
                </select>
              )}
            </div>
          );
        })}
      {hint && <div className="tree-path-hint" role="tooltip" style={{left:hint.x,top:hint.y}}>{hint.text}</div>}
      {message && <p role="alert">{message}</p>}
      {!notes.length && (
        <p className="sidebar-empty">{translate("첫 페이지를 만들어 보세요.")}</p>
      )}
      {rows.length > limit && (
        <div className="sheet-pages">
          <button disabled={!current} onClick={() => setPage(current - 1)}>{translate("이전")}</button>
          <span>
            {current + 1} / {Math.ceil(rows.length / limit)}
          </span>
          <button
            disabled={(current + 1) * limit >= rows.length}
            onClick={() => setPage(current + 1)}
          >{translate("다음")}</button>
        </div>
      )}
    </nav>
  );
}
