import { useState } from "react";
import { collection, getDocs, limit, orderBy, query } from "firebase/firestore";
import { database } from "../lib/firebase";
import { PageHead, ErrorBox } from "../components/UI";
import { errorText } from "../components/AppContext";
export default function Audit() {
  const [rows, setRows] = useState<unknown[]>([]),
    [error, setError] = useState("");
  return (
    <>
      <PageHead
        title="Audit Logs"
        description="ประวัติเอกสารและการเปลี่ยนสิทธิ์ล่าสุด แก้ไขย้อนหลังไม่ได้"
      />
      <ErrorBox message={error} />
      <div className="button-row">
        {["auditLogs", "userAccessLogs"].map((name) => (
          <button
            className="button"
            key={name}
            onClick={() => {
              void getDocs(
                query(
                  collection(database(), name),
                  orderBy("at", "desc"),
                  limit(100),
                ),
              )
                .then((s) =>
                  setRows(s.docs.map((d) => ({ id: d.id, ...d.data() }))),
                )
                .catch((e) => setError(errorText(e)));
            }}
          >
            โหลด {name}
          </button>
        ))}
      </div>
      <pre className="audit-json">{JSON.stringify(rows, null, 2)}</pre>
    </>
  );
}
