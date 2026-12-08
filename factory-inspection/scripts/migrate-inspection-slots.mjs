import fs from "node:fs";
import { randomUUID } from "node:crypto";
import auth from "firebase-tools/lib/auth.js";
import { requireAuth } from "firebase-tools/lib/requireAuth.js";
import { Client } from "firebase-tools/lib/apiv2.js";
import { planInspectionSlots } from "./inspection-slot-plan.mjs";
const project = process.env.FIREBASE_PROJECT_ID,
  accountEmail = process.env.FIREBASE_ACCOUNT;
if (!project || !accountEmail)
  throw Error("Set explicit FIREBASE_PROJECT_ID and FIREBASE_ACCOUNT");
const account = auth
  .getAllAccounts()
  .find((a) => a.user.email === accountEmail);
if (!account) throw Error("Factory account not authenticated");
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
function decode(v) {
  if (v.stringValue !== undefined) return v.stringValue;
  if (v.integerValue !== undefined) return Number(v.integerValue);
  if (v.booleanValue !== undefined) return v.booleanValue;
  if (v.timestampValue !== undefined) return v.timestampValue;
  if (v.arrayValue) return (v.arrayValue.values || []).map(decode);
  if (v.mapValue)
    return Object.fromEntries(
      Object.entries(v.mapValue.fields || {}).map(([k, v]) => [k, decode(v)]),
    );
  return null;
}
function fields(data) {
  return Object.fromEntries(
    Object.entries(data).map(([k, v]) => [
      k,
      typeof v === "boolean"
        ? { booleanValue: v }
        : typeof v === "number"
          ? { integerValue: String(v) }
          : { stringValue: v },
    ]),
  );
}
async function scan(collection) {
  const rows = [];
  let cursor;
  do {
    const result = await client.post(root + ":runQuery", {
      structuredQuery: {
        from: [{ collectionId: collection }],
        orderBy: [{ field: { fieldPath: "__name__" }, direction: "ASCENDING" }],
        limit: 200,
        ...(cursor
          ? { startAt: { values: [{ referenceValue: cursor }], before: false } }
          : {}),
      },
    });
    const page = result.body.filter((r) => r.document).map((r) => r.document);
    rows.push(
      ...page.map((d) => ({
        id: d.name.split("/").at(-1),
        name: d.name,
        updateTime: d.updateTime,
        data: Object.fromEntries(
          Object.entries(d.fields || {}).map(([k, v]) => [k, decode(v)]),
        ),
      })),
    );
    cursor = page.length === 200 ? page.at(-1).name : null;
  } while (cursor);
  return rows;
}
const guardName = root + "/inspectionControl/uniqueness",
  runId = randomUUID();
let guard = await client.get(guardName, { resolveOnHTTPError: true });
if (![200, 404].includes(guard.status))
  throw Error("Cannot read migration guard");
if (apply) {
  if (guard.body.fields?.state?.stringValue === "migrating") {
    const lease = Date.parse(
      guard.body.fields?.leaseAt?.timestampValue ||
        guard.body.fields?.startedAt?.timestampValue ||
        "",
    );
    if (
      !process.argv.includes("--resume") ||
      !Number.isFinite(lease) ||
      Date.now() - lease < 10 * 60000
    )
      throw Error(
        "Migration already running or paused. Use --resume only after its 10-minute lease expires; do not run concurrently.",
      );
  }
  if (!process.argv.includes("--rules-enforced"))
    throw Error(
      "Deploy uniqueness Rules first, then pass --rules-enforced; legacy creates must already be denied",
    );
  await client.post(root + ":commit", {
    writes: [
      {
        update: {
          name: guardName,
          fields: {
            ...fields({ state: "migrating", actor: accountEmail, runId }),
            leaseAt: { timestampValue: new Date().toISOString() },
            startedAt: { timestampValue: new Date().toISOString() },
          },
        },
        currentDocument:
          guard.status === 404
            ? { exists: false }
            : { updateTime: guard.body.updateTime },
      },
    ],
  });
}
const [inspections, templates, existing] = await Promise.all([
  scan("inspections"),
  scan("templateVersions"),
  scan("inspectionSlots"),
]);
const plan = planInspectionSlots(inspections, templates);
const evidence = {
  checkedAt: new Date().toISOString(),
  project,
  apply,
  inspectionCount: plan.inspectionCount,
  slots: plan.slots.length,
  conflicts: plan.conflicts,
  errors: plan.errors,
  originalInspectionsChanged: 0,
  signaturesChanged: 0,
  auditLogsChanged: 0,
  slotsCreated: 0,
};
const report = `docs/inspection-slots-migration-${apply ? "applied" : "dry-run"}.json`;
fs.writeFileSync(report, JSON.stringify(evidence, null, 2) + "\n");
if (plan.errors.length)
  throw Error(
    "Migration identity errors; report saved. Do not enable creation until resolved.",
  );
if (apply) {
  for (const slot of plan.slots) {
    const prior = existing.find((s) => s.id === slot.id),
      { id, ...data } = slot;
    if (prior) {
      for (const key of [
        "machineId",
        "formFamily",
        "frequency",
        "date",
        "inspectionId",
        "status",
        "revision",
      ])
        if (prior.data[key] !== data[key])
          throw Error(
            "Existing slot mismatch: " +
              id +
              "; leave migration paused for review",
          );
      continue;
    }
    const now = new Date().toISOString();
    // Rules freeze inspection writes while this guard is held. Refresh the
    // lease in the same atomic commit as each create-only slot.
    guard = await client.get(guardName);
    if (
      guard.body.fields?.runId?.stringValue !== runId ||
      guard.body.fields?.state?.stringValue !== "migrating"
    )
      throw Error(
        "Migration lease ownership changed; stop without enabling creation",
      );
    const writes = [
      {
        update: {
          name: guardName,
          fields: { leaseAt: { timestampValue: now } },
        },
        updateMask: { fieldPaths: ["leaseAt"] },
        currentDocument: { updateTime: guard.body.updateTime },
      },
    ];
    writes.push({
      update: {
        name: root + "/inspectionSlots/" + id,
        fields: {
          ...fields(data),
          createdAt: { timestampValue: now },
          updatedAt: { timestampValue: now },
        },
      },
      currentDocument: { exists: false },
    });
    await client.post(root + ":commit", { writes });
    evidence.slotsCreated++;
    fs.writeFileSync(report, JSON.stringify(evidence, null, 2) + "\n");
  }
  const after = await scan("inspections");
  if (
    after.length !== inspections.length ||
    after.some(
      (r) =>
        inspections.find((o) => o.id === r.id)?.updateTime !== r.updateTime,
    )
  )
    throw Error(
      "An original changed during migration; keep guard paused for manual review",
    );
  evidence.originalUpdateTimesVerified = true;
  guard = await client.get(guardName);
  if (
    guard.body.fields?.runId?.stringValue !== runId ||
    guard.body.fields?.state?.stringValue !== "migrating"
  )
    throw Error(
      "Migration lease ownership changed; do not release another run's guard",
    );
  await client.post(root + ":commit", {
    writes: [
      {
        update: {
          name: guardName,
          fields: {
            ...fields({
              state: "ready",
              actor: accountEmail,
              slots: plan.slots.length,
              conflicts: plan.conflicts.length,
            }),
            completedAt: { timestampValue: new Date().toISOString() },
          },
        },
        currentDocument: { updateTime: guard.body.updateTime },
      },
    ],
  });
  evidence.ready = true;
  fs.writeFileSync(report, JSON.stringify(evidence, null, 2) + "\n");
}
console.log(JSON.stringify(evidence, null, 2));
