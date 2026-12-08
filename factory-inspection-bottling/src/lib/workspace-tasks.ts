import type { Inspection, Role, UserProfile, Status } from "../types";
import { canTransition } from "./workflow";
export function taskStatuses(role: Role): Status[] {
  return role === "operator"
    ? ["Draft", "Returned"]
    : role === "reviewer"
      ? ["Submitted"]
      : ["Reviewed", "Acknowledged"];
}
export function isWorkspaceTask(d: Inspection, role: Role, p: UserProfile) {
  if (!p.roles.includes(role)) return false;
  if (role === "operator")
    return d.ownerUid === p.uid && taskStatuses(role).includes(d.status);
  return (
    role === "reviewer"
      ? (["Reviewed", "Returned"] as const)
      : (["Acknowledged", "Completed"] as const)
  ).some((s) => canTransition(d, s, p));
}
export function taskAction(d: Inspection, role: Role) {
  if (role === "operator")
    return d.status === "Returned" ? "แก้ไขและส่งใหม่" : "ตรวจต่อ";
  if (role === "reviewer") return "ตรวจสอบเอกสาร";
  return d.status === "Acknowledged" ? "ปิดงานที่รับทราบแล้ว" : "รับทราบผลตรวจ";
}
