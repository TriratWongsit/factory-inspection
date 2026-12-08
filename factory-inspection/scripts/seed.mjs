import fs from "node:fs";
import { FieldValue } from "firebase-admin/firestore";
import { adminDatabase } from "./admin.mjs";
const reference = JSON.parse(
    fs.readFileSync("src/data/reference.json", "utf8"),
  ),
  signatureMapping = JSON.parse(
    fs.readFileSync("src/data/signature-mapping-reference.json", "utf8"),
  ),
  db = adminDatabase(process.env.FIREBASE_PROJECT_ID);
const { id: mid, ...machine } = reference.machine,
  { id: tid, ...template } = reference.template;
await db.runTransaction(async (tx) => {
  const t = await tx.get(db.doc(`templateVersions/${tid}`)),
    m = await tx.get(db.doc(`machines/${mid}`)),
    mapping = await tx.get(db.doc(`signatureMappings/${tid}`));
  if (t.exists) {
    if (t.data().sourceHash !== template.sourceHash)
      throw new Error("Conflicting template source");
    if (!mapping.exists) {
      const { id, ...data } = signatureMapping;
      void id;
      tx.create(db.doc(`signatureMappings/${tid}`), {
        ...data,
        createdAt: FieldValue.serverTimestamp(),
      });
      console.log(
        "Added source-verified signature mapping; existing template/results untouched.",
      );
    }
    console.log("Already imported. No duplicate written.");
    return;
  }
  if (m.exists)
    throw new Error(
      "Machine exists: import through UI with explicit new version",
    );
  const { id: mapId, ...mapData } = signatureMapping;
  void mapId;
  tx.create(db.doc(`signatureMappings/${tid}`), {
    ...mapData,
    createdAt: FieldValue.serverTimestamp(),
  });
  tx.create(db.doc(`templateVersions/${tid}`), {
    ...template,
    createdAt: FieldValue.serverTimestamp(),
  });
  tx.create(db.doc(`machines/${mid}`), {
    ...machine,
    updatedAt: FieldValue.serverTimestamp(),
  });
  tx.create(db.doc(`importJobs/${tid}`), {
    templateVersionId: tid,
    sourceHash: template.sourceHash,
    sourceFile: template.sourceFile,
    actorUid: "admin-seed",
    at: FieldValue.serverTimestamp(),
  });
});
console.log(
  "Seed complete: only real source checklist. No inspection results generated.",
);
