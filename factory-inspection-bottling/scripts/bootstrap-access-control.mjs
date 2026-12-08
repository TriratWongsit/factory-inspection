// One-time, create-only initialization. Uses the existing Firebase CLI account; no key is written.
import auth from "firebase-tools/lib/auth.js";
import { requireAuth } from "firebase-tools/lib/requireAuth.js";
import { Client } from "firebase-tools/lib/apiv2.js";
(async () => {
  const project = process.env.FIREBASE_PROJECT_ID,
    email = process.env.FIREBASE_ACCOUNT;
  if (!project || !email)
    throw Error("Set FIREBASE_PROJECT_ID and FIREBASE_ACCOUNT explicitly");
  const account = auth.getAllAccounts().find((a) => a.user.email === email);
  if (!account)
    throw Error("Sign in to Firebase CLI with the selected factory account");
  const options = { project };
  auth.setActiveAccount(options, account);
  await requireAuth(options, true);
  const client = new Client({
      urlPrefix: "https://firestore.googleapis.com",
      apiVersion: "v1",
      auth: true,
    }),
    root = `projects/${project}/databases/(default)/documents`;
  const response = await client.post(`${root}:runQuery`, {
    structuredQuery: {
      from: [{ collectionId: "users" }],
      where: {
        fieldFilter: {
          field: { fieldPath: "admin" },
          op: "EQUAL",
          value: { booleanValue: true },
        },
      },
    },
  });
  const admins = response.body
    .filter((r) => r.document)
    .map((r) => r.document)
    .filter(
      (d) =>
        d.fields.active?.booleanValue &&
        (!d.fields.approvalStatus ||
          d.fields.approvalStatus.stringValue === "approved"),
    );
  if (!admins.length)
    throw Error("At least one approved active administrator must exist");
  const path = `${root}/accessControl/admins`;
  try {
    const existing = await client.get(path);
    if (Number(existing.body.fields.count.integerValue) !== admins.length)
      throw Error("Counter mismatch: stop and audit administrator profiles");
    console.log("Existing administrator counter verified; no changes.");
    return;
  } catch (e) {
    if (e.status !== 404 && !String(e.message).includes("404")) throw e;
  }
  await client.post(`${root}:commit`, {
    writes: [
      {
        update: {
          name: path,
          fields: {
            count: { integerValue: String(admins.length) },
            targetUid: { stringValue: "" },
            auditId: { stringValue: "bootstrap" },
            updatedBy: { stringValue: "trusted-bootstrap" },
            updatedAt: { timestampValue: new Date().toISOString() },
          },
        },
        currentDocument: { exists: false },
      },
    ],
  });
  console.log(
    `Initialized administrator counter (${admins.length}); existing users and records unchanged.`,
  );
})().catch((e) => {
  console.error(e.message);
  process.exitCode = 1;
});
