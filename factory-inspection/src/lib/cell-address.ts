// Printing needs coordinates, not the Excel parser bundle.
export function cellCoordinates(address: string) {
  const match = /^\$?([A-Z]+)\$?([1-9]\d*)$/i.exec(address);
  if (!match) throw Error("ตำแหน่งเซลล์ไม่ถูกต้อง: " + address);
  let column = 0;
  for (const c of match[1].toUpperCase())
    column = column * 26 + c.charCodeAt(0) - 64;
  return { r: Number(match[2]) - 1, c: column - 1 };
}
export function columnLabel(index: number) {
  let n = index + 1,
    label = "";
  while (n > 0) {
    label = String.fromCharCode(65 + ((n - 1) % 26)) + label;
    n = Math.floor((n - 1) / 26);
  }
  return label;
}
