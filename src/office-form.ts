import {explicitExcelCells} from "./office-ranges";
import { unzipSync, zipSync, strFromU8, strToU8 } from "fflate";

const children = (el: Document | Element, name: string) =>
  Array.from(el.getElementsByTagNameNS("*", name));
const marker = /\{\{\s*([\p{L}_][\p{L}\d_]*)\s*\}\}/gu;
type Scalar = string | number | boolean;
export type OfficeTemplate = Awaited<ReturnType<typeof inspectForm>>;
export const templateFiles = new WeakMap<object, File>();
export function formInstruction(form: OfficeTemplate) {
  const schema = form.advanced ? form.excerpt : JSON.stringify(form.fields.map(({id,label})=>({id,label})));
  return form.name + " 양식을 첨부 근거로 채우세요. 최종 답변은 JSON 객체로 반환하세요. values는 필드별 값, sources는 필드마다 파일명#시트!셀 또는 파일명#문단 번호 형식의 문자열이나 배열, conflicts는 상충하는 필드별 근거 설명입니다. 누락·충돌 값은 생략하세요. 반복 행은 배열로 반환하세요. 양식 필드: " + schema;
}
export type FormField = { id: string; label: string; original:string };
export type LayoutSection={place:string;text:string};
export async function inspectForm(file: File) {
  if (file.size > 8 * 1024 * 1024) throw Error("8MB 이하 양식을 선택하세요.");
  const bytes = new Uint8Array(await file.arrayBuffer());
  let expanded = 0;
  const parts = unzipSync(bytes, {
    filter(entry) {
      expanded += entry.originalSize;
      if (expanded > 32 * 1024 * 1024)
        throw Error("양식의 압축 해제 한도를 초과합니다.");
      return true;
    },
  });
  function xml(path: string, archive=parts) {
    if (!archive[path]) throw Error("양식 구성 파일을 찾을 수 없습니다.");
    const doc = new DOMParser().parseFromString(
      strFromU8(archive[path]),
      "application/xml",
    );
    if (children(doc, "parsererror").length)
      throw Error("양식 XML을 읽지 못했습니다.");
    return doc;
  }
  const word = /\.docx$/i.test(file.name);
  if(Object.keys(parts).some(entry=>entry.startsWith("_xmlsignatures/")))
    throw Error("전자 서명이 적용된 문서입니다. 연결된 앱에서 원본을 열어 주세요.");
  const fields = new Map<string, FormField>(), additional = new Map<string,FormField>(),
    descriptions: string[] = [], layout:LayoutSection[]=[];
  const wordParts=Object.keys(parts).filter(p=>/^word\/(document|header\d+|footer\d+)\.xml$/.test(p));
  if(word && parts["word/settings.xml"] && children(xml("word/settings.xml"),"documentProtection").some(element=>
    ["1","on","true"].includes(element.getAttributeNS(element.namespaceURI,"enforcement") || "")))
    throw Error("편집 제한이 적용된 Word 문서입니다. 연결된 Office 앱에서 원본을 열어 권한을 확인하세요.");
  function layoutItem(place:string,text:string) {
    if(layout.length<100 && text.trim())layout.push({place,text:text.trim().slice(0,420)});
  }
  let advanced = false;
  const indexedCells=new WeakMap<Document,Map<string,Element>>();
  function cellAt(doc:Document,address:string){
    let cells=indexedCells.get(doc);
    if(!cells){cells=new Map(children(doc,"c").map(cell=>[cell.getAttribute("r") || "",cell]));indexedCells.set(doc,cells);}
    return cells.get(address);
  }
  type Check={path:string;location:string;expected:string;read:(doc:Document,archive:typeof parts)=>string};
  function process(values: Record<string, Scalar>, write: boolean, checks?:Check[]) {
    const output = { ...parts };
    function save(path: string, doc: Document) {
      if (write)
        output[path] = strToU8(new XMLSerializer().serializeToString(doc));
    }
    function field(id: string,label:string,original="", optional=false) {
      if(!write && !checks) {
        if(optional){if(additional.size<120)additional.set(id,{id,label,original});}
        else fields.set(id,{id,label,original});
      }
      if (fields.size > 1500)
        throw Error("양식 입력란은 1,500개까지 지원합니다.");
      return Object.hasOwn(values, id) && values[id] !== ""
        ? values[id]
        : undefined;
    }
    if (word) {
      for (const path of wordParts) {
        const doc = xml(path);
        for (const [i, control] of children(doc, "sdt").entries()) {
          const pr = children(control, "sdtPr")[0];
          const content = children(control, "sdtContent")[0];
          if (!pr || !content || !children(pr, "text").length || children(pr, "lock").length || children(pr, "dataBinding").length) continue;
          const labelNode = children(pr, "alias")[0] || children(pr, "tag")[0];
          const label = labelNode?.getAttributeNS(pr.namespaceURI, "val") || "텍스트 입력란 " + (i+1);
          const runs = children(content, "t");
          const value = field(path+"#control"+i,label,runs.map(run=>run.textContent || "").join(""));
          checks?.push({path,location:label,expected:value===undefined?runs.map(run=>run.textContent || "").join(""):String(value),
            read:out=>children(children(children(out,"sdt")[i],"sdtContent")[0],"t").map(run=>run.textContent || "").join("")});
          if (write && value !== undefined && runs.length) {
            runs.forEach((run, index) => { run.textContent = index ? "" : String(value); });
            children(pr, "showingPlcHdr")[0]?.remove();
          }
        }
        let previousText="";
        for (const [paragraphIndex, p] of children(doc, "p").entries()) {
          const nodes = children(p, "t").filter(
            (n) =>
              !n.closest("sdt, w\\:sdt") && (n.closest("p, w\\:p") === p || n.parentElement?.parentElement === p),
          );
          const original = nodes.map((n) => n.textContent || "");
          const text = original.join("");
          const location=(path==="word/document.xml" ? "본문" : path.includes("/header")?"머리글":"바닥글")+" · 문단 "+(paragraphIndex+1);
          if (!write && !checks && text.trim()) {
            descriptions.push(text);layoutItem(location,text);
          }
          const nested=Array.from((function*(){for(let parent=p.parentElement;parent;parent=parent.parentElement)yield parent.localName;})());
          if(!text.trim() && !children(p,"drawing").length && !children(p,"fldChar").length &&
            !children(p,"instrText").length && !children(p,"br").length && !children(p,"object").length &&
            !nested.some(name=>["sdt","tc","txbxContent"].includes(name))) {
            const id=path+"#paragraph"+paragraphIndex;
            const value=field(id,location+(previousText?" · "+previousText.slice(0,56):""),"",true);
            if(checks && value!==undefined) checks.push({path,location,expected:String(value),
              read:out=>children(children(out,"p")[paragraphIndex],"t").map(run=>run.textContent || "").join("")});
            if(write && value!==undefined) {
              const run=doc.createElementNS(p.namespaceURI,"w:r");
              const target=doc.createElementNS(p.namespaceURI,"w:t");
              target.textContent=String(value);run.append(target);p.append(run);
            }
          }
          if(text.trim())previousText=text;
          if (/{[%#]|{{/.test(text.replace(marker, ""))) advanced = true;
          const spans = [...text.matchAll(marker), ...text.matchAll(/_{3,}/g)].sort((a,b) => b.index! - a.index!);
          if(checks && spans.length){
            let expected=text;
            for(const match of spans){
              const id=match[1] || path+"#blank"+paragraphIndex+"-"+match.index;
              const value=Object.hasOwn(values,id) && values[id]!=="" ? values[id] : undefined;
              if(value!==undefined) expected=expected.slice(0,match.index)+String(value)+expected.slice(match.index!+match[0].length);
            }
            checks.push({path,location:"문단 "+(paragraphIndex+1),expected,read:out=>{
              const paragraph=children(out,"p")[paragraphIndex];
              return children(paragraph,"t").filter(n=>!n.closest("sdt, w\\:sdt") &&
                (n.closest("p, w\\:p")===paragraph || n.parentElement?.parentElement===paragraph)).map(n=>n.textContent || "").join("");
            }});
          }
          for (const match of spans) {
            const id = match[1] || path+"#blank"+paragraphIndex+"-"+match.index;
            const val = field(id, match[1] || text.slice(Math.max(0,match.index!-48), match.index).trim() || "밑줄 입력 후보",match[0]);
            if (!write || val === undefined) continue;
            let offset = 0;
            original.forEach((s, i) => {
              const left = match.index! - offset,
                right = left + match[0].length;
              if (right > 0 && left < s.length) {
                const node = nodes[i],
                  current = node.textContent || "";
                node.textContent =
                  current.slice(0, Math.max(0, left)) +
                  (left >= 0 ? String(val) : "") +
                  current.slice(Math.max(0, right));
                node.setAttributeNS(
                  "http://www.w3.org/XML/1998/namespace",
                  "xml:space",
                  "preserve",
                );
              }
              offset += s.length;
            });
          }
        }
        if(!write && !checks) for(const [i,table] of children(doc,"tbl").entries()) {
          const rows=children(table,"tr");
          layoutItem("표 "+(i+1)+" · "+rows.length+"행",Array.from(rows[0]?.children || []).filter(cell=>cell.localName==="tc")
            .map(cell=>cell.textContent?.trim()).filter(Boolean).join(" | "));
        }
        for (const [i, cell] of children(doc, "tc").entries()) {
          if (
            children(cell, "t").some((n) => n.textContent?.trim()) ||
            children(cell, "tbl").length ||
            children(cell, "drawing").length ||
            children(cell, "vMerge").length
          )
            continue;
          const p = children(cell, "p")[0],
            label = cell.previousElementSibling?.textContent?.trim();
          if (!p || !label) continue;
          const id = path + "#cell" + i,
            val = field(id, label.slice(0, 80));
          checks?.push({path,location:label,expected:val===undefined?"":String(val),
            read:out=>children(children(out,"tc")[i],"t").map(run=>run.textContent || "").join("")});
          if (write && val !== undefined) {
            const r = doc.createElementNS(p.namespaceURI, "w:r"),
              t = doc.createElementNS(p.namespaceURI, "w:t");
            t.textContent = String(val);
            r.append(t);
            p.append(r);
          }
        }
        save(path, doc);
      }
    } else {
      const book = xml("xl/workbook.xml"),
        rels = children(xml("xl/_rels/workbook.xml.rels"), "Relationship");
      const strings = parts["xl/sharedStrings.xml"]
        ? children(xml("xl/sharedStrings.xml"), "si").map(
            (s) => s.textContent || "",
          )
        : [];
      for (const [sheetIndex,sheet] of children(book, "sheet").entries()) {
        if (
          sheet.getAttribute("state") &&
          sheet.getAttribute("state") !== "visible"
        )
          continue;
        const rel = rels.find(
          (r) =>
            r.getAttribute("Id") ===
            sheet.getAttributeNS(
              "http://schemas.openxmlformats.org/officeDocument/2006/relationships",
              "id",
            ),
        );
        const path = new URL(
          rel?.getAttribute("Target") || "",
          "https://local/xl/workbook.xml",
        ).pathname.slice(1);
        if (!/^xl\/worksheets\/[^/]+\.xml$/.test(path)) continue;
        const doc = xml(path);
        if (children(doc, "sheetProtection").length) continue;
        const relationshipFile=path.replace(/([^/]+)$/, "_rels/$1.rels");
        const tableDocuments:Document[]=[];
        if(parts[relationshipFile]) for(const relation of children(xml(relationshipFile),"Relationship")) {
          if(!relation.getAttribute("Type")?.endsWith("/table") || relation.getAttribute("TargetMode")==="External")continue;
          const target=new URL(relation.getAttribute("Target") || "", "https://local/"+path).pathname.slice(1);
          if(/^xl\/tables\/[^/]+\.xml$/.test(target) && parts[target]) tableDocuments.push(xml(target));
        }
        const sheetsFields=explicitExcelCells(book,sheet,sheetIndex,tableDocuments);
        const sheetName=sheet.getAttribute("name") || "시트";
        if(!write && !checks) {
          const used=children(doc,"dimension")[0]?.getAttribute("ref");
          layoutItem(sheetName,(used || "셀 범위")+" · 이름·표 필드 "+sheetsFields.size+"개");
          for(const table of tableDocuments)layoutItem(sheetName+" · "+(table.documentElement.getAttribute("displayName") || "표"),
            (table.documentElement.getAttribute("ref") || "")+" "+children(table,"tableColumn").map(col=>col.getAttribute("name")).join(" | "));
        }
        const merged = children(doc, "mergeCell").map((n) =>
          (n.getAttribute("ref") || "").split(":"),
        );
        const column = (s: string) => s.replace(/\d/g, "");
        const colNum = (s: string) =>
          [...column(s)].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0);
        const rowNum = (s: string) => Number(s.replace(/[A-Z]/g, ""));
        const sheetData=children(doc,"sheetData")[0];
        const rows=new Map(children(doc,"row").map(row=>[Number(row.getAttribute("r")),row]));
        const namedRows=new Map<number,string[]>();
        for(const address of sheetsFields.keys()) {
          const index=rowNum(address);
          const existing=namedRows.get(index);
          if(existing)existing.push(address);else namedRows.set(index,[address]);
        }
        const order=[...new Set([...rows.keys(),...namedRows.keys()])].sort((a,b)=>a-b);
        for (const [index,rowIndex] of order.entries()) {
          const knownRow=rows.get(rowIndex);
          const row=knownRow || doc.createElementNS(sheetData?.namespaceURI || doc.documentElement.namespaceURI,"row");
          if(!knownRow)row.setAttribute("r",String(rowIndex));
          const existing=children(row,"c");
          const addresses=new Set(existing.map(cell=>cell.getAttribute("r")));
          const extra=(namedRows.get(rowIndex) || []).filter(address=>!addresses.has(address)).map(address=>{
            const cell=doc.createElementNS(row.namespaceURI,"c");cell.setAttribute("r",address);return cell;
          });
          const sorted=[...existing,...extra].sort((a,b)=>colNum(a.getAttribute("r") || "")-colNum(b.getAttribute("r") || ""));
          let previous = "";
          for (const c of sorted) {
            const addr = c.getAttribute("r") || "",
              raw = children(c, "v")[0]?.textContent || "",
              type = c.getAttribute("t");
            const text =
              type === "s"
                ? strings[Number(raw)] || ""
                : type === "inlineStr"
                  ? c.textContent || ""
                  : raw;
            if (children(c, "f").length) continue;
            const placeholder = [...text.matchAll(marker)][0];
            if (text.trim() && placeholder?.[0] !== text && !sheetsFields.has(addr)) {
              previous = text;
              continue;
            }
            if (
              !addr ||
              merged.some(
                ([a, b]) =>
                  b &&
                  a !== addr &&
                  colNum(addr) >= colNum(a) &&
                  colNum(addr) <= colNum(b) &&
                  rowNum(addr) >= rowNum(a) &&
                  rowNum(addr) <= rowNum(b),
              )
            )
              continue;
            const id = sheet.getAttribute("name") + "!" + addr;
            const val = field(id, sheetsFields.get(addr) || placeholder?.[1] || previous || id,text);
            if(checks && (c.parentElement || val!==undefined)){
              const expected=val===undefined?type=== "b"?String(raw==="1"):text:String(val);
              checks.push({path,location:id,expected,read:(out,archive)=>{
                const saved=cellAt(out,addr);
                if(!saved)throw Error("셀을 찾을 수 없습니다.");
                const kind=saved.getAttribute("t"), value=children(saved,"v")[0]?.textContent || "";
                if(kind==="b")return String(value==="1");
                if(kind==="s")return children(xml("xl/sharedStrings.xml",archive),"si")[Number(value)]?.textContent || "";
                return kind==="inlineStr"?children(saved,"t").map(run=>run.textContent || "").join(""):value;
              }});
            }
            if (!write || val === undefined) continue;
            if(!c.parentElement) {
              row.insertBefore(c,existing.find(cell=>colNum(cell.getAttribute("r") || "")>colNum(addr)) || null);
              if(!row.parentElement && sheetData) {
                const next=order.slice(index+1).map(position=>rows.get(position)).find(Boolean);
                sheetData.insertBefore(row,next || null);
              }
            }
            c.replaceChildren();
            if (typeof val === "number" || typeof val === "boolean") {
              c.setAttribute("t", typeof val === "boolean" ? "b" : "n");
              const v = doc.createElementNS(c.namespaceURI, "v");
              v.textContent =
                typeof val === "boolean" ? String(+val) : String(val);
              c.append(v);
            } else {
              c.setAttribute("t", "inlineStr");
              const item = doc.createElementNS(c.namespaceURI, "is"),
                t = doc.createElementNS(c.namespaceURI, "t");
              t.textContent = val;
              item.append(t);
              c.append(item);
            }
          }
        }
        save(path, doc);
      }
      if (write) {
        let calc = children(book, "calcPr")[0];
        if (!calc) {
          calc = book.createElementNS(
            book.documentElement.namespaceURI,
            "calcPr",
          );
          book.documentElement.append(calc);
        }
        calc.setAttribute("fullCalcOnLoad", "1");
        save("xl/workbook.xml", book);
      }
    }
    return output;
  }
  function formulaMap(archive:typeof parts){
    const formulas=new Map<string,string>();
    for(const path of Object.keys(archive).filter(item=>/^xl\/worksheets\/[^/]+\.xml$/.test(item))){
      for(const c of children(xml(path,archive),"c")){
        const formula=children(c,"f")[0];
        if(formula){
          const key=path+"!"+c.getAttribute("r");
          const attributes=Array.from(formula.attributes,attr=>[attr.name,attr.value]).sort();
          formulas.set(key,JSON.stringify([formula.textContent,attributes]));
        }
      }
    }
    return formulas;
  }
  function verify(output:Uint8Array,values:Record<string,Scalar>){
    let total=0,formulaCount=0,copied=0;
    const issues:string[]=[];
    try{
      let size=0;
      const archive=unzipSync(output,{filter(entry){
        size+=entry.originalSize;
        if(size>32*1024*1024)throw Error("작성본의 압축 해제 한도를 초과했습니다.");
        return true;
      }});
      if(advanced){
        for(const path of Object.keys(parts).filter(p=>/^word\/(document|header\d+|footer\d+)\.xml$/.test(p)))xml(path,archive);
        return {total,formulaCount,copied,issues,structureOnly:true};
      }
      const checks:Check[]=[];
      process(values,false,checks);
      const parsed=new Map<string,Document>();
      for(const check of checks){
        try{
          let doc=parsed.get(check.path);
          if(!doc){doc=xml(check.path,archive);parsed.set(check.path,doc);}
          if(check.read(doc,archive)!==check.expected) issues.push(check.location+" 값이 예상과 다릅니다.");
          total++;
        }catch{issues.push(check.location+" 위치를 읽을 수 없습니다.");}
      }
      if(!word){
        const original=formulaMap(parts),saved=formulaMap(archive);
        formulaCount=original.size;
        for(const key of new Set([...original.keys(),...saved.keys()])){
          if(original.get(key)!==saved.get(key)) issues.push(key+" 수식이 변경되었습니다.");
        }
      }
      copied=Object.keys(values).length;
    }catch(err){issues.push(String(err));}
    return {total,formulaCount,copied,issues,structureOnly:false};
  }
  process({}, false);
  if (!advanced && !fields.size && !additional.size)
    throw Error(
      "입력란을 찾지 못했습니다. Word에는 {{ 필드명 }} 또는 항목명 옆의 빈 표 셀을, Excel에는 자리표시자나 서식 있는 빈 셀을 사용하세요.",
    );
  return {
    name: file.name,
    bytes,
    advanced,
    identity: Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",bytes)),b=>b.toString(16).padStart(2,"0")).join(""),
    fields: [...fields.values()],
    baseFields:[...fields.values()],
    candidates:[...additional.values()],
    layout,
    excerpt: descriptions.join("\n").slice(0, 30000),
    verify,
    render: (values: Record<string, Scalar>) => zipSync(process(
      Object.fromEntries(Object.entries(values).filter(([key])=>fields.has(key) || additional.has(key))),true)),

  };
}
