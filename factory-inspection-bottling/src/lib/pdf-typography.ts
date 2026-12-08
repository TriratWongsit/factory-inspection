import type { Font } from "@pdf-lib/fontkit";
import {
  PDFDocument,
  PDFDict,
  PDFArray,
  PDFName,
  PDFRawStream,
  PDFHexString,
  PDFOperator,
  PDFOperatorNames,
  decodePDFRawStream,
  beginText,
  endText,
  pushGraphicsState,
  popGraphicsState,
  setFontAndSize,
  setTextMatrix,
  showText,
  setFillingColor,
  rgb,
  type PDFPage,
  type Color,
} from "pdf-lib";
import layout from "../data/pdf-form-layout.json";
import profile from "../data/pdf-print-profile.json";
import type { TemplateVersion } from "../types";
import { PdfTextOverflowError, positionTextBlock } from "./pdf-cell-layout";

export const PDF_FONT_RESOURCE_URL = "/fonts/pdf-font-resources.pdf";

export const PDF_HEADER_SIZE = 9.593625;
export const PDF_RECORD_SIZE = 8.274525;
export const PDF_TEMPLATE_URL = `/templates/robot-print-template.pdf?v=${profile.templateSha256 ?? "pending"}`;
export const PDF_FONT_SETUP_MESSAGE =
  "ยังไม่มีพื้นหลังและฟอนต์ที่ตรวจเทียบกับ PDF อ้างอิงแล้ว กรุณาจัดเตรียมไฟล์ฟอนต์ Regular/Bold พร้อมสิทธิ์ฝังฟอนต์ก่อน ระบบจะไม่ใช้ฟอนต์อื่นแทน";

export interface PdfText {
  draw(
    page: PDFPage,
    text: string,
    options: {
      x: number;
      y: number;
      size: number;
      bold?: boolean;
      maxWidth?: number;
      color?: Color;
      align?: "center" | "left" | "right";
    },
  ): void;
  wrap(text: string, size: number, maxWidth: number): string[];
  /** Advance width of one line of regular text, in points. */
  width(text: string, size: number): number;
  drawBox(
    page: PDFPage,
    text: string,
    box: { left: number; top: number; right: number; bottom: number },
    options: {
      size: number;
      bold?: boolean;
      horizontal?: "left" | "center" | "right";
      vertical?: "top" | "center" | "bottom";
      wrap?: boolean;
      paddingX?: number;
      paddingY?: number;
      shrinkToFit?: boolean;
      color?: Color;
    },
  ): void;
}
export function pdfTypographyStatus() {
  return (
    profile.status === "verified" &&
    profile.licenseReviewed === true &&
    profile.family === "Angsana New" &&
    profile.headerSizePt === PDF_HEADER_SIZE &&
    profile.recordsSizePt === PDF_RECORD_SIZE &&
    profile.printScale === 1 &&
    typeof profile.layoutSha256 === "string" &&
    typeof profile.templateSha256 === "string" &&
    typeof profile.validationReportSha256 === "string"
  );
}
export async function assertPdfPrintProfile(
  bytes: Uint8Array,
  t: TemplateVersion,
) {
  if (!pdfTypographyStatus()) throw new Error(PDF_FONT_SETUP_MESSAGE);
  const digest = await crypto.subtle.digest(
      "SHA-256",
      Uint8Array.from(bytes).buffer,
    ),
    hash = Array.from(new Uint8Array(digest), (b) =>
      b.toString(16).padStart(2, "0"),
    ).join("");
  const layoutDigest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(JSON.stringify(layout)),
  );
  const layoutHash = Array.from(new Uint8Array(layoutDigest), (b) =>
    b.toString(16).padStart(2, "0"),
  ).join("");
  if (
    hash !== profile.templateSha256 ||
    t.sourceHash !== profile.sourceHash ||
    layoutHash !== profile.layoutSha256
  )
    throw new Error(
      "พื้นหลัง PDF ไม่ตรงกับฉบับ Angsana New ที่ตรวจรับ ห้ามใช้พื้นหลังหรือพิกัดอื่นแทน",
    );
}

export async function embeddedPrograms(pdf: PDFDocument) {
  const programs = new Map<string, Uint8Array>();
  const known = profile.referenceFontPrograms;
  for (const page of pdf.getPages()) {
    const fonts = page.node.Resources()?.lookup(PDFName.of("Font"), PDFDict);
    if (!fonts) throw new Error("PDF ไม่มีข้อมูลฟอนต์ที่ตรวจสอบได้");
    for (const key of fonts.keys()) {
      const root = fonts.lookup(key, PDFDict),
        name =
          root.lookupMaybe(PDFName.of("BaseFont"), PDFName)?.decodeText() ?? "";
      if (!/^(AngsanaNew(?:-Bold)?|Calibri|Tahoma)$/.test(name))
        throw new Error(`PDF มีฟอนต์ที่ไม่ตรงต้นฉบับ: ${name}`);
      const descendants = root.lookupMaybe(
          PDFName.of("DescendantFonts"),
          PDFArray,
        ),
        font = descendants ? descendants.lookup(0, PDFDict) : root,
        descriptor = font.lookupMaybe(PDFName.of("FontDescriptor"), PDFDict),
        reference =
          descriptor?.get(PDFName.of("FontFile2")) ??
          descriptor?.get(PDFName.of("FontFile3")),
        program = reference ? pdf.context.lookup(reference) : undefined;
      if (!(program instanceof PDFRawStream))
        throw new Error(`ฟอนต์ไม่ได้ฝังใน PDF: ${name}`);
      const bytes = decodePDFRawStream(program).decode(),
        digest = await crypto.subtle.digest(
          "SHA-256",
          Uint8Array.from(bytes).buffer,
        ),
        hash = Array.from(new Uint8Array(digest), (b) =>
          b.toString(16).padStart(2, "0"),
        ).join("");
      const weight =
        name === "AngsanaNew"
          ? "regular"
          : name === "AngsanaNew-Bold"
            ? "bold"
            : undefined;
      if (weight && hash === profile.fontProgramSha256[weight])
        programs.set(name, bytes);
      else if (!known.some((f) => f.sha256 === hash))
        throw new Error(`โปรแกรมฟอนต์ไม่ตรงฉบับตรวจรับ: ${name}`);
      else programs.set(name, bytes);
      // Calibri/Tahoma are retained only for the reference page numbers. They
      // are never selected as replacements for dynamic Thai text.
    }
  }
  return programs;
}

function checkFont(
  bytes: Uint8Array,
  engine: { create(bytes: Uint8Array): Font },
): Font {
  const parsed = engine.create(bytes);
  if (parsed.familyName !== "Angsana New")
    throw new Error("ชื่อในไฟล์ฟอนต์ไม่ใช่ Angsana New");
  const required =
    "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789/ Xปุ่มตรวจเช็คเครื่องจักรน้ำผู้รับผิดชอบกิ่กี้กื้กุ์";
  if (
    [...required].some((c) => !parsed.hasGlyphForCodePoint(c.codePointAt(0)!))
  )
    throw new Error(
      "ฟอนต์ Angsana New ไม่ครบ glyph ภาษาไทย/สระ/วรรณยุกต์ ต้องฝังโปรแกรมฟอนต์เต็ม",
    );
  // OS/2 fsType is an additional technical check, not a license grant.
  const data = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  for (let i = 0; i < data.getUint16(4); i++) {
    const at = 12 + i * 16;
    if (String.fromCharCode(...bytes.subarray(at, at + 4)) !== "OS/2") continue;
    const offset = data.getUint32(at + 8),
      fsType = data.getUint16(offset + 8);
    if (fsType & (0x0002 | 0x0200))
      throw new Error("ข้อกำหนดในไฟล์ฟอนต์ไม่อนุญาตการฝัง outline นี้");
  }
  return parsed;
}
export async function createAngsanaText(
  pdf: PDFDocument,
  fontSource: PDFDocument = pdf,
): Promise<PdfText> {
  const programs = await embeddedPrograms(fontSource),
    regularBytes = [...programs].find(([n]) =>
      /^AngsanaNew(?:[-,]?Regular)?$/i.test(n),
    )?.[1],
    boldBytes = [...programs].find(([n]) =>
      /^AngsanaNew[-,]?Bold$/i.test(n),
    )?.[1];
  if (!regularBytes || !boldBytes) throw new Error(PDF_FONT_SETUP_MESSAGE);
  return createAngsanaTextFromFonts(pdf, regularBytes, boldBytes);
}
export async function createAngsanaTextFromFonts(
  pdf: PDFDocument,
  regularBytes: Uint8Array,
  boldBytes: Uint8Array,
): Promise<PdfText> {
  return createSourceFontText(pdf, regularBytes, boldBytes, "Angsana New");
}
export async function createSourceFontText(
  pdf: PDFDocument,
  regularBytes: Uint8Array,
  boldBytes: Uint8Array,
  family: string,
): Promise<PdfText> {
  const { default: fontkit } = await import("@pdf-lib/fontkit");
  const regular =
      family === "Angsana New"
        ? checkFont(regularBytes, fontkit)
        : fontkit.create(regularBytes),
    bold =
      family === "Angsana New"
        ? checkFont(boldBytes, fontkit)
        : fontkit.create(boldBytes);
  if (regular.familyName !== family)
    throw Error(`ไม่มีฟอนต์ ${family} ที่ได้รับอนุญาต ไม่ใช้ฟอนต์อื่นแทน`);
  if (
    family === "Angsana New" &&
    (/bold/i.test(regular.subfamilyName ?? "") ||
      !/bold/i.test(bold.subfamilyName ?? ""))
  )
    throw new Error(
      "ฟอนต์ Regular/Bold ไม่ตรงกับน้ำหนักที่ระบุ ต้องใช้ไฟล์จริง ห้ามสร้างตัวหนาจำลอง",
    );
  pdf.registerFontkit(fontkit);
  const embedded = {
    regular: await pdf.embedFont(regularBytes, {
      subset: false,
      customName: family.replaceAll(" ", ""),
    }),
    bold: await pdf.embedFont(boldBytes, {
      subset: false,
      customName: family.replaceAll(" ", "") + "-Bold",
    }),
  };
  const measure = (text: string, size: number) =>
    (regular.layout(text).positions.reduce((x, p) => x + p.xAdvance, 0) *
      size) /
    regular.unitsPerEm;
  const pageFonts = new WeakMap<PDFPage, Map<string, PDFName>>();
  const renderer: PdfText = {
    width: measure,
    drawBox(page, text, box, options) {
      let size = options.size;
      const layout = () =>
        positionTextBlock(
          options.bold ? bold : regular,
          text,
          size,
          box,
          options.horizontal ?? "center",
          options.wrap ?? true,
          options.paddingX ?? 1,
          options.paddingY ?? 1,
          options.vertical ?? "center",
        );
      let positioned;
      for (;;) {
        try {
          positioned = layout();
          break;
        } catch (error) {
          if (
            !options.shrinkToFit ||
            !(error instanceof PdfTextOverflowError) ||
            size <= 0.5
          )
            throw error;
          size = Math.max(0.5, size * 0.95);
        }
      }
      for (const line of positioned.placements)
        renderer.draw(page, line.text, {
          x: line.x,
          y: page.getHeight() - line.baselineTop,
          size,
          bold: options.bold,
          color: options.color,
          maxWidth: box.right - box.left - 2 * (options.paddingX ?? 1),
        });
    },
    draw(page, text, options) {
      const source = options.bold ? bold : regular,
        font = options.bold ? embedded.bold : embedded.regular,
        run = source.layout(text),
        scale = options.size / source.unitsPerEm,
        width = run.positions.reduce((x, p) => x + p.xAdvance, 0) * scale;
      if (run.glyphs.some((g) => g.id === 0))
        throw new Error("ข้อความมี glyph ที่ไม่มีใน Angsana New");
      if (options.maxWidth !== undefined && width > options.maxWidth + 0.01)
        throw new Error(
          `ข้อความเกินกรอบที่ ${options.size} pt กรุณาตรวจ Layout; ระบบไม่ลดขนาดหรือบีบตัวอักษร`,
        );
      let keys = pageFonts.get(page);
      if (!keys) {
        keys = new Map();
        pageFonts.set(page, keys);
      }
      let key = keys.get(font.name);
      if (!key) {
        key = page.node.newFontDictionary(font.name, font.ref);
        keys.set(font.name, key);
      }
      let x =
          options.align === "center"
            ? options.x - width / 2
            : options.align === "right"
              ? options.x - width
              : options.x,
        y = options.y;
      page.pushOperators(
        pushGraphicsState(),
        PDFOperator.of(PDFOperatorNames.BeginMarkedContentSequence, [
          PDFName.of("Span"),
          pdf.context
            .obj({ ActualText: PDFHexString.fromText(text) })
            .toString(),
        ]),
        beginText(),
        setFontAndSize(key, options.size),
        setFillingColor(options.color ?? rgb(0, 0, 0)),
      );
      run.glyphs.forEach((glyph, i) => {
        const pos = run.positions[i];
        page.pushOperators(
          setTextMatrix(
            1,
            0,
            0,
            1,
            x + pos.xOffset * scale,
            y + pos.yOffset * scale,
          ),
          showText(PDFHexString.of(glyph.id.toString(16).padStart(4, "0"))),
        );
        x += pos.xAdvance * scale;
        y += pos.yAdvance * scale;
      });
      page.pushOperators(
        endText(),
        PDFOperator.of(PDFOperatorNames.EndMarkedContent),
        popGraphicsState(),
      );
    },
    wrap(text, size, maxWidth) {
      const lines: string[] = [];
      for (const paragraph of text.split("\n")) {
        let line = "";
        for (const { segment } of new Intl.Segmenter("th", {
          granularity: "grapheme",
        }).segment(paragraph)) {
          if (measure(line + segment, size) > maxWidth && line) {
            lines.push(line);
            line = "";
          }
          if (measure(segment, size) > maxWidth)
            throw new Error("กรอบข้อความเล็กกว่าตัวอักษร ห้ามย่อฟอนต์");
          line += segment;
        }
        lines.push(line);
      }
      return lines;
    },
  };
  return renderer;
}
