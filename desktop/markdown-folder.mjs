import path from "node:path";
import { lstat, readFile, readdir, realpath } from "node:fs/promises";
import { marked } from "marked";
import { folderBody, parentHeader, withParent } from "../shared/page-parent.mjs";

const attachmentType = /\.(?:png|jpe?g|webp|gif|pdf|xlsx|xlsm|xlsb|xls|csv|tsv|txt)$/i;
const markdownType = /\.md$/i;
const pathInside = (root, file) => {
  const relative = path.relative(root, file);
  return relative && relative !== ".." && !path.isAbsolute(relative) && !relative.startsWith(".." + path.sep);
};

function inlineLinks(source) {
  const links = [];
  function find(raw, tokens, base) {
    let cursor = 0;
    for (const token of tokens || []) {
      const at = raw.indexOf(token.raw, cursor);
      if (at < 0) continue;
      cursor = at + token.raw.length;
      if ((token.type === "link" || token.type === "image") && token.raw.includes("](")) {
        links.push({ from:base+at, to:base+cursor, href:token.href, text:token.text, image:token.type === "image" });
      } else if (token.type !== "code" && token.type !== "codespan") {
        if (token.type === "list") find(token.raw, token.items, base + at);
        else if (token.type === "table") {
          const cells = [token.header, ...token.rows].flatMap(row => row.flatMap(cell => cell.tokens));
          find(token.raw, cells, base + at);
        } else find(token.raw, token.tokens, base + at);
      }
    }
  }
  find(source, marked.lexer(source), 0);
  return links;
}

export async function markdownFolderPreview(chosen) {
  const root = await realpath(chosen);
  const files = new Map();
  let total = 0;
  async function scan(directory, depth) {
    if (depth > 20) throw Error("가져올 폴더 깊이가 20단계를 넘습니다.");
    if (await realpath(directory) !== directory) throw Error("가져올 폴더 경로가 변경되었습니다.");
    const entries = (await readdir(directory, { withFileTypes:true })).sort((a,b) => a.name.localeCompare(b.name));
    for (const entry of entries) {
      if (entry.name.startsWith(".")) continue;
      const filename = path.join(directory, entry.name);
      if (entry.isDirectory()) await scan(filename, depth + 1);
      else if (entry.isFile() && markdownType.test(entry.name)) {
        const info = await lstat(filename);
        if (!info.isFile() || await realpath(filename) !== filename) continue;
        total += info.size;
        if (files.size >= 300 || total > 32_000_000 || info.size > 4_000_000) throw Error("Markdown 폴더의 페이지 수 또는 파일 크기 제한을 초과했습니다.");
        const source = (await readFile(filename, "utf8")).replaceAll("\r\n", "\n")
          .replace(/^<!-- xdocs:id=[a-f0-9-]{36} -->\n/i, "").replace(parentHeader, "");
        const title = (/^#\s+(.+)$/m.exec(source)?.[1] || path.parse(filename).name).trim().slice(0, 200);
        files.set(filename, { source, title, links: inlineLinks(source) });
      }
    }
  }
  await scan(root, 0);
  const missing = [], attachments = new Set(), duplicates = [], titles = new Set();
  for (const [filename, item] of files) {
    if (titles.has(item.title)) duplicates.push(item.title);
    titles.add(item.title);
    for (const link of item.links) {
      if (!link.href || /^(?:[#/\\]|[a-z][\w+.-]*:)/i.test(link.href)) continue;
      const [pathname] = link.href.split(/[?#]/);
      let target;
      try { target = path.resolve(path.dirname(filename), decodeURIComponent(pathname)); } catch { continue; }
      if (pathInside(root, target) && files.has(target) && !link.image) { link.target = target; continue; }
      if (pathInside(root, target) && attachmentType.test(target)) {
        const info = await lstat(target).catch(() => null);
        if (info?.isFile() && info.size <= 25*1024*1024 && await realpath(target) === target) {
          link.target = target;
          attachments.add(target);
          continue;
        }
      }
      if (missing.length < 100) missing.push(path.relative(root, filename) + " → " + link.href);
    }
  }
  return { root, files, attachments, report: { name:path.basename(root), pages:files.size, attachments:attachments.size,
    duplicates:[...new Set(duplicates)], missing }, folders:new Map(), created:new Map(), assetPaths:new Map(), completed:new Map() };
}

export async function importMarkdownFolder(plan, store) {
  async function openFolder(directory) {
    if (plan.folders.has(directory)) return plan.folders.get(directory);
    const name = path.basename(directory).slice(0, 200);
    const parent = directory === plan.root ? undefined : await openFolder(path.dirname(directory));
    const folder = await store.create(name, folderBody(parent, name));
    plan.folders.set(directory, folder.id);
    return folder.id;
  }
  for (const [file, item] of plan.files) {
    if (plan.created.has(file)) continue;
    const parent = await openFolder(path.dirname(file));
    plan.created.set(file, await store.create(item.title, withParent(parent, item.source)));
  }
  for (const file of plan.attachments) {
    if (plan.assetPaths.has(file)) continue;
    if (await realpath(file) !== file || !pathInside(plan.root, file)) throw Error("첨부파일 경로가 변경되었습니다.");
    plan.assetPaths.set(file, (await store.addAttachment(file)).path);
  }
  const cleanLabel = value => String(value).replace(/[\[\]|\r\n]+/g, " ").trim();
  for (const [file, item] of plan.files) {
    if (plan.completed.has(file)) continue;
    const created = plan.created.get(file);
    let body = item.source;
    for (const link of item.links.slice().reverse()) {
      const note = plan.created.get(link.target);
      const attachment = plan.assetPaths.get(link.target);
      const label = cleanLabel(link.text) || note?.title || "첨부파일";
      const content = note ? "[[" + note.id + "|" + label + "]]" : attachment ? `${link.image ? "!" : ""}[${label}](${attachment})` : undefined;
      if (content) body = body.slice(0, link.from) + content + body.slice(link.to);
    }
    const parent = plan.folders.get(path.dirname(file));
    const finalBody = withParent(parent, body);
    plan.completed.set(file, finalBody === created.body ? created : await store.save({ id:created.id, body:finalBody, revision:created.revision }));
  }
  return [...plan.completed.values()];
}
