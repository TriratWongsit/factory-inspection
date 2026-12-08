import { useEffect, useRef, useState } from "react";
import { Link, Navigate, useSearchParams } from "react-router-dom";
import {
  ArrowDownRight,
  ArrowRight,
  CalendarDays,
  CircleCheck,
  ClipboardCheck,
  ClipboardList,
  RefreshCw,
  ShieldCheck,
  TriangleAlert,
  Users,
} from "lucide-react";
import { useApp, errorText } from "../components/AppContext";
import { Badge, Empty, ErrorBox, Loading, PageHead } from "../components/UI";
import InspectionTable from "../components/InspectionTable";
import MonthlyAcknowledgments from "../components/MonthlyAcknowledgments";
import BulkActions from "../components/BulkActions";
import { inspectionPage } from "../services/repository";
import { localDate, statusLabels, thaiDate } from "../lib/workflow";
import {
  isWorkspaceTask,
  taskAction,
  taskStatuses,
} from "../lib/workspace-tasks";
import { workspaceLabels } from "../lib/access";
import type { Inspection, Status } from "../types";
const reviewedStatuses: Status[] = ["Reviewed", "Acknowledged", "Completed"];
type ReviewTab = "pending" | "abnormal" | "approved";

function monthRange(month: string) {
  const [year, number] = month.split("-").map(Number);
  return {
    start: month + "-01",
    end: month + "-" + new Date(Date.UTC(year, number, 0)).getUTCDate(),
  };
}

export default function WorkQueue({ history = false }: { history?: boolean }) {
  const app = useApp();
  const [params] = useSearchParams();
  if (app.workspace === "admin") return <AdminHome />;
  if (!app.role) return <Navigate to="/profile" replace />;
  if (
    (!history || params.get("view") === "pending") &&
    app.role === "acknowledger" &&
    app.profile
  )
    return <MonthlyAcknowledgments profile={app.profile} />;
  return <WorkflowDashboard key={`${app.role}-${history}`} history={history} />;
}
function AdminHome() {
  return (
    <>
      <section className="review-hero">
        <div>
          <span className="review-eyebrow">
            <ShieldCheck size={17} /> ผู้ดูแลระบบ
          </span>
          <h1>งานดูแลระบบ</h1>
          <p>จัดการบัญชี สิทธิ์ และข้อมูลที่ใช้ตรวจเครื่องจักร</p>
          <Link className="button review-hero-button" to="/settings/users">
            <Users size={18} /> ผู้ใช้งานและสิทธิ์
          </Link>
        </div>
      </section>
      <div className="admin-task-grid">
        {[
          [
            "/settings/users",
            "ผู้ใช้งานและสิทธิ์",
            "อนุมัติบัญชีและกำหนดหน้าที่",
          ],
          [
            "/machines",
            "แบบฟอร์มหน่วยบรรจุสุรา",
            "ดูเครื่องจักรและแบบฟอร์มที่ใช้งาน",
          ],
          [
            "/reinspections",
            "คำขอตรวจซ้ำ",
            "พิจารณาคำขอตรวจหลังซ่อมหรือกรณีพิเศษ",
          ],
          ["/settings", "ตั้งค่าระบบ", "การแจ้งเตือน คู่มือ และสำรองข้อมูล"],
        ].map(([to, title, description]) => (
          <Link key={to} to={to} className="panel admin-task">
            <h2>{title}</h2>
            <p>{description}</p>
            <span className="text-link">
              เปิดงาน <ArrowRight size={18} />
            </span>
          </Link>
        ))}
      </div>
    </>
  );
}
function WorkflowDashboard({ history }: { history: boolean }) {
  const app = useApp(),
    role = app.role!,
    p = app.profile!,
    [params] = useSearchParams();
  const today = localDate();
  const [from, setFrom] = useState(today.slice(0, 7) + "-01"),
    [to, setTo] = useState(today),
    [machine, setMachine] = useState(""),
    [status, setStatus] = useState("");
  const [rows, setRows] = useState<Inspection[]>([]),
    [busy, setBusy] = useState(true),
    [error, setError] = useState(""),
    [more, setMore] = useState(false),
    [retry, setRetry] = useState(0);
  const [cursor, setCursor] =
    useState<Awaited<ReturnType<typeof inspectionPage>>["cursor"]>();
  const requestVersion = useRef(0);
  const queue = !history || params.get("view") === "pending";
  const reviewBoard = !history && role === "reviewer";
  const [reviewTab, setReviewTab] = useState<ReviewTab>("pending");
  const [month, setMonth] = useState(today.slice(0, 7));
  const [allDates, setAllDates] = useState(false);
  const [batchBusy, setBatchBusy] = useState(false);
  const [summaryRetry, setSummaryRetry] = useState(0);
  const [reviewedCount, setReviewedCount] = useState<string>();
  const { start: monthStart, end: monthEnd } = monthRange(month);
  const monthLabel = new Intl.DateTimeFormat("th-TH", {
    month: "short",
    year: "numeric",
    timeZone: "Asia/Bangkok",
  }).format(new Date(monthStart + "T12:00:00+07:00"));
  const approved = reviewBoard && reviewTab === "approved";
  const statuses = approved
    ? reviewedStatuses
    : queue
      ? taskStatuses(role)
      : undefined;
  const queryFrom =
    reviewBoard && !allDates ? monthStart : queue ? "0001-01-01" : from;
  const queryTo =
    reviewBoard && !allDates ? monthEnd : queue ? "9999-12-31" : to;
  useEffect(() => {
    if (!reviewBoard) return;
    let active = true;
    setReviewedCount(undefined);
    inspectionPage(
      p,
      "reviewer",
      monthStart,
      monthEnd,
      undefined,
      reviewedStatuses,
    )
      .then(({ rows, hasMore }) => {
        if (active)
          setReviewedCount(String(rows.length) + (hasMore ? "+" : ""));
      })
      .catch(() => {
        if (active) setReviewedCount("—");
      });
    return () => {
      active = false;
    };
  }, [reviewBoard, p, monthStart, monthEnd, retry, summaryRetry]);
  useEffect(() => {
    let active = true;
    ++requestVersion.current;
    setBusy(true);
    setError("");
    setRows([]);
    setCursor(undefined);
    setMore(false);
    inspectionPage(
      p,
      role,
      queryFrom,
      queryTo,
      undefined,
      approved ? reviewedStatuses : queue ? taskStatuses(role) : undefined,
    )
      .then((r) => {
        if (active) {
          setRows(r.rows);
          setMore(r.hasMore);
          setCursor(r.cursor);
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
  }, [p, role, queryFrom, queryTo, queue, retry, approved]);
  const tasks = rows.filter((d) => isWorkspaceTask(d, role, p));
  const filtered = (queue ? tasks : rows).filter(
    (d) =>
      (!machine || d.machineId === machine) &&
      (!status || d.status === status) &&
      (params.get("view") !== "abnormal" ||
        d.results.some((r) => r.value === "X")) &&
      (params.get("view") !== "reviewed" ||
        ["Reviewed", "Acknowledged", "Completed"].includes(d.status)),
  );
  const title =
    role === "operator"
      ? "งานตรวจเครื่องจักรของฉัน"
      : role === "reviewer"
        ? "งานรอตรวจสอบ"
        : "งานรอรับทราบ";
  const primary =
    role === "operator"
      ? "เริ่มตรวจ / ตรวจต่อ"
      : role === "reviewer"
        ? "งานรอตรวจสอบ"
        : "งานรอรับทราบ";
  const loadMore = async () => {
    const version = requestVersion.current;
    setBusy(true);
    setError("");
    try {
      const r = await inspectionPage(
        p,
        role,
        queryFrom,
        queryTo,
        cursor,
        statuses,
      );
      if (version !== requestVersion.current) return;
      setRows((previous) => [...previous, ...r.rows]);
      setCursor(r.cursor);
      setMore(r.hasMore);
    } catch (e) {
      if (version === requestVersion.current) setError(errorText(e));
    } finally {
      if (version === requestVersion.current) setBusy(false);
    }
  };
  if (reviewBoard) {
    const abnormal = tasks.filter((d) =>
      d.results.some((r) => r.value === "X"),
    );
    const reviewRows = approved
      ? rows
      : reviewTab === "abnormal"
        ? abnormal
        : tasks;
    const count = (length: number) =>
      busy || error || approved ? "—" : String(length) + (more ? "+" : "");
    const loadMonth = async () => {
      const version = requestVersion.current;
      let pageCursor = cursor;
      let hasMore = more;
      const documents = [...rows];
      while (hasMore) {
        const next = await inspectionPage(
          p,
          "reviewer",
          monthStart,
          monthEnd,
          pageCursor,
          taskStatuses("reviewer"),
        );
        if (version !== requestVersion.current)
          throw new Error("ช่วงวันที่เปลี่ยน กรุณาเลือกเอกสารอีกครั้ง");
        documents.push(...next.rows);
        pageCursor = next.cursor;
        hasMore = next.hasMore;
      }
      setRows(documents);
      setMore(false);
      setCursor(pageCursor);
      return documents.filter((d) => isWorkspaceTask(d, "reviewer", p));
    };
    return (
      <div className="review-board">
        <section className="review-hero">
          <div>
            <span className="review-eyebrow">
              <ShieldCheck size={17} /> ผู้ตรวจสอบ
            </span>
            <h1>งานรอตรวจสอบ</h1>
            <p>ดูผลตรวจที่พบความผิดปกติ และเลือกรับรองหลายเอกสารพร้อมกัน</p>
            <button
              type="button"
              className="button review-hero-button"
              disabled={batchBusy}
              onClick={() => {
                setReviewTab("abnormal");
                document.getElementById("review-tab-abnormal")?.focus();
                document
                  .getElementById("work-list")
                  ?.scrollIntoView({ block: "nearest" });
              }}
            >
              ดูงานที่พบ X <ArrowDownRight size={17} />
            </button>
          </div>
        </section>
        <section className="review-metrics" aria-label="สรุปเอกสารตรวจ">
          {(
            [
              [ClipboardList, count(tasks.length), "รอตรวจสอบ", "pending"],
              [
                TriangleAlert,
                count(abnormal.length),
                "พบความผิดปกติ",
                "abnormal",
              ],
              [
                CircleCheck,
                reviewedCount ?? "—",
                "รับรองแล้วในเดือนที่เลือก",
                "complete",
              ],
            ] as const
          ).map(([Icon, value, label, kind]) => (
            <div className={`review-metric ${kind}`} key={kind}>
              <span className="review-metric-icon">
                <Icon size={21} />
              </span>
              <div>
                <strong>{value}</strong>
                <span>{label}</span>
              </div>
            </div>
          ))}
        </section>
        <section
          className="panel review-documents"
          id="work-list"
          aria-labelledby="review-doc-title"
        >
          <div className="review-panel-heading">
            <div>
              <h2 id="review-doc-title">เอกสารตรวจเครื่องจักร</h2>
              <p>
                {approved
                  ? "ผลตรวจที่รับรองแล้ว"
                  : "งานที่พบ X ให้เปิดตรวจและรับรองทีละเอกสาร"}
              </p>
            </div>
            <div className="review-date-controls">
              <label className="review-month">
                <CalendarDays size={17} />
                <span aria-hidden="true">{monthLabel}</span>
                <input
                  aria-label="เดือนที่ตรวจ"
                  type="month"
                  value={month}
                  disabled={batchBusy}
                  onChange={(e) => {
                    if (!e.target.value) return;
                    setMonth(e.target.value);
                    setAllDates(false);
                  }}
                />
              </label>
              <button
                type="button"
                className="button"
                aria-pressed={allDates}
                disabled={batchBusy}
                onClick={() => setAllDates((value) => !value)}
              >
                ทุกวันที่
              </button>
            </div>
          </div>
          <div className="review-tabs" aria-label="กรองเอกสาร">
            {(
              [
                ["pending", "รอตรวจสอบ"],
                ["abnormal", "พบ X"],
                ["approved", "รับรองแล้ว"],
              ] as const
            ).map(([value, label]) => (
              <button
                key={value}
                id={`review-tab-${value}`}
                type="button"
                aria-pressed={reviewTab === value}
                disabled={batchBusy}
                onClick={() => setReviewTab(value)}
              >
                {label}
              </button>
            ))}
          </div>
          <ErrorBox message={error} />
          {busy && !rows.length && <Loading />}
          {!busy && !error && !reviewRows.length && (
            <Empty
              title={
                more
                  ? "ยังไม่พบเอกสารในรายการที่โหลด"
                  : "ไม่มีเอกสารในช่วงที่เลือก"
              }
            >
              {more
                ? "กดดูรายการเพิ่มเติมเพื่อโหลดงานที่เหลือ"
                : allDates
                  ? "เลือกแท็บอื่นเพื่อดูผลตรวจ"
                  : "เลือกเดือนอื่น หรือกดทุกวันที่เพื่อดูงานย้อนหลัง"}
            </Empty>
          )}
          {approved ? (
            !!rows.length && <InspectionTable rows={rows} />
          ) : (
            <BulkActions
              key={`${month}-${allDates}-${reviewTab}`}
              rows={reviewRows}
              role="reviewer"
              profile={p}
              more={more}
              reviewTable={{
                loading: busy,
                monthScoped: !allDates && reviewTab === "pending",
                loadMonth,
                onBusy: setBatchBusy,
                onSuccess: (ids) => {
                  setRows((previous) => previous.filter((d) => !ids.has(d.id)));
                  setSummaryRetry((value) => value + 1);
                },
              }}
            />
          )}
          <div className="review-panel-foot">
            <p>
              {reviewRows.length} เอกสาร
              {more ? " ที่แสดง · ยังมีรายการเพิ่มเติม" : ""}
            </p>
            <div>
              <button
                className="button"
                disabled={busy || batchBusy}
                onClick={() => setRetry((value) => value + 1)}
              >
                <RefreshCw size={16} /> โหลดรายการใหม่
              </button>
              {more && (
                <button
                  className="button"
                  disabled={busy || batchBusy}
                  onClick={() => void loadMore()}
                >
                  ดูรายการเพิ่มเติม <ArrowRight size={17} />
                </button>
              )}
            </div>
          </div>
        </section>
        <div className="workspace-links">
          <Link className="button" to="/history">
            ค้นหาประวัติการตรวจ
          </Link>
          <Link className="button" to="/reports">
            ดูรายงาน / ดาวน์โหลด
          </Link>
        </div>
      </div>
    );
  }
  return (
    <>
      {history ? (
        <PageHead
          eyebrow={workspaceLabels[role]}
          title={queue ? title : "ประวัติการตรวจ"}
          description={
            queue
              ? "เลือกเอกสารเพื่อทำงานต่อ"
              : "ค้นหาผลตรวจย้อนหลังตามวันที่ เครื่องจักร และสถานะ"
          }
          action={
            <Link
              className="button primary"
              to={role === "operator" ? "/inspect/new" : "/work"}
            >
              <ClipboardCheck size={18} /> {primary}
            </Link>
          }
        />
      ) : (
        <section
          className="review-hero primary-task"
          aria-label="งานหลักของคุณ"
        >
          <div>
            <span className="review-eyebrow">
              <ClipboardCheck size={17} /> {workspaceLabels[role]}
            </span>
            <h1>{title}</h1>
            <p>
              {role === "operator"
                ? "เลือกเครื่องจักรและวันที่ ระบบจะเปิดรายการเดิมให้หากเริ่มไว้แล้ว"
                : "เปิดเอกสารที่ผ่านการตรวจสอบเพื่อรับทราบและปิดงาน"}
            </p>
            <Link
              className="button review-hero-button"
              to={role === "operator" ? "/inspect/new" : "#work-list"}
              onClick={
                role === "operator"
                  ? undefined
                  : (e) => {
                      e.preventDefault();
                      const list = document.getElementById("work-list");
                      list?.focus();
                      list?.scrollIntoView({ block: "start" });
                    }
              }
            >
              {role === "operator" ? primary : "ดูรายการรอรับทราบ"}{" "}
              <ArrowRight size={18} />
            </Link>
          </div>
        </section>
      )}
      {!queue && (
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
            <select
              value={machine}
              onChange={(e) => setMachine(e.target.value)}
            >
              <option value="">ทุกเครื่องจักร</option>
              {app.machines.map((m) => (
                <option value={m.id} key={m.id}>
                  {m.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            สถานะ
            <select value={status} onChange={(e) => setStatus(e.target.value)}>
              <option value="">ทุกสถานะ</option>
              {Object.entries(statusLabels).map(([s, l]) => (
                <option value={s} key={s}>
                  {l}
                </option>
              ))}
            </select>
          </label>
        </div>
      )}
      {queue && role !== "operator" && (
        <BulkActions rows={tasks} role={role} profile={p} more={more} />
      )}
      <section className="panel work-list" id="work-list" tabIndex={-1}>
        <div className="panel-heading">
          <div>
            <h2>
              {queue
                ? role === "operator"
                  ? "รายการที่ตรวจต่อได้ / ส่งกลับแก้ไข"
                  : title
                : "เอกสารที่ค้นหา"}
            </h2>
            <p>
              {busy
                ? "กำลังค้นหารายการ…"
                : error
                  ? "ยังแสดงข้อมูลไม่ครบ กรุณาลองอีกครั้ง"
                  : `${filtered.length} เอกสาร${more ? " ในรายการที่เปิดแล้ว ยังมีรายการเพิ่มเติม" : ""}`}
            </p>
          </div>
          <button
            className="button"
            disabled={busy}
            onClick={() => setRetry((v) => v + 1)}
          >
            <RefreshCw size={18} />
            โหลดรายการใหม่
          </button>
        </div>
        <ErrorBox message={error} />
        {busy && <Loading />}
        {!busy && !error && !filtered.length && (
          <Empty
            title={
              more
                ? "ยังไม่พบงานในรายการชุดนี้"
                : queue
                  ? "ไม่มีงานค้างในรายการนี้"
                  : "ไม่พบเอกสารตามที่เลือก"
            }
          >
            {more
              ? "กดดูรายการเพิ่มเติมเพื่อตรวจงานที่เก่ากว่านี้"
              : queue
                ? role === "operator"
                  ? "เริ่มตรวจเครื่องจักรได้จากปุ่มด้านบน"
                  : "เมื่อมีเอกสารถึงขั้นตอนของคุณ จะแสดงที่นี่"
                : "ลองเปลี่ยนวันที่ เครื่องจักร หรือสถานะ"}
          </Empty>
        )}
        {queue ? (
          <div className="task-list">
            {filtered.map((d) => (
              <article className="task-card" key={d.id}>
                <div>
                  <Badge status={d.status} />
                  <h3>{d.machineName}</h3>
                  <p>
                    {d.assetCode} · {thaiDate(d.date)}
                  </p>
                  <p>ผู้ตรวจ: {d.ownerName}</p>
                  {d.status === "Returned" && (
                    <p className="text-red">สิ่งที่ต้องแก้ไข: {d.reason}</p>
                  )}
                  {d.results.some((r) => r.value === "X") && (
                    <p className="text-red">
                      พบ X {d.results.filter((r) => r.value === "X").length}{" "}
                      รายการ
                    </p>
                  )}
                </div>
                <Link
                  className="button primary"
                  to={`/inspect/${encodeURIComponent(d.id)}`}
                >
                  {taskAction(d, role)}
                  <ArrowRight size={18} />
                </Link>
              </article>
            ))}
          </div>
        ) : (
          !!filtered.length && <InspectionTable rows={filtered} />
        )}
        {more && (
          <div className="panel-bottom">
            <p>ยังมีรายการเพิ่มเติม จำนวนข้างต้นยังไม่ใช่ยอดทั้งหมด</p>
            <button
              className="button"
              disabled={busy}
              onClick={() => void loadMore()}
            >
              ดูรายการเพิ่มเติม
            </button>
          </div>
        )}
      </section>
      <div className="workspace-links">
        <Link className="button" to={history ? "/work" : "/history"}>
          {history ? "กลับหน้างานของฉัน" : "ค้นหาประวัติการตรวจ"}
        </Link>
        {role !== "operator" && (
          <Link className="button" to="/reports">
            ดูรายงาน / ดาวน์โหลด
          </Link>
        )}
      </div>
    </>
  );
}
