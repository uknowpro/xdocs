import { nestedFields, resourceSchema } from "./resource-form.mjs";

const identifier = /^[a-zA-Z_][\w-]*$/;
const object = value => value && typeof value === "object" && !Array.isArray(value);
const quote = value => JSON.stringify(value.replaceAll("${","$${").replaceAll("%{","%%{"));
const unsupported = label => { throw Error(label); };

function stringExpression(value) {
  let text = "", start = 0;
  function encoded(end) { return JSON.stringify(value.slice(start,end)).slice(1,-1); }
  for (let cursor=0; cursor<value.length-1; cursor++) {
    const next = value[cursor+1];
    if ((value[cursor]==="$" || value[cursor]==="%") && next===value[cursor] && value[cursor+2]==="{") {
      cursor+=2;
      continue;
    }
    if (next!=="{" || !["$","%"].includes(value[cursor])) continue;
    let depth=1, end=cursor+2, inString=false;
    for (; end<value.length && depth; end++) {
      const character=value[end];
      if (inString && character==="\\") end++;
      else if (character==='"') inString=!inString;
      else if (!inString && character==="{") depth++;
      else if (!inString && character==="}") depth--;
    }
    if (depth || /[\n\r]/.test(value.slice(cursor,end))) return unsupported("복합 템플릿");
    if (cursor===0 && end===value.length && value[0]==="$" && !/^\$\{\s*~|~\s*\}$/.test(value))
      return value.slice(2,-1).trim();
    text += encoded(cursor) + value.slice(cursor,end);
    cursor=end-1;
    start=end;
  }
  return '"' + text + encoded(value.length) + '"';
}
function expression(value, literal = false) {
  if (typeof value === "string") return literal ? quote(value) : stringExpression(value);
  if (Array.isArray(value)) return "[" + value.map(item=>expression(item,literal)).join(", ") + "]";
  if (object(value)) return "{ " + Object.entries(value).map(([key,item])=>
    (identifier.test(key) ? key : quote(key)) + " = " + expression(item,literal)).join(", ") + " }";
  return JSON.stringify(value);
}

const knownBlocks = {
  "provider.azurerm": new Set(["features"]),
  "resource.aws_instance": new Set(["metadata_options","root_block_device"]),
  "resource.azurerm_network_interface": new Set(["ip_configuration"]),
  "resource.azurerm_linux_virtual_machine": new Set(["admin_ssh_key","os_disk","source_image_reference"]),
  "resource.google_compute_instance": new Set(["boot_disk","boot_disk.initialize_params","network_interface"]),
  terraform:new Set(["required_providers"]),
  resource:new Set(["lifecycle","lifecycle.precondition","lifecycle.postcondition","connection","provisioner"]),
};
const literalByBlock = {
  terraform:new Set(["required_version"]),
  module:new Set(["source","version"]),
  variable:new Set(["default","description","sensitive","nullable"]),
};
const traversals = /^(?:[A-Za-z_][\w-]*)(?:\.[A-Za-z_][\w-]*|\[(?:\d+|"(?:\\.|[^"\\])*")\])*$/;
function traversal(value) {
  if (typeof value !== "string") return unsupported("리소스 참조");
  const text=value.replace(/^\$\{\s*|\s*\}$/g,"");
  return traversals.test(text) ? text : unsupported("리소스 참조");
}
function attribute(base, name, value, parent) {
  if ((base==="resource" || base==="module") && !parent && name==="depends_on")
    return Array.isArray(value) ? "["+value.map(traversal).join(", ")+"]" : unsupported("depends_on");
  if (base==="resource" && !parent && name==="provider") return traversal(value);
  if (base==="module" && !parent && name==="providers" && object(value))
    return "{ "+Object.entries(value).map(([key,alias])=>traversal(key)+" = "+traversal(alias)).join(", ")+" }";
  if (base==="resource" && parent==="lifecycle" && ["ignore_changes","replace_triggered_by"].includes(name)) {
    if (name==="ignore_changes" && value==="all") return "all";
    return Array.isArray(value) ? "["+value.map(traversal).join(", ")+"]" : unsupported(name);
  }
  if (base==="variable" && name==="type")
    return typeof value==="string" && /^(?:string|number|bool|any)$/.test(value) ? value : unsupported("변수 형식");
  return expression(value,Boolean(literalByBlock[base]?.has(name) || base==="terraform"));
}
function renderBlock(base, name, labels, values, type, fields, depth = 0, parent = "") {
  if (!object(values) || !identifier.test(name) || depth>25) return unsupported("블록 구조");
  const prefix="  ".repeat(depth), lines=[];
  for (const [key,value] of Object.entries(values)) {
    const path=parent ? parent+"."+key : key;
    const descriptor=fields?.[key];
    const [mode,index] = Array.isArray(descriptor?.[0]) ? descriptor[0] : [];
    const block = knownBlocks[base+"."+type]?.has(path) || knownBlocks[base]?.has(path) || descriptor?.[3] === "block";
    if (block) {
      if (key==="provisioner") return unsupported("provisioner");
      if (mode==="map") {
        for (const [label,body] of Object.entries(value)) lines.push(renderBlock(base,key,[label],body,type,nestedFields(index),depth+1,path));
      } else {
        for (const body of Array.isArray(value) ? value : [value]) {
          if (body == null) continue;
          lines.push(renderBlock(base,key,[],body,type,typeof index==="number" ? nestedFields(index) : undefined,depth+1,path));
        }
      }
    } else {
      if (typeof index==="number" && !descriptor?.[3] && value != null) return unsupported(path+" · nested field");
      if (!identifier.test(key) || key==="//") return unsupported("속성 이름");
      lines.push(prefix+"  "+key+" = "+attribute(base,key,value,parent));
    }
  }
  return prefix + [name,...labels.map(quote)].join(" ")+" {"+(lines.length ? "\n"+lines.join("\n")+"\n"+prefix : "")+"}";
}

export function nativeTerraform(config) {
  const sections=[], retained={}, warnings=[];
  for (const [kind,body] of Object.entries(config)) {
    if (kind==="terraform") {
      sections.push(renderBlock(kind,kind,[],body,"",undefined));
      continue;
    }
    if (kind==="resource") {
      for (const [type,instances] of Object.entries(body)) {
        for (const [name,values] of Object.entries(instances)) {
          try {
            const schema=resourceSchema(values.provider==="google-beta" ? "beta_"+type : type);
            sections.push(renderBlock(kind,kind,[type,name],values,type,schema?.fields));
          } catch (error) {
            ((retained.resource ??= {})[type] ??= {})[name]=values;
            warnings.push(type+"."+name+" · "+error.message);
          }
        }
      }
    } else for (const [name,values] of Object.entries(body)) {
      sections.push(renderBlock(kind,kind,[name],values,name,undefined));
    }
  }
  return { hcl:sections.join("\n\n")+"\n", retained, warnings };
}
