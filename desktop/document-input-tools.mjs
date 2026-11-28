import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

const maxBytes=12*1024*1024;
function run(tool,args) {
  return new Promise((resolve,reject)=>execFile(tool,args,{
    windowsHide:true,timeout:20000,maxBuffer:1024*1024,
    env:{...process.env,LC_ALL:"C"},
  },(error,stdout)=>{
    if(!error) return resolve(stdout);
    if(error.code==="ENOENT") return reject(Error(tool+" 실행 파일을 이 기기의 PATH에서 찾을 수 없습니다."));
    reject(Error(tool+"에서 문서를 읽지 못했습니다. 원본 형식, 보호 설정과 페이지 범위를 확인하세요."));
  }));
}
export async function localDocumentInput(request, execute=run) {
  const {name,bytes,mode,first=1,last=first,language="eng"}=request || {};
  const ext=typeof name==="string" ? path.extname(name).toLowerCase() : "";
  if(!(bytes instanceof Uint8Array) || bytes.byteLength>maxBytes || !bytes.byteLength ||
    ![".pdf",".png",".jpg",".jpeg",".webp",".tif",".tiff"].includes(ext) ||
    !["pages","ocr"].includes(mode) || (mode==="pages" && ext!==".pdf") ||
    !Number.isSafeInteger(first) || !Number.isSafeInteger(last) || first<1 || last<first || last-first>=12 ||
    (ext!==".pdf" && (first!==1 || last!==1)) || typeof language!=="string" ||
    !/^[a-z]{3}(?:_[a-zA-Z]{2,12})?(?:\+[a-z]{3}(?:_[a-zA-Z]{2,12})?)?$/.test(language))
    throw Error("12MB 이하 PDF 또는 이미지와 최대 12쪽의 범위를 선택하세요.");
  const folder=await mkdtemp(path.join(tmpdir(),"xdocs-document-"));
  try {
    const source=path.join(folder,"input"+ext);
    await writeFile(source,bytes,{mode:0o600});
    const pdf=ext===".pdf";
    if(pdf) {
      const info=await execute("pdfinfo",[source]);
      const pages=Number(/^Pages:\s+(\d+)/m.exec(info)?.[1]);
      if(!/^Encrypted:\s+no(?:\s|$)/m.test(info)) throw Error("보호된 PDF입니다. 권한이 있는 PDF 앱에서 원본을 여세요.");
      if(!Number.isSafeInteger(pages) || last>pages) throw Error("PDF 페이지 범위가 문서의 "+(pages || 0)+"쪽을 넘습니다.");
    }
    const title=path.basename(name,ext).replace(/[<>:"/\\|?*\r\n]/g,"-").slice(0,120) || "문서";
    if(mode==="pages") {
      await execute("pdfseparate",["-f",String(first),"-l",String(last),source,path.join(folder,"page-%d.pdf")]);
      const pages=Array.from({length:last-first+1},(_,i)=>path.join(folder,"page-"+(i+first)+".pdf"));
      const output=pages.length===1 ? pages[0] : path.join(folder,"range.pdf");
      if(pages.length>1) await execute("pdfunite",[...pages,output]);
      if((await stat(output)).size>maxBytes)throw Error("선택한 PDF 페이지 파일이 12MB를 넘습니다.");
      return {kind:"pdf",name:title+"-"+first+(last!==first?"-"+last:"")+"쪽.pdf",bytes:new Uint8Array(await readFile(output))};
    }
    const installed=(await execute("tesseract",["--list-langs"])).split(/\r?\n/).map(line=>line.trim());
    if(!language.split("+").every(code=>installed.includes(code)))throw Error("선택한 Tesseract 언어 데이터가 이 기기에 설치되어 있는지 확인하세요.");
    const parts=[];
    let length=0;
    for(let page=first;page<=last;page++) {
      const root=path.join(folder,"scan-"+page);
      if(pdf) await execute("pdftoppm",["-f",String(page),"-l",String(page),"-singlefile","-scale-to","2200","-png",source,root]);
      const text=(await execute("tesseract",[pdf?root+".png":source,"stdout","-l",language,"--psm","3"])).trim();
      length+=text.length;
      if(length>250000) throw Error("OCR 텍스트가 너무 깁니다. 더 짧은 범위를 선택하세요.");
      if(text)parts.push({place:pdf?"쪽 "+page:"이미지",text});
    }
    if(!parts.length) throw Error("선택한 영역에서 텍스트를 인식하지 못했습니다.");
    let text="";
    const sources=parts.map(part=>{
      const start=text.length;
      text+=part.text+"\n\n";
      return {place:part.place,start,length:part.text.length};
    });
    return {kind:"text",name:title+"-OCR.txt",text:text.trimEnd(),sources};
  } finally {
    await rm(folder,{recursive:true,force:true});
  }
}
