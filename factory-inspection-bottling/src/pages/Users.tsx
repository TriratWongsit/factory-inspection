import { useEffect, useMemo, useState } from "react";
import { Check, ChevronDown, RefreshCw, Search, ShieldCheck, X } from "lucide-react";
import { verifiedAuthEmails } from "../services/auth-emails";
import type { VerifiedAuthEmail } from "../types/notifications";
import { useApp, errorText } from "../components/AppContext";
import { userPage, changeUserAccess, accessLogs } from "../services/users";
import { PageHead, ErrorBox, Empty } from "../components/UI";
import { workspaceLabels } from "../lib/access";
import {
  accountState,
  accountStateHints,
  accountStateLabels,
  describeAccessChange,
  editableRoles,
  matchPreset,
  roleDescriptions,
  rolePresets,
  rolesSummary,
  withAccountState,
  withPreset,
  type AccountState,
} from "../lib/user-access";
import type { UserProfile } from "../types";

type Filter = AccountState | "all";
type Log = Awaited<ReturnType<typeof accessLogs>>[number] & {
  actorUid?: string;
  targetUid?: string;
  before?: Partial<UserProfile>;
  after?: Partial<UserProfile>;
  at?: { toDate?: () => Date };
};
const states: AccountState[] = ["pending", "active", "suspended", "rejected"];
// First consonant, skipping Thai leading vowels (เ แ โ ใ ไ).
const initials = (name: string) =>
  name.trim().replace(/^[\u0e40-\u0e44]/, "").charAt(0) || "?";

export default function Users() {
  const app = useApp(),
    [googleEmails, setGoogleEmails] = useState<VerifiedAuthEmail[]>([]),
    [rows, setRows] = useState<UserProfile[]>([]),
    [selected, setSelected] = useState<UserProfile | null>(null),
    [original, setOriginal] = useState<UserProfile | null>(null),
    [search, setSearch] = useState(""),
    [filter, setFilter] = useState<Filter>("all"),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false),
    [loaded, setLoaded] = useState(false),
    [logs, setLogs] = useState<Log[]>([]),
    [cursor, setCursor] =
      useState<Awaited<ReturnType<typeof userPage>>["cursor"]>(),
    [more, setMore] = useState(false);
  const load = async (next = false) => {
    setBusy(true);
    setError("");
    try {
      const [page, history, authValues] = await Promise.all([
        userPage(next ? cursor : undefined),
        accessLogs(),
        verifiedAuthEmails().catch(() => googleEmails),
      ]);
      setRows((old) => (next ? [...old, ...page.users] : page.users));
      setCursor(page.cursor);
      setMore(page.more);
      setLogs(history as Log[]);
      setGoogleEmails(authValues);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
      setLoaded(true);
    }
  };
  useEffect(() => {
    void load();
    // Load once; later refreshes are explicit so edits stay visible.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const emailOf = (p: UserProfile) =>
    googleEmails.find((g) => g.userId === p.uid && g.emailVerified && !g.disabled)
      ?.email ||
    p.email ||
    "";
  const nameOf = (uid?: string) =>
    rows.find((r) => r.uid === uid)?.name || (uid ? uid.slice(0, 8) + "…" : "-");
  const counts = useMemo(() => {
    const c: Record<Filter, number> = { all: rows.length, pending: 0, active: 0, suspended: 0, rejected: 0 };
    for (const p of rows) c[accountState(p)]++;
    return c;
  }, [rows]);
  const visible = rows.filter(
    (p) =>
      (filter === "all" || accountState(p) === filter) &&
      `${p.name} ${emailOf(p)} ${p.department || ""} ${p.uid}`
        .toLowerCase()
        .includes(search.trim().toLowerCase()),
  );
  const dirty =
    selected && original && JSON.stringify(selected) !== JSON.stringify(original);
  const open = async (p: UserProfile) => {
    if (dirty && !(await app.confirm({ title: "ทิ้งการแก้ไขที่ยังไม่บันทึก?", confirmLabel: "ทิ้งการแก้ไข", danger: true })))
      return;
    const copy = {
      ...p,
      roles: [...p.roles],
      reviewAudiences: [...(p.reviewAudiences || [])],
      machineIds: [...(p.machineIds || [])],
      approvalStatus: p.approvalStatus || "approved",
    } as UserProfile;
    setSelected(copy);
    setOriginal(copy);
    setError("");
  };
  const close = async () => {
    if (dirty && !(await app.confirm({ title: "ทิ้งการแก้ไขที่ยังไม่บันทึก?", confirmLabel: "ทิ้งการแก้ไข", danger: true })))
      return;
    setSelected(null);
    setOriginal(null);
  };
  const save = async () => {
    if (!selected || !app.profile) return;
    if (accountState(selected) === "active" && !selected.roles.length && !selected.admin) {
      setError("เลือกหน้าที่อย่างน้อย 1 อย่าง หรือเปลี่ยนสถานะเป็นระงับ");
      return;
    }
    setBusy(true);
    setError("");
    try {
      await changeUserAccess(app.profile, selected);
      app.notify(`บันทึกสิทธิ์ของ ${selected.name} แล้ว`);
      setSelected(null);
      setOriginal(null);
      await load();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  const preset = selected ? matchPreset(selected) : null;
  const state = selected ? accountState(selected) : "active";
  return (
    <>
      <PageHead
        title="ผู้ใช้งานและสิทธิ์"
        description="อนุมัติบัญชีใหม่ และกำหนดว่าแต่ละคนทำหน้าที่อะไรในระบบ"
      />
      <ErrorBox message={selected ? "" : error} />
      <div className={selected ? "users-layout has-panel" : "users-layout"}>
        <section className="card user-panel users-list" aria-label="รายชื่อผู้ใช้งาน">
          <div className="users-toolbar">
            <label className="users-search">
              <Search size={16} aria-hidden="true" />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="ค้นหาชื่อ อีเมล หรือแผนก"
                aria-label="ค้นหาผู้ใช้งาน"
              />
            </label>
            <button className="button small" disabled={busy} onClick={() => void load()} aria-label="โหลดรายชื่อใหม่" title="โหลดรายชื่อใหม่">
              <RefreshCw size={16} className={busy ? "spin" : ""} />
            </button>
          </div>
          <div className="users-filters" role="group" aria-label="กรองตามสถานะ">
            {(["all", ...states] as Filter[]).map((f) => (
              <button
                key={f}
                className={filter === f ? "users-filter on" : "users-filter"}
                aria-pressed={filter === f}
                onClick={() => setFilter(f)}
              >
                {f === "all" ? "ทั้งหมด" : accountStateLabels[f]}
                <span>{counts[f]}</span>
              </button>
            ))}
          </div>
          {counts.pending > 0 && filter !== "pending" && (
            <button className="users-pending-note" onClick={() => setFilter("pending")}>
              มี {counts.pending} บัญชีรออนุมัติ · ดูรายการ
            </button>
          )}
          {loaded && !visible.length ? (
            <Empty title="ไม่พบผู้ใช้งาน">ลองเปลี่ยนคำค้นหรือตัวกรองสถานะ</Empty>
          ) : (
            <ul className="users-rows">
              {visible.map((p) => {
                const s = accountState(p);
                return (
                  <li key={p.uid}>
                    <button
                      className={selected?.uid === p.uid ? "users-row on" : "users-row"}
                      onClick={() => void open(p)}
                      aria-current={selected?.uid === p.uid}
                    >
                      <span className="users-avatar" aria-hidden="true">{initials(p.name)}</span>
                      <span className="users-row-main">
                        <strong>{p.name}</strong>
                        <small>{rolesSummary(p)}</small>
                        {emailOf(p) && <small className="users-email">{emailOf(p)}</small>}
                      </span>
                      <span className={`users-state ${s}`}>{accountStateLabels[s]}</span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
          {more && (
            <button className="button" disabled={busy} onClick={() => void load(true)}>
              โหลดเพิ่ม
            </button>
          )}
        </section>

        {selected && (
          <section className="card user-panel users-editor" aria-label={`แก้ไขสิทธิ์ของ ${selected.name}`}>
            <header className="users-editor-head">
              <span className="users-avatar large" aria-hidden="true">{initials(selected.name)}</span>
              <div>
                <h2>{selected.name}</h2>
                <small>{emailOf(selected) || "ยังไม่มีอีเมล Google ที่ยืนยัน"}</small>
              </div>
              <button className="icon-button" onClick={() => void close()} aria-label="ปิด">
                <X size={20} />
              </button>
            </header>
            <ErrorBox message={error} />

            <fieldset className="users-block">
              <legend>สถานะบัญชี</legend>
              <div className="users-segment" role="radiogroup">
                {states.map((s) => (
                  <label key={s} className={state === s ? "on" : ""}>
                    <input
                      type="radio"
                      name="account-state"
                      checked={state === s}
                      onChange={() => setSelected(withAccountState(selected, s))}
                    />
                    {accountStateLabels[s]}
                  </label>
                ))}
              </div>
              <p className="users-hint">{accountStateHints[state]}</p>
            </fieldset>

            <fieldset className="users-block">
              <legend>ตำแหน่งงาน</legend>
              <div className="users-presets">
                {rolePresets.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    className={preset?.id === p.id ? "users-preset on" : "users-preset"}
                    aria-pressed={preset?.id === p.id}
                    onClick={() => setSelected(withPreset(selected, p))}
                  >
                    {preset?.id === p.id && <Check size={14} aria-hidden="true" />}
                    <strong>{p.label}</strong>
                    <small>{p.hint}</small>
                  </button>
                ))}
              </div>
              {!preset && selected.roles.length > 0 && (
                <p className="users-hint">กำหนดเอง: {rolesSummary({ ...selected, admin: false })}</p>
              )}
              <details className="users-details" open={!preset && selected.roles.length > 0}>
                <summary>
                  ปรับหน้าที่ละเอียด <ChevronDown size={16} aria-hidden="true" />
                </summary>
                <div className="users-roles">
                  {editableRoles.map((role) => (
                    <label key={role} className={selected.roles.includes(role) ? "users-role on" : "users-role"}>
                      <input
                        type="checkbox"
                        checked={selected.roles.includes(role)}
                        disabled={!selected.roles.includes(role) && selected.roles.length >= 3}
                        onChange={(e) =>
                          setSelected({
                            ...selected,
                            roles: e.target.checked
                              ? [...selected.roles, role]
                              : selected.roles.filter((r) => r !== role),
                          })
                        }
                      />
                      <span>
                        <strong>{workspaceLabels[role]}</strong>
                        <small>{roleDescriptions[role]}</small>
                      </span>
                    </label>
                  ))}
                </div>
                {selected.roles.includes("reviewer") && (
                  <div className="users-scope">
                    <span>ผู้ตรวจสอบรับงานของ</span>
                    <div className="users-segment">
                      {(
                        [
                          ["all", "ทุกฝ่าย", []],
                          ["production", "ฝ่ายผลิต (OP)", ["production"]],
                          ["maintenance", "ฝ่ายช่าง", ["maintenance"]],
                        ] as const
                      ).map(([key, label, scope]) => {
                        const current = selected.reviewAudiences || [];
                        const on = key === "all" ? current.length !== 1 : current.length === 1 && current[0] === key;
                        return (
                          <label key={key} className={on ? "on" : ""}>
                            <input
                              type="radio"
                              name="review-scope"
                              checked={on}
                              onChange={() => setSelected({ ...selected, reviewAudiences: [...scope] })}
                            />
                            {label}
                          </label>
                        );
                      })}
                    </div>
                  </div>
                )}
                <p className="users-hint">เลือกได้สูงสุด 3 หน้าที่ต่อบัญชี</p>
              </details>
            </fieldset>

            <fieldset className="users-block">
              <legend>ข้อมูลทั่วไป</legend>
              <div className="form-grid">
                <label>
                  ชื่อที่แสดง
                  <input value={selected.name} onChange={(e) => setSelected({ ...selected, name: e.target.value })} />
                </label>
                <label>
                  แผนก
                  <input
                    value={selected.department || ""}
                    placeholder="ฝ่ายช่าง"
                    onChange={(e) => setSelected({ ...selected, department: e.target.value })}
                  />
                </label>
              </div>
              <details className="users-details">
                <summary>
                  เครื่องจักรที่รับผิดชอบ · {selected.machineIds?.length ? `${selected.machineIds.length} เครื่อง` : "ไม่ระบุ"}
                  <ChevronDown size={16} aria-hidden="true" />
                </summary>
                <div className="button-row">
                  <button type="button" className="button small" onClick={() => setSelected({ ...selected, machineIds: app.machines.map((m) => m.id) })}>
                    เลือกทั้งหมด
                  </button>
                  <button type="button" className="button small" onClick={() => setSelected({ ...selected, machineIds: [] })}>
                    ล้าง
                  </button>
                </div>
                <div className="users-machines">
                  {app.machines.map((m) => (
                    <label className="session-choice" key={m.id}>
                      <input
                        type="checkbox"
                        checked={selected.machineIds?.includes(m.id) || false}
                        onChange={(e) =>
                          setSelected({
                            ...selected,
                            machineIds: e.target.checked
                              ? [...(selected.machineIds || []), m.id]
                              : (selected.machineIds || []).filter((id) => id !== m.id),
                          })
                        }
                      />
                      {m.name}
                    </label>
                  ))}
                </div>
                <p className="users-hint">ใช้บอกว่าใครดูแลเครื่องไหน ไม่ได้จำกัดสิทธิ์การกรอกหรือลงนาม</p>
              </details>
              <details className="users-details">
                <summary>
                  ขั้นสูง <ChevronDown size={16} aria-hidden="true" />
                </summary>
                <label className="users-role">
                  <input
                    type="checkbox"
                    checked={selected.admin}
                    disabled={state !== "active"}
                    onChange={(e) => setSelected({ ...selected, admin: e.target.checked })}
                  />
                  <span>
                    <strong><ShieldCheck size={14} aria-hidden="true" /> ผู้ดูแลระบบ</strong>
                    <small>
                      {state === "active"
                        ? "จัดการผู้ใช้ แบบฟอร์ม และเครื่องจักร (ไม่ได้ให้สิทธิ์ลงนามเพิ่ม)"
                        : "ต้องเปลี่ยนสถานะเป็น ‘ใช้งาน’ ก่อน"}
                    </small>
                  </span>
                </label>
                <label>
                  อีเมลติดต่ออื่น (ไม่ใช้เข้าสู่ระบบ)
                  <input type="email" value={selected.email || ""} onChange={(e) => setSelected({ ...selected, email: e.target.value })} />
                </label>
                <p className="users-hint">รหัสบัญชี: {selected.uid}</p>
              </details>
            </fieldset>

            <div className="users-editor-actions">
              <button className="button" disabled={busy} onClick={() => void close()}>
                ยกเลิก
              </button>
              <button className="button primary" disabled={busy || !selected.name.trim() || !dirty} onClick={() => void save()}>
                {busy ? "กำลังบันทึก…" : "บันทึก"}
              </button>
            </div>
          </section>
        )}
      </div>

      <section className="card user-panel users-history">
        <h2>ประวัติการเปลี่ยนสิทธิ์</h2>
        {!logs.length ? (
          <p className="users-hint">ยังไม่มีการเปลี่ยนสิทธิ์</p>
        ) : (
          <ul>
            {logs.map((log) => {
              const date = log.at?.toDate?.();
              return (
                <li key={String(log.id)}>
                  <span>
                    <strong>{nameOf(log.actorUid)}</strong> แก้สิทธิ์ของ{" "}
                    <strong>{log.after?.name || nameOf(log.targetUid)}</strong>
                  </span>
                  <small>{describeAccessChange(log.before, log.after).join(" · ")}</small>
                  {date && (
                    <small className="users-history-date">
                      {date.toLocaleString("th-TH", {
                        timeZone: "Asia/Bangkok",
                        day: "numeric",
                        month: "short",
                        year: "numeric",
                        hour: "2-digit",
                        minute: "2-digit",
                      })}
                    </small>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </>
  );
}
