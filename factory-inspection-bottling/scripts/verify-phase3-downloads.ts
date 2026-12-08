import fs from "node:fs";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import ExcelJS from "exceljs";
import { PDFDocument } from "pdf-lib";
import { originalFixture } from "../tests/original-form-fixture";
import { profileLayout } from "../src/lib/print-profile";
import { columnLabel } from "../src/lib/cell-address";
import { localDate } from "../src/lib/workflow";
const dir = "docs/qa/phase3/browser/";
const report = [];
for (const [file, label, original] of [
  ["MA-07 Erector.xls", "erector-xls", "../MA-02/MA-07 Erector.xls"],
  ["MA-07 Palletizer.XLS", "palletizer-xlsx", "work/phase2-palletizer.xlsx"],
]) {
  const f = await originalFixture(file),
    l = profileLayout(f.profile);
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.readFile(`${dir}${label}.xlsx`);
  assert.deepEqual(
    wb.worksheets.map((s) => s.name),
    [f.template.sheetName],
  );
  const sheet = wb.worksheets[0];
  const day = Number(localDate().slice(8));
  for (const item of f.template.items) {
    assert.equal(
      sheet.getCell(f.template.mapping.title + item.sourceRow).text.trim(),
      item.title,
    );
    assert.equal(
      Number(sheet.getCell(f.template.mapping.minutes + item.sourceRow).value),
      item.minutes,
    );
    for (let d = 1; d <= 31; d++)
      assert.equal(
        sheet.getCell(
          columnLabel(l.mapping!.firstDayColumn + d - 2) + item.sourceRow,
        ).text,
        d === day ? (item.order === 1 ? "X" : "/") : "",
      );
  }
  assert.equal(sheet.getImages().length, 12);
  const pdf = await PDFDocument.load(fs.readFileSync(`${dir}${label}.pdf`));
  assert.equal(pdf.getPageCount(), 2);
  assert.deepEqual(
    pdf.getPages().map((p) => [p.getWidth(), p.getHeight()]),
    [
      [1008, 612],
      [1008, 612],
    ],
  );
  const extension = label.endsWith("xls") ? "xls" : "xlsx";
  const digest = (path: string) =>
    createHash("sha256").update(fs.readFileSync(path)).digest("hex");
  assert.equal(
    digest(`${dir}${label}-original.${extension}`),
    digest(original),
  );
  report.push({
    label,
    machine: f.machine.id,
    items: f.template.items.length,
    sheets: wb.worksheets.map((s) => s.name),
    dailyCells: "only / or X on signed day; remaining days blank",
    sourceStandardMinutesPreserved: true,
    signatureImages: 12,
    pages: 2,
    pageSize: [1008, 612],
    originalDownloadSha256: digest(original),
    synthetic: true,
  });
}
fs.writeFileSync(
  "docs/qa/phase3/download-verification.json",
  JSON.stringify(report, null, 2),
);
console.log(JSON.stringify(report, null, 2));
