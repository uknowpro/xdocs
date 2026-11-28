export const schemaPackFormat = "xdocs.schema/v1";
const identifier = /^[a-zA-Z_][\w-]*$/;
const version = /^\d+\.\d+\.\d+(?:[-+][a-z0-9.-]+)?$/i;
const sourcePath = /^[a-z0-9_.-]+\/[a-z0-9_-]+(?:\/[a-z0-9_-]+)?$/i;
const object = value => value && typeof value === "object" && !Array.isArray(value);

export function loadSchemaPack(data) {
  if (data?.format !== schemaPackFormat || typeof data.name !== "string" || !data.name.trim() || data.name.length > 100 ||
      !Array.isArray(data.providers) || data.providers.length>30 ||
      !Array.isArray(data.modules) || data.modules.length>300)
    throw Error("xdocs 스키마 팩 형식과 이름을 확인하세요.");

  const resources = new Map(), providerSpecs=new Map(), shapes=[];
  /** @type {Map<string,{source:string,version:string,inputs:{name:string,type:string,required:boolean,sensitive:boolean}[],outputs:{name:string,type:string,required:boolean,sensitive:boolean}[]}>} */
  const moduleSpecs = new Map();
  let fields = 0;
  function typeOf(type, depth=0) {
    if (depth>16) throw Error("스키마 형식 깊이가 너무 큽니다.");
    if (["string","number","bool","dynamic"].includes(type)) return type;
    if (!Array.isArray(type) || type.length!==2) throw Error("지원되지 않는 스키마 속성 형식입니다.");
    const [mode,child]=type;
    if (["list","set","map"].includes(mode)) return [mode,typeOf(child,depth+1)];
    if (mode==="tuple" && Array.isArray(child)) return [mode,child.map(item=>typeOf(item,depth+1))];
    if (mode==="object" && object(child)) return [mode,Object.fromEntries(Object.entries(child).map(([key,value])=>[key,typeOf(value,depth+1)]))];
    throw Error("지원되지 않는 스키마 컬렉션입니다.");
  }
  function shape(block, depth) {
    if (!object(block) || depth>20) throw Error("스키마 블록의 구조 또는 깊이를 확인하세요.");
    const result = Object.create(null);
    const entries = [...Object.entries(block.attributes || {}).map(([key,item])=>[key,item,false]),
      ...Object.entries(block.block_types || {}).map(([key,item])=>[key,item,true])];
    for (const [key,item,nestedBlock] of entries) {
      if (!identifier.test(key) || !object(item) || Object.hasOwn(result,key) || ++fields>400_000)
        throw Error("스키마 속성 수나 이름을 확인하세요.");
      if (!nestedBlock && !item.optional && !item.required) continue;
      const nested = nestedBlock ? item.block : item.nested_type;
      const mode = nestedBlock ? item.nesting_mode : nested?.nesting_mode;
      if (nested && !["list","set","map","single","group"].includes(mode)) throw Error("중첩 스키마의 배열 형식을 확인하세요.");
      result[key] = [nested ? [mode,shape(nested,depth+1)] : typeOf(item.type || "dynamic"),
        Boolean(nestedBlock ? item.min_items : item.required), Boolean(item.sensitive), nestedBlock ? "block" : "attribute"];
    }
    return shapes.push(result)-1;
  }
  for (const provider of data.providers) {
    if (!sourcePath.test(provider?.source || "") || !version.test(provider?.version || "") || !object(provider.resource_schemas))
      throw Error("공급자의 원본 주소와 정확한 버전, 리소스 스키마를 확인하세요.");
    const key = provider.source.split("/").at(-1);
    const pin = key + "@" + provider.version;
    if (providerSpecs.has(pin)) throw Error("중복된 공급자 이름과 버전이 있습니다.");
    providerSpecs.set(pin,{ source:provider.source,version:provider.version, count:Object.keys(provider.resource_schemas).length });
    for (const [kind,spec] of Object.entries(provider.resource_schemas)) {
      if (!identifier.test(kind)) throw Error("지원되지 않는 리소스 이름입니다.");
      const name = key==="google-beta" ? "beta_"+kind : kind;
      resources.set(pin+"|"+name,shape(spec?.block,0));
    }
  }
  function fieldsOf(input, mode) {
    if (!Array.isArray(input) || input.length>300) throw Error("모듈 입력 또는 출력이 너무 많습니다.");
    const names = new Set();
    return input.map(field=>{
      if (!identifier.test(field?.name || "") || names.has(field.name) ||
          (field.type!==undefined && (typeof field.type!=="string" || field.type.length>400)) ||
          (field.sensitive!==undefined && typeof field.sensitive!=="boolean") ||
          (field.required!==undefined && typeof field.required!=="boolean"))
        throw Error("모듈 "+mode+" 이름 또는 형식을 확인하세요.");
      names.add(field.name);
      // Keep names and types only. Default values are deliberately omitted from an offline pack.
      return {name:field.name,type:field.type || "",required:field.required===true,sensitive:field.sensitive===true};
    });
  }
  for (const module of data.modules) {
    if (!sourcePath.test(module?.source || "") || !version.test(module?.version || "")) throw Error("모듈 주소와 정확한 버전을 확인하세요.");
    const key=module.source.toLowerCase()+"@"+module.version;
    if (moduleSpecs.has(key)) throw Error("중복된 모듈 버전이 있습니다.");
    moduleSpecs.set(key,{source:module.source,version:module.version,inputs:fieldsOf(module.inputs,"입력"),outputs:fieldsOf(module.outputs,"출력")});
  }
  return { name:data.name,resources,providers:providerSpecs,modules:moduleSpecs,shapes };
}

export function packedResource(pack, kind, provider, exactVersion) {
  const id=pack?.resources.get(provider+"@"+exactVersion+"|"+kind);
  if (typeof id!=="number") return;
  return { fields:pack.shapes[id],fingerprint:"", shapes:pack.shapes };
}
