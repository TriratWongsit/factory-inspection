import { frequencyLabels } from "../lib/workflow";
import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { routeDocumentId } from "../lib/route-document-id";
import { ArrowLeft, FileCheck2 } from "lucide-react";
import { useApp, errorText } from "../components/AppContext";
import { ErrorBox, Loading, PageHead } from "../components/UI";
import { template } from "../services/repository";
import type { TemplateVersion } from "../types";
export default function Template() {
  const app = useApp(),
    params = useParams(),
    id = routeDocumentId(params.id),
    [data, setData] = useState<TemplateVersion | null>(null),
    [error, setError] = useState("");
  useEffect(() => {
    let active = true;
    if (!id) return;
    const get = async () => {
      try {
        if (!app.cloud) throw new Error("กรุณายืนยันตัวตนเพื่ออ่านเวอร์ชันนี้");
        const t = await template(id);
        if (active) setData(t);
      } catch (e) {
        if (active) setError(errorText(e));
      }
    };
    void get();
    return () => {
      active = false;
    };
  }, [id, app.cloud]);
  if (error) return <ErrorBox message={error} />;
  if (!data) return <Loading />;
  return (
    <>
      <Link className="back-link" to="/machines">
        <ArrowLeft size={16} />
        แบบฟอร์มหน่วยบรรจุสุรา
      </Link>
      <PageHead
        eyebrow="IMMUTABLE TEMPLATE VERSION"
        title={`${data.formCode} · เวอร์ชัน ${data.version}`}
        description={`${data.items.length} รายการ · ${frequencyLabels[data.frequency]} · ต้นฉบับ ${data.sourceFile}`}
        action={
          app.workspace === "admin" ? (
            <Link
              className="button"
              to={`/templates/${encodeURIComponent(data.id)}/signatures`}
            >
              ตำแหน่งลายเซ็น / Mapping
            </Link>
          ) : undefined
        }
      />
      <div className="identity-note">
        <FileCheck2 size={21} />
        <p>
          เวอร์ชันนี้เก็บถาวร ผลตรวจย้อนหลังจะอ้างอิงรายการและเกณฑ์เดิม
          หากต้องเปลี่ยนรายการให้ Import เป็นเวอร์ชันใหม่
        </p>
      </div>
      <Link
        className="button"
        to={`/templates/${encodeURIComponent(data.id)}/print`}
      >
        ดูตัวอย่างและรูปแบบ PDF ที่จัดเก็บไว้
      </Link>
      {[...new Set(data.items.map((i) => i.group))].map((group) => (
        <section className="panel" key={group}>
          <div className="panel-heading">
            <h2>{group}</h2>
          </div>
          {data.items
            .filter((i) => i.group === group)
            .map((i) => (
              <article className="template-item" key={i.id}>
                <span className="item-number">{i.order}</span>
                <div>
                  <h3>{i.title}</h3>
                  <p>{i.method}</p>
                  <div className="standard">
                    <span>เกณฑ์มาตรฐาน</span>
                    {i.standard}
                  </div>
                  <small>
                    {i.cilt} ·{" "}
                    {i.minutes
                      ? `${i.minutes} นาที`
                      : data.mapping.cilt === ""
                        ? "ไม่ระบุเวลา"
                        : "เครื่องทำงาน"}{" "}
                    · แถวต้นฉบับ {i.sourceRow}
                  </small>
                </div>
              </article>
            ))}
        </section>
      ))}
    </>
  );
}
