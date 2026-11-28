import { test, expect } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { deflateRawSync } from "node:zlib";

test("diagram views preserve a Terraform model and exchange mapped draw.io geometry", async ({ page }) => {
  const button = (name:string) => page.getByRole("button",{name,exact:true});
  await page.goto("/");
  await button("새로 만들기").click();
  await button("xinfra 캔버스").click();
  await button("멀티클라우드 예제").click();
  const diagram = page.locator(".arch-workspace");
  const views = diagram.locator(".diagram-views").first();
  const viewSummary = views.locator("summary");
  await viewSummary.click();
  const name = diagram.getByLabel("도면 이름",{exact:true});
  await name.fill("기본 배치");
  await button("새 도면 저장").click();
  await viewSummary.click();

  const arrange = button("자동 배치");
  await arrange.click();
  await expect(arrange).toHaveAttribute("aria-pressed","true");
  await viewSummary.click();
  await name.fill("두 열 배치");
  await button("새 도면 저장").click();
  await diagram.getByLabel("저장된 도면 선택").selectOption({label:"기본 배치"});
  await expect(arrange).toHaveAttribute("aria-pressed","false");
  await diagram.getByLabel("저장된 도면 선택").selectOption({label:"두 열 배치"});
  await expect(arrange).toHaveAttribute("aria-pressed","true");
  await viewSummary.click();

  const canvas = page.getByRole("button",{name:"컴포넌트 VPC",exact:true});
  const id = await canvas.getAttribute("data-scope");
  await diagram.getByText("draw.io",{exact:true}).click();
  const download = page.waitForEvent("download");
  await button("도면 내보내기").click();
  const exported = await download;
  expect(exported.suggestedFilename()).toBe("xinfra.drawio");
  const xml = await readFile((await exported.path())!,"utf8");
  expect(xml).toContain('xdocsAddress="aws_vpc.' + id + '"');
  expect(xml).toMatch(/<mxCell edge="1"|<mxCell id="e\d+" value=/);

  const model = `<mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/>
    <mxCell id="group" parent="1" vertex="1"><mxGeometry x="80" y="40" width="200" height="100" as="geometry"/></mxCell>
    <UserObject id="mapped" xdocsAddress="aws_vpc.${id}" xdocsKind="aws_vpc"><mxCell vertex="1" parent="group">
    <mxGeometry x="120" y="130" width="100" height="56" as="geometry"/></mxCell></UserObject>
    <UserObject id="unmapped" xdocsAddress="aws_vpc.unknown" xdocsKind="aws_vpc"><mxCell vertex="1" parent="1"/></UserObject>
    </root></mxGraphModel>`;
  const content = deflateRawSync(Buffer.from(encodeURIComponent(model))).toString("base64");
  await diagram.getByLabel("draw.io 도면 파일").setInputFiles({
    name:"edited.drawio",mimeType:"application/xml",buffer:Buffer.from(`<mxfile><diagram name="검토">${content}</diagram></mxfile>`),
  });
  await expect(diagram.getByRole("status").filter({hasText:"주소가 일치한 배치"})).toHaveText("주소가 일치한 배치 1개 · 미연결 도형 2개 · 잠긴 리소스 0개");
  await button("일치한 배치 적용").click();
  await expect(button("자유 배치·참조선")).toHaveAttribute("aria-pressed","true");
  const free = page.locator(`[data-free-id="${id}"]`);
  await expect(free).toHaveCSS("left","200px");
  await expect(free).toHaveCSS("top","170px");

  await expect(page.getByText("브라우저에 저장됨",{exact:true})).toBeVisible();
  await page.reload();
  await page.locator(".page-tree").getByRole("button",{name:"멀티클라우드 · 웹 서비스",exact:true}).click();
  await expect(button("경계 도면")).toBeVisible();
  await viewSummary.click();
  await expect(diagram.getByLabel("저장된 도면 선택").locator("option")).toHaveText(["도면 선택","기본 배치","두 열 배치"]);
});

test("the catalog opens the three new operating cases with reviewed dependencies", async ({ page }) => {
  const button = (name:string) => page.getByRole("button",{name,exact:true});
  await page.goto("/");
  for (const [provider,name] of [
    ["AWS","서울 · Transit Gateway 중앙 이그레스와 장애 전환"],
    ["Azure","구독 분리 · AVM 허브·스포크와 사설 DNS 복구"],
    ["GCP","Shared VPC · 사설 GKE와 PSC 서비스 연결"],
  ]) {
    await button("새로 만들기").click();
    await button("xinfra 캔버스").click();
    const gallery = page.getByRole("group",{name:"설계 템플릿"});
    await page.getByLabel("공급자",{exact:true}).selectOption(provider);
    await gallery.getByRole("button",{name,exact:true}).click();
    await button("구성도 확대 미리보기").click();
    const chooser = page.locator(".architecture-start");
    await expect(chooser.getByRole("img",{name:name + " 구성도",exact:true})).toBeVisible();
    await expect(chooser).toContainText(provider);
    await chooser.getByRole("button",{name:"아키텍처 만들기 닫기",exact:true}).click();
  }
});

test("a large boundary diagram summarizes at low zoom and expands the chosen network", async ({ page }) => {
  const button = (name:string) => page.getByRole("button",{name,exact:true});
  await page.setViewportSize({width:1060,height:620});
  await page.goto("/");
  await button("새로 만들기").click();
  await button("xinfra 캔버스").click();
  await button("서울 · Transit Gateway 중앙 이그레스와 장애 전환").click();
  await button("템플릿으로 시작").click();
  await button("경계 도면").click();
  await expect(page.getByText("경계 요약 · 선택해 확대",{exact:true})).toBeVisible();
  const vpc = button("컴포넌트 aws_vpc.egress");
  const natSubnet = button("컴포넌트 aws_subnet.public_a");
  await expect(natSubnet).toHaveCount(0);
  await vpc.click();
  await expect(natSubnet).toBeVisible();
  await expect(button("요약 보기")).toBeVisible();
});
