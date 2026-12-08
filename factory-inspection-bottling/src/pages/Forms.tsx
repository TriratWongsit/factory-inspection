import { useState } from "react";
import { Link } from "react-router-dom";
import { useApp } from "../components/AppContext";
import { PageHead } from "../components/UI";
export default function Forms() {
  const app = useApp(),
    [search, setSearch] = useState("");
  return (
    <>
      <PageHead
        title="จัดการรูปแบบ PDF"
        description="เปิดรูปแบบจาก Excel ที่นำเข้าไว้แล้ว ตรวจ Preview หรือสร้างเวอร์ชันปรับตำแหน่ง โดยไม่ต้องอัปโหลดไฟล์ซ้ำ"
      />
      <Link className="button" to="/forms/ma07-2568">ทะเบียนฟอร์ม OSP-FM-MA-07 ปี 68</Link>
      <label className="search-input">
        ค้นหาเครื่องจักร
        <input value={search} onChange={(e) => setSearch(e.target.value)} />
      </label>
      <div className="machine-grid">
        {app.machines
          .filter((m) =>
            (m.name + m.assetCode).toLowerCase().includes(search.toLowerCase()),
          )
          .map((m) => (
            <section className="panel user-panel" key={m.id}>
              <h2>{m.name}</h2>
              <p>
                {m.assetCode} · {m.printStatus || "Print Setup Required"}
              </p>
              <Link
                className="button primary"
                to={`/templates/${encodeURIComponent(m.templateVersionId)}/print`}
              >
                ดู / ปรับรูปแบบ PDF
              </Link>
              <Link
                className="text-link"
                to={`/templates/${encodeURIComponent(m.templateVersionId)}`}
              >
                รายการตรวจและเวอร์ชัน
              </Link>
            </section>
          ))}
      </div>
      {!app.machines.length && (
        <p>
          ยังไม่มีเครื่องจักร{" "}
          <Link to="/import">นำเข้าเครื่องจักรครั้งแรก</Link>
        </p>
      )}
    </>
  );
}
