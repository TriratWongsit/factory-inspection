import {
  PDFDocument,
  rgb,
  pushGraphicsState,
  popGraphicsState,
  rectangle,
  clip,
  endPath,
} from "pdf-lib";
import { cellCoordinates } from "./cell-address";
import { profileLayout, matchesRobot } from "./print-profile";
import { monthlyPdf } from "./reports";
import {
  createAngsanaText,
  type PdfText,
  PDF_TEMPLATE_URL,
  PDF_FONT_RESOURCE_URL,
} from "./pdf-typography";
import { localDate } from "./workflow";
import type { PrintProfile } from "../types/print-profile";
import type { TemplateVersion } from "../types";
export async function printProfilePreview(
  profile: PrintProfile,
  t: TemplateVersion,
) {
  if (profile.renderer === "prepared-sheet" && profile.status === "Ready") {
    const [{loadPreparedForm}, {preparedPdf}] = await Promise.all([
      import("../services/prepared-forms"),import("./prepared-form"),
    ]);
    return preparedPdf(await loadPreparedForm(t), [], t, localDate().slice(0,7), {profile}, "original");
  }
  if (profile.renderer === "source-sheet") {
    const { sourceFormPdf } = await import("./original-form");
    return sourceFormPdf([], t, localDate().slice(0, 7), { profile });
  }
  if (import.meta.env.MODE === "test" && profile.status === "Ready") {
    if (profile.renderer !== "robot-ma07" || !matchesRobot(t))
      throw Error("Print Profile ยังไม่ผ่านการตรวจสำหรับแบบฟอร์มนี้");
    const response = await fetch(PDF_TEMPLATE_URL);
    if (!response.ok) throw Error("ไม่พบ PDF อ้างอิงที่ตรวจแล้ว");
    return monthlyPdf(
      new Uint8Array(await response.arrayBuffer()),
      [],
      { ...t, printProfile: "robot-ma07" },
      localDate().slice(0, 7),
    );
  }
  const layout = profileLayout(profile);
  throw Error(
    (layout.mapping?.issues || layout.warnings).join("\n") ||
      "ต้นฉบับนี้ยังแปลงเป็น PDF ไม่ครบ กรุณาตรวจข้อจำกัดเฉพาะส่วน",
  );
}
// This preview never becomes an approved report. Source cells and geometry are
// retained for review; no inspection values or signature snapshots are overlaid.
export async function draftProfilePdf(
  profile: PrintProfile,
  createText: (pdf: PDFDocument) => Promise<PdfText> = async (pdf) => {
    const response = await fetch(PDF_FONT_RESOURCE_URL);
    if (!response.ok)
      throw Error("ต้องมีฟอนต์ Angsana New ที่ได้รับอนุญาตก่อนสร้าง Preview");
    return createAngsanaText(
      pdf,
      await PDFDocument.load(await response.arrayBuffer()),
    );
  },
) {
  const l = profileLayout(profile),
    pdf = await PDFDocument.create(),
    text = await createText(pdf);
  const [pw, ph] = l.pageSetup.paperSize === 9 ? [841.89, 595.28] : [1008, 612];
  const width = l.pageSetup.landscape ? pw : ph,
    height = l.pageSetup.landscape ? ph : pw;
  const xs = [0];
  for (const col of l.columns)
    xs.push(xs.at(-1)! + (col.hidden ? 0 : col.width));
  const scale = Math.min(1, (width - l.offsetX - 12) / Math.max(1, xs.at(-1)!));
  if (scale <= 0 || l.offsetY < 22 || l.offsetY > height - 30)
    throw Error("ขอบกระดาษอยู่นอกพื้นที่ Preview");
  const cellsByRow = new Map<number, typeof l.cells>();
  for (const cell of l.cells) {
    const r = cellCoordinates(cell.address).r;
    const cells = cellsByRow.get(r) || [];
    cells.push(cell);
    cellsByRow.set(r, cells);
  }
  const pages: { start: number; end: number; ys: number[] }[] = [];
  let start = 0,
    ys = [l.offsetY],
    top = l.offsetY;
  for (let r = 0; r < l.rows.length; r++) {
    const h = l.rows[r].hidden ? 0 : l.rows[r].height * scale;
    if (
      r > start &&
      (top + h > height - 20 || l.pageSetup.breaks.includes(r))
    ) {
      pages.push({ start, end: r, ys });
      start = r;
      top = l.offsetY;
      ys = [top];
    }
    top += h;
    ys.push(top);
  }
  pages.push({ start, end: l.rows.length, ys });
  if (pages.length > 30) throw Error("Draft เกิน 30 หน้า กรุณาปรับ Print Area");
  for (const part of pages) {
    const page = pdf.addPage([width, height]);
    for (let r = part.start; r < part.end; r++)
      for (const cell of cellsByRow.get(r) || []) {
        const pos = cellCoordinates(cell.address);
        if (!l.columns[pos.c] || l.rows[r].hidden || l.columns[pos.c].hidden)
          continue;
        const merged = l.merges.find(
          (m) =>
            pos.r >= m.r1 && pos.r <= m.r2 && pos.c >= m.c1 && pos.c <= m.c2,
        );
        if (merged && (pos.r !== merged.r1 || pos.c !== merged.c1)) continue;
        const endC = merged ? merged.c2 + 1 : pos.c + 1,
          endR = Math.min(part.end, merged ? merged.r2 + 1 : r + 1);
        const x = l.offsetX + xs[pos.c] * scale,
          y = part.ys[r - part.start],
          w = ((xs[endC] ?? xs.at(-1)!) - xs[pos.c]) * scale,
          h = part.ys[endR - part.start] - y;
        if (w <= 0 || h <= 0) continue;
        const style = l.styles[cell.style] || l.styles[0];
        if (/^#[a-fA-F0-9]{6}$/.test(style.fill)) {
          const color = style.fill.slice(1);
          page.drawRectangle({
            x,
            y: height - y - h,
            width: w,
            height: h,
            color: rgb(
              parseInt(color.slice(0, 2), 16) / 255,
              parseInt(color.slice(2, 4), 16) / 255,
              parseInt(color.slice(4, 6), 16) / 255,
            ),
          });
        }
        const edges = [
          [x, y, x, y + h],
          [x + w, y, x + w, y + h],
          [x, y, x + w, y],
          [x, y + h, x + w, y + h],
        ];
        edges.forEach((e, i) => {
          if (style.borders[i])
            page.drawLine({
              start: { x: e[0], y: height - e[1] },
              end: { x: e[2], y: height - e[3] },
              thickness: 0.45 * scale,
            });
        });
        if (!cell.text) continue;
        page.pushOperators(
          pushGraphicsState(),
          rectangle(
            x + 0.5,
            height - y - h + 0.5,
            Math.max(0, w - 1),
            Math.max(0, h - 1),
          ),
          clip(),
          endPath(),
        );
        text.drawBox(
          page,
          cell.text,
          { left: x, top: y, right: x + w, bottom: y + h },
          {
            size: Math.max(1, style.size * scale),
            shrinkToFit: true,
            bold: style.bold,
            horizontal:
              style.horizontal === "center" || style.horizontal === "right"
                ? style.horizontal
                : "left",
            vertical:
              style.vertical === "top" || style.vertical === "bottom"
                ? style.vertical
                : "center",
            paddingX: Math.min(1, w / 4),
            paddingY: Math.min(0.5, h / 4),
          },
        );
        page.pushOperators(popGraphicsState());
      }
  }
  return pdf.save();
}
