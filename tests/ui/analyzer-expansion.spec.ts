import { test, expect } from "@playwright/test";

test("Analyzer compares local design routes with imported static and observed evidence",async({page})=>{
  const button=(name:string)=>page.getByRole("button",{name,exact:true});
  await page.goto("/");
  await button("새로 만들기").click();
  await button("xinfra 캔버스").click();
  await button("멀티클라우드 예제").click();
  await page.getByText("의도한 네트워크 경로 · 0개",{exact:true}).click();
  await page.getByLabel("출발지",{exact:true}).fill("frontend");
  await page.getByLabel("목적지",{exact:true}).fill("orders");
  await page.getByRole("combobox",{name:"프로토콜",exact:true}).selectOption("TCP");
  await page.getByLabel("포트",{exact:true}).fill("443");
  await button("경로 추가").click();
  await expect(button("frontend → orders 삭제")).toBeVisible();
  await expect(page.getByText("브라우저에 저장됨",{exact:true})).toBeVisible();
  await button("새로 만들기").click();
  await button("Analyzer 만들기").click();
  await page.getByLabel("기존 분석 JSON 열기").setInputFiles({
    name:"evidence.json",mimeType:"application/json",buffer:Buffer.from(JSON.stringify({connections:[{
      nodes:[{name:"frontend"},{namespace:"default",kind:"Service",name:"orders",port:443,protocol:"TCP"}],status:"declared",
    }]})),
  });
  await expect(page.getByRole("heading",{name:"네트워크 분석",exact:true})).toBeVisible();
  await page.getByText("네트워크·배포 보조 분석",{exact:true}).click();
  await page.getByRole("combobox",{name:"xinfra 설계 선택",exact:true}).selectOption({label:"멀티클라우드 · 웹 서비스"});
  await expect(page.getByText(/frontend → orders · 분석 근거 있음/)).toBeVisible();
  await page.getByLabel("보조 분석 파일").setInputFiles({
    name:"flow.csv",mimeType:"text/csv",buffer:Buffer.from("source,destination,port,protocol,bytes,action\nfrontend,orders,443,TCP,4096,ACCEPT\n"),
  });
  await expect(page.getByText(/frontend → orders · 분석 근거 있음 · 관측 1건/)).toBeVisible();
  await button("근거 경로 1").click();
  await expect(page.locator("#network-path-0")).toBeVisible();
});

test("Kubernetes upgrade actions remember their state in the Analyzer page",async({page})=>{
  const button=(name:string)=>page.getByRole("button",{name,exact:true});
  await page.goto("/");
  await button("새로 만들기").click();
  await button("Analyzer 만들기").click();
  const note=page.locator(".page-tree").getByRole("button",{name:"새 Analyzer",exact:true});
  const source={kind:"upgrade",from:"1.24",to:"1.25",report:{target_version:"1.25",findings:[]},
    actions:[{id:"cron",message:"Replace deprecated API",resource:"CronJob/daily"}]};
  await page.getByLabel("기존 분석 JSON 열기").setInputFiles({
    name:"actions.json",mimeType:"application/json",buffer:Buffer.from(JSON.stringify(source)),
  });
  const state=page.getByRole("combobox",{name:"조치 상태 · cron CronJob/daily"});
  await state.selectOption("완료");
  await expect(page.getByText(/조치 완료 1\s*\/ 1건/)).toBeVisible();
  await page.reload();
  await note.click();
  await expect(state).toHaveValue("완료");
});
