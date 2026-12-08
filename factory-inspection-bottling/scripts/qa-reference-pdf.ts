// Exercise the production exporter without reading or writing Firestore.
import fs from "node:fs";
import { PDFDocument } from "pdf-lib";
import reference from "../src/data/reference.json";
import type { TemplateVersion } from "../src/types";
import { monthlyPdf } from "../src/lib/reports";
import { referenceSignatureMapping } from "../src/lib/signature-mapping";
import { newInspection } from "../src/services/repository";
import { signedFixture } from "../tests/signature-fixture";

const t = reference.template as TemplateVersion,
  background = fs.readFileSync("docs/legacy/templates/robot-print-template.pdf");
const draft = newInspection(
  reference.machine,
  t,
  {
    uid: "qa-operator",
    name: "QA Operator",
    roles: ["operator"],
    admin: false,
    active: true,
  },
  "2026-11-03",
);
draft.results = t.items.map((item) => ({
  itemId: item.id,
  value: item.order === 11 ? ("X" as const) : ("/" as const),
  minutes: item.minutes,
  note:
    item.order === 11
      ? "ข้อมูลสังเคราะห์เพื่อทดสอบตำแหน่ง ไม่ใช่ผลตรวจจริง"
      : "",
}));
const fixture = signedFixture(draft),
  context = {
    mapping: referenceSignatureMapping(t),
    byInspection: { [fixture.inspection.id]: fixture.byRole },
  };
const blank = await monthlyPdf(background, [], t, "2026-11"),
  signed = await monthlyPdf(
    background,
    [fixture.inspection],
    t,
    "2026-11",
    context,
  ),
  detailed = await monthlyPdf(
    background,
    [fixture.inspection],
    t,
    "2026-11",
    context,
    { includeDetails: true },
  );
for (const [name, bytes] of [
  ["output/pdf/factory-inspection-reference-matched.pdf", blank],
  ["docs/qa/reference-matched-signed.pdf", signed],
  ["docs/qa/reference-matched-details.pdf", detailed],
] as const) {
  const pdf = await PDFDocument.load(bytes);
  if (
    name.includes("details")
      ? pdf.getPageCount() <= 2
      : pdf.getPageCount() !== 2
  )
    throw new Error("Unexpected page count");
  for (const p of pdf.getPages())
    if (
      p.getWidth() !== 1008 ||
      p.getHeight() !== 612 ||
      p.getCropBox().width !== 1008 ||
      p.getCropBox().height !== 612
    )
      throw new Error("Page boxes changed");
  fs.mkdirSync(name.slice(0, name.lastIndexOf("/")), { recursive: true });
  fs.writeFileSync(name, bytes);
  console.log(`${name}: ${pdf.getPageCount()} pages, 1008×612 pt`);
}
