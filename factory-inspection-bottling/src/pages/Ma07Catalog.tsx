import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { collection, getDocs, limit, query } from "firebase/firestore";
import { Empty, ErrorBox, Loading, PageHead } from "../components/UI";
import { database } from "../lib/firebase";
import { audienceLabels, type FormAudience } from "../lib/form-audience";

type CatalogEntry = {
  id: string;
  file: string;
  sheet: string;
  machine: string;
  asset: string;
  detectedAsset: string;
  audience: FormAudience;
  periods: string[];
  imageCount: number;
  activeVersions: string;
  readyCount: number;
  reason: string;
  issues: string[];
  reviewJson?: string;
};
export default function Ma07Catalog() {
  const [rows, setRows] = useState<CatalogEntry[]>();
  const [search, setSearch] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    void getDocs(query(collection(database(), "ma07Catalog"), limit(100)))
      .then((snapshot) => {
        if (active)
          setRows(
            snapshot.docs
              .map((d) => ({ ...d.data(), id: d.id }) as CatalogEntry)
              .sort(
                (a, b) =>
                  a.file.localeCompare(b.file, "th") ||
                  a.sheet.localeCompare(b.sheet, "th"),
              ),
          );
      })
      .catch(() => {
        if (active) setError("เปิดทะเบียนฟอร์มปี 68 ไม่ได้");
      });
    return () => {
      active = false;
    };
  }, []);

  const shown = rows?.filter((row) =>
    [
      row.file,
      row.sheet,
      row.machine,
      row.asset,
      audienceLabels[row.audience],
    ].some((v) => v?.toLowerCase().includes(search.trim().toLowerCase())),
  );
  return (
    <>
      <PageHead
        title="ทะเบียนฟอร์มปี 68"
        description="OSP-FM-MA-07 · หน่วยบรรจุสุรา"
      />
      <Link className="text-link" to="/forms">
        กลับหน้าจัดการแบบฟอร์ม
      </Link>
      <ErrorBox message={error} />
      {!rows && !error && <Loading />}
      {rows && (
        <>
          <p>
            {rows.length} ชีต · เปิดใช้{" "}
            {rows.filter((row) => row.activeVersions).length} ชีต
          </p>
          <label className="search-input">
            ค้นหาเครื่องจักร ชีต หรือฝ่าย
            <input value={search} onChange={(e) => setSearch(e.target.value)} />
          </label>
          {!shown?.length && <Empty title="ไม่พบแบบฟอร์ม" />}
          <div className="machine-grid">
            {shown?.map((row) => (
              <section className="panel user-panel" key={row.id}>
                <h2>{row.machine || row.file}</h2>
                <p>
                  <strong>{row.sheet}</strong> · {audienceLabels[row.audience]}
                </p>
                <p>
                  {row.periods.join(" / ")} ·{" "}
                  {row.asset || row.detectedAsset || "รอยืนยันรหัสทรัพย์สิน"}
                  {row.imageCount > 0 && <> · รูปประกอบ {row.imageCount} รูป</>}
                </p>
                <p>
                  {row.activeVersions
                    ? "เปิดใช้แล้ว · ส่งออก PDF และ Excel ได้"
                    : row.readyCount
                      ? "ชุดพิมพ์ผ่านการทดสอบ · รอเปิดใช้"
                      : "รอตรวจรับ"}
                </p>
                {row.reason && <p>{row.reason}</p>}
                {row.issues.length > 0 && <p>{row.issues.join(" · ")}</p>}
                {row.reviewJson && (
                  <a
                    className="text-link"
                    href={`data:application/json;charset=utf-8,${encodeURIComponent(row.reviewJson)}`}
                    download={`ma07-rounds-${row.id}.json`}
                  >
                    ดาวน์โหลดรายการสำหรับยืนยันรอบตรวจ
                  </a>
                )}
                {row.activeVersions
                  ?.split(",")
                  .filter(Boolean)
                  .map((id) => (
                    <Link
                      className="button"
                      to={`/templates/${encodeURIComponent(id)}/print`}
                      key={id}
                    >
                      เปิดชุดพิมพ์
                    </Link>
                  ))}
                <p>
                  <small>{row.file}</small>
                </p>
              </section>
            ))}
          </div>
        </>
      )}
    </>
  );
}
