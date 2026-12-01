import { expect, test } from "@playwright/test";

test("sidebar displays the same punctuation as the heading after editing and reopening", async ({ page }) => {
  const note = {
    id: "meeting", revision: "1", path: "meeting.md",
    title: String.raw`회의\_메모 \[초안\]`,
    body: String.raw`# 회의\_메모 \[초안\]` + "\n\n본문",
  };
  await page.addInitScript(saved => {
    if (!localStorage.getItem("xdocs.preview.v1")) {
      localStorage.setItem("xdocs.preview.v1", JSON.stringify({ name: "워크스페이스", root: "미리보기", notes: [saved] }));
    }
  }, note);
  await page.goto("/");
  const tree = page.getByRole("navigation", { name: "보관함 페이지" });
  await expect(tree.getByRole("button", { name: "회의_메모 [초안]", exact: true })).toBeVisible();
  await expect(page.locator(".markdown h1")).toHaveText("회의_메모 [초안]");

  await page.getByRole("button", { name: "편집하기", exact: true }).click();
  await page.locator(".rich-editor h1").click();
  await page.keyboard.press("Home");
  await page.keyboard.press("Shift+End");
  const title = String.raw`업무_보고 [완료] C:\Work`;
  await page.keyboard.insertText(title);
  await expect(tree.getByRole("button", { name: title, exact: true })).toBeVisible();
  await page.reload();
  await expect(tree.getByRole("button", { name: title, exact: true })).toBeVisible();
  await expect(page.locator(".markdown h1")).toHaveText(title);
});

test("note paragraphs stay compact and Shift+Enter stays within the paragraph", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "새 노트", exact: true }).click();
  const editor = page.getByRole("textbox", { name: "블록 편집기" });
  await editor.locator("p").first().click();
  await page.keyboard.insertText("첫째 문단");
  await page.keyboard.press("Shift+Enter");
  await page.keyboard.insertText("같은 문단의 줄");
  await page.keyboard.press("Enter");
  await page.keyboard.insertText("둘째 문단");

  const paragraphs = editor.locator(":scope > p");
  await expect(paragraphs).toHaveCount(2);
  await expect(paragraphs.first().locator("br")).toHaveCount(1);
  const spacing = await paragraphs.first().evaluate(first => {
    const style = getComputedStyle(first);
    return { lineHeight: parseFloat(style.lineHeight), padding: parseFloat(style.paddingBottom),
      gap: first.nextElementSibling!.getBoundingClientRect().top - first.getBoundingClientRect().bottom };
  });
  expect(spacing.lineHeight).toBeLessThan(25);
  expect(spacing.padding).toBe(0);
  expect(spacing.gap).toBeLessThanOrEqual(8);

  await page.getByRole("button", { name: "읽기 모드", exact: true }).click();
  const read = page.locator(".document .markdown > p");
  await expect(read).toHaveCount(2);
  await expect(read.first().locator("br")).toHaveCount(1);
  expect(await read.first().evaluate(first => parseFloat(getComputedStyle(first).paddingBottom))).toBe(0);
});
