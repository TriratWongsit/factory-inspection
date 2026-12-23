import { afterEach, describe, expect, it, vi } from "vitest";
import ExcelJS from "exceljs";
import fs from "node:fs";
import JSZip from "jszip";
import { readWorkbook, detectMetadata, defaultMapping } from "../src/lib/excel";
import { prepareOriginalTemplate } from "../src/lib/unified-template";
import { PDFDict, PDFDocument, PDFName } from "pdf-lib";
import {
  originalFixture,
  originalSources,
  publicFetch,
} from "./original-form-fixture";
import { originalExcel, sourceFormPdf } from "../src/lib/original-form";
import {
  profileLayout,
  buildPrintProfile,
  recheckFooterOnlyProfile,
  recheckPictureOnlyProfile,
  recheckArchivedPrintProfile,
  xlsDrawingIssues,
} from "../src/lib/print-profile";
import { filledCells, sheetGeometry } from "../src/lib/document-mapping";
import {
  restoreTemplateArchive,
  templateArchive,
  MAX_TEMPLATE_BYTES,
  MAX_TEMPLATE_CHUNK_BASE64,
  validateTemplateArchive,
} from "../src/lib/template-archive";
import { columnLabel } from "../src/lib/cell-address";
import { hashBytes } from "../src/lib/excel";
import { monthlyPdf } from "../src/lib/reports";
import { referenceSignatureMapping } from "../src/lib/signature-mapping";
import { matchesRobot } from "../src/lib/print-profile";
import { PDF_TEMPLATE_URL } from "../src/lib/pdf-typography";
import { printProfilePreview } from "../src/lib/print-preview";
import { captureLayout } from "../src/lib/source-layout";
afterEach(() => vi.unstubAllGlobals());
describe("one original form pipeline", () => {
  it("reads XLS page-number text boxes as page numbers", () => {
    const robot = readWorkbook(
      Uint8Array.from(fs.readFileSync("../MA-02/MA-07 Robot ป้อนกล่อง.xls")).buffer,
    );
    const layout = captureLayout(robot, "Robot ป้อนกล่อง");
    expect(layout.shapes).toEqual([]);
    expect(layout.features).toEqual([]);
    expect(layout.pageNumberBoxes?.map((box) => box.row)).toEqual([0, 27]);
  });
  it("ignores static XLS pictures and unprinted cell notes, but keeps real text boxes", async () => {
    const labeller = readWorkbook(
      Uint8Array.from(fs.readFileSync("../MA-02/MA-07 Labeller.xls")).buffer,
    );
    const production = captureLayout(labeller, "Labeller_2024");
    expect(labeller.Sheets.Labeller_2024.B37?.c?.length).toBeGreaterThan(0);
    // The B37 note is a cell comment (Obj type 0x19), which Excel does not print.
    expect(production.features).toEqual([]);
    expect(production.shapes).toEqual([]);
    expect(production.ignoredPictures).toBeUndefined();
    const training = captureLayout(labeller, "ภาพทบทวน MA-07ช่าง");
    expect(training.ignoredPictures).toBe(3);
    // The drawing continues across MSODRAWING records; its title text box is real.
    expect(training.features).toEqual([]);
    expect(training.shapes?.map((shape) => shape.text)).toEqual([
      "ทบทวน MA-07 (ช่าง) เครื่องปิดฉลาก-แสตมป์",
    ]);

    const stream = (book: ReturnType<typeof readWorkbook>) =>
      (
        book as unknown as {
          cfb: { FileIndex: { name: string; content: Uint8Array }[] };
        }
      ).cfb.FileIndex.find((file) => file.name === "Workbook")!;
    const labellerBytes = Buffer.from(stream(labeller).content);
    let picture: Buffer | undefined;
    for (let pos = 0; pos + 4 <= labellerBytes.length;) {
      const id = labellerBytes.readUInt16LE(pos);
      const end = pos + 4 + labellerBytes.readUInt16LE(pos + 2);
      if (
        id === 0xec &&
        end + 42 <= labellerBytes.length &&
        labellerBytes.readUInt16LE(end) === 0x5d &&
        labellerBytes.readUInt16LE(end + 2) === 38 &&
        labellerBytes.readUInt16LE(end + 8) === 8
      ) {
        picture = labellerBytes.subarray(pos, end + 42);
        break;
      }
      pos = end;
    }
    expect(picture).toBeDefined();

    const { book, template, profile } = await originalFixture(
      "MA-07 กดไส้กล่อง.xls",
    );
    const workbook = stream(book),
      raw = Buffer.from(workbook.content);
    let offset = 0,
      sheetIndex = 0;
    for (let pos = 0; pos + 4 <= raw.length;) {
      const id = raw.readUInt16LE(pos);
      if (id === 0x85 && book.SheetNames[sheetIndex++] === template.sheetName) {
        offset = raw.readUInt32LE(pos + 4);
        break;
      }
      pos += 4 + raw.readUInt16LE(pos + 2);
    }
    expect(book.SheetNames.at(-1)).toBe(template.sheetName);
    expect(offset).toBeGreaterThan(0);
    let end = offset;
    while (raw.readUInt16LE(end) !== 0xa) end += 4 + raw.readUInt16LE(end + 2);
    workbook.content = Buffer.concat([
      raw.subarray(0, end),
      picture!,
      raw.subarray(end),
    ]);
    const withPicture = captureLayout(book, template.sheetName);
    expect(withPicture.ignoredPictures).toBe(1);
    expect(withPicture.features).toEqual([]);
    expect(buildPrintProfile(template, undefined, withPicture).status).toBe(
      "Ready",
    );

    const saved = profileLayout(profile);
    saved.features = [...xlsDrawingIssues];
    const legacy = buildPrintProfile(template, undefined, saved);
    expect(legacy.status).toBe("Print Setup Required");
    const recovered = recheckPictureOnlyProfile(template, legacy, withPicture);
    expect(recovered.status).toBe("Ready");
    expect(profileLayout(recovered).rows).toEqual(saved.rows);
    expect(
      recheckPictureOnlyProfile(template, legacy, {
        ...withPicture,
        features: [xlsDrawingIssues[0]],
      }),
    ).toBe(legacy);
  });
  it("recovers Closer's original XLS dimensions, normal font and print settings even for an older saved profile", async () => {
    const data = Uint8Array.from(
      fs.readFileSync("../MA-02/MA-07 Closer.xls"),
    ).buffer;
    const book = readWorkbook(data);
    const sheet = book.Sheets["Closer-2024"];
    const original = captureLayout(book, "Closer-2024");
    // The source contains repeated printed item numbers; provide unique temporary
    // IDs for this export fixture while preserving the source layout and text.
    const rows = [8, 9, 10, 11, 12, 13, 14, 16, 17, 18, 20, 41, 42, 43, 44, 45];
    rows.forEach((row, index) => {
      sheet[`A${row}`] = { t: "n", v: index + 1 };
    });
    const f = prepareOriginalTemplate(
      book,
      "Closer-2024",
      { ...detectMetadata(sheet), version: "1" },
      { ...defaultMapping, endRow: 50 },
      data,
      await hashBytes(data),
      "MA-07 Closer.xls",
    );
    const previous = profileLayout(f.profile);
    expect(
      previous.mapping!.signatures.find(
        (p) => p.role === "operator" && p.pageIndex === 0,
      )?.dailyRow,
    ).toBe(22);
    expect(
      previous.mapping!.signatures.find(
        (p) => p.role === "reviewer" && p.pageIndex === 0,
      )?.dailyRow,
    ).toBe(23);
    expect(
      previous
        .mapping!.signatures.filter((p) => p.role === "acknowledger")
        .every((p) => p.dailyRow === undefined),
    ).toBe(true);
    original.archive = previous.archive;
    original.mapping = previous.mapping;
    original.rows.forEach((row) => {
      row.height = 20;
    });
    original.pageSetup.scale = 47;
    original.pageSetup.fitToPage = false;
    const profile = { ...f.profile, layoutJson: JSON.stringify(original) };
    const output = await originalExcel([], f.template, "2026-11", {
      profile,
      originalBytes: new Uint8Array(data),
    });
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(output as never);
    const actual = wb.worksheets[0];
    expect(wb.worksheets).toHaveLength(1);
    expect(actual.getCell("B9").font.family).toBe(1);
    expect(actual.getRow(3).height).toBe(26.25);
    expect(actual.getRow(4).height).toBe(23.25);
    expect(actual.getColumn(2).width).toBe(21.42578125);
    expect(actual.pageSetup.scale).toBe(69);
    expect(actual.pageSetup.fitToPage).toBe(true);
    const zip = await JSZip.loadAsync(output as ArrayBuffer);
    const xml = await zip.file("xl/styles.xml")!.async("string");
    expect(
      xml.match(/<fonts\b[^>]*>\s*(<font[\s\S]*?<\/font>)/)?.[1],
    ).toContain('name val="Cordia New"');
  });
  it("keeps the single-page carton press footer with the form and exports the signed original", async () => {
    vi.stubGlobal("fetch", publicFetch);
    const f = await originalFixture("MA-07 กดไส้กล่อง.xls"),
      l = profileLayout(f.profile),
      geometry = sheetGeometry(l);
    expect(f.template.items).toHaveLength(11);
    expect(f.profile.status).toBe("Ready");
    expect(geometry.pages).toHaveLength(1);
    expect(geometry.scale).toBe(0.67);
    const pdf = await PDFDocument.load(
      await sourceFormPdf(
        [f.signed.inspection],
        f.template,
        "2026-11",
        f.context,
      ),
    );
    expect(pdf.getPageCount()).toBe(1);
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(
      (await originalExcel(
        [f.signed.inspection],
        f.template,
        "2026-11",
        f.context,
      )) as never,
    );
    expect(wb.worksheets.map((s) => s.name)).toEqual([f.template.sheetName]);
    expect(wb.worksheets[0].getCell("I8").value).toBe("X");
    expect(wb.worksheets[0].getCell("H8").value || "").toBe("");
    expect(wb.worksheets[0].getImages()).toHaveLength(5);
    expect(wb.worksheets[0].pageSetup.scale).toBe(l.pageSetup.scale);
    expect(wb.worksheets[0].pageSetup.fitToPage).toBe(l.pageSetup.fitToPage);
    const previous = structuredClone(l);
    previous.mapping!.issues = ["ไม่มีช่อง operator หน้า 2"];
    const oldProfile = {
      ...f.profile,
      status: "Print Setup Required" as const,
      renderer: "excel-draft" as const,
      layoutJson: JSON.stringify(previous),
    };
    const recovered = recheckFooterOnlyProfile(f.template, oldProfile);
    expect(recovered).toMatchObject({
      status: "Ready",
      renderer: "source-sheet",
    });
    expect(oldProfile.status).toBe("Print Setup Required");
    expect(
      await sourceFormPdf([f.signed.inspection], f.template, "2026-11", {
        ...f.context,
        profile: recovered,
      }),
    ).toBeInstanceOf(Uint8Array);
    previous.mapping!.issues.push("มีวัตถุที่ยังไม่รองรับ");
    const unsupported = { ...oldProfile, layoutJson: JSON.stringify(previous) };
    expect(recheckFooterOnlyProfile(f.template, unsupported)).toBe(unsupported);
    const withContentOnSecondPage = structuredClone(l);
    withContentOnSecondPage.cells.push({
      address: "B34",
      text: "รายการตรวจเพิ่มเติม",
      style: 0,
      formula: "",
    });
    expect(sheetGeometry(withContentOnSecondPage).pages).toHaveLength(2);
  });
  it("prints a saved one-page form with a terminal break and an unresolved signature slot", async () => {
    vi.stubGlobal("fetch", publicFetch);
    const f = await originalFixture("MA-07 กดไส้กล่อง.xls");
    const source = profileLayout(f.profile);
    source.pageSetup.breaks = [source.rows.length];
    const reviewer = source.mapping!.signatures.find(
      (s) => s.role === "reviewer",
    )!;
    source.cells = source.cells.filter(
      (c) => c.address !== reviewer.summaryCell,
    );
    const saved = buildPrintProfile(f.template, f.machine, source);
    expect(saved.status).toBe("Print Setup Required");
    const recovered = recheckArchivedPrintProfile(f.template, saved, source);
    expect(recovered.status).toBe("Ready");
    expect(
      profileLayout(recovered).mapping!.signatures.map((s) => s.role),
    ).toEqual(["operator", "acknowledger"]);
    const pdf = await PDFDocument.load(
      await sourceFormPdf(
        [f.signed.inspection],
        f.template,
        "2026-11",
        { ...f.context, profile: recovered },
        "f14",
      ),
    );
    expect(pdf.getPageCount()).toBe(1);
  });
  it("clears previous-month defects in the mapped form without touching standard minutes", async () => {
    const f = await originalFixture("MA-07 Erector.xls");
    const l = profileLayout(f.profile);
    const table = l.mapping!.defects[0];
    const address = columnLabel(table.noteColumn - 1) + table.rows[0];
    const cell = l.cells.find((c) => c.address === address);
    if (cell) cell.text = "stale finding";
    else
      l.cells.push({ address, text: "stale finding", formula: "", style: 0 });
    const profile = { ...f.profile, layoutJson: JSON.stringify(l) };
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(
      (await originalExcel([], f.template, "2026-11", {
        ...f.context,
        profile,
      })) as never,
    );
    expect(wb.worksheets[0].getCell(address).text).toBe("");
    for (const item of f.template.items)
      expect(
        Number(
          wb.worksheets[0].getCell(f.template.mapping.minutes + item.sourceRow)
            .value,
        ),
      ).toBe(item.minutes);
    expect(wb.worksheets[0].getImages()).toHaveLength(0);
  });
  it("bounds archive metadata before any read and rejects foreign XLS bytes", async () => {
    const f = await originalFixture("MA-07 Erector.xls");
    const a = profileLayout(f.profile).archive!;
    for (const patch of [
      { chunkCount: 999999 },
      { byteLength: -1 },
      { byteLength: 0 },
      { byteLength: MAX_TEMPLATE_BYTES + 1 },
      { sourceHash: "bad" },
      { format: "exe" },
    ])
      expect(() =>
        validateTemplateArchive({ ...a, ...patch } as typeof a),
      ).toThrow();
    await expect(
      originalExcel([], f.template, "2026-11", {
        ...f.context,
        originalBytes: new Uint8Array([1, 2, 3]),
      }),
    ).rejects.toThrow("Source Hash");
  });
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
      expect(s.getImages()).toHaveLength(10);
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
  it("exports a long Robot defect note within the original two-page form", async () => {
    const f = await originalFixture("MA-07 Robot ป้อนกล่อง.xls");
    const inspection = {
      ...f.signed.inspection,
      status: "Submitted" as const,
      signatureRefs: {},
      results: f.signed.inspection.results.map((result, index) =>
        index === 0
          ? {
              ...result,
              value: "X" as const,
              note: "สายพานลำเลียงกล่องติดขัด\nพบเสียงดังผิดปกติ\nแจ้งช่างเข้าตรวจสอบ\nทดสอบเดินเครื่องอีกครั้ง",
            }
          : result,
      ),
    };
    const bytes = await monthlyPdf(
      fs.readFileSync("docs/legacy/templates/robot-print-template.pdf"),
      [inspection],
      f.template,
      "2026-11",
      undefined,
      { sourceProfile: f.profile },
    );
    const pdf = await PDFDocument.load(bytes);
    expect(pdf.getPages().map((page) => page.getSize())).toEqual([
      { width: 1008, height: 612 },
      { width: 1008, height: 612 },
    ]);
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
  it.each(["MA-07 Palletizer.XLS", "MA-07 Erector.xls"])(
    "loads native XLSX from %s without shifting styles, and previews it from its saved layout",
    async (file) => {
      vi.stubGlobal("fetch", publicFetch);
      const old = await originalFixture(file),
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
      const layout = profileLayout(f.profile);
      expect(layout.readerVersion).toBe(2);
      const header = layout.cells.find((c) => c.address === "F5")!;
      expect(layout.styles[header.style].wrap).toBe(true);
      const previous = profileLayout(old.profile);
      for (const cell of previous.cells.filter(
        (c) => previous.styles[c.style].color?.toLowerCase() === "#ff0000",
      )) {
        const current = layout.cells.find((c) => c.address === cell.address)!;
        expect(layout.styles[current.style].color?.toLowerCase()).toBe(
          "#ff0000",
        );
      }
      expect(
        (
          await PDFDocument.load(
            await printProfilePreview(f.profile, f.template),
          )
        ).getPageCount(),
      ).toBe(2);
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
    },
  );
  it("follows the XLSX workbook relationship when the selected sheet file is not sheet1.xml", async () => {
    const old = await originalFixture("MA-07 Erector.xls");
    const f = await originalFixture(
      "native.xlsx",
      new Uint8Array(
        (await originalExcel(
          [],
          old.template,
          "2026-11",
          old.context,
        )) as ArrayBuffer,
      ),
    );
    const book = f.book as typeof f.book & {
      files: Record<string, { content: string | Uint8Array }>;
    };
    const before = captureLayout(book, f.template.sheetName);
    const files = book.files;
    files["xl/worksheets/sheet9.xml"] = files["xl/worksheets/sheet1.xml"];
    delete files["xl/worksheets/sheet1.xml"];
    const rel = files["xl/_rels/workbook.xml.rels"];
    rel.content = new TextDecoder()
      .decode(Uint8Array.from(rel.content as Uint8Array))
      .replace("worksheets/sheet1.xml", "worksheets/sheet9.xml");
    const after = captureLayout(book, f.template.sheetName);
    expect(after.cells).toEqual(before.cells);
    expect(after.pageSetup).toEqual(before.pageSetup);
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
    expect(
      f.chunks.every((c) => c.data.length <= MAX_TEMPLATE_CHUNK_BASE64),
    ).toBe(true);
    const legacyBytes = 128 * 1024;
    const raw = Buffer.from(f.raw);
    const legacyCount = Math.ceil(raw.length / legacyBytes);
    const { chunkBytes, ...legacyArchive } = a;
    expect(chunkBytes).toBeGreaterThan(legacyBytes);
    const legacyChunks = Array.from({ length: legacyCount }, (_, index) => ({
      ...f.chunks[0],
      index,
      total: legacyCount,
      data: raw
        .subarray(index * legacyBytes, (index + 1) * legacyBytes)
        .toString("base64"),
    }));
    await expect(
      restoreTemplateArchive(
        { ...legacyArchive, chunkCount: legacyCount },
        legacyChunks,
        f.template.id,
      ),
    ).resolves.toEqual(new Uint8Array(f.raw));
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
        f.chunks.map((c) => ({ ...c, index: 1 })),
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

describe("monthly acknowledgment in the original form", () => {
  it.each([
    ["MA-07 กดไส้กล่อง.xls", [5], true],
    ["MA-07 Palletizer.XLS", [5, 5], true],
    ["MA-07 Palletizer.XLS", [1, 1], false],
  ] as const)(
    "places an acknowledger image on every page in %s (images per page: %j, reviewed: %s)",
    async (file, expectedPdfImages, reviewed) => {
      vi.stubGlobal("fetch", publicFetch);
      const f = await originalFixture(file);
      const row = {
        ...f.signed.inspection,
        status: "Reviewed" as const,
        revision: 2,
      };
      const rows = reviewed ? [row] : [];
      const month = "2026-11";
      const snapshot = f.signed.byRole.acknowledger!;
      const monthlyId = f.template.id + "__" + month;
      const monthlyAcknowledgment = {
        ...snapshot,
        id: monthlyId + (reviewed ? "__1" : "__0"),
        monthlyId,
        month,
        machineId: row.machineId,
        templateVersionId: f.template.id,
        reviewed: reviewed
          ? { [row.date]: { id: row.id, revision: row.revision } }
          : {},
        signedAt: snapshot.signedAt!,
        signedBy: snapshot.userId,
        signedName: snapshot.displayName,
      };
      const context = { ...f.context, monthlyAcknowledgment };
      const wb = new ExcelJS.Workbook();
      await wb.xlsx.load(
        (await originalExcel(rows, f.template, month, context)) as never,
      );
      const images = wb.worksheets[0].getImages();
      expect(images).toHaveLength(
        expectedPdfImages.reduce<number>((sum, count) => sum + count, 0),
      );
      const slots = profileLayout(f.profile).mapping!.signatures.filter(
        (slot) => slot.role === "acknowledger",
      );
      for (const [i, slot] of slots.entries()) {
        const cell = wb.worksheets[0].getCell(slot.summaryCell);
        const ackImage = images[images.length - slots.length + i];
        expect(ackImage.range.tl.nativeRow).toBe(cell.fullAddress.row - 1);
        expect(ackImage.range.tl.nativeCol).toBeGreaterThanOrEqual(
          cell.fullAddress.col - 1,
        );
      }
      const pdf = await PDFDocument.load(
        await sourceFormPdf(rows, f.template, month, context),
      );
      expect(
        pdf
          .getPages()
          .map(
            (page) =>
              page.node
                .Resources()
                ?.lookupMaybe(PDFName.of("XObject"), PDFDict)
                ?.keys().length ?? 0,
          ),
      ).toEqual(expectedPdfImages);
      if (!reviewed) {
        const layout = profileLayout(f.profile);
        const firstSlot = layout.mapping!.signatures.find(
          (slot) => slot.role === "acknowledger",
        )!;
        layout.cells = layout.cells.filter(
          (cell) => cell.address !== firstSlot.summaryCell,
        );
        const fallback = await PDFDocument.load(
          await sourceFormPdf(rows, f.template, month, {
            ...context,
            profile: { ...f.profile, layoutJson: JSON.stringify(layout) },
          }),
        );
        expect(
          fallback
            .getPages()
            .map(
              (page) =>
                page.node
                  .Resources()
                  ?.lookupMaybe(PDFName.of("XObject"), PDFDict)
                  ?.keys().length ?? 0,
            ),
        ).toEqual([1, 1]);
      }
      await expect(
        originalExcel(
          [...rows, { ...row, date: month + "-04", id: "late-day" }],
          f.template,
          month,
          context,
        ),
      ).rejects.toThrow("ไม่ตรงกับฉบับ");
    },
  );
});
