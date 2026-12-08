import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { routeDocumentId } from "../lib/route-document-id";
import { ArrowLeft, Eye, Save, ShieldCheck } from "lucide-react";
import { useApp, errorText } from "../components/AppContext";
import { PageHead, ErrorBox, Loading } from "../components/UI";
import PdfPreview from "../components/PdfPreview";
import { template } from "../services/repository";
import {
  loadSignatureMapping,
  saveSignatureMapping,
} from "../services/signatures";
import {
  dailySignatureBox,
  signatureRoles,
  validateSignatureMapping,
} from "../lib/signature-mapping";
import type { TemplateVersion } from "../types";
import { loadPrintProfile } from "../services/print-profiles";
import { printProfilePreview } from "../lib/print-preview";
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
        if (!app.cloud) throw new Error("กรุณายืนยันตัวตนก่อนเปิดแบบฟอร์มนี้");
        const t = await template(id);
        const mapping = await loadSignatureMapping(t);
        if (active) {
          setForm(t);
          setJson(mapping ? JSON.stringify(mapping, null, 2) : "");
          setLocked(Boolean(mapping));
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
              SHA-256 ต้นฉบับ {form.sourceHash.slice(0, 16)}… ·
              พิกัดวัดจากมุมซ้ายบนของ PDF
            </p>
          </div>
        </div>
        <div className="signature-editor-body">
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
                  const profile = await loadPrintProfile(form);
                  if (!profile || profile.renderer !== "source-sheet")
                    throw Error("ยังไม่มี PDF จากต้นฉบับของแบบฟอร์มนี้");
                  const { PDFDocument, rgb } = await import("pdf-lib");
                  const pdf = await PDFDocument.load(
                    await printProfilePreview(profile, form),
                  );
                  for (const p of m.pages) {
                    const page = pdf.getPage(p.pageIndex);
                    const { width, height } = page.getSize();
                    if (
                      Math.abs(width - m.pageWidth) > 0.1 ||
                      Math.abs(height - m.pageHeight) > 0.1
                    )
                      throw Error("ขนาดหน้าของ Mapping ไม่ตรงกับต้นฉบับ");
                    for (const role of signatureRoles) {
                      const boxes = [
                        p.roles[role].summary,
                        ...(role === "acknowledger"
                          ? []
                          : [1, 15, 31].map((day) =>
                              dailySignatureBox(m, p.pageIndex, role, day),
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
