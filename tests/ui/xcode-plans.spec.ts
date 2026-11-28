import { test, expect } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { fresh,pack,preset } from "../../src/xcode-session";
import { builderHarness,stageGroups } from "../../src/xcode-harness";

test("local session differences and transfer exclude connection details",async({page})=>{
  const base={...fresh(),model:"fixture",endpoint:"http://private.example.invalid/v1",profile:"private-profile"};
  const common={prompt:"공통 작업",files:[],answers:[{stage:"정리",text:"공통 결과"}]};
  const notes=[["기준 세션","현재 답변"],["분기 세션","다른 답변"]].map(([title,text],i)=>({
    id:"session-"+i, title, path:title+".md",revision:"1",
    body:"# "+title+"\n\n"+pack({...base,turns:[common,{prompt:"후속 질문",files:[{name:"memo.txt",text:"첨부에만 있는 정보"}],answers:[{stage:"작성",text}]}]}),
  }));
  await page.addInitScript(data=>{
    if (!localStorage.getItem("xdocs.preview.v1"))
      localStorage.setItem("xdocs.preview.v1",JSON.stringify({name:"워크스페이스",root:"미리보기",notes:data}));
  },notes);
  const button=(name:string)=>page.getByRole("button",{name,exact:true});
  await page.goto("/");
  await page.locator(".page-tree").getByRole("button",{name:"기준 세션",exact:true}).click();
  await page.getByText("세션 관리",{exact:true}).click();
  await page.getByRole("combobox",{name:"분기·세션 비교",exact:true}).selectOption({label:"분기 세션"});
  await expect(page.getByText("같은 대화 1개 · 이후 비교 1개",{exact:true})).toBeVisible();
  await expect(page.getByLabel("답변 차이")).toContainText("다른 답변");
  const download=page.waitForEvent("download");
  await button("세션 파일 내보내기").click();
  const file=await download;
  const payload=await readFile((await file.path())!,"utf8");
  expect(payload).toContain("현재 답변");
  expect(payload).not.toMatch(/private-profile|private\.example|첨부에만 있는 정보/);
  const copy=JSON.parse(payload);
  copy.title="가져온 검토 세션";
  await page.getByLabel("가져올 세션 파일").setInputFiles({name:"session.json",mimeType:"application/json",buffer:Buffer.from(JSON.stringify(copy))});
  await expect(page.locator(".page-tree").getByRole("button",{name:copy.title,exact:true})).toBeVisible();
  await expect(page.locator(".chat-answer").last()).toContainText("현재 답변");

  await page.getByLabel("xcode 메시지").fill("현재 입력");
  await page.getByText("전송 미리보기",{exact:true}).click();
  const budget=page.getByLabel("전송 입력 구성");
  await expect(budget).toContainText("이전 대화");
  await expect(budget).toContainText("단계 지침");
});

test("Builder hands off its execution semantics and previews DeepSeek work-specific presets",async({page})=>{
  const h=builderHarness("처리",{
    prompt:"응답 기준",outputFormat:"evidence-json",
    rules:[
      {label:"행 확인",instruction:"빈 항목을 찾으세요",kind:"empty",column:1,threshold:0,stopOnEmpty:true},
      {label:"합계",instruction:"이전 결과만 보세요",kind:"sum",column:1,threshold:10,input:"previous"},
    ],
  });
  expect(h.policies?.map(policy=>[policy.input,policy.stopOnEmpty])).toEqual([["request",true],["previous",false]]);
  expect(h.stages[0]).toContain("JSON");
  expect(stageGroups(preset("DeepSeek Flash · IaC 변경 승인 검토")).at(-1)?.requireReview).toBe(true);
  await page.goto("/");
  const button=(name:string)=>page.getByRole("button",{name,exact:true});
  await button("새로 만들기").click();
  await button("Harness 만들기").click();
  await page.getByText("하네스 공유와 복제",{exact:true}).click();
  await expect(button("이 하네스로 xcode 세션 만들기")).toBeEnabled();
  await button("이 하네스로 xcode 세션 만들기").click();
  await expect(page.getByLabel("xcode 메시지")).toBeVisible();
});
