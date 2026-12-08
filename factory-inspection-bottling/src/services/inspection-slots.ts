import { hasWorkflowRole } from "../lib/access";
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
  where,
} from "firebase/firestore";
import { database, verifySignature } from "../lib/firebase";
import { localDate } from "../lib/workflow";
import { formFamily, inspectionPeriodId, inspectionSlotId } from "../lib/inspection-slot";
import { inspection, newInspection, saveDraft } from "./repository";
import type { Machine, TemplateVersion, UserProfile } from "../types";
import type {
  InspectionSlot,
  ReinspectionRequest,
} from "../types/inspection-slot";
export async function inspectionSlot(
  machineId: string,
  t: TemplateVersion,
  date: string,
) {
  const db = database();
  const periodId = inspectionPeriodId(machineId, t, date);
  const [guard, day, period] = await Promise.all([
    getDoc(doc(db, "inspectionControl", "uniqueness")),
    getDoc(doc(db, "inspectionSlots", inspectionSlotId(machineId, t, date))),
    periodId ? getDoc(doc(db, "inspectionPeriods", periodId)) : undefined,
  ]);
  if (!guard.exists() || guard.data().state !== "ready")
    throw new Error(
      "ระบบกำลังเตรียมดัชนีป้องกันตรวจซ้ำ กรุณาลองใหม่ภายหลัง ข้อมูลเดิมยังคงอยู่",
    );
  if (period?.exists() && period.data().conflict === true)
    return {
      id: period.id, machineId, formFamily: formFamily(t), frequency: t.frequency,
      date, inspectionId: "", status: "Conflict", revision: -1,
    } satisfies InspectionSlot;
  const slot = period?.exists()
    ? await getDoc(doc(db, "inspectionSlots", String(period.data().slotId)))
    : day;
  if (period?.exists() && !slot.exists())
    throw Error("พบใบตรวจของรอบนี้ แต่ดัชนีใบตรวจยังไม่ครบ กรุณาติดต่อผู้ดูแล");
  return slot.exists()
    ? ({ ...slot.data(), id: slot.id } as InspectionSlot)
    : null;
}
export async function requestReinspection(
  slot: InspectionSlot,
  reason: string,
  p: UserProfile,
  inspectionDate = localDate(),
) {
  inspectionSlotId(
    slot.machineId,
    { formFamily: slot.formFamily, frequency: slot.frequency },
    inspectionDate,
  );
  if (
    !p.active ||
    !hasWorkflowRole(p, "operator") ||
    !reason.trim() ||
    reason.trim().length > 2000 ||
    !slot.inspectionId ||
    slot.status === "Conflict"
  )
    throw new Error("ต้องเป็นเจ้าหน้าที่และระบุเหตุผลตรวจซ้ำจากเอกสารต้นฉบับ");
  await verifySignature();
  const db = database(),
    id = crypto.randomUUID(),
    ref = doc(db, "reinspectionRequests", id);
  await runTransaction(db, async (tx) => {
    const source = await tx.get(doc(db, "inspectionSlots", slot.id));
    if (!source.exists() || source.data().inspectionId !== slot.inspectionId)
      throw new Error("รายการเดิมเปลี่ยนแล้ว กรุณาตรวจสอบใหม่");
    tx.set(ref, {
      slotId: slot.id,
      parentInspectionId: slot.inspectionId,
      machineId: slot.machineId,
      formFamily: slot.formFamily,
      frequency: slot.frequency,
      date: slot.date,
      inspectionDate,
      reason: reason.trim(),
      requestedBy: p.uid,
      requestedByName: p.name,
      requestedAt: serverTimestamp(),
      status: "Pending",
      revision: 0,
      approvedBy: "",
      approvedByName: "",
      decisionReason: "",
      decidedAt: null,
      consumedAt: null,
      inspectionId: `reinspect__${id}`,
    });
    tx.set(doc(db, "reinspectionAuditLogs", `${id}_0`), {
      requestId: id,
      revision: 0,
      from: "",
      to: "Pending",
      actorUid: p.uid,
      reason: reason.trim(),
      at: serverTimestamp(),
    });
  });
  return id;
}
export async function reinspectionRequests(p: UserProfile) {
  const snap = await getDocs(
    query(
      collection(database(), "reinspectionRequests"),
      ...(!p.admin && !p.roles.includes("reviewer")
        ? [where("requestedBy", "==", p.uid)]
        : []),
      orderBy("requestedAt", "desc"),
      limit(100),
    ),
  );
  return snap.docs.map(
    (d) => ({ ...d.data(), id: d.id }) as ReinspectionRequest,
  );
}
export async function decideReinspection(
  r: ReinspectionRequest,
  approved: boolean,
  reason: string,
  p: UserProfile,
) {
  if (
    (!p.admin && !p.roles.includes("reviewer")) ||
    !p.active ||
    p.uid === r.requestedBy ||
    !reason.trim() ||
    reason.trim().length > 2000
  )
    throw new Error("ต้องให้ผู้ดูแลหรือผู้ตรวจสอบคนอื่นพิจารณาพร้อมเหตุผล");
  await verifySignature();
  const db = database();
  await runTransaction(db, async (tx) => {
    const ref = doc(db, "reinspectionRequests", r.id),
      s = await tx.get(ref);
    if (!s.exists() || s.data().status !== "Pending")
      throw new Error("คำขอนี้ได้รับการพิจารณาแล้ว");
    const status = approved ? "Approved" : "Rejected";
    tx.update(ref, {
      status,
      revision: 1,
      approvedBy: p.uid,
      approvedByName: p.name,
      decisionReason: reason.trim(),
      decidedAt: serverTimestamp(),
    });
    tx.set(doc(db, "reinspectionAuditLogs", `${r.id}_1`), {
      requestId: r.id,
      revision: 1,
      from: "Pending",
      to: status,
      actorUid: p.uid,
      reason: reason.trim(),
      at: serverTimestamp(),
    });
  });
}
export async function startReinspection(
  r: ReinspectionRequest,
  m: Machine,
  t: TemplateVersion,
  p: UserProfile,
) {
  if (
    r.requestedBy !== p.uid ||
    r.status !== "Approved" ||
    r.machineId !== m.id ||
    r.formFamily !== formFamily(t) ||
    r.frequency !== t.frequency
  )
    throw new Error("คำขอไม่ตรงบัญชีหรือประเภทแบบฟอร์ม");
  const d = {
    ...newInspection(m, t, p, r.inspectionDate),
    id: r.inspectionId,
    inspectionKind: "reinspection" as const,
    reinspectionRequestId: r.id,
    parentInspectionId: r.parentInspectionId,
  };
  await saveDraft(d, p, t);
  return inspection(d.id);
}
