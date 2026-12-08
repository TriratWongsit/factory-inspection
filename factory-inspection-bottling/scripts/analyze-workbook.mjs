import fs from "node:fs";
import crypto from "node:crypto";
import XLSX from "xlsx";
const file = process.argv[2] || "../MA-02/MA-07 Robot ป้อนกล่อง.xls";
const data = fs.readFileSync(file),
  wb = XLSX.read(data, { type: "buffer", cellStyles: true, bookFiles: true });
const analysis = {
  file,
  sha256: crypto.createHash("sha256").update(data).digest("hex"),
  names: wb.Workbook?.Names ?? [],
  sheets: wb.SheetNames.map((name, i) => ({
    name,
    hidden: wb.Workbook?.Sheets?.[i]?.Hidden ?? 0,
    range: wb.Sheets[name]["!ref"],
    merges: wb.Sheets[name]["!merges"],
    rows: wb.Sheets[name]["!rows"],
    columns: wb.Sheets[name]["!cols"],
    cells: Object.entries(wb.Sheets[name])
      .filter(([k]) => !k.startsWith("!"))
      .map(([cell, v]) => ({ cell, value: v.v, type: v.t })),
  })),
};
// Preserve BIFF printer settings directly, independent of the xlsx conversion.
const cfb = XLSX.CFB.read(data, { type: "buffer" }),
  stream = cfb.FileIndex.find((f) => /^(Workbook|Book)$/.test(f.name))?.content;
analysis.biff = [];
if (stream) {
  const b = Buffer.from(stream);
  for (let p = 0; p + 4 <= b.length;) {
    const id = b.readUInt16LE(p),
      len = b.readUInt16LE(p + 2),
      v = b.subarray(p + 4, p + 4 + len);
    if (id === 0xa1 && len >= 34)
      analysis.biff.push({
        record: "SETUP",
        offset: p,
        paperSize: v.readUInt16LE(0),
        scale: v.readUInt16LE(2),
        fitWidth: v.readUInt16LE(6),
        fitHeight: v.readUInt16LE(8),
        flags: v.readUInt16LE(10),
      });
    if ([0x1a, 0x1b].includes(id))
      analysis.biff.push({
        record: id === 0x1a ? "VERTICALPAGEBREAKS" : "HORIZONTALPAGEBREAKS",
        hex: v.toString("hex"),
      });
    p += 4 + len;
  }
}
fs.writeFileSync(
  "docs/workbook-analysis.json",
  JSON.stringify(analysis, null, 2),
);
console.log(
  analysis.sheets.map((s) => ({
    name: s.name,
    hidden: s.hidden,
    range: s.range,
    cells: s.cells.length,
  })),
  analysis.biff,
);
