import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import { formSeriesKey } from "../src/lib/form-audience";
import { templateArchive } from "../src/lib/template-archive";
import {
  inspectionPeriodId,
  inspectionSlotId,
} from "../src/lib/inspection-slot";
import {
  PREPARED_CHUNK_BYTES,
  PREPARED_MAX_BYTES,
} from "../src/services/prepared-forms";
import {
  adminEmail,
  factoryClient,
  fields,
  project,
} from "./bottling-cloud.mjs";
import type { Machine, TemplateVersion } from "../src/types";
import type { PrintProfile } from "../src/types/print-profile";

type Document = {
  name: string;
  updateTime: string;
  fields?: Record<string, { stringValue?: string; booleanValue?: boolean }>;
};
type Entry = {
  file: string;
  sheet: string;
  sourceHash: string;
  reference: string;
  machine: string;
  asset: string;
  detectedAsset: string;
  audience: string;
  periods: string[];
  imageCount: number;
  packages: string[];
  reason: string;
};
type Candidate = {
  template: TemplateVersion;
  profile: PrintProfile;
  machine: Machine;
  sha256: string;
  unmappedImages: number;
};
type Verification = Record<string, { issues: string[]; pages: number }>;
type Write = Record<string, unknown>;

const args = new Set(process.argv.slice(2));
const apply = args.delete("--apply");
const catalog = args.delete("--catalog");
const cloud = args.delete("--bottling-live");
const emulator = args.delete("--emulator");
if (cloud === emulator || (!args.size && !catalog))
  throw Error(
    "ระบุ --emulator หรือ --bottling-live และรายการชุดพิมพ์ที่ตรวจรับ หรือ --catalog",
  );
if (cloud && process.env.FIRESTORE_EMULATOR_HOST)
  throw Error("ตั้งค่า Emulator อยู่");
const target = cloud ? project : "demo-factorycheck-bottling";
const root = "projects/" + target + "/databases/(default)/documents";
const directory =
  process.env.MA07_OUTPUT || "source-forms/prepared-2568/release";
const registry = JSON.parse(
  fs.readFileSync(path.join(directory, "registry.json"), "utf8"),
) as Entry[];
const verification = JSON.parse(
  fs.readFileSync(path.join(directory, "visual-results.json"), "utf8"),
) as Verification;
const db = cloud ? await factoryClient("firestore") : null;
async function request<T>(relative: string, data?: object): Promise<T> {
  if (db) {
    const response = data
      ? await db.post(relative, data, {
          skipLog: { resBody: true, reqBody: true },
        })
      : await db.get(relative, { skipLog: { resBody: true } });
    return response.body as T;
  }
  const response = await fetch("http://127.0.0.1:8280/v1/" + relative, {
    method: data ? "POST" : "GET",
    headers: {
      "Content-Type": "application/json",
      Authorization: "Bearer owner",
    },
    ...(data ? { body: JSON.stringify(data) } : {}),
  });
  if (!response.ok) throw Error((await response.text()).slice(0, 1200));
  return response.json() as Promise<T>;
}
function name(collection: string, id: string) {
  return root + "/" + collection + "/" + id;
}
function read(d: Document, key: string) {
  return d.fields?.[key]?.stringValue || "";
}
async function fetchDocs(names: string[]) {
  const rows = await request<Array<{ found?: Document; missing?: string }>>(
    root + ":batchGet",
    { documents: names },
  );
  return new Map(
    rows.filter((row) => row.found).map((row) => [row.found!.name, row.found!]),
  );
}
async function list(collection: string, selectedFields: string[]) {
  const all: Document[] = [];
  let token = "";
  do {
    const query = new URLSearchParams({ pageSize: "100" });
    for (const key of selectedFields) query.append("mask.fieldPaths", key);
    if (token) query.set("pageToken", token);
    const page = await request<{
      documents?: Document[];
      nextPageToken?: string;
    }>(root + "/" + collection + "?" + query);
    all.push(...(page.documents || []));
    token = page.nextPageToken || "";
  } while (token);
  return all;
}
function update(
  doc: string,
  data: object,
  previous?: Document,
  merge = false,
  timestamps: string[] = [],
): Write {
  return {
    update: { name: doc, fields: fields(data) },
    currentDocument: previous?.updateTime
      ? { updateTime: previous.updateTime }
      : { exists: false },
    ...(merge ? { updateMask: { fieldPaths: Object.keys(data) } } : {}),
    ...(timestamps.length
      ? {
          updateTransforms: timestamps.map((fieldPath) => ({
            fieldPath,
            setToServerValue: "REQUEST_TIME",
          })),
        }
      : {}),
  };
}
function withoutId<T extends { id: string }>(value: T) {
  const { id, ...data } = value;
  void id;
  return data;
}
const digest = (bytes: Uint8Array | string) =>
  createHash("sha256").update(bytes).digest("hex");
async function commit(writes: Write[]) {
  if (apply && writes.length) await request(root + ":commit", { writes });
}

let actorUid = "ma07-local-release";
if (cloud) {
  const auth = await factoryClient("identitytoolkit");
  const response = await auth.post(
    "projects/" + target + "/accounts:lookup",
    { email: [adminEmail] },
    { skipLog: { resBody: true } },
  );
  const candidate = response.body.users?.find(
    (u: { emailVerified?: boolean; disabled?: boolean; email?: string }) =>
      u.email === adminEmail && u.emailVerified && !u.disabled,
  );
  if (!candidate) throw Error("ไม่พบบัญชีผู้ดูแลที่ยืนยัน Google");
  actorUid = candidate.localId;
  const adminDoc = name("users", actorUid);
  const authorized = (await fetchDocs([adminDoc])).get(adminDoc);
  if (
    !authorized?.fields?.admin?.booleanValue ||
    !authorized.fields.active?.booleanValue
  )
    throw Error("บัญชีนี้ไม่มีสิทธิ์เปิดใช้แบบฟอร์มของหน่วยบรรจุสุรา");
}
const [historicTemplates, inspections] = await Promise.all([
  list("templateVersions", [
    "machineId",
    "formFamily",
    "frequency",
    "periodPolicy",
    "version",
    "sourceHash",
  ]),
  list("inspections", [
    "machineId",
    "templateVersionId",
    "date",
    "inspectionKind",
    "slotId",
  ]),
]);
const templateFor = new Map(
  historicTemplates.map((d) => [
    d.name.slice(root.length + "/templateVersions/".length),
    d,
  ]),
);
const catalogIds = registry.map((entry) =>
  name(
    "ma07Catalog",
    digest(entry.sourceHash + "\0" + entry.sheet).slice(0, 24),
  ),
);
const oldCatalog = await fetchDocs(catalogIds);
const plan = [];
for (const [index, entry] of registry.entries()) {
  const ledger = catalogIds[index];
  const previous = oldCatalog.get(ledger);
  const approved: string[] = [];
  if (previous && read(previous, "activeVersions"))
    approved.push(...read(previous, "activeVersions").split(","));
  for (const key of entry.packages.filter((k) => args.has(k))) {
    args.delete(key);
    if (verification[key]?.issues.length !== 0 || !entry.asset || entry.reason)
      throw Error("ชุดพิมพ์ยังไม่ผ่าน: " + entry.file + " / " + entry.sheet);
    const folder = path.join(directory, key);
    const { template, profile, machine, sha256, unmappedImages } = JSON.parse(
      fs.readFileSync(path.join(folder, "candidate.json"), "utf8"),
    ) as Candidate;
    if (
      template.sourceHash !== entry.sourceHash ||
      template.machineId !== entry.asset ||
      template.sheetName !== entry.sheet ||
      unmappedImages
    )
      throw Error("ทะเบียนแบบฟอร์มไม่ตรงกับชุดพิมพ์ " + key);
    const archive = fs.readFileSync(
      path.join("source-forms/ma07-2568", entry.file),
    );
    const bundle = fs.readFileSync(path.join(folder, "package.zip"));
    if (
      digest(archive) !== entry.sourceHash ||
      digest(bundle) !== sha256 ||
      bundle.length > PREPARED_MAX_BYTES
    )
      throw Error("ไฟล์ไม่ตรงทะเบียน " + key);
    const versionRef = name("templateVersions", template.id);
    const machineRef = name("machines", machine.id);
    const pointer = name("activeTemplateVersions", formSeriesKey(template));
    const remote = await fetchDocs([versionRef, machineRef, pointer]);
    const existingVersion = remote.get(versionRef),
      existingMachine = remote.get(machineRef),
      active = remote.get(pointer);
    if (
      !existingMachine ||
      read(existingMachine, "assetCode") !== entry.asset ||
      !existingMachine.fields?.active?.booleanValue
    )
      throw Error(
        "ไม่พบเครื่องที่เปิดใช้งานและใช้รหัสตรงกับต้นฉบับ: " + entry.asset,
      );
    if (existingVersion) {
      if (
        read(existingVersion, "sourceHash") !== entry.sourceHash ||
        !active ||
        read(active, "versionId") !== template.id
      )
        throw Error(
          "เวอร์ชันนี้มีอยู่แล้ว แต่ชุดพิมพ์หรือเวอร์ชันที่เปิดใช้ต่างกัน " +
            template.id,
        );
      if (!approved.includes(template.id)) approved.push(template.id);
      console.log("ALREADY ACTIVE", key, entry.asset, entry.sheet);
      continue;
    }
    if (
      active &&
      read(active, "versionId") &&
      !templateFor.has(read(active, "versionId"))
    )
      throw Error("เวอร์ชันที่เปิดใช้อยู่เปลี่ยนระหว่างตรวจสอบ " + entry.asset);
    const oldSeries = historicTemplates.filter(
      (d) =>
        read(d, "machineId") === template.machineId &&
        read(d, "frequency") === template.frequency &&
        (read(d, "formFamily") || "routine") ===
          (template.formFamily || "routine"),
    );
    const records = inspections.filter(
      (d) =>
        read(d, "machineId") === template.machineId &&
        read(d, "inspectionKind") !== "reinspection" &&
        oldSeries.includes(templateFor.get(read(d, "templateVersionId"))!),
    );
    const reservations = new Map<string, Document[]>();
    for (const row of records) {
      const key = inspectionPeriodId(
        template.machineId,
        template,
        read(row, "date"),
      );
      if (key) reservations.set(key, [...(reservations.get(key) || []), row]);
    }
    if (
      template.periodPolicy &&
      oldSeries.some((d) => !read(d, "periodPolicy")) &&
      cloud
    ) {
      for (const [key, rows] of reservations)
        if (rows.length > 1)
          console.log(
            "DUPLICATE",
            key,
            rows.map((row) => row.name.split("/").at(-1)).join(","),
          );
      throw Error(
        "ต้องย้ายใบรายรอบเดิมโดยปิดรับใบใหม่ชั่วคราวก่อนเปิดใช้ " +
          entry.asset +
          " / " +
          entry.sheet,
      );
    }
    const periodRefs = [...reservations.keys()].map((id) =>
      name("inspectionPeriods", id),
    );
    const existingPeriods = periodRefs.length
      ? await fetchDocs(periodRefs)
      : new Map<string, Document>();
    const writes: Write[] = [];
    for (const [id, rows] of reservations) {
      const periodRef = name("inspectionPeriods", id);
      if (existingPeriods.has(periodRef)) continue;
      if (rows.length !== 1) {
        console.log("DUPLICATE", id, rows.length);
        throw Error("พบใบเก่าซ้ำในรอบเดียวกัน ให้ตรวจสอบก่อนเปิดใช้");
      }
      const row = rows[0],
        slotId = read(row, "slotId");
      if (
        slotId !==
        inspectionSlotId(template.machineId, template, read(row, "date"))
      )
        throw Error("ใบเก่ายังไม่มีการจองช่องตรวจที่ตรวจสอบได้");
      writes.push(
        update(periodRef, { slotId, inspectionId: row.name.split("/").at(-1) }),
      );
    }
    const original = templateArchive(
      Uint8Array.from(archive).buffer,
      template.id,
      template.sourceHash,
      entry.file,
    );
    const chunkCount = Math.ceil(bundle.length / PREPARED_CHUNK_BYTES);
    writes.push(
      update(
        versionRef,
        { ...withoutId(template), printProfile: "prepared-sheet" },
        undefined,
        false,
        ["createdAt"],
      ),
      update(
        name("printProfiles", template.id),
        {
          ...withoutId(profile),
          status: "Ready",
          renderer: "prepared-sheet",
          createdBy: actorUid,
        },
        undefined,
        false,
        ["createdAt"],
      ),
      update(name("formPackages", template.id), {
        sourceHash: template.sourceHash,
        sheet: entry.sheet,
        sha256,
        byteLength: bundle.length,
        chunkCount,
      }),
      update(
        name("importJobs", template.id),
        {
          templateVersionId: template.id,
          sourceFile: entry.file,
          sourceHash: template.sourceHash,
          actorUid,
          status: "Imported",
          printStatus: "Ready",
        },
        undefined,
        false,
        ["at"],
      ),
      update(
        name("importSources", template.sourceHash + "__" + template.id),
        {
          templateVersionId: template.id,
          sourceHash: template.sourceHash,
          sheetName: entry.sheet,
          machineId: template.machineId,
          actorUid,
        },
        undefined,
        false,
        ["at"],
      ),
      update(
        pointer,
        {
          machineId: template.machineId,
          formFamily: template.formFamily || "routine",
          frequency: template.frequency,
          versionId: template.id,
        },
        active,
        false,
        ["updatedAt"],
      ),
    );
    for (const part of original.chunks)
      writes.push(
        update(
          name("templateChunks", template.id + "__" + part.index),
          { ...part, createdBy: actorUid },
          undefined,
          false,
          ["createdAt"],
        ),
      );
    for (let part = 0; part < chunkCount; part++)
      writes.push(
        update(name("formPackageChunks", template.id + "__" + part), {
          templateVersionId: template.id,
          sha256,
          index: part,
          data: bundle
            .subarray(
              part * PREPARED_CHUNK_BYTES,
              (part + 1) * PREPARED_CHUNK_BYTES,
            )
            .toString("base64"),
        }),
      );
    if (template.audience === "production" && template.frequency === "daily")
      writes.push(
        update(
          machineRef,
          {
            templateVersionId: template.id,
            printProfileId: template.id,
            printStatus: "Ready",
          },
          existingMachine,
          true,
          ["updatedAt"],
        ),
      );

    if (Buffer.byteLength(JSON.stringify(writes)) > 9 * 1024 * 1024)
      throw Error("ชุดฟอร์มเกินขนาดการบันทึกหนึ่งครั้ง");
    plan.push({ key, writes, entry });
    await commit(writes);
    approved.push(template.id);
    console.log(
      apply ? "ACTIVE" : "VERIFIED FOR RELEASE",
      key,
      entry.asset,
      entry.sheet,
      "prior inspections",
      records.length,
    );
  }
  if (catalog || approved.length || previous) {
    const statuses = entry.packages
      .map((key) => verification[key])
      .filter(Boolean);
    const reviewName =
      "review-" +
      entry.sourceHash.slice(0, 12) +
      "-" +
      parseInt(entry.reference) +
      ".json";
    const reviewPath = path.join(directory, reviewName);
    await commit([
      update(
        ledger,
        {
          file: entry.file,
          sheet: entry.sheet,
          sourceHash: entry.sourceHash,
          machine: entry.machine,
          asset: entry.asset,
          detectedAsset: entry.detectedAsset,
          audience: entry.audience,
          periods: entry.periods,
          imageCount: entry.imageCount,
          activeVersions: approved.join(","),
          readyCount: statuses.filter((v) => !v.issues.length).length,
          reason: entry.reason,
          issues: statuses.flatMap((v) => v.issues),
          ...(fs.existsSync(reviewPath)
            ? { reviewJson: fs.readFileSync(reviewPath, "utf8") }
            : {}),
        },
        previous,
      ),
    ]);
  }
}
if (args.size) throw Error("ไม่พบรหัสชุดฟอร์ม: " + [...args].join(", "));
console.log(
  apply ? "APPLIED" : "DRY RUN",
  target,
  "catalog",
  registry.length,
  "releases",
  plan.length,
);
