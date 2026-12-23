import { formSeriesKey, needsReading } from "../lib/form-audience";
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
  startAfter,
  where,
  updateDoc,
  type DocumentData,
  type QueryDocumentSnapshot,
} from "firebase/firestore";
import { database, verifySignature } from "../lib/firebase";
import { canTransition, isTbmItemSelected, validateInspection } from "../lib/workflow";
import { newTbmRun, validateTbmRun } from "../lib/tbm";
import {
  formFamily,
  inspectionSlotId,
  inspectionPeriodId,
  normalInspectionId,
} from "../lib/inspection-slot";
import { templateIdentity } from "../lib/identity";
import {
  indexMonthlyTransition,
  monthlyAcknowledgmentEnabled,
} from "./monthly-acknowledgments";
import { signatureDefaultId } from "./signatures";
import {
  validateSignatureMapping,
  referenceSignatureMapping,
} from "../lib/signature-mapping";
import { validateSignatureImage } from "../lib/signature-image";
import { sourceSignatureMapping } from "../lib/document-mapping";
import { restoreTemplateArchive } from "../lib/template-archive";
import { buildPrintProfile, profileLayout } from "../lib/print-profile";
import type { PrintProfile, TemplateChunk } from "../types/print-profile";
import type {
  AuditLog,
  Inspection,
  Machine,
  Role,
  Status,
  TemplateVersion,
  UserProfile,
  SignatureDefault,
  SignatureVersion,
} from "../types";
const withoutId = <T extends { id: string }>(record: T) => {
  const { id, ...rest } = record;
  void id;
  return rest;
};
export async function profileFor(uid: string) {
  const s = await getDoc(doc(database(), "users", uid));
  return s.exists() ? ({ ...s.data(), uid } as UserProfile) : null;
}
export async function enrollOperator(
  uid: string,
  displayName: string,
  email = "",
) {
  const ref = doc(database(), "users", uid);
  return runTransaction(database(), async (tx) => {
    const existing = await tx.get(ref);
    if (existing.exists()) return { ...existing.data(), uid } as UserProfile;
    const profile = {
      name: displayName.trim().slice(0, 200) || "เจ้าหน้าที่",
      roles: [] as Role[],
      admin: false,
      active: false,
      email,
      approvalStatus: "pending" as const,
      department: "",
      machineIds: [],
      createdAt: serverTimestamp(),
    };
    tx.set(ref, profile);
    return { ...profile, uid } as unknown as UserProfile;
  });
}
export async function machines() {
  const s = await getDocs(
    query(collection(database(), "machines"), orderBy("assetCode"), limit(100)),
  );
  return s.docs.map((d) => ({ ...d.data(), id: d.id }) as Machine);
}
export async function template(id: string) {
  const s = await getDoc(doc(database(), "templateVersions", id));
  if (!s.exists()) throw new Error("ไม่พบเวอร์ชันแบบฟอร์ม");
  return { ...s.data(), id: s.id } as TemplateVersion;
}
export async function templateVersions(machineId: string) {
  const s = await getDocs(
    query(
      collection(database(), "templateVersions"),
      where("machineId", "==", machineId),
      limit(100),
    ),
  );
  return s.docs
    .map((d) => ({ ...d.data(), id: d.id }) as TemplateVersion)
    .sort((a, b) =>
      b.version.localeCompare(a.version, undefined, { numeric: true }),
    );
}
export async function activeFormVersions(machineId: string) {
  const snapshot = await getDocs(
    query(
      collection(database(), "activeTemplateVersions"),
      where("machineId", "==", machineId),
      limit(100),
    ),
  );
  // versionIds lists every edition allowed in the series; versionId alone pins one.
  return new Map(
    snapshot.docs.map((row) => {
      const data = row.data();
      const ids = Array.isArray(data.versionIds) ? data.versionIds.map(String) : [];
      return [row.id, ids.length ? ids : [String(data.versionId)]] as const;
    }),
  );
}
export async function inspection(id: string) {
  const s = await getDoc(doc(database(), "inspections", id));
  if (!s.exists()) throw new Error("ไม่พบเอกสาร หรือไม่มีสิทธิ์เข้าถึง");
  return { ...s.data(), id: s.id } as Inspection;
}
export async function inspectionPage(
  p: UserProfile,
  role: Role,
  from: string,
  to: string,
  cursor?: QueryDocumentSnapshot<DocumentData>,
  statuses?: Status[],
) {
  // Reports already use the reviewer read scope for admins. This grants no
  // workflow action; server Rules still authorize every returned document.
  if (!p.admin && !hasWorkflowRole(p, role))
    throw new Error("บัญชีนี้ไม่มีสิทธิ์ในบทบาทที่เลือก");
  const filters =
    role === "operator"
      ? [where("ownerUid", "==", p.uid)]
      : role === "acknowledger"
        ? [
            where(
              "status",
              "in",
              statuses?.filter((s) =>
                ["Reviewed", "Acknowledged", "Completed"].includes(s),
              ) ?? ["Reviewed", "Acknowledged", "Completed"],
            ),
          ]
        : [];
  const q = query(
    collection(database(), "inspections"),
    ...filters,
    ...(role === "reviewer" && statuses
      ? [where("status", "in", statuses)]
      : []),
    where("date", ">=", from),
    where("date", "<=", to),
    orderBy("date", "desc"),
    ...(cursor ? [startAfter(cursor)] : []),
    limit(51),
  );
  const s = await getDocs(q);
  return {
    rows: s.docs
      .slice(0, 50)
      .map((d) => ({ ...d.data(), id: d.id }) as Inspection),
    cursor: s.docs[49],
    hasMore: s.docs.length > 50,
  };
}
export function newInspection(
  m: Machine,
  t: TemplateVersion,
  p: UserProfile,
  date: string,
): Inspection {
  return {
    id: normalInspectionId(m.id, t, date),
    slotId: inspectionSlotId(m.id, t, date),
    formFamily: formFamily(t),
    inspectionType: t.frequency,
    ...(t.tbm ? { tbm: newTbmRun(t.tbm) } : {}),
    inspectionKind: "normal",
    reinspectionRequestId: "",
    parentInspectionId: "",
    machineId: m.id,
    machineName: m.name,
    assetCode: m.assetCode,
    templateVersionId: t.id,
    ownerUid: p.uid,
    ownerName: p.name,
    date,
    status: "Draft",
    results: t.items.map((i) => ({
      itemId: i.id,
      value: "",
      note: "",
    })),
    revision: -1,
    reason: "",
    reviewedBy: "",
    reviewedUid: "",
    acknowledgedBy: "",
    acknowledgedUid: "",
    signatureRefs: {},
  };
}
export async function saveDraft(
  d: Inspection,
  p: UserProfile,
  t: TemplateVersion,
) {
  validateTbmRun(t.tbm, d.tbm, false);
  const errors = validateInspection(
    d,
    t.items.map((i) => i.id),
    false,
    needsReading(t),
  );
  if (errors.length) throw new Error(errors.join("\n"));
  if (
    d.ownerUid !== p.uid ||
    !hasWorkflowRole(p, "operator") ||
    !["Draft", "Returned"].includes(d.status)
  )
    throw new Error("ไม่มีสิทธิ์แก้ไขเอกสารนี้");
  const db = database();
  const ref = doc(db, "inspections", d.id);
  return runTransaction(db, async (tx) => {
    const snap = await tx.get(ref);
    const slotKey = inspectionSlotId(d.machineId, t, d.date);
    const slotRef = doc(db, "inspectionSlots", slotKey),
      slot = await tx.get(slotRef);
    const periodId = !snap.exists() && d.inspectionKind !== "reinspection"
      ? inspectionPeriodId(d.machineId, t, d.date)
      : undefined;
    const periodRef = periodId ? doc(db, "inspectionPeriods", periodId) : undefined;
    const period = periodRef ? await tx.get(periodRef) : undefined;
    if (period?.exists())
      throw Error("เครื่องจักรนี้มีใบตรวจในรอบที่เลือกแล้ว กรุณาเปิดใบเดิม");
    const requestRef =
      d.inspectionKind === "reinspection" && !snap.exists()
        ? doc(db, "reinspectionRequests", d.reinspectionRequestId!)
        : null;
    const request = requestRef ? await tx.get(requestRef) : null;
    const previous = snap.exists() ? (snap.data() as Inspection) : null;
    if (previous && previous.revision !== d.revision)
      throw new Error("มีการแก้ไขเอกสารจากอุปกรณ์อื่น กรุณาโหลดข้อมูลใหม่");
    if (!previous && d.revision !== -1) throw new Error("ไม่พบเอกสารต้นฉบับ");
    if (!previous && d.inspectionKind !== "reinspection" && slot.exists())
      throw new Error(
        "เครื่องจักรนี้มีรายการตรวจของวันที่เลือกแล้ว กรุณาเปิดรายการเดิม ไม่ได้สร้างรายการใหม่",
      );
    if (
      !previous &&
      requestRef &&
      (!request?.exists() ||
        request.data().status !== "Approved" ||
        request.data().requestedBy !== p.uid)
    )
      throw new Error("คำขอตรวจซ้ำยังไม่ได้รับอนุมัติ หรือถูกใช้แล้ว");
    const revision = (previous?.revision ?? -1) + 1;
    const record = {
      ...withoutId(d),
      revision,
      createdAt: previous?.createdAt ?? serverTimestamp(),
      updatedAt: serverTimestamp(),
      submittedAt: previous?.submittedAt ?? null,
      reviewedAt: previous?.reviewedAt ?? null,
      acknowledgedAt: previous?.acknowledgedAt ?? null,
      completedAt: previous?.completedAt ?? null,
    };
    for (let index = 0; index < Math.ceil(d.results.length / 8); index++) {
      const results = d.results.slice(index * 8, index * 8 + 8),
        complete = results.every((r) => Boolean(r.value) || !isTbmItemSelected(d.tbm, r.itemId)),
        readingsComplete = results.every(
          (r) => !r.value || Boolean((r.reading ?? "").trim()),
        );
      tx.set(doc(db, "inspectionSections", `${d.id}_${index}`), {
        inspectionId: d.id,
        index,
        results,
        complete,
        readingsComplete,
        revision,
        updatedAt: serverTimestamp(),
      });
    }
    if (d.inspectionKind !== "reinspection") {
      if (!slot.exists() && !previous)
        tx.set(slotRef, {
          machineId: d.machineId,
          formFamily: formFamily(t),
          frequency: t.frequency,
          date: d.date,
          inspectionId: d.id,
          status: d.status,
          revision,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      else if (slot.exists() && slot.data().inspectionId === d.id)
        tx.update(slotRef, {
          status: d.status,
          revision,
          updatedAt: serverTimestamp(),
        });
    }
    if (periodRef) tx.set(periodRef, { slotId: slotKey, inspectionId: d.id });
    if (requestRef && request?.exists()) {
      const next = {
        ...request.data(),
        status: "Consumed",
        revision: request.data().revision + 1,
        consumedAt: serverTimestamp(),
      };
      tx.update(requestRef, {
        status: next.status,
        revision: next.revision,
        consumedAt: next.consumedAt,
      });
      tx.set(
        doc(db, "reinspectionAuditLogs", `${request.id}_${next.revision}`),
        {
          requestId: request.id,
          revision: next.revision,
          from: "Approved",
          to: "Consumed",
          actorUid: p.uid,
          reason: request.data().reason,
          at: serverTimestamp(),
        },
      );
    }
    tx.set(ref, record);
    tx.set(doc(db, "auditLogs", `${d.id}_${revision}`), {
      inspectionId: d.id,
      revision,
      from: previous?.status ?? "",
      to: d.status,
      actorUid: p.uid,
      actorName: p.name,
      reason: d.reason,
      results: d.results,
      ...(d.tbm ? { tbm: d.tbm } : {}),
      at: serverTimestamp(),
    });
    return revision;
  });
}
export async function transition(
  d: Inspection,
  to: Status,
  p: UserProfile,
  t: TemplateVersion,
  reason = "",
  options: { interactive?: boolean; strictRevision?: boolean } = {},
) {
  if (!canTransition(d, to, p))
    throw new Error(
      "ไม่มีสิทธิ์เปลี่ยนสถานะนี้ หรือไม่สามารถตรวจสอบเอกสารของตนเอง",
    );
  if (to === "Submitted") {
    validateTbmRun(t.tbm, d.tbm, true);
    const errors = validateInspection(
      d,
      t.items.map((i) => i.id),
      true,
      needsReading(t),
    );
    if (errors.length) throw new Error(errors.join("\n"));
  }
  if (to === "Returned" && !reason.trim())
    throw new Error("กรุณาระบุเหตุผลส่งกลับ");
  if (
    to === "Acknowledged" &&
    d.inspectionKind !== "reinspection" &&
    (await monthlyAcknowledgmentEnabled())
  )
    throw Error("กรุณารับทราบจากใบรายเดือน");
  await verifySignature({
    interactive: options.interactive,
    expectedUid: p.uid,
  });
  const db = database();
  return runTransaction(db, async (tx) => {
    const ref = doc(db, "inspections", d.id),
      s = await tx.get(ref);
    if (!s.exists()) throw new Error("ต้องบันทึกแบบร่างก่อนส่ง");
    const current = { ...s.data(), id: s.id } as Inspection;
    if (current.status === to) {
      if (!options.strictRevision) return current.revision;
      const signer =
        to === "Reviewed"
          ? current.reviewedUid
          : to === "Acknowledged"
            ? current.acknowledgedUid
            : "";
      if (signer === p.uid && current.revision === d.revision + 1)
        return current.revision;
      throw new Error("เอกสารนี้มีผู้ดำเนินการแล้ว กรุณาโหลดรายการใหม่");
    }
    if (current.revision !== d.revision || !canTransition(current, to, p))
      throw new Error("สถานะเปลี่ยนแล้ว กรุณาโหลดข้อมูลใหม่");
    const slotRef = doc(
      db,
      "inspectionSlots",
      inspectionSlotId(current.machineId, t, current.date),
    );
    const slot =
      current.inspectionKind === "reinspection" ? null : await tx.get(slotRef);
    const revision = current.revision + 1;
    const signingRole: Role | null =
      to === "Submitted"
        ? "operator"
        : to === "Reviewed"
          ? "reviewer"
          : to === "Acknowledged"
            ? "acknowledger"
            : null;
    let signatureId: string | null = null,
      signatureVersion: number | null = null;
    let signatureMappingId = current.signatureMappingId || "";
    const signatureRefs = { ...(current.signatureRefs ?? {}) };
    if (signingRole) {
      const pointer = await tx.get(
        doc(db, "signatureDefaults", signatureDefaultId(p.uid, signingRole)),
      );
      if (!pointer.exists())
        throw new Error(
          "กรุณาสร้างลายเซ็นหลักในหน้า “ลายเซ็นของฉัน” ก่อนลงนาม",
        );
      const selected = pointer.data() as SignatureDefault;
      const version = await tx.get(
        doc(db, "signatureVersions", selected.versionId),
      );
      const mapping = await tx.get(
        doc(db, "signatureMappings", current.templateVersionId),
      );
      if (!version.exists()) throw new Error("ไม่พบเวอร์ชันลายเซ็นหลัก");
      if (
        mapping.exists() &&
        !(
          current.signatureMappingId === "" &&
          Object.keys(current.signatureRefs || {}).length
        )
      ) {
        validateSignatureMapping({ ...mapping.data(), id: mapping.id }, t);
        signatureMappingId = current.templateVersionId;
      } else {
        const print = await tx.get(
          doc(db, "printProfiles", current.templateVersionId),
        );
        if (
          !print.exists() ||
          !(
            print.data().status === "Print Setup Required" ||
            ["source-sheet", "robot-ma07", "prepared-sheet"].includes(print.data().renderer)
          ) ||
          print.data().sourceHash !== t.sourceHash
        )
          throw new Error(
            "ผู้ดูแลต้องเชื่อม Print Profile ของแบบฟอร์มก่อนลงนาม",
          );
        // Keep a real identity/version snapshot even before print placement is
        // reviewed. An empty binding can never be used as a printable mapping.
        signatureMappingId = "";
      }
      const v = version.data() as SignatureVersion;
      validateSignatureImage(v);
      if (v.userId !== p.uid || v.role !== signingRole)
        throw new Error("ลายเซ็นหลักไม่ตรงกับผู้ลงนาม");
      signatureId = `${d.id}_${revision}_${signingRole}`;
      signatureVersion = v.signatureVersion;
      signatureRefs[signingRole] = signatureId;
      tx.set(doc(db, "inspectionSignatures", signatureId), {
        inspectionId: d.id,
        userId: p.uid,
        role: signingRole,
        displayName: p.name,
        signatureVersion: v.signatureVersion,
        versionId: selected.versionId,
        signatureImage: v.signatureImage,
        width: v.width,
        height: v.height,
        mappingId: signatureMappingId,
        revision,
        signedAt: serverTimestamp(),
      });
    }
    const patch = {
      status: to,
      revision,
      reason: to === "Returned" ? reason.trim() : current.reason,
      updatedAt: serverTimestamp(),
      ...(to === "Submitted" ? { submittedAt: serverTimestamp() } : {}),
      ...(to === "Reviewed"
        ? {
            reviewedAt: serverTimestamp(),
            reviewedBy: p.name,
            reviewedUid: p.uid,
          }
        : {}),
      ...(to === "Acknowledged"
        ? {
            acknowledgedAt: serverTimestamp(),
            acknowledgedBy: p.name,
            acknowledgedUid: p.uid,
          }
        : {}),
      ...(to === "Completed" ? { completedAt: serverTimestamp() } : {}),
      ...(signingRole
        ? { signatureRefs, signatureMappingId }
        : to === "Returned"
          ? { signatureRefs: {} }
          : {}),
    };
    if (slot?.exists() && slot.data().inspectionId === current.id)
      tx.update(slotRef, {
        status: to,
        revision,
        updatedAt: serverTimestamp(),
      });
    indexMonthlyTransition(tx, db, current, to, revision, p.uid);
    tx.update(ref, patch);
    tx.set(doc(db, "auditLogs", `${d.id}_${revision}`), {
      inspectionId: d.id,
      revision,
      from: current.status,
      to,
      actorUid: p.uid,
      actorName: p.name,
      reason: patch.reason,
      results: current.results,
      ...(current.tbm ? { tbm: current.tbm } : {}),
      at: serverTimestamp(),
      signatureId,
      signatureRole: signingRole,
      signatureVersion,
    });
    return revision;
  });
}
export async function audit(id: string) {
  const s = await getDocs(
    query(
      collection(database(), "auditLogs"),
      where("inspectionId", "==", id),
      orderBy("revision"),
      limit(100),
    ),
  );
  return s.docs.map((d) => ({ ...d.data(), id: d.id }) as AuditLog);
}
function importPermissionError(error: unknown, step: string): never {
  if (
    typeof error === "object" &&
    error &&
    "code" in error &&
    error.code === "permission-denied"
  )
    throw new Error(`ฐานข้อมูลปฏิเสธขั้นตอน${step} ข้อมูลที่กรอกยังอยู่`, {
      cause: error,
    });
  throw error;
}
export async function importTemplate(
  m: Machine,
  t: TemplateVersion,
  p: UserProfile,
  prepared?: PrintProfile,
  chunks: TemplateChunk[] = [],
) {
  if (!p.admin) throw new Error("เฉพาะผู้ดูแลข้อมูลหลัก");
  await verifySignature({ expectedUid: p.uid });
  const db = database(),
    id = templateIdentity(t),
    ref = doc(db, "templateVersions", id);
  if (m.id !== m.assetCode || m.id !== t.machineId)
    throw new Error("Machine ID / Asset Code ไม่ตรงกัน");
  const legacy = await getDocs(
    query(
      collection(db, "templateVersions"),
      where("sourceHash", "==", t.sourceHash),
      limit(100),
    ),
  ).catch((e: unknown) => importPermissionError(e, "ค้นหาไฟล์เดิม"));
  if (legacy.docs.some((d) => d.data().sheetName === t.sheetName))
    throw new Error(
      "นำเข้าไฟล์นี้แล้ว ไม่มีการสร้างข้อมูลซ้ำ ให้เปิดแบบฟอร์มเดิมเพื่อปรับรูปแบบ",
    );
  const baseProfile = buildPrintProfile(
    { ...t, id },
    m,
    prepared ? profileLayout(prepared) : undefined,
  );
  const print = prepared
    ? {
        ...prepared,
        id,
        templateVersionId: id,
        status: baseProfile.status,
        renderer: baseProfile.renderer,
      }
    : baseProfile;
  if (prepared?.status === "Print Setup Required") {
    print.status = "Print Setup Required";
    print.renderer = "excel-draft";
  }
  if (print.sourceHash !== t.sourceHash || print.sheetName !== t.sheetName)
    throw new Error("Print Profile ไม่ตรงต้นฉบับ");
  profileLayout(print);
  const archive = profileLayout(print).archive;
  if (archive) await restoreTemplateArchive(archive, chunks, id);
  else if (chunks.length) throw Error("ไฟล์ต้นฉบับไม่มีข้อมูลอ้างอิง");
  const sourceId = t.sourceHash + "__" + t.sheetName;
  let step = "ตรวจเครื่องจักรและแบบฟอร์มเดิม";
  await runTransaction(db, async (tx) => {
    step = "ตรวจเครื่องจักรและแบบฟอร์มเดิม";
    const existing = await tx.get(ref),
      machine = await tx.get(doc(db, "machines", m.id)),
      source = await tx.get(doc(db, "importSources", sourceId));
    if (source.exists())
      throw new Error("นำเข้าไฟล์นี้แล้ว ไม่มีการสร้างข้อมูลซ้ำ");
    if (existing.exists())
      throw new Error(
        existing.data().sourceHash === t.sourceHash
          ? "นำเข้าไฟล์นี้แล้ว ไม่มีการสร้างข้อมูลซ้ำ"
          : "รหัสฟอร์มและเวอร์ชันซ้ำ กรุณาเพิ่มเวอร์ชันใหม่",
      );
    step = `บันทึกเครื่องจักรและต้นฉบับ ${chunks.length} ส่วน`;
    tx.set(ref, {
      ...withoutId(t),
      printProfile:
        print.renderer === "excel-draft" ? "unverified" : print.renderer,
      printProfileId: id,
      createdAt: serverTimestamp(),
    });
    tx.set(doc(db, "printProfiles", id), {
      ...withoutId(print),
      createdBy: p.uid,
      createdAt: serverTimestamp(),
    });
    if (
      !machine.exists() ||
      !t.audience ||
      (t.audience === "production" && t.frequency === "daily")
    )
      tx.set(doc(db, "machines", m.id), {
        ...withoutId(m),
        active: machine.exists() ? machine.data().active : m.active,
        templateVersionId: id,
        printProfileId: id,
        printStatus: print.status,
        updatedAt: serverTimestamp(),
      });
    tx.set(doc(db, "activeTemplateVersions", formSeriesKey(t)), {
      machineId: t.machineId,
      formFamily: formFamily(t),
      frequency: t.frequency,
      versionId: id,
      updatedAt: serverTimestamp(),
    });
    tx.set(doc(db, "importJobs", id), {
      templateVersionId: id,
      sourceFile: t.sourceFile,
      sourceHash: t.sourceHash,
      actorUid: p.uid,
      at: serverTimestamp(),
      status: "Imported",
      printStatus: print.status,
    });
    tx.set(doc(db, "importSources", sourceId), {
      sourceHash: t.sourceHash,
      sheetName: t.sheetName,
      machineId: m.id,
      templateVersionId: id,
      actorUid: p.uid,
      at: serverTimestamp(),
    });
    const archive = profileLayout(print).archive;
    if (archive && chunks.length !== archive.chunkCount)
      throw Error("ต้องบันทึกต้นฉบับครบทุกส่วนพร้อมการนำเข้า");
    for (const c of chunks) {
      if (
        c.templateVersionId !== id ||
        c.sourceHash !== t.sourceHash ||
        c.total !== chunks.length
      )
        throw Error("ต้นฉบับไม่ตรงเวอร์ชัน");
      tx.set(doc(db, "templateChunks", `${id}__${c.index}`), {
        ...c,
        createdBy: p.uid,
        createdAt: serverTimestamp(),
      });
    }
    if (print.status === "Ready") {
      const { id: mapId, ...mapping } =
        print.renderer === "robot-ma07"
          ? referenceSignatureMapping({ ...t, id })
          : sourceSignatureMapping({ ...t, id }, profileLayout(print));
      void mapId;
      tx.set(doc(db, "signatureMappings", id), {
        ...mapping,
        createdAt: serverTimestamp(),
      });
    }
  }).catch((e: unknown) => importPermissionError(e, step));
  return id;
}
export async function updateMachine(m: Machine, p: UserProfile) {
  if (!p.admin) throw new Error("เฉพาะผู้ดูแลข้อมูลหลัก");
  await verifySignature();
  if (!m.name.trim() || !m.assetCode.trim())
    throw new Error("ชื่อและรหัสทรัพย์สินต้องไม่ว่าง");
  await updateDoc(doc(database(), "machines", m.id), {
    name: m.name.trim(),
    department: m.department.trim(),
    active: m.active,
    updatedAt: serverTimestamp(),
  });
}
