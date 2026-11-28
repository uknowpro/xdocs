import { useEffect, useRef, useState, type ReactNode } from "react";

const narrowToolbar = "(max-width: 800px)";

export default function CompactActions({ label, children }: { label: string; children: ReactNode }) {
  const [narrow, setNarrow] = useState(() => matchMedia(narrowToolbar).matches);
  const [expanded, setExpanded] = useState(false);
  const summary = useRef<HTMLElement>(null);
  useEffect(() => {
    const viewport = matchMedia(narrowToolbar);
    const measure = () => setNarrow(viewport.matches);
    viewport.addEventListener("change", measure);
    return () => viewport.removeEventListener("change", measure);
  }, []);
  function close() {
    const trigger=summary.current;
    trigger?.focus({preventScroll:true});
    const menu=trigger?.closest("details");
    if(menu) menu.open=false;
    setExpanded(false);
  }
  return <details className="compact-actions" data-narrow={narrow} open={!narrow || expanded}
    onToggle={event => { if (narrow) setExpanded(event.currentTarget.open); }}
    onKeyDown={event => { if (narrow && event.currentTarget.open && event.key === "Escape") {
      event.preventDefault(); event.stopPropagation(); close();
    } }}>
    <summary ref={summary} hidden={!narrow}>{label}</summary>
    <div className="compact-actions-content" onClick={event => {
      if (narrow && (event.target as Element).closest("button")) close();
    }}>{children}</div>
  </details>;
}
