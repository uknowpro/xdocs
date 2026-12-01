const anchor=/^(.*)#(xdocs-block-[a-f0-9]{32})$/i;
export const blockMark="\u2060";
export const stripBlockMarkers=(text)=>text.replace(/\[\u2060\]\(#xdocs-block-[a-f0-9]{32}\)/g,"");
// The block editor escapes literal Markdown punctuation when it saves a heading.
export function noteHeading(body) {
  const heading = stripBlockMarkers(body.match(/^#[ \t]+([^\r\n]+)$/m)?.[1] || "").trim();
  if (!heading.includes("\\")) return heading;
  return heading.replace(/(?<!`)(`+)(?!`).*?(?<!`)\1(?!`)|\\([\\`*_\[\]~])/g,
    (match, _codeFence, escaped) => escaped ?? match);
}
export function noteLinkTarget(target) {
  const match=anchor.exec(target);
  return match ? {note:match[1],block:match[2].toLowerCase()} : {note:target};
}

export function wikiEvidence(body) {
  const hits=[];
  let fence,position=0;
  for(const [line,raw] of body.split("\n").entries()) {
    const bound=/^\s{0,3}(`{3,}|~{3,})/.exec(raw)?.[1];
    if(fence) {
      if(bound && bound[0]===fence[0] && bound.length>=fence.length)fence=undefined;
    } else if(bound) fence=bound;
    else if(!/^ {4}|^\t/.test(raw)) {
      const prose=raw.replace(/(`+)[^`]*?\1/g,match=>" ".repeat(match.length));
      for(const match of prose.matchAll(/(?<!\\)\[\[([^\]\n]+)\]\]/g)) {
        const [target,label]=match[1].split("|");
        if(!target.trim())continue;
        hits.push({target:target.trim(),label:label?.trim(),line:line+1,
          position:position+match.index,excerpt:raw.trim().slice(0,240)});
      }
    }
    position+=raw.length+1;
  }
  return hits;
}
export function linksIn(body) {
  return [...new Set(wikiEvidence(body).map(hit=>noteLinkTarget(hit.target).note))];
}
