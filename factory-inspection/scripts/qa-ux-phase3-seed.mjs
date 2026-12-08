import { initializeApp } from "firebase-admin/app";
import { getFirestore, Timestamp } from "firebase-admin/firestore";
import { getAuth } from "firebase-admin/auth";
import fs from "node:fs";
if (
  process.env.FIRESTORE_EMULATOR_HOST !== "127.0.0.1:8080" ||
  process.env.FIREBASE_AUTH_EMULATOR_HOST !== "127.0.0.1:9099"
)
  throw new Error(
    "This fixture script requires local demo Auth/Firestore emulators on ports 9099/8080.",
  );

const app = initializeApp({ projectId: "demo-factory-inspection" }),
  db = getFirestore(app),
  auth = getAuth(app);
const ref = JSON.parse(
  fs.readFileSync(
    new URL("../src/data/reference.json", import.meta.url),
    "utf8",
  ),
);
const profiles = [
  ["qa-op", ["operator"], false, "เจ้าหน้าที่ทดสอบ"],
  ["qa-rev", ["reviewer"], false, "ผู้ตรวจสอบทดสอบ"],
  ["qa-ack", ["acknowledger"], false, "ผู้รับทราบทดสอบ"],
  ["qa-admin", [], true, "ผู้ดูแลทดสอบ"],
  [
    "qa-multi",
    ["operator", "reviewer", "acknowledger"],
    true,
    "ผู้ใช้หลายบทบาท",
  ],
  ["qa-pending", [], false, "รออนุมัติ"],
];
for (const [uid, roles, admin, name] of profiles) {
  await auth.importUsers([
    {
      uid,
      email: `${uid}@example.test`,
      emailVerified: true,
      displayName: name,
      providerData: [
        {
          providerId: "google.com",
          uid,
          email: `${uid}@example.test`,
          displayName: name,
        },
      ],
    },
  ]);
  await db.doc(`users/${uid}`).set({
    roles,
    admin,
    name,
    active: uid !== "qa-pending",
    approvalStatus: uid === "qa-pending" ? "pending" : "approved",
  });
}
const now = Timestamp.now(),
  { id: mid, ...machine } = ref.machine,
  { id: tid, ...template } = ref.template;
await db.doc(`machines/${mid}`).set({ ...machine, updatedAt: now });
await db.doc(`templateVersions/${tid}`).set({ ...template, createdAt: now });
await db.doc("inspectionControl/uniqueness").set({ state: "ready" });
const today = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Asia/Bangkok",
}).format(new Date());
const base = {
  machineId: mid,
  machineName: machine.name,
  assetCode: machine.assetCode,
  templateVersionId: tid,
  ownerUid: "qa-op",
  ownerName: "เจ้าหน้าที่ทดสอบ",
  date: today,
  status: "Draft",
  revision: 0,
  reason: "",
  reviewedBy: "",
  reviewedUid: "",
  acknowledgedBy: "",
  acknowledgedUid: "",
  createdAt: now,
  updatedAt: now,
  submittedAt: null,
  reviewedAt: null,
  acknowledgedAt: null,
  completedAt: null,
  formFamily: "routine",
  inspectionType: template.frequency,
  inspectionKind: "normal",
  reinspectionRequestId: "",
  parentInspectionId: "",
};
const results = template.items.map((i) => ({
  itemId: i.id,
  value: "",
  note: "",
}));
const docs = [
  ["qa-draft", { date: "2025-01-01", results }],
  [
    "qa-returned",
    {
      date: "2025-01-02",
      status: "Returned",
      reason: "กรุณาระบุอาการผิดปกติให้ชัดเจน",
      results: results.map((r, i) => ({
        ...r,
        value: i ? "" : "X",
        note: i ? "" : "พบเสียงดัง",
      })),
    },
  ],
  [
    "qa-submitted",
    {
      status: "Submitted",
      results: results.map((r) => ({ ...r, value: "/" })),
    },
  ],
  [
    "qa-reviewed",
    {
      status: "Reviewed",
      reviewedUid: "qa-rev",
      reviewedBy: "ผู้ตรวจสอบทดสอบ",
      results: results.map((r) => ({ ...r, value: "/" })),
    },
  ],
  [
    "qa-acknowledged",
    {
      status: "Acknowledged",
      reviewedUid: "qa-rev",
      acknowledgedUid: "qa-ack",
      acknowledgedBy: "ผู้รับทราบทดสอบ",
      results: results.map((r) => ({ ...r, value: "/" })),
    },
  ],
  [
    "qa-own-submitted",
    {
      ownerUid: "qa-multi",
      status: "Submitted",
      results: results.map((r) => ({ ...r, value: "/" })),
    },
  ],
];
for (const [id, patch] of docs)
  await db.doc(`inspections/${id}`).set({ ...base, ...patch });
// Legacy drafts require the same migrated uniqueness slots as production.
for (const [id, date, status] of [
  ["qa-draft", "2025-01-01", "Draft"],
  ["qa-returned", "2025-01-02", "Returned"],
]) {
  await db
    .doc(`inspectionSlots/${mid}__routine__${template.frequency}__${date}`)
    .set({
      machineId: mid,
      formFamily: "routine",
      frequency: template.frequency,
      date,
      inspectionId: id,
      status,
      revision: 0,
      createdAt: now,
      updatedAt: now,
    });
}
console.log("Seeded synthetic browser fixtures in demo emulator only.");
