import { useEffect, useState } from "react";
import { Download, Eye, FileSpreadsheet, Printer, Search } from "lucide-react";
import { useApp, errorText, referenceTemplate } from "../components/AppContext";
import { Empty, ErrorBox, PageHead } from "../components/UI";
import { inspectionPage, template } from "../services/repository";
import { localDate, statusLabels } from "../lib/workflow";
import { download, exportExcel, monthlyPdf } from "../lib/reports";
import {
  pdfTypographyStatus,
  PDF_FONT_SETUP_MESSAGE,
  PDF_TEMPLATE_URL,
} from "../lib/pdf-typography";
import type { Inspection, TemplateVersion } from "../types";
import PdfPreview from "../components/PdfPreview";
import { loadSignatureMapping, reportSignatures } from "../services/signatures";
import { loadPrintProfile } from "../services/print-profiles";
import { originalExcel, sourceFormPdf } from "../lib/original-form";
import { originalTemplateBytes } from "../services/template-archives";
import { profileLayout } from "../lib/print-profile";
import { matchesRobot } from "../lib/print-profile";
import { useSearchParams } from "react-router-dom";
export default function Reports() {
  const app = useApp(),
    [search] = useSearchParams(),
    [machineId, setMachineId] = useState(
      search.get("machine") || app.machines[0]?.id || "",
    ),
    [month, setMonth] = useState(localDate().slice(0, 7)),
    [rows, setRows] = useState<Inspection[]>([]),
    [selected, setSelected] = useState(""),
    [version, setVersion] = useState(""),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [url, setUrl] = useState(""),
    [loaded, setLoaded] = useState(false);
  useEffect(
    () => () => {
      if (url) URL.revokeObjectURL(url);
    },
    [url],
  );
  const machine = app.machines.find((m) => m.id === machineId),
    versions = [...new Set(rows.map((d) => d.templateVersionId))],
    filtered = rows.filter(
      (d) =>
        (selected ? d.id === selected : d.inspectionKind !== "reinspection") &&
        (!version || d.templateVersionId === version),
    );
  const clear = () => {
    setLoaded(false);
    setRows([]);
    setSelected("");
    setVersion("");
    setUrl("");
    setError("");
  };
  const getTemplate = async (): Promise<TemplateVersion> => {
    if (!machine) throw new Error("กรุณาเลือกเครื่องจักร");
    const ids = [...new Set(filtered.map((d) => d.templateVersionId))];
    if (ids.length > 1)
      throw new Error("พบหลายเวอร์ชัน กรุณาเลือกเวอร์ชันก่อนส่งออก");
    return app.cloud
      ? template(ids[0] ?? machine.templateVersionId)
      : referenceTemplate;
  };
  const create = async (excel = false) => {
    setError("");
    setBusy(true);
    if (!excel) setUrl("");
    try {
      if (app.cloud && !loaded) throw new Error("กรุณาโหลดผลตรวจก่อนส่งออก");
      let t = await getTemplate();
      const print = await loadPrintProfile(t);
      const byInspection = await reportSignatures(filtered);
      if (print && print.renderer === "source-sheet") {
        const context = {
          profile: print,
          byInspection,
          originalBytes:
            excel && Boolean(profileLayout(print).archive)
              ? await originalTemplateBytes(print)
              : undefined,
        };
        if (excel)
          download(
            await originalExcel(filtered, t, month, context),
            `inspection-${machineId}-${month}.xlsx`,
            "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
          );
        else {
          const bytes = await sourceFormPdf(filtered, t, month, context);
          setUrl(
            URL.createObjectURL(
              new Blob([bytes as BlobPart], { type: "application/pdf" }),
            ),
          );
        }
        return;
      }
      if (!excel) {
        if ((print && print.status !== "Ready") || !matchesRobot(t, machine))
          throw Error(
            "ต้นฉบับฉบับนี้ยังแปลงไม่ครบ กรุณาตรวจข้อความข้อจำกัดเฉพาะแบบฟอร์ม ไม่ต้องอัปโหลดซ้ำ",
          );
        t = { ...t, printProfile: "robot-ma07" };
      }
      let signatures;
      if (filtered.some((d) => Object.keys(d.signatureRefs || {}).length)) {
        const mapping = await loadSignatureMapping(t);
        if (!mapping)
          throw Error("ไม่พบ Signature Mapping ของ Template Version นี้");
        signatures = { mapping, byInspection };
      }
      if (excel) {
        const data = await exportExcel(
          filtered,
          t,
          month,
          signatures,
          undefined,
          print
            ? {
                profile: print,
                byInspection,
                originalBytes: await originalTemplateBytes(print),
              }
            : undefined,
        );
        download(
          data,
          `inspection-${machineId}-${month}.xlsx`,
          "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        );
        app.notify("ส่งออก Excel แล้ว • โปรดตรวจรูปแบบก่อนพิมพ์");
      } else {
        const response = await fetch(PDF_TEMPLATE_URL);
        if (!response.ok) throw new Error("ไม่พบพื้นหลัง PDF");
        const data = await monthlyPdf(
          new Uint8Array(await response.arrayBuffer()),
          filtered,
          t,
          month,
          signatures,
          { includeDetails: false, sourceProfile: print || undefined },
        );
        const next = URL.createObjectURL(
          new Blob([data as BlobPart], { type: "application/pdf" }),
        );
        setUrl(next);
      }
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <PageHead
        eyebrow="REPORTS & EXPORT"
        title="รายงานและส่งออกเอกสาร"
        description="เติมผลตรวจกลับลงแบบฟอร์มรายเดือน พร้อมประวัติการตรวจสอบและรับทราบ"
      />
      <ErrorBox message={error} />
      {!pdfTypographyStatus() && (
        <div className="identity-note">
          <Printer size={21} />
          <p>
            {PDF_FONT_SETUP_MESSAGE}{" "}
            <strong>Header ≈9.594 pt / Records ≈8.275 pt</strong> · การส่งออก
            Excel ยังใช้งานได้
          </p>
        </div>
      )}
      <section className="panel report-options">
        <div className="panel-heading">
          <div>
            <h2>เลือกรายงานที่ต้องการ</h2>
            <p>ส่งออกแยกตามเครื่องจักร เดือน และเวอร์ชันแบบฟอร์ม</p>
          </div>
          <FileSpreadsheet size={22} />
        </div>
        <div className="form-grid">
          <label>
            เครื่องจักร
            <select
              value={machineId}
              disabled={busy}
              onChange={(e) => {
                setMachineId(e.target.value);
                clear();
              }}
            >
              <option value="" disabled>
                เลือกเครื่องจักร
              </option>
              {app.machines.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name} · {m.assetCode}
                </option>
              ))}
            </select>
          </label>
          <label>
            เดือนและปี
            <input
              type="month"
              value={month}
              disabled={busy}
              onChange={(e) => {
                setMonth(e.target.value);
                clear();
              }}
            />
          </label>
        </div>
        <div className="report-load">
          <button
            className="button"
            disabled={busy || !app.cloud || !machineId || !month}
            onClick={async () => {
              if (!app.profile) return;
              setBusy(true);
              setError("");
              try {
                let cursor:
                  | Awaited<ReturnType<typeof inspectionPage>>["cursor"]
                  | undefined = undefined;
                let data: Inspection[] = [];
                let hasMore = true;
                while (hasMore) {
                  const r = await inspectionPage(
                    app.profile,
                    app.profile.admin ? "reviewer" : (app.role ?? "operator"),
                    month + "-01",
                    month + "-31",
                    cursor,
                  );
                  data = [...data, ...r.rows];
                  cursor = r.cursor;
                  hasMore = r.hasMore;
                  if (data.length >= 1000 && hasMore)
                    throw new Error(
                      "ข้อมูลเกิน 1,000 เอกสารต่อครั้ง กรุณาส่งออกผ่านผู้ดูแล",
                    );
                }
                setRows(data.filter((d) => d.machineId === machineId));
                setLoaded(true);
                setSelected("");
                setVersion("");
              } catch (e) {
                setError(errorText(e));
              } finally {
                setBusy(false);
              }
            }}
          >
            <Search size={17} />
            {busy ? "กำลังโหลด…" : "โหลดผลตรวจจาก Firestore"}
          </button>
          <span className="muted">
            {loaded ? `พบ ${rows.length} เอกสาร` : "ยังไม่ได้โหลดผลตรวจ"}
          </span>
        </div>
        {rows.length > 0 && (
          <div className="form-grid">
            <label>
              เวอร์ชันแบบฟอร์ม
              <select
                value={version}
                disabled={busy}
                onChange={(e) => {
                  setVersion(e.target.value);
                  setUrl("");
                }}
              >
                <option value="">ทุกเวอร์ชัน</option>
                {versions.map((v) => (
                  <option key={v} value={v}>
                    {v}
                  </option>
                ))}
              </select>
            </label>
            <label>
              เลือกเอกสารปกติ / ตรวจซ้ำที่ได้รับอนุมัติ
              <select
                value={selected}
                disabled={busy}
                onChange={(e) => {
                  setSelected(e.target.value);
                  setUrl("");
                }}
              >
                <option value="">
                  รายการปกติทั้งหมดในเดือน (ไม่รวมตรวจซ้ำ)
                </option>
                {rows.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.date} ·{" "}
                    {d.inspectionKind === "reinspection" ? "ตรวจซ้ำ · " : ""}
                    {d.ownerName} · {statusLabels[d.status]}
                  </option>
                ))}
              </select>
            </label>
          </div>
        )}
        <p className="muted">
          เติมเฉพาะ / หรือ X ในช่องวันที่
          พร้อมความผิดปกติและลายเซ็นตามขั้นตอนลงนาม
          เก็บคอลัมน์เวลามาตรฐานเดิมไว้ ไม่มีชีตสรุปหรือลายเซ็นแยก
          หากข้อมูลเกินพื้นที่ต้นฉบับระบบจะแจ้งก่อนส่งออก
        </p>
        <div className="report-actions">
          <button
            className="button primary"
            disabled={busy || !month || !machine}
            onClick={() => void create()}
          >
            <Eye size={18} />
            สร้าง Print Preview / PDF
          </button>
          <button
            className="button"
            disabled={busy || !month || !machine}
            onClick={() => void create(true)}
          >
            <FileSpreadsheet size={18} />
            ส่งออก Excel
          </button>
          <button
            className="button"
            disabled={busy || !machine}
            onClick={() => {
              void (async () => {
                setBusy(true);
                setError("");
                try {
                  const t = await getTemplate();
                  const profile = await loadPrintProfile(t);
                  if (!profile)
                    throw Error(
                      "แบบฟอร์มเก่านี้ยังไม่ได้เก็บต้นฉบับ กรุณาให้ผู้ดูแลเชื่อมไฟล์เดิมที่ตรงเวอร์ชัน ไม่ต้องนำเข้ารายการตรวจใหม่",
                    );
                  const bytes = await originalTemplateBytes(profile);
                  if (!bytes)
                    throw Error(
                      "แบบฟอร์มเก่านี้มีเพียงข้อมูลรายการ ยังไม่ได้เก็บไฟล์ต้นฉบับ กรุณาให้ผู้ดูแลเชื่อมไฟล์เดิมที่ตรงเวอร์ชัน",
                    );
                  const format = profileLayout(profile).archive!.format;
                  download(
                    bytes,
                    `${t.machineId}-original.${format}`,
                    format === "xls"
                      ? "application/vnd.ms-excel"
                      : "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
                  );
                  app.notify(
                    "ดาวน์โหลดต้นฉบับที่เก็บไว้แล้ว ไฟล์นี้ยังไม่ได้เติมผลตรวจหรือลายเซ็นจากระบบ",
                  );
                } catch (e) {
                  setError(errorText(e));
                } finally {
                  setBusy(false);
                }
              })();
            }}
          >
            ดาวน์โหลดต้นฉบับที่เก็บไว้ (ไม่มีผลตรวจจากระบบ)
          </button>
          {url && (
            <>
              <a
                className="button"
                href={url}
                download={`inspection-${machineId}-${month}.pdf`}
              >
                <Download size={18} />
                ดาวน์โหลด PDF
              </a>
              <button
                className="button"
                onClick={() => {
                  window.open(url, "_blank", "noopener,noreferrer");
                }}
              >
                <Printer size={18} />
                เปิด PDF เพื่อพิมพ์
              </button>
            </>
          )}
        </div>
      </section>
      <div className="identity-note">
        <Printer size={21} />
        <p>
          <strong>ใช้ขนาดกระดาษและจุดแบ่งหน้าของแบบฟอร์มแต่ละเครื่อง</strong>{" "}
          Robot ใช้ F14 14×8.5 นิ้ว 2 หน้าตาม PDF ที่ตรวจแล้ว
          เครื่องอื่นใช้ต้นฉบับของตนเอง Preview ใช้ไฟล์เดียวกับ PDF ที่ดาวน์โหลด
          เลือกกระดาษตามแบบฟอร์ม และ Actual size 100% ในหน้าต่างพิมพ์ด้วยตนเอง
          หาก Browser หรือ Driver ไม่เลือกให้อัตโนมัติ
          ตรวจสอบกระดาษและขอบพิมพ์ของเครื่องก่อนใช้งานจริง
        </p>
      </div>
      {url ? (
        <section className="panel pdf-preview">
          <div className="panel-heading">
            <h2>Print Preview</h2>
            <span className="muted">
              {filtered.length
                ? `${filtered.length} เอกสาร`
                : "แบบฟอร์มเปล่า · ไม่มีผลตรวจ"}
            </span>
          </div>
          <PdfPreview url={url} />
        </section>
      ) : (
        <section className="panel">
          <Empty title="รายงานที่พร้อมสำหรับการตรวจสอบ">
            เลือกเดือนและเครื่องจักร
            แล้วสร้างตัวอย่างเอกสารก่อนดาวน์โหลดหรือพิมพ์
            {!app.cloud && pdfTypographyStatus() && (
              <>
                <br />
                ยังไม่เชื่อมต่อ Firebase สามารถดูแบบฟอร์มเปล่าจากต้นฉบับได้
              </>
            )}
          </Empty>
        </section>
      )}
    </>
  );
}
