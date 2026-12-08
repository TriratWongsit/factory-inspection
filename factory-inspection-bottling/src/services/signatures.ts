import { hasWorkflowRole } from "../lib/access";
import {
  doc,
  getDoc,
  runTransaction,
  serverTimestamp,
} from "firebase/firestore";
import { database, verifySignature } from "../lib/firebase";
import { validateSignatureImage } from "../lib/signature-image";
import { validateSignatureMapping } from "../lib/signature-mapping";
import type {
  DocumentSignatures,
  Inspection,
  Role,
  SignatureDefault,
  SignatureImage,
  SignatureMapping,
  SignatureSnapshot,
  SignatureVersion,
  TemplateVersion,
  UserProfile,
} from "../types";
export function signatureDefaultId(uid: string, role: Role) {
  return `${uid}__${role}`;
}
export async function defaultSignature(uid: string, role: Role) {
  const db = database(),
    s = await getDoc(
      doc(db, "signatureDefaults", signatureDefaultId(uid, role)),
    );
  if (!s.exists()) return null;
  const pointer = s.data() as SignatureDefault,
    v = await getDoc(doc(db, "signatureVersions", pointer.versionId));
  if (!v.exists()) throw new Error("ไม่พบเวอร์ชันลายเซ็นหลัก");
  return { ...v.data(), id: v.id } as SignatureVersion;
}
export async function saveDefaultSignature(
  p: UserProfile,
  role: Role,
  image: SignatureImage,
) {
  if (!p.active || !hasWorkflowRole(p, role))
    throw new Error("ไม่มีสิทธิ์จัดการลายเซ็นในบทบาทนี้");
  validateSignatureImage(image);
  await verifySignature();
  const db = database(),
    pointer = doc(db, "signatureDefaults", signatureDefaultId(p.uid, role));
  return runTransaction(db, async (tx) => {
    const previous = await tx.get(pointer),
      signatureVersion =
        (previous.exists() ? previous.data().signatureVersion : 0) + 1,
      id = `${p.uid}__${role}__${signatureVersion}`;
    const data = {
      ...image,
      userId: p.uid,
      role,
      displayName: p.name,
      signatureVersion,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    tx.set(doc(db, "signatureVersions", id), data);
    tx.set(pointer, {
      userId: p.uid,
      role,
      displayName: p.name,
      signatureVersion,
      versionId: id,
      createdAt: previous.exists()
        ? previous.data().createdAt
        : serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return id;
  });
}
export async function loadSignatureMapping(t: TemplateVersion) {
  const s = await getDoc(doc(database(), "signatureMappings", t.id));
  return s.exists()
    ? validateSignatureMapping({ ...s.data(), id: s.id }, t)
    : null;
}
export async function saveSignatureMapping(
  mapping: SignatureMapping,
  t: TemplateVersion,
  p: UserProfile,
) {
  if (!p.admin) throw new Error("เฉพาะผู้ดูแลแบบฟอร์ม");
  await verifySignature();
  const m = validateSignatureMapping(mapping, t),
    db = database(),
    ref = doc(db, "signatureMappings", t.id);
  await runTransaction(db, async (tx) => {
    if ((await tx.get(ref)).exists())
      throw new Error(
        "Mapping เวอร์ชันนี้ล็อกแล้ว กรุณาสร้าง Template Version ใหม่เพื่อเปลี่ยนตำแหน่ง",
      );
    const { id, ...data } = m;
    void id;
    tx.set(ref, { ...data, createdAt: serverTimestamp() });
  });
}
export async function inspectionSignatures(
  d: Inspection,
): Promise<DocumentSignatures> {
  const refs = Object.entries(d.signatureRefs ?? {}) as [Role, string][];
  const entries = await Promise.all(
    refs.map(async ([role, id]) => {
      const s = await getDoc(doc(database(), "inspectionSignatures", id));
      if (!s.exists()) throw new Error("ไม่พบ Snapshot ลายเซ็นของเอกสาร");
      const v = { ...s.data(), id: s.id } as SignatureSnapshot;
      if (
        v.inspectionId !== d.id ||
        v.role !== role ||
        v.mappingId !== d.signatureMappingId
      )
        throw new Error("ข้อมูล Snapshot ไม่ตรงกับเอกสาร");
      return [role, v] as const;
    }),
  );
  return Object.fromEntries(entries);
}
export async function reportSignatures(rows: Inspection[]) {
  const cache = new Map<string, SignatureSnapshot>(),
    result: Record<string, DocumentSignatures> = {};
  for (const d of rows) {
    result[d.id] = {};
    for (const [role, id] of Object.entries(d.signatureRefs ?? {}) as [
      Role,
      string,
    ][]) {
      let snapshot = cache.get(id);
      if (!snapshot) {
        const v = await getDoc(doc(database(), "inspectionSignatures", id));
        if (!v.exists())
          throw new Error("Snapshot ลายเซ็นขาดหาย กรุณาติดต่อผู้ดูแล");
        snapshot = { ...v.data(), id: v.id } as SignatureSnapshot;
        cache.set(id, snapshot);
      }
      if (
        snapshot.inspectionId !== d.id ||
        snapshot.role !== role ||
        snapshot.mappingId !== d.signatureMappingId
      )
        throw new Error("Snapshot ไม่ตรงเอกสาร");
      result[d.id][role] = snapshot;
    }
  }
  return result;
}
