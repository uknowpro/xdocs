import type { Note } from "./types";
import { linksIn,noteLinkTarget } from "../shared/note-links.mjs";
export {linksIn};
export function resolveLink(target: string, notes: Note[]): Note | undefined {
  target=noteLinkTarget(target).note;
  return (
    notes.find((n) => n.id === target) ||
    notes.find(
      (n) =>
        n.title === target ||
        n.path.replace(/\.md$/i, "").replaceAll("\\", "/") === target,
    )
  );
}
export function edgesFor(notes: Note[]) {
  const lookup = new Map<string, Note>();
  for (const n of notes) {
    lookup.set(n.id, n);
    if (!lookup.has(n.title)) lookup.set(n.title, n);
    lookup.set(n.path.replace(/\.md$/i, "").replaceAll("\\", "/"), n);
  }
  return notes.flatMap((n) =>
    (n.links || linksIn(n.body)).flatMap((target) => {
      const to = lookup.get(noteLinkTarget(target).note);
      return to && to.id !== n.id ? [{ source: n.id, target: to.id }] : [];
    }),
  );
}
