import {test,expect} from "@playwright/test";

test("a copied block link survives editing and graph evidence returns to its source",async({page,context})=>{
  const notes=[
    {id:"target",title:"대상 문서",path:"target.md",revision:"1",body:"# 대상 문서\n\n참조할 문단\n\n다른 문단"},
    {id:"source",title:"출발 문서",path:"source.md",revision:"1",body:"# 출발 문서\n\n링크 출처"},
  ];
  await page.addInitScript(data=>{
    if(!localStorage.getItem("xdocs.preview.v1"))localStorage.setItem("xdocs.preview.v1",JSON.stringify({name:"워크스페이스",root:"미리보기",notes:data}));
  },notes);
  await context.grantPermissions(["clipboard-read","clipboard-write"]);
  await page.goto("/");
  const tree=page.getByRole("navigation",{name:"보관함 페이지"});
  const button=(name:string)=>page.getByRole("button",{name,exact:true});
  await tree.getByRole("button",{name:"대상 문서",exact:true}).click();
  await button("편집하기").click();
  const editor=page.getByRole("textbox",{name:"블록 편집기"});
  await editor.getByText("참조할 문단",{exact:true}).click();
  await button("현재 블록 링크 복사").click();
  await expect(page.getByText("블록 링크를 복사했습니다.")).toBeVisible();
  const link=await page.evaluate(()=>navigator.clipboard.readText());
  expect(link).toMatch(/^\[\[target#xdocs-block-[a-f0-9]{32}\|참조할 문단\]\]$/);
  await editor.locator("p").filter({hasText:"참조할 문단"}).click();
  await page.keyboard.press("Home");
  await page.keyboard.insertText("수정된 ");
  await button("블록 정렬").click();
  await button("2번 블록 아래로").click();
  await tree.getByRole("button",{name:"출발 문서",exact:true}).click();
  if(!await page.getByRole("textbox",{name:"블록 편집기"}).count())await button("편집하기").click();
  await button("Markdown 원문").click();
  await page.getByRole("textbox",{name:"노트 본문"}).fill("# 출발 문서\n\n실제 근거 "+link);
  await expect(page.locator(".save-state")).toContainText("브라우저에 저장됨");
  await button("지식 그래프").click();
  await page.getByText("연결 근거 · 1개",{exact:true}).click();
  await expect(page.locator(".graph-evidence")).toContainText("실제 근거");
  await page.getByRole("button",{name:"원문 3행",exact:true}).click();
  const source=page.locator('.markdown a.wiki');
  await expect(source).toBeFocused();
  await source.click();
  const anchor=page.locator("[data-note-block]");
  await expect(anchor).toBeFocused();
  await expect(anchor.locator("..")).toContainText("수정된 참조할 문단");
});

test("an editor can see the effective reader permission of a shared page",async({page})=>{
  await page.addInitScript(()=>localStorage.setItem("xdocs.preview.v1",JSON.stringify({
    name:"조직 워크스페이스",root:"팀",kind:"server",role:"editor",
    notes:[{id:"restricted",title:"제한 문서",path:"restricted.md",revision:"1",body:"# 제한 문서\n\n검토",role:"reader"}]
  })));
  await page.goto("/");
  await page.getByRole("button",{name:"문서 권한",exact:true}).click();
  const dialog=page.getByRole("dialog",{name:"문서 권한"});
  await expect(dialog).toContainText("편집자");
  await expect(dialog).toContainText("열람자");
  await expect(dialog).toContainText("문서 읽기 전용 설정");
  await expect(dialog.getByRole("checkbox")).toHaveCount(0);
});
