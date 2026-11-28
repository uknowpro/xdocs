import { expect, test, type Page } from "@playwright/test";

async function fitsWidth(page: Page, selector: string) {
  const overflowing = await page
    .locator(selector)
    .evaluateAll((elements) =>
      elements
        .filter((e) => e.clientWidth > 0 && e.scrollWidth > e.clientWidth + 1)
        .map((e) => e.className),
    );
  expect(overflowing).toEqual([]);
}

test("sidebar width is keyboard adjustable and restored on reload", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 850 });
  await page.goto("/");
  const resize = page.getByRole("separator", { name: "왼쪽 메뉴 너비" });
  const sidebar = page.locator("#workspace-navigation");
  const initial = (await sidebar.boundingBox())!.width;
  await resize.press("Shift+ArrowRight");
  await expect.poll(async () => (await sidebar.boundingBox())!.width).toBe(initial + 32);
  await page.reload();
  await expect.poll(async () => (await sidebar.boundingBox())!.width).toBe(initial + 32);
});

test("narrow sheet shows primary actions and returns focus when the action menu closes", async ({ page }) => {
  await page.setViewportSize({ width: 780, height: 600 });
  await page.goto("/");
  await page.getByRole("button", { name: "새로 만들기", exact: true }).click();
  await page.getByRole("button", { name: "새 시트 테이블", exact: true }).click();
  await expect(page.getByRole("button", { name: "선택 복사", exact: true })).toBeVisible();
  const more = page.getByText("시트 작업", { exact: true });
  const rename = page.getByRole("button", { name: "이름 변경", exact: true });
  await expect(rename).toBeHidden();
  await more.click();
  await expect(rename).toBeVisible();
  await rename.press("Escape");
  await expect(more).toBeFocused();
  await expect(rename).toBeHidden();
});

test("200 percent layout keeps sheet controls and session settings reachable", async ({ browser }) => {
  const context = await browser.newContext({ deviceScaleFactor: 2, viewport: { width: 960, height: 540 } });
  try {
    const page = await context.newPage();
    await page.goto("http://127.0.0.1:5173/");
    const button = (name: string) => page.getByRole("button", { name, exact: true });
    await button("새로 만들기").click();
    await button("새 시트 테이블").click();
    await expect(page.getByRole("checkbox", { name: "첫 행을 헤더로 사용" })).toBeInViewport();
    await expect.poll(() => page.locator(".sheet-scroll").evaluate(el => el.clientHeight)).toBeGreaterThan(140);
    await fitsWidth(page, ".main, .sheet-toolbar, .sheet-grid-settings");
    await button("새로 만들기").click();
    await button("xcode 세션 만들기").click();
    await button("세션 설정 펼치기").click();
    await page.getByLabel("모델명", { exact: true }).fill("long-organization-model-id-with-a-suffix-that-must-fit-in-the-session-header");
    await button("설정 저장").click();
    await expect(page.getByLabel("xcode 메시지")).toBeInViewport();
    await fitsWidth(page, ".main, .chat-header, .chat-composer");
  } finally { await context.close(); }
});

test("laptop sidebar stays reachable, remembers its width state and gives the tree one scroll area", async ({
  page,
}) => {
  await page.setViewportSize({ width: 780, height: 600 });
  await page.goto("/");
  const menu = page.locator(".sidebar-switch");
  const main = page.locator("main");
  const tree = page.locator(".page-tree");
  await expect(
    tree.getByRole("button", { name: "주간 아이디어", exact: true }),
  ).toBeVisible();
  expect(await tree.evaluate((e) => e.clientHeight)).toBeGreaterThan(100);
  expect(
    await tree.evaluate((e) => e.scrollHeight - e.clientHeight),
  ).toBeLessThanOrEqual(1);
  await page.getByRole("button", { name: "새로 만들기", exact: true }).click();
  await page.getByRole("button", { name: "새 시트 테이블" }).click();
  const sheet=page.locator(".sheet-scroll");
  expect(await sheet.evaluate(e=>e.clientHeight)).toBeGreaterThan(150);
  await expect(page.locator(".sheet-footer")).toBeInViewport({ratio:1});
  await main.evaluate((e) => {
    e.scrollTop = e.scrollHeight;
  });
  await expect(page.locator(".titlebar button")).toHaveCount(0);
  await expect(
    page.locator(".sidebar-heading .sidebar-switch"),
  ).toBeInViewport();
  await page.locator(".sidebar").evaluate((e) => {
    e.scrollTop = e.scrollHeight;
  });
  await expect(menu).toBeInViewport();
  await menu.click();
  await expect(menu).toHaveAttribute("aria-expanded", "false");
  await expect(page.locator(".sidebar-rail .sidebar-switch")).toBeFocused();
  expect(await main.evaluate((e) => e.clientWidth)).toBe(740);
  await page.reload();
  await expect(menu).toHaveAccessibleName("왼쪽 메뉴 펼치기");
  await menu.click();
  await expect(tree).toBeVisible();
});

test("narrow screens can navigate, read code and reach dialog controls", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 640 });
  await page.goto("/");
  const open = page.getByRole("button", { name: "왼쪽 메뉴 펼치기" });
  await open.click();
  await page.getByRole("button", { name: "환경 설정" }).click();
  await fitsWidth(page, ".dialog");
  await page.getByRole("button", { name: "설정 닫기" }).click();
  await open.click();
  await page.getByRole("button", { name: "새로 만들기", exact: true }).click();
  await page
    .getByRole("button", { name: "xinfra 캔버스", exact: true })
    .click();
  await fitsWidth(page, ".dialog");
  await page.getByRole("button", { name: "멀티클라우드 예제" }).click();
  await expect(page.locator(".network-sheet")).toBeVisible();
  for (const name of ["AWS 드로잉", "코드 추출", "WAF 검토", "설계"]) {
    await page.getByRole("button", { name, exact: true }).click();
    await fitsWidth(
      page,
      ".main, .arch-toolbar, .arch-editor, .arch-export, .arch-review",
    );
  }
  await open.click();
  await page.keyboard.press("Escape");
  await expect(open).toHaveAttribute("aria-expanded", "false");
  await expect(page.locator(".network-sheet")).toBeVisible();
});

for (const width of [390, 780, 1440]) {
  test(`captions and action groups remain separated at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    await page.goto("/");
    const menu = page.getByRole("button", { name: "왼쪽 메뉴 펼치기" });
    async function openFromMenu(name: string) {
      if (await menu.isVisible()) await menu.click();
      await page.getByRole("button", { name: "새로 만들기", exact: true }).click();
      await page.getByRole("button", { name, exact: true }).click();
    }
    async function gapAbove(selector: string) {
      return page.locator(selector).first().evaluate((e) =>
        e.getBoundingClientRect().top - e.previousElementSibling!.getBoundingClientRect().bottom,
      );
    }
    for (const [entry, section, actions] of [
      ["xinfra 캔버스", ".architecture-start", ".arch-start-options"],
      ["인프라 문서", ".infrastructure-start", ".infra-actions"],
    ]) {
      await openFromMenu(entry);
      expect(await gapAbove(section + " " + actions)).toBeGreaterThanOrEqual(12);
      expect(await page.locator(section).evaluate(e => parseFloat(getComputedStyle(e).paddingLeft))).toBeGreaterThanOrEqual(16);
      await fitsWidth(page, section);
      if (section === ".architecture-start") {
        const input = page.getByLabel("템플릿 검색");
        const caption = page.locator(".catalog-field > span").filter({ hasText: "템플릿 검색" });
        const filter = page.getByRole("button", { name: "전체", exact: true });
        const [field, label, firstButton] = await Promise.all([
          input.boundingBox(), caption.boundingBox(), filter.boundingBox(),
        ]);
        expect(field!.y - label!.y - label!.height).toBeCloseTo(8, 0);
        expect(firstButton!.y - field!.y - field!.height).toBeCloseTo(16, 0);
      }
      await page.locator(section + " header button").click();
    }
    await openFromMenu("새 시트 테이블");
    expect(await gapAbove(".sheet-toolbar + .sheet-grid-settings")).toBeGreaterThanOrEqual(8);
    await openFromMenu("Harness 만들기");
    const actions = page.locator(".stage-actions").first();
    await expect(actions).toBeVisible();
    await fitsWidth(page, ".stage-actions");
    const boxes = await actions.locator("button").evaluateAll(items =>
      items.map(e => { const r = e.getBoundingClientRect(); return { left:r.left, right:r.right, top:r.top, bottom:r.bottom }; }),
    );
    for (let i = 1; i < boxes.length; i++) {
      const a = boxes[i - 1], b = boxes[i];
      expect(Math.max(b.left - a.right, b.top - a.bottom)).toBeGreaterThanOrEqual(5.9);
    }
  });
}

test("compact navigation leaves ten complete rows visible on a 1366px laptop", async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 768 });
  await page.addInitScript(() => {
    const notes = Array.from({ length: 35 }, (_, index) => ({
      id: String(index), title: "페이지 " + index, path: index + ".md",
      body: "# 페이지 " + index, revision: "1",
    }));
    localStorage.setItem("xdocs.preview.v1", JSON.stringify({name:"워크스페이스", root:"미리보기", notes}));
  });
  await page.goto("/");
  const tree = page.getByRole("navigation", {name:"보관함 페이지"});
  await expect(tree.locator(".page-row")).toHaveCount(35);
  const visible = await tree.evaluate(list => {
    const bounds = list.getBoundingClientRect();
    return [...list.querySelectorAll(".page-row")].filter(row => {
      const box = row.getBoundingClientRect();
      return box.top >= bounds.top && box.bottom <= bounds.bottom;
    }).length;
  });
  expect(visible).toBeGreaterThanOrEqual(10);
  console.log("1366x768 fully visible page rows:", visible);
  await tree.evaluate(list => { list.scrollTop = list.scrollHeight; });
  const create = page.getByRole("button", {name:"새로 만들기", exact:true});
  await expect(create).toBeInViewport();
  await expect(page.getByRole("button", {name:"환경 설정"})).toBeInViewport();
  await create.click();
  await expect(page.getByRole("button", {name:"xinfra 캔버스"})).toBeInViewport();
  await page.keyboard.press("Escape");
  await expect(create).toBeFocused();
  await page.getByRole("button", {name:"워크스페이스 전환"}).click();
  await expect(page.getByRole("button", {name:"조직 보관함 SSO"})).toBeInViewport();
});

test("tree keyboard navigation focuses rows, opens actions and renames pages",async ({page})=>{
  await page.goto("/");
  const tree=page.getByRole("navigation",{name:"보관함 페이지"});
  const entries=tree.locator("[data-entry-key]");
  await entries.first().focus();
  await page.keyboard.press("ArrowDown");
  await expect(entries.nth(1)).toBeFocused();
  await page.keyboard.press("ArrowUp");
  await expect(entries.first()).toBeFocused();
  const target=entries.filter({hasText:"주간 아이디어"});
  await target.focus();
  await page.keyboard.press("Shift+F10");
  await expect(tree.getByRole("group",{name:"주간 아이디어 작업"})).toBeVisible();
  await page.keyboard.press("Escape");
  await target.focus();
  await page.keyboard.press("F2");
  await expect(page.getByRole("textbox",{name:"페이지 이름 변경"})).toHaveValue("주간 아이디어");
});

test("create a folder inline with Enter or cancel with Escape on desktop and mobile", async ({page}) => {
  for (const width of [1366, 390]) {
    await page.setViewportSize({width, height:800});
    await page.goto("/");
    if (width === 390) await page.getByRole("button",{name:"왼쪽 메뉴 펼치기"}).click();
    const add = page.getByRole("button",{name:"개인 보관함 새 폴더"});
    await add.click();
    const input = page.getByRole("textbox",{name:"폴더 이름",exact:true});
    await expect(input).toBeFocused();
    await expect(input).toHaveAttribute("placeholder","폴더 이름 입력");
    await expect(page.locator(".folder-name-form")).not.toContainText("폴더 이름");
    await expect(page.getByRole("button",{name:"만들기",exact:true})).toBeDisabled();
    await input.fill("취소할 폴더");
    await input.press("Escape");
    await expect(input).toHaveCount(0);
    await add.click();
    await input.fill("프로젝트 " + width);
    await input.press("Enter");
    await expect(page.getByRole("button",{name:"프로젝트 "+width,exact:true})).toBeVisible();
  }
});

test("canvas title and design modes share a row and tool pages omit the text footer", async ({page}) => {
  await page.setViewportSize({width:1440,height:900});
  await page.goto("/");
  await expect(page.locator(".document-end")).toContainText("자");
  await expect(page.locator(".document-end")).not.toContainText("—");
  const button=(name:string)=>page.getByRole("button",{name,exact:true});
  await button("새로 만들기").click();
  await button("xinfra 캔버스").click();
  await button("멀티클라우드 예제").click();
  const title=await page.getByLabel("아키텍처 제목").boundingBox();
  const mode=await button("설계").boundingBox();
  expect(Math.abs(title!.y+title!.height/2-mode!.y-mode!.height/2)).toBeLessThan(6);
  await expect(page.locator(".document-end")).toHaveCount(0);
  expect(await page.locator(".view-tabs .note-utilities").count()).toBe(1);
});

for (const width of [1093,911]) test("laptop workspaces fit at CSS width "+width,async({page})=>{
  await page.setViewportSize({width,height:width===911?512:614});
  await page.goto("/");
  const btn=(name:string)=>page.getByRole("button",{name,exact:true});
  await expect(page.locator(".document")).toBeVisible();
  await fitsWidth(page,"main, .document");
  for(const [name,selector] of [
    ["새 시트 테이블",".sheet-book"],["xcode 세션 만들기",".xcode"],["Analyzer 만들기",".analyzer"],
    ["Harness 만들기",".builder-panel"],["xinfra 캔버스",".architecture-start"],
  ]){
    await btn("새로 만들기").click();await btn(name).click();
    await expect(page.locator(selector)).toBeVisible();
    await fitsWidth(page,"main, .document, "+selector);
    const control=page.locator(selector).getByRole("button").first();
    await control.scrollIntoViewIfNeeded();
    await expect(control).toBeInViewport({ratio:1});
  }
  await btn("멀티클라우드 예제").click();
  const node=btn("컴포넌트 Application EC2");
  await node.click();
  const line=page.locator(".terraform-live .declaration-line[aria-current=location]");
  await expect(line).toBeInViewport();
  const diagram=await page.locator(".arch-workspace").boundingBox();
  const rail=await page.locator(".arch-review-rail").boundingBox();
  expect(rail!.x).toBeGreaterThanOrEqual(diagram!.x+diagram!.width-1);
  expect(Math.abs(rail!.y-diagram!.y)).toBeLessThan(2);
  await btn("Terraform·속성 패널").click();
  await btn("Terraform·속성 패널").click();
  await expect(line).toBeInViewport();
  await btn("자유 배치·참조선").click();
  await page.getByLabel("도면 배율").selectOption("actual");
  const surface=page.locator(".arch-viewport");
  const center=await surface.evaluate(el=>{
    el.scrollLeft=(el.scrollWidth-el.clientWidth)/2;
    return el.scrollLeft+el.clientWidth/2;
  });
  for (let i=0;i<2;i++){
    await btn("Terraform·속성 패널").click();
    await expect.poll(()=>surface.evaluate((el,expected)=>Math.abs(el.scrollLeft+el.clientWidth/2-expected),center)).toBeLessThan(2);
  }
});
