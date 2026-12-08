import { doc, getDoc } from "firebase/firestore";
import { database } from "../lib/firebase";
import type { TemplateVersion } from "../types";
import { readPreparedForm } from "../lib/prepared-form";

export const PREPARED_CHUNK_BYTES = 480 * 1024;
export const PREPARED_MAX_BYTES = 8 * 1024 * 1024;

export async function loadPreparedForm(t: TemplateVersion) {
  const db = database(),
    snap = await getDoc(doc(db, "formPackages", t.id));
  if (!snap.exists()) throw Error("ยังไม่มีชุดพิมพ์ที่ตรวจรับสำหรับฉบับนี้");
  const d = snap.data();
  if (
    d.sourceHash !== t.sourceHash ||
    d.sheet !== t.sheetName ||
    !/^[a-f0-9]{64}$/.test(String(d.sha256)) ||
    !Number.isSafeInteger(d.byteLength) ||
    d.byteLength <= 0 ||
    d.byteLength > PREPARED_MAX_BYTES ||
    d.chunkCount !== Math.ceil(d.byteLength / PREPARED_CHUNK_BYTES)
  )
    throw Error("ทะเบียนชุดพิมพ์ไม่ตรงฉบับ");
  const parts = await Promise.all(
    Array.from({ length: d.chunkCount }, (_, index) =>
      getDoc(doc(db, "formPackageChunks", t.id + "__" + index)),
    ),
  );
  const bytes = new Uint8Array(d.byteLength);
  let offset = 0;
  for (const [index, part] of parts.entries()) {
    const value = part.data();
    if (
      !value ||
      value.templateVersionId !== t.id ||
      value.index !== index ||
      value.sha256 !== d.sha256 ||
      typeof value.data !== "string" ||
      value.data.length > Math.ceil(PREPARED_CHUNK_BYTES / 3) * 4
    )
      throw Error("อ่านชุดพิมพ์ได้ไม่ครบ");
    const decoded = atob(value.data);
    if (
      decoded.length !== Math.min(PREPARED_CHUNK_BYTES, bytes.length - offset)
    )
      throw Error("ความยาวชุดพิมพ์ไม่ตรงทะเบียน");
    for (let i = 0; i < decoded.length; i++)
      bytes[offset++] = decoded.charCodeAt(i);
  }
  const actual = Array.from(
    new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)),
    (n) => n.toString(16).padStart(2, "0"),
  ).join("");
  if (actual !== d.sha256) throw Error("ตรวจสอบชุดพิมพ์ไม่ผ่าน");
  return readPreparedForm(bytes, t);
}
