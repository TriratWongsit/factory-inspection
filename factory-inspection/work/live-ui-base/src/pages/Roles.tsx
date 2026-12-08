import {
  ArrowRight,
  ClipboardCheck,
  FileCheck2,
  ScanLine,
  ShieldCheck,
  Sparkles,
} from "lucide-react";
import { Navigate, useNavigate } from "react-router-dom";
import { useApp } from "../components/AppContext";
import { PageHead, RobotDrawing } from "../components/UI";
import { homeFor, isApproved } from "../lib/access";
import { Loading } from "../components/UI";
import type { Role } from "../types";
const roles = [
  {
    id: "operator" as Role,
    n: "01",
    icon: ScanLine,
    title: "เจ้าหน้าที่",
    sub: "ผู้ตรวจเครื่องจักร",
    text: "เริ่มตรวจเช็คเครื่องจักร บันทึกผลและส่งเอกสารให้ผู้รับผิดชอบตรวจสอบ",
    cta: "เริ่มตรวจเครื่องจักร",
    tags: ["ตรวจเช็คประจำวัน", "บันทึกแบบร่าง"],
  },
  {
    id: "reviewer" as Role,
    n: "02",
    icon: ClipboardCheck,
    title: "ผู้รับผิดชอบงาน",
    sub: "ผู้ตรวจสอบเอกสาร",
    text: "ตรวจสอบความครบถ้วน รับรองผลการตรวจ และส่งกลับเอกสารที่ต้องแก้ไข",
    cta: "เข้าสู่หน้าตรวจสอบ",
    tags: ["ตรวจสอบและรับรอง", "ติดตามความผิดปกติ"],
  },
  {
    id: "acknowledger" as Role,
    n: "03",
    icon: FileCheck2,
    title: "ผู้รับผิดชอบงานส่วน",
    sub: "ผู้รับทราบเอกสาร",
    text: "รับทราบผลที่ผ่านการตรวจสอบ พร้อมติดตามภาพรวมสภาพเครื่องจักร",
    cta: "เข้าสู่หน้ารับทราบ",
    tags: ["รับทราบผลการตรวจ", "ดูรายงานภาพรวม"],
  },
];
export default function Roles() {
  const app = useApp(),
    navigate = useNavigate();
  if (app.loading) return <Loading />;
  if (!isApproved(app.profile)) return <Navigate to="/profile" replace />;
  if (app.profile.roles.length <= 1)
    return <Navigate to={homeFor(app.profile)} replace />;
  return (
    <>
      <PageHead
        eyebrow="YOUR WORKSPACE, CONNECTED"
        title="เริ่มต้นวันทำงานอย่างมั่นใจ"
        description="ตรวจเช็คเครื่องจักรอย่างเป็นระบบ ตั้งแต่การตรวจครั้งแรกจนถึงการรับทราบผล"
      />
      <div className="welcome-panel">
        <div className="welcome-copy">
          <span className="pill">
            <span className="online-dot" />
            MACHINE CARE, MADE SIMPLE
          </span>
          <h2>
            ทุกการตรวจเช็ค
            <br />
            คือความพร้อมของวันพรุ่งนี้<span>.</span>
          </h2>
          <p>
            พื้นที่เดียวสำหรับการตรวจเครื่องจักรและจัดการเอกสาร
            <br />
            ครบทุกขั้นตอน ชัดเจน และตรวจสอบย้อนหลังได้
          </p>
          <div className="welcome-features">
            <span>
              <ShieldCheck size={16} />
              กำหนดสิทธิ์ตามหน้าที่
            </span>
            <span>
              <FileCheck2 size={16} />
              เอกสารจากแบบฟอร์มจริง
            </span>
          </div>
        </div>
        <div className="welcome-art">
          <span className="art-grid" />
          <RobotDrawing />
          <div className="art-label">
            <span className="online-dot" />
            ออกแบบเพื่อหน้างานจริง
          </div>
        </div>
      </div>
      <div className="section-title">
        <div>
          <span className="eyebrow">CHOOSE YOUR ROLE</span>
          <h2>วันนี้คุณเข้ามาในบทบาทไหน?</h2>
          <p>เลือกพื้นที่ทำงานที่เหมาะกับหน้าที่ของคุณ</p>
        </div>
        <span className="subtle-tag">3 บทบาท · 1 กระบวนการ</span>
      </div>
      <div className="role-grid">
        {roles
          .filter((r) => app.profile?.roles.includes(r.id))
          .map((r) => (
            <button
              key={r.id}
              className={`role-card ${r.id}`}
              onClick={() => {
                app.setRole(r.id);
                navigate("/dashboard");
              }}
            >
              <div className="role-top">
                <span className="role-icon">
                  <r.icon size={26} strokeWidth={1.7} />
                </span>
                <span className="role-number">{r.n}</span>
              </div>
              <h3>{r.title}</h3>
              <span className="role-sub">{r.sub}</span>
              <p>{r.text}</p>
              <div className="role-tags">
                {r.tags.map((t) => (
                  <span key={t}>{t}</span>
                ))}
              </div>
              <div className="role-cta">
                {r.cta}
                <ArrowRight size={19} />
              </div>
            </button>
          ))}
      </div>
      <div className="identity-note">
        <ShieldCheck size={20} />
        <p>
          <strong>เลือกบทบาทเพื่อเข้าพื้นที่ทำงาน</strong> ก่อนบันทึก ตรวจสอบ
          หรือรับทราบเอกสาร ต้องยืนยันด้วยบัญชีที่โรงงานกำหนดสิทธิ์ไว้
        </p>
      </div>
      <div className="flow-strip">
        <span>
          <Sparkles size={16} />
          กระบวนการที่ติดตามได้
        </span>
        <div>
          <b>บันทึกแบบร่าง</b>
          <ArrowRight />
          <b>ส่งตรวจสอบ</b>
          <ArrowRight />
          <b>รับรองผล</b>
          <ArrowRight />
          <b>รับทราบ</b>
          <ArrowRight />
          <b>เสร็จสมบูรณ์</b>
        </div>
      </div>
    </>
  );
}
