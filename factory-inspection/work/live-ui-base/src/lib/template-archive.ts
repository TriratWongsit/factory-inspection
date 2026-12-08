import type { TemplateArchive, TemplateChunk } from "../types/print-profile";
export const MAX_TEMPLATE_BYTES = 4 * 1024 * 1024;
const LEGACY_CHUNK_BYTES = 128 * 1024;
export const TEMPLATE_CHUNK_BYTES = 640 * 1024;
export const MAX_TEMPLATE_CHUNK_BASE64 =
  Math.ceil(TEMPLATE_CHUNK_BYTES / 3) * 4;
export function validateTemplateArchive(archive: TemplateArchive) {
  const chunkBytes = archive.chunkBytes ?? LEGACY_CHUNK_BYTES;
  if (
    !["xls", "xlsx"].includes(archive.format) ||
    !/^[a-f0-9]{64}$/.test(archive.sourceHash) ||
    !Number.isInteger(archive.byteLength) ||
    archive.byteLength <= 0 ||
    archive.byteLength > MAX_TEMPLATE_BYTES ||
    !Number.isInteger(archive.chunkCount) ||
    ![LEGACY_CHUNK_BYTES, TEMPLATE_CHUNK_BYTES].includes(chunkBytes) ||
    archive.chunkCount !== Math.ceil(archive.byteLength / chunkBytes)
  )
    throw Error(
      "ข้อมูลต้นฉบับที่เก็บไว้ไม่ถูกต้อง กรุณาให้ผู้ดูแลตรวจสอบก่อนดาวน์โหลด",
    );
}
export function templateArchive(
  bytes: ArrayBuffer,
  templateVersionId: string,
  sourceHash: string,
  fileName: string,
) {
  if (!bytes.byteLength || bytes.byteLength > MAX_TEMPLATE_BYTES)
    throw Error("เก็บต้นฉบับได้ไม่เกิน 4 MB ต่อไฟล์ ไม่มีการตัดไฟล์บางส่วน");
  const raw = new Uint8Array(bytes),
    chunks: TemplateChunk[] = [];
  for (let offset = 0; offset < raw.length; offset += TEMPLATE_CHUNK_BYTES) {
    const part = raw.slice(offset, offset + TEMPLATE_CHUNK_BYTES);
    let binary = "";
    for (let i = 0; i < part.length; i += 8192)
      binary += String.fromCharCode(...part.subarray(i, i + 8192));
    chunks.push({
      templateVersionId,
      sourceHash,
      index: chunks.length,
      total: Math.ceil(raw.length / TEMPLATE_CHUNK_BYTES),
      data: btoa(binary),
    });
  }
  const archive: TemplateArchive = {
    templateVersionId,
    format: /\.xlsx$/i.test(fileName) ? "xlsx" : "xls",
    sourceHash,
    byteLength: raw.length,
    chunkBytes: TEMPLATE_CHUNK_BYTES,
    chunkCount: chunks.length,
  };
  return { archive, chunks };
}
export async function restoreTemplateArchive(
  archive: TemplateArchive,
  chunks: TemplateChunk[],
  templateVersionId: string,
) {
  validateTemplateArchive(archive);
  if (
    chunks.length !== archive.chunkCount ||
    archive.byteLength > MAX_TEMPLATE_BYTES
  )
    throw Error("ต้นฉบับที่จัดเก็บไม่ครบ");
  const sorted = [...chunks].sort((a, b) => a.index - b.index),
    result = new Uint8Array(archive.byteLength);
  let offset = 0;
  for (const [index, c] of sorted.entries()) {
    if (
      c.index !== index ||
      c.templateVersionId !== templateVersionId ||
      c.sourceHash !== archive.sourceHash ||
      c.total !== chunks.length ||
      typeof c.data !== "string" ||
      c.data.length >
        Math.ceil((archive.chunkBytes ?? LEGACY_CHUNK_BYTES) / 3) * 4 ||
      !/^[A-Za-z0-9+/]*={0,2}$/.test(c.data)
    )
      throw Error("ส่วนต้นฉบับไม่ตรง Template Version");
    const raw = atob(c.data);
    if (offset + raw.length > result.length)
      throw Error("ขนาดต้นฉบับไม่ถูกต้อง");
    for (let i = 0; i < raw.length; i++) result[offset++] = raw.charCodeAt(i);
  }
  const digest = await crypto.subtle.digest("SHA-256", result),
    hash = Array.from(new Uint8Array(digest), (b) =>
      b.toString(16).padStart(2, "0"),
    ).join("");
  if (offset !== result.length || hash !== archive.sourceHash)
    throw Error("SHA-256 ของไฟล์ต้นฉบับไม่ตรง ไม่ส่งออกด้วย Template อื่นแทน");
  return result;
}
