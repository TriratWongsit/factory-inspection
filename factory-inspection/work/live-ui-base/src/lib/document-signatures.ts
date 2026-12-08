import { validateSignatureImage } from "./signature-image";
import {
  signatureEligible,
  validateSignatureMapping,
} from "./signature-mapping";
import type {
  DocumentSignatures,
  Inspection,
  Role,
  SignatureMapping,
  SignatureSnapshot,
  TemplateVersion,
} from "../types";
export type SignatureExportContext = {
  mapping: SignatureMapping;
  byInspection: Record<string, DocumentSignatures>;
};
export function signedSnapshot(
  d: Inspection,
  role: Role,
  context?: SignatureExportContext,
): SignatureSnapshot | null {
  return signatureReceipt(
    d,
    role,
    context?.byInspection ?? {},
    context && d.signatureMappingId === "" ? "" : context?.mapping.id,
  );
}
export function signatureReceipt(
  d: Inspection,
  role: Role,
  byInspection: Record<string, DocumentSignatures>,
  mappingId: string | undefined,
): SignatureSnapshot | null {
  if (!signatureEligible(d, role)) return null;
  const id = d.signatureRefs?.[role];
  if (!id) return null;
  const s = byInspection[d.id]?.[role];
  if (!s) throw new Error("ต้องโหลด Snapshot ลายเซ็นของเอกสารก่อนส่งออก");
  const uid =
    role === "operator"
      ? d.ownerUid
      : role === "reviewer"
        ? d.reviewedUid
        : d.acknowledgedUid;
  const at =
    role === "operator"
      ? d.submittedAt
      : role === "reviewer"
        ? d.reviewedAt
        : d.acknowledgedAt;
  if (
    s.id !== id ||
    s.inspectionId !== d.id ||
    s.role !== role ||
    s.userId !== uid ||
    s.mappingId !== d.signatureMappingId ||
    s.mappingId !== mappingId ||
    !s.signedAt ||
    !at ||
    !s.signedAt.isEqual(at)
  )
    throw new Error("Snapshot ผู้ลงนาม บทบาท หรือเวลาไม่ตรงกับเอกสาร");
  validateSignatureImage(s);
  return s;
}
export function validateSignatureExport(
  rows: Inspection[],
  t: TemplateVersion,
  context?: SignatureExportContext,
) {
  if (context) validateSignatureMapping(context.mapping, t);
  for (const d of rows)
    for (const role of ["operator", "reviewer", "acknowledger"] as Role[])
      signedSnapshot(d, role, context);
}
