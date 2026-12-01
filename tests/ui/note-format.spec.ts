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

test("plain text paste preserves Windows line endings and consecutive blank lines after reopening", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.goto("/");
  await page.getByRole("button", { name: "새 노트", exact: true }).click();
  const editor = page.getByRole("textbox", { name: "블록 편집기" });
  const paragraphs = editor.locator(":scope > p");
  await paragraphs.first().click();
  await page.evaluate(() => navigator.clipboard.writeText("첫 줄\r\n둘째 줄\r\n\r\n\r\n넷째 이후 줄\r\n"));
  await page.keyboard.press("Control+v");
  await expect(paragraphs).toHaveCount(1);
  await expect(paragraphs.first()).toContainText("넷째 이후 줄");
  await expect(paragraphs.first().locator("br:not(.ProseMirror-trailingBreak)")).toHaveCount(5);

  const tree = page.getByRole("navigation", { name: "보관함 페이지" });
  await expect(page.locator(".save-state")).toContainText("브라우저에 저장됨");
  await page.reload();
  await tree.getByRole("button", { name: "새 노트", exact: true }).click();
  const note = page.locator(".document .note-prose > p");
  await expect(note).toHaveCount(1);
  await expect(note.first().locator("br")).toHaveCount(5);
  await page.getByRole("button", { name: "편집하기", exact: true }).click();
  await expect(paragraphs.first().locator("br:not(.ProseMirror-trailingBreak)")).toHaveCount(5);
});

test("HTML paste keeps basic structure and plain paste uses only the text payload", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.goto("/");
  const addNote = page.locator(".create-shortcuts").getByRole("button", { name: "새 노트", exact: true });
  const editor = page.getByRole("textbox", { name: "블록 편집기" });
  const writeClipboard = () => page.evaluate(() => navigator.clipboard.write([new ClipboardItem({
    "text/plain": new Blob(["첫 줄\n\n다음 줄"], { type: "text/plain" }),
    "text/html": new Blob([
      '<p style="font-size:36px;line-height:3">첫 줄 <strong>굵게</strong><br>다음 줄</p><ul><li>목록</li></ul><p><a href="https://example.test/notes">링크</a></p>',
    ], { type: "text/html" }),
  })]));

  await addNote.click();
  await editor.locator("p").first().click();
  await writeClipboard();
  await page.keyboard.press("Control+v");
  await expect(editor.locator("strong")).toHaveText("굵게");
  await expect(editor.locator("ul li")).toHaveText("목록");
  await expect(editor.locator("a")).toHaveAttribute("href", "https://example.test/notes");
  await expect(editor.locator("p").first()).toHaveCSS("font-size", "14px");
  await page.getByRole("button", { name: "읽기 모드", exact: true }).click();
  const saved = page.locator(".document .note-prose");
  await expect(saved.locator("strong")).toHaveText("굵게");
  await expect(saved.locator("ul li")).toHaveText("목록");
  await expect(saved.getByRole("link", { name: "링크" })).toHaveAttribute("href", "https://example.test/notes");
  await expect(saved.locator("p").first().locator("br")).toHaveCount(1);

  await addNote.click();
  await editor.locator("p").first().click();
  await writeClipboard();
  await page.keyboard.press("Control+Shift+v");
  await expect(editor.locator("p").first()).toContainText("다음 줄");
  await expect(editor.locator("strong, ul, a")).toHaveCount(0);
  await expect(editor.locator("p:first-of-type br:not(.ProseMirror-trailingBreak)")).toHaveCount(2);
});
