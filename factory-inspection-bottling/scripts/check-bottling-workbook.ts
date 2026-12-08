import fs from "node:fs";
import {
  suggestMapping,
  detectMetadata,
  hashBytes,
  readWorkbook,
} from "../src/lib/excel";
import { prepareOriginalTemplate } from "../src/lib/unified-template";
import { profileLayout } from "../src/lib/print-profile";
import { printProfilePreview } from "../src/lib/print-preview";
import { PDFDocument } from "pdf-lib";

const file = process.argv[2];
if (!file) throw Error("Specify the original workbook path");
const bytes = Uint8Array.from(fs.readFileSync(file)).buffer;
const book = readWorkbook(bytes);
const hash = await hashBytes(bytes);
globalThis.fetch = async (input) =>
  new Response(
    Uint8Array.from(fs.readFileSync("public" + String(input).split("?")[0])),
  );
for (const sheet of book.SheetNames) {
  const fields = detectMetadata(book.Sheets[sheet]);
  try {
    if (!fields.assetCode || !fields.name || !fields.formCode)
      throw Error("ชื่อเครื่อง รหัสทรัพย์สิน หรือรหัสแบบฟอร์มไม่ครบ");
    const data = prepareOriginalTemplate(
      book,
      sheet,
      { ...fields, version: "1" },
      suggestMapping(book.Sheets[sheet]),
      bytes,
      hash,
      file.split("/").at(-1)!,
    );
    const issues = profileLayout(data.profile).mapping?.issues ?? [];
    const pages = issues.length
      ? undefined
      : (
          await PDFDocument.load(
            await printProfilePreview(data.profile, data.template),
          )
        ).getPageCount();
    console.log(
      JSON.stringify({
        sheet,
        assetCode: fields.assetCode,
        items: data.template.items.length,
        status: data.profile.status,
        pages,
        issues,
      }),
    );
  } catch (e) {
    console.log(
      JSON.stringify({
        sheet,
        assetCode: fields.assetCode,
        issue: (e as Error).message,
      }),
    );
  }
}
