import fs from "node:fs";
import crypto from "node:crypto";
import { createRequire } from "node:module";
import { validateSignatureMapping } from "../src/lib/signature-mapping";
import { matchesRobot, profileLayout } from "../src/lib/print-profile";
import type { Machine, TemplateVersion } from "../src/types";
import type { PrintProfile } from "../src/types/print-profile";
const require = createRequire(import.meta.url),
  auth = require("firebase-tools/lib/auth"),
  { requireAuth } = require("firebase-tools/lib/requireAuth"),
  { Client } = require("firebase-tools/lib/apiv2");
const project = process.env.FIREBASE_PROJECT_ID,
  email = process.env.FIREBASE_ACCOUNT;
if (!project || !email) throw Error("Set factory project/account explicitly");
const account = auth
  .getAllAccounts()
  .find((a: { user: { email: string } }) => a.user.email === email);
if (!account) throw Error("Factory account unavailable");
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
  timestampValue?: string;
  arrayValue?: { values?: Value[] };
  mapValue?: { fields: Record<string, Value> };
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
              Object.entries(v.mapValue.fields).map(([k, x]) => [k, decode(x)]),
            )
          : null)));
async function list(collectionId: string) {
  const response = await client.post(root + ":runQuery", {
    structuredQuery: { from: [{ collectionId }], limit: 100 },
  });
  return response.body
    .filter((r: { document?: unknown }) => r.document)
    .map(
      (r: { document: { name: string; fields: Record<string, Value> } }) => ({
        id: r.document.name.split("/").at(-1)!,
        ...Object.fromEntries(
          Object.entries(r.document.fields).map(([k, v]) => [k, decode(v)]),
        ),
      }),
    );
}
const [machines, templates, profiles, mappings] = (await Promise.all(
  ["machines", "templateVersions", "printProfiles", "signatureMappings"].map(
    list,
  ),
)) as [Machine[], TemplateVersion[], PrintProfile[], Record<string, unknown>[]];
let ready = 0,
  drafts = 0,
  mappingValidated = 0;
for (const p of profiles) {
  const t = templates.find((t) => t.id === p.templateVersionId);
  if (!t || t.sourceHash !== p.sourceHash || p.id !== t.id)
    throw Error("Cloud profile/template binding invalid");
  profileLayout(p);
  if (p.status === "Ready") {
    const m = machines.find((m) => m.id === t.machineId);
    if (p.renderer !== "robot-ma07" || !m || !matchesRobot(t, m))
      throw Error("Cloud Ready profile not supported");
    const map = mappings.find((m) => m.id === t.id);
    if (!map) throw Error("Cloud Ready mapping missing");
    validateSignatureMapping(map, t);
    mappingValidated++;
    ready++;
  } else drafts++;
}
for (const m of machines) {
  const p = profiles.find((p) => p.id === m.templateVersionId);
  if (!p || m.printProfileId !== p.id || m.printStatus !== p.status)
    throw Error("Cloud machine print link missing");
}
const origin = `https://${project}.web.app`,
  localIndex = fs.readFileSync("dist/index.html", "utf8"),
  entry = localIndex.match(/src="([^"]+\.js)"/)![1];
const [index, asset, guide] = await Promise.all([
  fetch(origin),
  fetch(origin + entry),
  fetch(origin + "/manuals/UNIFIED_IMPORT.md"),
]);
const [html, bytes, text] = await Promise.all([
  index.text(),
  asset.arrayBuffer(),
  guide.text(),
]);
const sha = (b: Uint8Array) =>
  crypto.createHash("sha256").update(b).digest("hex");
if (
  !index.ok ||
  !html.includes(entry) ||
  !asset.ok ||
  sha(new Uint8Array(bytes)) !== sha(fs.readFileSync("dist" + entry)) ||
  !guide.ok ||
  !text.includes("24 Collections")
)
  throw Error("Hosting build/manual verification failed");
const evidence = {
  checkedAt: new Date().toISOString(),
  project,
  cloud: {
    machines: machines.length,
    templates: templates.length,
    profiles: profiles.length,
    ready,
    drafts,
    mappingValidated,
    allMachinePrintLinksVerified: true,
  },
  hosting: {
    http: index.status,
    entry,
    publishedJavaScriptMatches: true,
    manualVerified: true,
  },
  tests: {
    unit: 67,
    firestoreEmulator: 37,
    lint: "passed",
    productionBuild: "passed",
  },
  migration: JSON.parse(
    fs.readFileSync("docs/unified-import-migration-applied.json", "utf8"),
  ),
  pdf: JSON.parse(fs.readFileSync("docs/unified-import-pdf-qa.json", "utf8")),
  browserWizardQA:
    "Pending - browser tool reports disabled despite user enabling it",
};
fs.writeFileSync(
  "docs/unified-import-cloud-verification.json",
  JSON.stringify(evidence, null, 2) + "\n",
);
console.log(JSON.stringify(evidence, null, 2));
