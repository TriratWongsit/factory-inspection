import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  updateDoc,
} from "firebase/firestore";
import { database, verifySignature } from "../lib/firebase";
import type { UserProfile } from "../types";
import type {
  NotificationSettings,
  NotificationRuntime,
  NotificationOutbox,
  NotificationLog,
} from "../types/notifications";
const adminOnly = (profile: UserProfile) => {
  if (!profile.active || !profile.admin)
    throw new Error("เฉพาะผู้ดูแลที่ยืนยันตัวตนแล้ว");
};
export function normalizedEmails(input: string[]) {
  if (input.length > 30) throw new Error("ผู้รับแต่ละกลุ่มต้องไม่เกิน30อีเมล");
  return [
    ...new Set(input.map((v) => v.trim().toLowerCase()).filter(Boolean)),
  ].map((email) => {
    if (
      email.length > 254 ||
      !/^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/.test(email)
    )
      throw new Error(`อีเมลไม่ถูกต้อง: ${email}`);
    return email;
  });
}
export const defaultNotificationSettings: NotificationSettings = {
  workflowEnabled: false,
  notificationMode: "automatic-role",
  emergencyStop: false,
  expectedSenderEmail: "",
  testRecipient: "",
  appBaseUrl: `https://${import.meta.env.VITE_FIREBASE_PROJECT_ID || "unconfigured"}.web.app`,
  overdueHours: 24,
  enabledEvents: ["Submitted", "Returned", "Reviewed"],
};
export async function notificationSettings(p: UserProfile) {
  adminOnly(p);
  const db = database();
  const [settings, runtime] = await Promise.all([
    getDoc(doc(db, "notificationSettings", "global")),
    getDoc(doc(db, "notificationRuntime", "state")),
  ]);
  return {
    settings: settings.exists()
      ? (settings.data() as NotificationSettings)
      : defaultNotificationSettings,
    runtime: runtime.exists() ? (runtime.data() as NotificationRuntime) : {},
  };
}
export async function saveNotificationSettings(
  value: NotificationSettings,
  p: UserProfile,
) {
  adminOnly(p);
  const sender = normalizedEmails([value.expectedSenderEmail])[0],
    recipient = normalizedEmails([value.testRecipient])[0];
  if (
    !sender ||
    !recipient ||
    !/^https:\/\/[^/?#@\s]+\/?$/.test(value.appBaseUrl) ||
    !Number.isInteger(value.overdueHours) ||
    value.overdueHours < 1 ||
    value.overdueHours > 720
  )
    throw new Error("ค่าตั้งอีเมล URL หรือชั่วโมงค้างไม่ถูกต้อง");
  await verifySignature();
  await setDoc(doc(database(), "notificationSettings", "global"), {
    // Keep legacy Workers off until the automatic-role Worker is installed.
    workflowEnabled: false,
    notificationMode: "automatic-role",
    emergencyStop: value.emergencyStop === true,
    expectedSenderEmail: sender,
    testRecipient: recipient,
    appBaseUrl: value.appBaseUrl.replace(/\/$/, ""),
    overdueHours: value.overdueHours,
    enabledEvents: ["Submitted", "Returned", "Reviewed"],
    updatedAt: serverTimestamp(),
    updatedBy: p.uid,
  });
}
export async function notificationHistory(p: UserProfile) {
  adminOnly(p);
  const db = database();
  const [outbox, logs] = await Promise.all([
    getDocs(
      query(
        collection(db, "notificationOutbox"),
        orderBy("createdAt", "desc"),
        limit(50),
      ),
    ),
    getDocs(
      query(
        collection(db, "notificationLogs"),
        orderBy("at", "desc"),
        limit(50),
      ),
    ),
  ]);
  return {
    outbox: outbox.docs.map(
      (d) => ({ ...d.data(), id: d.id }) as NotificationOutbox,
    ),
    logs: logs.docs.map((d) => ({ ...d.data(), id: d.id }) as NotificationLog),
  };
}
export async function requestTestNotification(p: UserProfile) {
  adminOnly(p);
  await verifySignature();
  const db = database(),
    id = `test__${p.uid}__${crypto.randomUUID()}`;
  await runTransaction(db, async (tx) => {
    const throttle = doc(db, "notificationTestLimits", p.uid);
    const prior = await tx.get(throttle);
    if (
      prior.exists() &&
      Date.now() - prior.data().lastRequestedAt.toMillis() < 60000
    )
      throw new Error("กรุณารออย่างน้อย60วินาทีก่อนส่งทดสอบอีกครั้ง");
    tx.set(doc(db, "notificationOutbox", id), {
      eventId: id,
      eventType: "Test",
      inspectionId: "",
      sourceRevision: -1,
      auditId: "",
      sourceStatus: "",
      sourceAt: "",
      createdBy: p.uid,
      status: "Pending",
      deliveryState: "Idle",
      attempts: 0,
      uncertain: false,
      retryAllowed: true,
      createdAt: serverTimestamp(),
      availableAt: serverTimestamp(),
    });
    tx.set(throttle, {
      lastRequestedAt: serverTimestamp(),
      updatedBy: p.uid,
      lastEventId: id,
    });
  });
  return id;
}
export async function retryNotification(
  row: NotificationOutbox,
  p: UserProfile,
  acknowledged: boolean,
) {
  adminOnly(p);
  if (row.status !== "Failed" || !row.retryAllowed)
    throw new Error("รายการนี้ไม่อนุญาตให้ส่งซ้ำ");
  if (row.uncertain && !acknowledged)
    throw new Error(
      "ต้องตรวจกล่อง Sent ด้วย Event ID และยอมรับความเสี่ยงอีเมลซ้ำก่อน",
    );
  await verifySignature();
  await updateDoc(doc(database(), "notificationOutbox", row.id), {
    status: "Retry",
    availableAt: serverTimestamp(),
    retryRequestedAt: serverTimestamp(),
    retryApprovedBy: p.uid,
    retryAcknowledgedDuplicateRisk: acknowledged,
  });
}
export async function notificationUsers(p: UserProfile) {
  adminOnly(p);
  const s = await getDocs(
    query(collection(database(), "users"), orderBy("name"), limit(100)),
  );
  return s.docs.map((d) => ({ ...d.data(), uid: d.id }) as UserProfile);
}
