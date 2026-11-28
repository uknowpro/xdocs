export function sheetRowOffsets(rows: string[][], order: number[]) {
  const offsets = [0];
  for (const row of order) {
    const height = rows[row]?.some(cell => cell.includes("\n")) ? 53 : 33;
    offsets.push(offsets[offsets.length - 1] + height);
  }
  return offsets;
}

export function sheetRowAt(offsets: number[], pixel: number) {
  let low = 0;
  let high = Math.max(0, offsets.length - 2);
  while (low < high) {
    const middle = Math.ceil((low + high) / 2);
    if (offsets[middle] <= pixel) low = middle;
    else high = middle - 1;
  }
  return low;
}
