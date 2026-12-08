// Cache display emails from trusted Auth, never from editable users.email.
// This does not assign roles/machines, enable workflows or send any mail.
import fs from "node:fs";
import auth from "firebase-tools/lib/auth.js";
import { requireAuth } from "firebase-tools/lib/requireAuth.js";
import { Client } from "firebase-tools/lib/apiv2.js";
const project = process.env.FIREBASE_PROJECT_ID,
  email = process.env.FIREBASE_ACCOUNT;
if (!project || !email)
  throw Error("Set FIREBASE_PROJECT_ID and FIREBASE_ACCOUNT explicitly");
const account = auth.getAllAccounts().find((a) => a.user.email === email);
if (!account) throw Error("Factory CLI account unavailable");
const options = { project };
auth.setActiveAccount(options, account);
await requireAuth(options, true);
const store = new Client({
    urlPrefix: "https://firestore.googleapis.com",
    apiVersion: "v1",
    auth: true,
  }),
  identity = new Client({
    urlPrefix: "https://identitytoolkit.googleapis.com",
    apiVersion: "v1",
    auth: true,
  }),
  root = `projects/${project}/databases/(default)/documents`;
const response = await store.post(root + ":runQuery", {
    structuredQuery: { from: [{ collectionId: "users" }], limit: 101 },
  }),
  profiles = response.body.filter((r) => r.document).map((r) => r.document);
if (profiles.length > 100)
  throw Error("More than 100 users: use paginated migration before applying");
const uids = profiles.map((d) => d.name.split("/").at(-1)),
  accounts = [];
for (let i = 0; i < uids.length; i += 20) {
  const result = await identity.post(`projects/${project}/accounts:lookup`, {
    localId: uids.slice(i, i + 20),
  });
  accounts.push(...(result.body.users || []));
}
const apply = process.argv.includes("--apply"),
  proof = {
    checkedAt: new Date().toISOString(),
    project,
    apply,
    profiles: uids.length,
    verifiedGoogle: 0,
    unavailable: 0,
    cacheUpdated: 0,
    authApiReadVerified: true,
    sentEmails: 0,
  };
for (const uid of uids) {
  const a = accounts.find((a) => a.localId === uid),
    google = a?.providerUserInfo?.find((p) => p.providerId === "google.com"),
    valid = Boolean(
      a &&
      !a.disabled &&
      a.emailVerified === true &&
      google?.email &&
      google.email.toLowerCase() === a.email?.toLowerCase(),
    );
  if (valid) proof.verifiedGoogle++;
  else proof.unavailable++;
  if (apply) {
    await store.post(root + ":commit", {
      writes: [
        {
          update: {
            name: `${root}/userAuthEmails/${uid}`,
            fields: {
              userId: { stringValue: uid },
              email: { stringValue: valid ? a.email : "" },
              emailVerified: { booleanValue: valid },
              provider: { stringValue: valid ? "google.com" : "" },
              disabled: { booleanValue: !a || Boolean(a.disabled) },
              updatedAt: { timestampValue: new Date().toISOString() },
            },
          },
        },
      ],
    });
    proof.cacheUpdated++;
  }
}
// Verify automatic role queries and live verified recipients without sending.
proof.roleRecipientCounts = {};
for (const role of ["reviewer", "acknowledger"]) {
  const result = await store.post(root + ":runQuery", {
    structuredQuery: {
      from: [{ collectionId: "users" }],
      where: {
        fieldFilter: {
          field: { fieldPath: "roles" },
          op: "ARRAY_CONTAINS",
          value: { stringValue: role },
        },
      },
      orderBy: [{ field: { fieldPath: "__name__" }, direction: "ASCENDING" }],
      limit: 100,
    },
  });
  proof.roleRecipientCounts[role] = result.body
    .filter((r) => r.document)
    .filter(({ document: d }) => {
      const uid = d.name.split("/").at(-1),
        f = d.fields,
        a = accounts.find((a) => a.localId === uid);
      const google = a?.providerUserInfo?.find(
        (p) => p.providerId === "google.com",
      );
      return (
        f.active?.booleanValue === true &&
        (!f.approvalStatus || f.approvalStatus.stringValue === "approved") &&
        a &&
        !a.disabled &&
        a.emailVerified === true &&
        google?.email?.toLowerCase() === a.email?.toLowerCase()
      );
    }).length;
}
proof.roleQueriesVerified = true;
const runtime = await store.get(root + "/notificationRuntime/state"),
  settings = await store.get(root + "/notificationSettings/global");
proof.cloudWorkerVersion = Number(
  runtime.body.fields.workerVersion?.integerValue || 1,
);
proof.legacyWorkflowEnabled = settings.body.fields.workflowEnabled.booleanValue;
proof.emergencyStop = settings.body.fields.emergencyStop?.booleanValue || false;
proof.effectiveWorkflowEnabled =
  runtime.body.fields.effectiveWorkflowEnabled?.booleanValue || false;
fs.writeFileSync(
  `docs/auth-email-cache-${apply ? "applied" : "dry-run"}.json`,
  JSON.stringify(proof, null, 2) + "\n",
);
console.log(JSON.stringify(proof, null, 2));
