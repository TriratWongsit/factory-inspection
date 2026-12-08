import type { AccountRole, TemplateVersion } from "../types";

export type FormAudience = "production" | "maintenance" | "shared";
export function recognizeFormSheet(sheet: string) {
  const name = sheet.trim();
  if (!/^(?:op|mt)(?:_|\s|-)|ช่าง|\bop รายวัน/i.test(name)) return null;
  const audience: FormAudience = /^op-mt/i.test(name)
    ? "shared"
    : /^(?:mt)|ช่าง/i.test(name)
      ? "maintenance"
      : "production";
  const periods = [
    [/รายวัน/, "daily", "รายวัน"],
    [/สัปดาห์/, "weekly", "รายสัปดาห์"],
    [/เดือน/, "monthly", "รายเดือน"],
    [/ปี/, "yearly", "รายปี"],
    [/ชั่วโมง|\d000|tbm/i, "hourly", "ตามชั่วโมงเครื่อง"],
  ] as const;
  const found = periods.filter(([pattern]) => pattern.test(name));
  const frequency =
    found.length === 1 && found[0][1] !== "hourly" ? found[0][1] : undefined;
  return { audience, periods: found.map((period) => period[2]), frequency };
}

export const audienceLabels: Record<FormAudience, string> = {
  production: "ฝ่ายผลิตบรรจุ",
  maintenance: "ฝ่ายช่าง",
  shared: "ฝ่ายผลิตบรรจุและฝ่ายช่าง",
};

export function canStartForm(
  form: Pick<TemplateVersion, "audience">,
  role: AccountRole,
) {
  if (role !== "operator" && role !== "technician") return false;
  if (!form.audience || form.audience === "shared") return true;
  return (
    form.audience === (role === "technician" ? "maintenance" : "production")
  );
}

export function formSeriesKey(
  form: Pick<TemplateVersion, "machineId" | "formFamily" | "frequency">,
) {
  return (
    form.machineId +
    "__" +
    (form.formFamily || "routine") +
    "__" +
    form.frequency
  );
}

// Untagged templates are supported until a series gets an explicit active version.
export function currentForms(
  versions: TemplateVersion[],
  role: AccountRole,
  active: ReadonlyMap<string, string> = new Map(),
) {
  const current = new Map<string, TemplateVersion>();
  for (const form of versions) {
    const key = formSeriesKey(form);
    const pinned = active.get(key);
    if (pinned ? form.id === pinned : !current.has(key)) current.set(key, form);
  }
  return [...current.values()].filter((form) => canStartForm(form, role));
}
