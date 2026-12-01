import { translate } from "./locale";
import { useMemo, useState } from "react";
import { summarizeCells } from "./sheet-view";

type Rule = { id: string; column: number; header: string; required: boolean; type: "text" | "number" | "date"; unique: boolean };
type Schema = { name: string; rules: Rule[] };
const storageKey = "xdocs.sheet.schemas.v1";
function readSchemas(): Schema[] {
  try {
    const value = JSON.parse(localStorage.getItem(storageKey) || "[]");
    return Array.isArray(value) ? value.filter(schema => typeof schema?.name === "string" && Array.isArray(schema.rules)) : [];
  } catch { return []; }
}

function isIsoDate(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(value + "T00:00:00Z");
  return Number.isFinite(date.valueOf()) && date.toISOString().slice(0, 10) === value;
}

export default function SheetSchema({ rows, hasHeader, columns, letter, openCell }: {
  rows: string[][]; hasHeader: boolean; columns: number; letter: (column: number) => string; openCell: (row: number, column: number) => void;
}) {
  const [schemas, setSchemas] = useState(readSchemas);
  const [name, setName] = useState("");
  const [rules, setRules] = useState<Rule[]>([]);
  const [checked, setChecked] = useState(false);
  const [message, setMessage] = useState("");
  const headers = hasHeader ? rows[0] : undefined;
  const result = useMemo(() => {
    if (!checked) return;
    const issues: { row?: number; column?: number; text: string }[] = [];
    let count = 0;
    function add(text: string, row?: number, column?: number) {
      count++;
      if (issues.length < 100) issues.push({ row, column, text });
    }
    for (const rule of rules) {
      const matches = rule.header && headers ? headers.flatMap((value, index) => value.trim() === rule.header ? [index] : []) : undefined;
      const column = matches ? matches[0] : rule.column;
      if ((matches && matches.length !== 1) || column >= columns || (rule.header && !headers)) {
        add((rule.header || letter(rule.column)) + (" " + translate("열을 한 곳으로 찾을 수 없습니다.")));
        continue;
      }
      const values = new Set<string>();
      for (let r = Number(hasHeader); r < rows.length; r++) {
        const value = rows[r][column]?.trim() || "";
        if (!value) {
          if (rule.required) add(translate("필수 값이 비었습니다."), r, column);
          continue;
        }
        if (rule.type === "number" && !summarizeCells([[value]]).numberCount) add(translate("숫자 형식을 확인하세요."), r, column);
        if (rule.type === "date" && !isIsoDate(value)) add(translate("YYYY-MM-DD 날짜를 확인하세요."), r, column);
        if (rule.unique && values.has(value)) add(translate("같은 값이 앞 행에 있습니다."), r, column);
        values.add(value);
      }
    }
    return { count, issues };
  }, [checked, rules, rows, headers, hasHeader, columns, letter]);
  function change(id: string, patch: Partial<Rule>) {
    setRules(items => items.map(rule => rule.id === id ? { ...rule, ...patch } : rule));
    setChecked(false);
  }
  function save() {
    const label = name.trim();
    if (!label || !rules.length) return;
    if (schemas.length >= 30 && !schemas.some(schema => schema.name === label)) {
      setMessage(translate("30개까지 저장할 수 있습니다. 기존 이름을 선택해 갱신하세요."));
      return;
    }
    const next = [...schemas.filter(schema => schema.name !== label), { name:label, rules }];
    try {
      localStorage.setItem(storageKey, JSON.stringify(next));
      setSchemas(next);
      setMessage(translate("다른 시트에서도 사용할 수 있도록 검사 규칙을 저장했습니다."));
    } catch { setMessage(translate("검사 규칙을 이 기기에 저장하지 못했습니다.")); }
  }
  return <details className="sheet-schema"><summary>{translate("표 규칙 검사")}</summary>
    {schemas.length > 0 && <label>{translate("저장한 규칙")}<select value="" onChange={event => {
      const schema = schemas.find(item => item.name === event.target.value);
      if (!schema) return;
      setName(schema.name); setRules(schema.rules); setChecked(false); setMessage("");
    }}><option value="">{translate("규칙 불러오기")}</option>{schemas.map(schema => <option key={schema.name}>{schema.name}</option>)}</select></label>}
    {rules.map((rule, index) => <fieldset key={rule.id}>
      <legend>{translate("검사 규칙") + " "}{index + 1}{rule.header && " · " + rule.header}</legend>
      <label>{translate("검사할 열")}<select value={rule.column} onChange={event => {
        const column = Number(event.target.value);
        change(rule.id, { column, header:headers?.[column]?.trim() || "" });
      }}>{Array.from({length:columns}, (_, column) => <option key={column} value={column}>{letter(column)}{headers?.[column] ? " · " + headers[column] : ""}</option>)}</select></label>
      <label>{translate("값 형식")}<select value={rule.type} onChange={event => change(rule.id, {type:event.target.value as Rule["type"]})}>
        <option value="text">{translate("텍스트")}</option><option value="number">{translate("숫자")}</option><option value="date">{translate("날짜")}</option>
      </select></label>
      <label><input type="checkbox" checked={rule.required} onChange={event => change(rule.id, {required:event.target.checked})}/>{translate("필수 값")}</label>
      <label><input type="checkbox" checked={rule.unique} onChange={event => change(rule.id, {unique:event.target.checked})}/>{translate("중복 없음")}</label>
      <button type="button" onClick={() => { setRules(items => items.filter(item => item.id !== rule.id)); setChecked(false); }}>{translate("규칙 제거")}</button>
    </fieldset>)}
    <div className="row">
      <button type="button" disabled={rules.length >= 20} onClick={() => {
        setRules(items => [...items, {id:crypto.randomUUID(), column:0, header:headers?.[0]?.trim() || "", required:true, unique:false, type:"text"}]);
        setChecked(false);
      }}>{translate("규칙 추가")}</button>
      <button type="button" disabled={!rules.length} onClick={() => setChecked(true)}>{translate("현재 시트 검사")}</button>
      <label>{translate("규칙 이름") + " "}<input value={name} maxLength={64} onChange={event => setName(event.target.value)} /></label>
      <button type="button" disabled={!rules.length || !name.trim()} onClick={save}>{translate("검사 규칙 저장")}</button>
    </div>
    {message && <p role="status">{message}</p>}
    {result && <div className="sheet-schema-results" role="status">
      <p>{result.count ? translate("확인이 필요한 값 {0}건", result.count) : translate("검사 규칙을 모두 충족합니다.")}</p>
      {result.issues.length > 0 && <ul>{result.issues.map(({ row, column, text }, i) => <li key={i}>
        {row !== undefined && column !== undefined && <button type="button" onClick={() => openCell(row,column)}>{letter(column)}{row+1}</button>} {text}
      </li>)}</ul>}
    </div>}
  </details>;
}
