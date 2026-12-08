import { useEffect, useState } from "react";
import { printProfilePreview } from "../lib/print-preview";
import { errorText } from "./AppContext";
import { ErrorBox } from "./UI";
import PdfPreview from "./PdfPreview";
import type { PrintProfile } from "../types/print-profile";
import type { TemplateVersion } from "../types";
export default function PrintProfilePreview({
  profile,
  template,
  onReady,
  onFailure,
}: {
  profile: PrintProfile;
  template: TemplateVersion;
  onReady?: (ready: boolean) => void;
  onFailure?: (message: string) => void;
}) {
  const [url, setUrl] = useState(""),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(true);
  useEffect(() => {
    let active = true,
      created = "";
    setBusy(true);
    setError("");
    setUrl("");
    onReady?.(false);
    void printProfilePreview(profile, template)
      .then((bytes) => {
        if (active) {
          created = URL.createObjectURL(
            new Blob([bytes as BlobPart], { type: "application/pdf" }),
          );
          setUrl(created);
          onReady?.(true);
        }
      })
      .catch((e) => {
        if (active) {
          const message = errorText(e);
          setError(message);
          onFailure?.(message);
        }
      })
      .finally(() => {
        if (active) setBusy(false);
      });
    return () => {
      active = false;
      if (created) URL.revokeObjectURL(created);
    };
  }, [profile, template, onReady, onFailure]);
  return (
    <div className="import-print-preview">
      <p role="status">
        {profile.status === "Ready"
          ? "พร้อมใช้งาน — แบบฟอร์มของเครื่องจักรนี้ เติมผลตรวจและลายเซ็นตาม Workflow"
          : "Print Setup Required — ตรวจเครื่องจักรได้ แต่ส่วนที่ระบุด้านล่างยังแปลงเป็น PDF ไม่ครบ ผู้ดูแลตรวจเฉพาะส่วนนี้ได้จากต้นฉบับที่เก็บไว้"}
      </p>
      {JSON.parse(profile.layoutJson).formatNotes?.map((note: string) => (
        <p key={note} className="identity-note">
          {note}
        </p>
      ))}
      <ErrorBox message={error} />
      {busy && <p role="status">กำลังสร้างตัวอย่าง PDF…</p>}
      {url && <PdfPreview url={url} />}
      {url && (
        <a
          className="button"
          href={url}
          download={`${template.machineId}-form.pdf`}
        >
          ดาวน์โหลด PDF ตัวอย่างนี้
        </a>
      )}
    </div>
  );
}
