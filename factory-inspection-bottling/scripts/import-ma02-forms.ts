/* Import the per-machine MA-02 workbooks (OSP-FM-MA-07/00, "ประจำวัน (ช่าง)")
 * as technician daily forms for machines that already exist, then pin them
 * as the active daily form. Never edits the source workbooks or inspections.
 *
 *   npx vite-node --mode emulator scripts/import-ma02-forms.ts -- [--out DIR] [--apply]
 *   FIREBASE_PROJECT_ID=factorycheck-bottling-2570 npx vite-node --mode production \
 *     scripts/import-ma02-forms.ts -- --bottling-live [--apply]
 */
import fs from "node:fs";
import path from "node:path";
import { PDFDocument } from "pdf-lib";
import { factoryClient, fields } from "./bottling-cloud.mjs";
import { detectMetadata, hashBytes, readWorkbook, suggestMapping } from "../src/lib/excel";
import { prepareOriginalTemplate } from "../src/lib/unified-template";
import { buildPrintProfile, profileLayout } from "../src/lib/print-profile";
import { printProfilePreview } from "../src/lib/print-preview";
import { sourceSignatureMapping } from "../src/lib/document-mapping";
import { formSeriesKey } from "../src/lib/form-audience";

const args = process.argv.slice(2);
const apply = args.includes("--apply");
const live = args.includes("--bottling-live");
const out = args.includes("--out") ? args[args.indexOf("--out") + 1] : "";
const sourceDir = path.resolve(process.env.FACTORY_SOURCE_DIR || "../MA-02");
const project = live ? "factorycheck-bottling-2570" : "demo-factorycheck-bottling";
if (live && process.env.FIREBASE_PROJECT_ID !== project)
  throw Error("FIREBASE_PROJECT_ID must be " + project);
export const VERSION = "MA-02";

// The workbook's own asset code, except where the department confirmed the
// machine by name because the code printed in the workbook is outdated.
const machineByFile: Record<string, string> = {
  "MA-07 Palletizer.XLS": "TD-1900000624",
  "MA-07 กดไส้กล่อง.xls": "TD-1900000695",
};

type Sheet = Record<string, { v?: unknown; w?: string; t?: string }>;
const setText = (ws: Sheet, address: string, text: string) => {
  ws[address] = { ...ws[address], v: text, w: text, t: "s" };
};
// Corrections applied to the in-memory copy only; the workbook files and
// their archived bytes stay original.
const fixes: Record<string, { sheet?: (ws: Sheet) => string; fitOnePage?: boolean }> = {
  // The original numbers two items "7"; number the checklist 1..n in order.
  "MA-07 Closer.xls": {
    sheet: (ws) => {
      let n = 0;
      for (let row = 1; row <= 200; row++) {
        const cell = ws["A" + row];
        if (cell && /^\d+$/.test(String(cell.v ?? "").trim())) setText(ws, "A" + row, String(++n));
      }
      return `เรียงลำดับรายการใหม่ 1-${n} (ต้นฉบับมีลำดับ 7 ซ้ำ)`;
    },
  },
  // The header still prints an earlier asset code for these two machines.
  "MA-07 Palletizer.XLS": { sheet: (ws) => replaceAsset(ws, "TD-1900000624") },
  "MA-07 กดไส้กล่อง.xls": { sheet: (ws) => replaceAsset(ws, "TD-1900000695") },
  // A one-page form whose 70% scale overflows by two rows in the renderer.
  "MA-07 Filler.xls": { fitOnePage: true },
};
function replaceAsset(ws: Sheet, code: string) {
  const changed: string[] = [];
  for (const [address, cell] of Object.entries(ws)) {
    if (address.startsWith("!") || typeof cell?.v !== "string") continue;
    const next = cell.v.replace(/td[- ]?\d{10,11}(?:-\d+)?/gi, code);
    if (next !== cell.v) { setText(ws, address, next); changed.push(address); }
  }
  return `แก้รหัสทรัพย์สินในหัวกระดาษเป็น ${code} (${changed.join(", ")})`;
}

const fetchLocal = globalThis.fetch;
globalThis.fetch = async (input, init) => {
  if (typeof input === "string" && input.startsWith("/"))
    return new Response(Uint8Array.from(fs.readFileSync("public" + input.split("?")[0])));
  return fetchLocal(input, init);
};

const root = `projects/${project}/databases/(default)/documents`;
const cloud = live ? await factoryClient("firestore") : null;
async function call(method: "GET" | "POST", url: string, body?: object) {
  if (cloud)
    return (method === "GET"
      ? await cloud.get(url, { skipLog: { resBody: true } })
      : await cloud.post(url, body, { skipLog: { body: true, resBody: true } })).body as never;
  const response = await fetchLocal("http://127.0.0.1:8280/v1/" + url, {
    method,
    headers: { "Content-Type": "application/json", Authorization: "Bearer owner" },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!response.ok) throw Error(`Firestore ${response.status}: ${await response.text()}`);
  return response.json() as never;
}
type Doc = { name: string; fields: Record<string, { stringValue?: string }> };
async function list(col: string) {
  const docs: Doc[] = [];
  let token = "";
  do {
    const r = await call("GET", `${root}/${col}?pageSize=300${token ? "&pageToken=" + token : ""}`) as { documents?: Doc[]; nextPageToken?: string };
    docs.push(...(r.documents || []));
    token = r.nextPageToken || "";
  } while (token);
  return docs;
}
const id = (d: Doc) => d.name.split("/").pop()!;

const machines = new Map((await list("machines")).map((d) => [id(d), d]));
const planned = [];
for (const file of fs.readdirSync(sourceDir).filter((f) => /\.xls$/i.test(f)).sort()) {
  const bytes = Uint8Array.from(fs.readFileSync(path.join(sourceDir, file))).buffer;
  const book = readWorkbook(bytes);
  const hash = await hashBytes(bytes);
  const sheets = book.SheetNames.filter((s, i) => !book.Workbook?.Sheets?.[i]?.Hidden && book.Sheets[s]["!ref"]);
  if (sheets.length !== 1) { console.log("SKIP", file, "visible sheets:", sheets.join(", ")); continue; }
  const sheet = sheets[0], ws = book.Sheets[sheet];
  const fix = fixes[file];
  const note = fix?.sheet?.(ws as never);
  const meta = detectMetadata(ws);
  const machineId = machineByFile[file] ?? meta.assetCode;
  const machine = machines.get(machineId);
  if (!machine) { console.log("SKIP", file, "no machine", meta.assetCode || "(no code)"); continue; }
  let entry;
  try { entry = prepareOriginalTemplate(book, sheet, {
    ...meta,
    assetCode: machineId,
    name: machine.fields.name.stringValue || meta.name,
    department: machine.fields.department?.stringValue || meta.department,
    formCode: meta.formCode || "OSP-FM-MA-07/00",
    version: VERSION,
    frequency: "daily",
    audience: "maintenance",
    formFamily: "maintenance",
  }, suggestMapping(ws), bytes, hash, file); }
  catch (e) { console.log("FAIL", machineId.padEnd(16), file, (e as Error).message); continue; }
  if (fix?.fitOnePage || note) {
    const l = profileLayout(entry.profile);
    if (fix?.fitOnePage) Object.assign(l.pageSetup, { fitToPage: true, fitWidth: 1, fitHeight: 1 });
    if (note) l.formatNotes = [...(l.formatNotes || []), note];
    delete l.mapping;
    entry.profile = buildPrintProfile(entry.template, entry.machine, l);
    entry.template.printProfile = entry.profile.renderer === "excel-draft" ? "unverified" : entry.profile.renderer;
  }
  const layout = profileLayout(entry.profile);
  let pdf: Uint8Array | null = null, pdfError = "";
  try {
    pdf = await printProfilePreview(entry.profile, entry.template);
    await PDFDocument.load(pdf);
  } catch (e) { pdfError = (e as Error).message; }
  if (out && pdf) fs.writeFileSync(path.join(out, machineId + ".pdf"), pdf);
  console.log(
    machineId.padEnd(16), file.padEnd(34), String(entry.template.items.length).padStart(2), "items",
    entry.profile.status, entry.profile.renderer,
    [...(layout.features || []), ...(layout.mapping?.issues || [])].join("; "), pdfError && "PDF: " + pdfError,
  );
  planned.push({ ...entry, hash, sheet });
}
console.log("planned", planned.length, apply ? "APPLY" : "DRY RUN", project);
if (!apply) process.exit(0);

const actor = (await list("users")).find((u) => (u.fields as never as Record<string, { booleanValue?: boolean }>).admin?.booleanValue);
if (!actor) throw Error("No admin user to record as the import actor");
const uid = id(actor);
const omitId = <T extends { id: string }>({ id: _id, ...rest }: T) => (void _id, rest);
const create = (p: string, data: object, time: string) => ({
  update: { name: `${root}/${p}`, fields: fields(data) },
  updateTransforms: [{ fieldPath: time, setToServerValue: "REQUEST_TIME" }],
  currentDocument: { exists: false },
});
const upsert = (p: string, data: object, mask?: string[]) => ({
  update: { name: `${root}/${p}`, fields: fields(data) },
  ...(mask ? { updateMask: { fieldPaths: mask } } : {}),
  updateTransforms: [{ fieldPath: "updatedAt", setToServerValue: "REQUEST_TIME" }],
});
for (const { machine, template, profile, chunks, hash, sheet } of planned) {
  const tid = template.id;
  const writes = [
    create("templateVersions/" + tid, omitId(template), "createdAt"),
    create("printProfiles/" + tid, { ...omitId(profile), createdBy: uid }, "createdAt"),
    create("importJobs/" + tid, { templateVersionId: tid, sourceFile: template.sourceFile, sourceHash: hash,
      actorUid: uid, status: "Imported", printStatus: profile.status }, "at"),
    create(`importSources/${hash}__${sheet}`, { templateVersionId: tid, sourceHash: hash, sheetName: sheet,
      machineId: machine.id, actorUid: uid }, "at"),
    ...chunks.map((chunk) => create(`templateChunks/${tid}__${chunk.index}`, { ...chunk, createdBy: uid }, "createdAt")),
    ...(profile.status === "Ready"
      ? [create("signatureMappings/" + tid, omitId(sourceSignatureMapping(template, profileLayout(profile))), "createdAt")]
      : []),
    upsert("activeTemplateVersions/" + formSeriesKey(template), {
      machineId: machine.id, formFamily: "maintenance", frequency: "daily", versionId: tid }),
    // Technicians fill the daily form now; the OP daily series is retired.
    upsert("activeTemplateVersions/" + machine.id + "__routine__daily", {
      machineId: machine.id, formFamily: "routine", frequency: "daily", versionId: "retired" }),
    upsert("machines/" + machine.id, { templateVersionId: tid, printProfileId: tid, printStatus: profile.status },
      ["templateVersionId", "printProfileId", "printStatus"]),
  ];
  await call("POST", `${root}:commit`, { writes });
  console.log("imported", tid);
}
