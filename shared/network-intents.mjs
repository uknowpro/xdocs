const endpoint = /^[\p{L}\p{N}._:/@\[\]-]{1,160}$/u;
export function validateNetworkIntents(intents) {
  return Array.isArray(intents) && intents.length<=120 &&
    new Set(intents.map(item=>item?.id)).size===intents.length && intents.every(item=>
      item && typeof item.id==="string" && /^[a-z0-9-]{36}$/i.test(item.id) &&
      typeof item.source==="string" && endpoint.test(item.source) &&
      typeof item.target==="string" && endpoint.test(item.target) && item.source!==item.target &&
      (item.port===undefined || (Number.isInteger(item.port) && item.port>0 && item.port<=65535)) &&
      (item.protocol===undefined || ["TCP","UDP","HTTP","HTTPS","GRPC","ICMP"].includes(item.protocol)));
}
const normalized = value => String(value || "").trim().toLowerCase().replace(/\.$/,"");
function variants(label) {
  const parts=label.split(" / ").map(normalized).filter(Boolean);
  const [namespace,,name]=parts;
  return new Set([normalized(label),...parts,!name ? "" : namespace+"/"+name,...parts.flatMap(part=>{
    const host=/^([^/:]+):\d+$/.exec(part)?.[1];
    return host ? [host] : [];
  })]);
}
function supports(path, query) {
  const ports=new Set(path.ports || []);
  const protocols=new Set((path.protocols || []).map(value=>String(value).toUpperCase()));
  if (query.port!==undefined && !ports.has(query.port)) return false;
  if (query.protocol && !protocols.has(query.protocol)) return false;
  return true;
}
export function compareNetworkIntents(intents, paths, flows = []) {
  const covered=new Set();
  const results=intents.map(intent=>{
    const source=normalized(intent.source), target=normalized(intent.target);
    const indexes=paths.flatMap((path,index)=>{
      const labels=path.nodes.map(variants);
      const start=labels.findIndex(values=>values.has(source));
      if (start<0 || !labels.slice(start+1).some(values=>values.has(target)) || !supports(path,intent)) return [];
      covered.add(index);
      return [index];
    });
    const observed=flows.filter(flow=>normalized(flow.source)===source && normalized(flow.target)===target &&
      (intent.port===undefined || Number(flow.port)===intent.port) && (!intent.protocol || intent.protocol===flow.protocol));
    return {intent,indexes,observed:observed.reduce((sum,flow)=>sum+flow.records,0)};
  });
  return {results,unplanned:paths.flatMap((_,index)=>covered.has(index)?[]:[index])};
}
