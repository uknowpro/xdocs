import { useState } from "react";
import { AVM_MODULES, catalogVersions } from "../shared/architecture.mjs";
import { openPack, storePack } from "./schema-pack-storage";
import type { SchemaPack } from "./schema-pack-storage";

export default function OfflineSchemaPack({ scope,pack,digest,readonly,onPack }: {
  scope:string; pack?:SchemaPack; digest?:string; readonly:boolean;
  onPack:(pack?:SchemaPack,digest?:string)=>void;
}) {
  const [status,setStatus]=useState("");
  const [busy,setBusy]=useState(false);
  async function load(file?:File) {
    if (!file || busy) return;
    setBusy(true);
    setStatus("");
    try {
      const {data,pack,digest}=await openPack(file);
      await storePack(scope,{data,digest});
      onPack(pack,digest);
      setStatus("이 기기의 워크스페이스에 스키마 팩을 적용했습니다.");
    } catch(error) { setStatus(String(error)); }
    finally { setBusy(false); }
  }
  async function clear() {
    try {
      await storePack(scope);
      onPack();
      setStatus("내장 스키마로 돌아갔습니다.");
    } catch(error) { setStatus(String(error)); }
  }
  return <details className="arch-review-issues">
    <summary>오프라인 스키마 팩</summary>
    <details><summary>내장 공급자와 AVM</summary>
      {Object.entries(catalogVersions).map(([name,version])=><p key={name}>{name} · {String(version)}</p>)}
      {Object.entries(AVM_MODULES).map(([id,module])=><p key={id}>{module.source} · {module.version}</p>)}
    </details>
    {!readonly && <label>로컬 스키마 팩 JSON <input type="file" accept=".json" disabled={busy} onChange={event=>{
      const input=event.currentTarget, file=input.files?.[0];
      input.value="";
      void load(file);
    }}/></label>}
    {pack && <>
      <p><strong>{pack.name}</strong> · SHA-256 <code title={digest}>{digest?.slice(0,16)}</code></p>
      {[...pack.providers.values()].map(provider=><p key={provider.source+provider.version}>{provider.source} · {provider.version} · {provider.count}개 리소스</p>)}
      {[...pack.modules.values()].map(module=><details key={module.source+module.version}>
        <summary>{module.source} · {module.version}</summary>
        <p>입력 {module.inputs.length}개 · 출력 {module.outputs.length}개</p>
        {module.inputs.map(input=><p key={input.name}>입력 · {input.name} {input.type} {input.required?"· 필수":""} {input.sensitive?"· 민감 값":""}</p>)}
        {module.outputs.map(output=><p key={output.name}>출력 · {output.name} {output.type} {output.sensitive?"· 민감 값":""}</p>)}
      </details>)}
      {!readonly && <button type="button" onClick={()=>void clear()} disabled={busy}>내장 스키마 사용</button>}
    </>}
    {status && <p role="status">{status}</p>}
  </details>;
}
