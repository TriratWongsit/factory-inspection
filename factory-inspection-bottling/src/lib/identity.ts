import type { TemplateVersion } from "../types";
export function templateIdentity(
  t: Pick<TemplateVersion, "machineId" | "formCode" | "version"> &
    (Partial<Pick<TemplateVersion, "audience" | "formFamily">> & { frequency?: string }),
) {
  const family =
    t.audience && (t.audience !== "production" || t.frequency !== "daily")
      ? "__" + t.audience + "-" + t.frequency
      : "";
  const variant =
    t.formFamily && !["routine", "maintenance", "shared"].includes(t.formFamily)
      ? "__" + t.formFamily
      : "";
  return encodeURIComponent(
    `${t.machineId}__${t.formCode}__${t.version}${family}${variant}`,
  ).replaceAll(".", "_");
}
