import { useEffect, useState } from "react";
import { verifiedAuthEmails } from "../services/auth-emails";
import type { VerifiedAuthEmail } from "../types/notifications";
import { useApp, errorText } from "../components/AppContext";
import { userPage, changeUserAccess, accessLogs } from "../services/users";
import { PageHead, ErrorBox } from "../components/UI";
import { workspaceLabels } from "../lib/access";
const editableRoles = [
  "operator",
  "technician",
  "reviewer",
  "acknowledger",
] as const;
import type { UserProfile } from "../types";
export default function Users() {
  const app = useApp(),
    [googleEmails, setGoogleEmails] = useState<VerifiedAuthEmail[]>([]),
    [rows, setRows] = useState<UserProfile[]>([]),
    [selected, setSelected] = useState<UserProfile | null>(null),
    [search, setSearch] = useState(""),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false),
    [notice, setNotice] = useState(""),
    [logs, setLogs] = useState<Awaited<ReturnType<typeof accessLogs>>>([]),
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
        verifiedAuthEmails(),
      ]);
      setRows((old) => (next ? [...old, ...page.users] : page.users));
      setCursor(page.cursor);
      setMore(page.more);
      setLogs(history);
      setGoogleEmails(authValues);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  useEffect(() => {
    let active = true;
    void verifiedAuthEmails()
      .then((value) => {
        if (active) setGoogleEmails(value);
      })
      .catch(() => {});
    void Promise.all([userPage(), accessLogs()])
      .then(([page, history]) => {
        if (active) {
          setRows(page.users);
          setCursor(page.cursor);
          setMore(page.more);
          setLogs(history);
        }
      })
      .catch((e) => {
        if (active) setError(errorText(e));
      });
    return () => {
      active = false;
    };
  }, []); // Explicit refresh keeps edits visible while the list reloads.
  const save = async () => {
    if (!selected || !app.profile) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await changeUserAccess(app.profile, selected);
      setNotice("บันทึกสิทธิ์พร้อม Audit แล้ว");
      setSelected(null);
      await load();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <PageHead
        title="จัดการผู้ใช้งานและสิทธิ์"
        description="อนุมัติบัญชี กำหนดหลายบทบาท และติดตามการเปลี่ยนสิทธิ์"
      />
      <ErrorBox message={error} />
      <p role="status">{notice}</p>
      <section className="card user-panel">
        <div className="form-grid">
          <label>
            ค้นหาจากบัญชีที่โหลดแล้ว
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="ชื่อ อีเมล หรือ UID"
            />
          </label>
          <button
            className="button"
            disabled={busy}
            onClick={() => void load()}
          >
            โหลดผู้ใช้ล่าสุด
          </button>
        </div>
        <div className="table-scroll">
          <table>
            <thead>
              <tr>
                <th>ชื่อ / อีเมล</th>
                <th>สถานะ</th>
                <th>สิทธิ์ปัจจุบัน</th>
                <th>จัดการ</th>
              </tr>
            </thead>
            <tbody>
              {rows
                .filter((p) =>
                  `${p.name} ${p.email || ""} ${googleEmails.find((g) => g.userId === p.uid)?.email || ""} ${p.uid}`
                    .toLowerCase()
                    .includes(search.toLowerCase()),
                )
                .map((p) => (
                  <tr key={p.uid}>
                    <td>
                      {p.name}
                      <br />
                      {googleEmails.find(
                        (g) =>
                          g.userId === p.uid && g.emailVerified && !g.disabled,
                      )?.email ||
                        p.email ||
                        "ใช้อีเมล Google ตาม UID อัตโนมัติ"}
                      <small className="uid-text">{p.uid}</small>
                    </td>
                    <td>
                      {p.approvalStatus || "approved"} ·{" "}
                      {p.active ? "เปิดใช้" : "ปิดใช้"}
                    </td>
                    <td>
                      {p.roles.map((r) => workspaceLabels[r]).join(", ")}
                      {p.admin ? " · ผู้ดูแล" : ""}
                    </td>
                    <td>
                      <button
                        className="button small"
                        disabled={busy}
                        onClick={() => {
                          setSelected({
                            ...p,
                            roles: [...p.roles],
                            approvalStatus: p.approvalStatus || "approved",
                          });
                          setError("");
                        }}
                      >
                        แก้สิทธิ์ {p.name}
                      </button>
                    </td>
                  </tr>
                ))}
            </tbody>
          </table>
        </div>
        {more && (
          <button
            className="button"
            disabled={busy}
            onClick={() => void load(true)}
          >
            โหลดผู้ใช้ถัดไป
          </button>
        )}
      </section>
      {selected && (
        <section className="card user-panel" aria-label="แก้ไขผู้ใช้งาน">
          <h2>{selected.name}</h2>
          <p>{selected.uid}</p>
          <p>
            อีเมล Google ที่ยืนยัน:{" "}
            {googleEmails.find(
              (g) =>
                g.userId === selected.uid && g.emailVerified && !g.disabled,
            )?.email || "Worker จะตรวจจาก Firebase Authentication ตาม UID"}
          </p>
          <p>
            อีเมลแจ้งเตือนใช้บทบาทที่อนุมัติแล้วโดยอัตโนมัติ
            ไม่ต้องผูกเครื่องจักร
          </p>
          <div className="form-grid">
            <label>
              ชื่อ
              <input
                value={selected.name}
                onChange={(e) =>
                  setSelected({ ...selected, name: e.target.value })
                }
              />
            </label>
            <label>
              อีเมลติดต่ออื่น (ไม่ใช้แทนอีเมล Google)
              <input
                type="email"
                value={selected.email || ""}
                onChange={(e) =>
                  setSelected({ ...selected, email: e.target.value })
                }
              />
            </label>
            <label>
              แผนกที่รับผิดชอบ
              <input
                value={selected.department || ""}
                onChange={(e) =>
                  setSelected({ ...selected, department: e.target.value })
                }
              />
            </label>
            <label>
              สถานะอนุมัติ
              <select
                value={selected.approvalStatus}
                onChange={(e) => {
                  const status = e.target
                    .value as UserProfile["approvalStatus"];
                  setSelected({
                    ...selected,
                    approvalStatus: status,
                    active: status === "approved" ? selected.active : false,
                    admin: status === "approved" ? selected.admin : false,
                  });
                }}
              >
                <option value="pending">รออนุมัติ</option>
                <option value="approved">อนุมัติ</option>
                <option value="rejected">ไม่อนุมัติ</option>
              </select>
            </label>
          </div>
          <fieldset>
            <legend>บทบาท Workflow</legend>
            {editableRoles.map((role) => (
              <label className="session-choice" key={role}>
                <input
                  type="checkbox"
                  checked={selected.roles.includes(role)}
                  onChange={(e) =>
                    setSelected({
                      ...selected,
                      roles: e.target.checked
                        ? [...selected.roles, role]
                        : selected.roles.filter((r) => r !== role),
                    })
                  }
                />
                {workspaceLabels[role]}
              </label>
            ))}
          </fieldset>
          {selected.roles.includes("reviewer") && (
            <fieldset>
              <legend>ผู้ตรวจสอบรับงานของฝ่าย</legend>
              {(
                [
                  ["production", "ฝ่ายผลิต (OP)"],
                  ["maintenance", "ฝ่ายช่าง"],
                ] as const
              ).map(([audience, label]) => (
                <label className="session-choice" key={audience}>
                  <input
                    type="checkbox"
                    checked={selected.reviewAudiences?.includes(audience) || false}
                    onChange={(e) =>
                      setSelected({
                        ...selected,
                        reviewAudiences: e.target.checked
                          ? [...(selected.reviewAudiences || []), audience]
                          : (selected.reviewAudiences || []).filter(
                              (a) => a !== audience,
                            ),
                      })
                    }
                  />
                  {label}
                </label>
              ))}
              <p>ไม่เลือกเลย = ตรวจสอบได้ทุกฝ่าย</p>
            </fieldset>
          )}
          <label className="session-choice">
            <input
              type="checkbox"
              checked={selected.active}
              disabled={selected.approvalStatus !== "approved"}
              onChange={(e) =>
                setSelected({
                  ...selected,
                  active: e.target.checked,
                  admin: e.target.checked ? selected.admin : false,
                })
              }
            />
            เปิดใช้งานบัญชี
          </label>
          <label className="session-choice">
            <input
              type="checkbox"
              checked={selected.admin}
              disabled={
                !selected.active || selected.approvalStatus !== "approved"
              }
              onChange={(e) =>
                setSelected({ ...selected, admin: e.target.checked })
              }
            />
            ผู้ดูแลระบบ (ไม่เพิ่มสิทธิ์ลงนามอัตโนมัติ)
          </label>
          <fieldset>
            <legend>เครื่องจักรที่รับผิดชอบ</legend>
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
                        : (selected.machineIds || []).filter(
                            (id) => id !== m.id,
                          ),
                    })
                  }
                />
                {m.name} · {m.assetCode}
              </label>
            ))}
          </fieldset>
          <p>
            แผนก/เครื่องเป็นการมอบหมายงาน
            สิทธิ์อ่านและลงนามยังตรวจตามบทบาทและเจ้าของเอกสาร
            ผู้ตรวจสอบและผู้รับทราบจะได้รับอีเมลตามบทบาทจากบัญชี Google
            ที่ยืนยันแล้ว
          </p>
          <div className="button-row">
            <button
              className="button primary"
              disabled={busy || !selected.name.trim()}
              onClick={() => void save()}
            >
              บันทึกสิทธิ์และ Audit
            </button>
            <button
              className="button"
              disabled={busy}
              onClick={() => setSelected(null)}
            >
              ยกเลิก
            </button>
          </div>
        </section>
      )}
      <section className="card user-panel">
        <h2>ประวัติเปลี่ยนสิทธิ์ล่าสุด 100 รายการ</h2>
        {logs.map((log) => (
          <details key={String(log.id)}>
            <summary>
              {String((log as Record<string, unknown>).targetUid)} ·{" "}
              {String((log as Record<string, unknown>).actorUid)}
            </summary>
            <pre className="audit-json">{JSON.stringify(log, null, 2)}</pre>
          </details>
        ))}
      </section>
    </>
  );
}
