import { currentForms, formEdition } from "../lib/form-audience";
import { formPeriodLabel } from "../lib/workflow";
import { hasWorkflowRole } from "../lib/access";
import { useEffect, useState } from "react";
import { CircleCheck, Factory } from "lucide-react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { useApp, errorText } from "./AppContext";
import { ErrorBox, Loading, PageHead } from "./UI";
import { SelectedMachine } from "./MachinePhoto";
import SignatureReminder from "./SignatureReminder";
import {
  activeFormVersions,
  inspection,
  newInspection,
  saveDraft,
  templateVersions,
} from "../services/repository";
import {
  inspectionSlot,
  requestReinspection,
} from "../services/inspection-slots";
import { localDate, statusLabels } from "../lib/workflow";
import type { Inspection, TemplateVersion } from "../types";
import type { InspectionSlot } from "../types/inspection-slot";
export default function InspectionStart() {
  const app = useApp(),
    p = app.profile,
    navigate = useNavigate(),
    [params] = useSearchParams();
  const [machineId, setMachineId] = useState(
    params.get("machine") || app.machines[0]?.id || "",
  );
  const [date, setDate] = useState(localDate());
  const [manualDate, setManualDate] = useState(false);
  const [repairDate, setRepairDate] = useState(localDate());
  const [forms, setForms] = useState<TemplateVersion[]>([]),
    [formId, setFormId] = useState("");
  const [pickMachine, setPickMachine] = useState(false),
    [machineQuery, setMachineQuery] = useState("");
  const [loadedFormsMachine, setLoadedFormsMachine] = useState<string>();
  const [slot, setSlot] = useState<InspectionSlot | null>(null),
    [existing, setExisting] = useState<Inspection | null>(null);
  const [checking, setChecking] = useState(true),
    [ready, setReady] = useState(false),
    [busy, setBusy] = useState(false);
  const [error, setError] = useState(""),
    [reason, setReason] = useState("");
  const machine = app.machines.find((m) => m.id === machineId),
    form = forms.find((f) => f.id === formId && f.machineId === machineId);
  const loadingForms = Boolean(
    app.cloud && machine && machine.id !== loadedFormsMachine,
  );
  useEffect(() => {
    if (manualDate) return;
    const timer = window.setInterval(() => setDate(localDate()), 30000);
    return () => window.clearInterval(timer);
  }, [manualDate]);
  useEffect(() => {
    let active = true;
    setForms([]);
    setLoadedFormsMachine(undefined);
    setReady(false);
    if (!machine || !app.cloud) return;
    const m = machine;
    void Promise.all([templateVersions(m.id), activeFormVersions(m.id)])
      .then(([values, activeVersions]) => {
        if (active) {
          const workspace = app.workspace;
          // One list per role, daily first, then weekly, monthly and TBM; newer edition first.
          const order = ["daily", "weekly", "monthly", "tbm"];
          const available = (
            workspace === "operator" || workspace === "technician"
              ? currentForms(values, workspace, activeVersions)
              : []
          ).sort(
            (a, b) =>
              order.indexOf(a.frequency) - order.indexOf(b.frequency) ||
              (a.formFamily || "").localeCompare(b.formFamily || "") ||
              formEdition(b).localeCompare(formEdition(a)),
          );
          const first =
            available.find((t) => t.id === m.templateVersionId) ?? available[0];
          setForms(available);
          setFormId(first?.id || "");
        }
      })
      .catch((e) => {
        if (active) {
          setError(errorText(e));
          setChecking(false);
        }
      })
      .finally(() => {
        if (active) setLoadedFormsMachine(m.id);
      });
    return () => {
      active = false;
    };
  }, [machine, app.cloud, app.workspace]);
  useEffect(() => {
    let active = true;
    setReady(false);
    setChecking(true);
    setSlot(null);
    setExisting(null);
    setError("");
    if (!form || !p || !app.cloud) {
      setChecking(false);
      return;
    }
    void (async () => {
      try {
        const s = await inspectionSlot(machineId, form, date);
        let d: Inspection | null = null;
        if (s?.inspectionId) {
          try {
            d = await inspection(s.inspectionId);
          } catch (e) {
            if ((e as { code?: string }).code !== "permission-denied") throw e;
          }
        }
        if (active) {
          setSlot(s);
          setExisting(d);
          setReady(true);
        }
      } catch (e) {
        if (active) setError(errorText(e));
      } finally {
        if (active) setChecking(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [machineId, form, date, p, app.cloud]);
  const start = async () => {
    if (!machine || !form || !p || !ready || slot) return;
    if (!manualDate && date !== localDate()) {
      setReady(false);
      setDate(localDate());
      return;
    }
    setBusy(true);
    setError("");
    try {
      const d = newInspection(machine, form, p, date);
      await saveDraft(d, p, form);
      navigate(`/inspect/${encodeURIComponent(d.id)}`, { replace: true });
    } catch (e) {
      setError(
        `${errorText(e)} หากเป็นปัญหาเครือข่าย ให้ตรวจสถานะอีกครั้งก่อนเริ่มใหม่`,
      );
      setReady(false);
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <Link className="back-link" to="/work">
        ‹ งานของฉัน
      </Link>
      <PageHead
        eyebrow=" "
        title="เริ่มตรวจเครื่องจักร"
        description="เลือกเครื่อง แบบฟอร์ม และวันที่ตรวจ"
      />
      <SignatureReminder uid={p?.uid} role={p ? "operator" : null} />
      <div className="inspection-start">
        <section className="panel user-panel inspection-start-form">
          <h2>ข้อมูลการตรวจ</h2>
          <div className="form-grid">
            <fieldset className="pick-field">
              <legend>เครื่องจักร</legend>
              {machine && !pickMachine && (
                <button
                  type="button"
                  className="pick-card on"
                  disabled={busy}
                  onClick={() => setPickMachine(true)}
                >
                  <Factory size={22} aria-hidden="true" />
                  <span>
                    <strong>{machine.name}</strong>
                    <small>{machine.assetCode}</small>
                  </span>
                  <em>เปลี่ยนเครื่อง</em>
                </button>
              )}
              {(pickMachine || !machine) && (
                <>
                  <input
                    type="search"
                    className="pick-search"
                    placeholder="ค้นหาชื่อหรือรหัสเครื่อง"
                    value={machineQuery}
                    onChange={(e) => setMachineQuery(e.target.value)}
                  />
                  <div className="pick-list" role="radiogroup" aria-label="เครื่องจักร">
                    {app.machines
                      .filter((m) =>
                        `${m.name} ${m.assetCode}`
                          .toLowerCase()
                          .includes(machineQuery.trim().toLowerCase()),
                      )
                      .map((m) => (
                        <button
                          type="button"
                          role="radio"
                          aria-checked={m.id === machineId}
                          key={m.id}
                          className={`pick-card${m.id === machineId ? " on" : ""}`}
                          disabled={busy}
                          onClick={() => {
                            setMachineId(m.id);
                            setPickMachine(false);
                            setMachineQuery("");
                          }}
                        >
                          <Factory size={20} aria-hidden="true" />
                          <span>
                            <strong>{m.name}</strong>
                            <small>{m.assetCode}</small>
                          </span>
                          {m.id === machineId && <CircleCheck size={20} aria-hidden="true" />}
                        </button>
                      ))}
                  </div>
                </>
              )}
            </fieldset>
            <fieldset className="pick-field">
              <legend>แบบฟอร์ม</legend>
              {!forms.length ? (
                <p className="pick-empty">
                  {loadingForms ? "กำลังโหลดแบบฟอร์ม…" : "ยังไม่มีแบบฟอร์มสำหรับบทบาทนี้"}
                </p>
              ) : (
                <div className="pick-tiles" role="radiogroup" aria-label="แบบฟอร์ม">
                  {forms.map((t) => (
                    <button
                      type="button"
                      role="radio"
                      aria-checked={t.id === formId}
                      key={t.id}
                      className={`pick-tile${t.id === formId ? " on" : ""}`}
                      disabled={busy}
                      onClick={() => setFormId(t.id)}
                    >
                      <strong>{formPeriodLabel(t.formFamily, t.frequency)}</strong>
                      <small>
                        {formEdition(t)} · {t.formCode}
                      </small>
                    </button>
                  ))}
                </div>
              )}
            </fieldset>
            <label>
              วันที่ตรวจ (เวลาไทย)
              <input
                type="date"
                value={date}
                disabled={busy}
                onChange={(e) => {
                  setManualDate(true);
                  setDate(e.target.value);
                }}
              />
            </label>
          </div>
          <ErrorBox message={error} />
          {checking || loadingForms ? (
            <Loading />
          ) : !app.cloud || !p ? (
            <p>กรุณาเข้าสู่ระบบ Google เพื่อเริ่มตรวจและตรวจสอบรายการซ้ำ</p>
          ) : (
            ready && (
              <>
                {slot ? (
                  <div className="identity-note" role="status">
                    <h2>เครื่องจักรนี้มีรายการตรวจของวันที่เลือกแล้ว</h2>
                    <p>
                      {machine?.name} · {date} ·{" "}
                      {slot.status === "Conflict"
                        ? "พบข้อมูลเดิมซ้ำ รอผู้ดูแลตรวจสอบ"
                        : statusLabels[slot.status]}
                    </p>
                    <p>
                      ผู้ตรวจ:{" "}
                      {existing?.ownerName || "จำกัดการแสดงตามสิทธิ์ของบัญชี"}
                    </p>
                    {existing && (
                      <Link
                        className="button primary"
                        to={`/inspect/${encodeURIComponent(existing.id)}`}
                      >
                        {existing.ownerUid === p.uid &&
                        ["Draft", "Returned"].includes(existing.status)
                          ? "ตรวจต่อ"
                          : "ดูรายการเดิม"}
                      </Link>
                    )}
                    {hasWorkflowRole(p, "operator") &&
                      slot.status !== "Conflict" && (
                        <details>
                          <summary>ขอตรวจซ้ำ / ตรวจหลังซ่อม</summary>
                          <label>
                            วันที่ตรวจซ้ำจริง (เวลาไทย)
                            <input
                              type="date"
                              value={repairDate}
                              onChange={(e) => setRepairDate(e.target.value)}
                            />
                          </label>
                          <label>
                            เหตุผลที่ต้องตรวจซ้ำ
                            <textarea
                              maxLength={2000}
                              value={reason}
                              onChange={(e) => setReason(e.target.value)}
                            />
                          </label>
                          <p>
                            ผู้ตรวจสอบหรือผู้ดูแลคนอื่นต้องอนุมัติก่อน
                            เอกสารเดิมจะยังคงอยู่
                          </p>
                          <button
                            className="button"
                            disabled={busy || !reason.trim()}
                            onClick={() => {
                              setBusy(true);
                              setError("");
                              void requestReinspection(
                                slot,
                                reason,
                                p,
                                repairDate,
                              )
                                .then(() => navigate("/reinspections"))
                                .catch((e) => setError(errorText(e)))
                                .finally(() => setBusy(false));
                            }}
                          >
                            ส่งคำขออนุมัติตรวจซ้ำ
                          </button>
                        </details>
                      )}
                  </div>
                ) : (
                  <>
                    <p>ยังไม่มีรายการตรวจของเครื่องจักร ประเภท และวันที่นี้</p>
                    <button
                      className="button primary"
                      disabled={
                        busy ||
                        !machine?.active ||
                        !hasWorkflowRole(p, "operator")
                      }
                      onClick={() => void start()}
                    >
                      {busy ? "กำลังเปิดรายการ…" : "เริ่มตรวจ"}
                    </button>
                  </>
                )}
              </>
            )
          )}
          {!ready && app.cloud && p && !checking && Boolean(form) && (
            <button className="button" onClick={() => window.location.reload()}>
              ตรวจสถานะอีกครั้ง
            </button>
          )}
          <p>
            <Link className="text-link" to="/reinspections">
              คำขอตรวจซ้ำ / รายการที่ค้าง
            </Link>
          </p>
        </section>
        {machine && <SelectedMachine machine={machine} />}
      </div>
    </>
  );
}
