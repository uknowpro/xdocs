import { Inflate, strFromU8 } from "fflate";
import { architectureEdges, terraformAddress } from "../shared/architecture.mjs";
import { boundaryLayout } from "../shared/network-boundaries.mjs";
import type { ArchitectureModel } from "./ArchitectureDocument";

const MAX_DRAWIO = 2 * 1024 * 1024;
const MAX_CELLS = 5000;
const plainXml = (value: unknown) => String(value ?? "").replace(/[&<>"'\u0000-\u0008\u000b\u000c\u000e-\u001f]/g,
  character => ({ "&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&apos;" }[character] || ""));

export function drawioDocument(model: ArchitectureModel, free: boolean) {
  const drawing = boundaryLayout(model);
  const cells = new Map(drawing.boxes.map(box => [box.id,box]));
  const nodes = new Map(model.nodes.map(node => [node.id,node]));
  const corners = model.nodes.map(node => {
    const fallback = { x:node.x, y:node.y, w:184, h:56, parent:undefined, container:false };
    const box = free ? fallback : cells.get(node.id) || fallback;
    const parent = box.parent && cells.get(box.parent);
    const style = box.container ? "swimlane;fillColor=#eaf1f6;strokeColor=#627b90;startSize=28;" : "rounded=1;fillColor=#ffffff;strokeColor=#64839a;";
    return `<UserObject id="${node.id}" label="${plainXml(node.label)}" xdocsAddress="${plainXml(terraformAddress(node))}" xdocsKind="${plainXml(node.kind)}"><mxCell vertex="1" parent="${parent ? box.parent : "1"}" style="${style}html=0;whiteSpace=wrap;"><mxGeometry x="${box.x-(parent ? parent.x : 0)}" y="${box.y-(parent ? parent.y : 0)}" width="${box.w}" height="${box.h}" as="geometry"/></mxCell></UserObject>`;
  });
  const edges = architectureEdges(model).flatMap((edge, index) => nodes.has(edge.source) && nodes.has(edge.target)
    ? [`<mxCell id="e${index}" value="${plainXml(edge.label || edge.field)}" edge="1" parent="1" source="${edge.source}" target="${edge.target}" style="edgeStyle=orthogonalEdgeStyle;endArrow=block;html=0;"><mxGeometry relative="1" as="geometry"/></mxCell>`]
    : []);
  return `<?xml version="1.0" encoding="UTF-8"?><mxfile compressed="false"><diagram name="${plainXml(model.title)}"><mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/>${corners.join("")}${edges.join("")}</root></mxGraphModel></diagram></mxfile>`;
}

function parseXML(xml: string) {
  if (!xml.trim() || xml.length > MAX_DRAWIO || /<!\s*(?:DOCTYPE|ENTITY)\b/i.test(xml)) throw Error("허용되지 않는 도면 XML입니다.");
  const document = new DOMParser().parseFromString(xml,"application/xml");
  if (document.querySelector("parsererror")) throw Error("도면 XML 형식을 확인하세요.");
  return document.documentElement;
}
function decode(element: Element) {
  const compressed = element.textContent?.trim() || "";
  if (!/^[a-z0-9+/=]+$/i.test(compressed) || compressed.length > MAX_DRAWIO) throw Error("압축 도면 형식을 확인하세요.");
  let size = 0;
  const chunks: Uint8Array<ArrayBufferLike>[] = [];
  const stream = new Inflate((chunk) => {
    size += chunk.length;
    if (size > MAX_DRAWIO) throw Error("도면 압축 해제 크기가 2 MiB를 넘습니다.");
    chunks.push(chunk);
  });
  const data = Uint8Array.from(atob(compressed), character => character.charCodeAt(0));
  for (let offset=0; offset<data.length; offset+=4096) stream.push(data.subarray(offset,offset+4096),offset+4096>=data.length);
  const inflated = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) { inflated.set(chunk,offset); offset+=chunk.length; }
  return parseXML(decodeURIComponent(strFromU8(inflated)));
}

export type DiagramGeometry = { name:string; positions:Map<string,{x:number;y:number}>; ignored:number; locked:number };
export function readDrawio(xml: string, model: ArchitectureModel): DiagramGeometry[] {
  const content = parseXML(xml);
  const pages = content.tagName === "mxGraphModel" ? [content]
    : content.tagName === "mxfile" ? [...content.children].filter(element => element.tagName === "diagram") : [];
  if (!pages.length || pages.length > 20) throw Error("도면 페이지 수 또는 형식을 확인하세요.");
  const addresses = new Map(model.nodes.map(node => [terraformAddress(node),node]));
  const locked = new Set(model.presentation?.locked || []);
  return pages.map((page,index) => {
    const graph = page.tagName === "mxGraphModel" ? page : [...page.children].find(element => element.tagName === "mxGraphModel") || decode(page);
    const root = [...graph.children].find(element => element.tagName === "root");
    if (graph.tagName !== "mxGraphModel" || !root || root.children.length > MAX_CELLS) throw Error("도면의 도형과 그룹을 확인하세요.");
    const records = new Map<string,{cell:Element;address:string;kind:string}>();
    for (const element of root.children) {
      const cell = element.tagName === "mxCell" ? element : [...element.children].find(child => child.tagName === "mxCell");
      if (!cell) continue;
      const id = element.getAttribute("id") || cell.getAttribute("id");
      if (!id || records.has(id)) throw Error("도면의 도형 ID가 중복되거나 비어 있습니다.");
      records.set(id,{cell,address:element.getAttribute("xdocsAddress") || "",kind:element.getAttribute("xdocsKind") || ""});
    }
    function geometry(id: string) {
      const seen = new Set<string>();
      let x=0, y=0, current=records.get(id);
      while (current) {
        const geometry = [...current.cell.children].find(child => child.tagName === "mxGeometry");
        if (geometry?.getAttribute("relative") === "1") return;
        x += Number(geometry?.getAttribute("x") || 0);
        y += Number(geometry?.getAttribute("y") || 0);
        const parent = current.cell.getAttribute("parent");
        if (!parent) break;
        if (seen.has(parent) || seen.size >= 50) throw Error("도면 그룹 소속이 순환합니다.");
        seen.add(parent);
        current=records.get(parent);
      }
      if ([x,y].every(number => Number.isFinite(number) && Math.abs(number) <= 10000)) return {x,y};
    }
    const positions = new Map<string,{x:number;y:number}>();
    let ignored=0, skippedLocked=0;
    for (const [id,record] of records) {
      if (record.cell.getAttribute("vertex") !== "1") continue;
      const mapped = addresses.get(record.address);
      const position = mapped && mapped.kind === record.kind && geometry(id);
      if (!mapped || !position) { ignored++; continue; }
      if (locked.has(mapped.id)) { skippedLocked++; continue; }
      if (positions.has(mapped.id)) throw Error("같은 Terraform 주소가 한 도면에 여러 번 나타납니다.");
      positions.set(mapped.id,position);
    }
    return { name:(page.getAttribute("name") || `도면 ${index + 1}`).slice(0,80), positions, ignored, locked:skippedLocked };
  });
}
