import { useEffect, useState } from "react";
import { Link, Navigate, useSearchParams } from "react-router-dom";
import {
  ArrowDownToLine,
  ArrowRight,
  CheckCheck,
  ClipboardCheck,
  Clock3,
  Factory,
  Plus,
  RotateCcw,
  TriangleAlert,
} from "lucide-react";
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { useApp, errorText } from "../components/AppContext";
import { Empty, ErrorBox, Loading, PageHead } from "../components/UI";
import InspectionTable from "../components/InspectionTable";
import BulkActions from "../components/BulkActions";
import { inspectionPage } from "../services/repository";
import { localDate, roleLabels, statusLabels } from "../lib/workflow";
import type { Inspection, Status } from "../types";
export default function Dashboard({ history = false }: { history?: boolean }) {
  const [params] = useSearchParams();
  const view = params.get("view");
  const app = useApp(),
    today = localDate(),
    [from, setFrom] = useState(today.slice(0, 7) + "-01"),
    [to, setTo] = useState(today),
    [machine, setMachine] = useState(""),
    [status, setStatus] = useState(""),
    [rows, setRows] = useState<Inspection[]>([]),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [more, setMore] = useState(false),
    [cursor, setCursor] =
      useState<Awaited<ReturnType<typeof inspectionPage>>["cursor"]>(),
    [loaded, setLoaded] = useState(false);
  useEffect(() => {
    let active = true;
    setRows([]);
    setCursor(undefined);
    setMore(false);
    setError("");
    setLoaded(false);
    if (!app.profile || !app.role) return;
    setBusy(true);
    inspectionPage(app.profile, app.role, from, to)
      .then((r) => {
        if (active) {
          setRows(r.rows);
          setMore(r.hasMore);
          setCursor(r.cursor);
          setLoaded(true);
        }
      })
      .catch((e) => {
        if (active) setError(errorText(e));
      })
      .finally(() => {
        if (active) setBusy(false);
      });
    return () => {
      active = false;
    };
  }, [app.profile, app.role, from, to]);
  if (!app.role) return <Navigate to="/" replace />;
  const filtered = rows.filter(
      (d) =>
        (!machine || d.machineId === machine) &&
        (!status || d.status === status) &&
        (view !== "abnormal" || d.results.some((r) => r.value === "X")) &&
        (view !== "pending" ||
          d.status === (app.role === "reviewer" ? "Submitted" : "Reviewed")) &&
        (view !== "reviewed" ||
          ["Reviewed", "Acknowledged", "Completed"].includes(d.status)),
    ),
    role = app.role;
  const count = (statuses: Status[]) =>
      filtered.filter((d) => statuses.includes(d.status)).length,
    defects = filtered.reduce(
      (n, d) => n + d.results.filter((r) => r.value === "X").length,
      0,
    );
  const taskStatus =
    role === "operator"
      ? ["Draft", "Returned"]
      : role === "reviewer"
        ? ["Submitted"]
        : ["Reviewed", "Acknowledged"];
  const tasks = filtered.filter((d) => taskStatus.includes(d.status));
  const metrics =
    role === "reviewer"
      ? [
          {
            label: "เอกสารรอตรวจสอบ",
            value: count(["Submitted"]),
            icon: Clock3,
            color: "amber",
          },
          {
            label: "ตรวจสอบแล้ว",
            value: count(["Reviewed", "Acknowledged", "Completed"]),
            icon: ClipboardCheck,
            color: "green",
          },
          {
            label: "ส่งกลับแก้ไข",
            value: count(["Returned"]),
            icon: RotateCcw,
            color: "blue",
          },
          {
            label: "รายการผิดปกติ",
            value: defects,
            icon: TriangleAlert,
            color: "red",
          },
        ]
      : role === "acknowledger"
        ? [
            {
              label: "เอกสารรอรับทราบ",
              value: count(["Reviewed"]),
              icon: Clock3,
              color: "amber",
            },
            {
              label: "รับทราบแล้ว",
              value: count(["Acknowledged", "Completed"]),
              icon: CheckCheck,
              color: "green",
            },
            {
              label: "เครื่องจักรพบปัญหา",
              value: new Set(
                filtered
                  .filter((d) => d.results.some((r) => r.value === "X"))
                  .map((d) => d.machineId),
              ).size,
              icon: Factory,
              color: "red",
            },
            {
              label: "รายการผิดปกติ",
              value: defects,
              icon: TriangleAlert,
              color: "blue",
            },
          ]
        : [
            {
              label: "แบบร่างของฉัน",
              value: count(["Draft"]),
              icon: ClipboardCheck,
              color: "blue",
            },
            {
              label: "ส่งตรวจสอบแล้ว",
              value: count([
                "Submitted",
                "Reviewed",
                "Acknowledged",
                "Completed",
              ]),
              icon: CheckCheck,
              color: "green",
            },
            {
              label: "ส่งกลับแก้ไข",
              value: count(["Returned"]),
              icon: RotateCcw,
              color: "amber",
            },
            {
              label: "รายการผิดปกติ",
              value: defects,
              icon: TriangleAlert,
              color: "red",
            },
          ];
  const chart = Object.entries(
    filtered.reduce<Record<string, Inspection[]>>((acc, d) => {
      const period = role === "acknowledger" ? d.date.slice(0, 7) : d.date;
      (acc[period] ??= []).push(d);
      return acc;
    }, {}),
  )
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([date, ds]) => ({
      date: role === "acknowledger" ? date : date.slice(5),
      normal: ds!.reduce(
        (n, d) => n + d.results.filter((r) => r.value === "/").length,
        0,
      ),
      defect: ds!.reduce(
        (n, d) => n + d.results.filter((r) => r.value === "X").length,
        0,
      ),
    }));
  const byMachine = Object.values(
    filtered.reduce<
      Record<
        string,
        {
          name: string;
          id: string;
          inspections: number;
          defects: number;
          normal: number;
          defectInspections: number;
        }
      >
    >((acc, d) => {
      const row = (acc[d.machineId] ??= {
        name: d.machineName,
        id: d.machineId,
        inspections: 0,
        defects: 0,
        normal: 0,
        defectInspections: 0,
      });
      row.inspections++;
      if (d.results.some((r) => r.value === "X")) row.defectInspections++;
      row.defects += d.results.filter((r) => r.value === "X").length;
      row.normal += d.results.filter((r) => r.value === "/").length;
      return acc;
    }, {}),
  ).sort(
    (a, b) =>
      b.defectInspections - a.defectInspections || b.defects - a.defects,
  );
  return (
    <>
      <PageHead
        eyebrow={`${history ? "INSPECTION HISTORY" : "OPERATIONS OVERVIEW"} / ${roleLabels[role]}`}
        title={
          history
            ? "ประวัติการตรวจสอบ"
            : role === "reviewer"
              ? "ภาพรวมงานตรวจสอบ"
              : role === "acknowledger"
                ? "ภาพรวมผลการตรวจเครื่องจักร"
                : "ภาพรวมการตรวจของฉัน"
        }
        description={
          history
            ? "ค้นหาเอกสารและติดตามการดำเนินการย้อนหลัง"
            : "ทุกผลการตรวจ ทุกขั้นตอน ในพื้นที่ทำงานเดียว"
        }
        action={
          <Link
            className="button primary"
            to={role === "operator" ? "/machines" : "/reports"}
          >
            {role === "operator" ? (
              <Plus size={18} />
            ) : (
              <ArrowDownToLine size={18} />
            )}{" "}
            {role === "operator" ? "เริ่มการตรวจใหม่" : "ส่งออกรายงาน"}
          </Link>
        }
      />
      <div className="filter-bar">
        <label>
          ตั้งแต่วันที่
          <input
            type="date"
            value={from}
            max={to}
            onChange={(e) => setFrom(e.target.value)}
          />
        </label>
        <label>
          ถึงวันที่
          <input
            type="date"
            value={to}
            min={from}
            onChange={(e) => setTo(e.target.value)}
          />
        </label>
        <label>
          เครื่องจักร
          <select value={machine} onChange={(e) => setMachine(e.target.value)}>
            <option value="">เครื่องจักรทั้งหมด</option>
            {app.machines.map((m) => (
              <option key={m.id} value={m.id}>
                {m.name}
              </option>
            ))}
          </select>
        </label>
        <label>
          สถานะ
          <select value={status} onChange={(e) => setStatus(e.target.value)}>
            <option value="">สถานะทั้งหมด</option>
            {Object.entries(statusLabels).map(([s, l]) => (
              <option key={s} value={s}>
                {l}
              </option>
            ))}
          </select>
        </label>
      </div>
      <ErrorBox message={error} />
      <div className="metric-grid">
        {metrics.map((m) => (
          <div className="metric-card" key={m.label}>
            <div>
              <span>{m.label}</span>
              <m.icon size={19} className={`text-${m.color}`} />
            </div>
            <strong>
              {busy ? "—" : m.value}
              <small>
                {m.label.includes("เครื่องจักร") ? "เครื่อง" : "รายการ"}
              </small>
            </strong>
            <span className="metric-foot">
              {app.cloud
                ? "จากเอกสารที่โหลดในช่วงวันที่"
                : "ยังไม่มีข้อมูลจากฐานข้อมูล"}
            </span>
          </div>
        ))}
      </div>
      {!history && (
        <div className="dashboard-grid">
          <section className="panel">
            <div className="panel-heading">
              <div>
                <h2>
                  {role === "acknowledger"
                    ? "แนวโน้มความผิดปกติ"
                    : "สรุปผลการตรวจสอบ"}
                </h2>
                <p>
                  {role === "acknowledger"
                    ? "สรุปจำนวนผลตรวจรายเดือน"
                    : "จำนวนรายการตรวจในแต่ละวัน"}
                </p>
              </div>
              <div className="chart-legend">
                <span>
                  <i className="green-dot" />
                  ปกติ
                </span>
                <span>
                  <i className="red-dot" />
                  ผิดปกติ
                </span>
              </div>
            </div>
            {chart.length ? (
              <div className="chart-wrap">
                <ResponsiveContainer width="100%" height={220}>
                  <AreaChart data={chart}>
                    <defs>
                      <linearGradient id="green" x1="0" y1="0" x2="0" y2="1">
                        <stop
                          offset="0%"
                          stopColor="#2f755e"
                          stopOpacity={0.2}
                        />
                        <stop
                          offset="100%"
                          stopColor="#2f755e"
                          stopOpacity={0}
                        />
                      </linearGradient>
                    </defs>
                    <CartesianGrid strokeDasharray="3 4" vertical={false} />
                    <XAxis dataKey="date" axisLine={false} tickLine={false} />
                    <YAxis
                      allowDecimals={false}
                      axisLine={false}
                      tickLine={false}
                      width={30}
                    />
                    <Tooltip />
                    <Area
                      dataKey="normal"
                      name="ปกติ"
                      stroke="#2f755e"
                      fill="url(#green)"
                      strokeWidth={2}
                    />
                    <Area
                      dataKey="defect"
                      name="ผิดปกติ"
                      stroke="#b34f47"
                      fill="#faede8"
                      strokeWidth={2}
                    />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            ) : (
              <Empty title="กราฟจะเริ่มต้นจากการตรวจครั้งแรก">
                บันทึกผลตรวจเพื่อดูแนวโน้มจากข้อมูลจริง
              </Empty>
            )}
          </section>
          <section className="panel workflow-panel">
            <div className="panel-heading">
              <div>
                <h2>งานที่ต้องดำเนินการ</h2>
                <p>สำหรับ{roleLabels[role]}</p>
              </div>
              <span className="count-pill">{tasks.length}</span>
            </div>
            <div className="task-summary">
              <span className="task-ring">
                <ClipboardCheck size={32} />
              </span>
              <strong>
                {tasks.length}
                <small>เอกสารรอดำเนินการ</small>
              </strong>
            </div>
            <div className="task-types">
              {taskStatus.map((s) => (
                <div key={s}>
                  <span>{statusLabels[s as Status]}</span>
                  <b>{count([s as Status])}</b>
                </div>
              ))}
            </div>
            {role !== "operator" && app.profile && (
              <BulkActions role={role} profile={app.profile} from={from} to={to} />
            )}
            <Link className="text-link" to="/history">
              ดูรายการทั้งหมด <ArrowRight size={17} />
            </Link>
          </section>
        </div>
      )}
      {!history && role !== "operator" && (
        <section className="panel">
          <div className="panel-heading">
            <div>
              <h2>
                {role === "acknowledger"
                  ? "เครื่องจักรที่พบความผิดปกติบ่อย"
                  : "สรุปผลตรวจตามเครื่องจักร"}
              </h2>
              <p>
                จากเอกสารในช่วงวันที่และตัวกรองที่โหลดแล้ว · พบความผิดปกติ{" "}
                {byMachine.filter((m) => m.defects > 0).length} เครื่อง
              </p>
            </div>
          </div>
          {byMachine.length ? (
            <div className="table-scroll">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>เครื่องจักร</th>
                    <th>เอกสารตรวจ</th>
                    <th>ผลปกติ</th>
                    <th>เอกสารพบปัญหา</th>
                    <th>รายการผิดปกติ</th>
                  </tr>
                </thead>
                <tbody>
                  {byMachine.map((m) => (
                    <tr key={m.id}>
                      <td>
                        <strong>{m.name}</strong>
                        <small>{m.id}</small>
                      </td>
                      <td>{m.inspections}</td>
                      <td>{m.normal}</td>
                      <td>{m.defectInspections}</td>
                      <td className="text-red">{m.defects}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <Empty title="ยังไม่มีข้อมูลสรุปเครื่องจักร">
              รายการความผิดปกติจะแสดงจากผลตรวจจริงในช่วงที่เลือก
            </Empty>
          )}
        </section>
      )}
      <section className="panel">
        <div className="panel-heading">
          <div>
            <h2>{history ? "เอกสารทั้งหมด" : "เอกสารล่าสุด"}</h2>
            <p>
              {filtered.length} เอกสาร
              {loaded ? "จาก Firestore" : " • ยังไม่ได้โหลดข้อมูล Cloud"}{" "}
              {more ? " · สถิติยังไม่ครบ กรุณาโหลดเพิ่ม" : ""}
            </p>
          </div>
          {!history && (
            <Link className="text-link" to="/history">
              ดูประวัติทั้งหมด
              <ArrowRight size={16} />
            </Link>
          )}
        </div>
        {busy ? <Loading /> : <InspectionTable rows={filtered} />}{" "}
        {more && (
          <div className="panel-bottom">
            <button
              className="button"
              disabled={busy}
              onClick={async () => {
                if (!app.profile || !app.role) return;
                setBusy(true);
                try {
                  const r = await inspectionPage(
                    app.profile,
                    app.role,
                    from,
                    to,
                    cursor,
                  );
                  setRows((prev) => [...prev, ...r.rows]);
                  setCursor(r.cursor);
                  setMore(r.hasMore);
                } catch (e) {
                  setError(errorText(e));
                } finally {
                  setBusy(false);
                }
              }}
            >
              โหลดเพิ่ม 50 เอกสาร
            </button>
          </div>
        )}
      </section>
    </>
  );
}
