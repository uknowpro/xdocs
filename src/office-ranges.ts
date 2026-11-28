import {columnName,coordinates} from "./workspace-input";

export function inputRange(reference:string) {
  const segments=reference.split(":").map(item=>coordinates(item.replaceAll("$","").toUpperCase()));
  if(segments.length>2 || !segments[0] || (segments.length===2 && !segments[1])) return;
  const [left,top]=segments[0], [right,bottom]=segments[1] || segments[0];
  if(right<left || bottom<top || right>16384 || bottom>1048576) return;
  return {left,right,top,bottom};
}
export function explicitExcelCells(book:Document,sheet:Element,index:number,tableDocs:Document[]) {
  const named=new Map<string,string>();
  const elements=(parent:Document|Element,name:string)=>Array.from(parent.getElementsByTagNameNS("*",name));
  const sheetName=sheet.getAttribute("name") || "";
  function include(range:NonNullable<ReturnType<typeof inputRange>>, label:(column:number,row:number)=>string) {
    const {left,right,top,bottom}=range;
    if((right-left+1)*(bottom-top+1)>500) return;
    for(let row=top;row<=bottom && named.size<500;row++)
      for(let column=left;column<=right && named.size<500;column++) {
        const address=columnName(column)+row;
        if(!named.has(address))named.set(address,label(column,row));
      }
  }
  for(const item of elements(book,"definedName")) {
    const name=item.getAttribute("name") || "";
    const local=item.getAttribute("localSheetId");
    if(!name || name.startsWith("_xlnm.") || (local!==null && Number(local)!==index)) continue;
    const match=/^(?:'((?:[^']|'')+)'|([^!]+))!([A-Z$0-9:]+)$/i.exec(item.textContent?.trim() || "");
    if(!match || (match[1]?.replaceAll("''","'") || match[2])!==sheetName)continue;
    const range=inputRange(match[3]);
    if(range)include(range,(column,row)=>range.left===range.right && range.top===range.bottom?name:name+" · "+columnName(column)+row);
  }
  for(const doc of tableDocs) {
    const table=doc.documentElement;
    if(table.localName!=="table")continue;
    const range=inputRange(table.getAttribute("ref") || "");
    const columns=elements(table,"tableColumn");
    if(!range || columns.length!==range.right-range.left+1)continue;
    const headers=table.getAttribute("headerRowCount")==="0" ? 0 : 1;
    const totals=table.getAttribute("totalsRowCount")==="1" ? 1 : 0;
    const top=range.top+headers,bottom=range.bottom-totals;
    if(bottom<top)continue;
    include({...range,top,bottom},(column,row)=>(table.getAttribute("displayName") || "표")+" · "+
      (columns[column-range.left].getAttribute("name") || columnName(column))+" · "+(row-top+1)+"행");
  }
  return named;
}
