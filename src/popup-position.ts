export function placePopup(popup: HTMLElement, x: number, y: number, above = y) {
  const margin = 6;
  const width = popup.offsetWidth;
  const height = popup.offsetHeight;
  const preferredTop = y + height + margin > innerHeight && above - height >= margin ? above - height : y;
  popup.style.left = Math.max(margin, Math.min(x, innerWidth - width - margin)) + "px";
  popup.style.top = Math.max(margin, Math.min(preferredTop, innerHeight - height - margin)) + "px";
}
