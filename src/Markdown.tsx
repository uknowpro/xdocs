import { translate } from "./locale";
import { selectedTableTSV } from "./tableClipboard";
import { toTSV } from "../shared/tabular.mjs";
import { api } from "./api";
import {
  canvasPreview,
  embedLine,
  isCanvas,
  escapeHTML,
} from "./canvasPreview";
import { useMemo, useState, useEffect, useRef } from "react";
import { Marked, Renderer } from "marked";
import DOMPurify from "dompurify";
import type { Note } from "./types";
import { blockMark,noteLinkTarget } from "../shared/note-links.mjs";
import { resolveLink } from "./model";
// Keep the read view independent of the block editor’s custom Markdown tokens.
const reader = new Marked();
const escape = (s: string) =>
  s.replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ]!,
  );
export default function Markdown({
  body,
  notes,
  onOpen,
  jump,
}: {
  body: string;
  notes: Note[];
  onOpen: (id: string, block?:string) => void;
  jump?:{block?:string;reference?:string;mention?:number};
}) {
  const container=useRef<HTMLDivElement>(null);
  const [loaded, setLoaded] = useState<Note[]>([]);
  useEffect(() => {
    let alive = true;
    const targets = new Set<Note>();
    for (const token of reader.lexer(body)) {
      if (token.type !== "paragraph") continue;
      const match = embedLine.exec(token.raw.trim());
      const n = match && resolveLink(match[1].split("|")[0].trim(), notes);
      if (n && n.unloaded && isCanvas(n)) targets.add(n);
    }
    if (targets.size && api.readNote)
      void Promise.all(
        [...targets].map((n) => api.readNote!(n.id).catch(() => null)),
      ).then((result) => {
        if (alive) setLoaded(result.filter((n): n is Note => !!n));
      });
    return () => {
      alive = false;
    };
  }, [body, notes]);
  const html = useMemo(() => {
    const renderer = new Renderer();
    const paragraph = renderer.paragraph.bind(renderer);
    renderer.paragraph = (token) => {
      const match = embedLine.exec(token.raw.trim());
      if (!match) return paragraph(token);
      const [target, label] = match[1].split("|");
      const n = resolveLink(target.trim(), notes);
      if (!n || !isCanvas(n))
        return (
          '<p class="muted">캔버스를 찾을 수 없습니다 · ' +
          escapeHTML(label || target) +
          "</p>"
        );
      return canvasPreview(
        (n.unloaded &&
          loaded.find((v) => v.id === n.id && v.revision === n.revision)) ||
          n,
        label || n.title,
      );
    };
    const originalTable = renderer.table.bind(renderer);
    renderer.table = (token) =>
      `<button class="text-button" data-copy-table="true">표 복사 (탭 구분)</button>${originalTable(token)}`;
    renderer.checkbox = ({ checked }) =>
      `<span class="task-mark" role="img" aria-label="${checked ? translate("완료") : translate("미완료")}">${checked ? "☑" : "☐"}</span>`;
    const originalLink=renderer.link.bind(renderer);
    renderer.link=token=>{
      if(token.text===blockMark && /^#xdocs-block-[a-f0-9]{32}$/.test(token.href))
        return '<span data-note-block="'+token.href.slice(1)+'" tabindex="-1" class="note-block-anchor"></span>';
      return originalLink(token);
    };
    renderer.text = ({ text }) =>
      text.replace(/\[\[([^\]\n]+)\]\]/g, (_match, value: string) => {
        const [target, label] = value.split("|");
        const {note:page,block}=noteLinkTarget(target.trim());
        const note = resolveLink(page, notes);
        return note
          ? `<a href="#note-${escape(note.id)}" class="wiki" data-wiki-target="${escape(target.trim())}"${block?` data-wiki-block="${block}"`:""}>${escape(label || note.title)}</a>`
          : `<span class="wiki unresolved" title="연결할 노트를 찾을 수 없습니다">${escape(label || target)}</span>`;
      });
    return DOMPurify.sanitize(
      reader.parse(body, { renderer, breaks: true }) as string,
      {
        FORBID_TAGS: [
          "img",
          "iframe",
          "object",
          "style",
          "script",
          "form",
          "input",
        ],
      },
    );
  }, [body, notes, loaded]);
  useEffect(()=>{
    if(!jump || !container.current) return;
    const frame=requestAnimationFrame(()=>{
      const node=jump.block?container.current?.querySelector<HTMLElement>('[data-note-block="'+CSS.escape(jump.block)+'"]'):
        jump.reference ? container.current?.querySelectorAll<HTMLElement>('[data-wiki-target="'+CSS.escape(jump.reference)+'"]')[jump.mention || 0] : null;
      if(!node)return;
      const paragraph=node.closest("p,h1,h2,h3,h4,h5,h6,li") || node;
      paragraph.scrollIntoView({block:"center"});node.focus({preventScroll:true});
    });
    return ()=>cancelAnimationFrame(frame);
  },[jump,html]);
  return (
    <div
      ref={container} className="markdown note-prose"
      onCopy={(e) => {
        const text = selectedTableTSV(e.currentTarget);
        if (text !== null) {
          e.preventDefault();
          e.clipboardData.setData("text/plain", text);
        }
      }}
      onClick={(e) => {
        const copy = (e.target as HTMLElement).closest("[data-copy-table]");
        if (copy) {
          const table = copy.nextElementSibling as HTMLTableElement;
          const text = toTSV(
            Array.from(table.rows).map((row) =>
              Array.from(row.cells).map((cell) => cell.innerText),
            ),
          );
          void navigator.clipboard
            .writeText(text)
            .then(() => {
              copy.textContent = translate("복사됨");
            })
            .catch(() => {
              copy.textContent = translate("표를 선택한 후 Ctrl/⌘ C로 복사해 주세요");
            });
          return;
        }
        const a = (e.target as HTMLElement).closest("a");
        if (!a) return;
        e.preventDefault();
        const href = a.getAttribute("href");
        if (href?.startsWith("#note-")) onOpen(href.slice(6),a.dataset.wikiBlock);
      }}
      dangerouslySetInnerHTML={{ __html: html }}
    />
  );
}
