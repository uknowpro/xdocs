import { _electron as electron, expect } from "@playwright/test";
import { mkdtemp, mkdir, writeFile, readFile, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import assert from "node:assert/strict";
import ExcelJS from "exceljs";
const temp = await mkdtemp(path.join(os.tmpdir(), "xdocs-sheet-ui-")),
  data = path.join(temp, "app"),
  vault = path.join(temp, "vault");
await mkdir(data);
await mkdir(vault);
await writeFile(
  path.join(data, "workspace.json"),
  JSON.stringify({ root: vault }),
);
const file = path.join(temp, "분기 예산.xlsx"),
  b = new ExcelJS.Workbook();
b.addWorksheet("매출").addRows([
  ["월", "제품", "매출"],
  ["1월", "노트", 1200],
  ["2월", "팀", 2400],
]);
b.addWorksheet("예산").addRows([
  ["항목", "계획"],
  ["개발", 3000],
]);
await b.xlsx.writeFile(file);
const before = await readFile(file);
const app = await electron.launch({
  args: process.env.XDOCS_EXECUTABLE ? [] : ["."],
  ...(process.env.XDOCS_EXECUTABLE
    ? { executablePath: process.env.XDOCS_EXECUTABLE }
    : {}),
  env: { ...process.env, XDOCS_TEST_DATA: data },
});
try {
  await app.evaluate(({ dialog }, file) => {
    dialog.showOpenDialog = async () => ({
      canceled: false,
      filePaths: [file],
    });
  }, file);
  const page = await app.firstWindow();
  await page.getByRole("button", { name: "새로 만들기", exact: true }).click();
  await page.getByRole("button", { name: "Excel·CSV 시트 가져오기" }).click();
  await page.getByRole("textbox", { name: "매출 C2", exact: true }).waitFor();
  assert.equal(
    await page
      .getByRole("textbox", { name: "매출 C2", exact: true })
      .inputValue(),
    "1200",
  );
  await page.getByRole("tab", { name: "예산", exact: true }).click();
  await page
    .getByRole("textbox", { name: "예산 B2", exact: true })
    .fill("3500");
  await page.waitForFunction(() =>
    document
      .querySelector(".save-state")
      ?.textContent?.includes("로컬에 저장됨"),
  );
  const saved = await page.evaluate(() => window.xdocs.refresh());
  const full = await page.evaluate(
    (id) => window.xdocs.readNote(id),
    saved.notes[0].id,
  );
  assert.match(full.body, /3500/);
  assert.deepEqual(await readFile(file), before);
  await page.getByRole("tab", { name: "매출", exact: true }).click();
  await page.evaluate(() => {
    document.querySelector(".workspace")?.scrollTo(0, 0);
    document.querySelector("main")?.scrollTo(0, 0);
    document.activeElement?.blur();
  });
  await page.waitForFunction(() => !document.querySelector(".toast"));
  await page.screenshot({ path: "test-results/sheet-table.png" });
  const protectedFile = path.join(temp, "잠긴 파일.xlsx");
  await writeFile(protectedFile, Buffer.from([0xd0, 0xcf, 0x11, 0xe0]));
  await app.evaluate(({ dialog }, file) => {
    dialog.showOpenDialog = async () => ({
      canceled: false,
      filePaths: [file],
    });
    dialog.showMessageBox = async () => ({ response: 2 });
  }, protectedFile);
  await page.getByRole("button", { name: "새로 만들기", exact: true }).click();
  await page.getByRole("button", { name: "Excel·CSV 시트 가져오기" }).click();
  await page
    .getByRole("button", { name: "원본 파일 열기", exact: true })
    .waitFor();
  const directory = path.join(temp, "팀 자료");
  const nested = path.join(directory, "회계");
  await mkdir(nested, { recursive: true });
  const broken = path.join(nested, "미완성.xlsx");
  await writeFile(broken, await readFile(protectedFile));
  await b.xlsx.writeFile(path.join(nested, "결산.xlsx"));
  await writeFile(path.join(directory, "월별.tsv"), "월\t매출\n1월\t1200");
  await app.evaluate(({ dialog }, dir) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [dir] });
  }, directory);
  await page.getByRole("button", { name: "새로 만들기", exact: true }).click();
  await page.getByRole("button", { name: "Excel·CSV 폴더 가져오기" }).click();
  await page.getByRole("button", { name: "결산", exact: true }).click();
  await page.getByRole("tab", { name: "예산", exact: true }).waitFor();
  const imported = await page.evaluate(() => window.xdocs.refresh());
  const byTitle = Object.fromEntries(imported.notes.map((n) => [n.title, n]));
  assert.ok(
    byTitle["회계"].body.startsWith(
      "<!-- xdocs:parent=" + byTitle["팀 자료"].id + " -->",
    ),
  );
  assert.ok(
    byTitle["결산"].body.startsWith(
      "<!-- xdocs:parent=" + byTitle["회계"].id + " -->",
    ),
  );
  assert.ok(
    byTitle["월별"].body.startsWith(
      "<!-- xdocs:parent=" + byTitle["팀 자료"].id + " -->",
    ),
  );
  await page.getByRole("button", {name:"새로 만들기", exact:true}).click();
  await page.getByText("가져오기 실패 (1)", {exact:true}).click();
  await b.xlsx.writeFile(broken);
  await page.getByRole("button", {name:/미완성.xlsx 다시 가져오기/}).click();
  await expect(page.getByRole("button", {name:"미완성", exact:true})).toBeVisible();
  await expect(page.getByRole("tab", {name:"예산"})).toBeVisible();
  const retried = await page.evaluate(() => window.xdocs.refresh());
  assert.equal(retried.notes.filter(n => n.title === "결산").length, 1);
  assert.ok(retried.notes.find(n => n.title === "미완성").body.startsWith("<!-- xdocs:parent=" + byTitle["회계"].id + " -->"));
  await page.getByRole("button", { name:"월별",exact:true }).click();
  await page.getByRole("checkbox", { name:"첫 행을 헤더로 사용" }).check();
  await page.getByLabel("월별 B2", { exact:true }).fill("1250");
  await expect(page.locator(".save-state")).toContainText("로컬에 저장됨");
  const updatedSource = "월\t매출\n1월\t1300\n2월\t1800";
  await writeFile(path.join(directory,"월별.tsv"),updatedSource);
  await page.getByRole("button", { name:"새로 만들기",exact:true }).click();
  await page.getByRole("button", { name:"Excel·CSV 폴더 가져오기" }).click();
  const folderReview = page.getByRole("dialog", { name:"시트 폴더 변경 검토" });
  await expect(folderReview).toContainText("변경 · 월별.tsv");
  await folderReview.getByLabel("고유 키 열 (선택)").fill("A");
  await folderReview.getByRole("button", { name:"변경 파일 검사" }).click();
  await expect(folderReview).toContainText("충돌 1건");
  await folderReview.getByRole("checkbox", { name:"충돌 위치는 내 값으로 유지하고 반영" }).check();
  await folderReview.getByRole("button", { name:"검토한 변경 반영" }).click();
  await expect(page.getByLabel("월별 B2", { exact:true })).toHaveValue("1250");
  await expect(page.getByLabel("월별 B3", { exact:true })).toHaveValue("1800");
  const synced = await page.evaluate(() => window.xdocs.refresh());
  assert.deepEqual(synced.notes.filter(note => note.title === "월별").map(note => note.id),[byTitle["월별"].id]);
  assert.equal(await readFile(path.join(directory,"월별.tsv"),"utf8"),updatedSource);
  const csv = dirPath => path.join(dirPath,"고객.csv");
  await writeFile(csv(temp),'업체,메모\r\n가나다,"서울, 본사"\r\n');
  await app.evaluate(({dialog},file)=>{dialog.showOpenDialog=async()=>({canceled:false,filePaths:[file]});},csv(temp));
  await page.getByRole("button", { name: "새로 만들기", exact: true }).click();
  await page.getByRole("button",{name:"Excel·CSV 시트 가져오기"}).click();
  const importPreview = page.getByRole("dialog", { name: "시트 가져오기 미리보기" });
  await expect(importPreview.getByRole("cell", { name: "서울, 본사" })).toBeVisible();
  await importPreview.getByRole("button", { name: "미리본 시트 가져오기" }).click();
  const cell=page.getByRole("textbox",{name:"고객 B2",exact:true});
  await cell.waitFor();
  assert.equal(await cell.inputValue(),"서울, 본사");
  const header = page.getByRole("checkbox", {name:"첫 행을 헤더로 사용"});
  assert.equal(await header.isChecked(),false);
  await header.check();
  await expect(page.locator(".sheet-grid thead tr")).toHaveCount(1);
  await expect(page.locator(".sheet-grid thead th").first()).toBeEmpty();
  await expect(page.locator(".sheet-grid tbody th").first()).toHaveText("1");
  await page.getByRole("button",{name:"1행 선택",exact:true}).click();
  await page.keyboard.press(process.platform === "darwin" ? "Meta+c" : "Control+c");
  assert.equal((await app.evaluate(({clipboard})=>clipboard.readText())).trimEnd(),"가나다\t서울, 본사");
  const first = page.getByRole("textbox",{name:"고객 A1",exact:true});
  assert.equal(await first.evaluate(el => el.closest("th")?.scope),"col");
  await cell.dragTo(first);
  await expect(page.locator(".sheet-grid .selected")).toHaveCount(4);
  await page.keyboard.press(process.platform === "darwin" ? "Meta+c" : "Control+c");
  const copied = await app.evaluate(({clipboard}) => clipboard.readText());
  assert.equal(copied.replaceAll("\r\n","\n"),"업체\t메모\n가나다\t서울, 본사");
  await page.waitForFunction(() => document.querySelector(".save-state")?.textContent?.includes("로컬에 저장됨"));
  const sheetNote = await page.evaluate(async () => {
    const vault = await window.xdocs.refresh();
    return window.xdocs.readNote(vault.notes.find(n => n.title === "고객").id);
  });
  assert.match(sheetNote.body,/"firstRowHeader":true/);
  await cell.click();
  await cell.press("F2");
  await cell.press(process.platform === "darwin" ? "Meta+ArrowLeft" : "Home");
  await cell.press("Shift+ArrowRight");
  await cell.press("Shift+ArrowRight");
  const copyKey = process.platform === "darwin" ? "Meta+c" : "Control+c";
  await page.keyboard.press(copyKey);
  assert.equal(await app.evaluate(({clipboard}) => clipboard.readText()), "서울");
  await cell.press("Escape");
  await cell.press("Shift+ArrowLeft");
  await page.keyboard.press("Shift+ArrowUp");
  await expect(page.locator(".sheet-grid .selected")).toHaveCount(4);
  await page.keyboard.press(copyKey);
  assert.equal((await app.evaluate(({clipboard}) => clipboard.readText())).replaceAll("\r\n","\n"), "업체\t메모\n가나다\t서울, 본사");
  await page.keyboard.press("Shift+ArrowDown");
  await expect(page.locator(".sheet-grid .selected")).toHaveCount(2);
  await header.uncheck();
  await expect(page.locator(".sheet-grid thead th").nth(1)).toHaveText("A");
  await expect(page.locator(".sheet-grid tbody th").first()).toHaveText("1");
  assert.equal(await first.evaluate(el => el.closest("td") !== null),true);
  await page.getByRole("button",{name:"A열 선택",exact:true}).click();
  await page.getByRole("button",{name:"B열 선택",exact:true}).click({modifiers:["Shift"]});
  await expect(page.locator(".sheet-grid tbody tr")).toHaveCount(2);
  await expect(page.locator(".sheet-grid .selected")).toHaveCount(4);
  await page.getByRole("button",{name:"1행 선택",exact:true}).click();
  await page.getByRole("button",{name:"2행 선택",exact:true}).click({modifiers:["Shift"]});
  await page.keyboard.press(copyKey);
  assert.match(await app.evaluate(({clipboard})=>clipboard.readText()), /업체\t메모/);
  const scroll = page.locator(".sheet-scroll");
  await scroll.evaluate(el => { el.style.maxHeight = "52px"; el.scrollTop = el.scrollHeight; });
  await expect.poll(() => scroll.evaluate(el => el.scrollTop)).toBeGreaterThan(0);
  const corner = page.locator(".sheet-grid thead th").first();
  const visibleCorner = () => corner.evaluate(el => {
    const rect=el.getBoundingClientRect();
    const cell=document.elementFromPoint(rect.x+rect.width/2,rect.y+rect.height/2)?.closest("th");
    return cell===el && cell.textContent==="";
  });
  await expect.poll(visibleCorner).toBe(true);
  await expect(page.locator(".sheet-grid tbody th").first()).toHaveCSS("position","static");
  await header.check();
  await scroll.evaluate(el => { el.scrollTop = el.scrollHeight; });
  await expect.poll(() => scroll.evaluate(el => el.scrollTop)).toBeGreaterThan(0);
  await expect.poll(visibleCorner).toBe(true);
  await expect(page.locator(".sheet-grid tbody th").first()).toHaveText("1");
  assert.equal(await readFile(csv(temp),"utf8"),'업체,메모\r\n가나다,"서울, 본사"\r\n');
  for (let i=0;i<10;i++) await page.getByRole("button",{name:"10행 추가"}).click();
  await scroll.evaluate(el => { el.scrollTop = el.scrollHeight; });
  const lastCell = page.getByRole("textbox", {name:"고객 A102",exact:true});
  await expect(lastCell).toBeInViewport();
  assert.ok(await page.locator(".sheet-grid tbody tr[data-row]").count() < 30);
  await expect(first).toHaveValue("업체");
  await expect.poll(visibleCorner).toBe(true);
  const target = path.join(temp,"selected.xlsx");
  await app.evaluate(({dialog},filePath) => { dialog.showSaveDialog = async () => ({canceled:false,filePath}); },target);
  await page.getByText("XLSX 내보내기", {exact:true}).click();
  await page.getByRole("button", {name:"선택한 시트 저장",exact:true}).click();
  await expect(page.locator(".sheet-export")).toContainText("선택한 시트를 XLSX로 저장했습니다.");
  const output = new ExcelJS.Workbook();
  await output.xlsx.readFile(target);
  assert.equal(output.worksheets[0].getCell("A1").value,"업체");
  assert.equal(output.worksheets[0].views[0].ySplit,1);

  const docsFolder = path.join(temp,"문서 묶음");
  await mkdir(path.join(docsFolder,"nested"), {recursive:true});
  await writeFile(path.join(docsFolder,"start.md"),"# 시작 파일\n\n[상세 열기](nested/detail.md)\n");
  await writeFile(path.join(docsFolder,"nested","detail.md"),"# 내부 상세\n\n가져온 목적지\n");
  await app.evaluate(({dialog},folder) => { dialog.showOpenDialog = async () => ({canceled:false,filePaths:[folder]}); },docsFolder);
  await page.getByRole("button", {name:"새로 만들기",exact:true}).click();
  await page.getByRole("button", {name:"Markdown 폴더 가져오기",exact:true}).click();
  const folderPreview = page.getByRole("dialog", {name:"Markdown 폴더 미리보기"});
  await expect(folderPreview).toContainText("페이지 2개");
  await folderPreview.getByRole("button",{name:"폴더와 페이지 가져오기"}).click();
  await page.locator(".page-tree").getByRole("button",{name:"시작 파일",exact:true}).click();
  const noteLink = page.locator(".markdown a.wiki");
  await expect(noteLink).toHaveText("상세 열기");
  await noteLink.click();
  await expect(page.locator(".markdown")).toContainText("가져온 목적지");
  console.log(
    "PASS Electron sheet import: native picker, tabs, values, local save, source unchanged, protected file attached without extraction",
  );
} finally {
  await app.evaluate(({ app }) => app.exit(0));
  await rm(temp, {
    recursive: true,
    force: true,
    maxRetries: 5,
    retryDelay: 200,
  });
}
