import { getLanguage, translate } from "./locale";
import {coordinates} from "./workspace-input";
import { usePaneHeight } from "./usePaneHeight";
import { placePopup } from "./popup-position";
import CompactActions from "./CompactActions";
import SheetExport from "./SheetExport";
import SheetSchema from "./SheetSchema";
import { sheetRowAt, sheetRowOffsets } from "./sheet-row-layout";
import { readSheetView, saveSheetView, sheetRowsInView, summarizeCells, type SheetView, type SortOrder } from "./sheet-view";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Plus, Copy, Search, X, ChevronLeft, ChevronRight, FileText, Trash2 } from "lucide-react";
import {
  parseDelimited,
  toTSV,
  validateWorkbook,
  sheetMarkdown,
} from "../shared/tabular.mjs";
export interface SheetBook {
  version: 1;
  sheets: {
    id: string;
    name: string;
    firstRowHeader?: boolean;
    rows: string[][];
  }[];
}
type Sheet = SheetBook["sheets"][number];
type Cell = [number, number];
type Selection = { anchor: Cell; end: Cell };
type SheetEdit = {
  first: number;
  before: string[][];
  after: string[][];
  beforeHeader: Sheet["firstRowHeader"];
  afterHeader: Sheet["firstRowHeader"];
  beforeSelection: Selection;
  afterSelection: Selection;
  size: number;
};
type PasteReview = { sheet: string; expected: string; startColumn: number; rows: number[]; cells: string[][]; overwritten: number; blanks: number; newRows: number; newColumns: number };
const historyLimit = 12_000_000;

export default function SheetTable({
  workbook,focusRange,
  onChange,
  onNote,
  readonly = false,
}: {
  workbook: SheetBook;
  focusRange?:{sheet:string;range:string};
  onChange: (book: SheetBook) => void;
  onNote: (title: string, body: string) => void;
  readonly?: boolean;
}) {
  const [active, setActive] = useState(workbook.sheets[0].id),
    [message, setMessage] = useState("");
  const [anchor, setAnchor] = useState<[number, number]>([0, 0]),
    [end, setEnd] = useState<[number, number]>([0, 0]);
  const sheet =
    workbook.sheets.find((s) => s.id === active) || workbook.sheets[0];
  const columns = Math.max(4, ...sheet.rows.map((r) => r.length)),
    rowCount = Math.max(1, sheet.rows.length);
  const headerRows = sheet.firstRowHeader ? 1 : 0;
  const [viewPreferences, setViewPreferences] = useState<Record<string, SheetView>>({});
  const [ignoredFilter, setIgnoredFilter] = useState(false);
  const [pasteReview, setPasteReview] = useState<PasteReview>();
  const [clearBlankCells, setClearBlankCells] = useState(false);
  const [includeHiddenRows, setIncludeHiddenRows] = useState(false);
  const [showSummary, setShowSummary] = useState(false);
  const [frozenOrder, setFrozenOrder] = useState<number[] | undefined>(undefined);
  const preferences = useMemo(() => viewPreferences[sheet.id] ?? readSheetView(sheet.id), [sheet.id, viewPreferences]);
  const filter = ignoredFilter ? undefined : preferences.filter;
  const bodyRows = useMemo(() => frozenOrder ?? sheetRowsInView(sheet.rows, headerRows, preferences.sort, filter),
    [sheet.rows, headerRows, preferences.sort, filter, frozenOrder]);
  const orderedRows = useMemo(() => headerRows ? [0, ...bodyRows] : bodyRows, [headerRows, bodyRows]);
  const rowRanks = useMemo(() => new Map(orderedRows.map((r, index) => [r, index])), [orderedRows]);
  const dataRowCount = sheet.rows.length ? bodyRows.length : 0;
  const rowOffsets = useMemo(() => sheetRowOffsets(sheet.rows, bodyRows), [sheet.rows, bodyRows]);
  const [view, setView] = useState({ top: 0, height: 400, left: 0, width: 800 });
  const firstVisible = sheetRowAt(rowOffsets, view.top);
  const firstRendered = Math.max(0, firstVisible - 8);
  const lastRendered = Math.min(rowOffsets.length - 1, sheetRowAt(rowOffsets, view.top + view.height) + 9);
  const startRank = rowRanks.get(anchor[0]) ?? 0, endRank = rowRanks.get(end[0]) ?? startRank;
  const selectedRows = useMemo(() => orderedRows.slice(Math.min(startRank, endRank), Math.max(startRank, endRank) + 1),
    [orderedRows, startRank, endRank]);
  const selectedRowSet = useMemo(() => new Set(selectedRows), [selectedRows]);
  const minC = Math.min(anchor[1], end[1]),
    maxC = Math.max(anchor[1], end[1]);
  const selection = (includeHidden = false) => {
    let rows = selectedRows;
    if (includeHidden && filter && selectedRows.length) {
      const first = orderedRows.length === selectedRows.length ? 0 : Math.min(...selectedRows);
      const last = orderedRows.length === selectedRows.length ? rowCount - 1 : Math.max(...selectedRows);
      rows = Array.from({ length:last-first+1 }, (_, i) => first+i);
    }
    return rows.map(r =>
      Array.from(
        { length: maxC - minC + 1 },
        (_, c) => sheet.rows[r]?.[c + minC] || "",
      ),
    );
  };
  const summary = showSummary ? summarizeCells(selection()) : undefined;
  const formatNumber = (value: number) => Number.isFinite(value) ? new Intl.NumberFormat(undefined, { maximumFractionDigits: 8 }).format(value) : translate("표시 범위 초과");
  const columnWidths = Array.from({ length: columns }, (_, c) => preferences.widths[c] ?? 145);
  const widthOffsets = [41];
  for (const width of columnWidths) widthOffsets.push(widthOffsets.at(-1)! + width);
  const requestedPins = Math.min(preferences.pinned, columns);
  let pinned = requestedPins;
  while (pinned > 0 && widthOffsets[pinned] > Math.max(0, view.width - 100)) pinned--;
  const pinWidth = pinned ? widthOffsets[pinned] : 0;
  const firstColumn = Math.max(pinned, sheetRowAt(widthOffsets, view.left + pinWidth) - 2);
  const lastColumn = Math.min(columns, sheetRowAt(widthOffsets, view.left + view.width) + 3);
  const dataColumns = [
    ...Array.from({ length: pinned }, (_, column) => column),
    ...Array.from({ length: Math.max(0, lastColumn - firstColumn) }, (_, column) => firstColumn + column),
  ];
  const layoutColumns: { column: number; span?: number }[] = [];
  let nextColumn = 0;
  for (const column of dataColumns) {
    if (column > nextColumn) layoutColumns.push({ column: nextColumn, span: column - nextColumn });
    layoutColumns.push({ column });
    nextColumn = column + 1;
  }
  if (nextColumn < columns) layoutColumns.push({ column: nextColumn, span: columns - nextColumn });
  const [viewColumn, setViewColumn] = useState(0);
  const settingsColumn = Math.min(viewColumn, columns - 1);
  function updatePreferences(next: SheetView, reset = false) {
    setViewPreferences(values => ({ ...values, [sheet.id]: next }));
    try { saveSheetView(sheet.id, next); }
    catch { setMessage(translate("시트 보기 설정을 이 기기에 저장하지 못했습니다.")); }
    if (reset) {
      setIgnoredFilter(false);
      setFrozenOrder(undefined);
      resetViewport();
    }
  }
  const history = useRef<{ sheet: string; expected: string; undo: SheetEdit[]; redo: SheetEdit[] } | undefined>(undefined);
  function commit(next: SheetBook) {
    try {
      validateWorkbook(next);
      onChange(next);
      setMessage("");
      return true;
    } catch (e) {
      setMessage(String(e));
      return false;
    }
  }
  function saveSheet(next: Sheet) {
    return commit({ ...workbook, sheets: workbook.sheets.map(s => s.id === sheet.id ? next : s) });
  }
  function editSheet(next: Sheet, afterSelection: Selection = { anchor, end }) {
    let first = 0;
    while (first < sheet.rows.length && first < next.rows.length && sheet.rows[first] === next.rows[first]) first++;
    let beforeEnd = sheet.rows.length, afterEnd = next.rows.length;
    while (beforeEnd > first && afterEnd > first && sheet.rows[beforeEnd - 1] === next.rows[afterEnd - 1]) {
      beforeEnd--;
      afterEnd--;
    }
    const before = sheet.rows.slice(first, beforeEnd), after = next.rows.slice(first, afterEnd);
    if (!before.length && !after.length && next.firstRowHeader === sheet.firstRowHeader) return false;
    if (!saveSheet(next)) return false;
    const expected = JSON.stringify(sheet);
    const h = history.current?.sheet === sheet.id && history.current.expected === expected
      ? history.current : { sheet: sheet.id, expected, undo: [], redo: [] };
    h.expected = JSON.stringify(next);
    h.redo = [];
    h.undo.push({ first, before, after, beforeHeader: sheet.firstRowHeader, afterHeader: next.firstRowHeader,
      beforeSelection: { anchor, end }, afterSelection, size: JSON.stringify([before, after]).length });
    let size = h.undo.reduce((total, entry) => total + entry.size, 0);
    while (h.undo.length > 1 && (h.undo.length > 50 || size > historyLimit)) size -= h.undo.shift()!.size;
    history.current = h;
    return true;
  }
  function updateCell(r: number, c: number, value: string) {
    if ((sheet.rows[r]?.[c] || "") === value) return;
    if ((preferences.sort || filter) && !frozenOrder) setFrozenOrder(bodyRows);
    const rows = sheet.rows.slice();
    while (rows.length <= r) rows.push([]);
    rows[r] = rows[r].slice();
    while (rows[r].length <= c) rows[r].push("");
    rows[r][c] = value;
    editSheet({ ...sheet, rows });
  }
  function paste(text: string) {
    try {
      const cells: string[][] = parseDelimited(text);
      let added = rowCount;
      const rows = cells.map((_, i) => orderedRows[startRank + i] ?? added++);
      let overwritten = 0, blanks = 0;
      cells.forEach((row, r) => row.forEach((value, c) => {
        const existing = sheet.rows[rows[r]]?.[c + anchor[1]];
        if (existing && existing !== value) value ? overwritten++ : blanks++;
      }));
      const newRows = added - rowCount;
      const newColumns = Math.max(0, ...cells.map(row => row.length + anchor[1] - columns));
      const next: PasteReview = { sheet:sheet.id, expected:JSON.stringify(sheet), startColumn:anchor[1], rows, cells, overwritten, blanks, newRows, newColumns };
      if (overwritten || blanks || newRows || newColumns) {
        setClearBlankCells(false);
        setPasteReview(next);
      } else applyPaste(next, false);
    } catch (e) {
      setMessage(String(e));
    }
  }
  function applyPaste(review: PasteReview, clearBlanks: boolean) {
    if (readonly || review.sheet !== sheet.id || review.expected !== JSON.stringify(sheet)) {
      setPasteReview(undefined);
      setMessage(translate("시트 내용이 바뀌었습니다. 대상 셀을 확인하고 다시 붙여넣으세요."));
      return;
    }
    const rows = sheet.rows.slice();
    review.cells.forEach((row, r) => {
      const target = review.rows[r];
      while (rows.length <= target) rows.push([]);
      rows[target] = rows[target].slice();
      row.forEach((value, offset) => {
        const column = review.startColumn + offset;
        if (!value && !clearBlanks && rows[target][column]) return;
        while (rows[target].length <= column) rows[target].push("");
        rows[target][column] = value;
      });
    });
    if (editSheet({ ...sheet, rows })) setPasteReview(undefined);
  }
  function rename() {
    const name = prompt(translate("시트 이름"), sheet.name)?.trim();
    if (name)
      commit({
        ...workbook,
        sheets: workbook.sheets.map((s) =>
          s.id === sheet.id ? { ...s, name } : s,
        ),
      });
  }
  function add() {
    const id = crypto.randomUUID();
    commit({
      ...workbook,
      sheets: [
        ...workbook.sheets,
        {
          id,
          name: translate("시트 {0}", workbook.sheets.length + 1),
          rows: Array.from({length:10},()=>["","","",""]),
        },
      ],
    });
    setActive(id);
    setIgnoredFilter(false);
    setFrozenOrder(undefined);
    resetViewport();
    setAnchor([0, 0]);
    setEnd([0, 0]);
  }
  const letter = (n: number) => {
    let label = "";
    for (n++; n; n = Math.floor((n - 1) / 26))
      label = String.fromCharCode(65 + ((n - 1) % 26)) + label;
    return label;
  };
  const editing = useRef<HTMLTextAreaElement | null>(null);
  const pointer = useRef<number | null>(null);
  const viewport = useRef<HTMLDivElement>(null);
  usePaneHeight(viewport);
  function measureViewport() {
    const el = viewport.current;
    if (!el) return;
    const next = { top: el.scrollTop, height: el.clientHeight, left: el.scrollLeft, width: el.clientWidth };
    setView(old => old.top === next.top && old.height === next.height && old.left === next.left && old.width === next.width ? old : next);
  }
  function resetViewport() {
    viewport.current?.scrollTo(0, 0);
    measureViewport();
  }
  useLayoutEffect(() => {
    const el = viewport.current;
    if (!el) return;
    const observer = new ResizeObserver(measureViewport);
    observer.observe(el);
    measureViewport();
    return () => observer.disconnect();
  }, []);
  const [reveal, setReveal] = useState<{ row: number; column: number; focus: boolean }>();
  useLayoutEffect(() => {
    const el = viewport.current;
    if (!reveal || !el) return;
    const headerHeight = el.querySelector("thead")?.getBoundingClientRect().height || 33;
    if (reveal.row >= headerRows) {
      const position = rowRanks.get(reveal.row);
      if (position === undefined) return;
      const row = position - headerRows;
      const start = rowOffsets[row], end = rowOffsets[row + 1];
      if (start !== undefined && end !== undefined) {
        if (start < el.scrollTop) el.scrollTop = start;
        else if (end + headerHeight > el.scrollTop + el.clientHeight)
          el.scrollTop = end + headerHeight - el.clientHeight;
      }
    }
    if (reveal.column >= pinned) {
      const start = widthOffsets[reveal.column], end = widthOffsets[reveal.column + 1];
      if (start < el.scrollLeft + pinWidth) el.scrollLeft = start - pinWidth;
      else if (end > el.scrollLeft + el.clientWidth) el.scrollLeft = end - el.clientWidth;
    }
    measureViewport();
    const cell = el.querySelector<HTMLTextAreaElement>(`textarea[data-row="${reveal.row}"][data-column="${reveal.column}"]`);
    if (!cell) return;
    cell.scrollIntoView({ block: "nearest", inline: "nearest", container: "nearest" } as ScrollIntoViewOptions);
    if (reveal.focus) cell.focus({ preventScroll: true });
    setReveal(undefined);
  }, [reveal, rowOffsets, rowRanks, firstRendered, lastRendered, headerRows, firstColumn, lastColumn, pinned, pinWidth]);
  const frame = useRef<number | null>(null);
  const position = useRef<{x:number; y:number} | null>(null);

  function stopDrag() {
    pointer.current = null;
    position.current = null;
    if (frame.current !== null) cancelAnimationFrame(frame.current);
    frame.current = null;
  }
  useEffect(() => {
    window.addEventListener("blur", stopDrag);
    return () => { window.removeEventListener("blur", stopDrag); stopDrag(); };
  }, [sheet.id]);

  function updateDrag(scroll: boolean) {
    const el = viewport.current;
    if (!el || pointer.current === null || !position.current) return;
    const rect = el.getBoundingClientRect();
    const left = Math.max(0, rect.left + el.clientLeft);
    const top = Math.max(0, rect.top + el.clientTop);
    const right = Math.min(innerWidth, rect.left + el.clientLeft + el.clientWidth);
    const bottom = Math.min(innerHeight, rect.top + el.clientTop + el.clientHeight);
    if (right <= left || bottom <= top) return;
    const { x, y } = position.current;
    function step(value: number, low: number, high: number) {
      const band = Math.min(40, (high - low) / 3);
      if (value < low + band) return -Math.ceil(18 * Math.min(1, (low + band - value) / band));
      if (value > high - band) return Math.ceil(18 * Math.min(1, (value - high + band) / band));
      return 0;
    }
    const dx = step(x, left, right), dy = step(y, top, bottom);
    if (scroll) { el.scrollBy(dx, dy); measureViewport(); }
    const hitX = Math.max(left + 1, Math.min(x, right - 1));
    const header = el.querySelector("thead th");
    const topCell = header && (el.scrollTop > 0 || !sheet.firstRowHeader)
      ? Math.max(top, header.getBoundingClientRect().bottom) : top;
    const hitY = Math.min(bottom - 1, Math.max(topCell + 1, y));
    const table = el.querySelector("table");
    if (table) {
      const headerHit = sheet.firstRowHeader && header && hitY < header.getBoundingClientRect().bottom;
      const rows = Array.from(table.tBodies[0].rows).filter(row => row.dataset.row !== undefined);
      const hitBody = rows.find(tr => tr.getBoundingClientRect().bottom > hitY) || rows.at(-1);
      const row = headerHit ? table.tHead?.rows[0] : hitBody;
      if (row) {
        // A rounded corner or an overlay scrollbar can cover the cell under the pointer.
        const cells = row.cells;
        const column = Array.from(cells).findIndex(td => td.getBoundingClientRect().right > hitX);
        const cell = cells[column < 0 ? cells.length - 1 : Math.max(1, column)]?.querySelector("textarea");
        if (cell) {
          const r = Number(cell.dataset.row), c = Number(cell.dataset.column);
          setEnd(prev => prev[0] === r && prev[1] === c ? prev : [r,c]);
        }
      }
    }
    const canMove = (dx < 0 && el.scrollLeft > 0) || (dx > 0 && el.scrollLeft + el.clientWidth < el.scrollWidth)
      || (dy < 0 && el.scrollTop > 0) || (dy > 0 && el.scrollTop + el.clientHeight < el.scrollHeight);
    if (canMove && frame.current === null) frame.current = requestAnimationFrame(() => {
      frame.current = null;
      updateDrag(true);
    });
  }
  const [finding, setFinding] = useState(false);
  const [query, setQuery] = useState("");
  const [address, setAddress] = useState("");
  const [hit, setHit] = useState(-1);
  const [invalidAddress, setInvalidAddress] = useState(false);
  const findInput = useRef<HTMLInputElement>(null);
  const matches = useMemo(() => {
    const needle = query.toLowerCase();
    const cells: [number,number][] = [];
    if (finding && needle) sheet.rows.forEach((row,r) => row.forEach((value,c) => {
      if (value.toLowerCase().includes(needle)) cells.push([r,c]);
    }));
    return cells;
  },[sheet.rows,query,finding]);
  function revealCell(r:number,c:number,focus=false) {
    if (!rowRanks.has(r) && preferences.filter) setIgnoredFilter(true);
    setAnchor([r,c]); setEnd([r,c]); axisAnchor.current=null;
    setReveal({ row:r, column:c, focus });
  }
  useLayoutEffect(()=>{
    if(!focusRange) return;
    const target=workbook.sheets.find(s=>s.id===focusRange.sheet);
    const [first,last]=focusRange.range.toUpperCase().split(":");
    const start=coordinates(first), finish=coordinates(last||first);
    if(!target || !start || !finish)return;
    setActive(target.id);
    setIgnoredFilter(true);
    setFrozenOrder(undefined);
    setAnchor([start[1]-1,start[0]-1]);setEnd([finish[1]-1,finish[0]-1]);
    setReveal({ row:start[1]-1, column:start[0]-1, focus:false });
  },[focusRange]);
  function stepMatch(step:number) {
    if (!matches.length) return;
    const next=hit<0 ? (step>0 ? 0 : matches.length-1) : (hit+step+matches.length)%matches.length;
    setHit(next); revealCell(...matches[next]);
  }
  function openFind(){
    setFinding(true);
    requestAnimationFrame(()=>{findInput.current?.focus();findInput.current?.select();});
  }
  useEffect(()=>{
    function shortcut(e:KeyboardEvent){
      if ((e.ctrlKey||e.metaKey) && !e.altKey && e.key.toLowerCase()==="f" &&
          !document.querySelector("dialog[open], [role=dialog]") && !document.activeElement?.closest("aside")) {
        e.preventDefault(); openFind();
      }
    }
    window.addEventListener("keydown",shortcut);
    return ()=>window.removeEventListener("keydown",shortcut);
  },[]);
  useEffect(()=>{setHit(-1);setInvalidAddress(false);},[sheet.id]);
  function goToAddress() {
    const match=/^([a-z]+)([1-9]\d*)$/i.exec(address.trim());
    const r=match ? Number(match[2])-1 : -1;
    const c=match ? [...match[1].toUpperCase()].reduce((n,ch)=>n*26+ch.charCodeAt(0)-64,0)-1 : -1;
    if (r<0 || r>=rowCount || c<0 || c>=columns) {setInvalidAddress(true); return;}
    setInvalidAddress(false); setHit(-1); revealCell(r,c,true);
  }
  const axisAnchor = useRef<{axis:"row"|"column"; index:number} | null>(null);
  function selectAxis(axis:"row"|"column", index:number, extend:boolean) {
    const first = extend && axisAnchor.current?.axis === axis ? axisAnchor.current.index : index;
    axisAnchor.current = {axis,index:first};
    setAnchor(axis === "row" ? [first,0] : [orderedRows[0] ?? 0,first]);
    setEnd(axis === "row" ? [index,columns-1] : [orderedRows.at(-1) ?? 0,index]);
  }
  const menuRef = useRef<HTMLDivElement>(null);
  const [rowMenu, setRowMenu] = useState<{
    row: number; selected: number[]; x: number; y: number; trigger: HTMLElement;
  } | null>(null);
  useLayoutEffect(() => {
    const menu = menuRef.current;
    if (!rowMenu || !menu) return;
    menu.showPopover();
    placePopup(menu, rowMenu.x + 2, rowMenu.y + 3, rowMenu.y - 3);
    menu.querySelector("button")?.focus({preventScroll:true});
    const close = () => menu.hidePopover();
    window.addEventListener("resize", close);
    return () => { window.removeEventListener("resize", close); close(); };
  }, [rowMenu]);

  function deleteRows(removed: number[]) {
    if (readonly || !removed.length || removed.some(row => row < headerRows || row >= sheet.rows.length)) return;
    const targets = new Set(removed);
    const next = { ...sheet, rows: sheet.rows.filter((_, row) => !targets.has(row)) };
    const first = Math.min(...removed);
    const pos: Cell = [Math.min(first, Math.max(0, next.rows.length - 1)), minC];
    const target = { anchor: pos, end: pos };
    if (editSheet(next, target)) restoreSelection(next, target);
  }
  function restoreSelection(next: Sheet, selection: Selection) {
    const lastRow = Math.max(0, next.rows.length - 1);
    const lastColumn = Math.max(4, ...next.rows.map(row => row.length)) - 1;
    const clamp = ([r, c]: Cell): Cell => [Math.min(r, lastRow), Math.min(c, lastColumn)];
    const [row, column] = clamp(selection.anchor);
    setFrozenOrder(undefined);
    setAnchor([row, column]);
    setEnd(clamp(selection.end));
    axisAnchor.current = null;
    setRowMenu(null);
    if (filter && !sheetRowsInView(next.rows, Number(Boolean(next.firstRowHeader)), preferences.sort, filter).includes(row)) setIgnoredFilter(true);
    setReveal({ row, column, focus:true });
  }
  function stepHistory(redo: boolean) {
    const h = history.current;
    if (!h || h.sheet !== sheet.id || h.expected !== JSON.stringify(sheet)) return;
    const stack = redo ? h.redo : h.undo;
    const op = stack.at(-1);
    if (!op) return;
    const inserted = redo ? op.after : op.before;
    const removed = redo ? op.before : op.after;
    const rows = sheet.rows.slice(0, op.first).concat(inserted, sheet.rows.slice(op.first + removed.length));
    const next = { ...sheet, rows, firstRowHeader: redo ? op.afterHeader : op.beforeHeader };
    if (!saveSheet(next)) return;
    stack.pop();
    (redo ? h.undo : h.redo).push(op);
    h.expected = JSON.stringify(next);
    restoreSelection(next, redo ? op.afterSelection : op.beforeSelection);
  }
  function axisButton(axis:"row"|"column", index:number, label:string) {
    return <button type="button" className="sheet-axis" aria-label={translate(axis === "row" ? "{0}행 선택" : "{0}열 선택", label)}
      onClick={e=>selectAxis(axis,index,e.shiftKey)}>{label}</button>;
  }
  function renderRow(r: number, header = false) {
    const Cell = header ? "th" : "td";
    return (
      <tr key={r} data-row={r} aria-rowindex={header ? 1 : (rowRanks.get(r) ?? 0) + 2 - headerRows} onContextMenu={e => {
        if (readonly || header || r >= sheet.rows.length) return;
        const cell = (e.target as Element).closest("td,th") as HTMLTableCellElement | null;
        if (!cell) return;
        e.preventDefault();
        stopDrag();
        const column = cell.querySelector("textarea")?.dataset.column;
        if (column === undefined && cell.cellIndex > 0) return;
        const index = Number(column ?? -1);
        const inside = selectedRowSet.has(r) && (index < 0 || (index >= minC && index <= maxC));
        if (!inside) {
          if (index < 0) selectAxis("row", r, false);
          else { axisAnchor.current = null; setAnchor([r,index]); setEnd([r,index]); }
        }
        const bounds = cell.getBoundingClientRect();
        const keyboard = e.clientX === 0 && e.clientY === 0;
        const trigger = cell.querySelector<HTMLElement>("textarea,button") || cell;
        setRowMenu({row:r, selected:inside ? selectedRows.filter(row => row >= headerRows && row < sheet.rows.length) : [r],
          x:keyboard ? bounds.left : e.clientX, y:keyboard ? bounds.bottom : e.clientY, trigger});
      }}>
        {header ? <th aria-hidden="true" data-pin={pinned > 0 || undefined} style={pinned ? {insetInlineStart:0} : undefined} /> :
          <th scope="row" data-pin={pinned > 0 || undefined} style={pinned ? {insetInlineStart:0} : undefined}>{axisButton("row",r,String(r + 1 - headerRows))}</th>}
        {layoutColumns.map(({ column: c, span }) => span ? <td key={"spacer:" + c} colSpan={span} aria-hidden="true" className="sheet-column-spacer" /> : (
          <Cell
            scope={header ? "col" : undefined}
            key={c}
            data-pin={c < pinned || undefined}
            style={c < pinned ? { insetInlineStart: widthOffsets[c] } : undefined}
            className={
              selectedRowSet.has(r) && c >= minC && c <= maxC ? "selected" : ""
            }
          >
            {header && <button type="button" className="sheet-column-select" aria-label={translate("{0}열 선택", letter(c))} onClick={e=>selectAxis("column",c,e.shiftKey)}>▾</button>}
            <textarea
              rows={1}
              data-multiline={sheet.rows[r]?.[c]?.includes("\n") || undefined}
              aria-label={`${sheet.name} ${letter(c)}${r + 1}`}
              value={sheet.rows[r]?.[c] || ""}
              readOnly={readonly}
              onDoubleClick={e => { editing.current = e.currentTarget; }}
              onBlur={() => { editing.current = null; setFrozenOrder(undefined); }}
              onKeyDown={(e) => {
                if (e.key === "F2") {
                  e.preventDefault();
                  editing.current = e.currentTarget;
                  setAnchor([r, c]);
                  setEnd([r, c]);
                  return;
                }
                if (editing.current === e.currentTarget) {
                  if (e.key === "Escape") {
                    e.preventDefault();
                    editing.current = null;
                    e.currentTarget.setSelectionRange(e.currentTarget.selectionEnd, e.currentTarget.selectionEnd);
                    return;
                  }
                  if (e.key !== "Tab") return;
                  editing.current = null;
                }
                const extend = e.shiftKey && ["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(e.key);
                if (e.altKey || e.ctrlKey || e.metaKey ||
                    (!extend && !["Tab", "ArrowDown", "ArrowUp"].includes(e.key))) return;
                e.preventDefault();
                let rank = rowRanks.get(r) ?? 0,
                  nc = c;
                if (extend) {
                  rank = endRank + Number(e.key === "ArrowDown") - Number(e.key === "ArrowUp");
                  nc = Math.max(0, Math.min(columns - 1, end[1] + Number(e.key === "ArrowRight") - Number(e.key === "ArrowLeft")));
                } else if (e.key === "Tab") {
                  nc += e.shiftKey ? -1 : 1;
                  if (nc >= columns) {
                    nc = 0;
                    rank++;
                  }
                  if (nc < 0) {
                    nc = columns - 1;
                    rank--;
                  }
                } else rank += e.key === "ArrowDown" ? 1 : -1;
                const nr = orderedRows[Math.max(0, Math.min(orderedRows.length - 1, rank))] ?? r;
                if (!extend) setAnchor([nr, nc]);
                setEnd([nr, nc]);
                setReveal({ row:nr, column:nc, focus:true });
              }}
              data-row={r}
              data-column={c}
              onChange={(e) => updateCell(r, c, e.target.value)}
            />
          </Cell>
        ))}
      </tr>
    );
  }
  return (
    <section className="sheet-book" aria-label={translate("시트 탭형 테이블")} onKeyDown={e => {
      if (readonly || editing.current || e.altKey || !(e.ctrlKey || e.metaKey) || e.key.toLowerCase() !== "z") return;
      if (!(e.target instanceof Element) || !e.target.closest(".sheet-grid-settings, .sheet-scroll, .sheet-toolbar")) return;
      e.preventDefault();
      e.stopPropagation();
      if (!e.repeat) stepHistory(e.shiftKey);
    }}>
      <div className="sheet-toolbar">
        <button type="button" className="button" title={translate("시트 찾기 (Ctrl/Cmd+F)")} aria-label={translate("시트 찾기")} aria-expanded={finding} onClick={openFind}><Search size={14}/></button>
        <button
          className="button"
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(toTSV(selection(includeHiddenRows)));
              setMessage("");
            } catch {
              setMessage(translate("클립보드에 복사하지 못했습니다."));
            }
          }}
        >
          <Copy size={14} />{translate("선택 복사")}</button>

        <button
          className="button"
          disabled={readonly}
          onClick={() =>
            onNote(sheet.name, `# ${sheet.name}\n\n${sheetMarkdown(sheet)}\n`)
          }
        >
          <FileText size={14} />{translate("노트 표로 복제")}</button>
        {!readonly && (
          <button
            className="button"
            onClick={() => {
              if (!selectedRows.length) return;
              const first = selectedRows[0];
              const isContiguous = selectedRows.every((row, i) => row === first + i);
              const range = isContiguous ? `${sheet.name}!${letter(minC)}${first + 1}:${letter(maxC)}${selectedRows.at(-1)! + 1}` :
                translate("{0} · 선택한 {1}행", sheet.name, selectedRows.length);
              onNote(
                range,
                "# " +
                  range +
                  "\n\n" +
                  sheetMarkdown({
                    ...sheet,
                    firstRowHeader: !!sheet.firstRowHeader && first === 0,
                    rows: selection(),
                  }) +
                  "\n",
              );
            }}
          >{translate("선택 범위를 노트로 복제")}</button>
        )}
        {!readonly && (
          <CompactActions label={translate("시트 작업")}>
            <button className="button" onClick={rename}>{translate("이름 변경")}</button>
            <button
              className="button"
              disabled={workbook.sheets.length === 1}
              onClick={() => {
                if (
                  confirm(
                    translate("“{0}” 시트를 삭제할까요? 변경 이력에서 복원할 수 있습니다.", sheet.name),
                  )
                ) {
                  commit({
                    ...workbook,
                    sheets: workbook.sheets.filter((s) => s.id !== sheet.id),
                  });
                  resetViewport();
                  setIgnoredFilter(false);
                  setFrozenOrder(undefined);
                  setAnchor([0, 0]);
                  setEnd([0, 0]);
                }
              }}
            >{translate("시트 삭제")}</button>
          </CompactActions>
        )}
      </div>
      {finding && <div className="sheet-find" role="search" aria-label={translate("현재 시트 찾기")}
        onKeyDown={e=>{if(e.key==="Escape"){setFinding(false);revealCell(...anchor,true);}}}>
        <input ref={findInput} aria-label={translate("찾을 값")} placeholder={translate("찾을 값")} value={query}
          onChange={e=>{setQuery(e.target.value);setHit(-1);}}
          onKeyDown={e=>{if(e.key==="Enter"){e.preventDefault();stepMatch(e.shiftKey?-1:1);}}}/>
        <small role="status">{query && (matches.length ? (hit>=0 && hit<matches.length ? (hit+1)+" / " : "")+matches.length+"개" : translate("검색 결과 없음"))}</small>
        <button type="button" aria-label={translate("이전 검색 결과")} disabled={!matches.length} onClick={()=>stepMatch(-1)}><ChevronLeft size={14}/></button>
        <button type="button" aria-label={translate("다음 검색 결과")} disabled={!matches.length} onClick={()=>stepMatch(1)}><ChevronRight size={14}/></button>
        <form onSubmit={e=>{e.preventDefault();goToAddress();}}>
          <input aria-label={translate("셀 주소")} placeholder="A1" value={address} aria-invalid={invalidAddress} onChange={e=>{setAddress(e.target.value);setInvalidAddress(false);}}/>
          <button>{translate("이동")}</button>
        </form>
        {invalidAddress && <small role="alert">{translate("현재 시트 안의 주소를 입력하세요.")}</small>}
        <button type="button" aria-label={translate("시트 찾기 닫기")} onClick={()=>{setFinding(false);revealCell(...anchor,true);}}><X size={14}/></button>
      </div>}
      {message && <p role="status">{message}</p>}
      {pasteReview && pasteReview.sheet === sheet.id && <section className="sheet-paste-review" aria-label={translate("붙여넣기 확인")}>
        <strong>{translate("붙여넣기 확인")}</strong>
        <p>{translate("{0}행 · 최대 {1}열 · 기존 값 {2}개 변경", pasteReview.rows.length, Math.max(...pasteReview.cells.map(row => row.length)), pasteReview.overwritten)}</p>
        {!!(pasteReview.newRows || pasteReview.newColumns) && <p>{translate("추가할 영역 · {0}행 · {1}열", pasteReview.newRows, pasteReview.newColumns)}</p>}
        {pasteReview.blanks > 0 && <label><input type="checkbox" checked={clearBlankCells} onChange={event => setClearBlankCells(event.target.checked)}/>{translate("빈 셀로 기존 값") + " "}{pasteReview.blanks}{translate("개 지우기")}</label>}
        <div className="row"><button type="button" onClick={() => setPasteReview(undefined)}>{translate("취소")}</button>
          <button type="button" onClick={() => applyPaste(pasteReview, clearBlankCells)}>{translate("선택 범위에 붙여넣기")}</button></div>
      </section>}
      <div className="sheet-grid-settings">
        <span>
          <strong>{sheet.name}</strong> · {translate("{0}행", sheet.rows.length.toLocaleString(getLanguage()))}</span>
        <label className="sheet-header-option">
          <input
            type="checkbox"
            checked={Boolean(sheet.firstRowHeader)}
            disabled={readonly}
            onChange={(e) => {
              const checked = e.target.checked;
              if (editSheet({ ...sheet, firstRowHeader: checked })) measureViewport();
            }}
          />{translate("첫 행을 헤더로 사용")}</label>
        <div className="sheet-view-tools">
      <details className="sheet-view-options"><summary>{translate("정렬·필터·열 설정")}</summary>
        <div className="sheet-view-fields">
          <label>{translate("설정할 열")}<select value={settingsColumn} onChange={event => setViewColumn(Number(event.target.value))}>
            {columnWidths.map((_, c) => <option key={c} value={c}>{letter(c)}{sheet.firstRowHeader && sheet.rows[0]?.[c] ? ` · ${sheet.rows[0][c]}` : ""}</option>)}
          </select></label>
          <label>{translate("열 너비")}<input type="number" min={72} max={420} step={1} key={sheet.id + ":" + settingsColumn + ":" + columnWidths[settingsColumn]}
            defaultValue={columnWidths[settingsColumn]} onBlur={event => {
              const width = Math.max(72, Math.min(420, Math.round(Number(event.target.value) || 145)));
              if (width !== columnWidths[settingsColumn]) updatePreferences({ ...preferences, widths:{...preferences.widths,[settingsColumn]:width} });
              else event.target.value = String(width);
            }} onKeyDown={event => { if (event.key === "Enter") event.currentTarget.blur(); }} /></label>
          <label>{translate("열 고정")}<select aria-label={translate("고정할 열 범위")} value={requestedPins}
            onChange={event => updatePreferences({ ...preferences, pinned:Number(event.target.value) })}>
            <option value="0">{translate("고정 없음")}</option>{columnWidths.map((_, c) => <option key={c} value={c+1}>{translate("{0}열까지", letter(c))}</option>)}
          </select></label>
          <label>{translate("정렬")}<select value={preferences.sort?.column === settingsColumn ? preferences.sort.order : "source"}
            onChange={event => {
              const order = event.target.value as SortOrder;
              updatePreferences({ ...preferences, sort: order === "source" ? undefined : { column:settingsColumn, order } }, true);
            }}><option value="source">{translate("원본 순서")}</option><option value="asc">{translate("오름차순")}</option><option value="desc">{translate("내림차순")}</option></select></label>
          <label>{translate("필터")}<select value={preferences.filter?.column === settingsColumn ? preferences.filter.kind : "all"} onChange={event => {
            const kind = event.target.value as "all" | NonNullable<SheetView["filter"]>["kind"];
            updatePreferences({ ...preferences, filter: kind === "all" ? undefined : { column:settingsColumn, kind, text:"" } }, true);
          }}><option value="all">{translate("모두 표시")}</option><option value="contains">{translate("텍스트 포함")}</option><option value="empty">{translate("빈 값")}</option><option value="filled">{translate("값 있음")}</option></select></label>
          {preferences.filter?.kind === "contains" && preferences.filter.column === settingsColumn && <label>{translate("포함할 텍스트")}<input value={preferences.filter.text} onChange={event => updatePreferences({ ...preferences, filter: { ...preferences.filter!, text:event.target.value } }, true)} />
          </label>}
        </div>
        {pinned !== requestedPins && <small>{translate("창 너비에 맞춰 앞") + " "}{pinned}{translate("개 열을 고정합니다.")}</small>}
      </details>
      {ignoredFilter && preferences.filter && <button type="button" className="button small" onClick={() => {
        resetViewport(); setIgnoredFilter(false);
      }}>{translate("저장한 필터 다시 적용")}</button>}
      {filter && <label className="sheet-filter-copy"><input type="checkbox" checked={includeHiddenRows} onChange={event => setIncludeHiddenRows(event.target.checked)}/>{translate("복사할 때 숨긴 행 포함")}</label>}
      <SheetSchema key={sheet.id} rows={sheet.rows} hasHeader={Boolean(sheet.firstRowHeader)} columns={columns} letter={letter}
        openCell={(row,column) => revealCell(row,column,true)} />
        </div>
      </div>
      <div
        className="sheet-scroll"
        ref={viewport}
        onScroll={measureViewport}
        onCopy={(e) => {
          e.preventDefault();
          const input = e.target;
          const text = selectedRows.length === 1 && minC === maxC && input instanceof HTMLTextAreaElement &&
            input.selectionStart !== input.selectionEnd
            ? input.value.slice(input.selectionStart, input.selectionEnd)
            : toTSV(selection(includeHiddenRows));
          e.clipboardData.setData("text/plain", text);
        }}
        onPaste={(e) => {
          if (readonly || editing.current === e.target) return;
          e.preventDefault();
          paste(e.clipboardData.getData("text/plain"));
        }}
      >
        <table
          className="sheet-grid"
          aria-label={sheet.name}
          aria-rowcount={rowOffsets.length}
          aria-colcount={columns + 1}
          style={{ width: widthOffsets.at(-1), tableLayout: "fixed" }}
          onPointerDown={(e) => {
            const cell = (e.target as Element).closest("textarea");
            if (!cell || e.button !== 0 || (editing.current === cell && !e.shiftKey)) return;
            editing.current = null;
            const pos: [number, number] = [
              Number(cell.dataset.row),
              Number(cell.dataset.column),
            ];
            axisAnchor.current = null;
            if (!e.shiftKey) setAnchor(pos);
            setEnd(pos);
            if (e.pointerType === "mouse") {
              pointer.current = e.pointerId;
              e.currentTarget.setPointerCapture(e.pointerId);
            }
          }}
          onPointerMove={(e) => {
            if (pointer.current !== e.pointerId || !(e.buttons & 1)) return;
            position.current = {x:e.clientX,y:e.clientY};
            updateDrag(false);
          }}
          onLostPointerCapture={stopDrag}
          onPointerUp={(e) => {
            if (pointer.current !== e.pointerId) return;
            if (position.current) {
              position.current = {x:e.clientX,y:e.clientY};
              updateDrag(false);
            }
            stopDrag();
          }}
          onPointerCancel={stopDrag}
        >
          <colgroup><col style={{width:41}} />{columnWidths.map((width, c) => <col key={c} style={{width}} />)}</colgroup>
          <thead>
            {sheet.firstRowHeader ? renderRow(0, true) : (
            <tr aria-rowindex={1}>
              <th data-pin={pinned > 0 || undefined} style={pinned ? {insetInlineStart:0} : undefined}></th>
              {layoutColumns.map(({ column: c, span }) => span ? <td key={"spacer:" + c} colSpan={span} aria-hidden="true" className="sheet-column-spacer" /> : (
                <th key={c} data-pin={c < pinned || undefined} style={c < pinned ? {insetInlineStart:widthOffsets[c]} : undefined}>
                  {axisButton("column",c,letter(c))}
                </th>
              ))}
            </tr>
            )}
          </thead>
          <tbody>
            {firstRendered > 0 && <tr className="sheet-row-spacer" aria-hidden="true"><td colSpan={columns + 1} style={{height:rowOffsets[firstRendered]}} /></tr>}
            {bodyRows.slice(firstRendered,lastRendered).map(row => renderRow(row))}
            {lastRendered < rowOffsets.length - 1 && <tr className="sheet-row-spacer" aria-hidden="true"><td colSpan={columns + 1}
              style={{height:rowOffsets[rowOffsets.length - 1] - rowOffsets[lastRendered]}} /></tr>}
          </tbody>
        </table>
      </div>
      {!readonly && rowMenu && <div ref={menuRef} popover="auto" className="sheet-row-menu"
        onKeyDown={event => {
          if (event.key !== "Escape") return;
          event.preventDefault();
          event.stopPropagation();
          event.currentTarget.hidePopover();
          rowMenu.trigger.focus({ preventScroll: true });
          setRowMenu(null);
        }}
        aria-label={translate("행 작업")} role="group" onToggle={e => {
          if (!e.currentTarget.matches(":popover-open")) setRowMenu(null);
        }}>
        <button type="button" onClick={() => deleteRows([rowMenu.row])}>
          <Trash2 size={14}/> {translate("{0}행 삭제", rowMenu.row + 1 - headerRows)}</button>
        {rowMenu.selected.length > 1 && <button type="button"
          onClick={() => deleteRows(rowMenu.selected)}>
          <Trash2 size={14}/>{" "}{translate("선택한 {0}개 행 삭제", rowMenu.selected.length)}</button>}
      </div>}
      <div className="sheet-footer">
        <div className="sheet-tabs" role="tablist" aria-label={translate("워크시트")}>
          {workbook.sheets.map((s) => (
            <button
              key={s.id}
              role="tab"
              aria-selected={s.id === sheet.id}
              onClick={() => {
                setActive(s.id);
                setIgnoredFilter(false);
                setFrozenOrder(undefined);
                resetViewport();
                setAnchor([0, 0]);
                setEnd([0, 0]);
              }}
            >
              {s.name}
            </button>
          ))}
          {!readonly && (
            <button aria-label={translate("시트 추가")} onClick={add}>
              <Plus size={16} />
            </button>
          )}
        </div>
        <div className="sheet-pages">
          <span>
            {dataRowCount ? translate("{0} / {1}행", firstVisible + 1, dataRowCount.toLocaleString()) : translate("0행")}
          </span>
          <SheetExport key={sheet.id} book={workbook} current={sheet.id} visibleRows={orderedRows} filtered={Boolean(filter || preferences.sort)} />
          <details className="sheet-summary" onToggle={event => setShowSummary(event.currentTarget.open)}>
            <summary>{translate("선택 집계")}</summary>
            {summary && <p>{summary.count.toLocaleString()}{translate("셀 · 빈 셀") + " "}{summary.blanks.toLocaleString()}{translate("개 · 숫자") + " "}{summary.numberCount.toLocaleString()}개
              {summary.average !== undefined && <>{" " + translate("· 합계") + " "}{formatNumber(summary.sum)}{" " + translate("· 평균") + " "}{formatNumber(summary.average)}</>}</p>}
          </details>
          {!readonly && (
            <button
              onClick={() => {
                const rows = [
                  ...sheet.rows,
                  ...Array.from({ length: 10 }, () => Array(columns).fill("")),
                ];
                commit({
                  ...workbook,
                  sheets: workbook.sheets.map((s) =>
                    s.id === sheet.id ? { ...s, rows } : s,
                  ),
                });
              }}
            >{translate("10행 추가")}</button>
          )}
          {!readonly && (
            <button
              onClick={() => {
                const rows = Array.from({ length: rowCount }, (_, r) => [
                  ...(sheet.rows[r] || Array(columns).fill("")),
                  ...Array(
                    Math.max(0, columns - (sheet.rows[r]?.length || columns)),
                  ).fill(""),
                  "",
                ]);
                commit({
                  ...workbook,
                  sheets: workbook.sheets.map((s) =>
                    s.id === sheet.id ? { ...s, rows } : s,
                  ),
                });
              }}
            >{translate("열 추가")}</button>
          )}
        </div>
      </div>
    </section>
  );
}
