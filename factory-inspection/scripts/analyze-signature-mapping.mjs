import fs from "node:fs";
import crypto from "node:crypto";
import XLSX from "xlsx";
const file = "../MA-02/MA-07 Robot ป้อนกล่อง.xls",
  bytes = fs.readFileSync(file),
  hash = crypto.createHash("sha256").update(bytes).digest("hex"),
  reference = JSON.parse(fs.readFileSync("src/data/reference.json", "utf8")),
  w = XLSX.read(bytes, { type: "buffer", cellStyles: true }),
  sheet = w.Sheets[reference.template.sheetName];
if (hash !== reference.template.sourceHash)
  throw new Error(
    "Source workbook changed. Re-measure PDF bounds before generating mapping.",
  );
const roles = ["operator", "reviewer", "acknowledger"],
  rows = [
    [20, 21, 22],
    [41, 42, 43],
  ],
  tops = [
    [385.4, 400.5, 415.6],
    [298, 309.75, 321.5],
  ],
  heights = [
    [15.1, 15.1, 11.75],
    [11.75, 11.75, 11.75],
  ];
for (const group of rows)
  for (const [i, row] of group.entries()) {
    const label = String(sheet["D" + row]?.v ?? "");
    if (
      !label.includes(
        ["เจ้าหน้าที่", "ผู้รับผิดชอบงาน(", "ผู้รับผิดชอบงานส่วน"][i],
      )
    )
      throw new Error(`Signature label mismatch D${row}`);
    for (let col = 6; col < 37; col++)
      if (
        (sheet["!merges"] ?? []).some(
          (m) =>
            row - 1 >= m.s.r &&
            row - 1 <= m.e.r &&
            col >= m.s.c &&
            col <= m.e.c,
        )
      )
        throw new Error(
          `Daily cell unexpectedly merged: ${XLSX.utils.encode_cell({ r: row - 1, c: col })}`,
        );
  }
for (const row of [6, 33])
  for (let day = 1; day <= 31; day++) {
    if (sheet[XLSX.utils.encode_cell({ r: row - 1, c: day + 5 })]?.v !== day)
      throw new Error("Day header not aligned with G:AK");
  }
const mapping = {
  id: reference.template.id,
  templateVersionId: reference.template.id,
  sourceHash: hash,
  sheetName: reference.template.sheetName,
  version: 1,
  pageWidth: 1008,
  pageHeight: 612,
  firstDayX: 478.137,
  firstDayColumn: 7,
  dailyColumnWidth: 16.588,
  summaryOffsetX: 160,
  summaryWidth: 78,
  padding: 1.5,
  pages: rows.map((r, pageIndex) => ({
    pageIndex,
    roles: Object.fromEntries(
      roles.map((role, i) => [
        role,
        {
          row: r[i],
          top: tops[pageIndex][i],
          height: heights[pageIndex][i],
          summary: {
            x: 307,
            y: tops[pageIndex][i] + 1,
            width: 50,
            height: heights[pageIndex][i] - 2,
          },
        },
      ]),
    ),
  })),
};
fs.writeFileSync(
  "src/data/signature-mapping-reference.json",
  JSON.stringify(mapping, null, 2) + "\n",
);
const details = {
  sourceFile: file,
  sourceHash: hash,
  sheets: w.SheetNames,
  printArea: w.Workbook?.Names ?? [],
  pageSetupEvidence:
    "docs/workbook-analysis.json BIFF SETUP; docs/print-bbox.html PDF coordinates, Legal 1008x612, 2-page derivative",
  mapping,
  inspectedRows: [20, 21, 22, 23, 33, 41, 42, 43].map((row) => ({
    row,
    height: sheet["!rows"]?.[row - 1],
    cells: ["D", "E", "F", "G", "AK"].map((c) => ({
      cell: c + row,
      value: sheet[c + row]?.v ?? null,
    })),
    merges: (sheet["!merges"] ?? [])
      .filter((m) => row - 1 >= m.s.r && row - 1 <= m.e.r)
      .map(XLSX.utils.encode_range),
  })),
};
fs.writeFileSync(
  "docs/signature-mapping-analysis.json",
  JSON.stringify(details, null, 2) + "\n",
);
console.log(
  "Verified 6 role rows, 62 day headers, merged cells and source hash.",
);
