import { workspaceLabels } from "./access";
import type { AccountRole, UserProfile } from "../types";

// One account state instead of three linked fields (approvalStatus, active,
// admin). Mirrors the Rules invariants: active and admin need "approved".
export type AccountState = "pending" | "active" | "suspended" | "rejected";
export const accountStateLabels: Record<AccountState, string> = {
  pending: "รออนุมัติ",
  active: "ใช้งาน",
  suspended: "ระงับ",
  rejected: "ไม่อนุมัติ",
};
export const accountStateHints: Record<AccountState, string> = {
  pending: "ยังเข้าใช้งานไม่ได้ รอผู้ดูแลอนุมัติ",
  active: "เข้าใช้งานได้ตามหน้าที่ที่เลือก",
  suspended: "ปิดการเข้าใช้ชั่วคราว เก็บหน้าที่ไว้ เปิดกลับได้ทุกเมื่อ",
  rejected: "ไม่อนุมัติคำขอเข้าใช้งาน",
};
export function accountState(p: Pick<UserProfile, "approvalStatus" | "active">): AccountState {
  const status = p.approvalStatus || "approved";
  if (status === "pending") return "pending";
  if (status === "rejected") return "rejected";
  return p.active ? "active" : "suspended";
}
export function withAccountState(p: UserProfile, state: AccountState): UserProfile {
  const approved = state === "active" || state === "suspended";
  return {
    ...p,
    approvalStatus: approved ? "approved" : state,
    active: state === "active",
    admin: state === "active" ? p.admin : false,
  };
}

export const roleDescriptions: Record<AccountRole, string> = {
  operator: "กรอกฟอร์มตรวจของฝ่ายผลิต (OP) และส่งตรวจ",
  technician: "กรอกฟอร์มช่างรายเดือน/TBM พร้อมค่าที่วัด",
  reviewer: "ตรวจสอบและรับรองงานที่ส่งมา",
  acknowledger: "รับทราบผลและลงนามรายเดือน",
};
export const editableRoles: AccountRole[] = [
  "operator",
  "technician",
  "reviewer",
  "acknowledger",
];

// Factory job titles that map to a role set in one click.
export type RolePreset = {
  id: string;
  label: string;
  hint: string;
  roles: AccountRole[];
  reviewAudiences: NonNullable<UserProfile["reviewAudiences"]>;
};
export const rolePresets: RolePreset[] = [
  { id: "op", label: "พนักงาน OP", hint: "กรอกฟอร์มผลิต", roles: ["operator"], reviewAudiences: [] },
  { id: "tech", label: "ช่างซ่อมบำรุง", hint: "กรอกฟอร์มช่าง", roles: ["technician"], reviewAudiences: [] },
  { id: "op-lead", label: "หัวหน้าผลิต", hint: "ตรวจงาน OP", roles: ["reviewer"], reviewAudiences: ["production"] },
  { id: "tech-lead", label: "หัวหน้าช่าง", hint: "ตรวจงานช่าง", roles: ["reviewer"], reviewAudiences: ["maintenance"] },
  { id: "manager", label: "ผู้จัดการ", hint: "รับทราบรายเดือน", roles: ["acknowledger"], reviewAudiences: [] },
];
const sameSet = (a: readonly string[], b: readonly string[]) =>
  a.length === b.length && a.every((x) => b.includes(x));
export function matchPreset(p: Pick<UserProfile, "roles" | "reviewAudiences">) {
  return (
    rolePresets.find(
      (preset) =>
        sameSet(p.roles, preset.roles) &&
        (!p.roles.includes("reviewer") ||
          sameSet(p.reviewAudiences || [], preset.reviewAudiences)),
    ) ?? null
  );
}
export function withPreset(p: UserProfile, preset: RolePreset): UserProfile {
  return { ...p, roles: [...preset.roles], reviewAudiences: [...preset.reviewAudiences] };
}
export function rolesSummary(p: Pick<UserProfile, "roles" | "reviewAudiences" | "admin">) {
  const preset = matchPreset(p);
  const parts = preset
    ? [preset.label]
    : p.roles.map((r) => {
        if (r !== "reviewer") return workspaceLabels[r];
        const scope = p.reviewAudiences || [];
        return scope.length === 1
          ? `ผู้ตรวจสอบ (${scope[0] === "production" ? "OP" : "ช่าง"})`
          : "ผู้ตรวจสอบ";
      });
  if (p.admin) parts.push("ผู้ดูแลระบบ");
  return parts.join(" · ") || "ยังไม่กำหนดหน้าที่";
}

// Plain-language summary of one access log entry.
type Snapshot = Partial<UserProfile> | undefined;
export function describeAccessChange(before: Snapshot, after: Snapshot): string[] {
  if (!after) return [];
  const out: string[] = [];
  const b = before || {};
  const stateOf = (s: Snapshot) => accountStateLabels[accountState({ approvalStatus: s?.approvalStatus, active: Boolean(s?.active) })];
  if (stateOf(b) !== stateOf(after)) out.push(`สถานะ ${stateOf(b)} → ${stateOf(after)}`);
  const oldRoles = b.roles || [], newRoles = after.roles || [];
  const added = newRoles.filter((r) => !oldRoles.includes(r));
  const removed = oldRoles.filter((r) => !newRoles.includes(r));
  if (added.length) out.push("เพิ่ม " + added.map((r) => workspaceLabels[r]).join(", "));
  if (removed.length) out.push("เอาออก " + removed.map((r) => workspaceLabels[r]).join(", "));
  if (!sameSet(b.reviewAudiences || [], after.reviewAudiences || []) && newRoles.includes("reviewer")) {
    const scope = after.reviewAudiences || [];
    out.push(
      "ตรวจงานของ " +
        (scope.length === 1 ? (scope[0] === "production" ? "ฝ่ายผลิต" : "ฝ่ายช่าง") : "ทุกฝ่าย"),
    );
  }
  if (Boolean(b.admin) !== Boolean(after.admin))
    out.push(after.admin ? "ให้สิทธิ์ผู้ดูแลระบบ" : "ถอนสิทธิ์ผู้ดูแลระบบ");
  if (!sameSet(b.machineIds || [], after.machineIds || []))
    out.push((after.machineIds || []).length ? `เครื่องที่รับผิดชอบ ${(after.machineIds || []).length} เครื่อง` : "ไม่ระบุเครื่องที่รับผิดชอบ");
  if ((b.name || "") !== (after.name || "")) out.push(`เปลี่ยนชื่อเป็น ${after.name}`);
  if ((b.department || "") !== (after.department || "")) out.push(`แผนก ${after.department || "-"}`);
  return out.length ? out : ["บันทึกโดยไม่เปลี่ยนสิทธิ์"];
}
