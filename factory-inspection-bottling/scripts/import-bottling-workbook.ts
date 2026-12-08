import fs from "node:fs";
import { factoryClient, fields } from "./bottling-cloud.mjs";
import { PDFDocument } from "pdf-lib";
import {
  detectMetadata,
  hashBytes,
  readWorkbook,
  suggestMapping,
} from "../src/lib/excel";
import { prepareOriginalTemplate } from "../src/lib/unified-template";
import { profileLayout } from "../src/lib/print-profile";
import { printProfilePreview } from "../src/lib/print-preview";
import { sourceSignatureMapping } from "../src/lib/document-mapping";

const file = process.argv[2];
if (!file || !file.toLowerCase().endsWith(".xlsx"))
  throw Error("Specify the original department XLSX path");
const apply = process.argv.includes("--apply");
const local = process.env.FIRESTORE_EMULATOR_HOST === "127.0.0.1:8280";
const project = local
  ? "demo-factorycheck-bottling"
  : "factorycheck-bottling-2570";
if (apply && process.env.FIREBASE_PROJECT_ID !== project)
  throw Error("FIREBASE_PROJECT_ID must match the isolated target");
const bytes = Uint8Array.from(fs.readFileSync(file)).buffer;
const book = readWorkbook(bytes);
const hash = await hashBytes(bytes);
const fetchLocal = globalThis.fetch;
globalThis.fetch = async (input, init) => {
  if (typeof input === "string" && input.startsWith("/")) {
    return new Response(
      Uint8Array.from(fs.readFileSync("public" + input.split("?")[0])),
    );
  }
  return fetchLocal(input, init);
};

const planned = [];
for (const [index, sheet] of book.SheetNames.entries()) {
  if (book.Workbook?.Sheets?.[index]?.Hidden) continue;
  const worksheet = book.Sheets[sheet];
  const fields = detectMetadata(worksheet);
  try {
    if (!/^TD-\d{10}(?:-\d+)*$/.test(fields.assetCode))
      throw Error("รหัสทรัพย์สินในต้นฉบับไม่ครบ");
    if (!fields.name || !fields.formCode)
      throw Error("ชื่อเครื่องหรือรหัสแบบฟอร์มไม่ครบ");
    const entry = prepareOriginalTemplate(
      book,
      sheet,
      { ...fields, version: "1" },
      suggestMapping(worksheet),
      bytes,
      hash,
      file.split("/").at(-1)!,
    );
    if (entry.profile.status === "Ready") {
      try {
        await PDFDocument.load(
          await printProfilePreview(entry.profile, entry.template),
        );
      } catch (err) {
        const layout = profileLayout(entry.profile);
        layout.features = [
          ...(layout.features || []),
          "ตรวจตัวอย่าง PDF ไม่ผ่าน: " + (err as Error).message,
        ];
        entry.profile.layoutJson = JSON.stringify(layout);
        entry.profile.status = "Print Setup Required";
        entry.profile.renderer = "excel-draft";
        entry.template.printProfile = "unverified";
      }
    }
    planned.push(entry);
    console.log(
      sheet.trim(),
      fields.assetCode,
      entry.template.items.length,
      entry.profile.status,
    );
  } catch (err) {
    console.log("รอตรวจ", sheet.trim(), (err as Error).message);
  }
}
globalThis.fetch = fetchLocal;
if (new Set(planned.map((entry) => entry.machine.id)).size !== planned.length)
  throw Error("Duplicate asset codes. Review the workbook before importing.");
if (apply) {
  const uid = process.env.FACTORYCHECK_IMPORT_ACTOR_UID?.trim();
  if (!uid) throw Error("Specify the department admin UID");
  const root = `projects/${project}/databases/(default)/documents`;
  const cloud = local ? null : await factoryClient("firestore");
  const post = async (method: string, body: object) => {
    if (cloud) {
      return (
        await cloud.post(root + method, body, {
          skipLog: { body: true, resBody: true },
        })
      ).body;
    }
    const response = await fetchLocal(
      "http://127.0.0.1:8280/v1/" + root + method,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: "Bearer owner",
        },
        body: JSON.stringify(body),
      },
    );
    if (!response.ok)
      throw Error("Local Firestore returned " + response.status);
    return response.json();
  };
  type Found = {
    name: string;
    fields: Record<string, { stringValue?: string; booleanValue?: boolean }>;
  };
  const get = async (...paths: string[]) => {
    const data = await post(":batchGet", {
      documents: paths.map((path) => root + "/" + path),
    });
    return paths.map(
      (path) =>
        (data as { found?: Found }[]).find(
          (entry) => entry.found?.name === root + "/" + path,
        )?.found,
    );
  };
  const [user] = await get("users/" + uid);
  if (
    !user?.fields.admin?.booleanValue ||
    !user.fields.active?.booleanValue ||
    user.fields.approvalStatus?.stringValue !== "approved"
  )
    throw Error("The actor must be an approved department administrator");
  const withoutId = <T extends { id: string }>(value: T) => {
    const { id, ...data } = value;
    void id;
    return data;
  };
  const write = (path: string, data: object, time: string) => ({
    update: { name: root + "/" + path, fields: fields(data) },
    updateTransforms: [{ fieldPath: time, setToServerValue: "REQUEST_TIME" }],
    currentDocument: { exists: false },
  });
  let verified = 0;
  for (const { machine, template, profile, chunks } of planned) {
    const tid = template.id;
    const form = "templateVersions/" + tid;
    const machinePath = "machines/" + machine.id;
    const source = "importSources/" + hash + "__" + template.sheetName;
    const profilePath = "printProfiles/" + tid;
    const match = ([t, m, s, p]: (Found | undefined)[]) =>
      t?.fields.sourceHash?.stringValue === hash &&
      m?.fields.templateVersionId?.stringValue === tid &&
      s?.fields.templateVersionId?.stringValue === tid &&
      p?.fields.status?.stringValue === profile.status;
    const existing = await get(form, machinePath, source, profilePath);
    if (!match(existing)) {
      if (existing.some(Boolean))
        throw Error("Conflicting existing records for " + machine.id);
      const writes = [
        write(form, withoutId(template), "createdAt"),
        write(
          machinePath,
          { ...withoutId(machine), printStatus: profile.status },
          "updatedAt",
        ),
        write(
          profilePath,
          { ...withoutId(profile), createdBy: uid },
          "createdAt",
        ),
        write(
          "importJobs/" + tid,
          {
            templateVersionId: tid,
            sourceFile: template.sourceFile,
            sourceHash: hash,
            actorUid: uid,
            status: "Imported",
            printStatus: profile.status,
          },
          "at",
        ),
        write(
          source,
          {
            templateVersionId: tid,
            sourceHash: hash,
            sheetName: template.sheetName,
            machineId: machine.id,
            actorUid: uid,
          },
          "at",
        ),
        ...chunks.map((chunk) =>
          write(
            "templateChunks/" + tid + "__" + chunk.index,
            { ...chunk, createdBy: uid },
            "createdAt",
          ),
        ),
      ];
      if (profile.status === "Ready")
        writes.push(
          write(
            "signatureMappings/" + tid,
            withoutId(sourceSignatureMapping(template, profileLayout(profile))),
            "createdAt",
          ),
        );
      await post(":commit", { writes });
      if (!match(await get(form, machinePath, source, profilePath)))
        throw Error("Import verification failed for " + machine.id);
    }
    verified++;
  }
  console.log("Verified import count:", verified);
}
