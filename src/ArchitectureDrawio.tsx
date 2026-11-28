import { useRef, useState } from "react";
import { Download, Upload } from "lucide-react";
import { drawioDocument, readDrawio } from "./architecture-drawio";
import type { DiagramGeometry } from "./architecture-drawio";
import type { ArchitectureModel } from "./ArchitectureDocument";

export default function ArchitectureDrawio({ model, free, readonly, onApply }: {
  model: ArchitectureModel; free:boolean; readonly:boolean;
  onApply: (positions: DiagramGeometry["positions"]) => boolean;
}) {
  const [pages, setPages] = useState<DiagramGeometry[]>([]);
  const [index, setIndex] = useState(0);
  const [message, setMessage] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const chosen = pages[index];
  function save() {
    const drawing = { ...model, presentation: { ...model.presentation, folded:[] } };
    const url = URL.createObjectURL(new Blob([drawioDocument(drawing,free)],{type:"application/xml;charset=utf-8"}));
    const link = document.createElement("a");
    link.href = url;
    link.download = "xinfra.drawio";
    link.click();
    setTimeout(() => URL.revokeObjectURL(url),1000);
  }
  async function load(file: File) {
    setPages([]);
    setMessage("");
    setIndex(0);
    try {
      if (file.size > 2 * 1024 * 1024) throw Error("도면 파일 크기가 2 MiB를 넘습니다.");
      setPages(readDrawio(await file.text(),model));
    } catch (error) { setMessage(String(error)); }
  }
  return <details className="compact-actions diagram-views">
    <summary>draw.io</summary>
    <div className="diagram-view-menu">
      <div className="diagram-view-commands">
        <button onClick={save}><Download size={13} />도면 내보내기</button>
        {!readonly && <button onClick={() => input.current?.click()}><Upload size={13} />배치 가져오기</button>}
      </div>
      {!readonly && <input ref={input} type="file" accept=".drawio,.xml" hidden onChange={event => {
        const file = event.currentTarget.files?.[0];
        event.currentTarget.value = "";
        if (file) void load(file);
      }} aria-label="draw.io 도면 파일" />}
      {chosen && <>
        <label>가져올 도면<select value={index} onChange={event=>setIndex(Number(event.target.value))}>
          {pages.map((page,i) => <option key={i} value={i}>{page.name}</option>)}
        </select></label>
        <small role="status">주소가 일치한 배치 {chosen.positions.size}개 · 미연결 도형 {chosen.ignored}개 · 잠긴 리소스 {chosen.locked}개</small>
        <small>현재 캔버스의 Terraform 주소와 유형으로 대응시킵니다. 적용하면 자유 배치 보기가 열립니다.</small>
        <button onClick={() => { if (onApply(chosen.positions)) { setPages([]); setMessage("자유 배치를 갱신했습니다."); } }} disabled={!chosen.positions.size}>일치한 배치 적용</button>
      </>}
      {message && <small role="status">{message}</small>}
    </div>
  </details>;
}
