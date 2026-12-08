import { useEffect, useRef, useState } from "react";
import {
  Link,
  useNavigate,
  useParams,
  useSearchParams,
} from "react-router-dom";
import {
  ArrowLeft,
  Check,
  CheckCheck,
  ClipboardCheck,
  Clock3,
  RotateCcw,
  Save,
  Send,
  ShieldCheck,
  X,
} from "lucide-react";
import { useApp, errorText, referenceTemplate } from "../components/AppContext";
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
  localDate,
  statusLabels,
  validateInspection,
  roleLabels,
} from "../lib/workflow";
import type {
  AuditLog,
  Inspection as InspectionType,
  Status,
  TemplateVersion,
  DocumentSignatures,
} from "../types";
import { inspectionSignatures } from "../services/signatures";
import { routeDocumentId } from "../lib/route-document-id";
import { signatureRoles, signatureEligible } from "../lib/signature-mapping";
import InspectionStart from "../components/InspectionStart";
export default function Inspection() {
  const { id } = useParams();
  return id === "new" ? <InspectionStart /> : <InspectionDocument />;
}
function InspectionDocument() {
  const app = useApp(),
    routeParams = useParams(),
    id = routeDocumentId(routeParams.id),
    [params] = useSearchParams(),
    navigate = useNavigate(),
    [d, setD] = useState<InspectionType | null>(null),
    [t, setT] = useState<TemplateVersion | null>(null),
    [logs, setLogs] = useState<AuditLog[]>([]),
    [signatures, setSignatures] = useState<DocumentSignatures>({}),
    [busy, setBusy] = useState(false),
    [loading, setLoading] = useState(true),
    [dirty, setDirty] = useState(false),
    [error, setError] = useState(""),
    [reason, setReason] = useState(""),
    [saved, setSaved] = useState(""),
    errorRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let active = true;
    setLoading(true);
    setD(null);
    setT(null);
    setSignatures({});
    setError("");
    const load = async () => {
      try {
        if (id && id !== "new") {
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
        } else {
          const m =
            app.machines.find((x) => x.id === params.get("machine")) ??
            app.machines[0];
          if (!m) throw new Error("กรุณานำเข้าเครื่องจักรก่อนเริ่มตรวจ");
          if (!m.active) throw new Error("เครื่องจักรนี้ถูกระงับการใช้งาน");
          const form = app.cloud
              ? await template(m.templateVersionId)
              : referenceTemplate,
            p = app.profile ?? {
              uid: "preview",
              name: "",
              roles: ["operator" as const],
              admin: false,
              active: true,
            };
          const draft = newInspection(m, form, p, localDate());
          if (active) {
            setD(draft);
            setT(form);
          }
        }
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
  }, [id, params, app.cloud, app.machines, app.profile]);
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
    ["Draft", "Returned"].includes(d.status) &&
    (!app.profile ||
      (d.ownerUid === app.profile.uid &&
        app.profile.roles.includes("operator"))),
  );
  if (loading) return <Loading />;
  if (!d || !t)
    return (
      <>
        <ErrorBox message={error} />
        <Link className="button" to="/machines">
          กลับไปเลือกเครื่องจักร
        </Link>
      </>
    );
  const completed = d.results.filter((r) => r.value).length,
    abnormal = d.results.filter((r) => r.value === "X").length,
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
    setSaved("บันทึกใน Firestore แล้ว");
    return next;
  };
  const action = async (to: Status) => {
    if (!app.profile) return;
    setError("");
    if (to === "Submitted") {
      const e = validateInspection(
        d,
        t.items.map((i) => i.id),
      );
      if (e.length) {
        setError(e.join("\n"));
        return;
      }
    }
    setBusy(true);
    try {
      const current =
        to === "Submitted" && (dirty || d.revision < 0) ? await save() : d;
      await transition(current, to, app.profile, t, reason);
      const latest = await inspection(d.id);
      setD(latest);
      setSignatures(await inspectionSignatures(latest));
      setLogs(await audit(d.id));
      setDirty(false);
      setSaved(`${statusLabels[to]}แล้ว`);
      app.notify(`${statusLabels[to]}แล้ว`);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <Link
        className="back-link"
        to="/machines"
        onClick={(e) => {
          if (
            dirty &&
            !window.confirm(
              "มีข้อมูลที่ยังไม่บันทึก ต้องการออกจากหน้านี้หรือไม่?",
            )
          )
            e.preventDefault();
        }}
      >
        <ArrowLeft size={16} />
        เครื่องจักรและแบบฟอร์ม
      </Link>
      <PageHead
        eyebrow={`INSPECTION / ${t.formCode}`}
        title={d.machineName}
        description={`${d.assetCode} · แบบฟอร์มเวอร์ชัน ${t.version} · ${t.frequency === "daily" ? "ตรวจประจำวัน" : "ตรวจประจำสัปดาห์"}`}
        action={<Badge status={d.status} />}
      />
      <div ref={errorRef} tabIndex={-1}>
        <ErrorBox message={error} />
      </div>
      {d.inspectionKind === "reinspection" && (
        <div className="identity-note">
          <strong>รายการตรวจซ้ำที่ได้รับอนุมัติ</strong>
          <p>แยกจากผลตรวจปกติ · คำขอ {d.reinspectionRequestId}</p>
          <Link to="/reinspections">ดูเหตุผลและการอนุมัติ</Link>
        </div>
      )}
      {t.printProfile === "unverified" && (
        <div className="identity-note">
          <p>
            Print Setup Required — บันทึกผล ส่งตรวจ และลงนามได้ตามปกติ รูปแบบ
            PDF ต้นฉบับยังรอตรวจ
            ลายเซ็นจะเก็บกับเอกสารโดยยังไม่กำหนดตำแหน่งพิมพ์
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
              });
              setDirty(true);
            }}
          />
        </label>
        <div>
          <span className="muted">ผู้ตรวจเครื่องจักร</span>
          <strong>{d.ownerName || "ยืนยันตัวตนก่อนบันทึก"}</strong>
        </div>
        <div>
          <span className="muted">เวลามาตรฐาน</span>
          <strong>{t.items.reduce((n, i) => n + i.minutes, 0)} นาที</strong>
        </div>
      </section>
      <div className="inspection-progress">
        <div>
          <strong>ความคืบหน้าการตรวจ</strong>
          <span>
            {completed} / {t.items.length} รายการ{" "}
            {abnormal > 0 && <b className="text-red"> · ผิดปกติ {abnormal}</b>}
          </span>
        </div>
        <progress
          aria-label="ความคืบหน้าการตรวจ"
          value={completed}
          max={t.items.length}
        />
      </div>
      {groups.map((g, gi) => (
        <section className="checklist-group" key={g}>
          <div className="group-heading">
            <span>{String.fromCharCode(65 + gi)}</span>
            <h2>{g}</h2>
            <small>{t.items.filter((i) => i.group === g).length} รายการ</small>
          </div>
          {t.items.map(
            (item, i) =>
              item.group === g && (
                <article
                  className={`check-item ${d.results[i].value === "X" ? "has-defect" : ""}`}
                  key={item.id}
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
                    <div className="item-meta">
                      <span>{item.cilt || "—"}</span>
                      <Clock3 size={14} />
                      {item.minutes} นาทีตามมาตรฐาน
                    </div>
                  </div>
                  <div className="item-controls">
                    <span>ผลการตรวจ</span>
                    <div className="result-buttons">
                      <button
                        aria-label={`รายการ ${item.order} ปกติ`}
                        aria-pressed={d.results[i].value === "/"}
                        className={
                          d.results[i].value === "/" ? "selected-normal" : ""
                        }
                        disabled={!editable || busy}
                        onClick={() => change(i, { value: "/" })}
                      >
                        <Check size={19} />
                        ปกติ /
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
                        <X size={19} />
                        ผิดปกติ
                      </button>
                    </div>
                    {d.results[i].value === "X" && (
                      <label className="defect-field">
                        รายละเอียดความผิดปกติ *
                        <textarea
                          required
                          maxLength={2000}
                          value={d.results[i].note}
                          placeholder="อุปกรณ์ / อาการ / สิ่งที่พบ"
                          disabled={!editable || busy}
                          onChange={(e) => change(i, { note: e.target.value })}
                        />
                      </label>
                    )}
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
            <p>
              ลงชื่อด้วยบัญชี Google ที่ได้รับสิทธิ์ ·
              ยืนยันตัวตนใหม่ก่อนดำเนินการ
            </p>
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
            <strong>{d.acknowledgedBy || "รอดำเนินการ"}</strong>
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
                ) : (
                  <div className="signature-placeholder">
                    ยังไม่มี Snapshot ลายเซ็นในขั้นตอนนี้
                  </div>
                )}
              </div>
            );
          })}
        </div>
        <div className="signature-workflow-note">
          <Link className="text-link" to="/signature">
            จัดการลายเซ็นของฉัน →
          </Link>
          <p>
            เมื่อส่งตรวจ รับรอง หรือรับทราบ ระบบจะยืนยันบัญชี Google และเก็บ
            Snapshot ลายเซ็นหลักของบทบาทนั้น
            เอกสารเดิมที่ไม่มีภาพลายเซ็นจะไม่ถูกเติมย้อนหลัง
          </p>
        </div>
        {app.profile && canTransition(d, "Returned", app.profile) && (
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
      <div className="form-actions">
        <div role="status">
          {busy
            ? "กำลังดำเนินการ…"
            : saved ||
              (dirty
                ? "มีการเปลี่ยนแปลงที่ยังไม่บันทึก"
                : d.revision >= 0
                  ? "ข้อมูลจาก Firestore"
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
              canTransition(d, s, app.profile) && (
                <button
                  key={s}
                  className={`button ${s === "Returned" ? "danger" : "primary"}`}
                  disabled={busy || (s === "Returned" && !reason.trim())}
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
    </>
  );
}
