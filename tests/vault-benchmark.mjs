import { mkdtemp, writeFile, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import assert from "node:assert/strict";
import { Vault } from "../desktop/store.mjs";
import { encodeWorkbook } from "../shared/tabular.mjs";
import { newArchitecture, newComponent, generateArchitecture, encodeArchitecture } from "../shared/architecture.mjs";
import { boundaryLayout } from "../shared/network-boundaries.mjs";
const count = Number(process.env.XDOCS_BENCH_NOTES || 5000),
  root = await mkdtemp(path.join(os.tmpdir(), "xdocs-benchmark-"));
let vault;
try {
  const padding = "본문 검증 ".repeat(1000);
  for (let i = 0; i < count; i++)
    await writeFile(
      path.join(root, `${i}.md`),
      `# 노트 ${i}\n\n[[노트 ${(i + 1) % count}]]\n\n${padding}`,
    );
  const book={version:1,sheets:[{id:"source",name:"거래",firstRowHeader:true,rows:Array.from({length:4000},(_,row)=>
    Array.from({length:20},(_,col)=>row===0?"열 "+col:String(row*20+col)))}]};
  const vpc=newComponent("aws_vpc");
  vpc.props.cidr="10.42.0.0/16";
  const model=newArchitecture();
  model.nodes=[vpc,...Array.from({length:180},(_,i)=>{
    const subnet=newComponent("aws_subnet");
    return { ...subnet,props:{...subnet.props,vpc:vpc.id,cidr:"10.42."+i+".0/24",name:"subnet-"+i,
      availability_zone:i%2?"ap-northeast-2a":"ap-northeast-2c"} };
  })];
  const packStart=performance.now();
  const encodedBook=encodeWorkbook(book);
  const serializedSheetMs=performance.now()-packStart;
  await writeFile(path.join(root,"sheet.md"),"# 주문 내역\n\n"+encodedBook);
  await writeFile(path.join(root,"architecture.md"),"# 복수 가용 영역\n\n"+encodeArchitecture(model));
  const start = performance.now();
  vault = await Vault.open(root, true);
  const openMs = performance.now() - start;
  const snapshot = vault.snapshot(),
    size = Buffer.byteLength(JSON.stringify(snapshot));
  assert.equal(snapshot.notes.length, count + 2);
  assert.ok(snapshot.notes.every((n) => n.unloaded && n.body.length <= 240));
  assert.ok(size < count * 1500);
  assert.ok(vault.readNote(snapshot.notes.find(note=>note.title==="노트 0").id).body.length > 5000);
  const refreshStart = performance.now();
  await vault.refresh();
  const refreshMs = performance.now() - refreshStart;
  await writeFile(path.join(root,"0.md"),"# 노트 0\n\n협의 결과를 반영했습니다.\n"+padding);
  const updateStart=performance.now();
  await vault.refresh();
  const oneNoteRefreshMs=performance.now()-updateStart;
  assert.equal(vault.search("협의 결과를").length,1);
  const canvasStart=performance.now();
  const geometry=boundaryLayout({...model,presentation:{arrangements:{[vpc.id]:"columns"}}});
  assert.equal(geometry.parents.size,180);
  const canvasLayoutMs=performance.now()-canvasStart;
  const hclStart=performance.now();
  const output=generateArchitecture(model,"terraform-hcl");
  assert.deepEqual(output.errors,[]);
  assert.ok(output.files["terraform/main.tf"].includes('resource "aws_subnet"'));
  const hclExportMs=performance.now()-hclStart;
  const searchStart = performance.now();
  const matches = vault.search("본문 검증");
  const searchMs = performance.now() - searchStart;
  assert.ok(matches.length);
  console.log(
    JSON.stringify(
      {
        notes: count,
        sheetCells:book.sheets[0].rows.length*20,
        canvasNodes:model.nodes.length,
        openMs: Math.round(openMs),
        refreshMs: Math.round(refreshMs),
        searchMs: Math.round(searchMs),
        oneNoteRefreshMs:Math.round(oneNoteRefreshMs),
        serializedSheetMs:Math.round(serializedSheetMs),
        canvasLayoutMs:Math.round(canvasLayoutMs),
        hclExportMs:Math.round(hclExportMs),
        snapshotBytes: size,
        peakRssMiB: Math.round(process.resourceUsage().maxRSS / 1024),
      },
      null,
      2,
    ),
  );
} finally {
  vault?.close();
  await rm(root, { recursive: true, force: true });
}
