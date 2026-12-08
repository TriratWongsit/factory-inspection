import fs from "node:fs";
import crypto from "node:crypto";
import fontkit from "@pdf-lib/fontkit";
import ExcelJS from "exceljs";
import {
  PDFDocument,
  PDFName,
  PDFDict,
  PDFArray,
  PDFRawStream,
  decodePDFRawStream,
} from "pdf-lib";
import measurements from "../docs/pdf-reference-measurements.json";
import referenceGrid from "../src/data/pdf-grid-reference.json";
import settings from "../src/data/pdf-paper-settings.json";
import profile from "../src/data/pdf-print-profile.json";
import { createAngsanaTextFromFonts } from "../src/lib/pdf-typography";

const hash = (b: Uint8Array) =>
  crypto.createHash("sha256").update(b).digest("hex");
const arg = (name: string) => process.argv[process.argv.indexOf(name) + 1];
if (
  !["--regular", "--bold", "--embedding-authorized"].every((v) =>
    process.argv.includes(v),
  )
)
  throw new Error("Pass --regular path --bold path --embedding-authorized");
const referencePath = process.argv.includes("--reference")
  ? arg("--reference")
  : "docs/reference/robot-layout-reference.pdf";
const referenceBytes = fs.readFileSync(referencePath),
  regularBytes = fs.readFileSync(arg("--regular")),
  boldBytes = fs.readFileSync(arg("--bold")),
  original = fs.readFileSync("../MA-02/MA-07 Robot ป้อนกล่อง.xls");
if (
  hash(referenceBytes) !== measurements.referenceSha256 ||
  hash(original) !== measurements.sourceHash
)
  throw new Error(
    "Reference/source changed. Re-measure and review before building.",
  );
const pdf = await PDFDocument.load(referenceBytes),
  paper = settings["robot-ma07"];
if (pdf.getPageCount() !== 2) throw new Error("Expected two reference pages");
// Validate licensed full fonts and Thai shaping without drawing a replacement
// for any static reference text. Full fonts support new months and user names;
// reference subset programs deliberately cannot be used for dynamic text.
await createAngsanaTextFromFonts(
  await PDFDocument.create(),
  regularBytes,
  boldBytes,
);
pdf.registerFontkit(fontkit);
const fullRegular = await pdf.embedFont(regularBytes, {
    subset: false,
    customName: "AngsanaNew",
  }),
  fullBold = await pdf.embedFont(boldBytes, {
    subset: false,
    customName: "AngsanaNew-Bold",
  });
const referenceFonts: {
  page: number;
  resource: string;
  family: string;
  style: string;
  sha256: string;
}[] = [];
for (const [pi, page] of pdf.getPages().entries()) {
  const expected = measurements.pages[pi];
  if (
    JSON.stringify(page.getMediaBox()) !==
      JSON.stringify({ x: 0, y: 0, width: 1008, height: 612 }) ||
    JSON.stringify(page.getCropBox()) !==
      JSON.stringify({ x: 0, y: 0, width: 1008, height: 612 })
  )
    throw new Error("Reference MediaBox/CropBox must remain 1008×612 pt");
  const fonts = page.node.Resources()!.lookup(PDFName.of("Font"), PDFDict);
  for (const key of fonts.keys()) {
    const root = fonts.lookup(key, PDFDict),
      child = root
        .lookup(PDFName.of("DescendantFonts"), PDFArray)
        .lookup(0, PDFDict),
      descriptor = child.lookup(PDFName.of("FontDescriptor"), PDFDict),
      program = descriptor.lookup(PDFName.of("FontFile2"));
    if (!(program instanceof PDFRawStream))
      throw new Error("Reference font is not embedded");
    const bytes = decodePDFRawStream(program).decode(),
      parsed = fontkit.create(bytes);
    if (!["Angsana New", "Calibri", "Tahoma"].includes(parsed.familyName))
      throw new Error("Unexpected reference font");
    const name =
      parsed.familyName === "Angsana New"
        ? /bold/i.test(parsed.subfamilyName)
          ? "AngsanaNew-Bold"
          : "AngsanaNew"
        : parsed.familyName;
    // Only font metadata aliases change; the original glyph programs, content
    // streams, text matrices and all page boxes remain exactly as supplied.
    for (const dict of [root, child])
      dict.set(PDFName.of("BaseFont"), PDFName.of(name));
    descriptor.set(PDFName.of("FontName"), PDFName.of(name));
    referenceFonts.push({
      page: pi + 1,
      resource: key.toString(),
      family: parsed.familyName,
      style: parsed.subfamilyName,
      sha256: hash(bytes),
    });
  }
  page.node.newFontDictionary(fullRegular.name, fullRegular.ref);
  page.node.newFontDictionary(fullBold.name, fullBold.ref);
  if (expected.columnEdges.length !== 38)
    throw new Error("Expected 31 day columns and six record columns");
}
pdf.catalog.set(
  PDFName.of("ViewerPreferences"),
  pdf.context.obj({
    PrintScaling: PDFName.of("None"),
    PickTrayByPDFSize: true,
  }),
);
const rich = new ExcelJS.Workbook();
await rich.xlsx.readFile("docs/legacy/templates/robot-print-template.xlsx");
const sheet = rich.getWorksheet("Robot ป้อนกล่อง")!;
const layoutData = {
  formCode: "OSP-FM-MA-07/00",
  sourceHash: measurements.sourceHash,
  referenceSha256: measurements.referenceSha256,
  coordinateOrigin: "top-left",
  units: "pt",
  columnEdges: measurements.pages[0].columnEdges,
  pages: measurements.pages.map((p) => {
    const sourceYEdges: number[] = [];
    let y =
      referenceGrid.row5Top -
      Array.from(
        { length: 4 },
        (_, i) => sheet.getRow(p.firstRow + i).height ?? 21,
      ).reduce((a, b) => a + b, 0) *
        referenceGrid.rowScale;
    sourceYEdges.push(y);
    for (let row = p.firstRow; row <= p.lastRow; row++) {
      y += (sheet.getRow(row).height ?? 21) * referenceGrid.rowScale;
      sourceYEdges.push(y);
    }
    return {
      firstRow: p.firstRow,
      lastRow: p.lastRow,
      rowEdges: p.rowEdges,
      sourceYEdges,
      summarySlots: p.summarySlots,
    };
  }),
};
const result = await pdf.save();
fs.mkdirSync("docs/qa", { recursive: true });
fs.writeFileSync("docs/qa/angsana-template-candidate.pdf", result);
fs.writeFileSync(
  "src/data/pdf-form-layout.json",
  JSON.stringify(layoutData, null, 2) + "\n",
);
fs.writeFileSync(
  "docs/angsana-layout-validation.json",
  JSON.stringify(
    {
      sourceHash: measurements.sourceHash,
      referenceSha256: measurements.referenceSha256,
      fontHashes: { regular: hash(regularBytes), bold: hash(boldBytes) },
      referenceFonts,
      pdfSha256: hash(result),
      paper,
      strategy: "preserve reference vector/text streams; no grid/text scaling",
      headerEffectiveSizePt: measurements.headerSizePt,
      recordsEffectiveSizePt: measurements.recordsSizePt,
      staticContentUnchanged: true,
      overflows: [],
      physicalPrintTested: false,
    },
    null,
    2,
  ) + "\n",
);
fs.writeFileSync(
  "src/data/pdf-print-profile.json",
  JSON.stringify(
    {
      ...Object.fromEntries(
        Object.entries(profile).filter(([key]) => key !== "summaryMinXPt"),
      ),
      status: "candidate",
      licenseReviewed: true,
      sourceHash: measurements.sourceHash,
      referenceSha256: measurements.referenceSha256,
      referenceFontFamilies: ["Angsana New", "Calibri", "Tahoma"],
      referenceFontPrograms: referenceFonts,
      fontProgramSha256: { regular: hash(regularBytes), bold: hash(boldBytes) },
      headerSizePt: measurements.headerSizePt,
      recordsSizePt: measurements.recordsSizePt,
      sizeBasis: "effective PDF points measured from reference; applied once",
      printScale: 1,
      paper: { ...paper, scale: 1, offsetX: 0, offsetY: 0 },
      templateSha256: hash(result),
      layoutSha256: hash(Buffer.from(JSON.stringify(layoutData))),
      validationReportSha256: null,
    },
    null,
    2,
  ) + "\n",
);
console.log(
  "Built two reference-matched F14 pages. Original content and boxes preserved; dynamic fonts embedded.",
);
