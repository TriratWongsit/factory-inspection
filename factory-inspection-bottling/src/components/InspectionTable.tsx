import { ArrowUpRight } from "lucide-react";
import { Link } from "react-router-dom";
import { inspectionKindLabel, inspectionStatusLabel, thaiDate } from "../lib/workflow";
import { Badge, Empty } from "./UI";
import type { Inspection } from "../types";
export default function InspectionTable({ rows }: { rows: Inspection[] }) {
  if (!rows.length)
    return (
      <Empty title="ยังไม่มีเอกสารในช่วงที่เลือก">
        ผลตรวจที่บันทึกไว้จะแสดงที่นี่
        ลองเปลี่ยนช่วงวันที่หรือเริ่มตรวจเครื่องจักร
      </Empty>
    );
  return (
    <div className="table-scroll">
      <table className="data-table inspection-table">
        <thead>
          <tr>
            <th scope="col">เครื่องจักร / รหัสทรัพย์สิน</th>
            <th scope="col" className="inspection-table-wide">
              วันที่ตรวจ
            </th>
            <th scope="col" className="inspection-table-wide">
              เจ้าหน้าที่
            </th>
            <th scope="col" className="inspection-table-wide">
              ผลตรวจ
            </th>
            <th scope="col" className="inspection-table-wide">
              สถานะเอกสาร
            </th>
            <th>
              <span className="sr-only">รายละเอียด</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((d) => {
            const abnormal = d.results.filter((r) => r.value === "X").length;
            const completed = d.results.filter((r) => r.value).length;
            const result = abnormal ? (
              <span className="text-red">ผิดปกติ {abnormal} รายการ</span>
            ) : d.results.length > 0 && completed === d.results.length ? (
              <span className="text-green">ปกติทุกรายการ</span>
            ) : (
              <span className="muted">
                ตรวจแล้ว {completed}/{d.results.length}
              </span>
            );
            return (
              <tr key={d.id}>
                <td>
                  <strong>{d.machineName}</strong>
                  <small>{d.assetCode}</small>
                  <small className="inspection-kind">{inspectionKindLabel(d)}</small>
                  <div className="inspection-table-compact">
                    <small>
                      {thaiDate(d.date)} · {d.ownerName}
                    </small>
                    <div>
                      <Badge
                        status={d.status}
                        label={inspectionStatusLabel(d)}
                      />{" "}
                      {result}
                    </div>
                  </div>
                </td>
                <td className="inspection-table-wide">{thaiDate(d.date)}</td>
                <td className="inspection-table-wide">{d.ownerName}</td>
                <td className="inspection-table-wide">{result}</td>
                <td className="inspection-table-wide">
                  <Badge status={d.status} label={inspectionStatusLabel(d)} />
                </td>
                <td>
                  <Link
                    className="button small inspection-table-open"
                    aria-label={`เปิดเอกสาร ${d.machineName} ${d.date}`}
                    to={`/inspect/${encodeURIComponent(d.id)}`}
                  >
                    <span>เปิดเอกสาร</span> <ArrowUpRight size={18} />
                  </Link>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
