import type { Inspection, Role, UserProfile } from "../types";
import { canTransition } from "./workflow";

export type BulkRole = Extract<Role, "reviewer" | "acknowledger">;
export const bulkTarget = (role: BulkRole) =>
  role === "reviewer" ? ("Reviewed" as const) : ("Acknowledged" as const);
export const hasAbnormalResult = (d: Inspection) =>
  d.results.some((r) => r.value === "X");

// There is no authoritative Critical/Hold classification in the inspection
// model. Until one exists, any X must follow the individual review workflow.
export function bulkEligibility(
  d: Inspection,
  role: BulkRole,
  profile: UserProfile,
): string {
  if (
    !profile.active ||
    (profile.approvalStatus && profile.approvalStatus !== "approved") ||
    !profile.roles.includes(role) ||
    !canTransition(d, bulkTarget(role), profile)
  )
    return "สถานะหรือสิทธิ์ไม่ตรงกับขั้นตอนนี้";
  if (hasAbnormalResult(d)) return "พบ X: กรุณาเปิดตรวจและดำเนินการรายเอกสาร";
  return "";
}

export type BulkOutcome = {
  id: string;
  status: "success" | "uncertain" | "failed";
  message: string;
};
export async function processBulk(
  documents: Inspection[],
  process: (d: Inspection) => Promise<void>,
  onProgress: (result: BulkOutcome, done: number) => void,
): Promise<BulkOutcome[]> {
  const results: BulkOutcome[] = [];
  for (const document of documents) {
    let outcome: BulkOutcome;
    try {
      await process(document);
      outcome = {
        id: document.id,
        status: "success",
        message: "ดำเนินการสำเร็จ",
      };
    } catch (error) {
      const e = error as { code?: string; message?: string };
      const uncertain =
        ["unavailable", "deadline-exceeded", "cancelled", "unknown"].some(
          (code) => e.code?.includes(code),
        ) || /network|offline|เครือข่าย|อินเทอร์เน็ต/i.test(e.message || "");
      outcome = {
        id: document.id,
        status: uncertain ? "uncertain" : "failed",
        message: uncertain
          ? "ยังยืนยันผลไม่ได้ ตรวจสอบสถานะก่อนลองอีกครั้ง"
          : e.code?.includes("permission-denied")
            ? "สิทธิ์หรือสถานะเอกสารเปลี่ยน กรุณาโหลดรายการใหม่ก่อนลองอีกครั้ง"
            : e.message || "ไม่สามารถดำเนินการได้",
      };
    }
    results.push(outcome);
    onProgress(outcome, results.length);
    // Do not create repeated prompts or issue more writes after an uncertain
    // connection failure or an expired/replaced signing session.
    if (
      outcome.status === "uncertain" ||
      /ยืนยัน Google หมดอายุ|บัญชีเปลี่ยน|กรุณายืนยันตัวตน/.test(
        outcome.message,
      )
    )
      break;
  }
  return results;
}
