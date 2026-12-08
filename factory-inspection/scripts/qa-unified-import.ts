import { captureLayout } from "../src/lib/source-layout";
import fs from "node:fs";
import { PDFDocument } from "pdf-lib";
import { createCanvas } from "@napi-rs/canvas";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import {
  readWorkbook,
  detectMetadata,
  parseSheet,
  defaultMapping,
  templateIdentity,
} from "../src/lib/excel";
import { buildPrintProfile } from "../src/lib/print-profile";
import { printProfilePreview, draftProfilePdf } from "../src/lib/print-preview";
import { monthlyPdf } from "../src/lib/reports";
import { createAngsanaText } from "../src/lib/pdf-typography";
import { localDate } from "../src/lib/workflow";
import reference from "../src/data/reference.json";
import crypto from "node:crypto";
import type { TemplateVersion } from "../src/types";
const background = fs.readFileSync("public/templates/robot-print-template.pdf");
globalThis.fetch = async (input: RequestInfo | URL) =>
  new Response(
    fs.readFileSync("public" + String(input).split("?")[0]),
  ) as Response;
const output = "output/pdf",
  qa = "docs/qa/unified-import";
fs.mkdirSync(output, { recursive: true });
fs.mkdirSync(qa, { recursive: true });
const t = reference.template as TemplateVersion,
  robotBytes = fs.readFileSync("public/templates/robot-original.xls"),
  robotBook = readWorkbook(
    robotBytes.buffer.slice(
      robotBytes.byteOffset,
      robotBytes.byteOffset + robotBytes.length,
    ),
  ),
  profile = buildPrintProfile(
    t,
    reference.machine,
    captureLayout(robotBook, t.sheetName),
  );
const robot = await printProfilePreview(profile, t),
  baseline = await monthlyPdf(background, [], t, localDate().slice(0, 7));
fs.writeFileSync(output + "/unified-robot-preview.pdf", robot);
const b = fs.readFileSync("../MA-02/MA-07 Erector.xls"),
  w = readWorkbook(b.buffer.slice(b.byteOffset, b.byteOffset + b.length)),
  sheet = w.SheetNames.find((_, i) => !w.Workbook?.Sheets?.[i]?.Hidden)!,
  meta = detectMetadata(w.Sheets[sheet]);
const other: TemplateVersion = {
  ...t,
  id: "",
  machineId: meta.assetCode,
  formCode: meta.formCode,
  sheetName: sheet,
  sourceHash: crypto.createHash("sha256").update(b).digest("hex"),
  sourceFile: "MA-07 Erector.xls",
  items: parseSheet(w.Sheets[sheet], defaultMapping),
  printProfile: "unverified",
};
other.id = templateIdentity(other);
const draft = buildPrintProfile(other, undefined, captureLayout(w, sheet)),
  source = await PDFDocument.load(background),
  erector = await draftProfilePdf(JSON.parse(JSON.stringify(draft)), (pdf) =>
    createAngsanaText(pdf, source),
  );
fs.writeFileSync(output + "/unified-erector-draft.pdf", erector);
async function render(bytes: Uint8Array, prefix: string) {
  const doc = await getDocument({
      data: Uint8Array.from(bytes),
      isEvalSupported: false,
      useSystemFonts: false,
    }).promise,
    images: Uint8ClampedArray[] = [];
  for (let i = 1; i <= doc.numPages; i++) {
    const page = await doc.getPage(i),
      v = page.getViewport({ scale: 1.3 }),
      canvas = createCanvas(Math.ceil(v.width), Math.ceil(v.height)),
      context = canvas.getContext("2d");
    await page.render({
      canvas: canvas as never,
      canvasContext: context as never,
      viewport: v,
    }).promise;
    fs.writeFileSync(`${qa}/${prefix}-${i}.png`, canvas.toBuffer("image/png"));
    images.push(context.getImageData(0, 0, canvas.width, canvas.height).data);
  }
  await doc.cleanup();
  return images;
}
const before = await render(baseline, "robot-before"),
  after = await render(robot, "robot-after"),
  otherImages = await render(erector, "erector-draft");
const differences = before.map((pixels, i) => {
  let different = 0;
  for (let n = 0; n < pixels.length; n++)
    if (pixels[n] !== after[i][n]) different++;
  return different;
});
if (differences.some(Boolean) || after.length !== 2)
  throw Error("Robot raster regression");
const proof = {
  checkedAt: new Date().toISOString(),
  robot: {
    status: profile.status,
    pageCount: after.length,
    size: { width: 1008, height: 612 },
    changedRasterChannelsPerPage: differences,
    reference: "existing monthlyPdf using approved background",
    sourceRows: JSON.parse(profile.layoutJson).rows.length,
  },
  erector: {
    status: draft.status,
    items: other.items.length,
    pageCount: otherImages.length,
    savedProfileRendersWithoutExcelUpload: true,
  },
  notes: [
    "Robot before/after generated for the same system month; no checklist/result data changed",
    "Erector is an unverified preview, not a production-ready print profile",
    "Existing signed PDF and Excel regression suites are tested separately",
  ],
};
fs.writeFileSync(
  "docs/unified-import-pdf-qa.json",
  JSON.stringify(proof, null, 2) + "\n",
);
console.log(JSON.stringify(proof, null, 2));
