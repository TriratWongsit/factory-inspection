import { afterEach, describe, expect, it, vi } from "vitest";
import ExcelJS from "exceljs";
import { PDFDocument } from "pdf-lib";
import {
  originalFixture,
  originalSources,
  publicFetch,
} from "./original-form-fixture";
import { originalExcel, sourceFormPdf } from "../src/lib/original-form";
import { profileLayout, buildPrintProfile } from "../src/lib/print-profile";
import { filledCells, sheetGeometry } from "../src/lib/document-mapping";
import {
  restoreTemplateArchive,
  templateArchive,
  MAX_TEMPLATE_BYTES,
} from "../src/lib/template-archive";
import { columnLabel } from "../src/lib/cell-address";
import { hashBytes } from "../src/lib/excel";
import { monthlyPdf } from "../src/lib/reports";
import { referenceSignatureMapping } from "../src/lib/signature-mapping";
import { matchesRobot } from "../src/lib/print-profile";
import { PDF_TEMPLATE_URL } from "../src/lib/pdf-typography";
import { printProfilePreview } from "../src/lib/print-preview";
afterEach(() => vi.unstubAllGlobals());
describe("one original form pipeline", () => {
  it.each(originalSources)(
    "preserves $file with $count own checklist rows and one filled worksheet",
    async ({ file, count }) => {
      vi.stubGlobal("fetch", publicFetch);
      const f = await originalFixture(file),
        t = f.template,
        l = profileLayout(f.profile);
      expect(t.items).toHaveLength(count);
      expect(f.profile.status).toBe("Ready");
      expect(l.mapping?.issues).toEqual([]);
      expect(await restoreTemplateArchive(l.archive!, f.chunks, t.id)).toEqual(
        new Uint8Array(f.raw),
      );
      const output = await originalExcel(
          [f.signed.inspection],
          t,
          "2026-11",
          f.context,
        ),
        wb = new ExcelJS.Workbook();
      await wb.xlsx.load(output as never);
      expect(wb.worksheets.map((s) => s.name)).toEqual([t.sheetName]);
      const s = wb.worksheets[0],
        col = l.mapping!.firstDayColumn;
      for (const item of t.items) {
        expect(s.getCell(t.mapping.title + item.sourceRow).text.trim()).toBe(
          item.title,
        );
        expect(s.getCell(columnLabel(col + 1) + item.sourceRow).value).toBe(
          item.order === 1 ? "X" : "/",
        );
        expect(s.getCell(columnLabel(col) + item.sourceRow).value || "").toBe(
          "",
        );
        expect(
          s.getCell(columnLabel(col + 2) + item.sourceRow).value || "",
        ).toBe("");
      }
      expect(s.getImages()).toHaveLength(12);
      expect(Object.keys(s.model.merges || []).length).toBeGreaterThan(25);
      const first = l.cells.find((c) => c.text && l.styles[c.style].fill)!;
      expect(
        (
          s.getCell(first.address).fill as ExcelJS.FillPattern
        ).fgColor?.argb?.toLowerCase(),
      ).toBe("ff" + l.styles[first.style].fill.slice(1).toLowerCase());
      const plan = filledCells(l, t, [f.signed.inspection], "2026-11");
      expect(
        [...plan.values()].some((v) => v.includes("ตรวจพบความผิดปกติ")),
      ).toBe(true);
    },
  );
  it.each(originalSources.slice(1))(
    "renders $file from its own geometry, including real snapshot placements",
    async ({ file }) => {
      vi.stubGlobal("fetch", publicFetch);
      const f = await originalFixture(file),
        l = profileLayout(f.profile),
        g = sheetGeometry(l);
      const bytes = await sourceFormPdf(
          [f.signed.inspection],
          f.template,
          "2026-11",
          f.context,
        ),
        pdf = await PDFDocument.load(bytes);
      expect(pdf.getPageCount()).toBe(g.pages.length);
      expect(pdf.getPages().map((p) => [p.getWidth(), p.getHeight()])).toEqual([
        [1008, 612],
        [1008, 612],
      ]);
      for (const p of l.mapping!.signatures) {
        const b = g.box(columnLabel(l.mapping!.firstDayColumn + 1) + p.row);
        expect(b.x).toBeGreaterThan(0);
        expect(b.y + b.height).toBeLessThanOrEqual(g.height);
      }
      const submitted = {
        ...f.signed.inspection,
        status: "Submitted" as const,
      };
      const wb = new ExcelJS.Workbook();
      await wb.xlsx.load(
        (await originalExcel(
          [submitted],
          f.template,
          "2026-11",
          f.context,
        )) as never,
      );
      expect(wb.worksheets[0].getImages()).toHaveLength(4);
      await wb.xlsx.load(
        (await originalExcel(
          [{ ...submitted, status: "Returned" }],
          f.template,
          "2026-11",
          f.context,
        )) as never,
      );
      expect(wb.worksheets[0].getImages()).toHaveLength(0);
    },
  );
  it("retains a real one-page compressor form rather than forcing Robot's two-page layout", async () => {
    vi.stubGlobal("fetch", publicFetch);
    const f = await originalFixture("MA-07 เครื่องอัดอากาศ(GA75).xls");
    expect(f.template.items).toHaveLength(9);
    expect(
      (
        await PDFDocument.load(
          await sourceFormPdf([], f.template, "2026-11", f.context),
        )
      ).getPageCount(),
    ).toBe(1);
  });
  it("matches checklist content regardless of Firestore map key ordering and prints legacy unbound receipts without rewriting them", async () => {
    vi.stubGlobal("fetch", publicFetch);
    const f = await originalFixture("MA-07 Robot ป้อนกล่อง.xls"),
      t = {
        ...f.template,
        items: f.template.items.map((i) =>
          Object.fromEntries(Object.entries(i).reverse()),
        ),
      } as typeof f.template;
    expect(matchesRobot(t)).toBe(true);
    const d = { ...f.signed.inspection, signatureMappingId: "" },
      byRole = Object.fromEntries(
        Object.entries(f.signed.byRole).map(([r, s]) => [
          r,
          { ...s!, mappingId: "" },
        ]),
      );
    const before = JSON.stringify(byRole);
    const bytes = await monthlyPdf(
      new Uint8Array(await (await fetch(PDF_TEMPLATE_URL)).arrayBuffer()),
      [d],
      t,
      "2026-11",
      {
        mapping: referenceSignatureMapping(t),
        byInspection: { [d.id]: byRole },
      },
      { sourceProfile: f.profile },
    );
    expect((await PDFDocument.load(bytes)).getPageCount()).toBe(2);
    expect(JSON.stringify(byRole)).toBe(before);
  });
  it("loads native XLSX without losing worksheet styles and refuses missing or foreign original bytes", async () => {
    vi.stubGlobal("fetch", publicFetch);
    const old = await originalFixture("MA-07 Palletizer.XLS"),
      bytes = new Uint8Array(
        (await originalExcel(
          [],
          old.template,
          "2026-11",
          old.context,
        )) as ArrayBuffer,
      );
    const f = await originalFixture("native.xlsx", bytes);
    expect(f.profile.status).toBe("Ready");
    const out = new ExcelJS.Workbook();
    await out.xlsx.load(
      (await originalExcel([], f.template, "2026-11", f.context)) as never,
    );
    expect(out.worksheets.map((s) => s.name)).toEqual([f.template.sheetName]);
    expect(out.worksheets[0].getCell("A7").fill).toMatchObject({
      fgColor: { argb: "FF99CC00" },
    });
    await expect(
      originalExcel([], f.template, "2026-11", { profile: f.profile }),
    ).rejects.toThrow("XLSX");
    await expect(
      originalExcel([], f.template, "2026-11", {
        ...f.context,
        originalBytes: new Uint8Array(old.raw),
      }),
    ).rejects.toThrow("Source Hash");
  });
  it("rejects wrong machine/version, ambiguous mapping and over-capacity defects without truncation", async () => {
    const f = await originalFixture("MA-07 Erector.xls"),
      other = await originalFixture("MA-07 Palletizer.XLS");
    await expect(
      originalExcel([], f.template, "2026-11", { profile: other.profile }),
    ).rejects.toThrow("Template Version");
    await expect(
      originalExcel(
        [other.signed.inspection],
        f.template,
        "2026-11",
        f.context,
      ),
    ).rejects.toThrow("Machine ID");
    const allX = {
      ...f.signed.inspection,
      results: f.signed.inspection.results.map((r) => ({
        ...r,
        value: "X" as const,
        note: "ผิดปกติ",
      })),
    };
    await expect(
      originalExcel([allX], f.template, "2026-11", f.context),
    ).rejects.toThrow("เกิน");
    const l = profileLayout(f.profile);
    l.features = ["Conditional Formatting ที่ยังไม่รองรับ"];
    const draft = buildPrintProfile(f.template, undefined, l);
    expect(draft.status).toBe("Print Setup Required");
    await expect(printProfilePreview(draft, f.template)).rejects.toThrow(
      "Conditional Formatting",
    );
  });
  it("keeps archive identity and template versions separate, bounds documents and detects incomplete/tampered chunks", async () => {
    const f = await originalFixture("MA-07 Erector.xls"),
      a = profileLayout(f.profile).archive!;
    expect(f.chunks.every((c) => c.data.length < 180000)).toBe(true);
    await expect(
      restoreTemplateArchive(a, f.chunks.slice(1), f.template.id),
    ).rejects.toThrow("ไม่ครบ");
    await expect(
      restoreTemplateArchive(
        a,
        [{ ...f.chunks[0], data: btoa("bad") }, ...f.chunks.slice(1)],
        f.template.id,
      ),
    ).rejects.toThrow("SHA-256");
    await expect(
      restoreTemplateArchive(
        a,
        f.chunks.map((c) => ({ ...c, index: 0 })),
        f.template.id,
      ),
    ).rejects.toThrow("Template Version");
    expect(() =>
      templateArchive(
        new ArrayBuffer(MAX_TEMPLATE_BYTES + 1),
        "x",
        "hash",
        "x.xls",
      ),
    ).toThrow("4 MB");
    expect(await hashBytes(f.raw)).toBe(f.template.sourceHash);
    const version2 = { ...f.template, id: f.template.id + "-v2", version: "2" };
    await expect(
      originalExcel([f.signed.inspection], version2, "2026-11", f.context),
    ).rejects.toThrow("เวอร์ชัน");
  });
});
