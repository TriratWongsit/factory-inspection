import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { ErrorBox, PageHead } from "../components/UI";

export const catalogPath = "/__factorycheck/forms-2568";
type Form = {
  sheet: string;
  department: string;
  period: string[];
  machine: string;
  assetCode: string;
  suggestedAsset: string;
  frequency?: string;
  pdf: string;
};
type Workbook = { id: string; name: string; forms: Form[] };

export default function SourceForms() {
  const [workbooks, setWorkbooks] = useState<Workbook[]>([]);
  const [department, setDepartment] = useState("");
  const [error, setError] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    void fetch(catalogPath, { signal: controller.signal })
      .then((response) => {
        if (!response.ok) throw Error("เปิดชุดแบบฟอร์มไม่ได้");
        return response.json() as Promise<Workbook[]>;
      })
      .then(setWorkbooks)
      .catch(() => {
        if (!controller.signal.aborted) setError("เปิดชุดแบบฟอร์มไม่ได้");
      });
    return () => controller.abort();
  }, []);
  return (
    <>
      <PageHead
        title="แบบฟอร์ม OSP-FM-MA-07 ปี 68"
        description="ต้นฉบับฝ่ายผลิตและฝ่ายช่างใน FactoryCheck รุ่นทดลอง"
      />
      <ErrorBox message={error} />
      <label>
        ฝ่าย{" "}
        <select
          value={department}
          onChange={(event) => setDepartment(event.target.value)}
        >
          <option value="">ทุกฝ่าย</option>
          <option value="ฝ่ายผลิต">ฝ่ายผลิตบรรจุ (OP)</option>
          <option value="ฝ่ายช่าง">ฝ่ายช่าง (MT)</option>
        </select>
      </label>
      {workbooks.map((workbook) => {
        const forms = workbook.forms.filter((form) =>
          form.department.includes(department),
        );
        if (!forms.length) return null;
        return (
          <section className="panel user-panel" key={workbook.id}>
            <h2>{workbook.name}</h2>
            <a className="button" href={catalogPath + "/" + workbook.id}>
              ดาวน์โหลด Excel ต้นฉบับ
            </a>
            <ul>
              {forms.map((form) => (
                <li key={form.sheet}>
                  <strong>{form.sheet}</strong> · {form.department} ·{" "}
                  {form.period.join(" / ") || "ตรวจรอบตามต้นฉบับ"}
                  {form.machine && <> · ชื่อในชีต: {form.machine}</>}
                  <>
                    {" "}
                    ·{" "}
                    {form.assetCode ||
                      (form.suggestedAsset
                        ? `รหัสอ้างอิงจากทะเบียน ${form.suggestedAsset} · รอยืนยัน`
                        : "รอยืนยันรหัสทรัพย์สิน")}
                  </>
                  {form.pdf && (
                    <>
                      {" "}
                      ·{" "}
                      <a
                        href={catalogPath + "/pdf/" + form.pdf}
                        target="_blank"
                        rel="noreferrer"
                      >
                        เปิด PDF ต้นฉบับสำหรับพิมพ์
                      </a>
                    </>
                  )}
                  {form.frequency && (
                    <>
                      {" "}
                      <Link
                        to={
                          "/import?" +
                          new URLSearchParams({
                            workbook: workbook.id,
                            sheet: form.sheet,
                            name: workbook.name,
                            department: form.department,
                          })
                        }
                      >
                        เปิดในหน้านำเข้า
                      </Link>
                    </>
                  )}
                </li>
              ))}
            </ul>
          </section>
        );
      })}
    </>
  );
}
