import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import {mkdtemp,writeFile,rm} from "node:fs/promises";
import path from "node:path";
import {tmpdir} from "node:os";
import {localDocumentInput} from "../desktop/document-input-tools.mjs";
import {wordInstallArgs} from "../desktop/docxtpl.mjs";

function pdf() {
  const blocks=[
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R 4 0 R 5 0 R] /Count 3 >>",
    ...Array.from({length:3},(_,i)=>"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 320 400] /Contents "+(i+6)+" 0 R >>"),
    ...[1,2,3].map(i=>" << /Length 29 >>\nstream\nBT /F1 14 Tf (PDF "+i+") Tj ET\nendstream"),
  ];
  let text="%PDF-1.4\n";
  const offsets=blocks.map((body,i)=>{
    const offset=text.length;text+=(i+1)+" 0 obj\n"+body+"\nendobj\n";return offset;
  });
  const ref=text.length;
  text+="xref\n0 "+(offsets.length+1)+"\n0000000000 65535 f \n"+offsets.map(i=>String(i).padStart(10,"0")+" 00000 n \n").join("")+
    "trailer\n<< /Size "+(offsets.length+1)+" /Root 1 0 R >>\nstartxref\n"+ref+"\n%%EOF\n";
  return Buffer.from(text);
}
test("selected PDF pages are produced by local Poppler and preserve the page count",async context=>{
  try {for(const tool of ["pdfinfo","pdfseparate","pdfunite"])execFileSync(tool,["-v"],{stdio:"ignore"});}
  catch {context.skip("Poppler is not installed");return;}
  const root=await mkdtemp(path.join(tmpdir(),"xdocs-pdf-test-"));
  try {
    const input={name:"source.pdf",bytes:pdf(),mode:"pages",first:2,last:3};
    const result=await localDocumentInput(input);
    assert.equal(result.name,"source-2-3쪽.pdf");
    const target=path.join(root,"output.pdf");
    await writeFile(target,result.bytes);
    assert.match(execFileSync("pdfinfo",[target],{encoding:"utf8"}),/^Pages:\s+2$/m);
    await assert.rejects(localDocumentInput({...input,last:4}),/3쪽/);
  } finally {await rm(root,{recursive:true,force:true});}
});

test("protected PDFs are rejected before conversion and OCR has stable page citations",async()=>{
  const input={name:"report.pdf",bytes:pdf(),mode:"ocr",first:2,last:3,language:"kor+eng"};
  await assert.rejects(localDocumentInput(input,async tool=>{
    assert.equal(tool,"pdfinfo");
    return "Pages: 5\nEncrypted: yes (print:no)\n";
  }),/보호된 PDF/);
  const executed=[];
  const result=await localDocumentInput(input,async(tool,args)=>{
    executed.push([tool,args]);
    if(tool==="pdfinfo")return "Pages: 5\nEncrypted: no\n";
    if(args[0]==="--list-langs")return "List of available languages (2):\neng\nkor\n";
    if(tool==="tesseract")return args[0].endsWith("scan-2.png")?"검토 값":"두 번째 위치";
    return "";
  });
  assert.deepEqual(result.sources.map(source=>[source.place,result.text.slice(source.start,source.start+source.length)]),
    [["쪽 2","검토 값"],["쪽 3","두 번째 위치"]]);
  assert.equal(executed.filter(([tool])=>tool==="pdftoppm").length,2);
});
test("offline Word install uses approved local binary package arguments",()=>{
  const local=wordInstallArgs({wheels:"/chosen/wheels"});
  for(const flag of ["--no-index","--no-cache-dir","--no-deps","--only-binary=:all:","--find-links"])
    assert.ok(local.includes(flag));
  assert.ok(local.includes("/chosen/wheels"));
  assert.ok(local.includes("docxtpl==0.20.2"));
  assert.doesNotMatch(local.join(" "),/https?:/);
  assert.match(wordInstallArgs({network:true}).join(" "),/https:\/\/pypi.org/);
});
