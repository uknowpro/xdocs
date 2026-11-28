import { randomUUID } from "node:crypto";
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import assert from "node:assert/strict";
import test from "node:test";
import { importMarkdownFolder, markdownFolderPreview } from "../desktop/markdown-folder.mjs";
import { mergeSheetFolderWorkbook, openSheetFolder } from "../desktop/sheet-folder.mjs";

test("relative Markdown links resolve to imported IDs and duplicate titles are reported", async t => {
  const root = await mkdtemp(path.join(tmpdir(),"xdocs-markdown-folder-"));
  t.after(() => rm(root,{recursive:true,force:true}));
  await mkdir(path.join(root,"nested"));
  const source = "# Start\n\n[자세히](nested/detail.md)\n\n[첨부](nested/report.pdf)\n\n[누락](missing.md)\n\n`[코드](nested/detail.md)`\n";
  const input = path.join(root,"start.md");
  await writeFile(input,source);
  await writeFile(path.join(root,"nested","detail.md"),"# Start\n\n[원래 페이지](../start.md)\n");
  await writeFile(path.join(root,"nested","report.pdf"),"test file");
  const files = new Map();
  const store = {
    async create(title,body) { const note={ id:randomUUID(),title,body,revision:randomUUID() }; files.set(note.id,note); return note; },
    async save({id,body,revision}) {
      const note=files.get(id);
      assert.equal(note.revision,revision);
      const saved={...note,body,revision:randomUUID()}; files.set(id,saved); return saved;
    },
    async addAttachment(file) { assert.equal(path.basename(file),"report.pdf"); return {path:"assets/fixture.pdf"}; },
  };
  const plan=await markdownFolderPreview(root);
  assert.equal(plan.report.pages,2);
  assert.equal(plan.report.attachments,1);
  assert.deepEqual(plan.report.duplicates,["Start"]);
  assert.deepEqual(plan.report.missing,["start.md → missing.md"]);
  const notes=await importMarkdownFolder(plan,store);
  const original=notes.find(item => item.body.includes("asset"));
  const detail=notes.find(item => item.id!==original.id);
  assert.ok(original.body.includes(`[[${detail.id}|자세히]]`));
  assert.ok(detail.body.includes(`[[${original.id}|원래 페이지]]`));
  assert.match(original.body,/\[첨부\]\(assets\/fixture\.pdf\)/);
  assert.match(original.body,/`\[코드\]\(nested\/detail\.md\)`/);
  assert.equal(await readFile(input,"utf8"),source);
  assert.deepEqual((await importMarkdownFolder(plan,store)).map(note=>note.id),notes.map(note=>note.id));
});

test("folder sheet merges by row key and keeps local edits where source changes overlap", () => {
  const book = rows => ({ version:1,sheets:[{id:"s1",name:"Budget",firstRowHeader:true,rows}] });
  const base = book([["Key","Amount","Memo"],["001","20","before"],["002","32",""]]);
  const local = book([["Key","Amount","Memo"],["001","25","before"],["002","32","checked"]]);
  const next = book([["Key","Amount","Memo"],["002","38",""],["001","33","external"],["003","47",""]]);
  const result = mergeSheetFolderWorkbook(base,local,next,0);
  assert.deepEqual(result.workbook.sheets[0].rows,[["Key","Amount","Memo"],["002","38","checked"],["001","25","external"],["003","47",""]]);
  assert.equal(result.conflicts.length,1);
  assert.equal(result.conflicts[0].row,2);
  assert.equal(result.conflicts[0].column,1);
  assert.deepEqual(result.baseline,next);
});

test("folder import snapshots reopen by workspace and source folder", async t => {
  const root = await mkdtemp(path.join(tmpdir(),"xdocs-sheet-folder-"));
  t.after(() => rm(root,{recursive:true,force:true}));
  const registry = await openSheetFolder(root,"workspace","selected");
  const workbook = {version:1,sheets:[{id:"s1",name:"Budget",rows:[["001"],["002"]]}]};
  registry.folders.set("selected","folder-id");
  await registry.record("Budget.csv",{id:"page-id"},"checksum",workbook);
  const reopened=await openSheetFolder(root,"workspace","selected");
  assert.deepEqual(reopened.files.get("Budget.csv"),{id:"page-id",checksum:"checksum"});
  assert.deepEqual(await reopened.baseline("Budget.csv"),workbook);
  assert.equal((await openSheetFolder(root,"other-workspace","selected")).files.size,0);
});
