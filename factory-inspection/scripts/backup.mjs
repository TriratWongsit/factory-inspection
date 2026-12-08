import fs from "node:fs/promises";
import path from "node:path";
import crypto from "node:crypto";
import { FieldPath, Timestamp } from "firebase-admin/firestore";
import { adminDatabase, argument } from "./admin.mjs";
import {
  collectionNames,
  serializeValue,
  validateBackup,
} from "./backup-format.mjs";
const db = adminDatabase(process.env.FIREBASE_PROJECT_ID),
  collections = {};
for (const name of collectionNames) {
  const rows = [];
  let cursor;
  while (true) {
    let q = db.collection(name).orderBy(FieldPath.documentId()).limit(100);
    if (cursor) q = q.startAfter(cursor);
    const s = await q.get();
    rows.push(
      ...s.docs.map((d) => ({
        id: d.id,
        data: serializeValue(d.data(), (v) => v instanceof Timestamp),
      })),
    );
    if (s.size < 100) break;
    cursor = s.docs.at(-1);
  }
  collections[name] = rows;
  console.log(`${name}: ${rows.length}`);
}
const backup = {
  format: "factorycheck-backup",
  version: 3,
  projectId: process.env.FIREBASE_PROJECT_ID,
  exportedAt: new Date().toISOString(),
  collections,
};
validateBackup(backup);
const output = path.resolve(
  argument("--out") ??
    `backups/factorycheck-${new Date().toISOString().replaceAll(":", "-")}.json`,
);
await fs.mkdir(path.dirname(output), { recursive: true });
const body = JSON.stringify(backup, null, 2);
await fs.writeFile(output, body, { flag: "wx", mode: 0o600 });
await fs.writeFile(
  output + ".sha256",
  crypto.createHash("sha256").update(body).digest("hex") + "\n",
  { flag: "wx", mode: 0o600 },
);
console.log(
  `Saved ${output}. Not atomic: pause factory writes while backing up.`,
);
