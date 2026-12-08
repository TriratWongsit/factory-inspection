import { captureLayout } from "../src/lib/source-layout";
import { describe, it, expect, vi } from "vitest";
import fs from "node:fs";
import crypto from "node:crypto";
import { PDFDocument } from "pdf-lib";
import {
  buildPrintProfile,
  matchesRobot,
  profileLayout,
} from "../src/lib/print-profile";
import { draftProfilePdf, printProfilePreview } from "../src/lib/print-preview";
import {
  readWorkbook,
  parseSheet,
  defaultMapping,
  detectMetadata,
  templateIdentity,
} from "../src/lib/excel";
import { createAngsanaText } from "../src/lib/pdf-typography";
import reference from "../src/data/reference.json";
import type { TemplateVersion, Machine } from "../src/types";
const robot = reference.template as TemplateVersion;
function source(file: string) {
  const bytes = fs.readFileSync(file);
  return {
    bytes,
    book: readWorkbook(
      bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length),
    ),
  };
}
export function otherMachineSource() {
  const { bytes, book } = source("../MA-02/MA-07 Erector.xls"),
    sheet = book.SheetNames.find(
      (_, i) => !book.Workbook?.Sheets?.[i]?.Hidden,
    )!,
    meta = detectMetadata(book.Sheets[sheet]);
  const t: TemplateVersion = {
    ...robot,
    id: "",
    machineId: meta.assetCode,
    formCode: meta.formCode,
    sheetName: sheet,
    sourceFile: "MA-07 Erector.xls",
    sourceHash: crypto.createHash("sha256").update(bytes).digest("hex"),
    company: meta.company,
    items: parseSheet(book.Sheets[sheet], defaultMapping),
    printProfile: "unverified",
  };
  t.id = templateIdentity(t);
  const machine: Machine = {
    id: t.machineId,
    assetCode: t.machineId,
    name: meta.name || "Erector",
    department: "บรรจุ",
    active: true,
    templateVersionId: t.id,
  };
  return { t, machine, layout: captureLayout(book, sheet) };
}
describe("single Excel import and saved print layout", () => {
  it("captures Robot workbook geometry, source styles and signature candidates in the first upload", () => {
    const { book } = source("docs/legacy/templates/robot-original.xls"),
      l = captureLayout(book, robot.sheetName),
      p = buildPrintProfile(robot, reference.machine, l);
    expect(p.status).toBe("Ready");
    expect(p.renderer).toBe("robot-ma07");
    expect(l.sheets).toHaveLength(4);
    expect(l.sheets.filter((s) => s.hidden)).toHaveLength(3);
    expect(l.merges.length).toBeGreaterThan(30);
    expect(l.rows[7].height).toBe(39);
    expect(l.columns[1].width).toBeGreaterThan(l.columns[0].width);
    expect(l.pageSetup.paperSize).toBe(5);
    expect(l.styles.some((s) => s.font === "Angsana New")).toBe(true);
    expect(l.styles.some((s) => s.borders.some(Boolean))).toBe(true);
    expect(l.cells.find((c) => c.address === "C8")?.text).toBe(
      robot.items[0].method,
    );
    expect(l.signatureCandidates.some((c) => c.role === "acknowledger")).toBe(
      true,
    );
    expect(profileLayout(JSON.parse(JSON.stringify(p))).cells).toEqual(l.cells);
    expect(profileLayout(p).mapping?.issues).toEqual([]);
  });
  it("automatically prepares the actual Erector source worksheet with its own mapping", () => {
    const { t, machine, layout } = otherMachineSource();
    const p = buildPrintProfile(t, machine, layout);
    expect(t.items).toHaveLength(13);
    expect(t.machineId).toBe("TD-1900000019-1");
    expect(p.status).toBe("Ready");
    expect(p.renderer).toBe("source-sheet");
    expect(layout.cells.some((c) => c.text.includes("Vaccum"))).toBe(true);
    expect(profileLayout(p).sheetName).toBe("Erector_2024");
    expect(matchesRobot(t, machine)).toBe(false);
  });
  it("captures the existing XLSX source styles, merged cells and page setup without reopening the file", () => {
    const { book } = source("docs/legacy/templates/robot-print-template.xlsx"),
      layout = captureLayout(book, robot.sheetName);
    expect(layout.rawStyles).toContain("<fonts");
    expect(layout.styles.some((style) => style.font === "Angsana New")).toBe(
      true,
    );
    expect(layout.styles.some((style) => style.borders.some(Boolean))).toBe(
      true,
    );
    expect(layout.merges.length).toBeGreaterThan(30);
    expect(layout.pageSetup.landscape).toBe(true);
  });
  it("does not mark a changed checklist or machine as ready just because the hash is familiar", () => {
    expect(
      buildPrintProfile(
        { ...robot, items: robot.items.slice(1) },
        reference.machine,
      ).status,
    ).toBe("Print Setup Required");
    expect(
      buildPrintProfile(robot, { ...reference.machine, name: "เปลี่ยนชื่อ" })
        .status,
    ).toBe("Print Setup Required");
  });
  it("creates a real Thai-font draft PDF from a saved profile, without an Excel file upload", async () => {
    const { t, machine, layout } = otherMachineSource();
    const saved = JSON.parse(
      JSON.stringify(buildPrintProfile(t, machine, layout)),
    );
    const fonts = await PDFDocument.load(
      fs.readFileSync("docs/legacy/templates/robot-print-template.pdf"),
    );
    const bytes = await draftProfilePdf(saved, (pdf) =>
      createAngsanaText(pdf, fonts),
    );
    const pdf = await PDFDocument.load(bytes);
    expect(pdf.getPageCount()).toBeGreaterThan(0);
    expect(pdf.getPageCount()).toBeLessThan(10);
    expect(pdf.getPage(0).getWidth()).toBe(1008);
    expect(pdf.getPage(0).getHeight()).toBe(612);
  });
  it("reuses the approved two-page Robot PDF in the unified preview", async () => {
    const p = buildPrintProfile(robot, reference.machine),
      bytes = fs.readFileSync("docs/legacy/templates/robot-print-template.pdf");
    vi.stubGlobal("fetch", async () => new Response(bytes));
    try {
      const pdf = await PDFDocument.load(await printProfilePreview(p, robot));
      expect(pdf.getPageCount()).toBe(2);
      for (const page of pdf.getPages())
        expect(page.getSize()).toEqual({ width: 1008, height: 612 });
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
