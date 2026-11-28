import { expect, test } from "@playwright/test";

test("Terraform code selection, plan grouping, and private comparison share a local design",async({page})=>{
  const button = (name:string) => page.getByRole("button",{name,exact:true});
  await page.goto("/");
  await button("새로 만들기").click();
  await button("xinfra 캔버스").click();
  await button("멀티클라우드 예제").click();
  const vpc = button("컴포넌트 VPC");
  const instance = button("컴포넌트 Application EC2");
  const id = await instance.getAttribute("data-scope");
  await button("HCL 보기").click();
  await expect(page.getByLabel("Terraform 파일",{exact:true})).toHaveValue("terraform/main.tf");
  const declaration=page.locator(`[data-declaration="${id}"]`);
  await declaration.focus();
  await declaration.press("Enter");
  await expect(declaration).toHaveAttribute("aria-current","location");
  await expect(declaration).toBeFocused();
  await expect(vpc).toBeVisible();

  const plan= (first:number,second:number, secret:boolean) => JSON.stringify({
    format_version:"1.2",
    resource_changes:["a","b"].map(key=>({
      address:`aws_instance.${id}["${key}"]`,
      change:{actions:["update"],before:{secret:"previous-"+first,size:first},after:{secret:secret ? "previous-"+first : "current-"+second,size:second},after_sensitive:{secret}},
    })),
  });
  await page.getByText("Terraform plan 검토",{exact:true}).click();
  const panel=page.locator("details").filter({has:page.getByText("Terraform plan 검토",{exact:true})}).first();
  await panel.getByLabel("로컬 plan JSON").setInputFiles({name:"base.json",mimeType:"application/json",buffer:Buffer.from(plan(1,2,false))});
  await button("선언별").click();
  await expect(panel.getByText(`aws_instance.${id} · 인스턴스 2개`,{exact:true})).toBeVisible();
  await expect(panel.getByText(`수정 · aws_instance.${id}["a"]`,{exact:true})).not.toBeVisible();
  await button("인스턴스별").click();
  await expect(panel.getByText(`수정 · aws_instance.${id}["a"]`,{exact:true})).toBeVisible();
  await panel.getByText("두 plan 비교",{exact:true}).click();
  const comparison=panel.locator(".plan-comparison");
  await comparison.getByLabel("비교 대상 plan JSON").setInputFiles({
    name:"after.json",mimeType:"application/json",buffer:Buffer.from(plan(2,3,true)),
  });
  await expect(comparison.getByRole("status")).toContainText("달라진 리소스 2개");
  await comparison.getByText(`aws_instance.${id}["a"] · 수정 → 수정`,{exact:true}).click();
  await expect(comparison).toContainText("민감 값 → 민감 값");
  await expect(comparison).not.toContainText("previous-1");
  await expect(comparison).not.toContainText("current-3");
});

test("a workspace schema pack restores locally after reopening the diagram",async({page})=>{
  const button = (name:string) => page.getByRole("button",{name,exact:true});
  await page.goto("/");
  await button("새로 만들기").click();
  await button("xinfra 캔버스").click();
  await button("멀티클라우드 예제").click();
  await page.getByText("오프라인 스키마 팩",{exact:true}).click();
  const content = {format:"xdocs.schema/v1",name:"사내 AWS 팩",providers:[],modules:[{
    source:"Azure/avm-res-network-virtualnetwork/azurerm",version:"0.23.0",
    inputs:[{name:"parent_id",required:true,type:"string"}],outputs:[{name:"resource_id",type:"string"}],
  }]};
  await page.getByLabel("로컬 스키마 팩 JSON").setInputFiles({
    name:"local.json",mimeType:"application/json",buffer:Buffer.from(JSON.stringify(content)),
  });
  await expect(page.getByText("이 기기의 워크스페이스에 스키마 팩을 적용했습니다.",{exact:true})).toBeVisible();
  await expect(page.getByText("사내 AWS 팩",{exact:true})).toBeVisible();
  await expect(page.getByText("브라우저에 저장됨",{exact:true})).toBeVisible();
  await page.reload();
  await page.locator(".page-tree").getByRole("button",{name:"멀티클라우드 · 웹 서비스",exact:true}).click();
  await page.getByText("오프라인 스키마 팩",{exact:true}).click();
  await expect(page.getByText("사내 AWS 팩",{exact:true})).toBeVisible();
  await button("내장 스키마 사용").click();
  await expect(page.getByText("내장 스키마로 돌아갔습니다.",{exact:true})).toBeVisible();
});
