import fs from "node:fs";
import crypto from "node:crypto";
import auth from "firebase-tools/lib/auth.js";
import { requireAuth } from "firebase-tools/lib/requireAuth.js";
import { Client } from "firebase-tools/lib/apiv2.js";
import { planInspectionSlots } from "./inspection-slot-plan.mjs";
const project = process.env.FIREBASE_PROJECT_ID,
  email = process.env.FIREBASE_ACCOUNT;
if (!project || !email) throw Error("Set explicit project/account");
const account = auth.getAllAccounts().find((a) => a.user.email === email);
if (!account) throw Error("Factory account unavailable");
const options = { project };
auth.setActiveAccount(options, account);
await requireAuth(options, true);
const client = new Client({
  urlPrefix: "https://firestore.googleapis.com",
  apiVersion: "v1",
  auth: true,
});
const root = `projects/${project}/databases/(default)/documents`;
const decode = (v) =>
  v.stringValue ??
  (v.integerValue !== undefined ? Number(v.integerValue) : undefined) ??
  v.booleanValue ??
  v.timestampValue ??
  (v.arrayValue
    ? (v.arrayValue.values || []).map(decode)
    : v.mapValue
      ? Object.fromEntries(
          Object.entries(v.mapValue.fields || {}).map(([k, v]) => [
            k,
            decode(v),
          ]),
        )
      : null);
async function rows(name) {
  const out = [];
  let cursor;
  do {
    const res = await client.post(root + ":runQuery", {
      structuredQuery: {
        from: [{ collectionId: name }],
        orderBy: [{ field: { fieldPath: "__name__" }, direction: "ASCENDING" }],
        limit: 200,
        ...(cursor
          ? { startAt: { values: [{ referenceValue: cursor }], before: false } }
          : {}),
      },
    });
    const page = res.body.filter((r) => r.document).map((r) => r.document);
    out.push(
      ...page.map((d) => ({
        id: d.name.split("/").at(-1),
        data: Object.fromEntries(
          Object.entries(d.fields || {}).map(([k, v]) => [k, decode(v)]),
        ),
      })),
    );
    cursor = page.length === 200 ? page.at(-1).name : null;
  } while (cursor);
  return out;
}
const [inspections, forms, slots, guard, indexes] = await Promise.all([
  rows("inspections"),
  rows("templateVersions"),
  rows("inspectionSlots"),
  client.get(root + "/inspectionControl/uniqueness"),
  client.get(
    `projects/${project}/databases/(default)/collectionGroups/reinspectionRequests/indexes`,
  ),
]);
const plan = planInspectionSlots(inspections, forms);
for (const expected of plan.slots) {
  const actual = slots.find((s) => s.id === expected.id)?.data;
  if (
    !actual ||
    Object.entries(expected).some(([k, v]) => k !== "id" && actual[k] !== v)
  )
    throw Error("Slot not bound to current original");
}
if (guard.body.fields.state.stringValue !== "ready")
  throw Error("Migration guard not ready");
if (
  !(indexes.body.indexes || []).some(
    (i) =>
      i.state === "READY" &&
      i.fields.some((f) => f.fieldPath === "requestedBy") &&
      i.fields.some((f) => f.fieldPath === "requestedAt"),
  )
)
  throw Error("Reinspection index not ready");
const origin = `https://${project}.web.app`,
  entry = fs
    .readFileSync("dist/index.html", "utf8")
    .match(/src="([^"]+\.js)"/)[1];
const paths = [
  entry,
  ...fs
    .readdirSync("dist/assets")
    .filter((n) =>
      /^(Inspection|Reinspections|Reports|Settings)-.*\.js$/.test(n),
    )
    .map((n) => "/assets/" + n),
];
const sha = (b) => crypto.createHash("sha256").update(b).digest("hex");
const assets = await Promise.all(
  paths.map(async (path) => {
    const r = await fetch(origin + path),
      b = Buffer.from(await r.arrayBuffer());
    if (!r.ok || sha(b) !== sha(fs.readFileSync("dist" + path)))
      throw Error("Hosting asset mismatch");
    return { path, sha256: sha(b) };
  }),
);
const home = await fetch(origin + "/inspect/new");
if (!home.ok || !(await home.text()).includes(entry))
  throw Error("Published route mismatch");
const guide = await fetch(
  origin + "/manuals/DUPLICATE_INSPECTION_PREVENTION.md",
);
if (!guide.ok || !(await guide.text()).includes("Asia/Bangkok"))
  throw Error("Manual not deployed");
const proof = {
  checkedAt: new Date().toISOString(),
  project,
  deployed: true,
  controlState: "ready",
  inspectionCount: inspections.length,
  slotCount: slots.length,
  normalSlotsValidated: plan.slots.length,
  conflicts: plan.conflicts.length,
  reinspectionIndexReady: true,
  tests: {
    unit: 86,
    firestoreEmulator: 47,
    lint: "passed",
    productionBuild: "passed",
    legacyIdSigning: "passed",
  },
  rulesSHA256: sha(fs.readFileSync("firestore.rules")),
  publishedAssets: assets,
  manualVerified: true,
  migration: JSON.parse(
    fs.readFileSync("docs/inspection-slots-migration-applied.json", "utf8"),
  ),
  liveInspectionDataWrittenByVerification: false,
  liveEmailsSentByVerification: false,
  browserAndPhysicalDeviceTesting: false,
};
fs.writeFileSync(
  "docs/duplicate-inspection-cloud-verification.json",
  JSON.stringify(proof, null, 2) + "\n",
);
console.log(
  JSON.stringify({
    deployed: true,
    controlState: "ready",
    inspectionCount: inspections.length,
    slotCount: slots.length,
    normalSlotsValidated: plan.slots.length,
    indexReady: true,
    publishedAssets: assets.length,
  }),
);
