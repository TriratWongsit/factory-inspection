import { useEffect, useRef, useState } from "react";
import { Link, Outlet, useLocation, useNavigate } from "react-router-dom";
import {
  CheckCheck,
  ClipboardList,
  FileBarChart2,
  RotateCcw,
  Factory,
  FileClock,
  LayoutDashboard,
  LogIn,
  LogOut,
  Menu,
  Moon,
  Sun,
  Settings2,
  ShieldCheck,
  PenLine,
  X,
  UserRound,
} from "lucide-react";
import {
  availableWorkspaces,
  canAccess,
  navigationIsActive,
  roleNavigation,
  workspaceLabels,
  type WorkspaceRole,
} from "../lib/access";
import { useApp } from "./AppContext";
import { resolvedTheme, setThemeChoice } from "../lib/theme";
export default function Layout() {
  const [dark, setDark] = useState(() => resolvedTheme() === "dark");
  useEffect(() => {
    const observer = new MutationObserver(() =>
      setDark(document.documentElement.dataset.theme === "dark"),
    );
    observer.observe(document.documentElement, { attributeFilter: ["data-theme"] });
    return () => observer.disconnect();
  }, []);
  const app = useApp(),
    location = useLocation(),
    navigate = useNavigate();
  const [mobile, setMobile] = useState(false);
  const [online, setOnline] = useState(navigator.onLine);
  useEffect(() => {
    const update = () => setOnline(navigator.onLine);
    window.addEventListener("online", update);
    window.addEventListener("offline", update);
    return () => {
      window.removeEventListener("online", update);
      window.removeEventListener("offline", update);
    };
  }, []);
  const menuButton = useRef<HTMLButtonElement>(null),
    sidebar = useRef<HTMLElement>(null),
    main = useRef<HTMLElement>(null);
  const workspaces = availableWorkspaces(app.profile);
  const nav = roleNavigation(app.workspace).filter((n) =>
    canAccess(app.profile, n.to),
  );
  const advanced =
    app.workspace === "admin"
      ? [
          { to: "/import", name: "นำเข้าเครื่องจักร / Excel" },
          { to: "/forms", name: "จัดการแบบฟอร์ม" },
          { to: "/settings/audit", name: "ประวัติการจัดการระบบ" },
        ]
      : [];
  const title =
    nav.find((n) => navigationIsActive(n.to, location.pathname))?.name ||
    advanced.find((n) => n.to === location.pathname)?.name ||
    (location.pathname.startsWith("/inspect/")
      ? "ตรวจเครื่องจักร"
      : "พื้นที่ทำงาน");
  useEffect(() => {
    main.current?.focus({ preventScroll: true });
    window.scrollTo(0, 0);
  }, [location.pathname, location.search]);
  useEffect(() => {
    if (!mobile) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const drawer = sidebar.current!;
    const trigger = menuButton.current;
    const focusable = () =>
      [
        ...drawer.querySelectorAll<HTMLElement>(
          "a[href], button, select, summary",
        ),
      ].filter((el) => el.getClientRects().length > 0);
    focusable()[0]?.focus();
    const keyboard = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setMobile(false);
        e.preventDefault();
      }
      if (e.key !== "Tab") return;
      const items = focusable(),
        first = items[0],
        last = items.at(-1);
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last?.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first?.focus();
      }
    };
    drawer.addEventListener("keydown", keyboard);
    const resize = () => {
      if (window.innerWidth > 720) setMobile(false);
    };
    window.addEventListener("resize", resize);
    return () => {
      document.body.style.overflow = previous;
      drawer.removeEventListener("keydown", keyboard);
      window.removeEventListener("resize", resize);
      trigger?.focus();
    };
  }, [mobile]);
  const iconFor = (to: string) =>
    to === "/work"
      ? ClipboardList
      : to === "/reports"
        ? FileBarChart2
        : to === "/reinspections"
          ? RotateCcw
          : to === "/profile"
            ? UserRound
            : to.includes("signature")
              ? PenLine
              : to.includes("machines") || to.includes("inspect/new")
                ? Factory
                : to.includes("history")
                  ? FileClock
                  : to.includes("settings")
                    ? Settings2
                    : LayoutDashboard;
  const renderLink = (n: { to: string; name: string }) => {
    const Icon = iconFor(n.to),
      active =
        navigationIsActive(
          n.to,
          location.pathname,
          location.search,
          location.hash,
        ) ||
        (n.to === "/settings" && location.pathname === "/settings");
    return (
      <Link
        key={n.to}
        to={n.to}
        aria-current={active ? "page" : undefined}
        className={active ? "active" : ""}
        onClick={() => setMobile(false)}
      >
        <Icon size={20} aria-hidden="true" />
        {n.name}
      </Link>
    );
  };
  const quickNav = nav
    .filter((n) =>
      [
        "/dashboard",
        "/work",
        "/inspect/new",
        "/history",
        "/settings/users",
        "/machines",
        "/profile",
      ].includes(n.to),
    )
    .slice(0, 4);
  const inspecting =
    (app.workspace === "operator" || app.workspace === "technician") &&
    /^\/inspect\/(?!new$).+/.test(location.pathname);
  const showQuickNav = Boolean(
    app.workspace && !location.pathname.startsWith("/inspect/"),
  );
  return (
    <div
      className={`app-shell ${showQuickNav ? "has-mobile-nav" : ""}${inspecting ? " inspection-shell" : ""}`}
    >
      <a href="#main-content" className="skip-link">
        ข้ามไปเนื้อหาหลัก
      </a>
      <aside
        ref={sidebar}
        id="workspace-menu"
        className={`sidebar ${mobile ? "open" : ""}`}
        role={mobile ? "dialog" : undefined}
        aria-modal={mobile ? true : undefined}
        aria-label="เมนูพื้นที่ทำงาน"
      >
        <Link
          className="brand"
          to="/dashboard"
          onClick={() => setMobile(false)}
        >
          <span className="brand-mark">
            <Factory size={25} />
          </span>
          <div>
            Factory<span>Check</span>
            <small>หน่วยบรรจุสุรา</small>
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
          <ShieldCheck size={22} />
          <div>
            พื้นที่ทำงาน
            <small>
              {app.workspace
                ? workspaceLabels[app.workspace]
                : "เข้าสู่ระบบเพื่อเริ่มงาน"}
            </small>
          </div>
        </div>
        <nav aria-label="งานตามบทบาท">{nav.map(renderLink)}</nav>
        {!!advanced.length && (
          <details
            className="advanced-nav"
            open={advanced.some((n) => n.to === location.pathname)}
          >
            <summary>เครื่องมือเพิ่มเติม</summary>
            <nav aria-label="เครื่องมือผู้ดูแล">{advanced.map(renderLink)}</nav>
          </details>
        )}
        <div className="sidebar-bottom">
          <p className="workspace-note">บริษัท ธนภักดี จำกัด</p>
        </div>
      </aside>
      {mobile && (
        <div
          className="scrim"
          onClick={() => setMobile(false)}
          aria-hidden="true"
        />
      )}
      <div className="main-shell" inert={mobile}>
        <header className="topbar">
          <div className="breadcrumb">
            <button
              ref={menuButton}
              className="mobile-menu icon-button"
              aria-label="เปิดเมนู"
              aria-expanded={mobile}
              aria-controls="workspace-menu"
              onClick={() => setMobile(true)}
            >
              <Menu />
            </button>
            <span className="breadcrumb-brand">FactoryCheck</span>
            <span className="breadcrumb-brand slash" aria-hidden="true">
              /
            </span>
            <strong>{title}</strong>
          </div>
          <div className="topbar-right">
            {workspaces.length > 1 && (
              <label className="workspace-picker">
                <span>บทบาทที่ใช้งาน</span>
                <select
                  aria-label="สลับบทบาทที่ใช้งาน"
                  disabled={app.unsavedChanges}
                  title={
                    app.unsavedChanges
                      ? "บันทึกแบบร่างก่อนสลับบทบาท"
                      : undefined
                  }
                  value={app.workspace || ""}
                  onChange={(e) => {
                    app.setWorkspace(e.target.value as WorkspaceRole);
                    if (!/^\/(dashboard|work)\/?$/.test(location.pathname))
                      navigate("/dashboard");
                  }}
                >
                  {workspaces.map((r) => (
                    <option key={r} value={r}>
                      {workspaceLabels[r]}
                    </option>
                  ))}
                </select>
                {app.unsavedChanges && (
                  <small className="unsaved-role-note">
                    บันทึกแบบร่างก่อนสลับบทบาท
                  </small>
                )}
              </label>
            )}
            <button
              className="icon-button theme-toggle"
              aria-label={dark ? "เปลี่ยนเป็นโหมดสว่าง" : "เปลี่ยนเป็นโหมดมืด"}
              title={dark ? "โหมดสว่าง" : "โหมดมืด"}
              onClick={() => {
                setThemeChoice(dark ? "light" : "dark");
                setDark(!dark);
              }}
            >
              {dark ? <Sun size={20} /> : <Moon size={20} />}
            </button>
            {app.signedIn ? (
              <>
                <Link to="/profile" className="profile-name">
                  {app.profile?.name || "บัญชีของฉัน"}
                  <small>
                    {app.workspace
                      ? workspaceLabels[app.workspace]
                      : "ตรวจสอบสิทธิ์ใช้งาน"}
                  </small>
                </Link>
                <button
                  className="icon-button"
                  aria-label="ออกจากระบบ"
                  title="ออกจากระบบ"
                  onClick={async () => {
                    if (
                      !app.unsavedChanges ||
                      (await app.confirm({
                        title: "ออกจากระบบหรือไม่?",
                        message: "ยังมีผลตรวจที่ไม่บันทึก หากออกตอนนี้ข้อมูลที่กรอกจะหายไป",
                        confirmLabel: "ออกจากระบบ",
                        danger: true,
                      }))
                    )
                      void app.signOut();
                  }}
                >
                  <LogOut size={20} />
                </button>
              </>
            ) : (
              <button
                className="button"
                onClick={() => void app.signIn().then(() => navigate("/"))}
              >
                <LogIn size={18} />
                เข้าสู่ระบบ Google
              </button>
            )}
          </div>
        </header>
        {!online && (
          <div className="offline-banner" role="status">
            กำลังออฟไลน์ ข้อมูลที่แสดงอาจยังไม่อัปเดต
            กรุณาเชื่อมต่ออินเทอร์เน็ตก่อนบันทึก
          </div>
        )}
        <main id="main-content" ref={main} tabIndex={-1}>
          <Outlet />
        </main>
        <footer className="footer">
          <span>
            <CheckCheck size={15} />
            FactoryCheck · ระบบตรวจเครื่องจักร
          </span>
          <Link to="/profile">บัญชีและการเข้าสู่ระบบ</Link>
        </footer>
        {showQuickNav && (
          <nav className="mobile-bottom-nav" aria-label="เมนูหลักบนมือถือ">
            {quickNav.map(renderLink)}
          </nav>
        )}
      </div>
      {app.message && (
        <div className="toast" role="status">
          {app.message}
          <button
            className="icon-button"
            aria-label="ปิดข้อความ"
            onClick={() => app.notify("")}
          >
            <X size={18} />
          </button>
        </div>
      )}
    </div>
  );
}
