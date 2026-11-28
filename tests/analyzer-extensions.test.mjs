import test from "node:test";
import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import os from "node:os";
import { analyzerProject, analyzerScope, stageAnalyzerProject } from "../desktop/analyzer-project.mjs";
import { reviewKustomize } from "../desktop/kustomize-review.mjs";
import { analyzerManifest, checkAnalyzerManifest } from "../desktop/analyzer-integrity.mjs";
import { argoOverview, inventoryGraph, observedFlows, analyzerSettingsDiff } from "../shared/analyzer-extensions.mjs";
import { analyzerReport } from "../shared/analyzer.mjs";
import { compareNetworkIntents, validateNetworkIntents } from "../shared/network-intents.mjs";
import { decodeWorkflow, encodeWorkflow, workflowNodes } from "../shared/workflows.mjs";

test("Analyzer scopes relative files, records deltas, and stages only the selected tree",async t=>{
  const root=await mkdtemp(path.join(os.tmpdir(),"xdocs-scan-scope-"));
  t.after(()=>rm(root,{recursive:true,force:true}));
  await Promise.all(["src","fixtures","output"].map(dir=>mkdir(path.join(root,dir))));
  await writeFile(path.join(root,"src","App.java"),"class App {}");
  await writeFile(path.join(root,"src","app.generated.yaml"),"ignored");
  await writeFile(path.join(root,"fixtures","api.yaml"),"another excluded file");
  const scope=analyzerScope({include:"src",exclude:"**/*.generated.yaml"});
  const first=await analyzerProject(root,"network",scope);
  assert.deepEqual(first.added,["src/App.java"]);
  await stageAnalyzerProject(first,path.join(root,"output"));
  assert.equal((await analyzerProject(root,"network",scope,first)).fingerprint,first.fingerprint);
  await writeFile(path.join(root,"src","App.java"),"class Modified {}");
  await writeFile(path.join(root,"src","New.java"),"class New {}");
  const second=await analyzerProject(root,"network",scope,first);
  assert.deepEqual(second.changed,["src/App.java"]);
  assert.deepEqual(second.added,["src/New.java"]);
  assert.throws(()=>analyzerScope({include:"../outside"}),/상대 경로/);
  assert.deepEqual(analyzerSettingsDiff({release:"old",to:"1.24"},{release:"new",to:"1.24"}),[{key:"release",before:"old",after:"new"}]);
});

test("flow logs and analyzed paths compare with the intended direction, port, and protocol",()=>{
  const data=observedFlows([
    "srcaddr,dstaddr,dstport,protocol,packets,bytes,action",
    "10.0.0.1,10.0.0.2,443,6,2,100,ACCEPT",
    "10.0.0.1,10.0.0.2,443,6,5,200,ACCEPT",
    "-,-,-,-,-,-,NODATA",
  ].join("\n"));
  assert.deepEqual(data.flows,[{source:"10.0.0.1",target:"10.0.0.2",port:"443",protocol:"TCP",decision:"ACCEPT",records:2,packets:7,bytes:300}]);
  assert.equal(data.skipped,1);
  const paths=analyzerReport({connections:[{protocol:"tcp",nodes:[{name:"10.0.0.1"},{name:"10.0.0.2",port:443}],status:"declared"}]}).paths;
  const intent={id:"550e8400-e29b-41d4-a716-446655440000",source:"10.0.0.1",target:"10.0.0.2",port:443,protocol:"TCP"};
  assert.equal(validateNetworkIntents([intent]),true);
  const comparison=compareNetworkIntents([intent,{...intent,id:crypto.randomUUID(),port:80}],paths,data.flows);
  assert.deepEqual(comparison.results.map(item=>[item.indexes,item.observed]),[[[0],2],[[],0]]);
  assert.deepEqual(compareNetworkIntents([{...intent,source:intent.target,target:intent.source}],paths).unplanned,[0]);
});

test("Kustomize evaluates local base resources and patches and reports a secret change without values",async t=>{
  const root=await mkdtemp(path.join(os.tmpdir(),"xdocs-kustomize-"));
  t.after(()=>rm(root,{recursive:true,force:true}));
  await Promise.all(["base","overlays/staging","overlays/production"].map(dir=>mkdir(path.join(root,dir),{recursive:true})));
  await writeFile(path.join(root,"base","kustomization.yaml"),"resources: [resources.yaml]\n");
  await writeFile(path.join(root,"base","resources.yaml"),[
    "apiVersion: apps/v1","kind: Deployment","metadata: {name: orders}","spec: {replicas: 1}",
    "---","apiVersion: v1","kind: Secret","metadata: {name: orders}","data: {password: YWJj}",
  ].join("\n"));
  await writeFile(path.join(root,"overlays","staging","kustomization.yaml"),"resources: [../../base]\nnamespace: orders\n");
  await writeFile(path.join(root,"overlays","production","kustomization.yaml"),[
    "resources: [../../base]","namespace: orders","patches:",
    "- target: {kind: Deployment, name: orders}","  patch: |","    - {op: replace, path: /spec/replicas, value: 3}",
    "- target: {kind: Secret, name: orders}","  patch: |","    - {op: replace, path: /data/password, value: c2VjcmV0}",
    "secretGenerator: []",
  ].join("\n"));
  const result=await reviewKustomize(root,"overlays/staging","overlays/production");
  assert.equal(result.beforeCount,2);
  assert.deepEqual(result.changes.map(row=>[row.name,row.fields]),[["Deployment / orders / orders",["spec"]],["Secret / orders / orders",["data · 민감 값"]]]);
  assert.doesNotMatch(JSON.stringify(result),/YWJj|c2VjcmV0/);
  assert.match(result.notes.join(" "),/secretGenerator/);
  await assert.rejects(reviewKustomize(root,"../outside","overlays/production"),/바깥/);
});

test("Argo CD and inventory expose declarative topology without credential values",()=>{
  const argo=argoOverview([
    "apiVersion: argoproj.io/v1alpha1","kind: ApplicationSet","metadata: {name: orders}","spec:",
    "  generators:","  - list: {elements: [{cluster: staging}, {cluster: production}]}",
    "  - git: {repoURL: example.invalid}","  template:","    spec:",
    "      source: {repoURL: 'https://user:secret@example.invalid/team.git?token=hidden', path: overlays/production}",
    "      destination: {server: 'https://kubernetes.default.svc', namespace: orders}",
    "      syncPolicy: {automated: {prune: true}}",
  ].join("\n"));
  assert.deepEqual(argo.apps[0].generators,[{kind:"list",count:2},{kind:"git",count:null}]);
  assert.equal(argo.apps[0].sources[0].repo,"https://example.invalid/team.git");
  assert.doesNotMatch(JSON.stringify(argo),/token|secret/);
  const inv=inventoryGraph("[kube_node]\nnode1 ansible_password=secret\n[k8s_cluster:children]\nkube_node\n[kube_node:vars]\napi_token=somevalue\n","ini");
  assert.equal(inv.groups.find(group=>group.name==="k8s_cluster").children[0],"kube_node");
  assert.equal(inv.groups.find(group=>group.name==="kube_node").variables[0],"api_token");
  assert.doesNotMatch(JSON.stringify(inv),/somevalue|secret/);
  assert.throws(()=>inventoryGraph("plugin: amazon.aws.aws_ec2","yaml"),/플러그인/);
});

test("advanced Actions and Jenkins blocks round trip their source",()=>{
  const actions=[
    "name: releases","on: workflow_dispatch","jobs:","  smoke:","    uses: ./.github/workflows/reuse.yml",
    "    strategy:","      matrix:","        os: [linux, windows]","        node: [20, 22]",
    "        exclude: [{os: windows, node: 20}]","        include: [{os: linux, artifact: yes}]",
  ].join("\n");
  const [job]=workflowNodes("actions",actions);
  assert.equal(job.features.uses,"./.github/workflows/reuse.yml");
  assert.equal(job.features.matrix.rows.length,3);
  assert.equal(job.features.matrix.rows.filter(row=>row.artifact==="yes").length,2);
  const jenkins="pipeline { stages { stage('QA') { when { branch 'main' } parallel { stage('Linux') {} stage('Windows') {} } } } }";
  const [qa,linux,windows]=workflowNodes("jenkins",jenkins);
  assert.equal(qa.features.parallel,true);
  assert.equal(jenkins.slice(qa.features.conditions[0].start,qa.features.conditions[0].end),"{ branch 'main' }");
  assert.equal(linux.features.branch,true);
  assert.deepEqual(windows.refs,[qa.id]);
  for (const [kind,source] of [["actions",actions],["jenkins",jenkins]])
    assert.equal(decodeWorkflow(encodeWorkflow({version:1,kind,source,positions:{}})).source,source);
});

test("installed Analyzer manifest detects changed engine and notice bytes locally",async t=>{
  const root=await mkdtemp(path.join(os.tmpdir(),"xdocs-engines-"));
  t.after(()=>rm(root,{recursive:true,force:true}));
  await mkdir(path.join(root,"licenses","sample"),{recursive:true});
  await writeFile(path.join(root,"sample"),"engine");
  await writeFile(path.join(root,"licenses","sample","LICENSE"),"one license");
  const manifest=await analyzerManifest(root,"linux","x64",{sample:{url:"https://example.invalid/engine",sha256:"test"}},{sample:"1.0.0"});
  await writeFile(path.join(root,"manifest.json"),JSON.stringify(manifest));
  const first=(await checkAnalyzerManifest(root)).tools[0];
  assert.equal(first.executableMatches,true);
  assert.equal(first.noticesMatch,true);
  await writeFile(path.join(root,"sample"),"edited");
  await writeFile(path.join(root,"licenses","sample","LICENSE"),"changed");
  const second=(await checkAnalyzerManifest(root)).tools[0];
  assert.equal(second.executableMatches,false);
  assert.equal(second.noticesMatch,false);
});
