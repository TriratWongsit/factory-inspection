import { useEffect, useState } from "react";
import {
  Link,
  useNavigate,
  useParams,
  useSearchParams,
} from "react-router-dom";
import { routeDocumentId } from "../lib/route-document-id";
import { useApp, errorText } from "../components/AppContext";
import { PageHead, ErrorBox, Loading } from "../components/UI";
import PrintProfilePreview from "../components/PrintProfilePreview";
import PrintLayoutEditor from "../components/PrintLayoutEditor";
import { template } from "../services/repository";
import {
  loadPrintProfile,
  migratePrintProfile,
  saveDraftPrintProfile,
  forkPrintVersion,
} from "../services/print-profiles";
import type { TemplateVersion } from "../types";
import type { PrintProfile } from "../types/print-profile";
import { originalTemplateBytes } from "../services/template-archives";
import { download } from "../lib/reports";
import { profileLayout } from "../lib/print-profile";
export default function PrintTemplate() {
  const app = useApp(),
    params = useParams(),
    [search] = useSearchParams(),
    id = routeDocumentId(params.id),
    navigate = useNavigate();
  const [form, setForm] = useState<TemplateVersion | null>(null),
    [profile, setProfile] = useState<PrintProfile | null>(null),
    [json, setJson] = useState(""),
    [version, setVersion] = useState(""),
    [error, setError] = useState(""),
    [notice, setNotice] = useState(""),
    [busy, setBusy] = useState(false);
  useEffect(() => {
    let active = true;
    setForm(null);
    setProfile(null);
    setError("");
    if (id)
      void template(id)
        .then(async (t) => {
          const p = await loadPrintProfile(t);
          if (active) {
            setForm(t);
            setProfile(p);
            setJson(p ? JSON.stringify(JSON.parse(p.layoutJson), null, 2) : "");
          }
        })
        .catch((e) => {
          if (active) setError(errorText(e));
        });
    return () => {
      active = false;
    };
  }, [id]);
  const action = async (fn: () => Promise<void>) => {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await fn();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  if (!form) return error ? <ErrorBox message={error} /> : <Loading />;
  return (
    <>
      <Link
        className="back-link"
        to={`/templates/${encodeURIComponent(form.id)}`}
      >
        กลับรายการตรวจเช็ค
      </Link>
      <PageHead
        title="แบบฟอร์มต้นฉบับ / PDF"
        description={`${form.sourceFile} · v${form.version} · ใช้ข้อมูลที่นำเข้าไว้แล้ว`}
      />
      <ErrorBox message={error} />
      <p role="status">{notice}</p>
      {!profile ? (
        <section className="panel user-panel">
          <h2>Print Setup Required</h2>
          <p>
            แบบฟอร์มเดิมยังไม่มีต้นฉบับที่เก็บไว้ครบ
            ผู้ดูแลตรวจข้อมูลเดิมได้จากปุ่มด้านล่าง
            หากต้นฉบับไม่ได้ถูกเก็บไว้ตอนนำเข้า
            ต้องเชื่อมไฟล์เดิมที่มีรหัสตรวจสอบตรงกันก่อน จึงจะส่งออกได้
          </p>
          {app.workspace === "admin" && (
            <button
              className="button primary"
              disabled={busy}
              onClick={() =>
                void action(async () => {
                  const p = await migratePrintProfile(form, app.profile!);
                  setProfile(p);
                  setJson(JSON.stringify(JSON.parse(p.layoutJson), null, 2));
                  await app.refresh();
                })
              }
            >
              เชื่อมรูปแบบจากข้อมูลเดิม
            </button>
          )}
        </section>
      ) : (
        <>
          <PrintProfilePreview profile={profile} template={form} />
          {import.meta.env.MODE === "emulator" &&
            form.audience &&
            profile.status !== "Ready" && (
              <p className="identity-note">
                แบบฟอร์มปี 68 ใช้ตัวพิมพ์ต้นฉบับในหน้ารายงานของแอปทดลอง สำหรับ
                PDF พร้อมผลตรวจและลายเซ็น
              </p>
            )}
          <div className="button-row">
            <Link
              className="button"
              to={
                "/reports?" +
                new URLSearchParams({ machine: form.machineId, form: form.id })
              }
            >
              Preview / Export พร้อมผลตรวจ
            </Link>
            {profileLayout(profile).archive && (
              <button
                className="button"
                disabled={busy}
                onClick={() =>
                  void action(async () => {
                    const bytes = await originalTemplateBytes(profile);
                    if (!bytes) throw Error("ยังไม่มีไฟล์ต้นฉบับที่จัดเก็บ");
                    download(
                      bytes,
                      form.sourceFile,
                      "application/octet-stream",
                    );
                  })
                }
              >
                ดาวน์โหลด Excel ต้นฉบับ
              </button>
            )}
            {app.workspace === "admin" && !search.has("edit") && (
              <Link className="button" to={`?edit=1`}>
                เครื่องมือขั้นสูง: ปรับแบบฟอร์ม
              </Link>
            )}
          </div>
          {app.workspace === "admin" && search.has("edit") && (
            <section className="panel user-panel">
              <h2>
                {profile.status === "Ready"
                  ? "รูปแบบที่ตรวจแล้วถูกล็อก"
                  : "ปรับฉบับรอตรวจรูปแบบ"}
              </h2>
              <p>
                รูปแบบ Ready และ Template Version เดิมแก้ย้อนหลังไม่ได้
                การปรับเอกสารที่พร้อมพิมพ์ต้องสร้างเวอร์ชันใหม่ ไม่เปลี่ยน
                Snapshot หรือ Audit เดิม
              </p>
              {profile.status !== "Ready" && (
                <>
                  <PrintLayoutEditor json={json} onChange={setJson} />
                  <button
                    className="button primary"
                    disabled={busy}
                    onClick={() =>
                      void action(async () => {
                        const updated = {
                          ...profile,
                          layoutJson: JSON.stringify(JSON.parse(json)),
                        };
                        await saveDraftPrintProfile(updated, app.profile!);
                        setProfile(updated);
                        setNotice(
                          "บันทึกและสร้าง Preview ใหม่แล้ว สถานะยังเป็น Print Setup Required จนกว่าจะมี Renderer/Mapping ที่ตรวจครบ",
                        );
                      })
                    }
                  >
                    บันทึกฉบับรอตรวจและดู Preview
                  </button>
                  <p>
                    ตำแหน่งลายเซ็นที่ตรวจพบเป็นเพียงข้อเสนอ
                    ยังไม่ใช้วางภาพจริงใน PDF
                    ต้องตรวจการแบ่งหน้า/กริดวันที่/ลายเซ็นและพัฒนา Print Profile
                    ที่รองรับก่อนประกาศ Ready
                  </p>
                </>
              )}
              <p>
                เวอร์ชันใหม่จะใช้กับการตรวจครั้งถัดไป
                เอกสารเก่ายังคงใช้เวอร์ชันเดิม
              </p>
              <label>
                Template Version ใหม่
                <input
                  maxLength={50}
                  value={version}
                  onChange={(e) => setVersion(e.target.value)}
                  placeholder="เช่น 2"
                />
              </label>
              <button
                className="button"
                disabled={busy || !version.trim()}
                onClick={() =>
                  void action(async () => {
                    const next = await forkPrintVersion(
                      form,
                      version,
                      app.profile!,
                    );
                    await app.refresh();
                    navigate(`/templates/${encodeURIComponent(next)}/print`);
                  })
                }
              >
                สร้างเวอร์ชันปรับรูปแบบจากข้อมูลเดิม
              </button>
              <Link
                className="text-link"
                to={`/templates/${encodeURIComponent(form.id)}/signatures`}
              >
                ตรวจตำแหน่งลายเซ็น
              </Link>
            </section>
          )}
        </>
      )}
    </>
  );
}
