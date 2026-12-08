import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useApp, errorText } from "../components/AppContext";
import { chooseAuthPersistence, personalDevice } from "../lib/firebase";
import { isApproved } from "../lib/access";
import { workspaceLabels } from "../lib/access";
import { PageHead, ErrorBox } from "../components/UI";
export default function Profile() {
  const navigate = useNavigate();
  const app = useApp(),
    [remember, setRemember] = useState(personalDevice),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const p = app.profile;
  return (
    <>
      <PageHead
        title="บัญชีของฉัน"
        description="สิทธิ์การใช้งานกำหนดโดยผู้ดูแลโรงงาน"
      />
      <section className="card user-panel">
        <h2>{p?.name || "ลงชื่อด้วยบัญชี Google"}</h2>
        {p && (
          <>
            <details>
              <summary>รหัสบัญชีสำหรับแจ้งผู้ดูแล</summary>
              <p className="uid-text">{p.uid}</p>
            </details>
            <p>อีเมล: {p.email || "บัญชีเดิม — ผู้ดูแลเพิ่มอีเมลได้"}</p>
            <p>
              สถานะ:{" "}
              {isApproved(p)
                ? "อนุมัติแล้ว"
                : p.approvalStatus === "pending"
                  ? "รอผู้ดูแลอนุมัติ"
                  : "ถูกระงับ / ไม่อนุมัติ"}
            </p>
            <p>
              บทบาท:{" "}
              {p.roles.map((r) => workspaceLabels[r]).join(", ") ||
                "ยังไม่มีบทบาท"}
              {p.admin ? " · ผู้ดูแลระบบ" : ""}
            </p>
            <p>แผนก: {p.department || "ยังไม่ได้กำหนด"}</p>
          </>
        )}
        <label className="session-choice">
          <input
            type="checkbox"
            checked={remember}
            disabled={busy}
            onChange={(e) => {
              const value = e.target.checked;
              setBusy(true);
              setError("");
              void chooseAuthPersistence(value)
                .then(() => setRemember(value))
                .catch((e) => setError(errorText(e)))
                .finally(() => setBusy(false));
            }}
          />
          อุปกรณ์ส่วนตัว — จดจำการเข้าสู่ระบบหลังปิดเบราว์เซอร์
        </label>
        <p>
          อุปกรณ์ใช้ร่วมกัน: ไม่เลือกตัวเลือกนี้ สถานะอยู่ในแท็บและคงอยู่เมื่อ
          เปิดหน้าใหม่ ให้ออกจากระบบเมื่อเปลี่ยนคน
        </p>
        <p>
          <a
            className="text-link"
            href="/manuals/AUTH_RBAC.md"
            target="_blank"
            rel="noreferrer"
          >
            คู่มือบัญชี บทบาท และการเข้าสู่ระบบ
          </a>
        </p>
        <ErrorBox message={error} />
        {!app.signedIn ? (
          <button
            className="button primary"
            disabled={busy}
            onClick={() => void app.signIn().then(() => navigate("/"))}
          >
            เข้าสู่ระบบ Google
          </button>
        ) : (
          <button className="button" onClick={() => void app.signOut()}>
            ออกจากระบบ
          </button>
        )}
        {isApproved(p) && (
          <Link className="button primary" to="/dashboard">
            ไปหน้างานของฉัน
          </Link>
        )}
        {p?.approvalStatus === "pending" && (
          <p role="status">
            ลงทะเบียนแล้ว ผู้ดูแลต้องอนุมัติก่อนเข้าถึงข้อมูลเครื่องจักร
            ไม่ต้องสมัครซ้ำ
          </p>
        )}
      </section>
    </>
  );
}
