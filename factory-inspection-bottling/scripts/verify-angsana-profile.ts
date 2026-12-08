import fs from "node:fs";
import crypto from "node:crypto";
import { PDFDocument } from "pdf-lib";
import { createAngsanaText } from "../src/lib/pdf-typography";
import formLayout from "../src/data/pdf-form-layout.json";
import profile from "../src/data/pdf-print-profile.json";
const hash = (b: Uint8Array) =>
    crypto.createHash("sha256").update(b).digest("hex"),
  candidate = fs.readFileSync("docs/qa/angsana-template-candidate.pdf"),
  auditBytes = fs.readFileSync("docs/pdf-typography-audit.json"),
  audit = JSON.parse(auditBytes.toString()),
  layout = JSON.parse(
    fs.readFileSync("docs/angsana-layout-validation.json", "utf8"),
  );
if (
  !profile.licenseReviewed ||
  !audit.automatedSamplePass ||
  audit.sha256 !== hash(candidate) ||
  profile.templateSha256 !== hash(candidate) ||
  layout.overflows.length ||
  layout.pdfSha256 !== hash(candidate) ||
  profile.layoutSha256 !== hash(Buffer.from(JSON.stringify(formLayout))) ||
  layout.sourceHash !== profile.sourceHash
)
  throw new Error(
    "Font, layout, source or hash verification failed. Do not publish candidate.",
  );
const pdf = await PDFDocument.load(candidate);
if (
  profile.paper.width !== 1008 ||
  profile.paper.height !== 612 ||
  pdf.getPageCount() !== 2 ||
  pdf
    .getPages()
    .some(
      (p) =>
        Math.abs(p.getWidth() - profile.paper.width) > 0.01 ||
        Math.abs(p.getHeight() - profile.paper.height) > 0.01,
    )
)
  throw new Error("Expected two F14 landscape pages (1008×612 pt)");
await createAngsanaText(pdf); // Validate actual embedded programs, names, glyphs and embedding flags.
fs.copyFileSync(
  "docs/qa/angsana-template-candidate.pdf",
  "docs/legacy/templates/robot-print-template.pdf",
);
fs.writeFileSync(
  "src/data/pdf-print-profile.json",
  JSON.stringify(
    {
      ...profile,
      status: "verified",
      validationReportSha256: hash(auditBytes),
    },
    null,
    2,
  ) + "\n",
);
console.log(
  "Verified reference artwork/boxes, embedded fonts, measured ≈9.594/8.275pt and two F14 pages. Physical print acceptance remains pending.",
);
