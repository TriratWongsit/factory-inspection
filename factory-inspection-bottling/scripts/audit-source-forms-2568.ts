import fs from "node:fs";
import {
  readWorkbook,
  parseSheet,
  suggestMapping,
  detectMetadata,
  hashBytes,
} from "../src/lib/excel";
import { prepareOriginalTemplate } from "../src/lib/unified-template";
import { profileLayout } from "../src/lib/print-profile";
import { draftProfilePdf, printProfilePreview } from "../src/lib/print-preview";
import { PDFDocument } from "pdf-lib";
const fetchRemote = globalThis.fetch;
globalThis.fetch = async (input, init) =>
  typeof input === "string" && input.startsWith("/")
    ? new Response(
        Uint8Array.from(fs.readFileSync("public" + input.split("?")[0])),
      )
    : fetchRemote(input, init);
const dir = "source-forms/ma07-2568";
const records = [];
fs.mkdirSync("/tmp/factorycheck-2568-proof", { recursive: true });
for (const name of fs.readdirSync(dir)) {
  const bytes = Uint8Array.from(fs.readFileSync(dir + "/" + name)).buffer;
  const hash = await hashBytes(bytes);
  const book = readWorkbook(bytes);
  for (const [index, sheet] of book.SheetNames.entries()) {
    if (book.Workbook?.Sheets?.[index]?.Hidden || !/รายวัน/.test(sheet))
      continue;
    const s = book.Sheets[sheet],
      m = suggestMapping(s),
      f = detectMetadata(s);
    const result = {
      file: name,
      sheet,
      name: f.name,
      code: f.formCode,
      count: 0,
      status: "",
      issues: [] as string[],
      pages: 0,
    };
    try {
      result.count = parseSheet(s, m).length;
      const p = prepareOriginalTemplate(
        book,
        sheet,
        {
          ...f,
          name: f.name || "QA",
          assetCode: "TD-9999999999",
          company: "QA",
          version: "1",
        },
        m,
        bytes,
        hash,
        name,
      );
      result.status = p.profile.status;
      result.issues = profileLayout(p.profile).mapping?.issues ?? [];
      const out =
        p.profile.status === "Ready"
          ? await printProfilePreview(p.profile, p.template)
          : await draftProfilePdf(p.profile);
      result.pages = (await PDFDocument.load(out)).getPageCount();
      fs.writeFileSync(
        `/tmp/factorycheck-2568-proof/daily-${records.length + 1}.pdf`,
        out,
      );
    } catch (e) {
      result.issues.push((e as Error).message);
    }
    records.push(result);
  }
}
console.log(JSON.stringify(records, null, 2));
