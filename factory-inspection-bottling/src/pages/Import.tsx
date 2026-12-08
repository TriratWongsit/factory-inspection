import { audienceLabels, recognizeFormSheet } from "../lib/form-audience";
import { frequencyLabels } from "../lib/workflow";
import { templateIdentity } from "../lib/identity";
import { prepareOriginalTemplate } from "../lib/unified-template";
import { MAX_TEMPLATE_BYTES } from "../lib/template-archive";
import { useRef, useState, useCallback } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { Check, Upload } from "lucide-react";
import * as XLSX from "xlsx";
import { useApp, errorText } from "../components/AppContext";
import { ErrorBox, PageHead } from "../components/UI";
import PrintProfilePreview from "../components/PrintProfilePreview";
import {
  defaultMapping,
  detectMetadata,
  hashBytes,
  isCompactDaily,
  readWorkbook,
  suggestMapping,
} from "../lib/excel";
import { profileLayout } from "../lib/print-profile";
import { importTemplate, templateVersions } from "../services/repository";
import {
  importHistory,
  importErrors,
  recordImportError,
} from "../services/print-profiles";
import type {
  InspectionFrequency,
  Machine,
  Mapping,
  TemplateVersion,
} from "../types";
import type { PrintProfile, TemplateChunk } from "../types/print-profile";
const steps = ["อัปโหลด Excel", "ตรวจสอบตัวอย่าง", "ยืนยัน Import"];
export default function Import() {
  const [params] = useSearchParams();
  const app = useApp(),
    fileRef = useRef<HTMLInputElement>(null),
    errorRef = useRef<HTMLDivElement>(null);
  const [step, setStep] = useState(1),
    [workbook, setWorkbook] = useState<XLSX.WorkBook | null>(null),
    [sheet, setSheet] = useState(""),
    [fileName, setFileName] = useState(""),
    [hash, setHash] = useState("");
  const [originalBytes, setOriginalBytes] = useState<ArrayBuffer | null>(null);
  const [sourceChunks, setSourceChunks] = useState<TemplateChunk[]>([]);
  const previewFailure = useCallback(
    (message: string) =>
      setAnalysis((current) => {
        if (!current || current.profile.status !== "Ready") return current;
        const layout = profileLayout(current.profile);
        layout.features = [
          ...(layout.features || []),
          `ตรวจ PDF ไม่ผ่าน: ${message}`,
        ];
        return {
          ...current,
          template: { ...current.template, printProfile: "unverified" },
          profile: {
            ...current.profile,
            status: "Print Setup Required",
            renderer: "excel-draft",
            layoutJson: JSON.stringify(layout),
          },
        };
      }),
    [],
  );
  const [fields, setFields] = useState({
    name: "",
    assetCode: "",
    formCode: "",
    version: "1",
    company: "",
    department: "",
    frequency: "daily" as InspectionFrequency,
  });
  const [mapping, setMapping] = useState<Mapping>(defaultMapping),
    [analysis, setAnalysis] = useState<{
      machine: Machine;
      template: TemplateVersion;
      profile: PrintProfile;
    } | null>(null);
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [confirmed, setConfirmed] = useState(false),
    [previewReady, setPreviewReady] = useState(false),
    [importedId, setImportedId] = useState(""),
    [existingId, setExistingId] = useState(""),
    [suggestion, setSuggestion] = useState(""),
    [history, setHistory] = useState<unknown[]>([]);
  const fail = (e: unknown) => {
    setError(errorText(e));
    queueMicrotask(() => errorRef.current?.focus());
  };
  const invalidate = () => {
    setAnalysis(null);
    setConfirmed(false);
    setPreviewReady(false);
    setExistingId("");
    setSuggestion("");
  };
  const change = (key: keyof typeof fields, value: string) => {
    setFields((v) => ({ ...v, [key]: value }));
    invalidate();
  };
  const metadata = (w: XLSX.WorkBook, s: string) => {
    const meta = detectMetadata(w.Sheets[s]);
    const kind = recognizeFormSheet(s);
    setFields({
      name: meta.name,
      assetCode: meta.assetCode,
      formCode: meta.formCode,
      company: meta.company,
      version: "1",
      frequency: kind?.frequency || meta.frequency,
      department: kind ? audienceLabels[kind.audience] : meta.department,
    });
    setMapping(suggestMapping(w.Sheets[s]));
  };
  const logError = (e: unknown, file = fileName, digest = hash) => {
    if (app.profile?.admin)
      void recordImportError(app.profile, file, digest, errorText(e)).catch(
        () => {},
      );
  };
  const load = async (
    file: File,
    chosenSheet?: string,
    department?: string,
  ) => {
    setBusy(true);
    setError("");
    try {
      if (!/\.xlsx?$/i.test(file.name)) throw Error("รองรับ .xls และ .xlsx");
      if (!file.size || file.size > MAX_TEMPLATE_BYTES)
        throw Error(
          "กรุณาเลือก Excel ที่มีข้อมูลและขนาดไม่เกิน 4 MB เพื่อเก็บต้นฉบับได้ครบ",
        );
      const bytes = await file.arrayBuffer(),
        w = readWorkbook(bytes),
        digest = await hashBytes(bytes),
        s =
          chosenSheet ??
          (w.SheetNames.find(
            (n, i) =>
              !w.Workbook?.Sheets?.[i]?.Hidden &&
              Boolean(detectMetadata(w.Sheets[n]).assetCode),
          ) ||
            w.SheetNames.find((_, i) => !w.Workbook?.Sheets?.[i]?.Hidden) ||
            w.SheetNames[0]);
      if (!s || !w.Sheets[s]) throw Error("ไม่พบ Worksheet");
      setOriginalBytes(bytes);
      setWorkbook(w);
      setSheet(s);
      setFileName(file.name);
      setHash(digest);
      setMapping(defaultMapping);
      invalidate();
      setImportedId("");
      metadata(w, s);
      const meta = detectMetadata(w.Sheets[s]);
      const kind = recognizeFormSheet(s);
      const parsedFields = {
        ...meta,
        version: "1",
        frequency: kind?.frequency || meta.frequency,
        audience: kind?.audience,
        department: kind ? audienceLabels[kind.audience] : meta.department,
      };
      const sourceMapping = suggestMapping(w.Sheets[s]);
      if (chosenSheet) {
        setFields((value) => ({
          ...value,
          assetCode: "",
          version: "2568",
          department: department || value.department,
        }));
      } else if (
        meta.assetCode &&
        meta.name &&
        meta.company &&
        meta.formCode &&
        (!kind || kind.frequency)
      ) {
        const prior = await templateVersions(meta.assetCode),
          duplicate = prior.find(
            (t) => t.sourceHash === digest && t.sheetName === s,
          );
        if (duplicate) {
          setExistingId(duplicate.id);
          setError(
            "ไฟล์นี้นำเข้าแล้ว เปิดแบบฟอร์มเดิมได้ทันที ไม่ต้องอัปโหลดซ้ำ",
          );
        } else {
          const same = prior.filter((t) => t.formCode === meta.formCode),
            numeric = same
              .map((t) => Number(t.version))
              .filter(Number.isFinite);
          parsedFields.version = same.length
            ? String(Math.max(0, ...numeric) + 1)
            : "1";
          setFields(parsedFields);
          setMapping(sourceMapping);
          const prepared = prepareOriginalTemplate(
            w,
            s,
            parsedFields,
            sourceMapping,
            bytes,
            digest,
            file.name,
          );
          setAnalysis({
            machine: prepared.machine,
            template: prepared.template,
            profile: prepared.profile,
          });
          setSourceChunks(prepared.chunks);
        }
      }
      setStep(2);
    } catch (e) {
      fail(e);
      logError(e, file.name, "");
    } finally {
      setBusy(false);
    }
  };
  const catalogWorkbook =
    import.meta.env.MODE === "emulator" ? params.get("workbook") : null;
  const loadCatalog = async () => {
    if (!catalogWorkbook || !/^[a-f0-9]{64}$/.test(catalogWorkbook)) return;
    const name = params.get("name"),
      sheet = params.get("sheet");
    if (!name || !sheet) return;
    setBusy(true);
    try {
      const response = await fetch(
        "/__factorycheck/forms-2568/" + catalogWorkbook,
      );
      if (!response.ok) throw Error("ดาวน์โหลดแบบฟอร์มต้นฉบับไม่ได้");
      await load(
        new File([await response.blob()], name),
        sheet,
        params.get("department") ?? "",
      );
    } catch (e) {
      fail(e);
    } finally {
      setBusy(false);
    }
  };
  const analyse = async () => {
    if (!workbook) return;
    setBusy(true);
    setError("");
    setExistingId("");
    setSuggestion("");
    try {
      const kind = recognizeFormSheet(sheet);
      if (catalogWorkbook && sheet !== params.get("sheet"))
        throw Error("กรุณาเลือกชีตจากชุดแบบฟอร์มอีกครั้ง");
      if (kind && !kind.frequency)
        throw Error(
          "ชีตนี้มีหลายรอบหรือตามชั่วโมงเครื่อง ใช้ PDF ต้นฉบับสำหรับพิมพ์ได้ก่อน",
        );
      if (kind?.frequency && fields.frequency !== kind.frequency)
        throw Error("รอบตรวจต้องตรงกับชีต OP หรือ MT ที่เลือก");
      if (
        !/^[A-Za-z0-9_-]{1,100}$/.test(fields.assetCode) ||
        !fields.name.trim() ||
        !fields.company.trim() ||
        !fields.formCode.trim() ||
        !fields.version.trim()
      )
        throw Error(
          "กรอกชื่อเครื่อง รหัสทรัพย์สิน รหัสฟอร์ม เวอร์ชัน และบริษัทให้ครบ รหัสทรัพย์สินใช้ A–Z ตัวเลข - หรือ _",
        );
      const forms = await templateVersions(fields.assetCode);
      const duplicate = forms.find(
        (t) => t.sourceHash === hash && t.sheetName === sheet,
      );
      if (duplicate) {
        setExistingId(duplicate.id);
        throw Error(
          "ไฟล์เดิมนำเข้าแล้ว เปิดรูปแบบที่จัดเก็บไว้ได้เลย ไม่ต้องอัปโหลดซ้ำ",
        );
      }
      if (
        forms.some(
          (t) =>
            t.id ===
            templateIdentity({
              ...fields,
              machineId: fields.assetCode,
              audience: kind?.audience,
            }),
        )
      ) {
        const numeric = forms
          .map((t) => Number(t.version))
          .filter(Number.isFinite);
        setSuggestion(String(Math.max(0, ...numeric) + 1));
        throw Error("เวอร์ชันนี้มีอยู่แล้ว ไฟล์ที่แก้ไขต้องสร้างเวอร์ชันใหม่");
      }
      if (!originalBytes) throw Error("ไม่พบไฟล์ต้นฉบับ");
      const prepared = prepareOriginalTemplate(
        workbook,
        sheet,
        { ...fields, audience: kind?.audience },
        mapping,
        originalBytes,
        hash,
        fileName,
      );
      const { machine, template, profile } = prepared;
      setSourceChunks(prepared.chunks);
      setAnalysis({ machine, template, profile });
      setConfirmed(false);
      setPreviewReady(false);
    } catch (e) {
      fail(e);
      logError(e);
    } finally {
      setBusy(false);
    }
  };
  const save = async () => {
    if (!analysis || !app.profile || !confirmed) return;
    setBusy(true);
    setError("");
    try {
      const id = await importTemplate(
        analysis.machine,
        analysis.template,
        app.profile,
        analysis.profile,
        sourceChunks,
      );
      setImportedId(id);
      setStep(3);
      try {
        await app.refresh();
        app.notify("นำเข้าเครื่อง รายการตรวจ และรูปแบบพิมพ์แล้ว");
      } catch {
        app.notify(
          "นำเข้าครบแล้ว แต่โหลดรายการเครื่องล่าสุดไม่ได้ กรุณาโหลดหน้าเครื่องจักรอีกครั้ง",
        );
      }
    } catch (e) {
      fail(e);
      logError(e);
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <PageHead
        title="นำเข้าเครื่องจักรและแบบฟอร์ม"
        description="อัปโหลด Excel ครั้งเดียว เตรียมรายการตรวจ รูปแบบ PDF และตำแหน่งลายเซ็นในกระบวนการเดียว"
      />
      <ol className="import-steps" aria-label="ขั้นตอนนำเข้า">
        {steps.map((name, i) => (
          <li
            key={name}
            aria-current={step === i + 1 ? "step" : undefined}
            className={step === i + 1 ? "active" : step > i + 1 ? "done" : ""}
          >
            <b>{step > i + 1 ? <Check size={16} /> : i + 1}</b>
            {name}
          </li>
        ))}
      </ol>
      <div ref={errorRef} tabIndex={-1}>
        <ErrorBox message={error} />
      </div>
      {existingId && (
        <Link
          className="button"
          to={`/templates/${encodeURIComponent(existingId)}/print`}
        >
          เปิดรูปแบบเดิม
        </Link>
      )}
      {suggestion && (
        <button
          className="button"
          onClick={() => change("version", suggestion)}
        >
          ใช้เวอร์ชันใหม่ {suggestion}
        </button>
      )}
      {step === 1 && (
        <section
          className="upload-zone"
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault();
            if (!busy && e.dataTransfer.files[0])
              void load(e.dataTransfer.files[0]);
          }}
        >
          <h2>เลือกแบบฟอร์มต้นฉบับของเครื่องจักร</h2>
          {import.meta.env.MODE === "emulator" && (
            <Link className="button" to="/source-forms">
              แบบฟอร์มฝ่ายผลิตและฝ่ายช่าง ปี 68
            </Link>
          )}
          {catalogWorkbook && (
            <button
              className="button primary"
              disabled={busy}
              onClick={() => void loadCatalog()}
            >
              ใช้ชีต {params.get("sheet")}
            </button>
          )}
          <p>รองรับ .xls / .xlsx สูงสุด 4 MB ไม่ใช้ Firebase Storage</p>
          <input
            ref={fileRef}
            type="file"
            accept=".xls,.xlsx"
            aria-label="เลือกไฟล์ Excel"
            disabled={busy}
            onChange={(e) => {
              if (e.target.files?.[0]) void load(e.target.files[0]);
            }}
          />
          <button
            className="button primary"
            disabled={busy}
            onClick={() => fileRef.current?.click()}
          >
            <Upload size={18} />
            {busy ? "กำลังอ่าน Excel…" : "เลือกไฟล์ Excel"}
          </button>
        </section>
      )}
      {step === 2 && workbook && (
        <section className="panel user-panel">
          <h2>ตรวจสอบข้อมูลจาก {fileName}</h2>
          <p>
            {workbook.SheetNames.length} Worksheet · อ่านไฟล์แล้ว
            ใช้ข้อมูลชุดนี้สำหรับทุกขั้นตอน
          </p>
          <div className="form-grid">
            <label>
              Worksheet
              <select
                value={sheet}
                disabled={busy}
                onChange={(e) => {
                  setSheet(e.target.value);
                  metadata(workbook, e.target.value);
                  invalidate();
                }}
              >
                {workbook.SheetNames.map((s, i) => (
                  <option key={s} value={s}>
                    {s}
                    {workbook.Workbook?.Sheets?.[i]?.Hidden ? " (ซ่อน)" : ""}
                  </option>
                ))}
              </select>
            </label>
            {(
              [
                ["name", "ชื่อเครื่องจักร"],
                ["assetCode", "รหัสทรัพย์สิน / Machine ID"],
                ["formCode", "รหัสแบบฟอร์ม"],
                ["version", "Template Version"],
                ["company", "บริษัท"],
                ["department", "แผนก / กลุ่มงาน"],
              ] as const
            ).map(([key, label]) => (
              <label key={key}>
                {label}
                <input
                  maxLength={key === "version" ? 50 : 200}
                  value={fields[key]}
                  disabled={busy}
                  onChange={(e) => change(key, e.target.value)}
                />
              </label>
            ))}
            <label>
              รอบตรวจ
              <select
                value={fields.frequency}
                disabled={busy}
                onChange={(e) => change("frequency", e.target.value)}
              >
                {Object.entries(frequencyLabels).filter(([key]) => key !== "tbm").map(([key, label]) => (
                  <option key={key} value={key}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <details>
            <summary>ปรับคอลัมน์และช่วงแถว</summary>
            <div className="mapping-grid">
              {(
                [
                  "order",
                  "title",
                  "method",
                  "standard",
                  "cilt",
                  "minutes",
                ] as const
              ).map((key) => (
                <label key={key}>
                  {
                    {
                      order: "ลำดับ",
                      title: "รายการ",
                      method: "วิธีตรวจ",
                      standard: "เกณฑ์",
                      cilt: "CILT",
                      minutes: "เวลา",
                    }[key]
                  }
                  <input
                    maxLength={3}
                    value={mapping[key]}
                    disabled={busy}
                    onChange={(e) => {
                      setMapping((v) => ({
                        ...v,
                        [key]: e.target.value.toUpperCase(),
                      }));
                      invalidate();
                    }}
                  />
                </label>
              ))}
              {(["startRow", "endRow"] as const).map((key) => (
                <label key={key}>
                  {key === "startRow" ? "แถวเริ่ม" : "แถวสุดท้าย"}
                  <input
                    type="number"
                    min={1}
                    value={mapping[key]}
                    disabled={busy}
                    onChange={(e) => {
                      setMapping((v) => ({
                        ...v,
                        [key]: Number(e.target.value),
                      }));
                      invalidate();
                    }}
                  />
                </label>
              ))}
            </div>
          </details>
          <button
            className="button primary"
            disabled={busy}
            onClick={() => void analyse()}
          >
            {busy ? "กำลังตรวจ…" : "วิเคราะห์รายการและรูปแบบ"}
          </button>
          {analysis && (
            <>
              <p>
                {analysis.template.items.length} รายการ ·{" "}
                {analysis.template.items.reduce((n, x) => n + x.minutes, 0)}{" "}
                นาที
              </p>
              <div className="table-scroll">
                <table className="data-table">
                  <thead>
                    <tr>
                      {[
                        "ลำดับ",
                        "รายการ",
                        "วิธีตรวจ",
                        "เกณฑ์มาตรฐาน",
                        "CILT",
                        "นาที",
                      ].map((h) => (
                        <th key={h}>{h}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {analysis.template.items.map((item) => (
                      <tr key={item.id}>
                        <td>{item.order}</td>
                        <td>{item.title}</td>
                        <td>{item.method}</td>
                        <td>{item.standard}</td>
                        <td>{item.cilt}</td>
                        <td>
                          {item.minutes ||
                            (workbook && isCompactDaily(workbook.Sheets[sheet])
                              ? "—"
                              : "เครื่องทำงาน")}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <PrintProfilePreview
                profile={analysis.profile}
                template={analysis.template}
                onReady={setPreviewReady}
                onFailure={previewFailure}
              />
              <label className="session-choice">
                <input
                  type="checkbox"
                  checked={confirmed}
                  onChange={(e) => setConfirmed(e.target.checked)}
                />
                ตรวจเครื่อง รายการ และตัวอย่างแล้ว
              </label>
              <button
                className="button primary"
                disabled={
                  busy ||
                  !confirmed ||
                  (analysis.profile.status === "Ready" && !previewReady)
                }
                onClick={() => void save()}
              >
                ยืนยัน Import
              </button>
            </>
          )}
          <button
            className="button"
            disabled={busy}
            onClick={() => {
              setStep(1);
              setError("");
            }}
          >
            เลือกไฟล์อื่น
          </button>
        </section>
      )}
      {step === 3 && analysis && (
        <section className="panel user-panel" role="status">
          <h2>นำเข้าสำเร็จ — {analysis.profile.status}</h2>
          <p>
            {analysis.profile.status === "Ready"
              ? "พร้อมใช้งาน ไม่ต้องอัปโหลดแบบฟอร์มซ้ำ"
              : "ตรวจและลงนามได้แล้ว รูปแบบ PDF ยังต้องตรวจเพิ่ม เปิดแก้จากข้อมูลที่เก็บไว้ได้เลย"}
          </p>
          <div className="button-row">
            {app.role === "operator" ? (
              <Link
                className="button primary"
                to={`/inspect/new?machine=${encodeURIComponent(analysis.machine.id)}`}
              >
                เริ่มตรวจเช็ค
              </Link>
            ) : (
              <button className="button" disabled>
                เริ่มตรวจเช็ค (เฉพาะเจ้าหน้าที่)
              </button>
            )}
            <Link className="button" to="/machines">
              ดูเครื่องจักร
            </Link>
            <Link
              className="button"
              to={`/templates/${encodeURIComponent(importedId)}/print`}
            >
              ดูตัวอย่าง PDF
            </Link>
            <button
              className="button"
              disabled={busy || analysis.profile.status !== "Ready"}
              onClick={() => {
                void import("../lib/original-form")
                  .then(async ({ originalExcel }) => {
                    const { download } = await import("../lib/reports");
                    download(
                      await originalExcel(
                        [],
                        analysis.template,
                        new Date()
                          .toLocaleDateString("en-CA", {
                            timeZone: "Asia/Bangkok",
                          })
                          .slice(0, 7),
                        {
                          profile: analysis.profile,
                          originalBytes: originalBytes
                            ? new Uint8Array(originalBytes)
                            : undefined,
                        },
                      ),
                      `${analysis.machine.assetCode}.xlsx`,
                      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
                    );
                  })
                  .catch(fail);
              }}
            >
              Export Excel แบบฟอร์ม
            </button>
            <Link
              className="button"
              to={`/reports?machine=${encodeURIComponent(analysis.machine.id)}`}
            >
              Preview / Export PDF พร้อมผลตรวจ
            </Link>
            {app.profile?.admin && (
              <Link
                className="button"
                to={`/templates/${encodeURIComponent(importedId)}/print?edit=1`}
              >
                เครื่องมือขั้นสูง
              </Link>
            )}
            <button
              className="button"
              onClick={() => {
                setStep(1);
                setError("");
                setImportedId("");
              }}
            >
              นำเข้าเครื่องถัดไป
            </button>
          </div>
        </section>
      )}
      {app.profile?.admin && (
        <section className="panel user-panel">
          <h2>ประวัติการนำเข้าและข้อผิดพลาด</h2>
          <button
            className="button"
            disabled={busy}
            onClick={() => {
              void Promise.all([importHistory(), importErrors()])
                .then(([jobs, errors]) => setHistory([...jobs, ...errors]))
                .catch(fail);
            }}
          >
            โหลดประวัติล่าสุด
          </button>
          <pre className="audit-json">
            {history.length
              ? JSON.stringify(history, null, 2)
              : "ยังไม่ได้โหลดประวัติ"}
          </pre>
        </section>
      )}
    </>
  );
}
