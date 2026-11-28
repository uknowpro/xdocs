import { useMemo, useRef, useState } from "react";
import { comparePlanReviews, reviewPlan } from "../shared/plan-review.mjs";
import type { PlanRows } from "./PlanReview";

export default function PlanComparison({ before }: { before:PlanRows }) {
  const [other,setOther] = useState<{rows:PlanRows;name:string}>();
  const [status,setStatus] = useState("");
  const [query,setQuery] = useState("");
  const [limit,setLimit] = useState(30);
  const generation=useRef(0);
  const changed=useMemo(()=>other ? comparePlanReviews(before,other.rows) : [],[before,other]);
  const matches=changed.filter(entry=>entry.address.toLowerCase().includes(query.trim().toLowerCase()));
  return <details className="plan-comparison">
    <summary>두 plan 비교</summary>
    <label>비교 대상 plan JSON <input type="file" accept=".json" onChange={async event=>{
      const file=event.currentTarget.files?.[0];
      event.currentTarget.value="";
      if (!file) return;
      const ticket=++generation.current;
      setStatus("비교 파일을 읽는 중…");
      setOther(undefined);
      try {
        if(file.size>32*1024*1024) throw Error("비교 plan은 32 MiB 이하로 선택하세요.");
        const rows=reviewPlan(JSON.parse(await file.text()));
        if (ticket!==generation.current) return;
        setOther({rows,name:file.name});
        setStatus("");
        setQuery("");
        setLimit(30);
      } catch(error) { if (ticket===generation.current) setStatus(String(error)); }
    }}/></label>
    {status && <p role="status">{status}</p>}
    {other && <>
      <p role="status">{other.name} · 달라진 리소스 {changed.length}개</p>
      <label>비교 주소 찾기 <input value={query} onChange={event=>{setQuery(event.target.value);setLimit(30);}}/></label>
      {matches.slice(0,limit).map(row=><details key={row.address}>
        <summary>{row.address} · {row.before || "항목 없음"} → {row.after || "항목 없음"}</summary>
        {row.fields.map(field=><div key={field.key}>
          <strong>{field.key}</strong>
          <p>기준 plan · {field.from ? field.from.before + " → " + field.from.after : "변경 없음"}</p>
          <p>비교 plan · {field.to ? field.to.before + " → " + field.to.after : "변경 없음"}</p>
        </div>)}
      </details>)}
      {!matches.length && <p>비교할 차이가 없습니다.</p>}
      {matches.length>limit && <button onClick={()=>setLimit(limit+30)}>비교 결과 더 보기 ({limit}/{matches.length})</button>}
    </>}
  </details>;
}
