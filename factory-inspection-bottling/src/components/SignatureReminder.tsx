import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { PenLine } from "lucide-react";
import { defaultSignature } from "../services/signatures";
import type { Role } from "../types";

// Warn before the user fills a form, not only when they press sign.
// Firestore Rules still decide at signing time; this is only a hint.
export default function SignatureReminder({
  uid,
  role,
}: {
  uid?: string;
  role: Role | null;
}) {
  const [missing, setMissing] = useState(false);
  useEffect(() => {
    let active = true;
    setMissing(false);
    if (!uid || !role) return;
    defaultSignature(uid, role)
      .then((s) => active && setMissing(!s))
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [uid, role]);
  if (!missing) return null;
  return (
    <div className="signature-reminder" role="status">
      <PenLine size={20} aria-hidden="true" />
      <span>
        ยังไม่มีลายเซ็นหลัก ต้องสร้างก่อนจึงจะส่งหรือลงนามเอกสารได้{" "}
        <Link to="/signature">ไปสร้างลายเซ็น</Link>
      </span>
    </div>
  );
}
