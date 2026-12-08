import { captureLayout } from "../src/lib/source-layout";
// Create-only migration using the already-authorized factory Firebase CLI account.
// Dry run by default. Never writes inspections, signature snapshots, auditLogs or templates.
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { createRequire } from "node:module";
import { buildPrintProfile } from "../src/lib/print-profile";
import { readWorkbook } from "../src/lib/excel";
import { referenceSignatureMapping } from "../src/lib/signature-mapping";
import type { Machine, TemplateVersion } from "../src/types";
const require = createRequire(import.meta.url),
  auth = require("firebase-tools/lib/auth"),
  { requireAuth } = require("firebase-tools/lib/requireAuth"),
  { Client } = require("firebase-tools/lib/apiv2");
const project = process.env.FIREBASE_PROJECT_ID,
  email = process.env.FIREBASE_ACCOUNT,
  actor = process.env.FIREBASE_ACTOR_UID;
if (!project || !email || !actor)
  throw Error(
    "Set FIREBASE_PROJECT_ID, FIREBASE_ACCOUNT and FIREBASE_ACTOR_UID explicitly",
  );
const account = auth
  .getAllAccounts()
  .find((a: { user: { email: string } }) => a.user.email === email);
if (!account) throw Error("Factory CLI account not available");
const options = { project };
auth.setActiveAccount(options, account);
await requireAuth(options, true);
const client = new Client({
    urlPrefix: "https://firestore.googleapis.com",
    apiVersion: "v1",
    auth: true,
  }),
  root = `projects/${project}/databases/(default)/documents`;
type Value = {
  stringValue?: string;
  integerValue?: string;
  doubleValue?: number;
  booleanValue?: boolean;
  nullValue?: null;
  timestampValue?: string;
  arrayValue?: { values?: Value[] };
  mapValue?: { fields: Record<string, Value> };
};
type Document = {
  name: string;
  fields: Record<string, Value>;
  updateTime: string;
};
const decode = (v: Value): unknown =>
  v.stringValue ??
  (v.integerValue !== undefined
    ? Number(v.integerValue)
    : (v.doubleValue ??
      v.booleanValue ??
      v.timestampValue ??
      (v.arrayValue
        ? (v.arrayValue.values || []).map(decode)
        : v.mapValue
          ? Object.fromEntries(
              Object.entries(v.mapValue.fields || {}).map(([k, x]) => [
                k,
                decode(x),
              ]),
            )
          : null)));
const fields = (d: Document) =>
  Object.fromEntries(Object.entries(d.fields).map(([k, v]) => [k, decode(v)]));
const encode = (v: unknown): Value =>
  typeof v === "string"
    ? { stringValue: v }
    : typeof v === "number"
      ? Number.isInteger(v)
        ? { integerValue: String(v) }
        : { doubleValue: v }
      : typeof v === "boolean"
        ? { booleanValue: v }
        : v === null
          ? { nullValue: null }
          : Array.isArray(v)
            ? { arrayValue: { values: v.map(encode) } }
            : {
                mapValue: {
                  fields: Object.fromEntries(
                    Object.entries(v as object).map(([k, x]) => [k, encode(x)]),
                  ),
                },
              };
async function list(name: string) {
  const rows: Document[] = [];
  let last = "";
  while (true) {
    const r = await client.post(root + ":runQuery", {
      structuredQuery: {
        from: [{ collectionId: name }],
        orderBy: [{ field: { fieldPath: "__name__" }, direction: "ASCENDING" }],
        limit: 100,
        ...(last
          ? { startAt: { before: false, values: [{ referenceValue: last }] } }
          : {}),
      },
    });
    if (!Array.isArray(r.body))
      throw Error("Unexpected Firestore query response");
    const page = r.body
      .filter((x: { document?: Document }) => x.document)
      .map((x: { document: Document }) => x.document);
    rows.push(...page);
    if (page.length < 100) return rows;
    last = page.at(-1)!.name;
  }
}
const actorDoc = await client.get(`${root}/users/${actor}`),
  actorProfile = fields(actorDoc.body);
if (
  !actorProfile.active ||
  !actorProfile.admin ||
  (actorProfile.approvalStatus && actorProfile.approvalStatus !== "approved")
)
  throw Error("The migration actor is not an approved active administrator");
const [machineDocs, templateDocs, profileDocs, sourceDocs, mappingDocs] =
  await Promise.all(
    [
      "machines",
      "templateVersions",
      "printProfiles",
      "importSources",
      "signatureMappings",
    ].map(list),
  );
const map = (docs: Document[]) =>
  new Map(docs.map((d) => [d.name.split("/").at(-1)!, d]));
const machines = map(machineDocs),
  profiles = map(profileDocs),
  sources = map(sourceDocs),
  mappings = map(mappingDocs);
const files = new Map<string, { bytes: Buffer; name: string }>();
for (const name of fs
  .readdirSync("../MA-02")
  .filter((n) => /\.xlsx?$/i.test(n))) {
  const bytes = fs.readFileSync(path.join("../MA-02", name));
  files.set(crypto.createHash("sha256").update(bytes).digest("hex"), {
    bytes,
    name,
  });
}
const layouts = new Map<string, ReturnType<typeof readWorkbook>>();
const apply = process.argv.includes("--apply"),
  summary = {
    project,
    apply,
    templates: templateDocs.length,
    profilesCreated: 0,
    machinesLinked: 0,
    sourcesCreated: 0,
    mappingsCreated: 0,
    ready: 0,
    printSetupRequired: 0,
    unchanged: 0,
    failed: [] as string[],
    checkedAt: new Date().toISOString(),
    writtenCollections: [] as string[],
    preservationVerified: null as boolean | null,
  };
for (const doc of templateDocs) {
  try {
    const id = doc.name.split("/").at(-1)!,
      t = { ...fields(doc), id } as TemplateVersion,
      mDoc = machines.get(t.machineId);
    if (!mDoc) throw Error("Template has no machine: " + id);
    const m = { ...fields(mDoc), id: t.machineId } as Machine;
    const existing = profiles.get(id);
    let profile = existing
      ? ({ ...fields(existing), id } as unknown as ReturnType<
          typeof buildPrintProfile
        >)
      : null;
    if (!profile) {
      const source = files.get(t.sourceHash);
      let layout;
      if (source) {
        let book = layouts.get(t.sourceHash);
        if (!book) {
          book = readWorkbook(
            source.bytes.buffer.slice(
              source.bytes.byteOffset,
              source.bytes.byteOffset + source.bytes.length,
            ),
          );
          layouts.set(t.sourceHash, book);
        }
        if (book.Sheets[t.sheetName]) layout = captureLayout(book, t.sheetName);
      }
      profile = buildPrintProfile(t, m, layout);
    }
    if (profile.sourceHash !== t.sourceHash || profile.templateVersionId !== id)
      throw Error("Existing profile binding conflicts: " + id);
    const writes: object[] = [],
      at = new Date().toISOString();
    const create = (
      collection: string,
      key: string,
      data: Record<string, unknown>,
      timeField: string,
    ) =>
      writes.push({
        update: {
          name: `${root}/${collection}/${key}`,
          fields: {
            ...Object.fromEntries(
              Object.entries(data).map(([k, v]) => [k, encode(v)]),
            ),
            [timeField]: { timestampValue: at },
          },
        },
        currentDocument: { exists: false },
      });
    if (!existing) {
      const { id: ignored, ...data } = profile;
      void ignored;
      create("printProfiles", id, { ...data, createdBy: actor }, "createdAt");
      summary.profilesCreated++;
      create(
        "importJobs",
        "profile__" + id,
        {
          templateVersionId: id,
          sourceFile: t.sourceFile,
          sourceHash: t.sourceHash,
          actorUid: actor,
          origin: "migration",
          status: "Imported",
          printStatus: profile.status,
        },
        "at",
      );
    }
    if (profile.status === "Ready" && !mappings.has(id)) {
      const { id: ignored, ...data } = referenceSignatureMapping(t);
      void ignored;
      create("signatureMappings", id, data, "createdAt");
      summary.mappingsCreated++;
    }
    if (
      m.templateVersionId === id &&
      (m.printProfileId !== id || m.printStatus !== profile.status)
    ) {
      writes.push({
        update: {
          name: mDoc.name,
          fields: {
            printProfileId: { stringValue: id },
            printStatus: { stringValue: profile.status },
            updatedAt: { timestampValue: at },
          },
        },
        updateMask: {
          fieldPaths: ["printProfileId", "printStatus", "updatedAt"],
        },
        currentDocument: { updateTime: mDoc.updateTime },
      });
      summary.machinesLinked++;
    }
    const sourceId = t.sourceHash + "__" + t.sheetName;
    if (!sources.has(sourceId)) {
      create(
        "importSources",
        sourceId,
        {
          sourceHash: t.sourceHash,
          sheetName: t.sheetName,
          machineId: t.machineId,
          templateVersionId: id,
          actorUid: actor,
        },
        "at",
      );
      sources.set(sourceId, { name: "planned", fields: {}, updateTime: "" });
      summary.sourcesCreated++;
    }
    if (profile.status === "Ready") summary.ready++;
    else summary.printSetupRequired++;
    if (writes.length) {
      if (apply) {
        const allowed = new Set([
          "printProfiles",
          "machines",
          "signatureMappings",
          "importSources",
          "importJobs",
        ]);
        for (const write of writes) {
          const name = (write as { update: { name: string } }).update.name
            .slice(root.length + 1)
            .split("/")[0];
          if (!allowed.has(name))
            throw Error("Protected collection write blocked");
          if (!summary.writtenCollections.includes(name))
            summary.writtenCollections.push(name);
        }
        await client.post(root + ":commit", { writes });
      }
    } else summary.unchanged++;
  } catch (e) {
    summary.failed.push(e instanceof Error ? e.message : String(e));
  }
}
if (apply) {
  const stable = (v: unknown): unknown =>
    Array.isArray(v)
      ? v.map(stable)
      : v && typeof v === "object"
        ? Object.fromEntries(
            Object.entries(v)
              .sort(([a], [b]) => a.localeCompare(b))
              .map(([k, x]) => [k, stable(x)]),
          )
        : v;
  const digest = (v: unknown) =>
    crypto
      .createHash("sha256")
      .update(JSON.stringify(stable(v)))
      .digest("hex");
  const [afterTemplates, afterMachines, afterMappings] = await Promise.all(
    ["templateVersions", "machines", "signatureMappings"].map(list),
  );
  const unchanged = (
    before: Document[],
    after: Document[],
    ignored: string[] = [],
  ) =>
    before.every((doc) => {
      const current = after.find((d) => d.name === doc.name);
      const filter = (fields: Record<string, Value>) =>
        Object.fromEntries(
          Object.entries(fields).filter(([k]) => !ignored.includes(k)),
        );
      return (
        current && digest(filter(current.fields)) === digest(filter(doc.fields))
      );
    });
  summary.preservationVerified =
    unchanged(templateDocs, afterTemplates) &&
    unchanged(machineDocs, afterMachines, [
      "printProfileId",
      "printStatus",
      "updatedAt",
    ]) &&
    unchanged(mappingDocs, afterMappings);
  if (!summary.preservationVerified)
    summary.failed.push(
      "Original template/machine/mapping verification differed; inspect concurrent changes",
    );
}
fs.mkdirSync("docs", { recursive: true });
fs.writeFileSync(
  `docs/unified-import-migration-${apply ? "applied" : "dry-run"}.json`,
  JSON.stringify(summary, null, 2) + "\n",
);
console.log(JSON.stringify(summary, null, 2));
if (summary.failed.length) process.exitCode = 1;
