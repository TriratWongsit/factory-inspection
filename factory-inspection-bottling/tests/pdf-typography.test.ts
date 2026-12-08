import { describe, expect, it, vi } from "vitest";
import fs from "node:fs";
import {
  PDFDocument,
  PDFName,
  PDFDict,
  PDFArray,
  PDFRawStream,
  decodePDFRawStream,
} from "pdf-lib";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import reference from "../src/data/reference.json";
import { composeMonthlyPdf, monthlyPdf } from "../src/lib/reports";
import {
  createAngsanaText,
  assertPdfPrintProfile,
  pdfTypographyStatus,
  PDF_HEADER_SIZE,
  PDF_RECORD_SIZE,
  type PdfText,
} from "../src/lib/pdf-typography";
import type { TemplateVersion } from "../src/types";
import {
  pdfPaper,
  paperCell,
  signaturePaperRect,
  reportMonthLabel,
} from "../src/lib/pdf-paper";
import { referenceSignatureMapping } from "../src/lib/signature-mapping";
import { newInspection } from "../src/services/repository";
const background = fs.readFileSync("docs/legacy/templates/robot-print-template.pdf"),
  t = reference.template as TemplateVersion;
describe("Angsana New PDF requirements", () => {
  it("accepts the verified Angsana background and rejects changed bytes", async () => {
    expect(pdfTypographyStatus()).toBe(true);
    await expect(assertPdfPrintProfile(background, t)).resolves.toBeUndefined();
    const changed = Uint8Array.from(background);
    changed[changed.length - 1] ^= 1;
    await expect(assertPdfPrintProfile(changed, t)).rejects.toThrow();
  });
  it("rejects legacy substituted fonts and missing embedded programs", async () => {
    await expect(
      createAngsanaText(
        await PDFDocument.load(
          fs.readFileSync("docs/legacy/robot-print-template-pre-angsana.pdf"),
        ),
      ),
    ).rejects.toThrow();
    await expect(
      createAngsanaText(await PDFDocument.create()),
    ).rejects.toThrow();
  });
  it("retains the supplied reference streams and page boxes without rescaling, including original page-number fonts", async () => {
    const source = await PDFDocument.load(
        fs.readFileSync("docs/reference/robot-layout-reference.pdf"),
      ),
      generated = await PDFDocument.load(background);
    const readStreams = (pdf: PDFDocument, index: number) => {
      const node = pdf.getPage(index).node,
        raw = node.lookup(PDFName.of("Contents"));
      const entries = raw instanceof PDFArray ? raw.asArray() : [raw];
      return entries.map((ref) =>
        Buffer.from(
          decodePDFRawStream(pdf.context.lookup(ref) as PDFRawStream).decode(),
        ).toString("hex"),
      );
    };
    for (const pi of [0, 1]) {
      expect(generated.getPage(pi).getMediaBox()).toEqual(
        source.getPage(pi).getMediaBox(),
      );
      expect(generated.getPage(pi).getCropBox()).toEqual(
        source.getPage(pi).getCropBox(),
      );
      for (const stream of readStreams(source, pi))
        expect(readStreams(generated, pi)).toContain(stream);
      const fonts = generated
        .getPage(pi)
        .node.Resources()!
        .lookup(PDFName.of("Font"), PDFDict);
      const names = fonts
        .keys()
        .map((key) =>
          fonts
            .lookup(key, PDFDict)
            .lookup(PDFName.of("BaseFont"), PDFName)
            .decodeText(),
        );
      expect(new Set(names)).toEqual(
        new Set(["AngsanaNew", "AngsanaNew-Bold", "Calibri", "Tahoma"]),
      );
      const row = pi === 0 ? 8 : 35,
        day1 = paperCell(pi, row, 7),
        day31 = paperCell(pi, row, 37);
      expect(day1.x).toBeCloseTo(467.4, 3);
      expect(day1.width).toBeCloseTo(16.44, 3);
      expect(day31.x + day31.width).toBeCloseTo(977.04, 3);
      expect(day1.height).toBeCloseTo(pi === 0 ? 25.56 : 35.76, 3);
    }
  });
  it("uses actual Angsana glyph shaping and refuses to shrink overflowing Thai text", async () => {
    const pdf = await PDFDocument.load(background),
      renderer = await createAngsanaText(pdf);
    expect(() =>
      renderer.draw(pdf.getPage(0), "ทดสอบสระและวรรณยุกต์ กิ่ กี้ กื้ กุ์", {
        x: 40,
        y: 40,
        size: 12,
        maxWidth: 1,
      }),
    ).toThrow();
    expect(renderer.wrap("กี้กี้กี้กี้", 12, 20).join("")).toBe("กี้กี้กี้กี้");
  });
  it("shrinks a cramped PDF cell without losing text or changing text that fits", async () => {
    const pdf = await PDFDocument.load(background);
    const renderer = await createAngsanaText(pdf);
    const draw = vi.spyOn(renderer, "draw");
    const page = pdf.getPage(0);
    const lines = ["สายพาน Belt ลำเลียงกล่อง", "(ด้านในเครื่อง)"];
    const text = lines.join("\n");
    const box = { left: 10, top: 10, right: 135, bottom: 18 };
    expect(() => renderer.drawBox(page, text, box, { size: 6.58 })).toThrow();
    expect(draw).not.toHaveBeenCalled();
    renderer.drawBox(page, text, box, { size: 6.58, shrinkToFit: true });
    expect(draw.mock.calls.map(([, line]) => line)).toEqual(lines);
    expect(draw.mock.calls.every(([, , options]) => options.size < 6.58)).toBe(
      true,
    );
    draw.mockClear();
    renderer.drawBox(
      page,
      text,
      { ...box, bottom: 40 },
      { size: 6.58, shrinkToFit: true },
    );
    expect(draw.mock.calls.map(([, , options]) => options.size)).toEqual([
      6.58, 6.58,
    ]);
  });
  it("anchors signatures to the original Excel rows and day columns on both F14 pages", () => {
    const mapping = referenceSignatureMapping(t);
    for (const pi of [0, 1]) {
      for (const role of ["operator", "reviewer"] as const) {
        for (const day of [1, 15, 31]) {
          const cell = paperCell(
            pi,
            mapping.pages[pi].roles[role].row + 1,
            6 + day,
          );
          const box = signaturePaperRect(mapping, pi, role, day);
          expect(box.x).toBeGreaterThan(cell.x);
          expect(box.y).toBeGreaterThan(cell.y);
          expect(box.x + box.width).toBeLessThan(cell.x + cell.width);
          expect(box.y + box.height).toBeLessThan(cell.y + cell.height);
        }
      }
      expect(() =>
        signaturePaperRect(mapping, pi, "acknowledger", 1),
      ).toThrow();
      for (const role of ["operator", "reviewer", "acknowledger"] as const) {
        const cell = paperCell(pi, mapping.pages[pi].roles[role].row, 4);
        const summary = signaturePaperRect(mapping, pi, role);
        expect(summary.x).toBeGreaterThan(cell.x);
        expect(summary.y).toBeGreaterThanOrEqual(cell.y);
      }
    }
    expect(reportMonthLabel("2026-11")).toBe("ประจำเดือน พฤศจิกายน พ.ศ. 2569");
    expect(reportMonthLabel()).not.toContain("\n");
  });
  it("requests measured reference point sizes without scaling or placeholder marks", async () => {
    const sizes: number[] = [],
      texts: string[] = [];
    const factory = async (): Promise<PdfText> => ({
      draw(_p, text, o) {
        texts.push(text);
        sizes.push(o.size);
      },
      drawBox(_p, text, _b, o) {
        texts.push(text);
        sizes.push(o.size);
      },
      wrap(text) {
        return [text];
      },
      width(text, size) {
        return text.length * size * 0.4;
      },
    });
    const d = newInspection(
      reference.machine,
      t,
      {
        uid: "qa",
        name: "QA",
        roles: ["operator"],
        admin: false,
        active: true,
      },
      "2026-11-03",
    );
    d.results = t.items.map((i) => ({
      itemId: i.id,
      value: "/",
      minutes: i.minutes,
      note: "",
    }));
    d.status = "Submitted";
    await composeMonthlyPdf(background, [d], t, "2026-11", factory);
    expect(PDF_HEADER_SIZE).toBe(9.593625);
    expect(PDF_RECORD_SIZE).toBe(8.274525);
    expect(new Set(sizes)).toEqual(new Set([9.593625, 8.274525]));
    expect(texts.join(" ")).not.toMatch(
      /BLANK TEMPLATE|Symbol \/ X|NOT COMPLETED|INSPECTION AUDIT APPENDIX/,
    );
    expect(texts.filter((v) => v === "/")).toHaveLength(16);
  });
  it("regenerates two F14 Angsana pages without extra footers and preserves every original Thai legend/text and page size", async () => {
    const cleaned = await monthlyPdf(background, [], t, "2026-11");
    const raw = await PDFDocument.load(cleaned),
      prefs = raw.catalog.lookup(PDFName.of("ViewerPreferences"), PDFDict);
    expect(prefs.lookup(PDFName.of("PrintScaling"), PDFName).decodeText()).toBe(
      "None",
    );
    const originalTask = getDocument({
        data: Uint8Array.from(background),
        useSystemFonts: false,
      }),
      outputTask = getDocument({
        data: Uint8Array.from(cleaned),
        useSystemFonts: false,
      });
    const original = await originalTask.promise,
      output = await outputTask.promise;
    try {
      expect(output.numPages).toBe(2);
      for (let i = 1; i <= 2; i++) {
        const a = await original.getPage(i),
          b = await output.getPage(i);
        const read = async (p: typeof a) =>
          (await p.getTextContent()).items
            .map((v) => ("str" in v ? v.str : ""))
            .join(" ");
        const content = await read(b);
        expect(content.startsWith(await read(a))).toBe(true);
        expect(content).not.toMatch(
          /BLANK TEMPLATE|Symbol \/ X;|small number = actual minutes/,
        );
        expect(content).toContain("X");
        expect(content).toContain("/");
        expect(b.getViewport({ scale: 1 }).width).toBeCloseTo(pdfPaper.width);
        expect(b.getViewport({ scale: 1 }).height).toBeCloseTo(pdfPaper.height);
      }
      fs.mkdirSync("docs/qa", { recursive: true });
      fs.writeFileSync("docs/qa/angsana-blank-report.pdf", cleaned);
    } finally {
      await originalTask.destroy();
      await outputTask.destroy();
    }
  });
});
