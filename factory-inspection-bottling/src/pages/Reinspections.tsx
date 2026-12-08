import { frequencyLabels } from "../lib/workflow";
import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useApp, errorText } from "../components/AppContext";
import { Empty, Loading, ErrorBox, PageHead } from "../components/UI";
import {
  decideReinspection,
  reinspectionRequests,
  startReinspection,
} from "../services/inspection-slots";
import { templateVersions } from "../services/repository";
import { formFamily } from "../lib/inspection-slot";
import type { ReinspectionRequest } from "../types/inspection-slot";
const labels = {
  Pending: "รออนุมัติ",
  Approved: "อนุมัติแล้ว",
  Rejected: "ไม่อนุมัติ",
  Consumed: "สร้างรายการตรวจซ้ำแล้ว",
};
export default function Reinspections() {
  const app = useApp(),
    p = app.profile,
    navigate = useNavigate();
  const [rows, setRows] = useState<ReinspectionRequest[]>([]),
    [reasons, setReasons] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const load = async () => {
    if (p && app.cloud) setRows(await reinspectionRequests(p));
  };
  useEffect(() => {
    if (p && app.cloud)
      void reinspectionRequests(p)
        .then(setRows)
        .catch((e) => setError(errorText(e)))
        .finally(() => setLoading(false));
  }, [p, app.cloud]);
  const action = async (work: () => Promise<void>) => {
    setBusy(true);
    setError("");
    try {
      await work();
      await load();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  const visibleRows = rows.filter(
    (r) => app.workspace !== "operator" || r.requestedBy === p?.uid,
  );
  return (
    <>
      <PageHead
        eyebrow="REINSPECTION"
        title="คำขอตรวจซ้ำ"
        description="ตรวจหลังซ่อมหรือกรณีพิเศษต้องได้รับอนุมัติจากผู้ดูแลหรือผู้ตรวจสอบคนอื่น ไม่แทนที่ผลตรวจปกติ"
      />
      <section className="panel user-panel">
        <ErrorBox message={error} />
        <button
          className="button"
          disabled={busy}
          onClick={() => void action(load)}
        >
          โหลดคำขอล่าสุด
        </button>
        <p>
          Draft หรือ Returned ให้เจ้าของกลับไปแก้รายการเดิม หาก Draft
          ค้างและต้องให้ผู้อื่นตรวจ ให้เจ้าหน้าที่คนนั้นส่งคำขอพร้อมเหตุผล
          ผู้มีสิทธิ์จึงอนุมัติแยกได้
        </p>
        {rows.length === 100 && (
          <p>แสดง 100 คำขอล่าสุด โปรดตรวจประวัติเก่าเพิ่มเติมจากข้อมูลสำรอง</p>
        )}
        {loading && <Loading />}
        {!loading && !error && !visibleRows.length && (
          <Empty title="ยังไม่มีคำขอตรวจซ้ำ">
            เมื่อมีคำขอในหน้าที่ของคุณ จะแสดงที่นี่
          </Empty>
        )}
        <div className="table-scroll">
          <table>
            <thead>
              <tr>
                <th>เครื่อง / วันที่ / ประเภท</th>
                <th>คำขอและการพิจารณา</th>
                <th>การดำเนินการ</th>
              </tr>
            </thead>
            <tbody>
              {visibleRows.map((r) => (
                <tr key={r.id}>
                  <td>
                    {app.machines.find((m) => m.id === r.machineId)?.name ||
                      r.machineId}
                    <br />
                    ต้นฉบับ {r.date}
                    <br />
                    ตรวจซ้ำ {r.inspectionDate} · {frequencyLabels[r.frequency]}
                    <br />
                    {r.formFamily}
                  </td>
                  <td>
                    <strong>{labels[r.status]}</strong>
                    <p>{r.reason}</p>
                    <small>ผู้ขอ: {r.requestedByName}</small>
                    {r.decisionReason && (
                      <p>
                        ผู้พิจารณา {r.approvedByName}: {r.decisionReason}
                      </p>
                    )}
                  </td>
                  <td>
                    {r.status === "Pending" &&
                      p &&
                      (app.workspace === "admin" || app.role === "reviewer") &&
                      r.requestedBy !== p.uid && (
                        <>
                          <label>
                            เหตุผลการพิจารณา
                            <textarea
                              maxLength={2000}
                              value={reasons[r.id] || ""}
                              onChange={(e) =>
                                setReasons({
                                  ...reasons,
                                  [r.id]: e.target.value,
                                })
                              }
                            />
                          </label>
                          <button
                            className="button primary"
                            disabled={busy || !reasons[r.id]?.trim()}
                            onClick={() =>
                              void action(async () => {
                                await decideReinspection(
                                  r,
                                  true,
                                  reasons[r.id],
                                  p,
                                );
                              })
                            }
                          >
                            อนุมัติ
                          </button>
                          <button
                            className="button"
                            disabled={busy || !reasons[r.id]?.trim()}
                            onClick={() =>
                              void action(async () => {
                                await decideReinspection(
                                  r,
                                  false,
                                  reasons[r.id],
                                  p,
                                );
                              })
                            }
                          >
                            ไม่อนุมัติ
                          </button>
                        </>
                      )}
                    {r.status === "Approved" && p?.uid === r.requestedBy && (
                      <button
                        className="button primary"
                        disabled={busy}
                        onClick={() =>
                          void action(async () => {
                            const m = app.machines.find(
                              (m) => m.id === r.machineId,
                            );
                            if (!m) throw Error("ไม่พบเครื่องจักร");
                            const t = (await templateVersions(m.id)).find(
                              (t) =>
                                formFamily(t) === r.formFamily &&
                                t.frequency === r.frequency,
                            );
                            if (!t)
                              throw Error("ไม่พบแบบฟอร์มประเภทที่อนุมัติ");
                            const d = await startReinspection(r, m, t, p);
                            navigate(`/inspect/${encodeURIComponent(d.id)}`);
                          })
                        }
                      >
                        เริ่มตรวจซ้ำที่อนุมัติ
                      </button>
                    )}
                    {r.status === "Consumed" && (
                      <Link
                        className="text-link"
                        to={`/inspect/${encodeURIComponent(r.inspectionId)}`}
                      >
                        เปิดรายการตรวจซ้ำ
                      </Link>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {!rows.length && <p>ยังไม่มีคำขอ</p>}
      </section>
    </>
  );
}
