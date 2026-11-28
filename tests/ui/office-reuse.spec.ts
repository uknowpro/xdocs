import {test,expect} from "@playwright/test";
import {zipSync,strToU8,unzipSync,strFromU8} from "fflate";
import ExcelJS from "exceljs";
import {fresh,pack} from "../../src/xcode-session";

test("a Word field mapping without placeholders can be reused and a protected source is rejected",async({page})=>{
  const session={id:"word",title:"문서 작성",path:"session.md",revision:"1",body:"# 문서 작성\n\n"+pack(fresh())};
  await page.addInitScript(note=>localStorage.setItem("xdocs.preview.v1",JSON.stringify({name:"내 워크스페이스",root:"미리보기",notes:[note]})),session);
  await page.goto("/");
  await page.getByRole("button",{name:"파일 첨부",exact:true}).click();
  await page.getByRole("button",{name:"Word·Excel 양식 채우기",exact:true}).click();
  const xml='<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>이름</w:t></w:r></w:p><w:p/></w:body></w:document>';
  const file=(name:string,protect=false)=>({name,mimeType:"application/octet-stream",buffer:Buffer.from(zipSync({
    "word/document.xml":strToU8(xml),
    ...(protect?{"word/settings.xml":strToU8('<w:settings xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:documentProtection w:edit="readOnly" w:enforcement="1"/></w:settings>')}:{}),
  }))});
  const panel=page.getByRole("region",{name:"Word·Excel 양식 채우기"});
  const picker=panel.getByLabel("원본 양식",{exact:true});
  await picker.setInputFiles(file("first.docx"));
  await panel.getByText("양식 구조 미리보기",{exact:true}).click();
  await expect(panel.getByText("본문 · 문단 1",{exact:true})).toBeVisible();
  await panel.getByText("재사용할 필드 매핑",{exact:true}).click();
  await panel.getByLabel("본문 · 문단 2 · 이름 매핑",{exact:true}).check();
  await panel.getByLabel("본문 · 문단 2 · 이름 필드 이름",{exact:true}).fill("성명");
  await panel.getByLabel("매핑 이름",{exact:true}).fill("인사 양식");
  await panel.getByRole("button",{name:"필드 매핑 저장",exact:true}).click();
  await panel.locator(".office-source-field").getByRole("textbox",{name:/성명/}).fill("한겨레");
  await panel.getByRole("button",{name:"저장 전 미리보기",exact:true}).click();
  await expect(panel.getByRole("region",{name:"작성본 미리보기"})).toContainText("한겨레");
  const downloading=page.waitForEvent("download");
  await panel.getByRole("button",{name:"작성본 사본 저장",exact:true}).click();
  const download=await downloading;
  const {readFile}=await import("node:fs/promises");
  const rendered=unzipSync(await readFile((await download.path())!));
  expect(strFromU8(rendered["word/document.xml"])).toContain("한겨레");

  await picker.setInputFiles(file("second.docx"));
  const map=panel.getByText("재사용할 필드 매핑",{exact:true});
  if(!await panel.getByLabel("저장된 필드 매핑").isVisible())await map.click();
  await panel.getByLabel("저장된 필드 매핑").selectOption("인사 양식");
  await panel.getByRole("button",{name:"선택한 매핑 적용",exact:true}).click();
  await expect(panel.locator(".office-source-field").getByRole("textbox",{name:/성명/})).toBeVisible();
  await picker.setInputFiles(file("protected.docx",true));
  await expect(panel.getByText(/편집 제한이 적용된 Word/)).toBeVisible();
});

test("Excel named cells and table columns reopen with formulas preserved",async({page})=>{
  const workbook=new ExcelJS.Workbook();
  const sheet=workbook.addWorksheet("신청서");
  sheet.addTable({name:"Requests",ref:"A4",columns:[{name:"대상"},{name:"담당자"}],rows:[["검토",null]]});
  sheet.getCell("C2").name="RequestId";
  sheet.getCell("E6").value={formula:"1+2",result:3};
  let buffer=new Uint8Array(await workbook.xlsx.writeBuffer());
  // ExcelJS may serialize a named blank cell without a backing XML value.
  const archive=unzipSync(buffer);
  const part="xl/worksheets/sheet1.xml";
  archive[part]=strToU8(strFromU8(archive[part]).replace(/<c\b(?=[^>]*\br="C2")[^>]*(?:\/>|>[\s\S]*?<\/c>)/,""));
  buffer=zipSync(archive);
  await page.goto("/");
  const result=await page.evaluate(async data=>{
    const {inspectForm}=await import("/src/office-form.ts");
    const form=await inspectForm(new File([new Uint8Array(data)],"request.xlsx"));
    const input={"신청서!C2":"A-907","신청서!B5":"최기록"};
    const output=form.render(input);
    return {fields:form.fields,layout:form.layout,verified:form.verify(output,input),output:[...output]};
  },[...buffer]);
  expect(result.fields).toEqual(expect.arrayContaining([expect.objectContaining({id:"신청서!C2",label:"RequestId"}),
    expect.objectContaining({id:"신청서!B5",label:"Requests · 담당자 · 1행"})]));
  expect(result.layout.some((item:{place:string})=>item.place.includes("Requests"))).toBeTruthy();
  expect(result.verified.issues).toEqual([]);
  expect(result.verified.formulaCount).toBe(1);
  const output=new ExcelJS.Workbook();
  await output.xlsx.load(Buffer.from(result.output));
  expect(output.getWorksheet("신청서")?.getCell("B5").value).toBe("최기록");
  expect(output.getWorksheet("신청서")?.getCell("C2").value).toBe("A-907");
  expect(output.getWorksheet("신청서")?.getCell("E6").formula).toBe("1+2");
});

test("repeated Word data shows row and column values before rendering",async({page})=>{
  await page.goto("/");
  await page.getByRole("button",{name:"새로 만들기",exact:true}).click();
  await page.getByRole("button",{name:"xcode 세션 만들기",exact:true}).click();
  await page.getByRole("button",{name:"파일 첨부",exact:true}).click();
  await page.getByRole("button",{name:"Word·Excel 양식 채우기",exact:true}).click();
  const panel=page.getByRole("region",{name:"Word·Excel 양식 채우기"});
  await panel.getByLabel("원본 양식",{exact:true}).setInputFiles({name:"loop.docx",mimeType:"application/octet-stream",
    buffer:Buffer.from(zipSync({"word/document.xml":strToU8('<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>{% for item in items %}</w:t></w:r></w:p><w:p><w:r><w:t>{{ item.name }}</w:t></w:r></w:p><w:p><w:r><w:t>{% endfor %}</w:t></w:r></w:p></w:body></w:document>')}))});
  await panel.getByLabel("반복 행·조건 데이터 (JSON)").fill(JSON.stringify({items:[{name:"정산",count:5},{name:"검토",count:3}]}));
  await panel.getByText("양식 구조 미리보기",{exact:true}).click();
  await expect(panel.getByRole("heading",{name:"items · 반복 2행"})).toBeVisible();
  await expect(panel.getByRole("row",{name:"정산 5"})).toBeVisible();
});
