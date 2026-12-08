import { useRef, useState } from "react";
import { Link } from "react-router-dom";
import { ChevronRight, PenLine } from "lucide-react";
import { errorText, useApp } from "./AppContext";
import { ErrorBox } from "./UI";
import { verifySignature } from "../lib/firebase";
import {
  bulkEligibility,
  bulkTarget,
  hasAbnormalResult,
  processBulk,
  type BulkOutcome,
  type BulkRole,
} from "../lib/bulk-workflow";
import { inspectionKindLabel, thaiDate } from "../lib/workflow";
import { template, transition } from "../services/repository";
import { defaultSignature } from "../services/signatures";
import type { Inspection, UserProfile } from "../types";

export default function BulkActions({
  rows,
  role,
  profile,
  more,
  reviewTable,
}: {
  rows: Inspection[];
  role: BulkRole;
  profile: UserProfile;
  more: boolean;
  reviewTable?: {
    loading: boolean;
    monthScoped: boolean;
    loadMonth: () => Promise<Inspection[]>;
    onBusy: (busy: boolean) => void;
    onSuccess: (ids: Set<string>) => void;
  };
}) {
  const app = useApp();
  const [opened, setOpened] = useState(false);
  const [filter, setFilter] = useState<"all" | "normal" | "abnormal">("all");
  const [selected, setSelected] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [selecting, setSelecting] = useState(false);
  const [error, setError] = useState("");
  const [outcomes, setOutcomes] = useState<BulkOutcome[]>([]);
  const [done, setDone] = useState(0);
  const [total, setTotal] = useState(0);
  const lock = useRef(false);
  const visible = rows.filter(
    (d) => filter === "all" || (filter === "abnormal") === hasAbnormalResult(d),
  );
  const eligible = visible.filter((d) => !bulkEligibility(d, role, profile));
  const chosen = rows.filter(
    (d) => selected.includes(d.id) && !bulkEligibility(d, role, profile),
  );
  const unavailable = busy || selecting || reviewTable?.loading;
  const label = role === "reviewer" ? "ยืนยันตรวจสอบทั้งหมด" : "รับทราบทั้งหมด";
  const toggle = (id: string) =>
    setSelected((prev) =>
      prev.includes(id) ? prev.filter((v) => v !== id) : [...prev, id],
    );
  const run = async () => {
    if (lock.current || !chosen.length) return;
    const countX = chosen.filter(hasAbnormalResult).length;
    if (
      !(await app.confirm({
        title: `${label} ${chosen.length} รายการ?`,
        message: `ปกติ ${chosen.length - countX} รายการ · พบ X ${countX} รายการ\nผู้ลงนาม: ${profile.name}\nบทบาท: ${role === "reviewer" ? "ผู้ตรวจสอบ" : "ผู้รับทราบ"}\n\nระบบจะบันทึกลายเซ็นในเอกสารแต่ละรายการ`,
        confirmLabel: label,
      }))
    )
      return;
    lock.current = true;
    setBusy(true);
    reviewTable?.onBusy(true);
    setError("");
    setOutcomes([]);
    setDone(0);
    setTotal(chosen.length);
    try {
      if (!(await defaultSignature(profile.uid, role)))
        throw new Error(
          "กรุณาสร้างลายเซ็นหลักในหน้า ‘ลายเซ็นของฉัน’ ก่อนดำเนินการ",
        );
      // Ask at most once per set. Each transaction rechecks the same Google
      // session without opening a popup, and Firestore Rules remain final.
      await verifySignature({ expectedUid: profile.uid });
      const cache = new Map<string, Awaited<ReturnType<typeof template>>>();
      const result = await processBulk(
        chosen,
        async (d) => {
          let form = cache.get(d.templateVersionId);
          if (!form) {
            form = await template(d.templateVersionId);
            cache.set(d.templateVersionId, form);
          }
          await transition(d, bulkTarget(role), profile, form, "", {
            interactive: false,
            strictRevision: true,
          });
        },
        (item, progress) => {
          setOutcomes((previous) => [...previous, item]);
          setDone(progress);
        },
      );
      const success = new Set(
        result.filter((x) => x.status === "success").map((x) => x.id),
      );
      setSelected((previous) => previous.filter((id) => !success.has(id)));
      if (success.size) reviewTable?.onSuccess(success);
    } catch (e) {
      setError(errorText(e));
    } finally {
      lock.current = false;
      setBusy(false);
      reviewTable?.onBusy(false);
    }
  };
  const feedback = (
    <>
      <ErrorBox message={error} />
      {error.includes("ลายเซ็นหลัก") && (
        <Link className="button" to="/signature">
          ตั้งลายเซ็นของฉัน
        </Link>
      )}
      {busy && (
        <p role="status">
          กำลังดำเนินการ {done} / {total} รายการ กรุณาเปิดหน้านี้ไว้
        </p>
      )}
      {!!outcomes.length && (
        <div className="bulk-summary" role="status">
          <strong>
            สำเร็จ {outcomes.filter((x) => x.status === "success").length} /{" "}
            {total} รายการ
          </strong>
          {outcomes.some((x) => x.status !== "success") && (
            <p>ตรวจสถานะรายการที่ยังไม่สำเร็จก่อนลองอีกครั้ง</p>
          )}
          <ul>
            {outcomes
              .filter((x) => x.status !== "success")
              .map((x) => (
                <li key={x.id}>
                  {rows.find((d) => d.id === x.id)?.machineName || x.id}:{" "}
                  {x.message}
                </li>
              ))}
          </ul>
          {done < total && (
            <p>
              หยุดก่อนครบชุด เหลือ {total - done} รายการที่ยังไม่ได้ดำเนินการ
            </p>
          )}
        </div>
      )}
    </>
  );
  if (reviewTable) {
    const allChecked =
      eligible.length > 0 && eligible.every((d) => selected.includes(d.id));
    const selectMonth = async () => {
      if (lock.current || unavailable) return;
      setSelecting(true);
      reviewTable.onBusy(true);
      setError("");
      try {
        const documents = more ? await reviewTable.loadMonth() : rows;
        setSelected(
          documents
            .filter((d) => !bulkEligibility(d, role, profile))
            .map((d) => d.id),
        );
      } catch (e) {
        setError(errorText(e));
      } finally {
        setSelecting(false);
        reviewTable.onBusy(false);
      }
    };
    return (
      <>
        <div className="review-batch">
          {reviewTable.monthScoped && (more || eligible.length > 0) && (
            <button
              type="button"
              className="button review-month-action"
              disabled={unavailable}
              onClick={() =>
                allChecked && !more ? setSelected([]) : void selectMonth()
              }
            >
              {selecting
                ? "กำลังโหลดทั้งเดือน…"
                : allChecked && !more
                  ? "ล้างที่เลือก"
                  : "เลือกทั้งเดือน"}
            </button>
          )}
          <span aria-live="polite">เลือก {chosen.length} เอกสาร</span>
          <button
            type="button"
            className="button primary"
            disabled={unavailable || !chosen.length}
            onClick={() => void run()}
          >
            <PenLine size={17} /> รับรองที่เลือก
          </button>
        </div>
        {rows.length > 0 && (
          <div className="review-table-wrap">
            <table className="review-table">
              <thead>
                <tr>
                  <th scope="col">
                    <label className="review-pick">
                      <input
                        type="checkbox"
                        aria-label="เลือกเอกสารที่แสดงและรับรองพร้อมกันได้"
                        checked={allChecked}
                        ref={(input) => {
                          if (input)
                            input.indeterminate =
                              !allChecked && chosen.length > 0;
                        }}
                        disabled={unavailable || !eligible.length}
                        onChange={() =>
                          setSelected(
                            allChecked ? [] : eligible.map((d) => d.id),
                          )
                        }
                      />
                    </label>
                  </th>
                  <th scope="col">เครื่องจักร</th>
                  <th scope="col" className="review-date">
                    วันที่ตรวจ
                  </th>
                  <th scope="col" className="review-owner">
                    ผู้ตรวจ
                  </th>
                  <th scope="col">ผลตรวจ</th>
                  <th scope="col">
                    <span className="sr-only">เปิดรายละเอียด</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {rows.map((d) => {
                  const blocked = bulkEligibility(d, role, profile);
                  const count = d.results.filter((r) => r.value === "X").length;
                  const checked = selected.includes(d.id) && !blocked;
                  return (
                    <tr
                      key={d.id}
                      className={checked ? "review-selected" : undefined}
                    >
                      <td>
                        <label
                          className="review-pick"
                          title={blocked || undefined}
                        >
                          <input
                            type="checkbox"
                            aria-label={`เลือก ${d.machineName} ${thaiDate(d.date)}`}
                            checked={checked}
                            disabled={unavailable || !!blocked}
                            onChange={() => toggle(d.id)}
                          />
                        </label>
                      </td>
                      <td>
                        <strong>{d.machineName}</strong>
                        <small>{d.assetCode}</small>
                        <small className="inspection-kind">{inspectionKindLabel(d)}</small>
                        <small className="review-mobile-meta">
                          {thaiDate(d.date)} · {d.ownerName}
                        </small>
                      </td>
                      <td className="review-date">{thaiDate(d.date)}</td>
                      <td className="review-owner">{d.ownerName}</td>
                      <td>
                        <span
                          className={`review-status ${count ? "abnormal" : "normal"}`}
                        >
                          {count ? `พบ X ${count} ข้อ` : "ปกติ"}
                        </span>
                      </td>
                      <td>
                        <Link
                          className="review-open"
                          aria-label="ตรวจสอบเอกสาร"
                          title={blocked || "ตรวจสอบเอกสาร"}
                          to={`/inspect/${encodeURIComponent(d.id)}`}
                        >
                          <ChevronRight size={19} />
                        </Link>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        <div className="review-feedback">{feedback}</div>
      </>
    );
  }
  return (
    <section className="panel bulk-panel" aria-label="ดำเนินการหลายเอกสาร">
      <div className="panel-heading">
        <div>
          <h2>ดำเนินการหลายเอกสาร</h2>
          <p>ตรวจรายการก่อนเลือกและลงนามในครั้งเดียว</p>
        </div>
        <button
          type="button"
          className="button"
          onClick={() => setOpened((v) => !v)}
          aria-expanded={opened}
        >
          {opened ? "ซ่อนรายการ" : label}
        </button>
      </div>
      {opened && (
        <>
          <p className="identity-note">
            รายการที่พบ X ต้องเปิดตรวจและดำเนินการรายเอกสาร
            เพราะระบบยังแยกความผิดปกติวิกฤตไม่ได้
          </p>
          {more && (
            <p className="identity-note">
              เลือกได้เฉพาะรายการที่โหลดแล้ว กด “ดูรายการเพิ่มเติม”
              ด้านล่างเพื่อโหลดงานอื่น
            </p>
          )}
          <label className="bulk-filter">
            ประเภทผลตรวจ{" "}
            <select
              value={filter}
              disabled={busy}
              onChange={(e) => setFilter(e.target.value as typeof filter)}
            >
              <option value="all">ทั้งหมด</option>
              <option value="normal">ปกติ</option>
              <option value="abnormal">พบ X</option>
            </select>
          </label>
          <div className="bulk-toolbar">
            <button
              type="button"
              className="button"
              disabled={busy || !eligible.length}
              onClick={() =>
                setSelected((prev) => [
                  ...new Set([...prev, ...eligible.map((d) => d.id)]),
                ])
              }
            >
              เลือกทั้งหมดที่แสดง
            </button>
            <button
              type="button"
              className="button"
              disabled={busy || !selected.length}
              onClick={() => setSelected([])}
            >
              ยกเลิกการเลือก
            </button>
            <strong aria-live="polite">เลือก {chosen.length} รายการ</strong>
          </div>
          <div className="bulk-list">
            {visible.map((d) => {
              const blocked = bulkEligibility(d, role, profile);
              return (
                <article className="bulk-item" key={d.id}>
                  <label>
                    <input
                      type="checkbox"
                      checked={selected.includes(d.id) && !blocked}
                      disabled={busy || !!blocked}
                      onChange={() => toggle(d.id)}
                    />{" "}
                    <strong>{d.machineName}</strong> · {d.assetCode} ·{" "}
                    {thaiDate(d.date)} · {inspectionKindLabel(d)}
                  </label>
                  <p>
                    ผู้ตรวจ: {d.ownerName}{" "}
                    {hasAbnormalResult(d) ? "· พบ X" : "· ปกติ"}
                  </p>
                  {hasAbnormalResult(d) && (
                    <details>
                      <summary>ดูรายละเอียดความผิดปกติ</summary>
                      <ul>
                        {d.results
                          .filter((r) => r.value === "X")
                          .map((r) => (
                            <li key={r.itemId}>
                              {r.itemId}: {r.note || "ไม่มีรายละเอียด"}
                            </li>
                          ))}
                      </ul>
                    </details>
                  )}
                  {blocked && (
                    <p className="text-red">
                      {blocked}{" "}
                      <Link to={`/inspect/${encodeURIComponent(d.id)}`}>
                        เปิดเอกสาร
                      </Link>
                    </p>
                  )}
                </article>
              );
            })}
          </div>
          {feedback}
          <button
            type="button"
            className="button primary"
            disabled={busy || !chosen.length}
            onClick={() => void run()}
          >
            {outcomes.length ? "ลองรายการที่ยังไม่สำเร็จ" : label} (
            {chosen.length})
          </button>
        </>
      )}
    </section>
  );
}
