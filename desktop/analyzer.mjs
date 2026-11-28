import { analyzerProject, analyzerScope, analyzerValuesDigest, stageAnalyzerProject, localizeAnalyzerReport } from "./analyzer-project.mjs";
import { helmOrigins, traceSources } from "./analyzer-source.mjs";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { mkdtemp, readFile, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
const devTools = fileURLToPath(new URL("../.cache/analyzers/"+process.platform+"-"+process.arch+"/", import.meta.url));
const execute = promisify(execFile);
const projectCache = new Map();
async function runBundled(directory, tool, args) {
  const binary = path.join(directory,tool + (process.platform === "win32" ? ".exe" : ""));
  try {
    const { stdout } = await execute(binary, args, {
      timeout: 120000,
      maxBuffer: 8 * 1024 * 1024,
      windowsHide: true,
    });
    return stdout;
  } catch (err) {
    if (
      tool === "kubewiser" &&
      args[0] === "scan" &&
      err.code === 1 &&
      err.stdout?.trim()
    )
      return err.stdout;
    if (err.code === "ENOENT")
      throw Error(
        tool + " 내장 엔진 파일을 찾을 수 없습니다. xdocs 설치 파일을 확인하세요.",
      );
    throw Error(
      tool + " 분석 실패 · " + (err.stderr || err.message).slice(0, 1000),
    );
  }
}
export async function analyzeDirectory(
  directory,
  request,
  valuesFile,
  toolsDirectory = devTools,
) {
  const { mode, from, to, namespace, release } = request;
  const run = (tool,args) => runBundled(toolsDirectory,tool,args);
  if (
    ![
      "network",
      "helm-network",
      "manifest",
      "helm",
      "helm-upgrade",
      "upgrade",
    ].includes(mode)
  )
    throw Error("지원하지 않는 분석입니다.");
  if (mode !== "network" && !/^1\.\d{1,2}$/.test(to))
    throw Error("목표 버전은 1.30 형식으로 입력하세요.");
  if (
    mode.endsWith("upgrade") &&
    (!/^1\.\d{1,2}$/.test(from) ||
      Number(from.split(".")[1]) >= Number(to.split(".")[1]))
  )
    throw Error("목표 버전은 시작 버전보다 높아야 합니다.");
  if (
    mode.startsWith("helm") &&
    ![namespace, release].every(
      (x) =>
        typeof x === "string" &&
        /^[a-z0-9](?:[-a-z0-9]{0,51}[a-z0-9])?$/.test(x),
    )
  )
    throw Error("릴리스와 네임스페이스 이름을 확인하세요.");
  const values = valuesFile ? ["--values", valuesFile] : [];
  const versions = await readFile(path.join(toolsDirectory, "versions.json"), "utf8").then(JSON.parse).catch(() => ({}));
  const scope=analyzerScope(mode.startsWith("helm") ? {} : request);
  const valuesDigest=await analyzerValuesDigest(valuesFile);
  const key=JSON.stringify([directory,mode,from,to,namespace,release,scope,valuesDigest,toolsDirectory,versions]);
  const earlier=projectCache.get(key);
  const project=await analyzerProject(directory,mode,scope,earlier?.project);
  const unchanged=earlier && earlier.project.fingerprint===project.fingerprint;
  const withInput = report => ({ ...report, xdocsInput: {
    project:path.basename(directory), values:path.basename(valuesFile || ""), valuesDigest,
    settings:{mode,from:mode.endsWith("upgrade")?from:"",to:mode==="network"?"":to,namespace:mode.startsWith("helm")?namespace:"",
      release:mode.startsWith("helm")?release:"", include:scope.include,exclude:scope.exclude,skipLarge:project.skippedLarge},
    scope:{files:project.files.size,added:project.added.length,changed:project.changed.length,removed:project.removed.length,reused:Boolean(unchanged)},
    engines:Object.fromEntries((mode === "network" ? ["netspector"] : mode === "helm-network" ? ["helm", "netspector"] :
      mode.startsWith("helm") ? ["kubewiser", "helm"] : ["kubewiser"]).map(name => [name, versions[name] || ""])),
  } });
  async function finish(raw, origins) {
    projectCache.delete(key);
    projectCache.set(key,{project,raw:structuredClone(raw),origins});
    if(projectCache.size>6) projectCache.delete(projectCache.keys().next().value);
    const traced = ["network","helm-network","manifest","upgrade"].includes(mode) ? await traceSources(raw,project.root,origins) : raw;
    return withInput(traced);
  }
  if (unchanged) return finish(structuredClone(earlier.raw),earlier.origins);
  if (mode === "helm-network") {
    const dir = await mkdtemp(path.join(tmpdir(), "xdocs-chart-"));
    try {
      const yaml = await run("helm", [
        "template",
        release,
        directory,
        "--namespace",
        namespace,
        "--kube-version",
        to,
        ...values,
      ]);
      await writeFile(path.join(dir, "rendered.yaml"), yaml, { mode: 0o600 });
      return finish(localizeAnalyzerReport(JSON.parse(await run("netspector", ["scan", dir, "--format", "json"])),dir),helmOrigins(yaml));
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  }
  if (mode === "helm-upgrade") {
    const scan = async (version) =>
      JSON.parse(
        await run("kubewiser", [
          "scan",
          "helm",
          "--target-version",
          version,
          "--format",
          "json",
          "--namespace",
          namespace,
          "--release",
          release,
          ...values,
          directory,
        ]),
      );
    return finish({
      kind: "helm-upgrade",
      from,
      to,
      before: (await scan(from)).report,
      report: (await scan(to)).report,
    });
  }
  const selectedScope=!mode.startsWith("helm");
  const staged=selectedScope ? await mkdtemp(path.join(tmpdir(),"xdocs-analysis-scope-")) : "";
  try {
    if (staged) await stageAnalyzerProject(project,staged);
    const target=staged || directory;
    if (mode === "network") return finish(localizeAnalyzerReport(JSON.parse(await run("netspector",["scan",target,"--format","json"])),staged));
    const args =
    mode === "upgrade"
      ? [
          "plan",
          "upgrade",
          "--source",
          target,
          "--from",
          from,
          "--to",
          to,
          "--format",
          "json",
        ]
      : [
          "scan",
          mode === "helm" ? "helm" : "files",
          "--target-version",
          to,
          "--format",
          "json",
          ...(mode === "helm"
            ? ["--namespace", namespace, "--release", release, ...values]
            : []),
          target,
        ];
    const result=JSON.parse(await run("kubewiser",args));
    return finish(localizeAnalyzerReport(result,staged));
  } finally {
    if(staged) await rm(staged,{recursive:true,force:true});
  }
}
