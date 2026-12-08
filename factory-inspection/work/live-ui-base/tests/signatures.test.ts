import { describe, expect, it, vi } from "vitest";
import fs from "node:fs";
import { PDFDocument, PDFName, PDFDict } from "pdf-lib";
import { getDocument, OPS, Util } from "pdfjs-dist/legacy/build/pdf.mjs";
import { signaturePaperRect } from "../src/lib/pdf-paper";
import reference from "../src/data/reference.json";
import {
  containImage,
  validateSignatureImage,
  MAX_SIGNATURE_DATA_LENGTH,
} from "../src/lib/signature-image";
import {
  referenceSignatureMapping,
  validateSignatureMapping,
  dailySignatureBox,
  uniformSignature,
} from "../src/lib/signature-mapping";
import { signedSnapshot } from "../src/lib/document-signatures";
import { monthlyPdf, exportExcel } from "../src/lib/reports";
import { newInspection } from "../src/services/repository";
import { signatureFixture, signedFixture } from "./signature-fixture";
import { validateBackup } from "../scripts/backup-format.mjs";
import type { TemplateVersion, SignatureMapping } from "../src/types";
const t = reference.template as TemplateVersion,
  mapping = referenceSignatureMapping(t),
  draft = {
    ...newInspection(
      reference.machine,
      t,
      {
        uid: "qa-operator",
        name: "QA Operator",
        roles: ["operator"],
        active: true,
        admin: false,
      },
      "2026-11-03",
    ),
    revision: 4,
  },
  fixture = signedFixture(draft),
  context = {
    mapping,
    byInspection: { [fixture.inspection.id]: fixture.byRole },
  };
fixture.inspection.results = fixture.inspection.results.map((r) => ({
  ...r,
  value: "/",
  minutes: r.minutes || 1,
}));
describe("signature bitmap and source mapping", () => {
  it("accepts bounded PNGs and rejects false formats, oversized images and spoofed dimensions", () => {
    expect(() => validateSignatureImage(signatureFixture())).not.toThrow();
    expect(() =>
      validateSignatureImage({ ...signatureFixture(), width: 999 }),
    ).toThrow();
    expect(() =>
      validateSignatureImage({
        ...signatureFixture(),
        signatureImage: "data:image/svg+xml;base64,xxx",
      }),
    ).toThrow();
    expect(() =>
      validateSignatureImage({
        ...signatureFixture(),
        signatureImage:
          "data:image/png;base64," + "A".repeat(MAX_SIGNATURE_DATA_LENGTH),
      }),
    ).toThrow();
  });
  it("fits without stretching, crossing cell boundaries or changing aspect ratio", () => {
    const box = { x: 10, y: 20, width: 30, height: 12 },
      result = containImage(120, 40, box, 1.5);
    expect(result.width / result.height).toBeCloseTo(3);
    expect(result.x).toBeGreaterThanOrEqual(11.5);
    expect(result.y).toBeGreaterThanOrEqual(21.5);
    expect(result.x + result.width).toBeLessThanOrEqual(38.5);
    expect(result.y + result.height).toBeLessThanOrEqual(30.5);
  });
  it("uses actual signature rows and preserves date 1 through 31 coordinates", () => {
    expect(
      mapping.pages.map((p) => Object.values(p.roles).map((r) => r.row)),
    ).toEqual([
      [20, 21, 22],
      [41, 42, 43],
    ]);
    expect(dailySignatureBox(mapping, 0, "operator", 3).x).toBeCloseTo(
      511.309 - 16.588 / 2,
      1,
    );
    expect(dailySignatureBox(mapping, 1, "acknowledger", 31).x).toBeCloseTo(
      975.78 - 16.588 / 2,
      1,
    );
    expect(() => dailySignatureBox(mapping, 0, "operator", 0)).toThrow();
    expect(() =>
      validateSignatureMapping({ ...mapping, sourceHash: "a".repeat(64) }, t),
    ).toThrow();
    expect(() =>
      validateSignatureMapping({ ...mapping, firstDayX: 9999 }, t),
    ).toThrow();
  });
});
describe("document signature gating", () => {
  it("requires the immutable receipt and never substitutes the current master", () => {
    expect(
      signedSnapshot(fixture.inspection, "operator", context)?.signatureVersion,
    ).toBe(1);
    expect(() => signedSnapshot(fixture.inspection, "operator")).toThrow(
      "Snapshot",
    );
    expect(() =>
      signedSnapshot(fixture.inspection, "operator", {
        mapping,
        byInspection: {
          [draft.id]: {
            operator: { ...fixture.byRole.operator!, userId: "another-user" },
          },
        },
      }),
    ).toThrow("ไม่ตรง");
  });
  it("omits unsigned future steps, returned forms and dates without inspections", () => {
    expect(
      signedSnapshot(
        { ...fixture.inspection, status: "Submitted" },
        "reviewer",
        context,
      ),
    ).toBeNull();
    expect(
      signedSnapshot(
        { ...fixture.inspection, status: "Reviewed" },
        "acknowledger",
        context,
      ),
    ).toBeNull();
    expect(
      signedSnapshot(
        { ...fixture.inspection, status: "Returned" },
        "operator",
        context,
      ),
    ).toBeNull();
    expect(
      uniformSignature(
        [fixture.inspection, draft],
        context.byInspection,
        "operator",
      ),
    ).toBeNull();
    expect(
      uniformSignature([fixture.inspection], context.byInspection, "operator")
        ?.versionId,
    ).toBe(fixture.byRole.operator!.versionId);
  });
  it("rejects a mapping from another template version", () => {
    expect(() =>
      validateSignatureMapping(
        { ...mapping, id: "other" } as SignatureMapping,
        t,
      ),
    ).toThrow("Mapping");
  });
});
describe("signature export integration", () => {
  it("rejects physical A2 mapping coordinates to avoid scaling signatures twice", async () => {
    await expect(
      monthlyPdf(
        fs.readFileSync("public/templates/robot-print-template.pdf"),
        [fixture.inspection],
        t,
        "2026-11",
        {
          ...context,
          mapping: { ...mapping, pageWidth: 1683.78, pageHeight: 1190.55 },
        },
      ),
    ).rejects.toThrow("1008");
  });
  it("embeds PNG signature images in both original PDF sections with optional audit appendix", async () => {
    const bg = fs.readFileSync("public/templates/robot-print-template.pdf"),
      bytes = await monthlyPdf(bg, [fixture.inspection], t, "2026-11", context),
      pdf = await PDFDocument.load(bytes);
    for (const i of [0, 1]) {
      const images = pdf
        .getPage(i)
        .node.Resources()
        ?.lookup(PDFName.of("XObject"), PDFDict);
      expect(images?.keys().length ?? 0).toBeGreaterThanOrEqual(3);
    }
    expect(pdf.getPageCount()).toBe(2);
    const detailed = await monthlyPdf(
      bg,
      [fixture.inspection],
      t,
      "2026-11",
      context,
      { includeDetails: true },
    );
    expect((await PDFDocument.load(detailed)).getPageCount()).toBeGreaterThan(
      2,
    );
    fs.mkdirSync("docs/qa", { recursive: true });
    fs.writeFileSync("docs/qa/qa-signed-report.pdf", bytes);
  });
  it("places actual PDF image operators only in signed day 3 and safe summary cells on both pages", async () => {
    const bytes = await monthlyPdf(
      fs.readFileSync("public/templates/robot-print-template.pdf"),
      [fixture.inspection],
      t,
      "2026-11",
      context,
    );
    const loading = getDocument({
      data: Uint8Array.from(bytes),
      useSystemFonts: false,
    });
    const document = await loading.promise;
    try {
      for (const pi of [0, 1]) {
        const ops = await (await document.getPage(pi + 1)).getOperatorList();
        let matrix = [1, 0, 0, 1, 0, 0];
        const stack: number[][] = [],
          boxes: { x: number; y: number; width: number; height: number }[] = [];
        ops.fnArray.forEach((op, i) => {
          if (op === OPS.save) stack.push([...matrix]);
          if (op === OPS.restore) matrix = stack.pop()!;
          if (op === OPS.transform)
            matrix = Util.transform(matrix, ops.argsArray[i]);
          if (op === OPS.paintImageXObject)
            boxes.push({
              x: matrix[4],
              y: 612 - matrix[5] - matrix[3],
              width: matrix[0],
              height: matrix[3],
            });
        });
        expect(boxes).toHaveLength(6);
        for (const role of ["operator", "reviewer", "acknowledger"] as const)
          for (const day of [3, undefined]) {
            const rect = signaturePaperRect(mapping, pi, role, day);
            expect(
              boxes.filter(
                (b) =>
                  b.x >= rect.x - 0.01 &&
                  b.y >= rect.y - 0.01 &&
                  b.x + b.width <= rect.x + rect.width + 0.01 &&
                  b.y + b.height <= rect.y + rect.height + 0.01,
              ),
            ).toHaveLength(1);
          }
      }
    } finally {
      await loading.destroy();
    }
  });
  it("positions signatures in day 3 and summary cells of the sole original worksheet", async () => {
    vi.stubGlobal(
      "fetch",
      async (input: RequestInfo | URL) =>
        new Response(fs.readFileSync("public" + String(input).split("?")[0])),
    );
    try {
      const bytes = await exportExcel(
          [fixture.inspection],
          t,
          "2026-11",
          context,
        ),
        { default: ExcelJS } = await import("exceljs"),
        workbook = new ExcelJS.Workbook();
      await workbook.xlsx.load(bytes);
      const images = workbook.getWorksheet(t.sheetName)!.getImages();
      expect(
        images
          .filter((i) => i.range.tl.nativeCol === 8)
          .map((i) => i.range.tl.nativeRow)
          .sort((a, b) => a - b),
      ).toEqual([19, 20, 21, 40, 41, 42]);
      expect(images.some((i) => [6, 7, 9].includes(i.range.tl.nativeCol))).toBe(
        false,
      );
      expect(images.filter((i) => i.range.tl.nativeCol === 3)).toHaveLength(6);
      expect(workbook.worksheets.map((s) => s.name)).toEqual([t.sheetName]);
      expect(workbook.getWorksheet("ลายเซ็นเอกสาร")).toBeUndefined();
      expect(workbook.getWorksheet("ผลตรวจและการลงนาม")).toBeUndefined();
      fs.writeFileSync("docs/qa/qa-signed-report.xlsx", Buffer.from(bytes));
    } finally {
      vi.unstubAllGlobals();
    }
  });
  it("keeps pre-signature legacy documents readable without manufacturing an image", async () => {
    const bytes = await monthlyPdf(
      fs.readFileSync("public/templates/robot-print-template.pdf"),
      [draft],
      t,
      "2026-11",
    );
    expect(
      (await PDFDocument.load(bytes)).getPageCount(),
    ).toBeGreaterThanOrEqual(2);
  });
});
describe("backward-compatible signature backup", () => {
  it("accepts existing version 1 backups and supplies empty signature collections", () => {
    const input = {
        format: "factorycheck-backup",
        version: 1,
        projectId: "old-project",
        exportedAt: new Date().toISOString(),
        collections: Object.fromEntries(
          [
            "users",
            "machines",
            "templateVersions",
            "inspections",
            "auditLogs",
            "importJobs",
            "inspectionSections",
          ].map((name) => [name, []]),
        ),
      },
      result = validateBackup(input);
    expect(result.collections.signatureVersions).toEqual([]);
    expect(result.collections.inspectionSignatures).toEqual([]);
  });
});
