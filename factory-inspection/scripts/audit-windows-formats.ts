import fs from "node:fs";
import path from "node:path";
import ExcelJS from "exceljs";
import * as XLSX from "xlsx";
import {
  readWorkbook,
  detectMetadata,
  defaultMapping,
  hashBytes,
} from "../src/lib/excel";
import { captureLayout } from "../src/lib/source-layout";
import { prepareOriginalTemplate } from "../src/lib/unified-template";
import { originalExcel } from "../src/lib/original-form";
import { signedFixture } from "../tests/signature-fixture";
import { publicFetch } from "../tests/original-form-fixture";
import type { Inspection } from "../src/types";

const root = "../MA-02",
  out = "work/qa/windows-audit";
const files = fs
  .readdirSync(root)
  .filter((n) => /^MA-07 .*\.xls$/i.test(n))
  .sort();
const all = [];
globalThis.fetch = publicFetch;
for (const file of files) {
  const entry: Record<string, unknown> = { file };
  try {
    const bytes = Uint8Array.from(
      fs.readFileSync(path.join(root, file)),
    ).buffer;
    const book = readWorkbook(bytes);
    const visible = book.SheetNames.filter(
      (_, i) => !book.Workbook?.Sheets?.[i]?.Hidden,
    );
    const candidates = visible.filter((n) =>
      Object.entries(book.Sheets[n]).some(
        ([a, c]) =>
          !a.startsWith("!") && /รายการตรวจเช็ค/.test(String(c.v || "")),
      ),
    );
    entry.visibleSheets = visible;
    entry.candidateSheets = candidates;
    if (candidates.length !== 1)
      throw Error(`พบชีตแบบฟอร์มที่มองเห็น ${candidates.length} ชีต`);
    const sheetName = candidates[0],
      sheet = book.Sheets[sheetName],
      metadata = detectMetadata(sheet),
      layout = captureLayout(book, sheetName);
    entry.sheet = sheetName;
    entry.asset = metadata.assetCode;
    entry.sha = await hashBytes(bytes);
    entry.fonts = [
      ...new Set(
        layout.cells
          .filter((c) => c.text)
          .map((c) => layout.styles[c.style]?.font)
          .filter(Boolean),
      ),
    ];
    const tight = layout.cells.flatMap((cell) => {
      if (!cell.text.includes("\n")) return [];
      const pos = XLSX.utils.decode_cell(cell.address),
        style = layout.styles[cell.style],
        row = layout.rows[pos.r];
      if (
        !style ||
        !row ||
        !/angsana/i.test(style.font) ||
        row.height > 36 ||
        style.size < 10
      )
        return [];
      return [
        {
          address: cell.address,
          height: row.height,
          font: style.font,
          size: style.size,
          lines: cell.text.split("\n").length,
        },
      ];
    });
    entry.multilineComparableToCloser = tight;
    entry.pageBreaks = layout.pageSetup.breaks;
    entry.sourceRow8 = layout.rows[7]?.height;
    if (!metadata.assetCode)
      throw Error("ไม่พบรหัสทรัพย์สินในชีต ต้องตรวจ Mapping ก่อนนำเข้า");
    const result = prepareOriginalTemplate(
      book,
      sheetName,
      { ...metadata, version: "1" },
      { ...defaultMapping, endRow: 200 },
      bytes,
      entry.sha as string,
      file,
    );
    entry.itemCount = result.template.items.length;
    entry.profile = result.profile.status;
    const mapped = JSON.parse(result.profile.layoutJson);
    entry.mappingIssues = mapped.mapping?.issues || [];
    if (result.profile.status !== "Ready")
      throw Error(
        "ระบบระบุว่ารูปแบบยังไม่พร้อมส่งออก: " +
          (mapped.mapping?.issues || []).join("; "),
      );
    const d = {
      id: "qa-audit-" + result.machine.id,
      machineId: result.machine.id,
      machineName: result.machine.name,
      assetCode: result.machine.assetCode,
      templateVersionId: result.template.id,
      date: "2026-11-03",
      ownerUid: "qa-operator",
      ownerName: "QA",
      status: "Draft",
      revision: 0,
      results: result.template.items.map((item, index) => ({
        itemId: item.id,
        value: index === 0 ? "X" : "/",
        note: index === 0 ? "QA only" : "",
      })),
    } as Inspection;
    const signed = signedFixture(d);
    {
      const output = await originalExcel(
        [signed.inspection],
        result.template,
        "2026-11",
        {
          profile: result.profile,
          originalBytes: new Uint8Array(bytes),
          byInspection: { [d.id]: signed.byRole },
        },
      );
      const wb = new ExcelJS.Workbook();
      await wb.xlsx.load(output as never);
      const outsheet = wb.worksheets[0];
      const name = file.replace(/\.xls$/i, "") + "-synthetic.xlsx";
      fs.writeFileSync(path.join(out, name), Buffer.from(output));
      entry.output = name;
      entry.outputSheets = wb.worksheets.length;
      entry.imageCount = outsheet.getImages().length;
      entry.resultCell =
        String.fromCharCode(64 + mapped.mapping.firstDayColumn + 2) +
        result.template.items[0].sourceRow;
      entry.resultValue = outsheet.getCell(entry.resultCell as string).text;
      entry.outputRow8 = outsheet.getRow(8).height;
      if (result.profile.renderer !== "robot-ma07") {
        entry.rowHeightDifferences = layout.rows
          .filter(
            (r) =>
              Math.abs((outsheet.getRow(r.index + 1).height || 0) - r.height) >
              0.05,
          )
          .map((r) => r.index + 1);
        entry.columnWidthDifferences = layout.columns
          .filter(
            (c) =>
              c.excelWidth &&
              Math.abs(
                (outsheet.getColumn(c.index + 1).width || 0) - c.excelWidth,
              ) > 0.01,
          )
          .map((c) => c.index + 1);
        entry.fontDifferences = layout.cells
          .filter(
            (c) =>
              c.text &&
              layout.styles[c.style] &&
              (() => {
                const actual = outsheet.getCell(c.address).font;
                const expected = layout.styles[c.style];
                return (
                  actual.name !== expected.font || actual.size !== expected.size
                );
              })(),
          )
          .map((c) => c.address);
      }
      entry.exportResult = "สร้างไฟล์จำลองสำเร็จ";
    }
  } catch (e) {
    entry.error = (e as Error).message;
  }
  all.push(entry);
  console.log(
    file,
    "|",
    entry.sheet || "-",
    "|",
    entry.error || entry.exportResult,
    "| multiline:",
    Array.isArray(entry.multilineComparableToCloser)
      ? entry.multilineComparableToCloser.length
      : "-",
  );
}
fs.writeFileSync(path.join(out, "results.json"), JSON.stringify(all, null, 2));
