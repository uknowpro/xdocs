import { useLayoutEffect, useRef, useState, type CSSProperties } from "react";

export function usePanelWidth(key: string, property: string) {
  const [width, setWidth] = useState(() => {
    const saved = Number(localStorage.getItem(key));
    return Number.isFinite(saved) && saved > 0 ? saved : undefined;
  });
  const style = width ? { [property]: width + "px" } as CSSProperties : undefined;
  return { style, width, resize(value: number, persist: boolean) {
    setWidth(value);
    if (persist) localStorage.setItem(key, String(value));
  } };
}

export function PanelResize({ label, edge, min, max, width, resize }: {
  label: string; edge: "left" | "right"; min: number; max: number; width?: number;
  resize: (value: number, persist: boolean) => void;
}) {
  const drag = useRef<{ x: number; start: number; current: number } | undefined>(undefined);
  const grip = useRef<HTMLDivElement>(null);
  const [actual, setActual] = useState(width ?? min);
  const clamp = (value: number) => Math.round(Math.max(min, Math.min(max, value)));
  const direction = edge === "right" ? 1 : -1;
  const measured = (element: HTMLElement) => element.parentElement?.getBoundingClientRect().width || min;
  useLayoutEffect(() => {
    const parent = grip.current?.parentElement;
    if (!parent) return;
    const update = () => setActual(parent.getBoundingClientRect().width);
    const observer = new ResizeObserver(update);
    observer.observe(parent);
    update();
    return () => observer.disconnect();
  }, []);
  const finish = () => {
    if (!drag.current) return;
    resize(drag.current.current, true);
    drag.current = undefined;
  };
  return <div ref={grip} className="panel-resize" data-edge={edge} role="separator" tabIndex={0} aria-orientation="vertical"
    aria-label={label} aria-valuemin={min} aria-valuemax={max} aria-valuenow={clamp(actual)}
    onPointerDown={event => {
      if (event.button !== 0) return;
      const start = measured(event.currentTarget);
      drag.current = { x: event.clientX, start, current: start };
      event.currentTarget.setPointerCapture(event.pointerId);
    }} onPointerMove={event => {
      if (!drag.current || !event.currentTarget.hasPointerCapture(event.pointerId)) return;
      const next = clamp(drag.current.start + (event.clientX - drag.current.x) * direction);
      drag.current.current = next;
      resize(next, false);
    }} onPointerUp={finish} onLostPointerCapture={finish}
    onKeyDown={event => {
      const current = measured(event.currentTarget);
      const step = event.shiftKey ? 32 : 8;
      const value = event.key === "Home" ? min : event.key === "End" ? max :
        event.key === "ArrowLeft" ? current - step * direction : event.key === "ArrowRight" ? current + step * direction : undefined;
      if (value === undefined) return;
      event.preventDefault();
      resize(clamp(value), true);
    }} />;
}
