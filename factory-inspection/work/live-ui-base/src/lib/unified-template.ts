import type * as XLSX from "xlsx";
import type { Machine, Mapping, TemplateVersion } from "../types";
import { parseSheet, templateIdentity } from "./excel";
import { captureLayout } from "./source-layout";
import { templateArchive } from "./template-archive";
import { buildPrintProfile } from "./print-profile";
export interface ImportFields {
  name: string;
  assetCode: string;
  formCode: string;
  version: string;
  company: string;
  department: string;
  frequency: "daily" | "weekly";
}
export function prepareOriginalTemplate(
  book: XLSX.WorkBook,
  sheet: string,
  fields: ImportFields,
  mapping: Mapping,
  bytes: ArrayBuffer,
  hash: string,
  fileName: string,
) {
  const t: TemplateVersion = {
    id: "",
    machineId: fields.assetCode,
    formCode: fields.formCode.trim(),
    version: fields.version.trim(),
    sheetName: sheet,
    frequency: fields.frequency,
    items: parseSheet(book.Sheets[sheet], mapping),
    sourceHash: hash,
    sourceFile: fileName,
    company: fields.company.trim(),
    mapping: { ...mapping },
    printProfile: "unverified",
  };
  t.id = templateIdentity(t);
  t.printProfileId = t.id;
  const m: Machine = {
    id: fields.assetCode,
    assetCode: fields.assetCode,
    name: fields.name.trim(),
    department: fields.department.trim(),
    active: true,
    templateVersionId: t.id,
    printProfileId: t.id,
  };
  const l = captureLayout(book, sheet),
    original = templateArchive(bytes, t.id, hash, fileName);
  l.archive = original.archive;
  const profile = buildPrintProfile(t, m, l);
  t.printProfile =
    profile.renderer === "excel-draft" ? "unverified" : profile.renderer;
  return { machine: m, template: t, profile, chunks: original.chunks };
}
