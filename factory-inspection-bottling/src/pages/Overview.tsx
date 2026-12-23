import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import {
  ArrowRight,
  CalendarDays,
  ClipboardCheck,
  ClipboardList,
  Factory,
  LayoutDashboard,
  RefreshCw,
  TriangleAlert,
  type LucideIcon,
} from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { errorText, useApp } from "../components/AppContext";
import InspectionTable from "../components/InspectionTable";
import { Empty, ErrorBox, Loading } from "../components/UI";
import { workspaceLabels } from "../lib/access";
import { isWorkspaceTask } from "../lib/workspace-tasks";
import { localDate, statusLabels, thaiDate } from "../lib/workflow";
import { inspectionPage } from "../services/repository";
import type { Inspection, Status } from "../types";

const confirmed = new Set<Status>([
  "Submitted",
  "Reviewed",
  "Acknowledged",
  "Completed",
]);
const allStatuses = Object.keys(statusLabels) as Status[];
type InspectionPage = Awaited<ReturnType<typeof inspectionPage>>;

export default function Overview() {
  const { profile, workspace } = useApp();
  if (!workspace || !profile) return null;
  return <WorkspaceOverview key={profile.uid + ":" + workspace} />;
}

function WorkspaceOverview() {
  const { profile, workspace, role, machines } = useApp();
  const today = localDate();
  const [from, setFrom] = useState(today.slice(0, 7) + "-01");
  const [to, setTo] = useState(today);
  const [machine, setMachine] = useState("");
  const [status, setStatus] = useState<Status | "">("");
  const [revision, setRevision] = useState(0);
  const [after, setAfter] = useState<InspectionPage["cursor"]>();
  const [rows, setRows] = useState<Inspection[]>([]);
  const [page, setPage] = useState<InspectionPage>();
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState("");
  const readRole = workspace === "admin" ? "reviewer" : role;

  useEffect(() => {
    if (!profile || !readRole) return;
    let active = true;
    setBusy(true);
    setError("");
    if (!after) {
      setRows([]);
      setPage(undefined);
    }
    inspectionPage(profile, readRole, from, to, after)
      .then((next) => {
        if (!active) return;
        setRows((previous) =>
          after
            ? [
                ...previous,
                ...next.rows.filter(
                  (d) => !previous.some((old) => old.id === d.id),
                ),
              ]
            : next.rows,
        );
        setPage(next);
      })
      .catch((err) => {
        if (active) setError(errorText(err));
      })
      .finally(() => {
        if (active) setBusy(false);
      });
    return () => {
      active = false;
    };
  }, [profile, readRole, from, to, after, revision]);

  if (!workspace || !profile) return null;
  const filtered = rows.filter(
    (d) =>
      (!machine || d.machineId === machine) && (!status || d.status === status),
  );
  const submitted = filtered.filter((d) => confirmed.has(d.status));
  const byDate = new Map<
    string,
    { date: string; normal: number; abnormal: number }
  >();
  const byMachine = new Map<
    string,
    { id: string; name: string; documents: number; abnormal: number }
  >();
  let abnormalDocuments = 0;
  for (const d of submitted) {
    const result = byDate.get(d.date) ?? {
      date: d.date,
      normal: 0,
      abnormal: 0,
    };
    const entry = byMachine.get(d.machineId) ?? {
      id: d.machineId,
      name: d.machineName,
      documents: 0,
      abnormal: 0,
    };
    const found = d.results.filter((r) => r.value === "X").length;
    result.normal += d.results.filter((r) => r.value === "/").length;
    result.abnormal += found;
    entry.documents++;
    if (found) {
      abnormalDocuments++;
      entry.abnormal++;
    }
    byDate.set(d.date, result);
    byMachine.set(d.machineId, entry);
  }
  const chart = [...byDate.values()].sort((a, b) =>
    a.date.localeCompare(b.date),
  );
  const machineRows = [...byMachine.values()].sort(
    (a, b) =>
      b.abnormal - a.abnormal ||
      b.documents - a.documents ||
      a.name.localeCompare(b.name, "th"),
  );
  const stages = allStatuses
    .map((status) => ({
      status,
      total: filtered.filter((d) => d.status === status).length,
    }))
    .filter((item) => item.total > 0);
  const actions = role
    ? filtered.filter((d) => isWorkspaceTask(d, role, profile)).length
    : 0;
  const metrics: [LucideIcon, number, string, string][] = [
    [ClipboardList, filtered.length, "เอกสารในช่วงที่เลือก", ""],
    [ClipboardCheck, submitted.length, "ส่งผลตรวจแล้ว", "complete"],
    [TriangleAlert, abnormalDocuments, "เอกสารที่พบความผิดปกติ", "abnormal"],
    role
      ? [CalendarDays, actions, "งานของฉันในช่วงที่เลือก", ""]
      : [
          Factory,
          machines.filter((m) => m.active).length,
          "เครื่องจักรที่เปิดใช้งาน",
          "",
        ],
  ];
  const ready = page !== undefined;
  const isInspector = workspace === "operator" || workspace === "technician";
  const taskLabel =
    workspace === "admin"
      ? "เปิดงานดูแลระบบ"
      : workspace === "reviewer"
        ? "ดูงานรอตรวจสอบ"
        : workspace === "acknowledger"
          ? "ดูงานรับทราบรายเดือน"
          : "เริ่มตรวจเครื่องจักร";
  return (
    <div className="overview">
      <section className="review-hero overview-hero">
        <div>
          <span className="review-eyebrow">
            <LayoutDashboard size={17} /> หน่วยบรรจุสุรา ·{" "}
            {workspaceLabels[workspace]}
          </span>
          <h1>แดชบอร์ดการตรวจเครื่องจักร</h1>
          <p>ติดตามผลตรวจ ความผิดปกติ และสถานะเอกสารในช่วงที่เลือก</p>
          <Link
            className="button review-hero-button"
            to={isInspector ? "/inspect/new" : "/work"}
          >
            {taskLabel} <ArrowRight size={18} />
          </Link>
        </div>
      </section>
      <section
        className="filter-bar overview-filters"
        aria-label="ตัวกรองแดชบอร์ด"
      >
        <label>
          ตั้งแต่วันที่
          <input
            type="date"
            value={from}
            max={to}
            onChange={(e) => {
              if (!e.target.value || e.target.value > to) return;
              setAfter(undefined);
              setFrom(e.target.value);
            }}
          />
        </label>
        <label>
          ถึงวันที่
          <input
            type="date"
            value={to}
            min={from}
            onChange={(e) => {
              if (!e.target.value || e.target.value < from) return;
              setAfter(undefined);
              setTo(e.target.value);
            }}
          />
        </label>
        <label>
          เครื่องจักร
          <select value={machine} onChange={(e) => setMachine(e.target.value)}>
            <option value="">ทุกเครื่องจักร</option>
            {machines.map((m) => (
              <option key={m.id} value={m.id}>
                {m.name} · {m.assetCode}
              </option>
            ))}
          </select>
        </label>
        <label>
          สถานะ
          <select
            value={status}
            onChange={(e) => setStatus(e.target.value as Status | "")}
          >
            <option value="">ทุกสถานะ</option>
            {allStatuses
              .filter(
                (value) =>
                  readRole !== "acknowledger" ||
                  ["Reviewed", "Acknowledged", "Completed"].includes(value),
              )
              .map((value) => (
                <option value={value} key={value}>
                  {statusLabels[value]}
                </option>
              ))}
          </select>
        </label>
        <button
          className="button"
          disabled={busy}
          onClick={() => {
            setAfter(undefined);
            setRevision((v) => v + 1);
          }}
        >
          <RefreshCw size={17} /> โหลดข้อมูลใหม่
        </button>
      </section>
      <ErrorBox message={error} />
      {busy && !ready && <Loading />}
      <section
        className="review-metrics overview-metrics"
        aria-label="สรุปผลตรวจ"
      >
        {metrics.map(([Icon, value, title, tone]) => (
          <div className={`review-metric ${tone}`} key={title}>
            <span className="review-metric-icon">
              <Icon size={21} />
            </span>
            <div>
              <strong>{ready ? value : "—"}</strong>
              <span>{title}</span>
            </div>
          </div>
        ))}
      </section>
      {page?.hasMore && (
        <div className="overview-more" role="status">
          <span>
            ยอดและกราฟสรุปจาก {rows.length} เอกสารที่โหลดแล้ว
            ยังมีเอกสารในช่วงนี้เพิ่มเติม
          </span>
          <button
            className="button"
            disabled={busy}
            onClick={() => {
              if (after === page.cursor) setRevision((v) => v + 1);
              else setAfter(page.cursor);
            }}
          >
            {busy ? "กำลังโหลด…" : "โหลดรายการเพิ่มเติม"}
          </button>
        </div>
      )}
      <div className="overview-grid">
        <section className="panel overview-trend">
          <div className="panel-heading">
            <div>
              <h2>แนวโน้มผลตรวจ</h2>
              <p>จำนวนรายการปกติและผิดปกติตามวันที่ตรวจ</p>
            </div>
          </div>
          {chart.length ? (
            <>
              <div className="overview-legend">
                <span>
                  <i /> ปกติ (/)
                </span>
                <span>
                  <i /> ผิดปกติ (X)
                </span>
              </div>
              <div className="overview-chart">
                <ResponsiveContainer width="100%" height={228}>
                  <BarChart
                    data={chart}
                    margin={{ top: 9, right: 13, bottom: 0, left: 0 }}
                  >
                    <CartesianGrid
                      stroke="var(--border)"
                      vertical={false}
                      strokeDasharray="3 4"
                    />
                    <XAxis
                      dataKey="date"
                      tickFormatter={(date: string) =>
                        date.slice(8) + "/" + date.slice(5, 7)
                      }
                      minTickGap={20}
                    />
                    <YAxis allowDecimals={false} width={34} />
                    <Tooltip
                      labelFormatter={(value) => thaiDate(String(value))}
                    />
                    <Bar
                      dataKey="normal"
                      name="ปกติ (/)"
                      fill="var(--c-1d9e75)"
                      radius={[4, 4, 0, 0]}
                      maxBarSize={22}
                      isAnimationActive={false}
                    />
                    <Bar
                      dataKey="abnormal"
                      name="ผิดปกติ (X)"
                      fill="var(--c-e24b4a)"
                      radius={[4, 4, 0, 0]}
                      maxBarSize={22}
                      isAnimationActive={false}
                    />
                  </BarChart>
                </ResponsiveContainer>
              </div>
              <details className="overview-chart-data">
                <summary>ดูตัวเลขในกราฟ</summary>
                <div className="table-scroll">
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th scope="col">วันที่ตรวจ</th>
                        <th scope="col">ปกติ (/)</th>
                        <th scope="col">ผิดปกติ (X)</th>
                      </tr>
                    </thead>
                    <tbody>
                      {chart.map((day) => (
                        <tr key={day.date}>
                          <td>{thaiDate(day.date)}</td>
                          <td>{day.normal}</td>
                          <td>{day.abnormal}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </details>
            </>
          ) : (
            <Empty
              title={
                ready ? "ยังไม่มีผลตรวจที่ส่งแล้วในช่วงนี้" : "แนวโน้มผลตรวจ"
              }
            >
              กราฟแสดงผลจากเอกสารที่ส่งตรวจแล้ว
            </Empty>
          )}
        </section>
        <section className="panel overview-stages">
          <div className="panel-heading">
            <div>
              <h2>สถานะเอกสาร</h2>
              <p>แยกตามขั้นตอนในช่วงที่เลือก</p>
            </div>
          </div>
          {stages.length ? (
            <ul className="overview-stage-list">
              {stages.map(({ status, total }) => (
                <li key={status}>
                  <div>
                    <span>{statusLabels[status]}</span>
                    <strong>{total}</strong>
                  </div>
                  <span
                    className={`overview-meter ${status.toLowerCase()}`}
                    aria-hidden="true"
                  >
                    <span
                      style={{ width: (total / filtered.length) * 100 + "%" }}
                    />
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <Empty title="ยังไม่มีสถานะเอกสาร">
              เลือกช่วงวันที่เพื่อดูรายการที่มีข้อมูล
            </Empty>
          )}
        </section>
      </div>
      {machineRows.length > 0 && (
        <section className="panel">
          <div className="panel-heading">
            <div>
              <h2>ผลตรวจแยกตามเครื่องจักร</h2>
              <p>เรียงตามจำนวนเอกสารที่พบความผิดปกติ</p>
            </div>
          </div>
          <div className="table-scroll">
            <table className="data-table overview-machine-table">
              <thead>
                <tr>
                  <th scope="col">เครื่องจักร</th>
                  <th scope="col">ส่งแล้ว</th>
                  <th scope="col">พบ X</th>
                </tr>
              </thead>
              <tbody>
                {machineRows.map((m) => (
                  <tr key={m.id}>
                    <td>
                      <strong>{m.name}</strong>
                      <small>{m.id}</small>
                    </td>
                    <td>{m.documents}</td>
                    <td>
                      <span
                        className={`review-status ${m.abnormal ? "abnormal" : "normal"}`}
                      >
                        {m.abnormal} เอกสาร
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
      {filtered.length > 0 && (
        <section className="panel">
          <div className="panel-heading">
            <div>
              <h2>เอกสารล่าสุด</h2>
              <p>สูงสุด 5 เอกสารตามวันที่ตรวจ</p>
            </div>
            <Link
              className="button"
              to={workspace === "admin" ? "/reports" : "/history"}
            >
              {workspace === "admin" ? "เปิดรายงาน" : "ดูประวัติการตรวจ"}{" "}
              <ArrowRight size={17} />
            </Link>
          </div>
          <InspectionTable rows={filtered.slice(0, 5)} />
        </section>
      )}
    </div>
  );
}
