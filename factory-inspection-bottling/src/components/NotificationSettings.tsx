import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Mail, RefreshCw, Save, Send, ShieldCheck } from "lucide-react";
import { verifiedAuthEmails } from "../services/auth-emails";
import { useApp, errorText } from "./AppContext";
import { ErrorBox } from "./UI";
import {
  defaultNotificationSettings,
  notificationSettings,
  saveNotificationSettings,
  notificationUsers,
  notificationHistory,
  requestTestNotification,
  retryNotification,
} from "../services/notifications";
import type { UserProfile } from "../types";
import type {
  NotificationSettings as Settings,
  NotificationRuntime,
  NotificationOutbox,
  NotificationLog,
  VerifiedAuthEmail,
} from "../types/notifications";
const labels = {
  Pending: "รอส่ง",
  Sent: "ส่งแล้ว",
  Failed: "ส่งไม่สำเร็จ",
  Retry: "รอลองใหม่",
};
const stamp = (value?: { toDate(): Date }) =>
  value?.toDate().toLocaleString("th-TH") ?? "—";
export default function NotificationSettings() {
  const app = useApp(),
    p = app.profile;
  const allowed = Boolean(app.cloud && p?.active && p.admin);
  const [settings, setSettings] = useState<Settings>(
    defaultNotificationSettings,
  );
  const [runtime, setRuntime] = useState<NotificationRuntime>({});
  const [users, setUsers] = useState<UserProfile[]>([]);
  const [authEmails, setAuthEmails] = useState<VerifiedAuthEmail[]>([]);
  const [outbox, setOutbox] = useState<NotificationOutbox[]>([]);
  const [logs, setLogs] = useState<NotificationLog[]>([]);
  const [ack, setAck] = useState<Record<string, boolean>>({});
  const [filter, setFilter] = useState("");
  const [loaded, setLoaded] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const reload = useCallback(async () => {
    if (!allowed || !p) return;
    const [value, people, emails, history] = await Promise.all([
      notificationSettings(p),
      notificationUsers(p),
      verifiedAuthEmails(),
      notificationHistory(p),
    ]);
    setSettings({ ...defaultNotificationSettings, ...value.settings });
    setRuntime(value.runtime);
    setUsers(people);
    setAuthEmails(emails);
    setOutbox(history.outbox);
    setLogs(history.logs);
    setLoaded(true);
  }, [allowed, p]);
  const action = async (work: () => Promise<void>) => {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await work();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  useEffect(() => {
    let current = true;
    if (allowed)
      void reload().catch((e) => {
        if (current) setError(errorText(e));
      });
    return () => {
      current = false;
    };
  }, [allowed, reload]);
  const members = (role: string) =>
    users.filter(
      (u) =>
        u.active &&
        (!u.approvalStatus || u.approvalStatus === "approved") &&
        u.roles.includes(role as "reviewer" | "acknowledger"),
    );
  const emailFor = (uid: string) =>
    authEmails.find(
      (e) =>
        e.userId === uid &&
        e.emailVerified &&
        !e.disabled &&
        e.provider === "google.com",
    )?.email;
  const verified =
    (runtime.workerVersion || 0) >= 4 &&
    runtime.authLookupReady === true &&
    runtime.verifiedSender === settings.expectedSenderEmail &&
    runtime.verifiedTestRecipient === settings.testRecipient &&
    Boolean(runtime.lastSuccessfulTestAt);
  const recentHeartbeat =
    runtime.heartbeatAt &&
    Date.now() - runtime.heartbeatAt.toDate().getTime() >= 0 &&
    Date.now() - runtime.heartbeatAt.toDate().getTime() < 15 * 60000;
  const rolesPresent =
    members("reviewer").length > 0 && members("acknowledger").length > 0;
  const recipientHealthRecent =
    runtime.recipientHealthAt &&
    Date.now() - runtime.recipientHealthAt.toDate().getTime() >= 0 &&
    Date.now() - runtime.recipientHealthAt.toDate().getTime() < 15 * 60000;
  const recipientsReady =
    recipientHealthRecent &&
    runtime.recipientHealth?.reviewer === "ready" &&
    runtime.recipientHealth?.acknowledger === "ready";
  const waiting = outbox.filter(
    (r) => r.status === "Pending" || r.status === "Retry",
  ).length;
  const failed = outbox.filter((r) => r.status === "Failed").length;
  const running =
    rolesPresent &&
    recipientsReady &&
    verified &&
    recentHeartbeat &&
    !settings.emergencyStop &&
    !runtime.lastError &&
    runtime.effectiveWorkflowEnabled;
  return (
    <section id="notifications" className="panel notification-settings">
      <div className="panel-heading">
        <div>
          <h2>
            <Mail size={20} /> แจ้งเตือนอีเมลอัตโนมัติ
          </h2>
          <p>
            Gmail ผ่าน Apps Script · กำหนดตรวจคิวทุก 5 นาที
            อาจช้าลงเมื่อมีคิวหรือโควตาจำกัด
          </p>
        </div>
      </div>
      {!allowed ? (
        <div className="settings-body">
          <ShieldCheck size={22} />
          <p>ผู้ดูแลโรงงานดูสถานะ ประวัติ และส่งอีเมลทดสอบได้</p>
        </div>
      ) : (
        <div className="settings-body">
          <ErrorBox message={error} />
          {notice && <div className="success-box">{notice}</div>}
          <button
            className="button"
            disabled={busy}
            onClick={() => void action(reload)}
          >
            <RefreshCw size={16} /> อัปเดตสถานะ
          </button>
          {loaded && (
            <>
              <div
                className={running ? "success-box" : "warning-box"}
                role="status"
              >
                {settings.emergencyStop
                  ? "หยุดแจ้งเตือนฉุกเฉินโดยผู้ดูแล · คิวยังคงอยู่"
                  : !verified
                    ? "ระบบแจ้งเตือนยังไม่พร้อม กรุณาตรวจรายละเอียดด้านล่างหรือติดต่อผู้ดูแล"
                    : !rolesPresent
                      ? "ยังมีบทบาทที่ไม่มีผู้รับ กรุณาอนุมัติและกำหนดผู้ตรวจสอบ/ผู้รับทราบ"
                      : !recentHeartbeat
                        ? "ไม่พบการทำงานของ Worker ในช่วง 15 นาทีที่ผ่านมา"
                        : !recipientsReady
                          ? "ระบบแจ้งเตือนยังไม่พร้อม: รอตรวจบัญชีผู้รับที่ได้รับอนุมัติ"
                          : running
                            ? "พร้อมส่งอีเมลอัตโนมัติ · ตรวจบัญชีผู้รับอีกครั้งก่อนส่ง"
                            : runtime.workflowReadinessError ||
                              "รอ Worker ตรวจความพร้อมรอบถัดไป"}
              </div>
              <ErrorBox
                message={runtime.lastError || runtime.authLookupError || ""}
              />
              {runtime.adminAlert && (
                <div
                  className="error-box notification-admin-alert"
                  role="alert"
                >
                  <strong>ผู้ดูแลต้องตรวจสอบ: {runtime.adminAlert}</strong>
                  <p>
                    Event ID: {runtime.adminAlertEventId} ·{" "}
                    {stamp(runtime.adminAlertAt)}
                  </p>
                  <p>
                    ตรวจผู้ใช้งานและประวัติด้านล่าง
                    รายการนี้ยังไม่ถือว่าส่งสำเร็จ
                  </p>
                </div>
              )}
              <dl>
                <div>
                  <dt>Worker ทำงานล่าสุด</dt>
                  <dd>
                    {stamp(runtime.heartbeatAt)} · รุ่น{" "}
                    {runtime.workerVersion ?? "—"}
                  </dd>
                </div>
                <div>
                  <dt>ส่งทดสอบสำเร็จล่าสุด</dt>
                  <dd>{stamp(runtime.lastSuccessfulTestAt)}</dd>
                </div>
                <div>
                  <dt>การเชื่อมต่อฐานข้อมูลของหน้านี้</dt>
                  <dd>อ่านสถานะได้</dd>
                </div>
                <div>
                  <dt>สิทธิ์ตรวจบัญชี Google</dt>
                  <dd>
                    {runtime.authLookupReady === true
                      ? "ตรวจผ่าน"
                      : runtime.authLookupReady === false
                        ? "ตรวจไม่ผ่าน"
                        : "ยังไม่มีผลตรวจ"}
                  </dd>
                </div>
                <div>
                  <dt>ผู้รับจากการตรวจบัญชีล่าสุด</dt>
                  <dd>
                    {recipientsReady
                      ? "พบผู้ตรวจสอบและผู้รับทราบ"
                      : "ยังตรวจไม่ครบหรือผลตรวจหมดอายุ"}{" "}
                    · {stamp(runtime.recipientHealthAt)}
                  </dd>
                </div>
                <div>
                  <dt>Gmail ผู้ส่ง</dt>
                  <dd>
                    {verified
                      ? "เคยส่งทดสอบผ่านด้วยบัญชีที่ตั้งไว้"
                      : "ยังไม่มีผลทดสอบที่ตรงค่าปัจจุบัน"}
                  </dd>
                </div>
                <div>
                  <dt>คิว 50 รายการล่าสุด</dt>
                  <dd>
                    รอส่ง/รอลองใหม่ {waiting} · ส่งไม่สำเร็จ {failed}
                  </dd>
                </div>
              </dl>
              <p className="muted">
                สถานะพร้อมหมายถึงตรวจครบทั้งสองบทบาท
                แต่แต่ละเหตุการณ์ยังตรวจผู้รับแยกกัน
                การทำงานล่าสุดไม่ยืนยันตาราง Trigger
                หรือการรับอีเมลในกล่องขาเข้า กรุณาตรวจ Trigger และ Inbox ด้วย
              </p>
              <p>
                กำหนดบทบาทครั้งเดียวที่{" "}
                <Link className="text-link" to="/settings/users">
                  จัดการผู้ใช้งาน
                </Link>{" "}
                ผู้รับไม่ต้องกำหนดแยกตามเครื่องจักร
              </p>
              <ul>
                <li>Submit พบ X → ผู้ตรวจสอบทุกบัญชีที่ได้รับอนุมัติ</li>
                <li>
                  Submit ปกติ → ไม่ส่งอีเมล เอกสารยังอยู่ใน Dashboard ผู้ตรวจสอบ
                </li>
                <li>รับรอง Reviewed → ผู้รับทราบทุกบัญชีที่ได้รับอนุมัติ</li>
                <li>ส่งกลับ Returned → เจ้าหน้าที่เจ้าของเอกสารตาม UID</li>
              </ul>
              <div className="table-scroll">
                <table>
                  <thead>
                    <tr>
                      <th>บทบาทผู้รับ</th>
                      <th>บัญชีที่ Active และได้รับอนุมัติ</th>
                      <th>อีเมล Google</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(
                      [
                        ["reviewer", "ผู้ตรวจสอบ"],
                        ["acknowledger", "ผู้รับทราบ"],
                      ] as const
                    ).map(([role, label]) =>
                      members(role).length ? (
                        members(role).map((u) => (
                          <tr key={`${role}-${u.uid}`}>
                            <td>{label}</td>
                            <td>{u.name}</td>
                            <td>
                              {emailFor(u.uid) ||
                                "รอข้อมูลจากการเข้าสู่ระบบ · Worker จะตรวจบัญชีจริงก่อนส่ง"}
                            </td>
                          </tr>
                        ))
                      ) : (
                        <tr key={role}>
                          <td>{label}</td>
                          <td colSpan={2}>
                            ยังไม่มีผู้รับ
                            กรุณาอนุมัติและกำหนดบทบาทในหน้าผู้ใช้งาน
                          </td>
                        </tr>
                      ),
                    )}
                  </tbody>
                </table>
              </div>
              <p className="muted">
                อีเมลในตารางเป็นข้อมูลจากการเข้าสู่ระบบล่าสุด การส่งจริงอ่าน
                Firebase Authentication ใหม่ตาม UID
                และไม่ใช้อีเมลที่กรอกในโปรไฟล์
              </p>
              <details>
                <summary>Advanced Settings · ผู้ดูแล</summary>
                <div className="form-grid">
                  <label>
                    <input
                      type="checkbox"
                      checked={settings.emergencyStop === true}
                      onChange={(e) =>
                        setSettings({
                          ...settings,
                          emergencyStop: e.target.checked,
                        })
                      }
                    />{" "}
                    หยุดแจ้งเตือน Workflow ฉุกเฉิน (เก็บคิวไว้)
                  </label>
                  <label>
                    บัญชี Gmail ผู้ส่ง
                    <input
                      type="email"
                      value={settings.expectedSenderEmail}
                      onChange={(e) =>
                        setSettings({
                          ...settings,
                          expectedSenderEmail: e.target.value,
                        })
                      }
                    />
                  </label>
                  <label>
                    อีเมลสำหรับทดสอบระบบ
                    <input
                      type="email"
                      value={settings.testRecipient}
                      onChange={(e) =>
                        setSettings({
                          ...settings,
                          testRecipient: e.target.value,
                        })
                      }
                    />
                  </label>
                  <label>
                    ที่อยู่เว็บแอป
                    <input
                      type="url"
                      value={settings.appBaseUrl}
                      onChange={(e) =>
                        setSettings({ ...settings, appBaseUrl: e.target.value })
                      }
                    />
                  </label>
                </div>
                <p>
                  เมื่อเปลี่ยนผู้ส่ง ต้องให้บัญชีนั้นอนุญาต Apps Script
                  และส่งทดสอบสำเร็จก่อน ระบบจะเริ่มอัตโนมัติเมื่อพร้อม
                </p>
                <button
                  className="button primary"
                  disabled={busy}
                  onClick={() =>
                    void action(async () => {
                      if (!p) return;
                      await saveNotificationSettings(settings, p);
                      await reload();
                      setNotice(
                        "บันทึกแล้ว Worker จะใช้ค่ารอบถัดไปภายในประมาณ 5 นาที",
                      );
                    })
                  }
                >
                  <Save size={16} /> บันทึกการตั้งค่า
                </button>
                <button
                  className="button"
                  disabled={busy}
                  onClick={() =>
                    void action(async () => {
                      if (!p) return;
                      await requestTestNotification(p);
                      await reload();
                      setNotice(
                        "เข้าคิวทดสอบแล้ว รอ Apps Script ประมาณ 5 นาทีแล้วอัปเดตสถานะ",
                      );
                    })
                  }
                >
                  <Send size={16} /> ส่งอีเมลทดสอบตามค่าที่บันทึก
                </button>
              </details>
              <h3>คิวแจ้งเตือนล่าสุด</h3>
              <label>
                สถานะ
                <select
                  value={filter}
                  onChange={(e) => setFilter(e.target.value)}
                >
                  <option value="">ทั้งหมด</option>
                  {Object.entries(labels).map(([key, label]) => (
                    <option key={key} value={key}>
                      {label}
                    </option>
                  ))}
                </select>
              </label>
              <div className="table-scroll">
                <table>
                  <thead>
                    <tr>
                      <th>เหตุการณ์ / เอกสาร</th>
                      <th>สถานะ</th>
                      <th>ผู้รับ / ข้อผิดพลาด</th>
                      <th>การจัดการ</th>
                    </tr>
                  </thead>
                  <tbody>
                    {outbox
                      .filter((r) => !filter || r.status === filter)
                      .map((r) => (
                        <tr key={r.id}>
                          <td>
                            {r.eventType}
                            <br />
                            {r.inspectionId ? (
                              <Link
                                to={`/inspect/${encodeURIComponent(r.inspectionId)}`}
                              >
                                {r.inspectionId}
                              </Link>
                            ) : (
                              "ทดสอบ"
                            )}
                            <br />
                            <small>{r.eventId}</small>
                          </td>
                          <td>
                            {labels[r.status]} · ครั้งที่ {r.attempts}
                            <br />
                            {stamp(r.sentAt || r.createdAt)}
                          </td>
                          <td>
                            {r.recipientEmails?.join(", ") || "—"}
                            {r.lastError && (
                              <p>
                                {r.errorCode}: {r.lastError}
                              </p>
                            )}
                            {r.recipientBindings?.map((b, i) => (
                              <small key={`${b.uid}-${i}`}>
                                {b.role} · {b.uid} → {b.email}
                                <br />
                              </small>
                            ))}
                          </td>
                          <td>
                            {r.status === "Failed" && r.retryAllowed && (
                              <>
                                {r.uncertain && (
                                  <label>
                                    <input
                                      type="checkbox"
                                      checked={ack[r.id] || false}
                                      onChange={(e) =>
                                        setAck({
                                          ...ack,
                                          [r.id]: e.target.checked,
                                        })
                                      }
                                    />{" "}
                                    ตรวจกล่อง Sent ด้วย Event ID แล้ว
                                    และยอมรับความเสี่ยงส่งซ้ำ
                                  </label>
                                )}
                                <button
                                  className="button"
                                  disabled={busy || (r.uncertain && !ack[r.id])}
                                  onClick={() =>
                                    void action(async () => {
                                      if (!p) return;
                                      await retryNotification(
                                        r,
                                        p,
                                        Boolean(ack[r.id]),
                                      );
                                      await reload();
                                    })
                                  }
                                >
                                  เข้าคิวส่งอีกครั้ง
                                </button>
                              </>
                            )}
                          </td>
                        </tr>
                      ))}
                    {!outbox.length && (
                      <tr>
                        <td colSpan={4}>ยังไม่มีรายการแจ้งเตือน</td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
              <h3>ประวัติการส่งล่าสุด</h3>
              <div className="table-scroll">
                <table>
                  <thead>
                    <tr>
                      <th>เวลา / Event ID</th>
                      <th>ผลการส่ง</th>
                      <th>ผู้รับ / รายละเอียด</th>
                    </tr>
                  </thead>
                  <tbody>
                    {logs.map((r) => (
                      <tr key={r.id}>
                        <td>
                          {stamp(r.at)}
                          <br />
                          <small>{r.eventId}</small>
                        </td>
                        <td>
                          {r.eventType} · {r.status}
                          <br />
                          ครั้งที่ {r.attempt}
                        </td>
                        <td>
                          {r.recipientEmails?.join(", ")}
                          <br />
                          {r.subject || r.errorMessage}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </div>
      )}
    </section>
  );
}
