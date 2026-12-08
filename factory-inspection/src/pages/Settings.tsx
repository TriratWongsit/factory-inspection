import { useState } from "react";
import { Link } from "react-router-dom";
import {
  BookOpen,
  Database,
  Download,
  ExternalLink,
  FileCheck,
  HardDriveDownload,
  ShieldCheck,
  Upload,
} from "lucide-react";
import {
  collection,
  documentId,
  getDocs,
  limit,
  orderBy,
  query,
  startAfter,
  Timestamp,
  type QueryDocumentSnapshot,
} from "firebase/firestore";
import { useApp, errorText } from "../components/AppContext";
import { ErrorBox, PageHead } from "../components/UI";
import { configured, database } from "../lib/firebase";
import { download } from "../lib/reports";
import {
  validateBackup,
  collectionNames,
  serializeValue,
} from "../../scripts/backup-format.mjs";
import NotificationSettings from "../components/NotificationSettings";
export default function Settings() {
  const app = useApp(),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [validation, setValidation] = useState("");
  return (
    <>
      <PageHead
        eyebrow="SYSTEM & MAINTENANCE"
        title="ตั้งค่าและดูแลระบบ"
        description="ข้อมูลการเชื่อมต่อ ความปลอดภัย และเครื่องมือสำหรับส่งต่อให้ผู้ดูแลของโรงงาน"
      />
      <ErrorBox message={error} />
      {Boolean(app.profile?.roles.length) && (
        <Link className="panel my-signature-card" to="/signature">
          <ShieldCheck size={26} />
          <div>
            <h2>ลายเซ็นของฉัน</h2>
            <p>
              เซ็นบนหน้าจอหรืออัปโหลดภาพ จัดเก็บแยกตามบทบาท และใช้ Snapshot
              กับเอกสารที่ลงนามแล้ว
            </p>
          </div>
          <span>จัดการลายเซ็น →</span>
        </Link>
      )}
      <NotificationSettings />
      <div className="settings-grid">
        <section className="panel">
          <div className="panel-heading">
            <div>
              <h2>
                <Database size={20} /> การเชื่อมต่อ Firebase
              </h2>
              <p>Cloud Firestore · Spark Plan</p>
            </div>
            <span className={`badge ${app.cloud ? "completed" : "returned"}`}>
              <i />
              {app.cloud ? "เชื่อมต่อแล้ว" : "รอตั้งค่า"}
            </span>
          </div>
          <div className="settings-body">
            <dl>
              <div>
                <dt>Project ID</dt>
                <dd>
                  {import.meta.env.VITE_FIREBASE_PROJECT_ID || "ยังไม่ได้ระบุ"}
                </dd>
              </div>
              <div>
                <dt>Configuration</dt>
                <dd>
                  {configured ? "พบค่าการเชื่อมต่อ" : "ยังไม่พบไฟล์ .env.local"}
                </dd>
              </div>
              <div>
                <dt>การยืนยันตัวตน</dt>
                <dd>{app.profile?.name || "ยังไม่ได้ยืนยันตัวตน"}</dd>
              </div>
              <div>
                <dt>สิทธิ์ดูแลข้อมูลหลัก</dt>
                <dd>
                  {app.profile?.admin ? "ผู้ดูแลระบบ" : "ไม่ได้รับสิทธิ์"}
                </dd>
              </div>
            </dl>
            <p>
              ใส่ค่า 4 รายการจาก Firebase Console ใน <code>.env.local</code> ตาม{" "}
              <code>.env.example</code> แล้ว Build ใหม่ ไม่ใช้ Private Key
              ในหน้าเว็บ
            </p>
            <button
              className="button primary"
              onClick={() => void app.signIn()}
            >
              <ShieldCheck size={17} />
              ยืนยันตัวตน Google
            </button>
            <a
              className="text-link"
              target="_blank"
              rel="noreferrer"
              href="https://console.firebase.google.com/"
            >
              เปิด Firebase Console
              <ExternalLink size={14} />
            </a>
          </div>
        </section>
        <section className="panel">
          <div className="panel-heading">
            <div>
              <h2 id="backup">
                <HardDriveDownload size={20} /> สำรองข้อมูลและกู้คืน
              </h2>
              <p>JSON สำรองจริง · ตรวจโครงสร้างก่อน Restore</p>
            </div>
          </div>
          <div className="settings-body">
            <p>
              สำรองทุก Collection แบบแบ่งหน้า รวม Template, ผลตรวจ, บัญชีสิทธิ์
              และ Audit Log ผู้ดูแลต้องเก็บไฟล์ในพื้นที่ปลอดภัยของโรงงาน
            </p>
            <button
              className="button primary"
              disabled={busy || !app.profile?.admin}
              onClick={async () => {
                setBusy(true);
                setError("");
                try {
                  const db = database(),
                    collections: Record<string, unknown[]> = {};
                  for (const name of collectionNames) {
                    let cursor: QueryDocumentSnapshot | undefined;
                    const rows: unknown[] = [];
                    while (true) {
                      const q = query(
                          collection(db, name),
                          orderBy(documentId()),
                          ...(cursor ? [startAfter(cursor)] : []),
                          limit(100),
                        ),
                        s = await getDocs(q);
                      rows.push(
                        ...s.docs.map((d) => ({
                          id: d.id,
                          data: serializeValue(
                            d.data(),
                            (v: unknown) => v instanceof Timestamp,
                          ),
                        })),
                      );
                      if (s.size < 100) break;
                      cursor = s.docs.at(-1);
                    }
                    collections[name] = rows;
                  }
                  const data = {
                    format: "factorycheck-backup",
                    version: 3,
                    projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID,
                    exportedAt: new Date().toISOString(),
                    collections,
                  };
                  validateBackup(data);
                  download(
                    JSON.stringify(data, null, 2),
                    `factorycheck-backup-${new Date().toISOString().slice(0, 10)}.json`,
                    "application/json",
                  );
                  app.notify("สำรองข้อมูลแล้ว โปรดตรวจจำนวนเอกสารก่อนจัดเก็บ");
                } catch (e) {
                  setError(errorText(e));
                } finally {
                  setBusy(false);
                }
              }}
            >
              <Download size={17} />
              {busy ? "กำลังอ่านข้อมูล…" : "ดาวน์โหลด Backup JSON"}
            </button>
            <label className="button file-button">
              <Upload size={17} />
              ตรวจสอบไฟล์ Restore
              <input
                type="file"
                accept=".json"
                onChange={async (e) => {
                  setValidation("");
                  setError("");
                  try {
                    const f = e.target.files?.[0];
                    if (!f) return;
                    if (f.size > 100 * 1024 * 1024)
                      throw new Error("ไฟล์เกิน 100 MB โปรดใช้ CLI");
                    const b = validateBackup(JSON.parse(await f.text()));
                    setValidation(
                      `โครงสร้างถูกต้อง · ${Object.values(b.collections).reduce((n, rows) => n + rows.length, 0)} เอกสาร · Project ${b.projectId} ใช้คำสั่ง Restore ในคู่มือเพื่อกู้คืนลงโปรเจกต์แยก`,
                    );
                  } catch (e) {
                    setError(errorText(e));
                  }
                }}
              />
            </label>
            {validation && (
              <div className="success-box">
                <FileCheck size={20} />
                {validation}
              </div>
            )}
            <small>
              การกู้คืนจริงใช้ CLI พร้อมสิทธิ์ผู้ดูแล
              ไม่อนุญาตให้หน้าเว็บเขียนทับเอกสารที่รับรองแล้ว
              การสำรองผ่านเว็บไม่ใช่ Snapshot แบบ Atomic
              ควรหยุดบันทึกงานระหว่างสำรอง
            </small>
          </div>
        </section>
      </div>
      <section className="panel">
        <div className="panel-heading">
          <div>
            <h2>
              <BookOpen size={20} /> คู่มือสำหรับโรงงาน
            </h2>
            <p>เอกสารใน Source Code ที่ส่งมอบพร้อมระบบ</p>
          </div>
        </div>
        <div className="manual-grid">
          {[
            ["SETUP.md", "เริ่มติดตั้งและตั้งค่า Firebase"],
            ["AUTH_RBAC.md", "บัญชี บทบาท และจัดการผู้ใช้งาน"],
            ["UNIFIED_IMPORT.md", "นำเข้าเครื่องและรูปแบบพิมพ์ครั้งเดียว"],
            [
              "DUPLICATE_INSPECTION_PREVENTION.md",
              "ป้องกันตรวจซ้ำและตรวจหลังซ่อม",
            ],
            ["EMAIL_NOTIFICATIONS.md", "อีเมลแจ้งเตือน Gmail และ Apps Script"],
            ["EMAIL_RECIPIENTS.md", "ผู้รับตามบัญชี Google และบทบาท"],
            ["USER_MANUAL.md", "ตรวจ ส่งตรวจสอบ และรับทราบ"],
            ["SIGNATURE_MANAGEMENT.md", "ลายเซ็นหลักและตำแหน่งในเอกสาร"],
            ["PDF_TYPOGRAPHY.md", "Angsana New และการพิมพ์ F14 ขนาดจริง"],
            ["DEPLOYMENT.md", "Deploy บน Firebase Hosting"],
            ["BACKUP_RESTORE.md", "สำรองข้อมูลและทดสอบกู้คืน"],
            ["MAINTENANCE.md", "โควตาและการดูแลระยะยาว"],
            ["DATABASE_SCHEMA.md", "โครงสร้างข้อมูลและสิทธิ์"],
          ].map(([name, text]) => (
            <a
              key={name}
              href={`/manuals/${name}`}
              target="_blank"
              rel="noreferrer"
            >
              <BookOpen size={20} />
              <div>
                <strong>{text}</strong>
                <small>{name}</small>
              </div>
              <ExternalLink size={15} />
            </a>
          ))}
        </div>
      </section>
      <div className="identity-note">
        <ShieldCheck size={22} />
        <p>
          บทบาทที่เลือกบนหน้าจอไม่ใช่สิทธิ์จริง สิทธิ์ถูกตรวจจาก{" "}
          <code>users/{"{uid}"}</code> โดย Firestore Security Rules
          บัญชีผู้ดูแลและโครงการ Firebase ต้องอยู่ภายใต้การควบคุมของโรงงาน
        </p>
      </div>
    </>
  );
}
