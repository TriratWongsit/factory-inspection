import { frequencyLabels } from "../lib/workflow";
import { useState } from "react";
import { Link } from "react-router-dom";
import {
  ArrowRight,
  Camera,
  Clock3,
  FileInput,
  ListChecks,
  Search,
  Settings2,
} from "lucide-react";
import { useApp, errorText } from "../components/AppContext";
import { Empty, PageHead, RobotDrawing } from "../components/UI";
import { MachinePhotoEditor } from "../components/MachinePhoto";
import { updateMachine, templateVersions } from "../services/repository";
import type { Machine, TemplateVersion } from "../types";
export default function Machines() {
  const app = useApp(),
    [search, setSearch] = useState(""),
    [busy, setBusy] = useState(false),
    [photoMachine, setPhotoMachine] = useState<Machine | null>(null),
    [versions, setVersions] = useState<Record<string, TemplateVersion[]>>({});
  const list = app.machines.filter((m) =>
    (m.name + " " + m.assetCode).toLowerCase().includes(search.toLowerCase()),
  );
  return (
    <>
      <PageHead
        eyebrow="MACHINES & TEMPLATES"
        title="แบบฟอร์มหน่วยบรรจุสุรา"
        description="เลือกเครื่องจักรเพื่อเริ่มการตรวจ หรือดูรายละเอียดแบบฟอร์มที่ใช้งาน"
        action={
          app.workspace === "admin" ? (
            <Link className="button" to="/import">
              <FileInput size={18} />
              เพิ่มเครื่องจักร / นำเข้า Excel
            </Link>
          ) : undefined
        }
      />
      <div className="search-row">
        <div className="search-input">
          <Search size={18} />
          <input
            aria-label="ค้นหาเครื่องจักร"
            placeholder="ค้นหาชื่อเครื่องจักร หรือรหัสทรัพย์สิน…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
        <span>
          {list.length} เครื่อง{!app.cloud ? " · ข้อมูลอ้างอิงจาก Excel" : ""}
        </span>
      </div>
      <div className="machine-grid">
        {list.map((m) => (
          <article className="machine-card" key={m.id}>
            <div className="machine-visual">
              <RobotDrawing />
              <span className={`badge ${m.active ? "completed" : "returned"}`}>
                <i />
                {m.active ? "พร้อมตรวจสอบ" : "ระงับการใช้งาน"}
              </span>
            </div>
            <div className="machine-body">
              <span className="eyebrow">{m.assetCode}</span>
              <h2>{m.name}</h2>
              <p>{m.department}</p>
              <p
                className={
                  m.printStatus === "Ready" ? "print-ready" : "print-pending"
                }
              >
                {m.printStatus === "Ready"
                  ? "พร้อมตรวจและดาวน์โหลด PDF"
                  : "ตรวจได้ · เปิดตัวอย่างเพื่อตรวจรูปแบบเอกสาร"}
              </p>
              <Link
                className="text-link"
                to={`/templates/${encodeURIComponent(m.templateVersionId)}/print`}
              >
                ดูตัวอย่าง / รูปแบบ PDF
              </Link>
              <div className="machine-facts">
                <span>
                  <ListChecks size={16} />
                  แบบฟอร์มมีเวอร์ชัน
                </span>
                <span>
                  <Clock3 size={16} />
                  ดูรอบตรวจในแบบฟอร์ม
                </span>
              </div>
              {app.role === "operator" && (
                <Link
                  className="button primary full"
                  to={`/inspect/new?machine=${encodeURIComponent(m.id)}`}
                  aria-disabled={!m.active}
                  onClick={(e) => {
                    if (!m.active) e.preventDefault();
                  }}
                >
                  เริ่มตรวจ / ตรวจต่อ
                  <ArrowRight size={17} />
                </Link>
              )}
              <button
                className="text-link version-button"
                disabled={busy}
                onClick={async () => {
                  if (versions[m.id]) {
                    setVersions((prev) => {
                      const next = { ...prev };
                      delete next[m.id];
                      return next;
                    });
                    return;
                  }
                  setBusy(true);
                  try {
                    const forms = await templateVersions(m.id);
                    setVersions((prev) => ({ ...prev, [m.id]: forms }));
                  } catch (e) {
                    app.notify(errorText(e));
                  } finally {
                    setBusy(false);
                  }
                }}
              >
                ดูเวอร์ชันและรายการตรวจเช็ค <ListChecks size={15} />
              </button>
              {versions[m.id] && (
                <div className="version-list">
                  {versions[m.id].map((v) => (
                    <Link
                      key={v.id}
                      to={`/templates/${encodeURIComponent(v.id)}`}
                    >
                      <strong>
                        {v.formCode} · v{v.version}
                      </strong>
                      <small>
                        {v.items.length} รายการ · {frequencyLabels[v.frequency]}
                      </small>
                    </Link>
                  ))}
                </div>
              )}
              {app.workspace === "admin" && (
                <div className="machine-admin">
                  <button
                    className="text-link"
                    disabled={busy}
                    onClick={() => setPhotoMachine(m)}
                  >
                    <Camera size={16} /> จัดการรูป
                  </button>
                  <button
                    className="text-link"
                    disabled={busy}
                    onClick={async () => {
                      const name = window.prompt("ชื่อเครื่องจักร", m.name);
                      if (!name) return;
                      const department = window.prompt(
                        "อาคาร / กลุ่มงาน / ส่วน",
                        m.department,
                      );
                      if (department === null) return;
                      setBusy(true);
                      try {
                        await updateMachine(
                          { ...m, name, department },
                          app.profile!,
                        );
                        await app.refresh();
                        app.notify("แก้ไขข้อมูลเครื่องจักรแล้ว");
                      } catch (e) {
                        app.notify(errorText(e));
                      } finally {
                        setBusy(false);
                      }
                    }}
                  >
                    <Settings2 size={15} />
                    แก้ไขข้อมูล
                  </button>
                  <button
                    className="text-link"
                    disabled={busy}
                    onClick={async () => {
                      setBusy(true);
                      try {
                        await updateMachine(
                          { ...m, active: !m.active },
                          app.profile!,
                        );
                        await app.refresh();
                      } catch (e) {
                        app.notify(errorText(e));
                      } finally {
                        setBusy(false);
                      }
                    }}
                  >
                    {m.active ? "ระงับการใช้งาน" : "เปิดใช้งาน"}
                  </button>
                </div>
              )}
            </div>
          </article>
        ))}
      </div>
      {!list.length && (
        <Empty title="ไม่พบเครื่องจักร">
          ลองเปลี่ยนชื่อหรือรหัสเครื่องจักรที่ค้นหา หากยังไม่พบให้ติดต่อผู้ดูแล
        </Empty>
      )}
      {app.workspace === "admin" && photoMachine && (
        <MachinePhotoEditor
          key={photoMachine.id}
          machine={photoMachine}
          onClose={() => setPhotoMachine(null)}
        />
      )}
    </>
  );
}
