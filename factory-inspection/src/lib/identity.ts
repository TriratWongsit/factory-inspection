import type { TemplateVersion } from "../types";
export function templateIdentity(
  t: Pick<TemplateVersion, "machineId" | "formCode" | "version">,
) {
  return encodeURIComponent(
    `${t.machineId}__${t.formCode}__${t.version}`,
  ).replaceAll(".", "_");
}
