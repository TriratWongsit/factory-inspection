import fs from "node:fs";
import crypto from "node:crypto";
import XLSX from "xlsx";
const file = "../MA-02/MA-07 Robot ป้อนกล่อง.xls",
  bytes = fs.readFileSync(file),
  workbook = XLSX.read(bytes, { type: "buffer", cellStyles: true }),
  cfb = XLSX.CFB.read(bytes, { type: "buffer" }),
  b = Buffer.from(
    cfb.FileIndex.find((f) => /^(Workbook|Book)$/.test(f.name)).content,
  ),
  fonts = {},
  xfs = [],
  sheets = [];
let fontIndex = 0;
for (let p = 0; p + 4 <= b.length;) {
  const id = b.readUInt16LE(p),
    len = b.readUInt16LE(p + 2),
    v = b.subarray(p + 4, p + 4 + len);
  if (id === 0x31 && len >= 16) {
    if (fontIndex === 4) fontIndex++;
    const count = v[14],
      wide = Boolean(v[15] & 1);
    fonts[fontIndex++] = {
      family: v
        .subarray(16, 16 + count * (wide ? 2 : 1))
        .toString(wide ? "utf16le" : "latin1"),
      sizePt: v.readUInt16LE(0) / 20,
      bold: v.readUInt16LE(6) >= 700,
      italic: Boolean(v.readUInt16LE(2) & 2),
      colorIndex: v.readUInt16LE(4),
    };
  }
  if (id === 0xe0 && len >= 10)
    xfs.push({
      fontIndex: v.readUInt16LE(0),
      horizontal: [
        "general",
        "left",
        "center",
        "right",
        "fill",
        "justify",
        "centerContinuous",
        "distributed",
      ][v[6] & 7],
      vertical: ["top", "center", "bottom", "justify", "distributed"][
        (v[6] >> 4) & 7
      ],
      wrapText: Boolean(v[6] & 8),
      shrinkToFit: Boolean(v[8] & 16),
    });
  if (id === 0x85 && len >= 8) sheets.push(v.readUInt32LE(0));
  p += 4 + len;
}
const index = workbook.SheetNames.indexOf("Robot ป้อนกล่อง"),
  sheet = workbook.Sheets[workbook.SheetNames[index]],
  cells = [];
for (let p = sheets[index]; p + 4 <= b.length;) {
  const id = b.readUInt16LE(p),
    len = b.readUInt16LE(p + 2),
    v = b.subarray(p + 4, p + 4 + len);
  if (id === 0x0a) break;
  if (id === 0xbd && len >= 12) {
    for (
      let at = 4, col = v.readUInt16LE(2);
      at + 6 <= len - 2;
      at += 6, col++
    ) {
      const cell = XLSX.utils.encode_cell({ r: v.readUInt16LE(0), c: col }),
        style = xfs[v.readUInt16LE(at)];
      if (sheet[cell]?.v !== undefined)
        cells.push({
          cell,
          value: sheet[cell].v,
          font: fonts[style.fontIndex],
          alignment: style,
        });
    }
  }
  if ([0xfd, 0x203, 0x27e, 0x6, 0x204].includes(id) && len >= 6) {
    const cell = XLSX.utils.encode_cell({
        r: v.readUInt16LE(0),
        c: v.readUInt16LE(2),
      }),
      style = xfs[v.readUInt16LE(4)];
    if (sheet[cell]?.v !== undefined)
      cells.push({
        cell,
        value: sheet[cell].v,
        font: fonts[style.fontIndex],
        alignment: style,
      });
  }
  p += 4 + len;
}
fs.writeFileSync(
  "docs/pdf-typography-source.json",
  JSON.stringify(
    {
      source: file,
      sourceHash: crypto.createHash("sha256").update(bytes).digest("hex"),
      sheet: workbook.SheetNames[index],
      fonts,
      headerTargetPt: 14,
      recordsTargetPt: 12,
      cells,
    },
    null,
    2,
  ) + "\n",
);
console.log(
  JSON.stringify(
    cells.filter((c) =>
      ["A1", "B3", "B8", "C8", "D8", "D20", "A27"].includes(c.cell),
    ),
    null,
    2,
  ),
);
