import type { Inspection, TemplateVersion } from "../types";
export function formFamily(t: Pick<TemplateVersion, "formFamily">) {
  const value = t.formFamily || "routine";
  if (!/^[a-z0-9-]{1,80}$/.test(value))
    throw new Error("กลุ่มแบบฟอร์มไม่ถูกต้อง");
  return value;
}
export function inspectionSlotId(
  machineId: string,
  t: Pick<TemplateVersion, "formFamily" | "frequency">,
  date: string,
) {
  if (
    !machineId ||
    machineId.includes("/") ||
    !["daily", "weekly", "monthly", "yearly", "tbm"].includes(t.frequency) ||
    !/^20\d{2}-\d{2}-\d{2}$/.test(date) ||
    Number.isNaN(Date.parse(date)) ||
    new Date(date).toISOString().slice(0, 10) !== date
  )
    throw new Error("เครื่องจักร ประเภท หรือวันที่ตรวจไม่ถูกต้อง");
  const id = `${machineId}__${formFamily(t)}__${t.frequency}__${date}`;
  if (new TextEncoder().encode(id).length > 1100)
    throw new Error("รหัสเครื่องจักรยาวเกินกำหนด");
  return id;
}
export function normalInspectionId(
  machineId: string,
  t: Pick<TemplateVersion, "formFamily" | "frequency">,
  date: string,
) {
  return `normal__${inspectionSlotId(machineId, t, date)}`;
}
export function inspectionPeriodId(
  machineId: string,
  template: Pick<TemplateVersion, "formFamily" | "frequency" | "periodPolicy">,
  date: string,
) {
  if (template.periodPolicy !== "calendar-v1" ||
      !["weekly", "monthly", "yearly"].includes(template.frequency))
    return undefined;
  inspectionSlotId(machineId, template, date);
  const start = new Date(date + "T00:00:00Z");
  if (template.frequency === "weekly")
    start.setUTCDate(start.getUTCDate() - ((start.getUTCDay() + 6) % 7));
  else {
    start.setUTCDate(1);
    if (template.frequency === "yearly") start.setUTCMonth(0);
  }
  return `${machineId}__${formFamily(template)}__${template.frequency}__${start.getTime()}`;
}
export function isReinspection(d: Pick<Inspection, "inspectionKind">) {
  return d.inspectionKind === "reinspection";
}
