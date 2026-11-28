import test from "node:test";
import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import os from "node:os";
import { DatabaseSync } from "node:sqlite";
import { Vault } from "../desktop/store.mjs";
import { decodeArchitecture, generateArchitecture } from "../shared/architecture.mjs";
import { decodeWorkbook } from "../shared/tabular.mjs";

test("an older mixed workspace reindexes, exports and saves without rewriting its other pages", async t => {
  const root=await mkdtemp(path.join(os.tmpdir(),"xdocs-tool-page-upgrade-"));
  let vault;
  t.after(async()=>{vault?.close();await rm(root,{recursive:true,force:true});});
  await mkdir(path.join(root,".xdocs"));
  const old=new DatabaseSync(path.join(root,".xdocs","index.sqlite"));
  old.exec("CREATE TABLE notes(id TEXT PRIMARY KEY,title TEXT NOT NULL,body TEXT NOT NULL,path TEXT UNIQUE NOT NULL,revision TEXT NOT NULL);");
  old.close();
  const source=JSON.parse(await readFile(new URL("../catalog/snapshots/seoul-zonal-egress.json",import.meta.url),"utf8"));
  const id=n=>"d1300e00-b54c-4d50-9865-00000000000"+n;
  const stripArchitecture={version:1,title:source.title,settings:source.settings,nodes:source.nodes,sources:source.sources,warnings:source.warnings};
  const payload=(id,title,kind,body)=>"<!-- xdocs:id="+id+" -->\n# "+title+"\n\n\x60\x60\x60xdocs-"+kind+"\n"+JSON.stringify(body)+"\n\x60\x60\x60\n";
  const files={
    "network.md":payload(id(1),"이전 구성","architecture",stripArchitecture),
    "workbook.md":payload(id(2),"이전 시트","sheets",{version:1,sheets:[{id:"orders",name:"주문",rows:[["지역","코드"],["서울","001"]]}]}),
    "thread.md":payload(id(3),"예전 세션","xcode",{version:1,model:"local",turns:[{prompt:"기존 작업",answer:"기존 응답"}]}),
    "links.md":"<!-- xdocs:id="+id(4)+" -->\n# 부록\n\n[["+id(1)+"|이전 구성]]\n",
  };
  for (const [name,raw] of Object.entries(files)) await writeFile(path.join(root,name),raw);
  vault=await Vault.open(root,true);
  assert.deepEqual(new Set(vault.snapshot().notes.map(note=>note.pageKind)),new Set(["note","architecture","sheets","xcode"]));
  const net=vault.readNote(id(1)), book=vault.readNote(id(2));
  const original=decodeArchitecture(net.body);
  const exported=generateArchitecture(original,"terraform-hcl");
  for(const file of source.sources) assert.equal(exported.files["terraform/"+file.name],file.content);
  assert.equal(decodeWorkbook(book.body).sheets[0].rows[1][1],"001");
  assert.deepEqual(vault.snapshot().notes.find(note=>note.id===id(4)).links,[id(1)]);
  for(const [name,raw] of Object.entries(files)) assert.equal(await readFile(path.join(root,name),"utf8"),raw);
  await vault.save({...book,body:book.body+"\n검토를 마쳤습니다.\n"});
  vault.close();
  vault=await Vault.open(root,true);
  assert.match(vault.readNote(id(2)).body,/검토를 마쳤습니다/);
  assert.equal(await readFile(path.join(root,"thread.md"),"utf8"),files["thread.md"]);
});
