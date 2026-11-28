import {_electron,expect} from "@playwright/test";
import {mkdtemp,mkdir,readFile,realpath,writeFile,rm} from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import assert from "node:assert/strict";
import {Vault} from "../desktop/store.mjs";

const root=await mkdtemp(path.join(os.tmpdir(),"xdocs-safety-electron-"));
const profile=path.join(root,"profile"),source=path.join(root,"vault"),destination=path.join(root,"backups"),restores=path.join(root,"restores");
let app;
async function start(executable,sourceDirectory=".") {
  return _electron.launch({args:executable?[]:[sourceDirectory],...(executable?{executablePath:path.resolve(executable)}:{}),
    env:{...process.env,XDOCS_TEST_DATA:profile}});
}
try {
  await Promise.all([mkdir(profile),mkdir(source),mkdir(destination),mkdir(restores)]);
  await writeFile(path.join(profile,"workspace.json"),JSON.stringify({root:source}));
  const store=await Vault.open(source);
  const first=await store.create("복원 검토","# 복원 검토\n\n이전 첫 문단\n\n가운데\n\n이전 둘째 문단\n");
  const edited=await store.save({...first,body:first.body.replace("이전 첫 문단","현재 첫 문단").replace("이전 둘째 문단","현재 둘째 문단")});
  store.close();
  const currentExecutable=process.env.XDOCS_EXECUTABLE;
  app=await start(currentExecutable);
  const installed=await app.evaluate(({app})=>app.getVersion());
  const page=await app.firstWindow();
  const button=name=>page.getByRole("button",{name,exact:true});
  await expect(page.locator(".workspace-switch strong")).toHaveText("vault");
  await page.locator(".page-tree").getByRole("button",{name:"복원 검토",exact:true}).click();
  await button("변경 이력").click();
  const history=page.getByRole("dialog",{name:"변경 이력"});
  await history.getByRole("button",{name:/복원 검토/}).click();
  await history.getByText(/변경 구간 1$/).click();
  await history.getByRole("checkbox",{name:"구간 1 복원"}).check();
  await history.getByRole("button",{name:"선택 구간만 복원",exact:true}).click();
  await expect(page.locator(".markdown")).toContainText("이전 첫 문단");
  await expect(page.locator(".markdown")).toContainText("현재 둘째 문단");
  const changed=await page.evaluate(id=>window.xdocs.readNote(id),edited.id);
  assert.notEqual(changed.revision,edited.revision);
  await app.evaluate(({dialog},target)=>{dialog.showOpenDialog=async()=>({canceled:false,filePaths:[target]});},destination);
  const schedule=await page.evaluate(()=>window.xdocs.backupSchedule("daily",true));
  assert.equal(schedule.destination,await realpath(destination));
  const one=await page.evaluate(()=>window.xdocs.backupRun());
  assert.ok(one.last.count>1);
  const two=await page.evaluate(()=>window.xdocs.backupRun());
  assert.equal(two.last.stored,0);
  assert.equal(two.last.reused,two.last.count);
  await app.evaluate(({dialog},target)=>{dialog.showOpenDialog=async()=>({canceled:false,filePaths:[target]});},two.last.folder);
  const selection=await page.evaluate(()=>window.xdocs.backupList());
  assert.ok(selection.snapshots.length>=2);
  await app.evaluate(({dialog},target)=>{dialog.showOpenDialog=async()=>({canceled:false,filePaths:[target]});},restores);
  const restored=await page.evaluate(({handle,id,pages})=>window.xdocs.backupPartial({handle,id,pages}),
    {handle:selection.handle,id:selection.snapshots[0].id,pages:[edited.path]});
  assert.equal(restored.count,1);
  assert.match(await readFile(path.join(restored.folder,edited.path),"utf8"),/이전 첫 문단[\s\S]*현재 둘째 문단/);
  await app.close();app=undefined;

  const rollback=process.env.XDOCS_ROLLBACK_EXECUTABLE;
  const priorSource=process.env.XDOCS_ROLLBACK_SOURCE;
  if(rollback || priorSource) {
    app=await start(rollback,priorSource);
    const previous=await app.evaluate(({app})=>app.getVersion());
    assert.notEqual(previous,installed);
    const olderPage=await app.firstWindow();
    await olderPage.waitForLoadState("domcontentloaded");
    const ready=await olderPage.evaluate(async()=>window.xdocs ? {workspace:(await window.xdocs.load())?.name} : {workspace:null});
    assert.equal(ready.workspace,"vault");
    const read=await olderPage.evaluate(id=>window.xdocs.readNote(id),edited.id);
    assert.equal(read.body,changed.body);
    assert.equal(read.revision,changed.revision);
    console.log("PASS reopened "+previous+" on the same profile and mutable vault after "+installed);
    await app.close();app=undefined;
  }
  console.log("PASS selective history restore, schedule IPC, deduplicated backup, verified partial restore");
} finally {
  await app?.close().catch(()=>{});
  await rm(root,{recursive:true,force:true});
}
