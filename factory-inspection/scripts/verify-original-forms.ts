import fs from "node:fs";
import {
  originalFixture,
  originalSources,
  publicFetch,
} from "../tests/original-form-fixture";
import { originalExcel, sourceFormPdf } from "../src/lib/original-form";
import { monthlyPdf } from "../src/lib/reports";
import { referenceSignatureMapping } from "../src/lib/signature-mapping";
import { PDFDocument } from "pdf-lib";
import { PDF_TEMPLATE_URL } from "../src/lib/pdf-typography";
import { profileLayout } from "../src/lib/print-profile";
globalThis.fetch = publicFetch;
fs.mkdirSync("output/pdf", { recursive: true });
fs.mkdirSync("output/excel", { recursive: true });
const report = [];
for (const source of originalSources) {
  const f = await originalFixture(source.file),
    { template: t, profile, signed, context } = f;
  const bytes =
    profile.renderer === "robot-ma07"
      ? await monthlyPdf(
          new Uint8Array(await (await fetch(PDF_TEMPLATE_URL)).arrayBuffer()),
          [signed.inspection],
          t,
          "2026-11",
          {
            mapping: referenceSignatureMapping(t),
            byInspection: context.byInspection,
          },
          { includeDetails: false, sourceProfile: profile },
        )
      : await sourceFormPdf([signed.inspection], t, "2026-11", context);
  const pdf = await PDFDocument.load(bytes);
  fs.writeFileSync(
    `output/pdf/${source.name}-original-form-synthetic.pdf`,
    bytes,
  );
  fs.writeFileSync(
    `output/excel/${source.name}-original-form-synthetic.xlsx`,
    Buffer.from(
      await originalExcel([signed.inspection], t, "2026-11", context),
    ),
  );
  report.push({
    machineId: t.machineId,
    sourceFile: source.file,
    sourceHash: t.sourceHash,
    templateVersion: t.id,
    checklistItems: t.items.length,
    worksheet: t.sheetName,
    renderer: profile.renderer,
    pages: pdf
      .getPages()
      .map((p) => ({ width: p.getWidth(), height: p.getHeight() })),
    notes: profileLayout(profile).formatNotes,
    synthetic: true,
  });
}
fs.mkdirSync("docs/qa/original-form", { recursive: true });
fs.writeFileSync(
  "docs/qa/original-form/artifacts.json",
  JSON.stringify(report, null, 2),
);
console.log(JSON.stringify(report, null, 2));
