import { z } from "zod";
import reference from "../data/reference.json";
import referenceMapping from "../data/signature-mapping-reference.json";
import type {
  DocumentSignatures,
  Inspection,
  Role,
  SignatureMapping,
  SignatureRect,
  TemplateVersion,
} from "../types";
export const signatureRoles: Role[] = ["operator", "reviewer", "acknowledger"];
const rect = z
  .object({
    x: z.number().nonnegative(),
    y: z.number().nonnegative(),
    width: z.number().positive(),
    height: z.number().positive(),
  })
  .strict();
const position = z
  .object({
    row: z.number().int().min(1).max(10000),
    top: z.number().nonnegative(),
    height: z.number().positive(),
    summary: rect,
  })
  .strict();
export const mappingSchema = z
  .object({
    id: z.string(),
    templateVersionId: z.string(),
    sourceHash: z.string().regex(/^[a-f0-9]{64}$/),
    sheetName: z.string().min(1),
    version: z.literal(1),
    pageWidth: z.number().positive().max(2000),
    pageHeight: z.number().positive().max(2000),
    firstDayX: z.number().nonnegative(),
    firstDayColumn: z.number().int().min(1).max(16353),
    dailyColumnWidth: z.number().min(8).max(200),
    summaryOffsetX: z.number().min(0).max(400),
    summaryWidth: z.number().min(5).max(400),
    padding: z.number().min(0.5).max(8),
    pages: z
      .array(
        z
          .object({
            pageIndex: z.number().int().min(0).max(29),
            roles: z
              .object({
                operator: position,
                reviewer: position,
                acknowledger: position,
              })
              .strict(),
          })
          .strict(),
      )
      .min(1)
      .max(30),
  })
  .strict();
export function referenceSignatureMapping(
  t: TemplateVersion,
): SignatureMapping {
  if (
    import.meta.env.MODE !== "test" ||
    t.sourceHash !== reference.template.sourceHash ||
    t.sheetName !== reference.template.sheetName
  )
    throw new Error("Template นี้ต้องกำหนด Signature Mapping จากต้นฉบับจริง");
  return mappingSchema.parse({
    ...referenceMapping,
    id: t.id,
    templateVersionId: t.id,
  });
}

export function validateSignatureMapping(
  input: unknown,
  t: TemplateVersion,
): SignatureMapping {
  const raw = input as SignatureMapping;
  const { createdAt, ...data } = raw;
  void createdAt;
  const m = mappingSchema.parse(data);
  if (
    m.id !== t.id ||
    m.templateVersionId !== t.id ||
    m.sourceHash !== t.sourceHash ||
    m.sheetName !== t.sheetName
  )
    throw new Error("Mapping ไม่ตรงกับ Template Version / SHA-256 ต้นฉบับ");
  if (
    m.firstDayX - m.dailyColumnWidth / 2 < 0 ||
    m.firstDayX + 30.5 * m.dailyColumnWidth > m.pageWidth
  )
    throw new Error("คอลัมน์วันที่อยู่นอกหน้า");
  if (new Set(m.pages.map((p) => p.pageIndex)).size !== m.pages.length)
    throw new Error("หมายเลขหน้าซ้ำ");
  for (const page of m.pages)
    for (const role of signatureRoles) {
      const p = page.roles[role];
      if (
        p.top + p.height > m.pageHeight ||
        p.summary.x + p.summary.width > m.pageWidth ||
        p.summary.y + p.summary.height > m.pageHeight ||
        p.height <= 2 * m.padding
      )
        throw new Error("ตำแหน่งลายเซ็นอยู่นอกหน้า หรือกรอบเล็กเกินไป");
    }
  return m;
}
export function dailySignatureBox(
  mapping: SignatureMapping,
  pageIndex: number,
  role: Role,
  day: number,
): SignatureRect {
  if (!Number.isInteger(day) || day < 1 || day > 31)
    throw new Error("วันที่ลายเซ็นไม่ถูกต้อง");
  const p = mapping.pages.find((p) => p.pageIndex === pageIndex);
  if (!p) throw new Error("Mapping ไม่มีหน้านี้");
  const x = mapping.firstDayX + (day - 1) * mapping.dailyColumnWidth;
  return {
    x: x - mapping.dailyColumnWidth / 2,
    y: p.roles[role].top,
    width: mapping.dailyColumnWidth,
    height: p.roles[role].height,
  };
}
export function signatureEligible(d: Inspection, role: Role) {
  if (["Draft", "Returned"].includes(d.status)) return false;
  return role === "operator"
    ? Boolean(d.submittedAt)
    : role === "reviewer"
      ? ["Reviewed", "Acknowledged", "Completed"].includes(d.status) &&
        Boolean(d.reviewedAt)
      : ["Acknowledged", "Completed"].includes(d.status) &&
        Boolean(d.acknowledgedAt);
}
export function uniformSignature(
  rows: Inspection[],
  signatures: Record<string, DocumentSignatures>,
  role: Role,
) {
  if (!rows.length) return null;
  const values = rows.map((d) =>
    signatureEligible(d, role) ? signatures[d.id]?.[role] : undefined,
  );
  return values.every((v) => v && v.versionId === values[0]?.versionId)
    ? values[0]!
    : null;
}
