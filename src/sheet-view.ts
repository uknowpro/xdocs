export type SortOrder = "source" | "asc" | "desc";
export type SheetView = {
  widths: Record<number, number>;
  pinned: number;
  sort?: { column: number; order: "asc" | "desc" };
  filter?: { column: number; kind: "contains" | "empty" | "filled"; text: string };
};
export const defaultSheetView: SheetView = { widths: {}, pinned: 0 };
const prefix = "xdocs.sheet.view.";
const comparer = new Intl.Collator("ko", { numeric: true, sensitivity: "base" });
const columnIndex = (value: unknown): value is number => typeof value === "number" && Number.isInteger(value) && value >= 0 && value < 256;

export function readSheetView(id: string): SheetView {
  try {
    const value = JSON.parse(localStorage.getItem(prefix + id) || "null");
    if (!value || typeof value !== "object") return defaultSheetView;
    const widths = Object.fromEntries(Object.entries(value.widths || {}).filter(([column, width]) =>
      columnIndex(Number(column)) && typeof width === "number" && Number.isFinite(width) && width >= 72 && width <= 420)) as Record<number, number>;
    const pinned = columnIndex(value.pinned) || value.pinned === 256 ? value.pinned : 0;
    const sort = columnIndex(value.sort?.column) && ["asc", "desc"].includes(value.sort.order) ? value.sort : undefined;
    const filter = columnIndex(value.filter?.column) && ["contains", "empty", "filled"].includes(value.filter.kind) &&
      typeof value.filter.text === "string" ? value.filter : undefined;
    return { widths, pinned, sort, filter };
  } catch { return defaultSheetView; }
}

export function saveSheetView(id: string, view: SheetView) {
  localStorage.setItem(prefix + id, JSON.stringify(view));
}

export function sheetRowsInView(rows: string[][], header: number, sort: SheetView["sort"], filter: SheetView["filter"]) {
  const query = filter?.text.trim().toLocaleLowerCase();
  const indexes = Array.from({ length: Math.max(rows.length || 1, header) - header }, (_, i) => i + header).filter(row => {
    if (!filter) return true;
    const value = rows[row]?.[filter.column]?.trim() || "";
    if (filter.kind === "empty") return !value;
    if (filter.kind === "filled") return Boolean(value);
    return !query || value.toLocaleLowerCase().includes(query);
  });
  if (sort) indexes.sort((left, right) => {
    const first = rows[left]?.[sort.column]?.trim() || "";
    const second = rows[right]?.[sort.column]?.trim() || "";
    if (!first || !second) return Number(!first) - Number(!second) || left - right;
    const result = Number.isFinite(Number(first)) && Number.isFinite(Number(second))
      ? Number(first) - Number(second) : comparer.compare(first, second);
    return (sort.order === "desc" ? -result : result) || left - right;
  });
  return indexes;
}

const numeric = /^[+-]?(?:(?:\d{1,3}(?:,\d{3})+)|\d+)(?:\.\d+)?$/;
export function summarizeCells(rows: string[][]) {
  let count = 0, blanks = 0, numberCount = 0, sum = 0;
  for (const row of rows) for (const cell of row) {
    count++;
    const text = cell.trim();
    if (!text) blanks++;
    else if (numeric.test(text)) {
      const value = Number(text.replaceAll(",", ""));
      if (Number.isFinite(value)) { numberCount++; sum += value; }
    }
  }
  return { count, blanks, numberCount, sum, average: numberCount ? sum / numberCount : undefined };
}
