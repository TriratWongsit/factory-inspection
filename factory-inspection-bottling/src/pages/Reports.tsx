import { officeReportPlan } from "../lib/office-report";
import MonthlySignAction from "../components/MonthlySignAction";
import { useEffect, useState } from "react";
import { Download, Eye, FileSpreadsheet, Printer, Search } from "lucide-react";
import { useApp, errorText } from "../components/AppContext";
import { Empty, ErrorBox, PageHead } from "../components/UI";
import { inspection, inspectionPage, template } from "../services/repository";
import { inspectionStatusLabel, localDate } from "../lib/workflow";
import { download } from "../lib/reports";
import type { Inspection, TemplateVersion } from "../types";
import PdfPreview from "../components/PdfPreview";
import { reportSignatures } from "../services/signatures";
import { loadPrintProfile } from "../services/print-profiles";
import {
  originalExcel,
  sourceFormPdf,
  type SourcePdfPaper,
} from "../lib/original-form";
import { originalTemplateBytes } from "../services/template-archives";
import { profileLayout } from "../lib/print-profile";
import {
  coversMonthlyReport,
  receiptId,
  type MonthlyAcknowledgment,
} from "../lib/monthly-acknowledgment";
import {
  getMonthlyIndex,
  getMonthlyReceipt,
} from "../services/monthly-acknowledgments";
import { useSearchParams } from "react-router-dom";
export default function Reports() {
  const app = useApp(),
    [search] = useSearchParams(),
    fixedForm = search.get("form") || "",
    fixedReceipt = search.get("receipt") || "",
    acknowledgmentReport = Boolean(fixedForm && search.get("month")),
    [machineId, setMachineId] = useState(
      search.get("machine") || app.machines[0]?.id || "",
    ),
    [month, setMonth] = useState(() => {
      const supplied = search.get("month");
      return supplied && /^20\d{2}-(0[1-9]|1[0-2])$/.test(supplied)
        ? supplied
        : localDate().slice(0, 7);
    }),
    [paper, setPaper] = useState<SourcePdfPaper>("original"),
    [rows, setRows] = useState<Inspection[]>([]),
    [selected, setSelected] = useState(""),
    [version, setVersion] = useState(fixedForm),
    [receipt, setReceipt] = useState<MonthlyAcknowledgment | null>(null),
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
  const ownReports =
    app.workspace === "operator" || app.workspace === "technician";
  const fileName = `inspection-${machineId}-${month}${receipt ? `-signed-${Object.keys(receipt.reviewed).length}` : ""}`;
  const clear = () => {
    setLoaded(false);
    setRows([]);
    setSelected("");
    setVersion(fixedForm);
    setReceipt(null);
    setUrl("");
    setError("");
  };
  const getTemplate = async (): Promise<TemplateVersion> => {
    if (!machine) throw new Error("กรุณาเลือกเครื่องจักร");
    const ids = [...new Set(filtered.map((d) => d.templateVersionId))];
    if (ids.length > 1)
      throw new Error("พบหลายเวอร์ชัน กรุณาเลือกเวอร์ชันก่อนส่งออก");
    return template(ids[0] ?? (version || machine.templateVersionId));
  };
  const signingForm =
    version ||
    (versions.length === 1
      ? versions[0]
      : versions.length === 0
        ? machine?.templateVersionId
        : "");
  const create = async (excel = false, justSigned?: MonthlyAcknowledgment) => {
    setError("");
    setBusy(true);
    if (!excel) setUrl("");
    try {
      if (!loaded && !justSigned) throw new Error("กรุณาโหลดผลตรวจก่อนส่งออก");
      const t = justSigned
        ? await template(justSigned.templateVersionId)
        : await getTemplate();
      const print = await loadPrintProfile(t);
      const prepared = print?.status === "Ready" && print.renderer === "prepared-sheet";
      const officePrint =
        import.meta.env.MODE === "emulator" &&
        !excel &&
        Boolean(t.audience) &&
        print?.status !== "Ready";
      if (
        !print ||
        (!prepared && !officePrint &&
          (print.renderer !== "source-sheet" || print.status !== "Ready"))
      )
        throw Error(
          "แบบฟอร์มนี้ยังไม่พร้อมส่งออก กรุณาดูรายละเอียดที่หน้าแบบฟอร์มต้นฉบับ",
        );
      const reportRows = justSigned
        ? await Promise.all(
            Object.values(justSigned.reviewed).map((row) => inspection(row.id)),
          )
        : filtered;
      const eligible = reportRows.filter((row) =>
        ["Reviewed", "Acknowledged", "Completed"].includes(row.status),
      );
      const mayReadMonthly =
        app.profile?.admin ||
        app.profile?.roles.some(
          (role) => role === "reviewer" || role === "acknowledger",
        );
      const index =
        !justSigned && !fixedReceipt && !selected && mayReadMonthly
          ? await getMonthlyIndex(t.id, month)
          : null;
      const signed =
        justSigned ??
        (fixedReceipt
          ? receipt
          : index
            ? await getMonthlyReceipt(receiptId(index))
            : null);
      const monthlyAcknowledgment =
        signed && coversMonthlyReport(signed, eligible, t.id, month)
          ? signed
          : undefined;
      if ((fixedReceipt || justSigned) && !monthlyAcknowledgment)
        throw Error("ไม่พบข้อมูลผลตรวจครบตามฉบับลงนามนี้");
      if (justSigned) {
        setReceipt(justSigned);
        setRows(reportRows);
        setVersion(justSigned.templateVersionId);
        setLoaded(true);
      }
      const exportRows = monthlyAcknowledgment ? eligible : filtered;
      const context = {
        profile: print,
        monthlyAcknowledgment,
        suppressDailyAcknowledgment: index?.hasOpenReview,
        byInspection: await reportSignatures(exportRows),
        originalBytes:
          !prepared && excel && Boolean(profileLayout(print).archive)
            ? await originalTemplateBytes(print)
            : undefined,
      };
      if (excel) {
        const output = prepared
          ? await (async () => {
              const [{ loadPreparedForm }, { preparedExcel }] = await Promise.all([
                import("../services/prepared-forms"),
                import("../lib/prepared-form"),
              ]);
              return preparedExcel(await loadPreparedForm(t), exportRows, t, month, context);
            })()
          : await originalExcel(exportRows, t, month, context);
        download(
          output,
          `${fileName}.xlsx`,
          "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        );
      } else {
        let bytes: ArrayBuffer | Uint8Array;
        if (prepared) {
          const [{ loadPreparedForm }, { preparedPdf }] = await Promise.all([
            import("../services/prepared-forms"),
            import("../lib/prepared-form"),
          ]);
          bytes = await preparedPdf(await loadPreparedForm(t), exportRows, t, month, context, paper);
        } else if (officePrint) {
          const response = await fetch("/__factorycheck/office-report", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              ...officeReportPlan(exportRows, t, month, context),
              paper,
            }),
          });
          if (
            !response.ok ||
            response.headers.get("Content-Type") !== "application/pdf"
          )
            throw Error(
              "พิมพ์จากต้นฉบับปี 68 ไม่ได้ กรุณาตรวจว่าโปรแกรมพิมพ์ของรุ่นทดลองทำงานอยู่",
            );
          bytes = await response.arrayBuffer();
        } else
          bytes = await sourceFormPdf(exportRows, t, month, context, paper);
        setUrl(
          URL.createObjectURL(
            new Blob([bytes as BlobPart], { type: "application/pdf" }),
          ),
        );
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
        description={
          ownReports
            ? "ดูและส่งออกผลตรวจที่คุณบันทึก พร้อมลายเซ็นตามขั้นตอนของเอกสาร"
            : "เติมผลตรวจกลับลงแบบฟอร์มรายเดือน พร้อมประวัติการตรวจสอบและรับทราบ"
        }
      />
      <ErrorBox message={error} />
      {receipt && (
        <p className="identity-note">
          ฉบับลงนามโดย {receipt.signedName} ·{" "}
          {receipt.signedAt
            .toDate()
            .toLocaleString("th-TH", { timeZone: "Asia/Bangkok" })}
        </p>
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
              disabled={busy || !!fixedForm}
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
              disabled={busy || acknowledgmentReport}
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
              clear();
              try {
                if (fixedReceipt) {
                  const signed = await getMonthlyReceipt(fixedReceipt);
                  if (
                    !signed ||
                    signed.templateVersionId !== fixedForm ||
                    signed.machineId !== machineId ||
                    signed.month !== month
                  )
                    throw Error("ฉบับลงนามไม่ตรงกับแบบฟอร์มและเดือนที่เลือก");
                  const documents = await Promise.all(
                    Object.values(signed.reviewed).map((row) =>
                      inspection(row.id),
                    ),
                  );
                  if (!coversMonthlyReport(signed, documents, fixedForm, month))
                    throw Error("ไม่พบข้อมูลผลตรวจครบตามฉบับลงนามนี้");
                  setRows(documents);
                  setReceipt(signed);
                } else {
                  let cursor:
                    | Awaited<ReturnType<typeof inspectionPage>>["cursor"]
                    | undefined = undefined;
                  const data: Inspection[] = [];
                  do {
                    const page = await inspectionPage(
                      app.profile,
                      app.profile.admin ? "reviewer" : (app.role ?? "operator"),
                      month + "-01",
                      month + "-31",
                      cursor,
                      acknowledgmentReport
                        ? ["Reviewed", "Acknowledged", "Completed"]
                        : undefined,
                    );
                    data.push(
                      ...page.rows.filter((d) => d.machineId === machineId),
                    );
                    cursor = page.hasMore ? page.cursor : undefined;
                    if (data.length >= 1000 && cursor)
                      throw Error(
                        "ข้อมูลเกิน 1,000 เอกสารต่อครั้ง กรุณาส่งออกผ่านผู้ดูแล",
                      );
                  } while (cursor);
                  setRows(
                    fixedForm
                      ? data.filter(
                          (row) =>
                            row.templateVersionId === fixedForm &&
                            row.inspectionKind !== "reinspection",
                        )
                      : data,
                  );
                }
                setLoaded(true);
                setSelected("");
                setVersion(fixedForm);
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
        {rows.length > 0 && !fixedForm && (
          <div className="form-grid">
            <label>
              เวอร์ชันแบบฟอร์ม
              <select
                value={version}
                disabled={busy}
                onChange={(e) => {
                  setVersion(e.target.value);
                  setReceipt(null);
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
                  setReceipt(null);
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
                    {d.ownerName} · {inspectionStatusLabel(d)}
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
        <div className="form-grid">
          <label>
            ขนาดกระดาษ PDF
            <select
              value={paper}
              disabled={busy}
              onChange={(e) => {
                setPaper(e.target.value === "f14" ? "f14" : "original");
                setUrl("");
                setError("");
              }}
            >
              <option value="original">ตามแบบฟอร์มต้นฉบับ</option>
              <option value="f14">F14 / Legal แนวนอน (14 × 8.5 นิ้ว)</option>
            </select>
          </label>
        </div>
        <div className="report-actions">
          {app.role === "acknowledger" &&
            app.profile &&
            signingForm &&
            month &&
            !selected &&
            !fixedReceipt && (
              <MonthlySignAction
                key={signingForm + month}
                form={signingForm}
                month={month}
                profile={app.profile}
                disabled={busy}
                onSigningChange={setBusy}
                onSigned={async (signed) => {
                  await create(false, signed);
                }}
              />
            )}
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
                download={`${fileName}${paper === "f14" ? "-f14" : ""}.pdf`}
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
          เลือกขนาดกระดาษให้ตรงกับ PDF และตั้งขนาดจริง (Actual size 100%)
          ในหน้าต่างพิมพ์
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
          </Empty>
        </section>
      )}
    </>
  );
}
