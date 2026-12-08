import type { Role, UserProfile } from "../types";
export function isApproved(
  p: UserProfile | null,
): p is UserProfile & { active: true } {
  return Boolean(
    p?.active && (!p.approvalStatus || p.approvalStatus === "approved"),
  );
}
export function homeFor(p: UserProfile | null) {
  return isApproved(p)
    ? p.roles.length
      ? "/dashboard"
      : p.admin
        ? "/settings/users"
        : "/profile"
    : "/profile";
}
export function canAccess(p: UserProfile | null, path: string) {
  if (path === "/" || path === "/profile") return true;
  if (!isApproved(p)) return false;
  if (
    /^\/(settings|admin|import|forms)(\/|$)/.test(path) ||
    /^\/templates\/[^/]+\/signatures/.test(path)
  )
    return p.admin;
  if (path === "/reports")
    return (
      p.admin ||
      p.roles.includes("reviewer") ||
      p.roles.includes("acknowledger")
    );
  if (path === "/signature") return p.roles.length > 0;
  return p.admin || p.roles.length > 0;
}
export interface NavigationItem {
  to: string;
  name: string;
}
export function roleNavigation(role: Role | null): NavigationItem[] {
  if (role === "operator")
    return [
      { to: "/dashboard", name: "ภาพรวมงานของฉัน" },
      { to: "/machines", name: "ตรวจเช็คเครื่องจักร" },
      { to: "/history", name: "ประวัติการตรวจ" },
      { to: "/reinspections", name: "คำขอตรวจซ้ำ" },
      { to: "/signature", name: "ลายเซ็นของฉัน" },
      { to: "/profile", name: "โปรไฟล์" },
    ];
  if (role === "reviewer")
    return [
      { to: "/dashboard", name: "Dashboard ผู้ตรวจสอบ" },
      { to: "/history?view=pending", name: "เอกสารรอตรวจสอบ" },
      { to: "/history?view=abnormal", name: "รายการผิดปกติ" },
      { to: "/history?view=reviewed", name: "เอกสารที่ตรวจสอบแล้ว" },
      { to: "/reports", name: "รายงาน" },
      { to: "/reinspections", name: "คำขอตรวจซ้ำ" },
      { to: "/signature", name: "ลายเซ็นของฉัน" },
      { to: "/profile", name: "โปรไฟล์" },
    ];
  if (role === "acknowledger")
    return [
      { to: "/dashboard", name: "Dashboard ผู้รับทราบ" },
      { to: "/history?view=pending", name: "เอกสารรอรับทราบ" },
      { to: "/machines", name: "ภาพรวมเครื่องจักร" },
      { to: "/history?view=abnormal", name: "รายการผิดปกติ" },
      { to: "/reports", name: "รายงานย้อนหลัง" },
      { to: "/signature", name: "ลายเซ็นของฉัน" },
      { to: "/profile", name: "โปรไฟล์" },
    ];
  return [{ to: "/profile", name: "โปรไฟล์" }];
}
