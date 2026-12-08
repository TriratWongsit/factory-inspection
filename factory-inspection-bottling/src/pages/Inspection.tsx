import { frequencyLabels, isResultIncomplete, isTbmItemSelected } from "../lib/workflow";
import { needsReading } from "../lib/form-audience";
import { hasWorkflowRole } from "../lib/access";
import { useEffect, useRef, useState } from "react";
import { Link, useNavigate, useBlocker, useParams } from "react-router-dom";
import {
  ArrowLeft,
  CalendarDays,
  CheckCheck,
  ClipboardCheck,
  RotateCcw,
  Save,
  Send,
  ShieldCheck,
} from "lucide-react";
import { useApp, errorText } from "../components/AppContext";
import { Badge, ErrorBox, Loading, PageHead } from "../components/UI";
import {
  audit,
  inspection,
  newInspection,
  saveDraft,
  template,
  transition,
} from "../services/repository";
import {
  canTransition,
  inspectionKindLabel,
  statusLabels,
  inspectionStatusLabel,
  thaiDate,
  validateInspection,
  roleLabels,
} from "../lib/workflow";
import type {
  AuditLog,
  Inspection as InspectionType,
  Role,
  Status,
  TemplateVersion,
  DocumentSignatures,
} from "../types";
import { inspectionSignatures } from "../services/signatures";
import { routeDocumentId } from "../lib/route-document-id";
import { signatureRoles, signatureEligible } from "../lib/signature-mapping";
import MonthlySignAction from "../components/MonthlySignAction";
import InspectionStart from "../components/InspectionStart";
import TbmFields from "../components/TbmFields";
import SignatureReminder from "../components/SignatureReminder";
import { InspectionReferenceImages, useInspectionReferenceImages } from "../components/InspectionReferenceImages";
import { canAccess } from "../lib/access";
export default function Inspection() {
  const { id } = useParams();
  return id === "new" ? <InspectionStart /> : <InspectionDocument />;
}
function InspectionDocument() {
  const app = useApp(),
    routeParams = useParams(),
    id = routeDocumentId(routeParams.id),
    navigate = useNavigate(),
    [d, setD] = useState<InspectionType | null>(null),
    [t, setT] = useState<TemplateVersion | null>(null),
    [logs, setLogs] = useState<AuditLog[]>([]),
    [signatures, setSignatures] = useState<DocumentSignatures>({}),
    [busy, setBusy] = useState(false),
    [loading, setLoading] = useState(true),
    [dirty, setDirty] = useState(false),
    [needsRefresh, setNeedsRefresh] = useState(false),
    [error, setError] = useState(""),
    [reason, setReason] = useState(""),
    [saved, setSaved] = useState(""),
    errorRef = useRef<HTMLDivElement>(null),
    actionInFlight = useRef(false);
  const references = useInspectionReferenceImages(t);
  const blocker = useBlocker(dirty);
  const setUnsavedChanges = app.setUnsavedChanges;
  const confirmAction = app.confirm;
  useEffect(() => {
    setUnsavedChanges(dirty);
    return () => setUnsavedChanges(false);
  }, [dirty, setUnsavedChanges]);
  useEffect(() => {
    if (blocker.state !== "blocked") return;
    void confirmAction({
      title: "ออกจากหน้านี้หรือไม่?",
      message: "มีผลตรวจที่ยังไม่บันทึก หากออกตอนนี้ข้อมูลที่กรอกจะหายไป",
      confirmLabel: "ออกโดยไม่บันทึก",
      cancelLabel: "อยู่ต่อ",
      danger: true,
    }).then((ok) => (ok ? blocker.proceed?.() : blocker.reset?.()));
  }, [blocker, confirmAction]);
  useEffect(() => {
    let active = true;
    setLoading(true);
    setD(null);
    setT(null);
    setSignatures({});
    setError("");
    const load = async () => {
      try {
        if (id) {
          if (!app.cloud) throw new Error("กรุณายืนยันตัวตนเพื่อเปิดเอกสารนี้");
          const data = await inspection(id),
            form = await template(data.templateVersionId),
            history = await audit(id),
            receipts = await inspectionSignatures(data);
          if (active) {
            setD(data);
            setT(form);
            setLogs(history);
            setSignatures(receipts);
          }
        } else throw new Error("ไม่พบเอกสารตรวจ กรุณากลับไปเลือกเครื่องจักร");
      } catch (e) {
        if (active) setError(errorText(e));
      } finally {
        if (active) setLoading(false);
      }
    };
    void load();
    return () => {
      active = false;
    };
  }, [id, app.cloud]);
  useEffect(() => {
    const handler = (e: BeforeUnloadEvent) => {
      if (dirty) {
        e.preventDefault();
        e.returnValue = "";
      }
    };
    window.addEventListener("beforeunload", handler);
    return () => window.removeEventListener("beforeunload", handler);
  }, [dirty]);
  useEffect(() => {
    if (error) errorRef.current?.focus();
  }, [error]);
  const editable = Boolean(
    d &&
    !needsRefresh &&
    app.role === "operator" &&
    ["Draft", "Returned"].includes(d.status) &&
    (!app.profile ||
      (d.ownerUid === app.profile.uid &&
        hasWorkflowRole(app.profile, "operator"))),
  );
  const signerRole: Role | null =
    !d || !app.profile
      ? null
      : editable
        ? "operator"
        : canTransition(d, "Reviewed", app.profile)
          ? "reviewer"
          : canTransition(d, "Acknowledged", app.profile)
            ? "acknowledger"
            : null;
  if (loading) return <Loading />;
  if (!d || !t)
    return (
      <>
        <ErrorBox message={error} />
        <Link className="button" to="/work">
          กลับหน้างานของฉัน
        </Link>
      </>
    );
  const requireReading = needsReading(t);
  const firstIncomplete = d.results.findIndex((r) =>
    isResultIncomplete(r, d.tbm, requireReading),
  );
  const selectedCount = d.results.filter(r => isTbmItemSelected(d.tbm, r.itemId)).length;
  const completed = d.results.filter(
      (r) => r.value && !isResultIncomplete(r, d.tbm, requireReading),
    ).length,
    groups = [...new Set(t.items.map((i) => i.group))];
  const change = (
    index: number,
    patch: Partial<InspectionType["results"][number]>,
  ) => {
    setD({
      ...d,
      results: d.results.map((r, i) => (i === index ? { ...r, ...patch } : r)),
    });
    setDirty(true);
    setSaved("");
  };
  const save = async () => {
    if (!app.profile)
      throw new Error("กรุณายืนยันตัวตนด้วย Google และรับสิทธิ์เจ้าหน้าที่");
    const rev = await saveDraft(d, app.profile, t);
    const next = { ...d, revision: rev };
    setD(next);
    setDirty(false);
    setSaved("บันทึกแล้ว ตรวจต่อหรือกลับมาทำภายหลังได้");
    return next;
  };
  const action = async (to: Status) => {
    if (!app.profile || actionInFlight.current) return;
    setError("");
    if (to === "Submitted") {
      const e = validateInspection(
        d,
        t.items.map((i) => i.id),
        true,
        requireReading,
      );
      if (e.length) {
        setError(e.join("\n"));
        return;
      }
    }
    if (["Submitted", "Reviewed", "Acknowledged"].includes(to)) {
      const verb =
        to === "Submitted"
          ? "ส่งตรวจสอบและลงนาม"
          : to === "Reviewed"
            ? "รับรองและลงนาม"
            : "รับทราบและลงนาม";
      if (
        !(await app.confirm({
          title: `${verb}?`,
          message: `เครื่องจักร: ${d.machineName}\nแบบฟอร์ม: ${inspectionKindLabel(d)}\nวันที่ตรวจ: ${d.date}\nผู้ลงนาม: ${app.profile.name}`,
          confirmLabel: verb,
        }))
      )
        return;
    }
    actionInFlight.current = true;
    setBusy(true);
    let committed = false;
    try {
      const current =
        to === "Submitted" && (dirty || d.revision < 0) ? await save() : d;
      await transition(current, to, app.profile, t, reason);
      committed = true;
      setDirty(false);
      const latest = await inspection(d.id);
      setD(latest);
      setSignatures(await inspectionSignatures(latest));
      setLogs(await audit(d.id));
      setDirty(false);
      const feedback: Record<Status, string> = {
        Draft: "บันทึกแบบร่างแล้ว",
        Submitted: "ส่งให้ผู้ตรวจสอบแล้ว",
        Returned: "ส่งกลับให้เจ้าหน้าที่แก้ไขแล้ว",
        Reviewed: "รับรองแล้ว ส่งต่อให้ผู้รับทราบแล้ว",
        Acknowledged: "รับทราบผลตรวจแล้ว",
        Completed: "ปิดงานเรียบร้อยแล้ว",
      };
      setSaved(feedback[to]);
      app.notify(feedback[to]);
    } catch (e) {
      if (committed) {
        setNeedsRefresh(true);
        setError(
          "ดำเนินการสำเร็จแล้ว แต่โหลดสถานะล่าสุดไม่ได้ กรุณาตรวจสอบอินเทอร์เน็ตและโหลดหน้านี้ใหม่ก่อนทำรายการต่อ",
        );
      } else setError(errorText(e));
    } finally {
      actionInFlight.current = false;
      setBusy(false);
    }
  };
  return (
    <div
      className={
        editable
          ? "inspection-document inspection-editable"
          : "inspection-document"
      }
    >
      <Link className="back-link" to="/work">
        <ArrowLeft size={16} />
        กลับหน้างานของฉัน
      </Link>
      <SignatureReminder uid={app.profile?.uid} role={signerRole} />
      {editable ? (
        <section className="inspection-machine panel">
          <div className="inspection-machine-meta">
            <span>
              <CalendarDays size={16} /> {thaiDate(d.date)}
            </span>
            <Badge status={d.status} label={inspectionStatusLabel(d)} />
          </div>
          <h1>{d.machineName}</h1>
          <p>
            รหัสทรัพย์สิน {d.assetCode} · {frequencyLabels[t.frequency]}
          </p>
          <div className="inspection-progress">
            <div>
              <strong>ความคืบหน้า</strong>
              <span>
                {completed} / {selectedCount} รายการ
              </span>
            </div>
            <progress
              aria-label="ความคืบหน้าการตรวจ"
              value={completed}
              max={Math.max(1, selectedCount)}
            />
          </div>
          <details className="inspection-meta-details">
            <summary>รายละเอียดแบบตรวจ</summary>
            <p>
              {t.company} · แบบตรวจ {t.formCode} ฉบับ {t.version}
            </p>
            <p>ผู้ตรวจ {d.ownerName}</p>
          </details>
        </section>
      ) : (
        <PageHead
          eyebrow={`แบบตรวจ ${t.formCode}`}
          title={d.machineName}
          description={`${d.assetCode} · แบบฟอร์มฉบับ ${t.version} · ${frequencyLabels[t.frequency]}`}
          action={<Badge status={d.status} label={inspectionStatusLabel(d)} />}
        />
      )}
      <div ref={errorRef} tabIndex={-1}>
        <ErrorBox message={error} />
        {needsRefresh && (
          <button className="button" onClick={() => window.location.reload()}>
            โหลดสถานะล่าสุด
          </button>
        )}
        {error && editable && (
          <div className="validation-links">
            {d.results.map(
              (r, i) =>
                isResultIncomplete(r, d.tbm, requireReading) && (
                  <a
                    key={r.itemId}
                    href={`#check-item-${i}`}
                    onClick={(e) => {
                      e.preventDefault();
                      document
                        .getElementById(
                          `${r.value === "X" ? "note" : "result"}-${i}`,
                        )
                        ?.focus();
                    }}
                  >
                    ไปข้อ {t.items[i].order}:{" "}
                    {r.value === "X" ? "เติมรายละเอียด" : "เลือกผลตรวจ"}
                  </a>
                ),
            )}
          </div>
        )}
      </div>
      {d.inspectionKind === "reinspection" && (
        <div className="identity-note">
          <strong>รายการตรวจซ้ำที่ได้รับอนุมัติ</strong>
          <p>แยกจากผลตรวจปกติ · คำขอ {d.reinspectionRequestId}</p>
          {canAccess(app.profile, "/reinspections") && (
            <Link to="/reinspections">ดูเหตุผลและการอนุมัติ</Link>
          )}
        </div>
      )}
      {t.printProfile === "unverified" && (
        <div className="identity-note">
          <p>
            รูปแบบเอกสารสำหรับพิมพ์ยังรอผู้ดูแลตรวจสอบ คุณยังบันทึก ส่งตรวจ
            และลงนามได้ตามปกติ
          </p>
        </div>
      )}
      {d.status === "Returned" && (
        <div className="return-note">
          <RotateCcw size={20} />
          <div>
            <strong>เอกสารถูกส่งกลับให้แก้ไข</strong>
            <p>{d.reason}</p>
          </div>
        </div>
      )}
      {(!editable || d.revision < 0) && (
        <section className="panel inspection-info">
          <div>
            <span className="muted">บริษัท</span>
            <strong>{t.company}</strong>
          </div>
          <label>
            วันที่ตรวจ
            <input
              type="date"
              value={d.date}
              disabled={!editable || d.revision >= 0}
              onChange={(e) => {
                const m = app.machines.find((m) => m.id === d.machineId)!;
                const p = app.profile ?? {
                  uid: "preview",
                  name: "",
                  roles: ["operator" as const],
                  admin: false,
                  active: true,
                };
                setD({
                  ...newInspection(m, t, p, e.target.value),
                  results: d.results,
                  ...(d.tbm ? { tbm: d.tbm } : {}),
                });
                setDirty(true);
              }}
            />
          </label>
          <div>
            <span className="muted">ผู้ตรวจเครื่องจักร</span>
            <strong>{d.ownerName || "ยืนยันตัวตนก่อนบันทึก"}</strong>
          </div>
        </section>
      )}
      {editable && firstIncomplete !== -1 && (
        <button
          className="button next-unchecked"
          onClick={() => {
            const r = d.results[firstIncomplete];
            document
              .getElementById(
                `${r.value === "X" ? "note" : "result"}-${firstIncomplete}`,
              )
              ?.focus();
          }}
        >
          ไปข้อที่ยังไม่ได้ตรวจ
        </button>
      )}
      {editable && (
        <button
          className="button inspection-save-jump"
          onClick={() => {
            document.getElementById("inspection-actions")?.focus();
            document
              .getElementById("inspection-actions")
              ?.scrollIntoView({ block: "center" });
          }}
        >
          ไปบันทึก / ส่งตรวจ
        </button>
      )}
      {t.tbm && d.tbm && (
        <TbmFields template={t.tbm} value={d.tbm} disabled={!editable || busy} onChange={(tbm) => {
          setD({ ...d, tbm });
          setDirty(true);
        }} />
      )}
      {references?.error && <p role="status" className="muted">{references.error}</p>}
      {groups.map((g) => (
        <section className="checklist-group" key={g}>
          <div className="group-heading">
            <h2>{g}</h2>
            <small>{t.items.filter((i) => i.group === g).length} รายการ</small>
          </div>
          <InspectionReferenceImages images={references?.images.filter(image=>!image.itemId && image.group===g) ?? []} />
          {t.items.map(
            (item, i) =>
              item.group === g && (
                <article
                  className={`check-item ${d.results[i].value === "X" ? "has-defect" : ""}`}
                  key={item.id}
                  id={`check-item-${i}`}
                >
                  <div className="item-number">
                    {String(item.order).padStart(2, "0")}
                  </div>
                  <div className="item-content">
                    <h3>{item.title}</h3>
                    <p>{item.method}</p>
                    <div className="standard">
                      <span>เกณฑ์มาตรฐาน</span>
                      {item.standard}
                    </div>
                    <InspectionReferenceImages images={references?.images.filter(image=>image.itemId===item.id) ?? []} />
                  </div>
                  <div className="item-controls">
                    {d.tbm?.mode === "items" && (
                      <label className="tbm-item-choice">
                        <input type="checkbox" checked={d.tbm.selected.includes(item.id)}
                          disabled={!editable || busy}
                          onChange={(event) => {
                            if (!d.tbm) return;
                            const checked = event.currentTarget.checked;
                            const selected = checked ? [...d.tbm.selected, item.id] : d.tbm.selected.filter(id => id !== item.id);
                            setD({
                              ...d,
                              tbm: { ...d.tbm, selected },
                              results: d.results.map((result, index) => index === i && !checked ? { itemId: item.id, value: "", note: "" } : result),
                            });
                            setDirty(true);
                          }} />
                        ตรวจข้อนี้
                      </label>
                    )}
                    {isTbmItemSelected(d.tbm, item.id) && (<>
                    <span className="inspection-result-label">ผลการตรวจ</span>
                    <div
                      className="result-buttons"
                      role="group"
                      aria-label={`ผลตรวจ ${item.title}`}
                    >
                      <button
                        id={`result-${i}`}
                        aria-label={`รายการ ${item.order} ปกติ /`}
                        aria-pressed={d.results[i].value === "/"}
                        className={
                          d.results[i].value === "/" ? "selected-normal" : ""
                        }
                        disabled={!editable || busy}
                        onClick={() => change(i, { value: "/" })}
                      >
                        <b aria-hidden="true">/</b> ปกติ
                      </button>
                      <button
                        aria-label={`รายการ ${item.order} ผิดปกติ`}
                        aria-pressed={d.results[i].value === "X"}
                        className={
                          d.results[i].value === "X" ? "selected-defect" : ""
                        }
                        disabled={!editable || busy}
                        onClick={() => change(i, { value: "X" })}
                      >
                        <b aria-hidden="true">X</b> ผิดปกติ
                      </button>
                    </div>
                    {requireReading && (
                      <label className="reading-field">
                        ค่าที่วัด / สภาพที่ตรวจพบ *
                        <input
                          id={`reading-${i}`}
                          required
                          aria-invalid={!(d.results[i].reading ?? "").trim()}
                          aria-describedby={`reading-help-${i}`}
                          maxLength={300}
                          value={d.results[i].reading ?? ""}
                          placeholder="เช่น 380 V · 12.5 A · 2.1 mm/s · 45 °C"
                          disabled={!editable || busy}
                          onChange={(e) => change(i, { reading: e.target.value })}
                        />
                        <span id={`reading-help-${i}`}>
                          บันทึกค่าที่วัดได้หรือสภาพที่พบทุกข้อ ตามที่แบบฟอร์มช่างกำหนด
                        </span>
                      </label>
                    )}
                    {d.results[i].value === "X" && (
                      <label className="defect-field">
                        รายละเอียดความผิดปกติ *
                        <textarea
                          id={`note-${i}`}
                          required
                          aria-invalid={!d.results[i].note.trim()}
                          aria-describedby={`note-help-${i}`}
                          maxLength={2000}
                          value={d.results[i].note}
                          placeholder="อุปกรณ์ / อาการ / สิ่งที่พบ"
                          disabled={!editable || busy}
                          onChange={(e) => change(i, { note: e.target.value })}
                        />
                        <span id={`note-help-${i}`}>
                          {!d.results[i].note.trim()
                            ? "กรุณาอธิบายสิ่งที่พบก่อนบันทึก"
                            : "ระบุอาการหรือสิ่งที่พบให้ผู้ตรวจสอบเข้าใจ"}
                        </span>
                      </label>
                    )}
                    </>)}
                  </div>
                </article>
              ),
          )}
        </section>
      ))}
      <section className="panel signature-section">
        <div className="panel-heading">
          <div>
            <h2>การตรวจสอบและรับทราบ</h2>
            <p>ตรวจข้อมูลให้ครบก่อนกดส่ง รับรอง หรือรับทราบ</p>
          </div>
          <ShieldCheck size={22} />
        </div>
        <div className="signature-grid">
          <div>
            <span>เจ้าหน้าที่</span>
            <strong>{d.ownerName || "ยังไม่ได้ยืนยันตัวตน"}</strong>
          </div>
          <div>
            <span>ผู้ตรวจสอบ</span>
            <strong>{d.reviewedBy || "รอดำเนินการ"}</strong>
          </div>
          <div>
            <span>ผู้รับทราบ</span>
            <strong>
              {d.acknowledgedBy ||
                (d.inspectionKind === "reinspection"
                  ? "รอดำเนินการ"
                  : "รับทราบในใบรายเดือน")}
            </strong>
          </div>
        </div>
        <div className="document-signatures">
          {signatureRoles.map((role) => {
            const sig = signatureEligible(d, role)
              ? signatures[role]
              : undefined;
            return (
              <div className="document-signature-card" key={role}>
                <strong>{roleLabels[role]}</strong>
                {sig ? (
                  <>
                    <img
                      src={sig.signatureImage}
                      alt={`ลายเซ็น ${sig.displayName}`}
                    />
                    <small>
                      {sig.displayName} · เวอร์ชัน {sig.signatureVersion}
                    </small>
                    <small>
                      {sig.signedAt?.toDate().toLocaleString("th-TH")}
                    </small>
                  </>
                ) : role === "acknowledger" &&
                  app.role === "acknowledger" &&
                  app.profile &&
                  d.inspectionKind !== "reinspection" &&
                  d.status === "Reviewed" ? (
                  <MonthlySignAction
                    key={d.id}
                    form={d.templateVersionId}
                    month={d.date.slice(0, 7)}
                    profile={app.profile}
                    disabled={busy}
                  />
                ) : (
                  <div className="signature-placeholder">
                    {role === "acknowledger" &&
                    d.inspectionKind !== "reinspection"
                      ? "ผู้รับทราบลงนามในแบบฟอร์มรายเดือน"
                      : "ยังไม่ได้ลงนามในขั้นตอนนี้"}
                  </div>
                )}
              </div>
            );
          })}
        </div>
        <div className="signature-workflow-note">
          {app.profile?.roles.length ? (
            <Link className="text-link" to="/signature">
              จัดการลายเซ็นของฉัน →
            </Link>
          ) : null}
          <p>
            เมื่อส่งตรวจ รับรอง หรือรับทราบ
            ระบบจะเก็บสำเนาลายเซ็นของบทบาทนั้นไว้กับเอกสาร ใช้การยืนยัน Google
            ครั้งล่าสุดได้ภายใน 1 ชั่วโมง หากหมดเวลาจึงให้ยืนยันใหม่
            เอกสารเดิมที่ไม่มีภาพลายเซ็นจะไม่ถูกเติมย้อนหลัง
          </p>
        </div>
        {app.role === "reviewer" &&
          app.profile &&
          canTransition(d, "Returned", app.profile) && (
            <label className="return-reason">
              เหตุผลส่งกลับเพื่อแก้ไข
              <textarea
                value={reason}
                maxLength={2000}
                placeholder="ระบุรายละเอียดที่ต้องแก้ไข"
                onChange={(e) => setReason(e.target.value)}
              />
            </label>
          )}
      </section>
      <div className="form-actions" id="inspection-actions" tabIndex={-1}>
        <div role="status">
          {busy
            ? "กำลังดำเนินการ…"
            : saved ||
              (dirty
                ? "มีการเปลี่ยนแปลงที่ยังไม่บันทึก"
                : d.revision >= 0
                  ? "ข้อมูลที่บันทึกไว้ล่าสุด"
                  : "ยังไม่ได้บันทึก")}
          {!app.cloud && (
            <small>ต้องตั้งค่า Firebase และยืนยันตัวตนก่อนบันทึก</small>
          )}
        </div>
        <div>
          {editable && (
            <button
              className="button"
              disabled={busy || !app.cloud}
              onClick={async () => {
                if (actionInFlight.current) return;
                actionInFlight.current = true;
                setBusy(true);
                setError("");
                try {
                  const next = await save();
                  if (id === "new")
                    navigate(`/inspect/${encodeURIComponent(next.id)}`, {
                      replace: true,
                    });
                } catch (e) {
                  setError(errorText(e));
                } finally {
                  actionInFlight.current = false;
                  setBusy(false);
                }
              }}
            >
              <Save size={18} />
              บันทึกแบบร่าง
            </button>
          )}
          {(
            [
              "Submitted",
              "Returned",
              "Reviewed",
              "Acknowledged",
              "Completed",
            ] as const
          ).map(
            (s) =>
              app.profile &&
              (app.role === "operator"
                ? s === "Submitted"
                : app.role === "reviewer"
                  ? ["Reviewed", "Returned"].includes(s)
                  : app.role === "acknowledger"
                    ? s === "Completed" ||
                      (s === "Acknowledged" &&
                        d.inspectionKind === "reinspection")
                    : false) &&
              canTransition(d, s, app.profile) && (
                <button
                  key={s}
                  className={`button ${s === "Returned" ? "danger" : "primary"}`}
                  disabled={
                    busy || needsRefresh || (s === "Returned" && !reason.trim())
                  }
                  onClick={() => void action(s)}
                >
                  {s === "Submitted" ? (
                    <Send size={17} />
                  ) : s === "Reviewed" ? (
                    <ClipboardCheck size={17} />
                  ) : s === "Returned" ? (
                    <RotateCcw size={17} />
                  ) : (
                    <CheckCheck size={17} />
                  )}
                  {
                    {
                      Submitted: "ส่งตรวจสอบและลงนาม",
                      Returned: "ส่งกลับแก้ไข",
                      Reviewed: "รับรองและลงนาม",
                      Acknowledged: "รับทราบและลงนาม",
                      Completed: "ปิดเอกสารให้เสร็จสมบูรณ์",
                    }[s]
                  }
                </button>
              ),
          )}
        </div>
      </div>
      {logs.length > 0 && (
        <section className="panel audit-panel">
          <div className="panel-heading">
            <h2>ประวัติเอกสาร</h2>
            <span className="muted">แสดงสูงสุด 100 เวอร์ชันแรก</span>
          </div>
          {logs.map((l) => (
            <div className="audit-row" key={l.id}>
              <span className="audit-dot" />
              <strong>{l.actorName}</strong>
              <span>
                {l.from ? statusLabels[l.to] : "สร้างแบบร่าง"} · เวอร์ชัน{" "}
                {l.revision + 1}
                {l.reason && ` · ${l.reason}`}
                {l.signatureRole &&
                  ` · ลงนาม${roleLabels[l.signatureRole]} · ลายเซ็น v${l.signatureVersion}`}
              </span>
              <time>{l.at?.toDate().toLocaleString("th-TH")}</time>
            </div>
          ))}
        </section>
      )}
    </div>
  );
}
