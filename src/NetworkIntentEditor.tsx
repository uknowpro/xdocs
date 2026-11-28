import { useState } from "react";
import { validateNetworkIntents } from "../shared/network-intents.mjs";
import type { ArchitectureModel } from "./ArchitectureDocument";

export type NetworkIntent = {id:string;source:string;target:string;port?:number;protocol?:string};
export default function NetworkIntentEditor({ model,readonly,change }: {
  model:ArchitectureModel;readonly:boolean;change:(values:NetworkIntent[])=>void;
}) {
  const [source,setSource] = useState(""), [target,setTarget]=useState(""),
    [protocol,setProtocol]=useState(""), [port,setPort]=useState("");
  const [error,setError]=useState("");
  const rows=model.networkIntents || [];
  return <details className="arch-review-issues">
    <summary>의도한 네트워크 경로 · {rows.length}개</summary>
    {rows.length>0 && <ul>{rows.map(item=><li key={item.id}>
      {item.source} → {item.target}{item.protocol ? " · "+item.protocol : ""}{item.port ? " · "+item.port : ""}
      {!readonly && <button type="button" aria-label={item.source+" → "+item.target+" 삭제"} onClick={()=>change(rows.filter(row=>row.id!==item.id))}>삭제</button>}
    </li>)}</ul>}
    {!readonly && <form className="network-intent-fields" onSubmit={event=>{
      event.preventDefault();
      const next={id:crypto.randomUUID(),source:source.trim(),target:target.trim(),
        ...(port ? {port:Number(port)} : {}),...(protocol ? {protocol} : {})};
      if(!validateNetworkIntents([...rows,next]) || rows.some(row=>row.source===next.source && row.target===next.target && row.port===next.port && row.protocol===next.protocol)) {
        setError("서로 다른 엔드포인트 이름이나 IP, 포트와 중복 경로를 확인하세요.");
        return;
      }
      change([...rows,next]); setSource("");setTarget("");setProtocol("");setPort("");setError("");
    }}>
      <label>출발지<input required maxLength={160} value={source} onChange={event=>setSource(event.target.value)}/></label>
      <label>목적지<input required maxLength={160} value={target} onChange={event=>setTarget(event.target.value)}/></label>
      <label>프로토콜<select value={protocol} onChange={event=>setProtocol(event.target.value)}>
        <option value="">모두</option>{["TCP","UDP","HTTP","HTTPS","GRPC","ICMP"].map(item=><option key={item}>{item}</option>)}
      </select></label>
      <label>포트<input type="number" min="1" max="65535" value={port} onChange={event=>setPort(event.target.value)}/></label>
      {error && <p role="alert">{error}</p>}
      <button type="submit">경로 추가</button>
    </form>}
  </details>;
}
