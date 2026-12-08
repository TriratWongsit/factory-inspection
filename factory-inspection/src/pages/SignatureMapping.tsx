import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { routeDocumentId } from "../lib/route-document-id";
import { ArrowLeft, Eye, Save, ShieldCheck } from "lucide-react";
import { useApp, errorText, referenceTemplate } from "../components/AppContext";
import { PageHead, ErrorBox, Loading } from "../components/UI";
import PdfPreview from "../components/PdfPreview";
import { template } from "../services/repository";
import {
  loadSignatureMapping,
  saveSignatureMapping,
} from "../services/signatures";
import {
  referenceSignatureMapping,
  signatureRoles,
  validateSignatureMapping,
} from "../lib/signature-mapping";
import type { TemplateVersion } from "../types";
import { assertPdfPrintProfile, PDF_TEMPLATE_URL } from "../lib/pdf-typography";
import { signaturePaperRect } from "../lib/pdf-paper";
export default function SignatureMapping() {
  const app = useApp(),
    params = useParams(),
    id = routeDocumentId(params.id),
    [form, setForm] = useState<TemplateVersion | null>(null),
    [json, setJson] = useState(""),
    [locked, setLocked] = useState(false),
    [confirmed, setConfirmed] = useState(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [url, setUrl] = useState("");
  useEffect(() => {
    let active = true;
    const load = async () => {
      try {
        if (!id) return;
        if (!app.cloud && id !== referenceTemplate.id)
          throw new Error("กรุณายืนยันตัวตนก่อนเปิดแบบฟอร์มนี้");
        const t = app.cloud ? await template(id) : referenceTemplate,
          m = app.cloud ? await loadSignatureMapping(t) : null;
        let value = m;
        if (!value) {
          try {
            value = referenceSignatureMapping(t);
          } catch {
            /* New layouts require explicit measured mapping. */
          }
        }
        if (active) {
          setForm(t);
          setJson(value ? JSON.stringify(value, null, 2) : "");
          setLocked(Boolean(m));
        }
      } catch (e) {
        if (active) setError(errorText(e));
      }
    };
    void load();
    return () => {
      active = false;
    };
  }, [app.cloud, id]);
  useEffect(
    () => () => {
      if (url) URL.revokeObjectURL(url);
    },
    [url],
  );
  if (!form) return error ? <ErrorBox message={error} /> : <Loading />;
  return (
    <>
      <Link
        className="back-link"
        to={`/templates/${encodeURIComponent(form.id)}`}
      >
        <ArrowLeft size={16} />
        เวอร์ชันแบบฟอร์ม
      </Link>
      <PageHead
        eyebrow="SIGNATURE PLACEMENT"
        title="ตำแหน่งลายเซ็นของแบบฟอร์ม"
        description={`${form.formCode} · เวอร์ชัน ${form.version} · ${form.sheetName}`}
      />
      <ErrorBox message={error} />
      <div className="identity-note">
        <ShieldCheck size={22} />
        <p>
          {locked
            ? "Mapping นี้ล็อกแล้วเพื่อรักษาตำแหน่งของเอกสารเดิม หากต้องเปลี่ยนให้สร้าง Template Version ใหม่"
            : "ตรวจพิกัดกับต้นฉบับและ Print Preview ก่อนยืนยัน Mapping จะเก็บแบบถาวรสำหรับเวอร์ชันนี้"}
        </p>
      </div>
      <section className="panel">
        <div className="panel-heading">
          <div>
            <h2>Signature Mapping</h2>
            <p>
              SHA-256 ต้นฉบับ: {form.sourceHash.slice(0, 16)}… · พิกัดอ้างอิง
              1008×612 pt จากมุมซ้ายบน ระบบจัดวางใน F14
              ตามแถวและคอลัมน์วันที่ของ Excel
            </p>
          </div>
        </div>
        <div className="signature-editor-body">
          <p className="mapping-evidence">
            Robot ต้นฉบับ: แถว 20/21/22 และ 41/42/43 =
            เจ้าหน้าที่/ผู้ตรวจสอบ/ผู้รับทราบ, คอลัมน์ G–AK = วันที่ 1–31; D
            เป็นข้อความชื่อบทบาท แถว 23 เป็นหัวข้อความผิดปกติ และแถว 33
            เป็นหัววันที่ ไม่ใช่ช่องเซ็น
          </p>
          <label>
            Mapping JSON (กรอบ summary ต้องอยู่ในพื้นที่ว่าง ไม่ทับข้อความ)
            <textarea
              className="mapping-json"
              spellCheck={false}
              value={json}
              readOnly={locked || !app.profile?.admin}
              onChange={(e) => {
                setJson(e.target.value);
                setConfirmed(false);
                setUrl("");
              }}
            />
          </label>
          <div className="signature-save-actions">
            <button
              className="button"
              disabled={busy || !json}
              onClick={async () => {
                setBusy(true);
                setError("");
                try {
                  const m = validateSignatureMapping(JSON.parse(json), form);
                  if (m.pageWidth !== 1008 || m.pageHeight !== 612)
                    throw new Error(
                      "Mapping ของ Robot ต้องเป็น reference space 1008×612 pt ก่อนจัดวางใน F14",
                    );
                  if (form.printProfile !== "robot-ma07")
                    throw new Error(
                      "ต้องเตรียม PDF Print Profile ของต้นฉบับนี้ก่อนตรวจตำแหน่ง ไม่ใช้พื้นหลัง Robot แทนเครื่องอื่น",
                    );
                  const { PDFDocument, rgb } = await import("pdf-lib"),
                    response = await fetch(PDF_TEMPLATE_URL);
                  if (!response.ok) throw new Error("โหลดพื้นหลังไม่สำเร็จ");
                  const bytes = new Uint8Array(await response.arrayBuffer());
                  await assertPdfPrintProfile(bytes, form);
                  const pdf = await PDFDocument.load(bytes);
                  for (const p of m.pages) {
                    const page = pdf.getPage(p.pageIndex),
                      height = page.getHeight();
                    for (const role of signatureRoles) {
                      const boxes = [
                        signaturePaperRect(m, p.pageIndex, role),
                        ...(role === "acknowledger"
                          ? []
                          : [1, 15, 31].map((day) =>
                              signaturePaperRect(m, p.pageIndex, role, day),
                            )),
                      ];
                      for (const b of boxes)
                        page.drawRectangle({
                          x: b.x,
                          y: height - b.y - b.height,
                          width: b.width,
                          height: b.height,
                          borderColor: rgb(0.1, 0.55, 0.35),
                          borderWidth: 0.8,
                          color: rgb(0.6, 0.9, 0.7),
                          opacity: 0.25,
                        });
                    }
                  }
                  setUrl(
                    URL.createObjectURL(
                      new Blob([(await pdf.save()) as BlobPart], {
                        type: "application/pdf",
                      }),
                    ),
                  );
                } catch (e) {
                  setError(errorText(e));
                } finally {
                  setBusy(false);
                }
              }}
            >
              <Eye size={17} />
              ตรวจตำแหน่งบน PDF
            </button>
          </div>
          {!locked && (
            <>
              <label className="checkbox-label">
                <input
                  type="checkbox"
                  checked={confirmed}
                  disabled={!url}
                  onChange={(e) => setConfirmed(e.target.checked)}
                />
                ตรวจกรอบ วันที่ บทบาท และการแบ่งหน้ากับไฟล์ต้นฉบับแล้ว
              </label>
              <button
                className="button primary"
                disabled={busy || !app.profile?.admin || !confirmed}
                onClick={async () => {
                  if (!app.profile) return;
                  setBusy(true);
                  try {
                    await saveSignatureMapping(
                      validateSignatureMapping(JSON.parse(json), form),
                      form,
                      app.profile,
                    );
                    setLocked(true);
                    app.notify("บันทึก Signature Mapping ถาวรแล้ว");
                  } catch (e) {
                    setError(errorText(e));
                  } finally {
                    setBusy(false);
                  }
                }}
              >
                <Save size={17} />
                ยืนยันและล็อก Mapping
              </button>
            </>
          )}
        </div>
      </section>
      {url && (
        <section className="panel">
          <PdfPreview url={url} />
        </section>
      )}
    </>
  );
}
