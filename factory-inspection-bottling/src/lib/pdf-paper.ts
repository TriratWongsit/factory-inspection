import profile from "../data/pdf-print-profile.json";
import rawLayout from "../data/pdf-form-layout.json";
import reference from "../data/pdf-grid-reference.json";
import type { Role, SignatureRect, SignatureMapping } from "../types";
interface PageLayout {
  firstRow: number;
  lastRow: number;
  rowEdges: number[];
  sourceYEdges: number[];
  summarySlots: Record<Role, SignatureRect & { row: number }>;
}
interface FormLayout {
  sourceHash: string;
  columnEdges: number[];
  pages: PageLayout[];
}
export const formLayout = rawLayout as FormLayout;
export const pdfPaper = profile.paper;
function interpolate(value: number, source: number[], target: number[]) {
  if (source.length !== target.length || source.length < 2)
    throw new Error("ข้อมูลพิกัดพิมพ์ไม่ครบ");
  let index = source.findIndex(
    (v, i) => i < source.length - 1 && value >= v && value <= source[i + 1],
  );
  if (index < 0) index = value < source[0] ? 0 : source.length - 2;
  return (
    target[index] +
    ((value - source[index]) / (source[index + 1] - source[index])) *
      (target[index + 1] - target[index])
  );
}
export const paperX = (x: number) =>
  interpolate(x, reference.xEdges, formLayout.columnEdges);
export const paperY = (y: number, pageIndex = 0) => {
  const p = formLayout.pages[pageIndex];
  if (!p) throw new Error("ไม่พบหน้าของแบบฟอร์ม");
  return interpolate(y, p.sourceYEdges, p.rowEdges);
};
export function paperCell(
  pageIndex: number,
  row: number,
  col: number,
  colSpan = 1,
  rowSpan = 1,
): SignatureRect {
  const p = formLayout.pages[pageIndex],
    r = row - p.firstRow,
    c = col - 1;
  if (
    r < 0 ||
    r + rowSpan >= p.rowEdges.length ||
    c < 0 ||
    c + colSpan >= formLayout.columnEdges.length
  )
    throw new Error("เซลล์อยู่นอกพื้นที่พิมพ์");
  return {
    x: formLayout.columnEdges[c],
    y: p.rowEdges[r],
    width: formLayout.columnEdges[c + colSpan] - formLayout.columnEdges[c],
    height: p.rowEdges[r + rowSpan] - p.rowEdges[r],
  };
}
export function paperRect(
  rect: SignatureRect,
  summaryRole?: Role,
  pageIndex = 0,
): SignatureRect {
  if (summaryRole) {
    const { row, ...slot } =
      formLayout.pages[pageIndex].summarySlots[summaryRole];
    void row;
    return slot;
  }
  return {
    x: paperX(rect.x),
    y: paperY(rect.y, pageIndex),
    width: paperX(rect.x + rect.width) - paperX(rect.x),
    height: paperY(rect.y + rect.height, pageIndex) - paperY(rect.y, pageIndex),
  };
}
export function signaturePaperRect(
  mapping: SignatureMapping,
  pageIndex: number,
  role: Role,
  day?: number,
): SignatureRect {
  const position = mapping.pages.find((p) => p.pageIndex === pageIndex)?.roles[
    role
  ];
  if (!position) throw new Error("Mapping ไม่มีบทบาทของหน้านี้");
  if (day !== undefined) {
    if (role === "acknowledger")
      throw new Error("ผู้รับทราบลงนามเฉพาะช่องสรุป");
    if (!Number.isInteger(day) || day < 1 || day > 31)
      throw new Error("วันที่ลายเซ็นไม่ถูกต้อง");
    const b = paperCell(
      pageIndex,
      position.row + 1,
      mapping.firstDayColumn + day - 1,
    );
    return {
      x: b.x + 0.4,
      y: b.y + 0.4,
      width: b.width - 0.8,
      height: b.height - 0.8,
    };
  }
  const slot = formLayout.pages[pageIndex].summarySlots[role];
  if (slot.row !== position.row)
    throw new Error("Mapping ไม่ตรงกับแถวชื่อผู้ลงนามในต้นฉบับ");
  const { row, ...box } = slot;
  void row;
  return box;
}
export function reportMonthLabel(month?: string) {
  if (!month) return "ประจำเดือน....................พ.ศ. ............";
  if (!/^20\d{2}-(0[1-9]|1[0-2])$/.test(month))
    throw new Error("เดือนรายงานไม่ถูกต้อง");
  const [year, m] = month.split("-").map(Number),
    name = new Intl.DateTimeFormat("th-TH", {
      month: "long",
      timeZone: "Asia/Bangkok",
    }).format(new Date(Date.UTC(year, m - 1, 1, 12)));
  return `ประจำเดือน ${name} พ.ศ. ${year + 543}`;
}
