import { _electron, expect } from "@playwright/test";
import { mkdtemp,mkdir,writeFile,rm } from "node:fs/promises";
import path from "node:path";
import os from "node:os";
import { createServer } from "node:http";
import assert from "node:assert/strict";

const root=await mkdtemp(path.join(os.tmpdir(),"xdocs-harness-plan-"));
const directory=path.join(root,"vault"), profile=path.join(root,"profile");
const requests=[];
const server=createServer(async(req,res)=>{
  let content="";
  for await(const chunk of req) content+=chunk;
  requests.push({request:JSON.parse(content),res});
});
await new Promise(resolve=>server.listen(0,"127.0.0.1",resolve));
let app;
try {
  await Promise.all([mkdir(profile),mkdir(directory)]);
  await writeFile(path.join(profile,"workspace.json"),JSON.stringify({root:directory}));
  const endpoint="http://127.0.0.1:"+server.address().port+"/v1/chat/completions";
  const session={endpoint,model:"fixture-model",profile:"",harness:{name:"검토 병렬 실행",skills:[],
    jobRole:"데이터 엔지니어",supportRole:"테크니컬 라이터",parameters:{subject:"ledger"},
    stages:["Read source for {{subject}}","Parallel left","Parallel right","Skip without missing data","Finalize"],
    policies:[{input:"request"},{parallel:"checks",input:"previous"},{parallel:"checks",input:"request"},
      {condition:"previous-empty"},{requireReview:true,input:"all"}]},
    turns:[],
  };
  await writeFile(path.join(directory,"harness.md"),"# 병렬 실행\n\n\x60\x60\x60xdocs-xcode\n"+JSON.stringify(session)+"\n\x60\x60\x60\n");
  const exe=process.env.XDOCS_EXECUTABLE;
  app=await _electron.launch({args:exe?[]:["."],...(exe ? {executablePath:path.resolve(exe)}:{}),env:{...process.env,XDOCS_TEST_DATA:profile}});
  await app.evaluate(({dialog})=>{dialog.showMessageBox=async()=>({response:1});});
  const page=await app.firstWindow();
  const btn=name=>page.getByRole("button",{name,exact:true});
  const send=(index,text)=>{
    requests[index].res.writeHead(200,{"Content-Type":"text/event-stream"});
    requests[index].res.end("data: "+JSON.stringify({choices:[{delta:{content:text}}]})+"\n\ndata: [DONE]\n\n");
  };
  const calls=n=>expect.poll(()=>requests.length).toBe(n);
  const prompt=page.getByLabel("xcode 메시지");
  if(!await prompt.count())await page.locator(".page-tree").getByRole("button",{name:"병렬 실행",exact:true}).click();
  await prompt.fill("Prepare a fixture");
  await btn("전송").click();
  await calls(1);
  const sent=JSON.stringify(requests[0].request.messages);
  assert.match(sent,/Read source for ledger/);
  assert.match(sent,/데이터 엔지니어/);
  assert.match(sent,/테크니컬 라이터/);
  assert.doesNotMatch(sent,/{{subject}}/);
  send(0,"seed context");
  await calls(3);
  const branches=requests.slice(1,3).map(item=>JSON.stringify(item.request.messages));
  const left=branches.find(item=>item.includes("현재 단계: 2"));
  const right=branches.find(item=>item.includes("현재 단계: 3"));
  assert.match(left,/seed context/);
  assert.doesNotMatch(right,/seed context/);
  send(2,"result branch two");
  send(1,"result branch one");
  const approval=btn("이 단계 승인 및 실행");
  await expect(approval).toBeVisible();
  await calls(3);
  await approval.click();
  await calls(4);
  assert.match(JSON.stringify(requests[3].request.messages),/result branch one/);
  assert.match(JSON.stringify(requests[3].request.messages),/result branch two/);
  send(3,"final result");
  await expect(page.locator(".chat-turn > .chat-answer").last()).toContainText("final result");
  await expect(btn("전송")).toBeDisabled();
  assert.equal(requests.length,4);

  const history=page.locator('summary[aria-label="실행 기록"]').first();
  await history.click();
  const stage=page.locator("summary").filter({hasText:/2\. Parallel left/});
  await stage.click();
  const details=stage.locator("..");
  await details.getByRole("button",{name:"이 단계 재실행",exact:true}).click();
  await details.getByRole("button",{name:"재실행 확인",exact:true}).click();
  await calls(5);
  assert.match(JSON.stringify(requests[4].request.messages),/seed context/);
  send(4,"verified stage repeat");
  await expect(page.locator(".chat-turn > .chat-answer").last()).toContainText("verified stage repeat");
  await calls(5);

  await prompt.fill("stop branches");
  await btn("전송").click();
  await calls(6);
  send(5,"next seed");
  await calls(8);
  await btn("중지").click();
  await expect(page.locator(".xcode [role=alert]")).toContainText("중지");
  await expect.poll(()=>requests.slice(6,8).every(item=>item.res.destroyed)).toBe(true);
  const active=await page.evaluate(async()=>{
    const workspace=await window.xdocs.refresh();
    return { root:workspace.root,id:workspace.notes.find(note=>note.title==="병렬 실행").id };
  });
  await page.evaluate(async active=>{
    const database=await new Promise((resolve,reject)=>{
      const request=indexedDB.open("xdocs-session-recovery",1);
      request.onsuccess=()=>resolve(request.result);
      request.onerror=()=>reject(request.error);
    });
    const key=JSON.stringify([active.root,active.id]);
    const transaction=database.transaction("runs","readwrite");
    const store=transaction.objectStore("runs");
    store.delete(key+"/dispatch");
    store.delete(key+"/progress");
    store.put({
      id:"already-received",endpoint:"https://unreachable.invalid/v1",model:"retired-model",
      harness:{name:"완료 기록",stages:["완료"],skills:[]},messages:[],prompt:"재연결이 필요 없는 저장",files:[],
      answers:[{stage:"완료",text:"already received output"}],partial:"",dispatchTracked:true,
    },key);
    await new Promise((resolve,reject)=>{transaction.oncomplete=resolve;transaction.onerror=reject;});
    database.close();
  },active);
  await page.reload();
  await page.locator(".page-tree").getByRole("button",{name:"병렬 실행",exact:true}).click();
  await expect(page.getByText("답변 수신 완료 · 로컬 저장 대기",{exact:true})).toBeVisible();
  await btn("완료 결과 저장").click();
  await expect(page.locator(".chat-turn > .chat-answer").last()).toContainText("already received output");
  await calls(8);
  console.log("PASS harness: independent parallel inputs, condition skip, human approval, single-stage replay and stop");
} finally {
  if(app)await app.evaluate(({app})=>app.exit(0));
  server.closeAllConnections();
  await new Promise(resolve=>server.close(resolve));
  await rm(root,{recursive:true,force:true,maxRetries:5,retryDelay:100});
}
