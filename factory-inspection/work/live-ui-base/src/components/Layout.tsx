import { useState } from "react";
import { Link, NavLink, Outlet, useLocation } from "react-router-dom";
import {
  ArrowLeftRight,
  ArrowUpRight,
  BookOpen,
  CheckCheck,
  ChevronDown,
  Factory,
  FileClock,
  LayoutDashboard,
  LogIn,
  LogOut,
  Menu,
  Settings2,
  ShieldCheck,
  PenLine,
  X,
} from "lucide-react";
import { roleNavigation } from "../lib/access";
import { roleLabels } from "../lib/workflow";
import { useApp } from "./AppContext";
export default function Layout() {
  const app = useApp(),
    [mobile, setMobile] = useState(false),
    location = useLocation();
  const nav = roleNavigation(app.role).map((n) => ({
    ...n,
    icon: n.to.includes("signature")
      ? PenLine
      : n.to.includes("machines")
        ? Factory
        : n.to.includes("history")
          ? FileClock
          : LayoutDashboard,
  }));
  const adminNav = [
    { to: "/reinspections", name: "คำขอตรวจซ้ำ / Draft ค้าง" },
    { to: "/settings/users", name: "จัดการผู้ใช้งานและสิทธิ์" },
    { to: "/machines", name: "จัดการเครื่องจักร" },
    { to: "/import", name: "เพิ่มเครื่อง / นำเข้า Excel" },
    { to: "/forms", name: "เครื่องมือขั้นสูง: แบบฟอร์ม" },
    { to: "/settings#notifications", name: "ตั้งค่าการแจ้งเตือน" },
    { to: "/reports", name: "Preview / ส่งออกเอกสาร" },
    { to: "/settings/audit", name: "Audit Logs" },
    { to: "/settings#backup", name: "Backup/Restore" },
    { to: "/settings", name: "ตั้งค่าระบบ" },
  ];
  const title =
    location.pathname === "/"
      ? "พื้นที่ทำงาน"
      : nav.find((x) => location.pathname.startsWith(x.to))?.name ||
        "จัดการข้อมูล";
  return (
    <div className="app-shell">
      <aside className={`sidebar ${mobile ? "open" : ""}`}>
        <Link className="brand" to="/">
          <span className="brand-mark">
            <Factory size={25} />
          </span>
          <div>
            Factory<span>Check</span>
            <small>MACHINE INSPECTION SYSTEM</small>
          </div>
        </Link>
        <button
          className="mobile-close icon-button"
          aria-label="ปิดเมนู"
          onClick={() => setMobile(false)}
        >
          <X />
        </button>
        <div className="workspace">
          <span className="workspace-icon">ธ</span>
          <div>
            บริษัท ธนภักดี จำกัด<small>ระบบตรวจสอบเครื่องจักร</small>
          </div>
          <ChevronDown size={15} />
        </div>
        <span className="nav-label">พื้นที่ทำงาน</span>
        <nav>
          {nav.map((n) => (
            <NavLink
              key={n.to}
              to={n.to}
              onClick={() => setMobile(false)}
              className={({ isActive }) => (isActive ? "active" : "")}
            >
              <n.icon size={19} />
              {n.name}
              {n.to === "/dashboard" && <span className="nav-dot" />}
            </NavLink>
          ))}
        </nav>
        {app.profile?.admin && app.cloud && (
          <>
            <span className="nav-label nav-label-second">จัดการระบบ</span>
            <nav>
              {adminNav.map((n) => (
                <NavLink
                  key={n.name}
                  to={n.to}
                  onClick={() => setMobile(false)}
                >
                  <Settings2 size={19} />
                  {n.name}
                </NavLink>
              ))}
            </nav>
          </>
        )}
        <div className="sidebar-bottom">
          <div className="sidebar-help">
            <ShieldCheck size={22} />
            <h4>พร้อมสำหรับทุกวันทำงาน</h4>
            <p>
              ตรวจครบ บันทึกชัดเจน
              <br />
              ติดตามได้ทุกขั้นตอน
            </p>
            <Link to="/profile">
              โปรไฟล์และการเข้าสู่ระบบ <ArrowUpRight size={15} />
            </Link>
          </div>
          <Link className="role-switch" to="/">
            <ArrowLeftRight size={17} />
            {app.role ? roleLabels[app.role] : "เลือกบทบาทการใช้งาน"}
            <span>เปลี่ยน</span>
          </Link>
          <div className="sidebar-version">
            <span className="online-dot" />
            FactoryCheck <small>v1.0</small>
          </div>
        </div>
      </aside>
      {mobile && <div className="scrim" onClick={() => setMobile(false)} />}
      <div className="main-shell">
        <header className="topbar">
          <div className="breadcrumb">
            <button
              className="mobile-menu icon-button"
              aria-label="เปิดเมนู"
              onClick={() => setMobile(true)}
            >
              <Menu />
            </button>
            <span>พื้นที่ทำงาน</span>
            <span className="slash">/</span>
            <strong>{title}</strong>
          </div>
          <div className="topbar-right">
            <span className="secure-label">
              <ShieldCheck size={15} />
              {app.cloud ? "ยืนยันตัวตนแล้ว" : "สิทธิ์ตามบัญชีโรงงาน"}
            </span>
            <div className="topbar-divider" />
            {app.signedIn ? (
              <>
                <div className="avatar">
                  {app.profile?.name.slice(0, 1) || "G"}
                </div>
                <span className="profile-name">
                  {app.profile?.name || "Google"}
                  <small>
                    {app.role ? roleLabels[app.role] : "เลือกบทบาท"}
                  </small>
                </span>
                <button
                  className="icon-button"
                  title="ออกจากระบบ"
                  aria-label="ออกจากระบบ"
                  onClick={() => void app.signOut()}
                >
                  <LogOut size={17} />
                </button>
              </>
            ) : (
              <button
                className="button small"
                onClick={() => void app.signIn()}
              >
                <LogIn size={16} />
                ยืนยันตัวตน Google
              </button>
            )}
          </div>
        </header>
        <main>
          <Outlet />
        </main>
        <footer className="footer">
          <span>
            <CheckCheck size={15} />
            FactoryCheck · ดูแลเครื่องจักร ดูแลงานของคุณ
          </span>
          <Link to="/profile">
            <BookOpen size={14} />
            โปรไฟล์และการเข้าสู่ระบบ
          </Link>
        </footer>
      </div>
      {app.message && (
        <div className="toast" role="status">
          {app.message}
          <button aria-label="ปิดข้อความ" onClick={() => app.notify("")}>
            <X size={16} />
          </button>
        </div>
      )}
    </div>
  );
}
