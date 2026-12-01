import { test, expect } from "@playwright/test";

test("settings search focuses the chosen control and remembers compact density", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "환경 설정", exact: true }).click();
  const settings = page.getByRole("dialog", { name: "환경 설정" });
  await settings.getByLabel("설정 검색").fill("compact");
  await settings.getByRole("button", { name: "화면 밀도", exact: true }).click();
  const density = settings.getByLabel("화면 밀도");
  await expect(density).toBeFocused();
  await density.selectOption("compact");
  await expect(page.locator(".app")).toHaveAttribute("data-density", "compact");
  await page.reload();
  await expect(page.locator(".app")).toHaveAttribute("data-density", "compact");
});

test("environment settings group workspace, organization, and app information", async ({ page }) => {
  await page.setViewportSize({ width: 900, height: 600 });
  await page.goto("/");
  await page.getByRole("button", { name: "환경 설정", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "환경 설정" });
  const category = dialog.getByRole("navigation", { name: "환경 설정 항목" });
  await expect(dialog.getByRole("heading", { name: "화면 테마" })).toBeVisible();
  await category.getByRole("button", { name: "워크스페이스", exact: true }).click();
  await expect(dialog.getByRole("heading", { name: "워크스페이스" })).toBeVisible();
  await expect(dialog.getByRole("button", { name: "폴더 변경" })).toBeVisible();
  await category.getByRole("button", { name: "앱 정보", exact: true }).click();
  await dialog.getByRole("button", { name: "라이선스 정보", exact: true }).click();
  const license = page.getByRole("dialog").filter({ hasText: "PolyForm" });
  await expect(license).toBeVisible();
  await license.getByRole("button", { name: "환경 설정", exact: true }).click();
  await expect(dialog.getByRole("button", { name: "라이선스 정보", exact: true })).toBeFocused();
  await category.getByRole("button", { name: "조직 연결", exact: true }).click();
  await dialog.getByRole("button", { name: "연결 관리" }).click();
  const organization = page.getByRole("dialog", { name: "조직 연결", exact: true });
  await expect(organization.getByRole("list", { name: "조직 연결 단계" }).locator('[aria-current="step"]')).toHaveText("서버");
  await expect(organization.getByRole("button", { name: "브라우저에서 SSO 로그인" })).toBeVisible();
});

test("xcode keeps an edit draft separate from the saved session and cancels it", async ({ page }) => {
  await page.setViewportSize({ width: 900, height: 600 });
  await page.goto("/");
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  await button("새로 만들기").click();
  await button("xcode 세션 만들기").click();
  await button("세션 설정 펼치기").click();
  const model = page.getByLabel("모델명", { exact: true });
  const original = await model.inputValue();
  await model.fill("edited-only");
  const destination = page.getByLabel("저장 후 연결 적용 범위");
  await expect(destination).toContainText(original);
  await expect(destination).toContainText("edited-only");
  await expect(page.locator(".chat-header")).toContainText(original);
  await expect(page.locator(".chat-header")).not.toContainText("edited-only");
  await expect(page.getByText("저장하지 않은 변경", { exact: true })).toBeVisible();
  const tabs = page.getByRole("navigation", { name: "세션 설정 항목" });
  await tabs.getByRole("button", { name: "자동 요청", exact: true }).click();
  await expect(page.getByLabel("재요청 간격(초)")).toBeHidden();
  const retry = page.getByRole("checkbox", { name: "자동 재요청 켜기" });
  const verticalOffset = await retry.evaluate((input: HTMLInputElement) => {
    const checkbox = input.getBoundingClientRect();
    const label = input.labels![0].getBoundingClientRect();
    return Math.abs(checkbox.top + checkbox.height / 2 - label.top - label.height / 2);
  });
  expect(verticalOffset).toBeLessThan(2);
  await retry.check();
  await expect(page.getByLabel("재요청 간격(초)")).toBeVisible();
  await button("설정 취소").click();
  await button("세션 설정 펼치기").click();
  await expect(model).toHaveValue(original);
  await tabs.getByRole("button", { name: "자동 요청", exact: true }).click();
  await expect(page.getByLabel("자동 재요청 켜기")).not.toBeChecked();
  await tabs.getByRole("button", { name: "연결", exact: true }).click();
  await model.fill("saved-after-click");
  await button("설정 저장").click();
  await expect(page.locator(".chat-header")).toContainText("saved-after-click");
  await expect(page.getByLabel("xcode 메시지")).toBeFocused();
});

test("Analyzer reports the source and versions from the analysis result", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "새로 만들기", exact: true }).click();
  await page.getByRole("button", { name: "Analyzer 만들기" }).click();
  await page.getByLabel("분석 대상").selectOption("helm-network");
  await expect(page.getByLabel("목표 Kubernetes 버전")).toBeHidden();
  const helmOptions = page.getByText(/Helm 렌더링 옵션/);
  await expect(helmOptions).toBeVisible();
  await helmOptions.click();
  await expect(page.getByLabel("Helm 렌더링 Kubernetes 버전")).toHaveValue("1.25");
  await page.getByLabel("기존 분석 JSON 열기").setInputFiles({
    name: "fixture-upgrade.json", mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify({ kind: "upgrade", from: "1.29", to: "1.31", report: { target_version: "1.31", findings: [] } })),
  });
  const summary = page.locator('[aria-label="실행 당시 분석 설정"]');
  await expect(summary).toContainText("fixture-upgrade.json");
  await expect(summary).toContainText("1.29 → 1.31");
});

test("switches the app language without changing notes and remembers it on restart", async ({ page }) => {
  await page.goto("/");
  const html = page.locator("html");
  const noteTitle = page.locator("main h1").first();
  await expect(noteTitle).toBeVisible();
  const originalTitle = await noteTitle.innerText();
  await expect(html).toHaveAttribute("lang", "ko");

  await page.getByRole("button", { name: "환경 설정", exact: true }).click();
  await page.getByLabel("설정 검색").fill("language");
  await page.getByRole("button", { name: "앱 언어", exact: true }).click();
  const language = page.locator("#settings-language");
  await expect(language).toBeFocused();
  await language.selectOption("en");
  await expect(html).toHaveAttribute("lang", "en");
  await expect(page.getByRole("dialog", { name: "Settings" })).toBeVisible();
  await expect(page.getByLabel("App language")).toHaveValue("en");
  await page.getByRole("button", { name: "Close settings" }).click();
  await expect(noteTitle).toHaveText(originalTitle);
  await expect(page.getByRole("button", { name: "Knowledge graph" })).toBeVisible();

  await page.reload();
  await expect(html).toHaveAttribute("lang", "en");
  await page.getByRole("button", { name: "Create", exact: true }).click();
  await page.getByRole("button", { name: "Create xcode session", exact: true }).click();
  await page.getByRole("button", { name: "Expand session settings" }).click();
  await expect(page.getByLabel("Model name", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Save settings", exact: true })).toBeVisible();

  await page.getByRole("button", { name: "Settings", exact: true }).click();
  await page.getByLabel("App language").selectOption("ko");
  await expect(html).toHaveAttribute("lang", "ko");
  await expect(page.getByLabel("앱 언어")).toHaveValue("ko");
});

test("English mode keeps sheet commands and cloud catalog filters usable", async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("xdocs.language", "en"));
  await page.goto("/");
  const create = page.getByRole("button", { name: "Create", exact: true });

  await create.click();
  await page.getByRole("button", { name: "New sheet table" }).click();
  await expect(page.getByRole("tab", { name: "Sheet 1" })).toBeVisible();
  const header = page.getByLabel("Use first row as header");
  await header.check();
  await page.getByLabel("Sheet 1 A2", { exact: true }).click({ button: "right" });
  await expect(page.getByRole("button", { name: "Delete row 1", exact: true })).toBeVisible();
  await page.keyboard.press("Escape");

  await create.click();
  await page.getByRole("button", { name: "xinfra canvas", exact: true }).click();
  const catalog = page.getByRole("dialog", { name: "Create xinfra canvas" });
  await catalog.getByLabel("Provider", { exact: true }).selectOption({ label: "Multicloud" });
  await expect(catalog.getByRole("group", { name: "Design templates" })).toBeVisible();
  await expect(catalog.getByRole("button", { name: /Multi-account landing zone|Regional failover|Hybrid branch network/ }).first()).toBeVisible();
});
