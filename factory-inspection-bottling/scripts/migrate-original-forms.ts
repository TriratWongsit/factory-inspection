/* eslint-disable @typescript-eslint/no-explicit-any -- untyped Firestore REST encoding boundary */
import { sameChecklist } from "../src/lib/checklist-identity";
/** Attach original form structures/archives only. Never writes inspections, templates or receipts. */
import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import auth from "firebase-tools/lib/auth.js";
import { requireAuth } from "firebase-tools/lib/requireAuth.js";
import { Client } from "firebase-tools/lib/apiv2.js";
import { readWorkbook, parseSheet } from "../src/lib/excel";
import { captureLayout } from "../src/lib/source-layout";
import { buildPrintProfile, profileLayout } from "../src/lib/print-profile";
import { templateArchive } from "../src/lib/template-archive";
import { sourceSignatureMapping } from "../src/lib/document-mapping";
import { referenceSignatureMapping } from "../src/lib/signature-mapping";
import type { Machine, TemplateVersion } from "../src/types";
const project = process.env.FIREBASE_PROJECT_ID,
  email = process.env.FIREBASE_ACCOUNT,
  actor = process.env.FACTORY_ADMIN_UID;
if (!project || !email || !actor)
  throw Error(
    "Set explicit FIREBASE_PROJECT_ID, FIREBASE_ACCOUNT, FACTORY_ADMIN_UID",
  );
const account = auth.getAllAccounts().find((a) => a.user.email === email);
if (!account) throw Error("Factory account is not authenticated");
const options = { project };
auth.setActiveAccount(options, account);
await requireAuth(options, true);
const client = new Client({
  urlPrefix: "https://firestore.googleapis.com",
  apiVersion: "v1",
  auth: true,
});
const root = `projects/${project}/databases/(default)/documents`,
  apply = process.argv.includes("--apply");
function decode(v: Record<string, any>): any {
  if (v.stringValue !== undefined) return v.stringValue;
  if (v.integerValue !== undefined) return Number(v.integerValue);
  if (v.doubleValue !== undefined) return v.doubleValue;
  if (v.booleanValue !== undefined) return v.booleanValue;
  if (v.timestampValue !== undefined) return v.timestampValue;
  if (v.arrayValue) return (v.arrayValue.values || []).map(decode);
  if (v.mapValue)
    return Object.fromEntries(
      Object.entries(v.mapValue.fields || {}).map(([k, v]) => [
        k,
        decode(v as never),
      ]),
    );
  return null;
}
function encode(v: any): any {
  if (v === null) return { nullValue: null };
  if (typeof v === "string") return { stringValue: v };
  if (typeof v === "boolean") return { booleanValue: v };
  if (typeof v === "number")
    return Number.isInteger(v)
      ? { integerValue: String(v) }
      : { doubleValue: v };
  if (Array.isArray(v)) return { arrayValue: { values: v.map(encode) } };
  return { mapValue: { fields: fields(v) } };
}
function fields(v: Record<string, unknown>): Record<string, any> {
  return Object.fromEntries(
    Object.entries(v)
      .filter(([, v]) => v !== undefined)
      .map(([k, v]) => [k, encode(v)]),
  );
}
type Stored = {
  id: string;
  name: string;
  updateTime: string;
  data: Record<string, any>;
};
async function scan(col: string): Promise<Stored[]> {
  const rows: Stored[] = [];
  let cursor: string | undefined;
  do {
    const r = await client.post(root + ":runQuery", {
      structuredQuery: {
        from: [{ collectionId: col }],
        orderBy: [{ field: { fieldPath: "__name__" }, direction: "ASCENDING" }],
        limit: 200,
        ...(cursor
          ? { startAt: { values: [{ referenceValue: cursor }], before: false } }
          : {}),
      },
    });
    const p = r.body.filter((x: any) => x.document).map((x: any) => x.document);
    rows.push(
      ...p.map((d: any) => ({
        id: d.name.split("/").at(-1),
        name: d.name,
        updateTime: d.updateTime,
        data: Object.fromEntries(
          Object.entries(d.fields || {}).map(([k, v]) => [
            k,
            decode(v as never),
          ]),
        ),
      })),
    );
    cursor = p.length === 200 ? p.at(-1).name : undefined;
  } while (cursor);
  return rows;
}
const user = await client.get(root + "/users/" + actor);
if (
  user.body.fields?.admin?.booleanValue !== true ||
  user.body.fields?.active?.booleanValue !== true
)
  throw Error("Actor is not an active factory administrator");
const cols = [
  "templateVersions",
  "machines",
  "printProfiles",
  "signatureMappings",
  "templateChunks",
  "importJobs",
  "inspections",
  "inspectionSignatures",
  "auditLogs",
  "inspectionSlots",
  "reinspectionRequests",
  "reinspectionAuditLogs",
];
const snapshots = Object.fromEntries(
  await Promise.all(cols.map(async (c) => [c, await scan(c)])),
);
const sourceDir = path.resolve(process.env.FACTORY_SOURCE_DIR || "../MA-02");
const files = (fs.existsSync(sourceDir) ? fs.readdirSync(sourceDir) : [])
  .filter((f) => /\.xlsx?$/i.test(f))
  .map((f) => {
    const b = fs.readFileSync(path.join(sourceDir, f));
    return {
      file: f,
      bytes: b,
      hash: createHash("sha256").update(b).digest("hex"),
    };
  });
const writes: any[] = [],
  changes: any[] = [];
const now = new Date().toISOString();
function create(col: string, id: string, data: any) {
  writes.push({
    update: { name: root + "/" + col + "/" + id, fields: fields(data) },
    currentDocument: { exists: false },
  });
}
function patch(old: Stored, data: any) {
  writes.push({
    update: { name: old.name, fields: fields(data) },
    updateMask: { fieldPaths: Object.keys(data) },
    currentDocument: { updateTime: old.updateTime },
  });
}
function sourceWorkbook(data: ArrayBuffer, t: TemplateVersion) {
  const book = readWorkbook(data);
  if (!book.Sheets[t.sheetName]) throw Error("Worksheet missing: " + t.id);
  const parsed = parseSheet(book.Sheets[t.sheetName], {
    ...t.mapping,
    endRow: Math.min(500, Math.max(t.mapping.endRow, 200)),
  });
  if (!sameChecklist(parsed, t.items))
    throw Error("Checklist differs from immutable version: " + t.id);
  return book;
}
for (const old of snapshots.templateVersions) {
  const t = { ...old.data, id: old.id } as TemplateVersion;
  const m = snapshots.machines.find((m) => m.id === t.machineId),
    oldProfile = snapshots.printProfiles.find(
      (p) => p.id === (t.printProfileId || t.id),
    );
  if (!m || !oldProfile) throw Error("Missing machine/profile for " + t.id);
  if (
    oldProfile.data.sourceHash !== t.sourceHash ||
    oldProfile.data.sheetName !== t.sheetName
  )
    throw Error("Existing profile identity differs: " + t.id);
  const existingLayout = profileLayout({
    ...oldProfile.data,
    id: oldProfile.id,
  } as never);
  if (existingLayout.archive) {
    const a = existingLayout.archive,
      owner = a.templateVersionId || t.id;
    const chunks = snapshots.templateChunks
      .filter((c) => c.data.templateVersionId === owner)
      .map((c) => c.data);
    const { restoreTemplateArchive } =
      await import("../src/lib/template-archive");
    if (a.sourceHash !== t.sourceHash)
      throw Error("Archive differs from immutable version: " + t.id);
    const archived = await restoreTemplateArchive(a, chunks as never, owner);
    const book = sourceWorkbook(Uint8Array.from(archived).buffer, t);
    if (
      process.argv.includes("--refresh-xlsx-layouts") &&
      a.format === "xlsx" &&
      existingLayout.readerVersion !== 2
    ) {
      if (
        oldProfile.data.status !== "Ready" ||
        oldProfile.data.renderer !== "source-sheet"
      )
        throw Error(
          "Refresh only supports a locked source-sheet profile; review a new template version: " +
            t.id,
        );
      const layout = captureLayout(book, t.sheetName);
      layout.archive = a;
      const refreshed = buildPrintProfile(
        t,
        { ...m.data, id: m.id } as Machine,
        layout,
      );
      if (refreshed.status !== "Ready")
        throw Error("Refreshed XLSX still needs conversion review: " + t.id);
      const mapping = sourceSignatureMapping(t, profileLayout(refreshed));
      const locked = snapshots.signatureMappings.find((s) => s.id === t.id);
      if (
        !locked ||
        Object.entries(mapping).some(
          ([key, value]) =>
            key !== "id" && !isDeepStrictEqual(locked.data[key], value),
        )
      )
        throw Error(
          "Signed mapping would change; create a new template version instead: " +
            t.id,
        );
      // Preserve the archive and every receipt/mapping. CAS applies to layout only.
      patch(oldProfile, {
        layoutJson: refreshed.layoutJson,
        updatedBy: actor,
        updatedAt: now,
      });
      create("importJobs", `original-refresh__${t.id}__reader2`, {
        templateVersionId: t.id,
        sourceFile: t.sourceFile,
        sourceHash: t.sourceHash,
        actorUid: actor,
        status: "Imported",
        printStatus: refreshed.status,
        origin: "migration",
        at: now,
      });
      changes.push({
        templateVersionId: t.id,
        action: "refresh-xlsx-layout",
        readerVersion: 2,
        signaturesAndMappingUnchanged: true,
      });
      continue;
    }
    changes.push({
      templateVersionId: t.id,
      action: "unchanged",
      renderer: oldProfile.data.renderer,
    });
    continue;
  }
  const source = files.find((f) => f.hash === t.sourceHash);
  if (!source)
    throw Error("No archived bytes or exact source hash for " + t.id);
  const data = Uint8Array.from(source.bytes).buffer;
  const l = captureLayout(sourceWorkbook(data, t), t.sheetName),
    archive = templateArchive(data, t.id, t.sourceHash, source.file);
  l.archive = archive.archive;
  const p = buildPrintProfile(t, { ...m.data, id: m.id } as Machine, l);
  if (p.status !== "Ready")
    throw Error(
      "Automatic mapping not complete: " +
        t.id +
        " " +
        profileLayout(p).mapping?.issues.join(";"),
    );
  const { id: ignored, ...profileData } = p;
  void ignored;
  patch(oldProfile, { ...profileData, updatedBy: actor, updatedAt: now });
  for (const c of archive.chunks)
    create("templateChunks", `${t.id}__${c.index}`, {
      ...c,
      createdBy: actor,
      createdAt: now,
    });
  if (!snapshots.signatureMappings.some((x) => x.id === t.id)) {
    const { id: mapId, ...mapping } =
      p.renderer === "robot-ma07"
        ? referenceSignatureMapping(t)
        : sourceSignatureMapping(t, profileLayout(p));
    create("signatureMappings", mapId, { ...mapping, createdAt: now });
  }
  if (m.data.templateVersionId === t.id)
    patch(m, { printProfileId: t.id, printStatus: p.status, updatedAt: now });
  const key = "original__" + t.id;
  if (snapshots.importJobs.some((x) => x.id === key))
    throw Error("Migration event exists without archive: " + t.id);
  create("importJobs", key, {
    templateVersionId: t.id,
    sourceFile: t.sourceFile,
    sourceHash: t.sourceHash,
    actorUid: actor,
    status: "Imported",
    printStatus: p.status,
    origin: "migration",
    at: now,
  });
  changes.push({
    templateVersionId: t.id,
    machineId: t.machineId,
    sourceHash: t.sourceHash,
    worksheet: t.sheetName,
    items: t.items.length,
    oldRenderer: oldProfile.data.renderer,
    renderer: p.renderer,
    status: p.status,
    chunks: archive.chunks.length,
    action: "attach-original",
  });
}
// Timestamp fields stay timestamps rather than strings.
for (const w of writes)
  for (const key of ["createdAt", "updatedAt", "at"])
    if (w.update.fields[key]?.stringValue === now)
      w.update.fields[key] = { timestampValue: now };
const protectedCols = [
  "templateVersions",
  "inspections",
  "inspectionSignatures",
  "auditLogs",
  "inspectionSlots",
  "reinspectionRequests",
  "reinspectionAuditLogs",
  "signatureMappings",
];
const summary: any = {
  project,
  mode: apply ? "apply" : "dry-run",
  at: now,
  changes,
  writes: writes.length,
  protectedCounts: Object.fromEntries(
    protectedCols.map((c) => [c, snapshots[c].length]),
  ),
};
fs.mkdirSync("docs/qa/original-form", { recursive: true });
if (apply && writes.length) {
  if (
    writes.length > 400 ||
    Buffer.byteLength(JSON.stringify({ writes })) > 8 * 1024 * 1024
  )
    throw Error("Migration exceeds safe atomic commit size");
  fs.mkdirSync("backups", { recursive: true });
  fs.writeFileSync(
    `backups/original-form-migration-${now.replaceAll(":", "-")}.json`,
    JSON.stringify(
      {
        project,
        before: snapshots.printProfiles,
        machines: snapshots.machines,
      },
      null,
      2,
    ),
  );
  // CAS on every modified profile/machine; source documents and all signed data are never updated.
  await client.post(root + ":commit", { writes });
  summary.protectedOriginalDocumentsUnchanged = {};
  for (const col of protectedCols) {
    const after = await scan(col),
      before = snapshots[col];
    const same = before.every(
      (b) => after.find((a) => a.id === b.id)?.updateTime === b.updateTime,
    );
    summary.protectedOriginalDocumentsUnchanged[col] = same;
    if (!same)
      throw Error(
        "A protected document changed concurrently; inspect before any further action: " +
          col,
      );
  }
  const updated = await scan("printProfiles");
  summary.verifiedProfiles = changes
    .filter((c) => c.action !== "unchanged")
    .map((c) => ({
      id: c.templateVersionId,
      renderer: updated.find((p) => p.id === c.templateVersionId)?.data
        .renderer,
      sourceHash: updated.find((p) => p.id === c.templateVersionId)?.data
        .sourceHash,
    }));
}
fs.writeFileSync(
  `docs/qa/original-form/migration-${apply ? "applied" : "plan"}.json`,
  JSON.stringify(summary, null, 2) + "\n",
);
console.log(JSON.stringify(summary, null, 2));
