import { hasWorkflowRole } from "../lib/access";
import { useEffect, useRef, useState } from "react";
import {
  Check,
  Download,
  FileUp,
  PenLine,
  Save,
  ShieldCheck,
} from "lucide-react";
import { useApp, errorText } from "../components/AppContext";
import { ErrorBox, PageHead } from "../components/UI";
import SignaturePad from "../components/SignaturePad";
import { defaultSignature, saveDefaultSignature } from "../services/signatures";
import { signatureFromFile } from "../lib/signature-image";
import { roleLabels } from "../lib/workflow";
import type { Role, SignatureImage, SignatureVersion } from "../types";
export default function MySignature() {
  const app = useApp(),
    [role, setRole] = useState<Role>(app.role ?? "operator"),
    [mode, setMode] = useState<"draw" | "upload">("draw"),
    [current, setCurrent] = useState<SignatureVersion | null>(null),
    [preview, setPreview] = useState<SignatureImage | null>(null),
    [file, setFile] = useState<File | null>(null),
    [removeWhite, setRemoveWhite] = useState(true),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [saved, setSaved] = useState(""),
    input = useRef<HTMLInputElement>(null),
    generation = useRef(0);
  const canSave = Boolean(
    app.profile?.active && hasWorkflowRole(app.profile, role),
  );
  useEffect(() => {
    let active = true;
    generation.current++;
    setBusy(false);
    setCurrent(null);
    setFile(null);
    if (input.current) input.current.value = "";
    setPreview(null);
    setSaved("");
    setError("");
    if (!app.profile || !hasWorkflowRole(app.profile, role)) return;
    setBusy(true);
    defaultSignature(app.profile.uid, role)
      .then((v) => {
        if (active) setCurrent(v);
      })
      .catch((e) => {
        if (active) setError(errorText(e));
      })
      .finally(() => {
        if (active) setBusy(false);
      });
    return () => {
      active = false;
    };
  }, [app.profile, role]);
  const process = async (f: File, white = removeWhite) => {
    const operation = generation.current;
    setError("");
    setSaved("");
    setBusy(true);
    try {
      const image = await signatureFromFile(f, white);
      if (operation !== generation.current) return;
      setPreview(image);
      setFile(f);
    } catch (e) {
      if (operation === generation.current) {
        setPreview(null);
        setError(errorText(e));
      }
    } finally {
      if (operation === generation.current) setBusy(false);
    }
  };
  return (
    <>
      <PageHead
        eyebrow="PERSONAL SIGNATURE"
        title="ลายเซ็นของฉัน"
        description="สร้างลายเซ็นหลักสำหรับใช้กับเอกสารในหน้าที่ของคุณ เปลี่ยนได้โดยไม่กระทบเอกสารที่ลงนามแล้ว"
      />
      <ErrorBox message={error} />
      <div className="signature-layout">
        <section className="panel signature-editor">
          <div className="panel-heading">
            <div>
              <h2>
                <PenLine size={20} />
                สร้างลายเซ็นหลัก
              </h2>
              <p>PNG โปร่งใส · ไม่เกิน 24 KB · สูงสุด 900 × 300 พิกเซล</p>
            </div>
          </div>
          <div className="signature-editor-body">
            <label>
              ลายเซ็นสำหรับบทบาท
              <select
                disabled={busy}
                value={role}
                onChange={(e) => setRole(e.target.value as Role)}
              >
                {Object.entries(roleLabels).map(([r, label]) => (
                  <option key={r} value={r}>
                    {label}
                    {app.profile && !hasWorkflowRole(app.profile, r as Role)
                      ? " (ยังไม่ได้รับสิทธิ์)"
                      : ""}
                  </option>
                ))}
              </select>
            </label>
            <div
              className="signature-tabs"
              role="tablist"
              aria-label="วิธีสร้างลายเซ็น"
            >
              <button
                role="tab"
                disabled={busy}
                aria-selected={mode === "draw"}
                onClick={() => {
                  setMode("draw");
                  setPreview(null);
                  setSaved("");
                }}
              >
                <PenLine size={17} />
                เซ็นบนหน้าจอ
              </button>
              <button
                role="tab"
                disabled={busy}
                aria-selected={mode === "upload"}
                onClick={() => {
                  setMode("upload");
                  setPreview(null);
                  setSaved("");
                }}
              >
                <FileUp size={17} />
                อัปโหลดรูปภาพ
              </button>
            </div>
            {mode === "draw" ? (
              <SignaturePad
                key={`${app.profile?.uid ?? "preview"}_${role}`}
                onChange={() => {
                  setPreview(null);
                  setSaved("");
                }}
                onPreview={(p) => {
                  setPreview(p);
                  setSaved("");
                  setError("");
                }}
                onError={(e) => setError(errorText(e))}
              />
            ) : (
              <div className="signature-upload">
                <FileUp size={28} />
                <h3>เลือกรูปภาพลายเซ็น</h3>
                <p>
                  PNG, JPG หรือ WebP ไม่เกิน 5 MB
                  ระบบจะตัดพื้นที่ว่างและลดขนาดก่อนบันทึก
                </p>
                <input
                  className="sr-only"
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  ref={input}
                  aria-label="อัปโหลดรูปลายเซ็น"
                  onChange={(e) => {
                    if (e.target.files?.[0]) void process(e.target.files[0]);
                  }}
                />
                <button
                  className="button"
                  disabled={busy}
                  onClick={() => input.current?.click()}
                >
                  เลือกไฟล์ลายเซ็น
                </button>
                <label className="checkbox-label">
                  <input
                    type="checkbox"
                    disabled={busy}
                    checked={removeWhite}
                    onChange={(e) => {
                      setRemoveWhite(e.target.checked);
                      if (file) void process(file, e.target.checked);
                    }}
                  />
                  เปลี่ยนพื้นหลังสีขาวเป็นโปร่งใส
                </label>
              </div>
            )}
            {preview && (
              <div className="signature-preview">
                <h3>ตัวอย่างก่อนบันทึก</h3>
                <div className="signature-image-well">
                  <img src={preview.signatureImage} alt="ตัวอย่างลายเซ็นใหม่" />
                </div>
                <small>
                  {preview.width} × {preview.height} px · ประมาณ{" "}
                  {Math.ceil(
                    ((preview.signatureImage.length - 22) * 0.75) / 1024,
                  )}{" "}
                  KB
                </small>
                <div className="signature-save-actions">
                  <button
                    className="button primary"
                    disabled={busy || !canSave}
                    onClick={async () => {
                      if (!app.profile) return;
                      const operation = generation.current;
                      setBusy(true);
                      setError("");
                      try {
                        await saveDefaultSignature(app.profile, role, preview);
                        const latest = await defaultSignature(
                          app.profile.uid,
                          role,
                        );
                        if (operation !== generation.current) return;
                        setCurrent(latest);
                        setSaved("บันทึกลายเซ็นหลักใน Firestore แล้ว");
                        setPreview(null);
                        app.notify(
                          "บันทึกลายเซ็นหลักแล้ว เอกสารเดิมยังใช้เวอร์ชันเดิม",
                        );
                      } catch (e) {
                        if (operation === generation.current)
                          setError(errorText(e));
                      } finally {
                        if (operation === generation.current) setBusy(false);
                      }
                    }}
                  >
                    <Save size={17} />
                    {busy ? "กำลังบันทึก…" : "ยืนยันตัวตนและบันทึกลายเซ็นหลัก"}
                  </button>
                  <a
                    className="button"
                    href={preview.signatureImage}
                    download="my-signature.png"
                  >
                    <Download size={17} />
                    ดาวน์โหลด PNG
                  </a>
                </div>
              </div>
            )}
            {saved && (
              <p className="success-box" role="status">
                <Check size={18} />
                {saved}
              </p>
            )}
            {!canSave && (
              <p className="muted">
                ต้องยืนยันตัวตนด้วยบัญชีที่มีบทบาทนี้ก่อนบันทึก
                ลายเซ็นในกรอบยังไม่ถูกเก็บบนฐานข้อมูล
              </p>
            )}
          </div>
        </section>
        <aside className="signature-aside">
          <section className="panel">
            <div className="panel-heading">
              <div>
                <h2>ลายเซ็นหลักที่บันทึกไว้</h2>
                <p>{roleLabels[role]}</p>
              </div>
            </div>
            <div className="signature-editor-body">
              {current ? (
                <>
                  <div className="signature-image-well">
                    <img
                      src={current.signatureImage}
                      alt={`ลายเซ็นหลักของ ${current.displayName}`}
                    />
                  </div>
                  <strong>{current.displayName}</strong>
                  <p className="muted">
                    เวอร์ชัน {current.signatureVersion} ·{" "}
                    {current.updatedAt?.toDate().toLocaleString("th-TH")}
                  </p>
                </>
              ) : (
                <div className="signature-placeholder">
                  <PenLine size={30} />
                  <p>
                    {busy ? "กำลังโหลด…" : "ยังไม่มีลายเซ็นหลักสำหรับบทบาทนี้"}
                  </p>
                </div>
              )}
            </div>
          </section>
          <div className="identity-note">
            <ShieldCheck size={22} />
            <p>
              ก่อนบันทึกและใช้ลายเซ็น ต้องยืนยัน Google อีกครั้ง
              สิทธิ์และตัวตนถูกตรวจโดย Firebase Auth และ Firestore Rules
              การเลือกบทบาทหรือรูปภาพลายเซ็นเพียงอย่างเดียวไม่ใช่การยืนยันตัวตน
              และไม่ใช่ลายเซ็นดิจิทัลแบบ PKI
            </p>
          </div>
        </aside>
      </div>
    </>
  );
}
