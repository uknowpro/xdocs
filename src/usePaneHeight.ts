import { useLayoutEffect, type RefObject } from "react";

// Reserve room for controls before the pane and the footer immediately below it.
export function usePaneHeight(ref: RefObject<HTMLElement | null>, {
  minimum = 180, gutter = 12, property = "--remaining-height", layout = "", reserveNext = true,
}: { minimum?: number; gutter?: number; property?: string; layout?: string; reserveNext?: boolean } = {}) {
  useLayoutEffect(() => {
    const pane = ref.current;
    const main = pane?.closest("main");
    if (!pane || !main) return;
    const footer = reserveNext ? pane.nextElementSibling : null;
    function measure() {
      if (!main || !pane) return;
      const top = pane.getBoundingClientRect().top + main.scrollTop;
      const reserve = footer && footer.getClientRects().length
        ? footer.getBoundingClientRect().height +
          parseFloat(getComputedStyle(footer).marginTop || "0")
        : 0;
      const height = Math.floor(
        main.getBoundingClientRect().bottom - top - reserve - gutter,
      );
      pane.style.setProperty(
        property,
        Math.max(minimum, height) + "px",
      );
    }
    const observer = new ResizeObserver(measure);
    function observe() {
      observer.disconnect();
      observer.observe(main!);
      if (footer) observer.observe(footer);
      for (
        let el: Element | null = pane!;
        el && el !== main;
        el = el.parentElement
      )
        for (
          let prev = el.previousElementSibling;
          prev;
          prev = prev.previousElementSibling
        )
          observer.observe(prev);
      measure();
    }
    observe();
    const structure = new MutationObserver(observe);
    for (
      let el: Element | null = pane.parentElement;
      el && el !== main.parentElement;
      el = el.parentElement
    )
      structure.observe(el, { childList: true });
    return () => {
      observer.disconnect();
      structure.disconnect();
    };
  }, [ref, minimum, gutter, property, layout, reserveNext]);
}
