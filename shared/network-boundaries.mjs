import { orthogonalRoute } from "./orthogonal-route.mjs";
import {serviceGlyph} from "./service-glyph.mjs";
import { compatibleFields, argumentReferences } from "./resource-form.mjs";
// Only membership fields produce nesting. General dependencies stay in the reference graph.
export const placementFields = {
  aws_route_table:["vpc","aws_vpc","vpc_id"],
  azurerm_network_security_group:["group","azurerm_resource_group","resource_group_name"],
  google_compute_router:["network","google_compute_network","network"],
  aws_subnet: ["vpc", "aws_vpc", "vpc_id"],
  aws_instance: ["subnet", "aws_subnet", "subnet_id"],
  azurerm_virtual_network: [
    "group",
    "azurerm_resource_group",
    "resource_group_name",
  ],
  azurerm_subnet: [
    "network",
    "azurerm_virtual_network",
    "virtual_network_name",
  ],
  azurerm_network_interface: ["subnet", "azurerm_subnet"],
  azurerm_windows_virtual_machine: ["subnet", "azurerm_subnet"],
  azurerm_linux_virtual_machine: ["subnet", "azurerm_subnet"],
  azurerm_storage_account: [
    "group",
    "azurerm_resource_group",
    "resource_group_name",
  ],
  avm_virtual_network: ["group", "avm_resource_group"],
  google_compute_subnetwork: ["network", "google_compute_network", "network"],
  google_compute_instance: ["subnet", "google_compute_subnetwork"],
  k8s_deployment: ["namespace", "k8s_namespace"],
  k8s_configmap: ["namespace", "k8s_namespace"],
  k8s_pvc: ["namespace", "k8s_namespace"],
};
// An indexed traversal identifies the declaration, but selecting an instance needs evaluation.
export function indexedPlacementTarget(node, nodes) {
  if (!node?.imported || typeof node.placementValue !== "string") return;
  const match = node.placementValue.match(
    /^\$\{\s*((?:data\.)?[\w-]+\.[\w-]+)\s*\[\s*each\.key\s*\]\.(?:id|name|self_link)\s*\}$/,
  );
  if (!match) return;
  const targetKind = [
    "azurerm_linux_virtual_machine",
    "azurerm_windows_virtual_machine",
  ].includes(node.kind)
    ? "azurerm_network_interface"
    : placementFields[node.kind]?.[1];
  return nodes.find(
    (target) =>
      target.address === match[1] &&
      target.kind === targetKind &&
      target.multipleInstances,
  );
}

export function canPlace(model, child, parent) {
  if (child && !child.imported && child.props.arguments !== undefined) {
    if (!parent || parent.imported || child.id===parent.id || model.presentation?.locked?.includes(child.id) || !containerKinds.has(parent.kind)) return false;
    try {const args=JSON.parse(child.props.arguments);return args && typeof args==="object" && !Array.isArray(args) && compatibleFields(child.kind,parent.kind).length===1;} catch{return false;}
  }
  const rule = placementFields[child?.kind];
  return !!(
    rule &&
    parent &&
    rule[1] === parent.kind &&
    child.id !== parent.id &&
    !model.presentation?.locked?.includes(child.id) &&
    (child.imported
      ? child.placementSource &&
        parent.imported &&
        parent.address &&
        !parent.multipleInstances
      : !parent.imported)
  );
}
export const containerKinds = new Set([
  "aws_vpc",
  "aws_subnet",
  "azurerm_resource_group",
  "azurerm_virtual_network",
  "azurerm_subnet",
  "google_compute_network",
  "google_compute_subnetwork",
  "avm_virtual_network",
  "avm_resource_group",
  "k8s_namespace",
]);
const providers = {
  aws: "AWS", awscc:"AWS",
  azuread:"Azure",azapi:"Azure",arm:"Azure",beta:"GCP",
  azurerm: "Azure",
  avm: "Azure",
  google: "GCP",
  k8s: "Kubernetes",
};
const colors = {
  AWS: "#a66016",
  Azure: "#236d99",
  GCP: "#386ca2",
  Kubernetes: "#6359a0",
  Terraform: "#696879",
};
const escape = (v) =>
  String(v).replace(
    /[&<>"']/g,
    (c) =>
      ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&apos;",
      })[c],
  );
export function boundaryLayout(model) {
  const byId = new Map(model.nodes.map((n) => [n.id, n])),
    byAddress = new Map(
      model.nodes.filter((n) => n.address).map((n) => [n.address, n]),
    );
  const groups = new Map(),
    children = new Map(),
    parents = new Map();
  function direct(n) {
    if (!n.imported && n.props.arguments !== undefined) {
      try {
        for (const ref of argumentReferences(JSON.parse(n.props.arguments))) {
          const target=byId.get(ref.address.split(".")[1]);
          if (target && ref.address===target.kind+"."+target.id && containerKinds.has(target.kind) && compatibleFields(n.kind,target.kind).includes(ref.path)) return target;
        }
      } catch { /* Incomplete JSON has no resolved membership. */ }
      return;
    }
    const rule = placementFields[n.kind];
    if (!rule) return;
    const p = n.imported
      ? byAddress.get(n.scopeAddress)
      : byId.get(n.props[rule[0]]);
    if (p?.kind === rule[1]) return p;
  }
  for (const n of model.nodes) {
    let p = direct(n);
    if (n.imported && n.nicAddress) {
      const nic = byAddress.get(n.nicAddress);
      if (nic?.kind === "azurerm_network_interface" && !nic.multipleInstances)
        p = direct(nic);
    }
    if (!n.imported) {
      const dep =
        n.kind === "k8s_service"
          ? byId.get(n.props.deployment)
          : n.kind === "k8s_ingress"
            ? byId.get(byId.get(n.props.service)?.props.deployment)
            : null;
      if (dep?.kind === "k8s_deployment") p = direct(dep);
      if (n.kind === "avm_storage_account") {
        const network = byId.get(n.props.network);
        if (network?.kind === "avm_virtual_network") p = direct(network);
      }
    }
    if (p) {
      parents.set(n.id, p.id);
      if (!children.has(p.id)) children.set(p.id, []);
      children.get(p.id).push(n);
    } else {
      const provider = providers[(n.kind.startsWith("service_")?n.kind.split("_")[1]:n.kind.split("_")[0])] || ({gcp:"GCP",azure:"Azure"}[n.kind.split("_")[1]]) || "Terraform";
      if (!groups.has(provider)) groups.set(provider, []);
      groups.get(provider).push(n);
    }
  }
  const gap = 9,
    header = 44,
    pad = 10;
  const folded = new Set(model.presentation?.folded || []);
  const representatives = new Map();
  function hide(n, container) {
    representatives.set(n.id, container);
    let count = 1;
    for (const c of children.get(n.id) || []) count += hide(c, container);
    return count;
  }
  const sections = [];
  const scopeOf = child => child.kind === "aws_subnet" ? child.locationScope || child.props.availability_zone :
    child.kind === "google_compute_subnetwork" ? child.locationScope || child.props.region || (!child.imported && model.settings?.gcp_region) : "";
  function childGroups(n) {
    const grouped=new Map();
    for(const child of children.get(n.id)||[]) {
      const scope=scopeOf(child)||"";
      if(!grouped.has(scope))grouped.set(scope,[]);
      grouped.get(scope).push(child);
    }
    return grouped;
  }
  const frames = [], boxes = [];
  const layouts = model.presentation?.arrangements || {};
  const cached = new Map();
  function pack(items, columns) {
    const ordered = columns ? [...items].sort((a,b) => Number(containerKinds.has(b.kind)) - Number(containerKinds.has(a.kind))
      || a.label.localeCompare(b.label,"en") || a.id.localeCompare(b.id,"en")) : items;
    const rows = [];
    for (let i=0; i<ordered.length; i+=columns) rows.push(ordered.slice(i,i+columns));
    const rowWidths = rows.map(row => row.reduce((width, item) => width + measure(item).w, (row.length - 1) * gap));
    const rowHeights = rows.map(row => Math.max(...row.map(item => measure(item).h)));
    return { rows, rowHeights, w:Math.max(0,...rowWidths), h:rowHeights.reduce((h,row) => h + row + gap,0) };
  }
  function measure(n) {
    const known = cached.get(n.id);
    if (known) return known;
    const groups = [];
    if (!folded.has(n.id)) {
      for (const [scope,kids] of childGroups(n)) groups.push({ scope, ...pack(kids, layouts[n.id] === "columns" ? 2 : 1) });
    }
    const h = groups.length
      ? header + pad + groups.reduce((sum, group) => sum + group.h + (group.scope ? 26 : 0),0)
      : header + (containerKinds.has(n.kind) ? 12 : 0);
    const w = Math.max(142, ...groups.map(group => group.w + (group.scope ? 2*(pad+5) : 2*pad)));
    const extent = {w,h,groups};
    cached.set(n.id,extent);
    return extent;
  }
  function placeRows(group, x, y, width, provider, depth) {
    group.rows.forEach((row,index) => {
      let left = x;
      const minimum = row.reduce((sum,n) => sum + measure(n).w,0) + (row.length-1)*gap;
      const extra = (width-minimum)/row.length;
      for(const n of row) {
        const w = measure(n).w + extra;
        place(n,left,y,w,provider,depth);
        left += w + gap;
      }
      y += group.rowHeights[index] + gap;
    });
  }
  function place(n, x, y, w, provider, depth) {
    const extent = measure(n);
    representatives.set(n.id, n.id);
    const hidden = folded.has(n.id)
      ? (children.get(n.id) || []).reduce((sum, c) => sum + hide(c, n.id), 0)
      : 0;
    boxes.push({
      hidden, id:n.id, label:n.label, kind:n.kind, x, y, w, h:extent.h, provider, depth,
      container:containerKinds.has(n.kind), cidr:n.props.cidr || "", parent:parents.get(n.id),
    });
    let top = y + header;
    for (const group of extent.groups) {
      const inset = group.scope ? pad+5 : pad;
      if (group.scope) {
        sections.push({scope:group.scope,x:x+pad,y:top,w:w-2*pad,h:23+group.h});
        top+=26;
      }
      placeRows(group,x+inset,top,w-2*inset,provider,depth+1);
      top+=group.h;
    }
  }
  let index = 0, left = 10, top = 10, rowHeight = 0, width = 310;
  for (const [provider, roots] of groups) {
    if (index > 0 && index % 2 === 0) {
      top += rowHeight + 14;
      rowHeight = 0;
      left = 10;
    }
    const group = pack(roots, layouts["@all"] === "columns" ? 2 : 1);
    const w = Math.max(290,group.w + 2*pad);
    const h = header + pad + group.h;
    frames.push({ provider, x:left, y:top, w, h });
    placeRows(group,left+pad,top+header,w-2*pad,provider,0);
    width = Math.max(width,left+w+10);
    left += w+14;
    rowHeight = Math.max(rowHeight, h);
    index++;
  }
  return { frames, sections, representatives, parents, boxes, width, height:top+rowHeight+10 };
}
/** @param {any} model @param {string} selected @param {Array<{source:string,target:string,field:string}>} references */
function anchor(box, side) {
  switch (side) {
    case "left":
      return [box.x + 5, box.y + 20];
    case "top":
      return [box.x + box.w / 2, box.y + 2];
    case "bottom":
      return [box.x + box.w / 2, box.y + box.h - 2];
    default:
      return [box.x + box.w - 5, box.y + 20];
  }
}
// Draw a small bridge where this polyline crosses a previously drawn edge.
function connectorPath(points, previous, crossings) {
  let path = "M" + points[0].join(" ");
  const segments = [];
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1],
      b = points[i];
    if (a[0] === b[0] && a[1] === b[1]) continue;
    const axis = a[1] === b[1] ? 0 : 1,
      fixed = 1 - axis;
    const dir = Math.sign(b[axis] - a[axis]);
    const hits = [];
    if (crossings)
      for (const [c, d] of previous) {
        const at = c[axis];
        if (
          at === d[axis] &&
          dir * (at - a[axis]) > 4 &&
          dir * (b[axis] - at) > 4 &&
          (a[fixed] - c[fixed]) * (a[fixed] - d[fixed]) < 0
        )
          hits.push(at);
      }
    const command = axis === 0 ? "H" : "V";
    let last;
    for (const at of hits.sort((x, y) => dir * (x - y))) {
      if (last !== undefined && Math.abs(last - at) < 8) continue;
      const end = [...a];
      end[axis] = at + dir * 3;
      path += command + (at - dir * 3) + " A3 3 0 0 1 " + end.join(" ");
      last = at;
    }
    path += command + b[axis];
    segments.push([a, b]);
  }
  previous.push(...segments);
  return path;
}
export function boundarySVG(
  model,
  selected = "",
  references = [],
  hover = "",
  dragging = "",
  planLabels = {},
) {
  const { frames, sections, boxes, width, height, representatives } =
    boundaryLayout(model);
  const text = (x, y, s, size = 12, weight = 400) =>
    '<text x="' +
    x +
    '" y="' +
    y +
    '" font-size="' +
    size +
    '" font-weight="' +
    weight +
    '">' +
    escape(s) +
    "</text>";
  const frame = frames
    .map(
      (f) =>
        '<g><rect x="' +
        f.x +
        '" y="' +
        f.y +
        '" width="' +
        f.w +
        '" height="' +
        f.h +
        '" rx="8" fill="#fbfcfd" stroke="#a5aeb6"/><rect x="' +
        (f.x + 12) +
        '" y="' +
        (f.y + 15) +
        '" width="5" height="15" rx="2" fill="' +
        colors[f.provider] +
        '"/>' +
        text(f.x + 24, f.y + 28, f.provider, 15, 650) +
        text(f.x+76,f.y+27, String((model.nodes.some(n=>n.imported)?"":{AWS:model.settings?.aws_region,Azure:model.settings?.azure_subscription,GCP:model.settings?.gcp_project}[f.provider])||"").slice(0,32),10) +
        "</g>",
    )
    .join("");
  // Preserve headers where cross-boundary references pass through nested boxes.
  const headerMask = model.presentation?.resources === false ? "" : boxes.map(b =>
    `<rect x="${b.x + 6}" y="${b.y + 5}" width="${b.w - 12}" height="32" fill="black"/>`).join("");
  const nodes = boxes
    .map((b) => {
      const x = b.x,
        y = b.y,
        c = colors[b.provider],
        active = selected === b.id;
      const label = b.label.length > 27 ? b.label.slice(0, 25) + "…" : b.label;
      const meta = b.hidden
        ? "접힘 · " + b.hidden + "개 리소스"
        : b.kind==="google_compute_network" ? "Global VPC" : b.cidr || b.kind;
      const locked = model.presentation?.locked?.includes(b.id);
      const annotation = model.presentation?.annotations?.[b.id];
      const eligible =
        dragging &&
        canPlace(
          model,
          model.nodes.find((n) => n.id === dragging),
          model.nodes.find((n) => n.id === b.id),
        );
      const paper =
        model.presentation?.resources === false ? ' visibility="hidden"' : "";

      const glyph = serviceGlyph(b.kind,b.container);
      return (
        "<g" +
        paper +
        '><rect data-boundary="' +
        escape(b.id) +
        '" x="' +
        x +
        '" y="' +
        y +
        '" width="' +
        b.w +
        '" height="' +
        b.h +
        '" rx="5" fill="' +
        (b.container ? (b.depth % 2 ? "#f8fbfd" : "#eff4f6") : "#fff") +
        '" stroke="' +
        (hover === b.id
          ? "#12794c"
          : eligible
            ? "#278767"
            : active
              ? "#175787"
              : b.container
                ? c
                : "#c3cbd2") +
        '" stroke-width="' +
        (hover === b.id ? 4 : eligible || active ? 2 : 1) +
        '" ' +
        (b.container && !active ? 'stroke-dasharray="5 3"' : "") +
        "/>" +
        '<g data-scope="' +
        escape(b.id) +
        '" role="button" tabindex="0" aria-label="컴포넌트 ' +
        escape(b.label) +
        '"><title>' +
        escape(b.label + " · " + meta) +
        '</title><rect fill="transparent" x="' +
        x +
        '" y="' +
        y +
        '" width="' +
        b.w +
        '" height="42"/>' +
        '<path d="' +
        glyph +
        '" transform="translate(' +
        (x + 9) +
        " " +
        (y + 11) +
        ')" fill="none" stroke="' +
        c +
        '" stroke-width="1.5"/>' +
        text(x + 36, y + 19, (locked ? "▣ " : "") + label, 12, 650) +
        text(
          x + 36,
          y + 34,
          planLabels[b.id] || (meta.length > 32 ? meta.slice(0, 31) + "…" : meta),
          10,
        ) +
        "</g></g>" +
        (model.presentation?.notes !== false && annotation
          ? text(x + 36, y + 43, String(annotation).slice(0, 40), 9)
          : "")
      );
    })
    .join("");
  const byId = new Map(boxes.map((b) => [b.id, b]));
  const segments = [];
  const notes =
    model.presentation?.notes === false
      ? []
      : model.presentation?.annotationLinks || [];
  const annotationLines = notes
    .map((link) => {
      const a = byId.get(representatives.get(link.source)),
        b = byId.get(representatives.get(link.target));
      if (!a || !b || a.id === b.id) return "";
      const [x1, y1] = anchor(a, "right"),
        [x2, y2] = anchor(b, "left");
      const mid = (x1 + x2) / 2;
      return (
        '<g data-annotation-link="true" pointer-events="none"><path fill="none" stroke="#805d35" stroke-dasharray="5 4" d="M' +
        x1 +
        " " +
        y1 +
        " H" +
        mid +
        " V" +
        y2 +
        " H" +
        x2 +
        '"/>' +
        text(mid + 3, (y1 + y2) / 2 - 3, link.label, 10) +
        "</g>"
      );
    })
    .join("");
  const arrows = references
    .filter(
      (e) =>
        representatives.get(e.source) === selected ||
        representatives.get(e.target) === selected,
    )
    .map(e => {
      const a = byId.get(representatives.get(e.source)),
        b = byId.get(representatives.get(e.target));
      if (!a || !b || a.id === b.id) return "";
      const key = [e.source, e.field, e.target].join(":");
      const [x1, y1] = anchor(
        a,
        model.presentation?.anchors?.[key + ":source"],
      );
      const [x2, y2] = anchor(
        b,
        model.presentation?.anchors?.[key + ":target"],
      );
      const point = model.presentation?.routes?.[key];
      const moved = Number.isFinite(point?.x) && Number.isFinite(point?.y);
      const obstacles = boxes.filter(box => box.id !== a.id && box.id !== b.id)
        .map(box => ({ x:box.x + 8, y:box.y + 6, w:box.w - 16, h:box.container ? 31 : box.h - 12 }));
      const automatic = moved ? [] : orthogonalRoute([x1,y1],[x2,y2],obstacles,{width,height});
      const [hx,hy] = moved ? [point.x,point.y] : automatic[Math.floor(automatic.length/2)] || [x1,y1];
      const source = model.nodes.find((n) => n.id === e.source),
        target = model.nodes.find((n) => n.id === e.target);
      const field = placementFields[source?.kind]?.[0];
      const reconnect =
        field &&
        a.id === e.source &&
        b.id === e.target &&
        !model.presentation?.locked?.includes(source.id) &&
        (source.imported
          ? source.placementSource && source.scopeAddress === target?.address
          : source.props[field] === e.target);
      const points = moved ? [[x1,y1],[hx,y1],[hx,hy],[x2,hy],[x2,y2]] : automatic;
      const route = connectorPath(
        points,
        segments,
        model.presentation?.crossings !== false,
      );
      return (
        '<path data-reference="true" d="' +
        route +
        '" fill="none" stroke="#246782" stroke-width="1.8" marker-end="url(#scope-arrow)"><title>' +
        escape(a.label + " → " + b.label + " · " + (e.label || e.field)) +
        '</title></path><circle pointer-events="all" data-bend="' +
        escape(key) +
        '" cx="' +
        hx +
        '" cy="' +
        hy +
        '" r="4" fill="#fff" stroke="#246782"><title>꺾임점 이동</title></circle>' +
        (reconnect
          ? '<circle data-reconnect="' +
            escape(source.id) +
            '" pointer-events="all" cx="' +
            x2 +
            '" cy="' +
            y2 +
            '" r="4" fill="#246782"><title>소속 참조 대상 변경</title></circle>'
          : "")
      );
    })
    .join("");
  return (
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' +
    width +
    " " +
    height +
    '" font-family="sans-serif" fill="#243440"><title>' +
    escape(model.title) +
    "</title>" +
    frame +
    nodes +
    sections.map(s=>'<g pointer-events="none"><rect x="'+s.x+'" y="'+s.y+'" width="'+s.w+'" height="'+s.h+'" rx="5" fill="none" stroke="#8391a1" stroke-dasharray="4 3"/>'+text(s.x+7,s.y+16,s.scope,10,600)+'</g>').join("") +
    annotationLines +
    (arrows
      ? '<defs><marker id="scope-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="5" markerHeight="5" orient="auto"><path d="M0 0L10 5L0 10Z" fill="#246782"/></marker><mask id="scope-header-mask" maskUnits="userSpaceOnUse"><rect width="100%" height="100%" fill="white"/>' + headerMask + '</mask></defs><g mask="url(#scope-header-mask)" pointer-events="none">' +
        arrows +
        "</g>"
      : "") +
    "</svg>"
  );
}
