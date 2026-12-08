import {
  collection,
  doc,
  getDocs,
  limit,
  orderBy,
  query,
  runTransaction,
  serverTimestamp,
  startAfter,
  type DocumentData,
  type QueryDocumentSnapshot,
} from "firebase/firestore";
import { database, verifySignature } from "../lib/firebase";
import { isApproved } from "../lib/access";
import type { UserProfile } from "../types";
export async function userPage(cursor?: QueryDocumentSnapshot<DocumentData>) {
  const snapshot = await getDocs(
    query(
      collection(database(), "users"),
      orderBy("name"),
      ...(cursor ? [startAfter(cursor)] : []),
      limit(50),
    ),
  );
  return {
    users: snapshot.docs.map(
      (d) => ({ ...d.data(), uid: d.id }) as UserProfile,
    ),
    cursor: snapshot.docs.at(-1),
    more: snapshot.size === 50,
  };
}
export async function accessLogs() {
  const s = await getDocs(
    query(
      collection(database(), "userAccessLogs"),
      orderBy("at", "desc"),
      limit(100),
    ),
  );
  return s.docs.map((d) => ({ id: d.id, ...d.data() }));
}
export async function changeUserAccess(
  actor: UserProfile,
  target: UserProfile,
) {
  if (!isApproved(actor) || !actor.admin) throw new Error("เฉพาะผู้ดูแล");
  await verifySignature();
  const db = database(),
    id = crypto.randomUUID();
  await runTransaction(db, async (tx) => {
    const ref = doc(db, "users", target.uid),
      guard = doc(db, "accessControl", "admins");
    const [before, counter] = await Promise.all([tx.get(ref), tx.get(guard)]);
    if (!before.exists() || !counter.exists())
      throw new Error("ต้องให้ผู้ดูแลติดตั้งตัวนับ Admin ก่อนใช้งาน");
    const data = before.data();
    const after = {
      ...data,
      name: target.name.trim(),
      email: target.email?.trim() || "",
      roles: [...new Set(target.roles)],
      admin: target.admin,
      active: target.active,
      approvalStatus: target.approvalStatus || "approved",
      department: target.department?.trim() || "",
      machineIds: [...new Set(target.machineIds || [])],
      reviewAudiences: target.roles.includes("reviewer")
        ? [...new Set(target.reviewAudiences || [])]
        : [],
      updatedAt: serverTimestamp(),
      updatedBy: actor.uid,
    };
    const active = (p: typeof data) =>
      p.admin && p.active && (p.approvalStatus || "approved") === "approved"
        ? 1
        : 0;
    const count = counter.data().count - active(data) + active(after);
    if (count < 1)
      throw new Error("ไม่สามารถปิดหรือลดสิทธิ์ผู้ดูแลคนสุดท้ายได้");
    tx.set(ref, after);
    tx.set(guard, {
      count,
      targetUid: target.uid,
      auditId: id,
      updatedBy: actor.uid,
      updatedAt: serverTimestamp(),
    });
    tx.set(doc(db, "userAccessLogs", id), {
      actorUid: actor.uid,
      targetUid: target.uid,
      before: data,
      after,
      at: serverTimestamp(),
    });
  });
}
