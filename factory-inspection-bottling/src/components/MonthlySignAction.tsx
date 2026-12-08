import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { PenLine } from "lucide-react";
import { errorText } from "./AppContext";
import {
  receiptId,
  type MonthlyAcknowledgment,
  type MonthlyInspectionIndex,
} from "../lib/monthly-acknowledgment";
import {
  getMonthlyIndex,
  getMonthlyReceipt,
  monthlySignBlock,
  signMonthlyInspection,
} from "../services/monthly-acknowledgments";
import type { UserProfile } from "../types";

export default function MonthlySignAction({
  form,
  month,
  profile,
  disabled,
  onSigned,
  onSigningChange,
}: {
  form: string;
  month: string;
  profile: UserProfile;
  disabled?: boolean;
  onSigningChange?: (signing: boolean) => void;
  onSigned?: (signed: MonthlyAcknowledgment) => Promise<void>;
}) {
  const [index, setIndex] = useState<MonthlyInspectionIndex | null>(null);
  const [receipt, setReceipt] = useState<MonthlyAcknowledgment | null>(null);
  const [loading, setLoading] = useState(true);
  const [signing, setSigning] = useState(false);
  const [error, setError] = useState("");
  const inFlight = useRef(false);

  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        const current = await getMonthlyIndex(form, month);
        const signed = current
          ? await getMonthlyReceipt(receiptId(current))
          : null;
        if (active) {
          setIndex(current);
          setReceipt(signed);
        }
      } catch (e) {
        if (active) setError(errorText(e));
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [form, month]);

  async function sign() {
    if (!index || inFlight.current) return;
    inFlight.current = true;
    setSigning(true);
    onSigningChange?.(true);
    setError("");
    try {
      const signed = await getMonthlyReceipt(
        await signMonthlyInspection(index, profile),
      );
      if (!signed) throw Error("ไม่พบใบที่ลงนาม กรุณาโหลดหน้าใหม่");
      setReceipt(signed);
      await onSigned?.(signed);
    } catch (e) {
      setError(errorText(e));
    } finally {
      inFlight.current = false;
      setSigning(false);
      onSigningChange?.(false);
    }
  }

  const blocked = index && monthlySignBlock(index, profile);
  return (
    <div>
      {loading && <small role="status">กำลังตรวจสถานะการลงนาม…</small>}
      {error && <p role="alert">{error}</p>}
      {receipt ? (
        <div>
          <img
            src={receipt.signatureImage}
            alt={"ลายเซ็นผู้รับทราบ " + receipt.signedName}
            className="monthly-signature-preview"
          />
          <small role="status">ลงนามแล้วโดย {receipt.signedName}</small>{" "}
          <Link
            className="text-link"
            to={
              "/reports?" +
              new URLSearchParams({
                form,
                month,
                machine: receipt.machineId,
                receipt: receipt.id,
              })
            }
          >
            เปิดฉบับลงนาม
          </Link>
        </div>
      ) : index && !blocked ? (
        <button
          type="button"
          className="button primary"
          disabled={disabled || signing}
          onClick={() => void sign()}
        >
          <PenLine size={17} aria-hidden="true" />{" "}
          {signing ? "กำลังลงนาม…" : "รับทราบและลงนาม"}
        </button>
      ) : !loading && !error ? (
        <small>{blocked || "ยังไม่มีผลส่งตรวจสำหรับใบนี้"}</small>
      ) : null}
    </div>
  );
}
