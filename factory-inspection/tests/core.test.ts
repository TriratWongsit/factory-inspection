import { pdfPaper } from "../src/lib/pdf-paper";
import { describe, expect, it, vi } from "vitest";
import fs from "node:fs";
import { PDFDocument } from "pdf-lib";
import {
  defaultMapping,
  detectMetadata,
  parseSheet,
  readWorkbook,
  templateIdentity,
} from "../src/lib/excel";
import { canTransition, validateInspection } from "../src/lib/workflow";
import { monthlyPdf, validateReport, exportExcel } from "../src/lib/reports";
import reference from "../src/data/reference.json";
import {
  validateBackup,
  serializeValue,
  reviveValue,
} from "../scripts/backup-format.mjs";
import { Timestamp } from "firebase/firestore";
import type { Inspection, TemplateVersion, UserProfile } from "../src/types";
const t = reference.template as TemplateVersion;
const operator: UserProfile = {
  uid: "op",
  name: "ช่าง",
  roles: ["operator"],
  admin: false,
  active: true,
};
const reviewer: UserProfile = { ...operator, uid: "rev", roles: ["reviewer"] };
const ack: UserProfile = { ...operator, uid: "ack", roles: ["acknowledger"] };
const draft: Inspection = {
  id: "test",
  machineId: t.machineId,
  machineName: reference.machine.name,
  assetCode: t.machineId,
  templateVersionId: t.id,
  ownerUid: "op",
  ownerName: "ช่าง",
  date: "2026-11-03",
  status: "Draft",
  results: t.items.map((i) => ({
    itemId: i.id,
    value: "/",
    minutes: i.minutes,
    note: "",
  })),
  revision: 0,
  reason: "",
  reviewedBy: "",
  reviewedUid: "",
  acknowledgedBy: "",
  acknowledgedUid: "",
};
describe("real .xls import", () => {
  const data = fs.readFileSync("public/templates/robot-original.xls"),
    w = readWorkbook(
      data.buffer.slice(data.byteOffset, data.byteOffset + data.length),
    ),
    s = w.Sheets["Robot ป้อนกล่อง"];
  it("reads all 4 sheets and hidden templates", () => {
    expect(w.SheetNames).toEqual([
      "(แบบฟอร์มเดิม)",
      "op_รายวัน",
      "op_รายสัปดาห์",
      "Robot ป้อนกล่อง",
    ]);
    expect(w.Workbook?.Sheets?.slice(0, 3).every((s) => s.Hidden === 1)).toBe(
      true,
    );
  });
  it("extracts all 16 real source rows without fabrication", () => {
    expect(parseSheet(s, defaultMapping)).toEqual(t.items);
    expect(t.items.reduce((a, i) => a + i.minutes, 0)).toBe(35);
  });
  it("finds asset, machine and form code", () => {
    expect(detectMetadata(s)).toMatchObject({
      name: "Robot ป้อนกล่อง",
      assetCode: "TD-1900000920",
      formCode: "OSP-FM-MA-07/00",
    });
  });
  it("requires mapping for unsupported blank template", () => {
    expect(() => parseSheet(w.Sheets.op_รายวัน, defaultMapping)).toThrow();
  });
  it("rejects duplicated item order", () => {
    expect(() =>
      parseSheet({ ...s, A9: { v: 1, t: "n" } }, defaultMapping),
    ).toThrow("ซ้ำ");
  });
  it("uses immutable deduplication identity", () => {
    expect(templateIdentity(t)).toBe(t.id);
    expect(templateIdentity({ ...t, version: "2" })).not.toBe(t.id);
  });
});
describe("validation and permissions", () => {
  it("allows only complete valid results", () => {
    expect(
      validateInspection(
        draft,
        t.items.map((i) => i.id),
      ),
    ).toEqual([]);
  });
  it("blocks missing results, invalid date, and unmapped IDs", () => {
    expect(
      validateInspection(
        {
          ...draft,
          date: "2026-02-30",
          results: [{ itemId: "bad", value: "", minutes: 0, note: "" }],
        },
        t.items.map((i) => i.id),
      ).length,
    ).toBeGreaterThan(2);
  });
  it("requires abnormal detail even on drafts", () => {
    expect(
      validateInspection(
        {
          ...draft,
          results: draft.results.map((r, i) =>
            i === 0 ? { ...r, value: "X", note: "   " } : r,
          ),
        },
        t.items.map((i) => i.id),
        false,
      ).join(),
    ).toContain("ผิดปกติ");
  });
  it("enforces role, ownership and full lifecycle", () => {
    expect(canTransition(draft, "Submitted", operator)).toBe(true);
    expect(canTransition(draft, "Reviewed", reviewer)).toBe(false);
    expect(
      canTransition({ ...draft, status: "Submitted" }, "Reviewed", reviewer),
    ).toBe(true);
    expect(
      canTransition({ ...draft, status: "Submitted" }, "Returned", reviewer),
    ).toBe(true);
    expect(
      canTransition(
        { ...draft, status: "Reviewed", reviewedUid: "rev" },
        "Acknowledged",
        ack,
      ),
    ).toBe(true);
    expect(
      canTransition(
        {
          ...draft,
          status: "Acknowledged",
          reviewedUid: "rev",
          acknowledgedUid: "ack",
        },
        "Completed",
        ack,
      ),
    ).toBe(true);
    expect(
      canTransition({ ...draft, status: "Submitted" }, "Reviewed", {
        ...reviewer,
        uid: "op",
      }),
    ).toBe(false);
    expect(
      canTransition(
        { ...draft, status: "Reviewed", reviewedUid: "ack" },
        "Acknowledged",
        ack,
      ),
    ).toBe(false);
    expect(
      canTransition(draft, "Submitted", { ...operator, active: false }),
    ).toBe(false);
  });
});
describe("monthly document export", () => {
  it("rejects duplicate day and mixed versions", () => {
    expect(() => validateReport([draft, draft], t, "2026-11")).toThrow(
      "หลายเอกสาร",
    );
    expect(() =>
      validateReport([{ ...draft, templateVersionId: "other" }], t, "2026-11"),
    ).toThrow("เวอร์ชัน");
  });
  it("retains exactly 2 F14 pages and offers optional audit details", async () => {
    const bg = fs.readFileSync("public/templates/robot-print-template.pdf");
    const blank = await monthlyPdf(bg, [], t, "2026-11");
    expect((await PDFDocument.load(blank)).getPageCount()).toBe(2);
    const filled = await monthlyPdf(
      bg,
      [{ ...draft, status: "Completed" }],
      t,
      "2026-11",
    );
    const pdf = await PDFDocument.load(filled);
    expect(pdf.getPageCount()).toBe(2);
    const detailed = await monthlyPdf(
      bg,
      [{ ...draft, status: "Completed" }],
      t,
      "2026-11",
      undefined,
      { includeDetails: true },
    );
    expect((await PDFDocument.load(detailed)).getPageCount()).toBeGreaterThan(
      2,
    );
    expect(pdf.getPage(0).getSize()).toEqual({
      width: pdfPaper.width,
      height: pdfPaper.height,
    });
    fs.mkdirSync("docs/qa", { recursive: true });
    fs.writeFileSync("docs/qa/test-filled-report.pdf", filled);
    fs.writeFileSync("docs/qa/blank-report.pdf", blank);
  });
  it("does not claim unsupported templates match original", async () => {
    await expect(
      monthlyPdf(
        fs.readFileSync("public/templates/robot-print-template.pdf"),
        [],
        { ...t, printProfile: "unverified" },
        "2026-11",
      ),
    ).rejects.toThrow("Print Profile");
  });
});
describe("Excel template export", () => {
  it("fills confirmed date cells in exactly one original worksheet and retains source merges", async () => {
    vi.stubGlobal(
      "fetch",
      async (input: RequestInfo | URL) =>
        new Response(fs.readFileSync("public" + String(input).split("?")[0])),
    );
    try {
      const data = await exportExcel(
        [{ ...draft, status: "Completed" }],
        t,
        "2026-11",
      );
      const { default: ExcelJS } = await import("exceljs");
      const original = new ExcelJS.Workbook(),
        output = new ExcelJS.Workbook();
      await original.xlsx.load(
        Uint8Array.from(
          fs.readFileSync("public/templates/robot-print-template.xlsx"),
        ).buffer,
      );
      const outputBytes = new Uint8Array(data);
      await output.xlsx.load(outputBytes.buffer);
      const sheet = output.getWorksheet(t.sheetName)!;
      expect(sheet.getCell("I8").value).toBe("/");
      expect([...(sheet.model.merges ?? [])].sort()).toEqual(
        [...(original.getWorksheet(t.sheetName)!.model.merges ?? [])].sort(),
      );
      expect(output.worksheets.map((s) => s.name)).toEqual([t.sheetName]);
      expect(output.getWorksheet("ผลตรวจและการลงนาม")).toBeUndefined();
      fs.writeFileSync("docs/qa/test-filled-export.xlsx", outputBytes);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
describe("backup format", () => {
  it("rejects malformed and unknown collection data", () => {
    expect(() => validateBackup({})).toThrow();
    expect(() =>
      validateBackup({
        format: "factorycheck-backup",
        version: 1,
        projectId: "p",
        exportedAt: new Date().toISOString(),
        collections: { users: [{ id: "a", data: { name: "x", admin: true } }] },
      }),
    ).toThrow();
  });
  it("preserves timestamp nanoseconds across JSON", () => {
    const source = { at: new Timestamp(1720000000, 987654321) },
      serialized = serializeValue(
        source,
        (v: unknown) => v instanceof Timestamp,
      ),
      revived = reviveValue(
        JSON.parse(JSON.stringify(serialized)),
        Timestamp,
      ) as typeof source;
    expect(revived.at.isEqual(source.at)).toBe(true);
  });
});
