import { ArrowUpRight } from "lucide-react";
import { Link } from "react-router-dom";
import { thaiDate } from "../lib/workflow";
import { Badge, Empty } from "./UI";
import type { Inspection } from "../types";
export default function InspectionTable({ rows }: { rows: Inspection[] }) {
  if (!rows.length)
    return (
      <Empty title="ยังไม่มีเอกสารในช่วงที่เลือก">
        ผลตรวจที่บันทึกใน Firestore จะแสดงที่นี่
        ลองเปลี่ยนช่วงวันที่หรือเริ่มตรวจเครื่องจักร
      </Empty>
    );
  return (
    <div className="table-scroll">
      <table className="data-table">
        <thead>
          <tr>
            <th>เครื่องจักร / รหัสทรัพย์สิน</th>
            <th>วันที่ตรวจ</th>
            <th>เจ้าหน้าที่</th>
            <th>ผลตรวจ</th>
            <th>สถานะเอกสาร</th>
            <th>
              <span className="sr-only">รายละเอียด</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((d) => (
            <tr key={d.id}>
              <td>
                <strong>{d.machineName}</strong>
                <small>{d.assetCode}</small>
              </td>
              <td>{thaiDate(d.date)}</td>
              <td>{d.ownerName}</td>
              <td>
                {d.results.some((r) => r.value === "X") ? (
                  <span className="text-red">
                    ผิดปกติ {d.results.filter((r) => r.value === "X").length}{" "}
                    รายการ
                  </span>
                ) : d.results.every((r) => r.value === "/") ? (
                  <span className="text-green">ปกติทุกรายการ</span>
                ) : (
                  <span className="muted">
                    ตรวจแล้ว {d.results.filter((r) => r.value).length}/
                    {d.results.length}
                  </span>
                )}
              </td>
              <td>
                <Badge status={d.status} />
              </td>
              <td>
                <Link
                  className="icon-button"
                  aria-label={`เปิดเอกสาร ${d.machineName} ${d.date}`}
                  to={`/inspect/${encodeURIComponent(d.id)}`}
                >
                  <ArrowUpRight size={18} />
                </Link>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
