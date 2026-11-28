import test from "node:test";
import assert from "node:assert/strict";
import {mkdtemp,mkdir,readFile,writeFile,rm} from "node:fs/promises";
import path from "node:path";
import {tmpdir} from "node:os";
import {localToolHistory} from "../desktop/local-tool-history.mjs";
import {readSkills} from "../desktop/xcode.mjs";

test("local tool records persist concurrent outcomes without arguments",async()=>{
  const dir=await mkdtemp(path.join(tmpdir(),"xdocs-tools-"));
  try {
    const history=localToolHistory(dir);
    const outcomes=await Promise.allSettled([
      history.invoke("word:propose",()=>({answer:"secret"}),["secret"]),
      history.invoke("word:capture",()=>null,[]),
      history.invoke("office:save-copy",()=>{throw Error("secret");},[]),
      history.invoke("xcode:chat",()=>true,[]),
    ]);
    assert.deepEqual(outcomes.map(o=>o.status),["fulfilled","fulfilled","rejected","fulfilled"]);
    const report=await localToolHistory(dir).report();
    assert.deepEqual(report.records.map(r=>r.status).sort(),["실패","완료","취소"].sort());
    assert.doesNotMatch(await readFile(path.join(dir,"local-tool-history.json"),"utf8"),/secret|xcode:chat/);
  } finally {await rm(dir,{recursive:true,force:true});}
});

test("local skill source versions identify the exact stored content",async()=>{
  const dir=await mkdtemp(path.join(tmpdir(),"xdocs-skill-"));
  try {
    const folder=path.join(dir,".claude","skills","review");
    await mkdir(folder,{recursive:true});
    const file=path.join(folder,"SKILL.md");
    await writeFile(file,"---\nname: review\nversion: '1.0'\n---\nRecorded instruction");
    const [one]=await readSkills([["워크스페이스",dir]]);
    await writeFile(file,"---\nname: review\nversion: '1.1'\n---\nNew instruction");
    const [two]=await readSkills([["워크스페이스",dir]]);
    assert.equal(one.instruction,"Recorded instruction");
    assert.equal(one.source.path,".claude/skills/review/SKILL.md");
    assert.equal(two.source.version,"1.1");
    assert.notEqual(two.source.sha256,one.source.sha256);
  } finally {await rm(dir,{recursive:true,force:true});}
});
