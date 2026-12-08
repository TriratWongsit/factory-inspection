import { hasWorkflowRole } from "./access";
import { inReviewScope, inspectionAudience } from "./form-audience";
import type {
  Inspection,
  InspectionFrequency,
  Role,
  Status,
  UserProfile,
} from "../types";
export const frequencyLabels: Record<InspectionFrequency, string> = {
  daily: "รายวัน",
  weekly: "รายสัปดาห์",
  monthly: "รายเดือน",
  yearly: "รายปี",
  tbm: "TBM",
};
export const statusLabels: Record<Status, string> = {
  Draft: "แบบร่าง",
  Submitted: "รอตรวจสอบ",
  Reviewed: "รอรับทราบ",
  Acknowledged: "รับทราบแล้ว",
  Completed: "เสร็จสมบูรณ์",
  Returned: "ส่งกลับแก้ไข",
};
export function inspectionStatusLabel(
  d: Pick<Inspection, "status" | "inspectionKind">,
) {
  return d.status === "Reviewed" && d.inspectionKind !== "reinspection"
    ? "รับรองแล้ว"
    : statusLabels[d.status];
}
export const roleLabels: Record<Role, string> = {
  operator: "เจ้าหน้าที่",
  reviewer: "ผู้ตรวจสอบ",
  acknowledger: "ผู้รับทราบ",
};
// Short tag so OP and technician documents can be told apart in queues.
export function inspectionKindLabel(
  d: Pick<Inspection, "formFamily" | "inspectionType">,
) {
  const audience = inspectionAudience(d);
  const who =
    audience === "maintenance" ? "ช่าง" : audience === "shared" ? "OP+ช่าง" : "OP";
  return `${who} · ${formPeriodLabel(d.formFamily, d.inspectionType)}`;
}
// Period label that keeps sibling TBM series (1000 / 2000 hours) distinct.
export function formPeriodLabel(
  formFamily?: string,
  frequency?: InspectionFrequency,
) {
  const tbm = /^tbm-(\d+)$/.exec(formFamily || "");
  if (tbm) return `TBM ${Number(tbm[1]).toLocaleString("th-TH")} ชม.`;
  if (formFamily === "tbm-ebi") return "TBM EBI";
  return frequency ? frequencyLabels[frequency] : "รายวัน";
}
export function canTransition(
  d: Inspection,
  to: Status,
  p: UserProfile,
): boolean {
  if (!p.active) return false;
  if (
    hasWorkflowRole(p, "operator") &&
    d.ownerUid === p.uid &&
    ["Draft", "Returned"].includes(d.status) &&
    to === "Submitted"
  )
    return true;
  if (
    p.roles.includes("reviewer") &&
    d.ownerUid !== p.uid &&
    d.status === "Submitted" &&
    ["Reviewed", "Returned"].includes(to) &&
    inReviewScope(p, d)
  )
    return true;
  return (
    p.roles.includes("acknowledger") &&
    d.ownerUid !== p.uid &&
    d.reviewedUid !== p.uid &&
    ((d.status === "Reviewed" && to === "Acknowledged") ||
      (d.status === "Acknowledged" &&
        to === "Completed" &&
        d.acknowledgedUid === p.uid))
  );
}
export function validateInspection(
  d: Pick<Inspection, "date" | "results" | "tbm">,
  itemIds: string[],
  complete = true,
  requireReading = false,
): string[] {
  const errors: string[] = [];
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(d.date) ||
    Number.isNaN(Date.parse(d.date)) ||
    new Date(d.date).toISOString().slice(0, 10) !== d.date
  )
    errors.push("วันที่ตรวจไม่ถูกต้อง");
  if (!itemIds.length || d.results.length !== itemIds.length)
    errors.push("จำนวนรายการไม่ตรงกับแบบฟอร์ม");
  d.results.forEach((r, i) => {
    if (r.itemId !== itemIds[i])
      errors.push(`รายการ ${i + 1} ไม่ตรงกับต้นฉบับ`);
    const selected = isTbmItemSelected(d.tbm, r.itemId);
    if (!selected && (r.value || r.note))
      errors.push(`รายการ ${i + 1}: ต้องว่างเมื่อไม่ได้เลือกตรวจ`);
    if (!["", "/", "X"].includes(r.value) || (complete && selected && !r.value))
      errors.push(`รายการ ${i + 1}: ยังไม่ได้ตรวจ`);
    if (
      r.minutes !== undefined &&
      (!Number.isFinite(r.minutes) || r.minutes < 0 || r.minutes > 1440)
    )
      errors.push(`รายการ ${i + 1}: ข้อมูลเวลาเดิมไม่ถูกต้อง`);
    if (r.value === "X" && !r.note.trim())
      errors.push(`รายการ ${i + 1}: กรุณาระบุรายละเอียดความผิดปกติ`);
    if (r.note.length > 2000)
      errors.push(`รายการ ${i + 1}: หมายเหตุยาวเกิน 2,000 ตัวอักษร`);
    const reading = r.reading ?? "";
    if (reading.length > 300)
      errors.push(`รายการ ${i + 1}: ค่าที่วัดยาวเกิน 300 ตัวอักษร`);
    if (complete && requireReading && selected && r.value && !reading.trim())
      errors.push(`รายการ ${i + 1}: กรุณาบันทึกค่าที่วัด / สภาพที่ตรวจพบ`);
  });
  return errors;
}
export function isResultIncomplete(
  r: Inspection["results"][number],
  tbm: Inspection["tbm"],
  requireReading: boolean,
) {
  if (!isTbmItemSelected(tbm, r.itemId)) return false;
  return (
    !r.value ||
    (r.value === "X" && !r.note.trim()) ||
    (requireReading && !(r.reading ?? "").trim())
  );
}
export function isTbmItemSelected(tbm: Inspection["tbm"], itemId: string) {
  return !tbm || tbm.mode === "hours" || tbm.selected.includes(itemId);
}
export function localDate(now = new Date()) {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Bangkok",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
}
export function thaiDate(value: string) {
  return new Date(value + "T12:00:00+07:00").toLocaleDateString("th-TH", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}
