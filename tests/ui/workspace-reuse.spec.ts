import { test, expect } from "@playwright/test";
import { fresh,pack } from "../../src/xcode-session";
import { newArchitecture,encodeArchitecture } from "../../shared/architecture.mjs";
import { folderBody } from "../../shared/page-parent.mjs";

test("a folder template creates an independent copy and a saved workspace view reopens",async({page})=>{
  const notes=[
    {id:"folder",title:"작업 폴더",path:"작업 폴더.md",revision:"1",body:folderBody(undefined,"작업 폴더")},
    {id:"template",title:"검토 양식",path:"검토 양식.md",revision:"1",body:"# 검토 양식\n\n검토 표준 문장"},
  ];
  await page.addInitScript(data=>{
    if(!localStorage.getItem("xdocs.preview.v1"))localStorage.setItem("xdocs.preview.v1",JSON.stringify({name:"워크스페이스",root:"미리보기",notes:data}));
  },notes);
  const button=(name:string)=>page.getByRole("button",{name,exact:true});
  await page.goto("/");
  await button("작업 폴더 추가 옵션").click();
  await page.getByRole("combobox",{name:"기본 페이지 템플릿"}).selectOption("template");
  await button("작업 폴더 기본 템플릿으로 추가").click();
  await expect(page.locator(".markdown")).toContainText("검토 표준 문장");
  await button("즐겨찾기에 추가").click();
  await page.getByText("즐겨찾기·최근",{exact:true}).click();
  await expect(page.getByRole("region",{name:"즐겨찾기"}).getByRole("button",{name:"검토 양식 사본"})).toBeVisible();
  await button("페이지 보기").click();
  const dialog=page.getByRole("dialog",{name:"워크스페이스 보기"});
  await dialog.getByRole("combobox",{name:"페이지 상태"}).selectOption("진행 중");
  await dialog.getByRole("combobox",{name:"상태 필터"}).selectOption("진행 중");
  await dialog.getByLabel("보기 이름").fill("진행 중 검토");
  await button("보기 저장").click();
  await page.reload();
  await button("페이지 보기").click();
  await dialog.getByRole("combobox",{name:"저장된 보기"}).selectOption({label:"진행 중 검토"});
  await expect(dialog.getByRole("row",{name:/검토 양식 사본/})).toBeVisible();
  await expect(dialog.getByRole("row")).toHaveCount(2);
});

test("quick search opens a cell, a conversation, and a local Analyzer finding",async({page})=>{
  const base=fresh();
  await page.addInitScript(note=>{
    if(!localStorage.getItem("xdocs.preview.v1"))localStorage.setItem("xdocs.preview.v1",JSON.stringify({name:"워크스페이스",root:"미리보기",notes:[note]}));
  },{id:"session",title:"기록 세션",path:"session.md",revision:"1",body:"# 기록 세션\n\n"+pack({...base,turns:[{prompt:"정밀응답검색어",files:[],answers:[{stage:"직접",text:"저장한 응답"}]}]})});
  const button=(name:string)=>page.getByRole("button",{name,exact:true});
  await page.goto("/");
  async function search(term:string,result:RegExp) {
    await page.getByRole("button",{name:/빠른 검색/}).click();
    const dialog=page.getByRole("dialog",{name:"빠른 검색"});
    await dialog.getByRole("textbox").fill(term);
    await dialog.getByRole("button",{name:result}).click();
  }
  await search("정밀응답검색어",/기록 세션 · 대화 1/);
  await expect(page.locator("[data-turn='0']")).toContainText("저장한 응답");
  await button("새로 만들기").click();
  await button("새 시트 테이블").click();
  const cell=page.getByLabel("시트 1 B2",{exact:true});
  await cell.fill("고유시트값"); await cell.press("Tab");
  await search("고유시트값",/시트 1 · B2/);
  await expect(cell).toHaveValue("고유시트값");

  await button("새로 만들기").click();
  await button("Analyzer 만들기").click();
  await page.getByLabel("기존 분석 JSON 열기").setInputFiles({name:"scan.json",mimeType:"application/json",
    buffer:Buffer.from(JSON.stringify({project:{},connections:[],findings:[{direction:"inbound",kind:"route",target:"/orders-check",file:"Orders.java",line:5,status:"candidate"}]}))});
  await expect(page.locator(".analyzer-path").first()).toContainText("/orders-check");
  await search("Orders.java",/새 Analyzer · 발견/);
  await expect(page.locator("#analyzer-finding-0")).toBeFocused();
});

test("quick search highlights an original Terraform line",async({page})=>{
  const model=newArchitecture();
  model.sources=[{name:"modules/network/main.tf",content:'# Terraform source\nlocals {\n  query_hint = "indexed-line-target"\n}\n'}];
  const body="# Terraform 선언\n\n"+encodeArchitecture(model);
  await page.addInitScript(note=>{
    if(!localStorage.getItem("xdocs.preview.v1"))localStorage.setItem("xdocs.preview.v1",JSON.stringify({name:"워크스페이스",root:"미리보기",notes:[note]}));
  },{id:"infra",title:"Terraform 선언",path:"infra.md",revision:"1",body});
  await page.goto("/");
  await page.getByRole("button",{name:/빠른 검색/}).click();
  const dialog=page.getByRole("dialog",{name:"빠른 검색"});
  await dialog.getByRole("textbox").fill("indexed-line-target");
  await dialog.getByRole("button",{name:/modules\/network\/main.tf:3/}).click();
  await expect(page.getByLabel("Terraform 파일",{exact:true})).toHaveValue("terraform/modules/network/main.tf");
  await expect(page.locator("[data-search-terraform]")).toContainText("indexed-line-target");
});
