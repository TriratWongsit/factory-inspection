import type { AccountRole, TemplateVersion, UserProfile } from "../types";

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
  const audience = formAudience(form);
  if (audience === "shared") return true;
  return audience === (role === "technician" ? "maintenance" : "production");
}

// Templates imported before audiences existed are the OP daily forms.
export function formAudience(form: Pick<TemplateVersion, "audience">): FormAudience {
  return form.audience ?? "production";
}

// Inspection documents carry the template's form family, which encodes the audience.
export function inspectionAudience(d: { formFamily?: string }): FormAudience {
  const family = d.formFamily || "routine";
  if (family === "shared") return "shared";
  if (family === "maintenance" || family.startsWith("tbm")) return "maintenance";
  return "production";
}

export function inReviewScope(
  p: Pick<UserProfile, "reviewAudiences">,
  d: { formFamily?: string },
) {
  const scope = p.reviewAudiences ?? [];
  const audience = inspectionAudience(d);
  return !scope.length || audience === "shared" || scope.includes(audience);
}

// Technician forms record a measured value or observed condition for every checked item.
// Monthly/TBM technician forms record a measured value per item. Daily
// technician checks (the MA-02 forms) are visual, so a reading is optional.
export function needsReading(form: Pick<TemplateVersion, "audience" | "frequency">) {
  return formAudience(form) === "maintenance" && form.frequency !== "daily";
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
// A series may allow several editions (e.g. 2570 and 2568) for the user to choose from.
export function currentForms(
  versions: TemplateVersion[],
  role: AccountRole,
  active: ReadonlyMap<string, string | readonly string[]> = new Map(),
) {
  const current = new Map<string, TemplateVersion[]>();
  for (const form of versions) {
    const key = formSeriesKey(form);
    const pinned = active.get(key);
    const allowed = pinned === undefined ? undefined : typeof pinned === "string" ? [pinned] : pinned;
    if (allowed) {
      if (allowed.includes(form.id)) current.set(key, [...(current.get(key) || []), form]);
    } else if (!current.has(key)) current.set(key, [form]);
  }
  return [...current.values()].flat().filter((form) => canStartForm(form, role));
}

// The edition a user picks on the start page: the form year, or the version name.
export function formEdition(form: Pick<TemplateVersion, "version" | "sourceFile">) {
  const year = /^(25\d\d)/.exec(form.version)?.[1] ?? /(?:ปี\s*)(25\d\d)/.exec(form.sourceFile || "")?.[1];
  return year ? `ปี ${year}` : form.version;
}
