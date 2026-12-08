import type { AccountRole, Role, UserProfile } from "../types";
export type WorkspaceRole = AccountRole | "admin";
export function hasWorkflowRole(p: UserProfile, role: Role) {
  return (
    p.roles.includes(role) ||
    (role === "operator" && p.roles.includes("technician"))
  );
}
export const workspaceLabels: Record<WorkspaceRole, string> = {
  operator: "เจ้าหน้าที่ตรวจเครื่องจักร",
  technician: "ช่าง",
  reviewer: "ผู้ตรวจสอบ",
  acknowledger: "ผู้รับทราบ",
  admin: "ผู้ดูแลระบบ",
};
export function isApproved(
  p: UserProfile | null,
): p is UserProfile & { active: true } {
  return Boolean(
    p?.active && (!p.approvalStatus || p.approvalStatus === "approved"),
  );
}
export function availableWorkspaces(p: UserProfile | null): WorkspaceRole[] {
  if (!isApproved(p)) return [];
  return [
    ...p.roles.filter((r) =>
      ["operator", "reviewer", "acknowledger", "technician"].includes(r),
    ),
    ...(p.admin ? ["admin" as const] : []),
  ];
}
export function resolveWorkspace(
  p: UserProfile | null,
  preferred: string | null,
): WorkspaceRole | null {
  const roles = availableWorkspaces(p);
  return roles.find((r) => r === preferred) ?? roles[0] ?? null;
}
export function homeFor(p: UserProfile | null) {
  return availableWorkspaces(p).length ? "/dashboard" : "/profile";
}
// Route checks use assigned permissions, never the currently selected workspace.
// Firestore Rules remain authoritative for document reads and every write.
export function canAccess(p: UserProfile | null, path: string) {
  if (path === "/" || path === "/profile") return true;
  if (!isApproved(p)) return false;
  if (
    /^\/(settings|admin|import|forms)(\/|$)/.test(path) ||
    /^\/templates\/[^/]+\/signatures\/?$/.test(path)
  )
    return p.admin;
  if (/^\/inspect\/new\/?$/.test(path)) return hasWorkflowRole(p, "operator");
  if (/^\/reinspections\/?$/.test(path))
    return (
      p.admin || hasWorkflowRole(p, "operator") || p.roles.includes("reviewer")
    );
  if (/^\/signature\/?$/.test(path)) return p.roles.length > 0;
  if (
    /^\/(dashboard|work|history|machines|reports)\/?$/.test(path) ||
    /^\/templates\/[^/]+(\/print)?\/?$/.test(path) ||
    /^\/inspect\/[^/]+\/?$/.test(path)
  )
    return p.admin || p.roles.length > 0;
  return false;
}
export interface NavigationItem {
  to: string;
  name: string;
}
export function roleNavigation(role: WorkspaceRole | null): NavigationItem[] {
  const account = [
    { to: "/signature", name: "ลายเซ็นของฉัน" },
    { to: "/profile", name: "บัญชีของฉัน" },
  ];
  if (role === "operator" || role === "technician")
    return [
      { to: "/dashboard", name: "แดชบอร์ด" },
      { to: "/work", name: "งานของฉัน" },
      { to: "/inspect/new", name: "เริ่มตรวจ / ตรวจต่อ" },
      { to: "/history", name: "ประวัติการตรวจ" },
      { to: "/reinspections", name: "คำขอตรวจซ้ำ" },
      { to: "/reports", name: "รายงานและส่งออก" },
      ...account,
    ];
  if (role === "reviewer")
    return [
      { to: "/dashboard", name: "แดชบอร์ด" },
      { to: "/work", name: "งานรอตรวจสอบ" },
      { to: "/history", name: "ประวัติการตรวจ" },
      { to: "/reinspections", name: "คำขอตรวจซ้ำ" },
      { to: "/reports", name: "รายงานและส่งออก" },
      ...account,
    ];
  if (role === "acknowledger")
    return [
      { to: "/dashboard", name: "แดชบอร์ด" },
      { to: "/work", name: "งานรอรับทราบ" },
      { to: "/history", name: "ประวัติการตรวจ" },
      { to: "/machines", name: "แบบฟอร์มหน่วยบรรจุสุรา" },
      { to: "/reports", name: "รายงานและส่งออก" },
      ...account,
    ];
  if (role === "admin")
    return [
      { to: "/dashboard", name: "แดชบอร์ด" },
      { to: "/work", name: "งานดูแลระบบ" },
      { to: "/settings/users", name: "ผู้ใช้งานและสิทธิ์" },
      { to: "/machines", name: "แบบฟอร์มหน่วยบรรจุสุรา" },
      { to: "/reinspections", name: "คำขอตรวจซ้ำ" },
      { to: "/reports", name: "รายงานและส่งออก" },
      { to: "/settings", name: "ตั้งค่าระบบ" },
      { to: "/profile", name: "บัญชีของฉัน" },
    ];
  return [{ to: "/profile", name: "บัญชีของฉัน" }];
}
export function navigationIsActive(
  to: string,
  pathname: string,
  search = "",
  hash = "",
) {
  const target = new URL(to, "https://factorycheck.local");
  return (
    target.pathname === pathname &&
    target.search === search &&
    target.hash === hash
  );
}
