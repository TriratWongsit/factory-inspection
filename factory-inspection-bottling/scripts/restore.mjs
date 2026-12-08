import fs from "node:fs/promises";
import crypto from "node:crypto";
import { Timestamp } from "firebase-admin/firestore";
import { adminDatabase, argument } from "./admin.mjs";
import {
  collectionNames,
  reviveValue,
  validateBackup,
  restoreNotificationData,
} from "./backup-format.mjs";
const input = argument("--file");
if (!input)
  throw new Error(
    "Usage: npm run restore -- --file backup.json [--apply --confirm-project target-project]",
  );
const text = await fs.readFile(input, "utf8"),
  checksum = await fs.readFile(input + ".sha256", "utf8").catch(() => null);
if (
  checksum &&
  crypto.createHash("sha256").update(text).digest("hex") !== checksum.trim()
)
  throw new Error("SHA256 mismatch");
const backup = validateBackup(JSON.parse(text)),
  target = process.env.FIREBASE_PROJECT_ID,
  db = adminDatabase(target),
  apply = process.argv.includes("--apply");
if (apply && argument("--confirm-project") !== target)
  throw new Error(
    "Explicit --confirm-project must match target FIREBASE_PROJECT_ID",
  );
// Restore only to empty collections. Never overwrite signed records or roles in an active system.
for (const name of collectionNames) {
  const snap = await db.collection(name).limit(1).get();
  if (!snap.empty)
    throw new Error(
      `Target ${name} is not empty. Use a separate recovery project.`,
    );
}
const count = Object.values(backup.collections).reduce(
  (n, rows) => n + rows.length,
  0,
);
console.log(
  `Validated ${count} documents. Source: ${backup.projectId}; target: ${target}. ${apply ? "APPLY" : "DRY RUN (no writes)"}`,
);
if (apply) {
  const writer = db.bulkWriter();
  writer.onWriteError((error) => {
    console.error(error.code, error.documentRef.path);
    return error.failedAttempts < 3;
  });
  const jobs = [];
  const monthlyControl = backup.collections.inspectionControl.find(
    (row) => row.id === "monthlyAcknowledgment",
  );
  for (const name of collectionNames)
    for (const row of backup.collections[name]) {
      if (name === "inspectionControl" && row.id === "monthlyAcknowledgment")
        continue;
      jobs.push(
        writer.create(
          db.collection(name).doc(row.id),
          reviveValue(restoreNotificationData(name, row.data), Timestamp),
        ),
      );
    }
  await writer.close();
  const results = await Promise.allSettled(jobs),
    failed = results.filter((r) => r.status === "rejected");
  if (failed.length)
    throw new Error(
      `${failed.length} writes failed. Recovery project is incomplete; retain backup and inspect.`,
    );
  if (monthlyControl?.data.state === "ready")
    await db
      .collection("inspectionControl")
      .doc(monthlyControl.id)
      .create(reviveValue(monthlyControl.data, Timestamp));
  console.log(
    "Restore complete. Compare document counts and test all roles before switching production. Firebase Auth accounts and Hosting/configuration must be restored separately.",
  );
}
