import { useRef, useState } from "react";
import { Link } from "react-router-dom";
import { errorText } from "./AppContext";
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
import { thaiDate } from "../lib/workflow";
import { inspectionPage, template, transition } from "../services/repository";
import { defaultSignature } from "../services/signatures";
import type { Inspection, UserProfile } from "../types";

export default function BulkActions({
  role,
  profile,
  from,
  to,
}: {
  role: BulkRole;
  profile: UserProfile;
  from: string;
  to: string;
}) {
  const [opened, setOpened] = useState(false);
  const [rows, setRows] = useState<Inspection[]>([]);
  const [loading, setLoading] = useState(false);
  const [filter, setFilter] = useState<"all" | "normal" | "abnormal">("all");
  const [selected, setSelected] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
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
  const label = role === "reviewer" ? "ยืนยันตรวจสอบทั้งหมด" : "รับทราบทั้งหมด";
  const open = async () => {
    setOpened(true); setLoading(true); setSelected([]); setOutcomes([]); setError("");
    try {
      const all: Inspection[] = [];
      let cursor: Awaited<ReturnType<typeof inspectionPage>>["cursor"] | undefined;
      let more: boolean;
      do {
        const page = await inspectionPage(profile, role, from, to, cursor, [role === "reviewer" ? "Submitted" : "Reviewed"]);
        all.push(...page.rows); cursor = page.cursor; more = page.hasMore;
        if (more && !cursor) throw new Error("ไม่สามารถโหลดรายการทั้งหมด กรุณาลองใหม่");
      } while (more);
      setRows(all.filter((d) => role === "reviewer" ? d.status === "Submitted" : d.status === "Reviewed"));
    } catch (e) { setRows([]); setError(errorText(e)); }
    finally { setLoading(false); }
  };
  const toggle = (id: string) =>
    setSelected((prev) =>
      prev.includes(id) ? prev.filter((v) => v !== id) : [...prev, id],
    );
  const run = async () => {
    if (lock.current || !chosen.length) return;
    const countX = chosen.filter(hasAbnormalResult).length;
    if (
      !window.confirm(
        `${label} ${chosen.length} รายการ\nปกติ ${chosen.length - countX} รายการ · พบ X ${countX} รายการ\nผู้ลงนาม: ${profile.name}\nบทบาท: ${role === "reviewer" ? "ผู้ตรวจสอบ" : "ผู้รับทราบ"}\n\nระบบจะบันทึกลายเซ็นในเอกสารแต่ละรายการ ยืนยันหรือไม่?`,
      )
    )
      return;
    lock.current = true;
    setBusy(true);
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
    } catch (e) {
      setError(errorText(e));
    } finally {
      lock.current = false;
      setBusy(false);
    }
  };
  return (
    <section className="bulk-panel" aria-label="ดำเนินการหลายเอกสาร">
        <button
          type="button"
          className="button"
          disabled={loading || busy}
          onClick={() => opened ? setOpened(false) : void open()}
          aria-expanded={opened}
        >
          {opened ? "ซ่อนรายการ" : label}
        </button>
      {opened && (
        <>
          <p>ช่วงวันที่ {from} ถึง {to} · {loading ? "กำลังโหลดรายการทั้งหมด…" : `${rows.length} รายการรอดำเนินการ`}</p>
          <p className="identity-note">
            รายการที่พบ X ต้องเปิดตรวจและดำเนินการรายเอกสาร
            เพราะระบบยังแยกความผิดปกติวิกฤตไม่ได้
          </p>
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
                    {thaiDate(d.date)}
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
              <p>รายการที่ยังไม่สำเร็จยังคงเลือกไว้ ตรวจสถานะก่อนลองอีกครั้ง</p>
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
                  หยุดก่อนครบชุด เหลือ {total - done}{" "}
                  รายการที่ยังไม่ได้ดำเนินการ
                </p>
              )}
            </div>
          )}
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
