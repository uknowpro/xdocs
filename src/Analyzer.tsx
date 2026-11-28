import { AnalyzerEvidence } from "./AnalyzerEvidence";
import { useEffect, useMemo, useRef, useState } from "react";
import { api } from "./api";
import { analyzerReport, analyzerMarkdown } from "../shared/analyzer.mjs";
import { readPageRecovery, writePageRecovery } from "./page-recovery";
type Report = ReturnType<typeof analyzerReport>;
type RunInput = { target: string; helm?: string; renderVersion?: string; values?: string; engines?: string[]; mode: string };
type AnalysisRun = { id: string; at: string; report: Report; input: RunInput };
function NetworkPath({
  path,
  local,
}: {
  path: Report["paths"][number];
  local: boolean;
}) {
  const [edge, setEdge] = useState<number | null>(null);
  const matched = edge === null ? [] : path.edgeEvidence[edge-1] || [];
  const evidence = matched.length ? matched : path.evidence.map((_,i)=>i);
  return (
    <>
      <ol className="analyzer-path" data-inferred={/inferred|candidate|unresolved|partial/.test(path.status)}>
        {path.nodes.map((node, index) => (
          <li key={index}>
            {index > 0 &&
              (path.evidence.length ? (
                <button
                  type="button"
                  className="path-link"
                  aria-pressed={edge === index}
                  aria-label={
                    path.nodes[index - 1] + " → " + node + " 경로 근거"
                  }
                  onClick={() => setEdge(edge === index ? null : index)}
                >
                  →
                </button>
              ) : (
                <span aria-hidden="true">→ </span>
              ))}
            {node}
          </li>
        ))}
      </ol>
      {edge !== null && <small>{matched.length ? "선택한 연결의 근거" : "이 경로의 근거"}</small>}
      {evidence.map((j,i) => (
        <AnalyzerEvidence
          key={String(edge) + ":" + j}
          initiallyOpen={edge !== null && i === 0}
          evidence={path.evidence[j]}
          source={local ? path.sources[j] : undefined}
        />
      ))}
    </>
  );
}
export default function Analyzer({
  historyKey,
  readonly,
  settings,
  onSettings,
  onSave,
}: {
  historyKey: string;
  settings: Record<string, any>;
  onSettings: (s: Record<string, any>) => void;
  readonly: boolean;
  onSave: (title: string, body: string) => Promise<void>;
}) {
  const { mode, from, to, release, namespace, customValues } = settings;
  const category = mode === "helm-network" ? "network" : mode === "helm-upgrade" ? "upgrade" : mode;
  const helm = mode.startsWith("helm");
  const analysisTarget = helm ? "Helm 차트" : mode === "network" ? "프로젝트 폴더" : "Manifest";
  const edit = (key: string, value: string | boolean) =>
    onSettings({ ...settings, [key]: value });
  const [result, setResult] = useState<Report | null>(null),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  const [pathLimit, setPathLimit] = useState(25),
    [findingLimit, setFindingLimit] = useState(100);
  const [previous,setPrevious]=useState<Report|null>(null);
  const readingPath = useRef("");
  const [optionsOpen, setOptionsOpen] = useState(true);
  const [resultInput, setResultInput] = useState<RunInput>();
  const [runs, setRuns] = useState<AnalysisRun[]>([]);
  const [currentRun, setCurrentRun] = useState("");
  const [comparison, setComparison] = useState("");
  const [historyLoaded, setHistoryLoaded] = useState(false);
  const [historyError, setHistoryError] = useState("");
  const reportHeading = useRef<HTMLHeadingElement>(null);
  function visit(index:number) {
    setPathLimit(limit=>Math.max(limit,index+1));
    requestAnimationFrame(()=>{
      const target=document.getElementById("network-path-"+index) as HTMLDetailsElement | null;
      if (target) {target.open=true;target.scrollIntoView({block:"center"});target.querySelector("summary")?.focus({preventScroll:true});}
    });
  }
  const evidenceFiles = useMemo(()=>{
    const files=new Map<string,Set<number>>();
    result?.paths.forEach((path,index)=>path.files.forEach((file:string)=>{
      if (!file) return;
      if (!files.has(file)) files.set(file,new Set());
      files.get(file)!.add(index);
    }));
    return [...files];
  },[result]);
  const [localScan, setLocalScan] = useState(false);
  useEffect(() => {
    let mounted = true;
    void readPageRecovery<AnalysisRun[]>("analysis", historyKey).then(saved => {
      if (!mounted) return;
      if (saved?.length) {
        setRuns(saved);
        setCurrentRun(saved[0].id);
        setResult(saved[0].report);
        setResultInput(saved[0].input);
        setOptionsOpen(false);
        const earlier = saved.slice(1).find(run => run.report.title === saved[0].report.title);
        setPrevious(earlier?.report ?? null);
        setComparison(earlier?.id ?? "");
      }
    }).catch(() => { if (mounted) setHistoryError("이 기기의 분석 이력을 열 수 없습니다."); })
      .finally(() => { if (mounted) setHistoryLoaded(true); });
    return () => { mounted = false; };
  }, [historyKey]);
  function openRun(id: string) {
    const run = runs.find(entry => entry.id === id);
    if (!run) return;
    setCurrentRun(run.id);
    setResult(run.report);
    setResultInput(run.input);
    setPrevious(null);
    setComparison("");
    setLocalScan(false);
    readingPath.current = "";
    setPathLimit(25);
    setFindingLimit(100);
  }
  const pathsByEvidence = useMemo(() => {
    const index = new Map<string,number[]>();
    result?.paths.forEach((path,i)=>new Set<string>(path.evidence).forEach(key=>{
      if (key) index.set(key,[...(index.get(key)||[]),i]);
    }));
    return index;
  },[result]);
  const pathKeys=useMemo(()=>{
    const counts=new Map<string,number>();
    return result?.paths.map(path=>{
      const identity=JSON.stringify(path.nodes);
      const index=counts.get(identity)||0;
      counts.set(identity,index+1);
      return JSON.stringify([identity,index]);
    }) || [];
  },[result]);
  async function load(fn: () => Promise<unknown>, local = false, filename?: string) {
    if (!historyLoaded || busy) return;
    setBusy(true);
    setError("");
    try {
      const raw = await fn();
      if (raw != null) {
        const next=analyzerReport(raw);
        setPrevious(result?.title===next.title ? result : null);
        setComparison(result?.title === next.title ? currentRun : "");
        setResult(next);
        const meta = local ? (raw as { xdocsInput?: { project?: string; values?: string; engines?: Record<string, string> } }).xdocsInput : undefined;
        const input: RunInput = {
          target: local ? [analysisTarget, meta?.project].filter(Boolean).join(" · ") : filename || "분석 JSON",
          mode: local ? mode : "json",
          ...(meta?.values ? { values: meta.values } : {}),
          ...(meta?.engines ? { engines: Object.entries(meta.engines).map(([name, version]) => [name, version].filter(Boolean).join(" ")) } : {}),
          ...(local && helm ? { helm: [release, namespace].filter(Boolean).join(" / ") } : {}),
          ...(local && mode === "helm-network" ? { renderVersion: to } : {}),
        };
        setResultInput(input);
        const stored = { ...next, rowSources: [], paths: next.paths.map(path => ({ ...path, sources: [] })) };
        const run = { id: crypto.randomUUID(), at: new Date().toISOString(), report: stored, input };
        const archive = [run, ...runs].slice(0, 6);
        while (archive.length > 1 && new Blob([JSON.stringify(archive)]).size > 12_000_000) archive.pop();
        setCurrentRun(run.id);
        setRuns(archive);
        if (!archive.some(entry => entry.id === currentRun)) setComparison("");
        setHistoryError("");
        try { await writePageRecovery("analysis", historyKey, archive); }
        catch { setHistoryError("이 기기에 분석 이력을 저장하지 못했습니다."); }
        setLocalScan(local);
        const index=next.paths.findIndex(p=>JSON.stringify(p.nodes)===readingPath.current);
        setPathLimit(25);
        setOptionsOpen(false);
        if (index >= 0) visit(index);
        else {
          readingPath.current = "";
          requestAnimationFrame(() => {
            reportHeading.current?.scrollIntoView({ block: "nearest" });
            reportHeading.current?.focus({ preventScroll: true });
          });
        }
        setFindingLimit(100);
      }
    } catch (e) {
      setError(String(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="builder-panel analyzer">
      <header className="analyzer-header">
        <h2>Analyzer</h2>
        {result && <button type="button" className="button small" aria-expanded={optionsOpen}
          onClick={() => setOptionsOpen(!optionsOpen)}>분석 옵션 {optionsOpen ? "접기" : "열기"}</button>}
      </header>
      <fieldset hidden={!optionsOpen} disabled={busy || readonly || !historyLoaded}>
        <legend>프로젝트 분석</legend>
        <div className="analyzer-analysis-fields">
        <label>
          분석 종류
          <select value={category} onChange={(e) => edit("mode", e.target.value)}>
            <option value="network">네트워크</option>
            <option value="helm">Helm</option>
            <option value="manifest">Manifest</option>
            <option value="upgrade">쿠버네티스 업그레이드</option>
          </select>
        </label>
        {(category === "network" || category === "upgrade") && (
          <label>
            분석 대상
            <select value={mode} onChange={(e) => edit("mode", e.target.value)}>
              <option value={category}>{category === "network" ? "프로젝트" : "Manifest"}</option>
              <option value={category === "network" ? "helm-network" : "helm-upgrade"}>Helm 차트</option>
            </select>
          </label>
        )}
        {mode.endsWith("upgrade") && (
          <label>
            시작 Kubernetes 버전
            <input
              value={from}
              onChange={(e) => edit("from", e.target.value)}
            />
          </label>
        )}
        {category !== "network" && (
          <label>
            목표 Kubernetes 버전
            <input value={to} onChange={(e) => edit("to", e.target.value)} />
          </label>
        )}
        </div>
        {helm && (
          <details className="analyzer-helm-settings">
            <summary>Helm 렌더링 옵션 · {release} / {namespace}</summary>
            <div className="analyzer-analysis-fields">
            {mode === "helm-network" && (
              <label>
                Helm 렌더링 Kubernetes 버전
                <input value={to} onChange={(event) => edit("to", event.target.value)} />
              </label>
            )}
            <label>
              릴리스
              <input
                value={release}
                onChange={(e) => edit("release", e.target.value)}
              />
            </label>
            <label>
              네임스페이스
              <input
                value={namespace}
                onChange={(e) => edit("namespace", e.target.value)}
              />
            </label>
            <label>
              <span>
                <input
                  type="checkbox"
                  checked={customValues}
                  onChange={(e) => edit("customValues", e.target.checked)}
                />{" "}
                별도 values 파일 선택
              </span>
            </label>
            </div>
          </details>
        )}
        {api.analyzeDirectory ? (
          <button
            onClick={() =>
              void load(
                () =>
                  api.analyzeDirectory!({
                    mode,
                    from,
                    to,
                    release,
                    namespace,
                    customValues,
                  }),
                true,
              )
            }
          >
            폴더 선택 및 분석
          </button>
        ) : (
          <p>프로젝트 폴더 분석은 데스크톱 앱에서 실행합니다.</p>
        )}
        <label>
          기존 분석 JSON 열기
          <input
            type="file"
            accept=".json"
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = "";
              if (f)
                void load(async () => {
                  if (f.size > 8 * 1024 * 1024)
                    throw Error("8MB 이하의 보고서를 선택하세요.");
                  return JSON.parse(await f.text());
                }, false, f.name);
            }}
          />
        </label>
      </fieldset>
      {error && <p role="alert">{error}</p>}
      {historyError && <p role="status">{historyError}</p>}
      {runs.length > 0 && <details className="analyzer-history"><summary>이 기기의 분석 이력 · {runs.length}건</summary>
        <label>열어 볼 분석<select value={currentRun} disabled={busy} onChange={event => openRun(event.target.value)}>
          {runs.map(run => <option value={run.id} key={run.id}>{new Date(run.at).toLocaleString()} · {run.input.target} · {run.report.version || run.report.title}</option>)}
        </select></label>
        <label>비교 기준<select value={comparison} disabled={busy} onChange={event => {
          setComparison(event.target.value);
          setPrevious(runs.find(run => run.id === event.target.value)?.report ?? null);
        }}><option value="">비교 안 함</option>{runs.filter(run => run.id !== currentRun && run.report.title === result?.title).map(run =>
          <option value={run.id} key={run.id}>{new Date(run.at).toLocaleString()} · {run.input.target} · {run.report.version}</option>)}</select></label>
      </details>}
      {result && (
        <>
          <h3 ref={reportHeading} tabIndex={-1}>
            {result.title} {result.version}
          </h3>
          {resultInput && <dl className="analysis-input" aria-label="실행 당시 분석 설정">
            <div><dt>분석 대상</dt><dd>{resultInput.target}</dd></div>
            {(result.version || resultInput.renderVersion) && <div>
              <dt>Kubernetes 버전</dt><dd>{result.version || resultInput.renderVersion}</dd>
            </div>}
            {resultInput.helm && <div><dt>Helm 릴리스 / 네임스페이스</dt><dd>{resultInput.helm}</dd></div>}
            {resultInput.values && <div><dt>Helm values</dt><dd>{resultInput.values}</dd></div>}
            {!!resultInput.engines?.length && <div><dt>엔진</dt><dd>{resultInput.engines.join(" · ")}</dd></div>}
          </dl>}
          {previous && <details><summary>직전 분석과 변경 비교</summary>
            {(["추가","해소"] as const).map(label=>{
              const [left,right]=label==="추가"?[result,previous]:[previous,result];
              const entries=(r:Report)=>[...r.rows.map(row=>JSON.stringify(row)),...r.paths.map(p=>JSON.stringify([p.status,...p.nodes,...p.evidence]))];
              const other=new Set(entries(right)), changed=[...new Set(entries(left))].filter(v=>!other.has(v));
              return <section key={label}><strong>{label} {changed.length}건</strong><ul>{changed.map(v=><li key={v}>{JSON.parse(v).filter(Boolean).join(" · ")}</li>)}</ul></section>
            })}</details>}
          {result.rules && <p>규칙 {result.rules}</p>}
          {result.steps.length > 0 && <p>{result.steps.join(" → ")}</p>}
          {evidenceFiles.length>0 && <details><summary>파일별 경로 근거 · {evidenceFiles.length}개 파일</summary>
            {evidenceFiles.map(([file,indices])=><div key={file} className="evidence-file"><strong>{file}</strong>
              {[...indices].map(i=><button key={i} onClick={()=>visit(i)}>경로 {i+1}</button>)}</div>)}</details>}
          {result.paths.slice(0, pathLimit).map((p, i) => (
            <details key={pathKeys[i]} id={"network-path-"+i} open
              onFocus={()=>{readingPath.current=JSON.stringify(p.nodes);}} onClick={()=>{readingPath.current=JSON.stringify(p.nodes);}}>
              <summary>
                {p.status} · 경로 {i + 1}
              </summary>
              <NetworkPath
                path={p}
                local={localScan}
              />
            </details>
          ))}
          {pathLimit < result.paths.length && (
            <button onClick={() => setPathLimit((n) => n + 25)}>
              경로 더 보기 ({pathLimit}/{result.paths.length})
            </button>
          )}
          <h3>발견 및 조치 · {result.rows.length}건</h3>
          <ul>
            {result.rows.slice(0, findingLimit).map((row, i) => (
              <li key={i}>
                {row.filter(Boolean).join(" · ")}
                {pathsByEvidence.get(row[3])?.map(index => <button key={index} type="button" onClick={()=>visit(index)}>경로 {index+1} 보기</button>)}
                {localScan && result.rowSources[i] && (
                  <AnalyzerEvidence
                    key={result.rowSources[i].session}
                    evidence={row[3]}
                    source={result.rowSources[i]}
                  />
                )}
              </li>
            ))}
          </ul>
          {findingLimit < result.rows.length && (
            <button onClick={() => setFindingLimit((n) => n + 100)}>
              발견 더 보기 ({findingLimit}/{result.rows.length})
            </button>
          )}
          {result.notes.length > 0 && (
            <details>
              <summary>검사 범위 및 진단</summary>
              {result.notes.map((n, i) => (
                <p key={i}>{n}</p>
              ))}
            </details>
          )}
          <footer className="configuration-actions analyzer-actions"><button
            disabled={readonly || busy}
            onClick={async () => {
              setBusy(true);
              try {
                await onSave(result.title, analyzerMarkdown(result));
              } catch (e) {
                setError(String(e));
              } finally {
                setBusy(false);
              }
            }}
          >
            보고서를 하위 노트로 저장
          </button></footer>
        </>
      )}
    </section>
  );
}
