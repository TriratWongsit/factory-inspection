import { frequencyLabels } from "../lib/workflow";
import { useEffect, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import {
  CalendarDays,
  Check,
  Clock3,
  FileText,
  History,
  PenLine,
  RefreshCw,
} from "lucide-react";
import { useApp, errorText } from "./AppContext";
import { Empty, ErrorBox, Loading } from "./UI";
import {
  monthlyAcknowledgmentEnabled,
  monthlyIndexes,
  monthlyReceipts,
  monthlySignBlock,
  signMonthlyInspection,
} from "../services/monthly-acknowledgments";
import { inspectionPage, template } from "../services/repository";
import {
  receiptId,
  reviewedDayCount,
  type MonthlyAcknowledgment,
  type MonthlyInspectionIndex,
} from "../lib/monthly-acknowledgment";
import { localDate, thaiDate } from "../lib/workflow";
import type {
  Inspection,
  Machine,
  TemplateVersion,
  UserProfile,
} from "../types";

const monthFormat = new Intl.DateTimeFormat("th-TH", {
  month: "long",
  year: "numeric",
  timeZone: "UTC",
});
const signedFormat = new Intl.DateTimeFormat("th-TH", {
  dateStyle: "medium",
  timeStyle: "short",
  timeZone: "Asia/Bangkok",
});

function reportLink(
  index: MonthlyInspectionIndex,
  receipt?: MonthlyAcknowledgment,
) {
  const params = new URLSearchParams({
    machine: index.machineId,
    month: index.month,
    form: index.templateVersionId,
  });
  if (receipt) params.set("receipt", receipt.id);
  return "/reports?" + params;
}

type MonthlyWork = {
  index: MonthlyInspectionIndex;
  form?: TemplateVersion;
  current?: MonthlyAcknowledgment;
  previous: MonthlyAcknowledgment[];
};

const monthLabel = (month: string) =>
  monthFormat.format(new Date(month + "-01T00:00:00Z"));

export default function MonthlyAcknowledgments({
  profile,
}: {
  profile: UserProfile;
}) {
  const { machines } = useApp();
  const [params] = useSearchParams();
  const requestedForm = params.get("form");
  const requestedMonth = params.get("month");
  const reinspectionMonth =
    requestedMonth && /^20\d{2}-(0[1-9]|1[0-2])$/.test(requestedMonth)
      ? requestedMonth
      : localDate().slice(0, 7);
  const [selectedStatus, setSelectedStatus] = useState<
    "waiting" | "signed" | null
  >(null);
  const [items, setItems] = useState<MonthlyWork[]>([]);
  const [reinspections, setReinspections] = useState<Inspection[]>([]);
  const [revision, reload] = useState(0);
  const [loading, setLoading] = useState(true);
  const [ready, setReady] = useState(false);
  const [signing, setSigning] = useState("");
  const inFlight = useRef(false);
  const [error, setError] = useState("");
  const [reinspectionError, setReinspectionError] = useState("");
  const [message, setMessage] = useState("");

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError("");
    void (async () => {
      try {
        const enabled = await monthlyAcknowledgmentEnabled();
        if (!active) return;
        setReady(enabled);
        if (!enabled) return;
        const indexes = await monthlyIndexes();
        const templateIds = [
          ...new Set(indexes.map((index) => index.templateVersionId)),
        ];
        const [receipts, templates] = await Promise.all([
          monthlyReceipts(indexes.map((index) => index.id)),
          Promise.allSettled(templateIds.map((id) => template(id))),
        ]);
        const forms = new Map(
          templates.flatMap((result) =>
            result.status === "fulfilled"
              ? [[result.value.id, result.value] as const]
              : [],
          ),
        );
        if (active)
          setItems(
            indexes.map((index) => {
              const list = receipts.get(index.id) ?? [];
              const current = list.find(
                (receipt) => receipt.id === receiptId(index),
              );
              return {
                index,
                form: forms.get(index.templateVersionId),
                current,
                previous: list.filter((receipt) => receipt !== current),
              };
            }),
          );
      } catch (e) {
        if (active) setError(errorText(e));
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [profile, revision]);

  useEffect(() => {
    let active = true;
    setReinspections([]);
    setReinspectionError("");
    void (async () => {
      try {
        const retests: Inspection[] = [];
        let cursor;
        do {
          const page = await inspectionPage(
            profile,
            "acknowledger",
            reinspectionMonth + "-01",
            reinspectionMonth + "-31",
            cursor,
            ["Reviewed", "Acknowledged"],
          );
          retests.push(
            ...page.rows.filter((row) => row.inspectionKind === "reinspection"),
          );
          cursor = page.hasMore ? page.cursor : undefined;
        } while (active && cursor);
        if (active) setReinspections(retests);
      } catch (e) {
        if (active) setReinspectionError(errorText(e));
      }
    })();
    return () => {
      active = false;
    };
  }, [profile, reinspectionMonth, revision]);

  async function sign(item: MonthlyWork, name: string) {
    if (inFlight.current) return;
    inFlight.current = true;
    setSigning(item.index.id);
    setError("");
    setMessage("");
    try {
      await signMonthlyInspection(item.index, profile);
      setMessage("ลงนามแล้ว · " + name + " · " + monthLabel(item.index.month));
      reload((n) => n + 1);
    } catch (e) {
      setError(errorText(e));
    } finally {
      inFlight.current = false;
      setSigning("");
    }
  }

  const waiting = items.filter((item) => !item.current);
  const signed = items.filter((item) => item.current);
  const focused = items.find(
    (item) =>
      item.index.templateVersionId === requestedForm &&
      item.index.month === requestedMonth,
  );
  const status =
    selectedStatus ??
    (focused
      ? focused.current
        ? "signed"
        : "waiting"
      : waiting.length || !signed.length
        ? "waiting"
        : "signed");
  const machineById = new Map(machines.map((machine) => [machine.id, machine]));
  const months = new Map<string, MonthlyWork[]>();
  const ordered = [...(status === "waiting" ? waiting : signed)].sort(
    (a, b) =>
      b.index.month.localeCompare(a.index.month) ||
      (
        machineById.get(a.index.machineId)?.name ?? a.index.machineId
      ).localeCompare(
        machineById.get(b.index.machineId)?.name ?? b.index.machineId,
        "th",
      ) ||
      a.index.templateVersionId.localeCompare(b.index.templateVersionId),
  );
  for (const item of ordered) {
    const group = months.get(item.index.month) ?? [];
    group.push(item);
    months.set(item.index.month, group);
  }

  return (
    <div className="ack-work">
      <header className="ack-heading">
        <div>
          <h1>งานรับทราบรายเดือน</h1>
          <p>ลงนามได้ทุกวัน ลายเซ็นครอบคลุมผลที่รับรองแล้ว ณ เวลาที่ลงนาม</p>
        </div>
        <button
          className="button"
          disabled={loading || !!signing}
          onClick={() => reload((n) => n + 1)}
        >
          <RefreshCw size={17} aria-hidden="true" /> รีเฟรชรายการ
        </button>
      </header>

      <ErrorBox message={error} />
      {message && (
        <p className="ack-success" role="status">
          <Check size={18} aria-hidden="true" />
          {message}
        </p>
      )}
      {loading && !items.length && <Loading />}
      {!loading && !ready && !error && (
        <Empty title="กำลังเตรียมข้อมูลสำหรับการรับทราบรายเดือน" />
      )}
      {ready && (
        <div className="ack-list" aria-busy={loading}>
          <div className="ack-filters" role="group" aria-label="สถานะใบรับทราบ">
            <button
              type="button"
              aria-pressed={status === "waiting"}
              onClick={() => setSelectedStatus("waiting")}
            >
              <PenLine size={17} aria-hidden="true" /> รอลงนาม{" "}
              <span>{waiting.length}</span>
            </button>
            <button
              type="button"
              aria-pressed={status === "signed"}
              onClick={() => setSelectedStatus("signed")}
            >
              <Check size={17} aria-hidden="true" /> ลงนามแล้ว{" "}
              <span>{signed.length}</span>
            </button>
          </div>
          {!loading && !error && !ordered.length && (
            <Empty
              title={
                status === "waiting"
                  ? "ไม่มีแบบฟอร์มรอลงนาม"
                  : "ยังไม่มีแบบฟอร์มที่ลงนามแล้ว"
              }
            >
              {status === "waiting"
                ? "แบบฟอร์มจะแสดงที่นี่เมื่อมีผลส่งตรวจ"
                : "ใบที่ลงนามแล้วจะเก็บไว้ให้เปิดดูได้ที่นี่"}
            </Empty>
          )}
          {[...months].map(([month, group]) => (
            <section
              className="ack-month"
              key={month}
              aria-labelledby={"ack-month-" + month}
            >
              <div className="ack-month-heading">
                <CalendarDays size={19} aria-hidden="true" />
                <h2 id={"ack-month-" + month}>{monthLabel(month)}</h2>
                <span>{group.length} แบบฟอร์ม</span>
              </div>
              <div className="ack-grid">
                {group.map((item) => (
                  <MonthlyForm
                    key={item.index.id}
                    item={item}
                    profile={profile}
                    machine={machineById.get(item.index.machineId)}
                    focused={focused?.index.id === item.index.id}
                    signing={signing}
                    disabled={loading || !!signing}
                    onSign={sign}
                  />
                ))}
              </div>
            </section>
          ))}
        </div>
      )}
      {(reinspections.length > 0 || reinspectionError) && (
        <section className="panel ack-reinspections">
          <h2>ใบตรวจซ้ำ · {monthLabel(reinspectionMonth)}</h2>
          <ErrorBox message={reinspectionError} />
          <ul>
            {reinspections.map((row) => (
              <li key={row.id}>
                <Link to={`/inspect/${encodeURIComponent(row.id)}`}>
                  {row.machineName} · {thaiDate(row.date)}
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

function MonthlyForm({
  item,
  profile,
  machine,
  focused,
  signing,
  disabled,
  onSign,
}: {
  item: MonthlyWork;
  profile: UserProfile;
  machine?: Machine;
  focused: boolean;
  signing: string;
  disabled: boolean;
  onSign: (item: MonthlyWork, name: string) => void;
}) {
  const { index, form, current, previous } = item;
  const name = machine?.name || form?.sheetName || index.machineId;
  const blocked = monthlySignBlock(index, profile);
  return (
    <article className="ack-card" aria-current={focused ? "true" : undefined}>
      <div className="ack-card-title">
        <span className="ack-form-icon">
          <FileText size={21} aria-hidden="true" />
        </span>
        <div>
          <h3>{name}</h3>
          <p>รหัสทรัพย์สิน {machine?.assetCode || index.machineId}</p>
        </div>
      </div>
      {form && (
        <p className="ack-form-code">
          {form.formCode} · รุ่น {form.version} ·{" "}
          {frequencyLabels[form.frequency]}
        </p>
      )}
      {!form && <p className="ack-form-code">{index.templateVersionId}</p>}
      <div className="ack-card-counts">
        <span>
          <Check size={16} aria-hidden="true" /> รับรองแล้ว{" "}
          {reviewedDayCount(index)} วัน
        </span>
        {!!index.pending?.length && (
          <span>
            <Clock3 size={16} aria-hidden="true" /> ค้าง {index.pending.length}{" "}
            วัน
          </span>
        )}
        {!current && previous.length > 0 && (
          <span className="ack-amendment">ฉบับแก้ไข</span>
        )}
      </div>
      {current && (
        <div>
          <img
            src={current.signatureImage}
            alt={"ลายเซ็นผู้รับทราบ " + current.signedName}
            className="monthly-signature-preview"
          />
          <p className="ack-card-note">
            ลงนามโดย {current.signedName} ·{" "}
            {signedFormat.format(current.signedAt.toDate())}
          </p>
        </div>
      )}
      {!current && blocked && <p className="ack-card-note">{blocked}</p>}
      <div className="ack-card-actions">
        <Link
          className="button"
          to={reportLink(index, current)}
          aria-label={`เปิดรายงาน ${name} ${monthLabel(index.month)}`}
        >
          <FileText size={17} aria-hidden="true" />{" "}
          {current ? "เปิดฉบับลงนาม" : "เปิดรายงาน"}
        </Link>
        {!current && !blocked && (
          <button
            className="button primary"
            disabled={disabled}
            onClick={() => onSign(item, name)}
          >
            <PenLine size={17} aria-hidden="true" />{" "}
            {signing === index.id ? "กำลังลงนาม…" : "รับทราบและลงนาม"}
          </button>
        )}
      </div>
      {previous.length > 0 && (
        <details className="ack-receipt-history">
          <summary>
            <History size={16} aria-hidden="true" /> ฉบับลงนามก่อนหน้า (
            {previous.length})
          </summary>
          <ul>
            {previous.map((receipt) => (
              <li key={receipt.id}>
                <Link to={reportLink(index, receipt)}>
                  {signedFormat.format(receipt.signedAt.toDate())} ·{" "}
                  {Object.keys(receipt.reviewed).length} วัน
                </Link>
              </li>
            ))}
          </ul>
        </details>
      )}
    </article>
  );
}
