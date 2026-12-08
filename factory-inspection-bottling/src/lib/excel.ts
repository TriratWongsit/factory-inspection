import * as XLSX from "xlsx";
import type { ChecklistItem, Mapping } from "../types";
export const defaultMapping: Mapping = {
  order: "A",
  title: "B",
  method: "C",
  standard: "D",
  cilt: "E",
  minutes: "F",
  startRow: 8,
  endRow: 40,
};
// The department workbook prints some forms with a leading blank column and
// restarts numbering in each section. Keep the original worksheet values.
export function isBottlingForm(sheet: XLSX.WorkSheet) {
  return [sheet.A4?.v, sheet.B4?.v].some((value) =>
    /อาคารบรรจุสุรา.*กลุ่มงานบรรจุสุรา/.test(String(value ?? "")),
  );
}
// This daily form has no CILT column, and its standard time can be blank.
export function isCompactDaily(sheet: XLSX.WorkSheet) {
  return (
    /เวลาที่ควรใช้/.test(String(sheet.E5?.v ?? "")) &&
    String(sheet.F6?.v ?? "") === "1"
  );
}
function isDatedChecklist(sheet: XLSX.WorkSheet) {
  return (
    /เวลาที่ควรใช้/.test(String(sheet.E5?.v ?? "")) &&
    /^วันที่/.test(String(sheet.F5?.v ?? "").trim()) &&
    /^วันที่/.test(String(sheet.G5?.v ?? "").trim())
  );
}
export function suggestMapping(sheet: XLSX.WorkSheet): Mapping {
  const shifted =
    isBottlingForm(sheet) &&
    /^ลำดับที่$/.test(String(sheet.B5?.v ?? "").trim());
  const year68Vision =
    /^C\s*I\s*L\s*T$/i.test(String(sheet.F6?.v ?? "").trim()) &&
    /เวลาที่ควรใช้/.test(String(sheet.G5?.v ?? "")) &&
    /^1$/.test(String(sheet.H6?.v ?? ""));
  return {
    ...defaultMapping,
    ...(isCompactDaily(sheet) ? { cilt: "", minutes: "E" } : {}),
    ...(isDatedChecklist(sheet) ? { cilt: "", minutes: "E", startRow: 6 } : {}),
    ...(year68Vision
      ? {
          title: "C",
          method: "D",
          standard: "E",
          cilt: "F",
          minutes: "G",
          startRow: 7,
        }
      : {}),
    ...(shifted
      ? {
          order: "B",
          title: "C",
          method: "D",
          standard: "E",
          cilt: "F",
          minutes: "G",
        }
      : {}),
    endRow: Math.min(
      500,
      XLSX.utils.decode_range(sheet["!ref"] || "A1:F40").e.r + 1,
    ),
  };
}
export function parseSheet(
  sheet: XLSX.WorkSheet,
  mapping: Mapping,
): ChecklistItem[] {
  if (
    mapping.endRow - mapping.startRow > 500 ||
    mapping.startRow < 1 ||
    mapping.endRow < mapping.startRow
  )
    throw new Error("ช่วงแถวไม่ถูกต้อง (สูงสุด 500 แถว)");
  for (const key of [
    "order",
    "title",
    "method",
    "standard",
    "cilt",
    "minutes",
  ] as const)
    if (
      !(key === "cilt" && mapping[key] === "") &&
      !/^[A-Z]{1,3}$/.test(mapping[key])
    )
      throw new Error("คอลัมน์ต้องเป็น A–ZZZ");
  const items: ChecklistItem[] = [];
  const bottling = isBottlingForm(sheet);
  const compactDaily = isCompactDaily(sheet);
  const datedChecklist = isDatedChecklist(sheet);
  const unnumberedRobotCarton =
    compactDaily && /Robot Carton Erector/i.test(detectMetadata(sheet).name);
  let group = "";
  const seen = new Set<number>();
  for (let row = 1; row <= mapping.endRow; row++) {
    const val = (column: string) => String(sheet[column + row]?.v ?? "").trim();
    const order =
      bottling || compactDaily || datedChecklist
        ? items.length + 1
        : Number(val(mapping.order));
    const text = val(mapping.order);
    if (
      (unnumberedRobotCarton || datedChecklist) &&
      /^รายการความผิดปกติ/.test(text)
    )
      break;
    const unnumberedItem =
      unnumberedRobotCarton &&
      !text &&
      group &&
      !/^ชื่ออุปกรณ์/.test(val(mapping.title)) &&
      Boolean(
        val(mapping.title) && val(mapping.method) && val(mapping.standard),
      );
    if (!/^\d+$/.test(text) && !unnumberedItem) {
      if (
        text &&
        /ก่อนเริ่มงาน|ระหว่างเครื่อง|หลังหยุดเครื่อง|ระบบความปลอดภัย/.test(text)
      )
        group = text;
      continue;
    }
    if (row < mapping.startRow) continue;
    const time = val(mapping.minutes);
    const unspecifiedTime = (compactDaily || datedChecklist) && !time;
    const title = val(mapping.title),
      method = val(mapping.method),
      standard = val(mapping.standard),
      minutes = bottling && time === "เครื่องทำงาน" ? 0 : Number(time);
    // Some dated forms pre-number extra empty rows. Their printed cells
    // stay in the layout, but they are not inspection instructions.
    if (datedChecklist && !title && !method && !standard && !time) continue;
    if (seen.has(order)) throw new Error(`ลำดับ ${order} ซ้ำที่แถว ${row}`);
    seen.add(order);
    if (
      !title ||
      !method ||
      !standard ||
      !Number.isFinite(minutes) ||
      (minutes <= 0 &&
        !unspecifiedTime &&
        !(bottling && time === "เครื่องทำงาน"))
    )
      throw new Error(
        `แถว ${row}: ชื่อ วิธีตรวจ เกณฑ์ หรือเวลาไม่ครบ กรุณาปรับ Mapping`,
      );
    items.push({
      id: `item-${order}`,
      order,
      title,
      method,
      standard,
      cilt: val(mapping.cilt),
      minutes,
      group: group || "รายการตรวจสอบ",
      sourceRow: row,
    });
  }
  if (!items.length)
    throw new Error("ไม่พบรายการตรวจสอบ กรุณากำหนด Mapping สำหรับ Layout นี้");
  if (items.length > 32)
    throw new Error(
      "รุ่นนี้รองรับสูงสุด 32 รายการต่อแบบฟอร์ม กรุณาแบ่งแบบฟอร์ม",
    );
  items.sort((a, b) => a.order - b.order);
  if (items.some((x, i) => x.order !== i + 1))
    throw new Error("ลำดับรายการต้องต่อเนื่องตั้งแต่ 1 กรุณาตรวจ Mapping");
  return items;
}
export async function hashBytes(data: ArrayBuffer): Promise<string> {
  return Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", data)))
    .map((x) => x.toString(16).padStart(2, "0"))
    .join("");
}
export function detectMetadata(sheet: XLSX.WorkSheet) {
  const texts = Object.keys(sheet)
    .filter((k) => !k.startsWith("!"))
    .map((k) => String(sheet[k]?.v ?? ""));
  const joined = texts.join("\n");
  const header = texts.find((t) => t.includes("รหัสทรัพย์สิน")) ?? "";
  return {
    assetCode: joined.match(/TD-\d+(?:-\d+)*/i)?.[0]?.toUpperCase() ?? "",
    name:
      header.match(/สำนักงาน[.\s]+([^\n]+?)[.\s]+รหัสทรัพย์สิน/)?.[1]?.trim() ??
      "",
    formCode: joined.match(/OSP-FM-MA-\d+(?:-\d+)*\/\d+/)?.[0] ?? "",
    company: String(sheet.A1?.v ?? sheet.B1?.v ?? "").trim(),
    department: String(sheet.A4?.v ?? sheet.B4?.v ?? "")
      .trim()
      .replace(/\s+/g, " "),
    frequency:
      !isBottlingForm(sheet) && /รายสัปดาห์|weekly/i.test(joined)
        ? ("weekly" as const)
        : ("daily" as const),
  };
}
export function readWorkbook(data: ArrayBuffer) {
  if (data.byteLength > 10 * 1024 * 1024)
    throw new Error("ไฟล์ต้องไม่เกิน 10 MB");
  return XLSX.read(data, {
    type: "array",
    cellStyles: true,
    cellNF: true,
    sheetStubs: true,
    bookFiles: true,
  });
}
export { templateIdentity } from "./identity";
