import { _electron, expect } from "@playwright/test";
import { mkdtemp, mkdir, writeFile, rm } from "node:fs/promises";
import path from "node:path";
import assert from "node:assert/strict";
import { tmpdir } from "node:os";

const root = await mkdtemp(path.join(tmpdir(), "xdocs-analyzer-"));
const dir = (name) => path.join(root, name);
const chart = dir("chart");
let app;
try {
  for (const name of [
    "vault",
    "data",
    "manifest",
    "project",
    "chart/templates",
  ])
    await mkdir(dir(name), { recursive: true });
  await writeFile(
    dir("data/workspace.json"),
    JSON.stringify({ root: dir("vault") }),
  );
  await writeFile(
    dir("project/Orders.java"),
    'import org.springframework.web.bind.annotation.GetMapping;\nimport org.springframework.web.bind.annotation.RestController;\n@RestController\npublic class Orders {\n@GetMapping("/orders")\npublic String orders() { return "ok"; }\n}\n',
  );
  await writeFile(
    dir("manifest/cron.yaml"),
    'apiVersion: batch/v1beta1\nkind: CronJob\nmetadata: {name: legacy}\nspec:\n  schedule: "0 * * * *"\n  jobTemplate:\n    spec:\n      template:\n        spec:\n          restartPolicy: Never\n          containers: [{name: task, image: "demo:1"}]\n',
  );
  await writeFile(
    dir("chart/Chart.yaml"),
    "apiVersion: v2\nname: sample\nversion: 0.1.0\n",
  );
  await writeFile(
    dir("chart/templates/service.yaml"),
    'apiVersion: v1\nkind: Service\nmetadata: {name: "{{ .Release.Name }}-api"}\nspec:\n  selector: {app: api}\n  ports: [{port: 80, targetPort: 8080}]\n',
  );
  const exe = process.env.XDOCS_EXECUTABLE;
  app = await _electron.launch({
    args: exe ? [] : ["."],
    ...(exe ? { executablePath: path.resolve(exe) } : {}),
    env: { ...process.env, XDOCS_TEST_DATA: dir("data") },
  });
  await app.evaluate(() => {
    process.env.PATH = "";
  });
  const page = await app.firstWindow();
  await page.getByRole("button", { name: "새로 만들기", exact: true }).click();
  await page.getByRole("button", { name: "Analyzer 만들기" }).click();
  await expect(page.getByLabel("분석 종류").locator("option")).toHaveText([
    "네트워크", "Helm", "Manifest", "쿠버네티스 업그레이드",
  ]);
  for (const [mode, folder, heading] of [
    ["network", dir("project"), "네트워크 분석"],
    ["manifest", dir("manifest"), "Kubernetes 호환성 1.25"],
    ["helm-network", chart, "네트워크 분석"],
    ["helm", chart, "Kubernetes 호환성 1.25"],
    ["helm-upgrade", chart, "Helm 업그레이드 1.24 → 1.25"],
    ["upgrade", dir("manifest"), "Kubernetes 업그레이드 1.24 → 1.25"],
  ]) {
    await app.evaluate(({ dialog }, folder) => {
      dialog.showOpenDialog = async () => ({
        canceled: false,
        filePaths: [folder],
      });
    }, folder);
    if (mode !== "network")
      await page.getByRole("button", { name: "분석 옵션 열기", exact: true }).click();
    const category = mode === "helm-network" ? "network" : mode === "helm-upgrade" ? "upgrade" : mode;
    await page.getByLabel("분석 종류").selectOption(category);
    if (category === "network" || category === "upgrade")
      await page.getByLabel("분석 대상").selectOption(mode);
    if (mode === "helm-network") {
      await page.getByText(/Helm 렌더링 옵션/).click();
      await page.getByLabel("Helm 렌더링 Kubernetes 버전").fill("1.26");
    }
    if (mode === "helm") {
      await page.getByLabel("목표 Kubernetes 버전").fill("1.25");
    }
    await page.getByRole("button", { name: "폴더 선택 및 분석" }).click();
    await expect(
      page.getByRole("heading", { name: heading, exact: true }),
    ).toBeVisible({ timeout: 60000 });
    await expect(page.getByRole("button", { name: "분석 옵션 열기", exact: true })).toBeVisible();
    if (mode === "helm-network")
      await expect(page.locator('[aria-label="실행 당시 분석 설정"]')).toContainText("1.26");
    if (mode === "network")
      await expect(page.locator(".analyzer")).toContainText("/orders");
    if (mode === "manifest" || mode === "upgrade")
      await expect(page.locator(".analyzer")).toContainText("KW-API-REMOVED");
    if (mode === "network" || mode === "helm-network") {
      const link = page
        .getByRole("button", {
          name:
            mode === "network"
              ? /원본 · .*Orders.java/
              : /Helm 템플릿 · templates\/service.yaml/,
        })
        .first();
      await link.click();
      await expect(
        page.locator(".analyzer-evidence pre").first(),
      ).toContainText(
        mode === "network" ? '@GetMapping("/orders")' : "{{ .Release.Name }}",
      );
    }
    if (mode==="manifest") {
      const link=page.getByRole("button",{name:/원본 · .*cron.yaml/}).first();
      await link.click();
      await expect(page.locator(".analyzer-evidence mark").first()).toBeVisible();
      await link.click();
      const file=dir("manifest/cron.yaml");
      const {readFile}=await import("node:fs/promises");
      const original=await readFile(file,"utf8");
      await writeFile(file,"# 변경\n"+original);
      await link.click();
      await expect(page.getByRole("alert")).toContainText("다시 분석");
      await writeFile(file,original);
    }
    console.log("PASS bundled engine:", mode);
  }
  await mkdir(dir("project/src"));
  await writeFile(dir("project/src/Scoped.java"),'import org.springframework.web.bind.annotation.GetMapping;\nclass Scoped { @GetMapping("/scoped") String get() { return "ok"; } }');
  await app.evaluate(({dialog},folder)=>{dialog.showOpenDialog=async()=>({canceled:false,filePaths:[folder]});},dir("project"));
  const request={mode:"network",from:"1.24",to:"1.25",release:"app",namespace:"default",customValues:false,include:"src",exclude:""};
  const scoped=()=>page.evaluate(options=>window.xdocs.analyzeDirectory(options),request);
  const first=await scoped();
  assert.equal(first.xdocsInput.scope.files,1);
  assert.equal(first.xdocsInput.scope.reused,false);
  const same=await scoped();
  assert.equal(same.xdocsInput.scope.reused,true);
  await writeFile(dir("project/src/Scoped.java"),'class Scoped { }');
  const changed=await scoped();
  assert.equal(changed.xdocsInput.scope.changed,1);
  assert.equal(changed.xdocsInput.scope.reused,false);

  await Promise.all(["kustomize/base","kustomize/a","kustomize/b"].map(name=>mkdir(dir(name),{recursive:true})));
  await writeFile(dir("kustomize/base/kustomization.yaml"),"resources: [config.yaml]\n");
  await writeFile(dir("kustomize/base/config.yaml"),"apiVersion: v1\nkind: ConfigMap\nmetadata: {name: orders}\ndata: {key: old}\n");
  await writeFile(dir("kustomize/a/kustomization.yaml"),"resources: [../base]\n");
  await writeFile(dir("kustomize/b/kustomization.yaml"),"resources: [../base]\ncommonAnnotations: {review: done}\n");
  await app.evaluate(({dialog},folder)=>{dialog.showOpenDialog=async()=>({canceled:false,filePaths:[folder]});},dir("kustomize"));
  const overlay=await page.evaluate(()=>window.xdocs.analyzeOverlay("a","b"));
  assert.equal(overlay.changes[0].state,"변경");

  const integrity=await page.evaluate(()=>window.xdocs.analyzerIntegrity());
  assert.ok(integrity.tools.every(tool=>tool.noticesMatch));
  if(!exe) assert.ok(integrity.tools.every(tool=>tool.executableMatches));
  console.log("PASS Analyzer: local scope, cache invalidation, overlay comparison, installed notices");

} finally {
  if (app) await app.evaluate(({ app }) => app.exit(0));
  await rm(root, {
    recursive: true,
    force: true,
    maxRetries: 5,
    retryDelay: 200,
  });
}
