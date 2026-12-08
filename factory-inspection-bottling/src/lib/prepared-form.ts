import JSZip from "jszip";
import {
  PDFDocument,
  rgb,
  clip,
  endPath,
  popGraphicsState,
  pushGraphicsState,
  rectangle,
} from "pdf-lib";
import { cellCoordinates, columnLabel } from "./cell-address";
import { fillBlankAssetHeader } from "./document-mapping";
import { containImage } from "./signature-image";
import { signatureForBox } from "./pdf-signature-image";
import { createAngsanaText, PDF_FONT_RESOURCE_URL } from "./pdf-typography";
import { profileLayout } from "./print-profile";
import { officeReportGeometry, officeReportPlan } from "./office-report";
import type { OriginalFormContext, SourcePdfPaper } from "./original-form";
import type { Inspection, TemplateVersion } from "../types";
import type { PrintProfile } from "../types/print-profile";

export type PreparedBox = {
  page: number;
  x: number;
  y: number;
  width: number;
  height: number;
};
export type PreparedImage = {
  path: string;
  sourceRow: number;
  itemId?: string;
  group?: string;
  description: string;
};
export type PreparedManifest = {
  format: 1;
  templateVersionId: string;
  sourceHash: string;
  sheet: string;
  cells: Record<string, PreparedBox>;
  images: PreparedImage[];
};
export type PreparedForm = { manifest: PreparedManifest; archive: JSZip };

export function preparedAddresses(
  template: TemplateVersion,
  profile: PrintProfile,
) {
  const { mapping, columns, daily, hours, dateSlots, roleRows } =
    officeReportGeometry(template, profile);
  if (
    ["operator", "reviewer", "acknowledger"].some(
      (role) => !roleRows.some((row) => row.role === role),
    )
  )
    throw Error("ตำแหน่งลายเซ็นในต้นฉบับยังไม่ครบ");
  if (
    daily &&
    ["operator", "reviewer"].some(
      (role) => !mapping.signatures.some((p) => p.role === role && p.dailyRow),
    )
  )
    throw Error("ช่องลายเซ็นรายวันยังไม่ชัดเจน");
  const addresses = new Set<string>(mapping.monthCells);
  const asset = fillBlankAssetHeader(
    profileLayout(profile),
    template.machineId,
  );
  if (asset) addresses.add(asset.address);
  if (!hours) for (const slot of dateSlots) addresses.add(slot.address);
  for (const item of template.items)
    for (const col of columns) addresses.add(columnLabel(col) + item.sourceRow);
  for (const row of roleRows) {
    if (daily) addresses.add(row.label);
    const dailyRow = mapping.signatures.find(
      (p) => p.role === row.role && p.row === row.row,
    )?.dailyRow;
    const rowIndex = daily
      ? row.role === "acknowledger"
        ? undefined
        : dailyRow
      : row.row;
    if (rowIndex)
      for (const col of columns) addresses.add(columnLabel(col) + rowIndex);
  }
  for (const table of mapping.defects)
    for (const row of table.rows)
      for (const col of [
        table.orderColumn,
        table.titleColumn,
        table.noteColumn,
      ])
        addresses.add(columnLabel(col - 1) + row);
  return [...addresses].sort(
    (a, b) =>
      cellCoordinates(a).r - cellCoordinates(b).r ||
      cellCoordinates(a).c - cellCoordinates(b).c,
  );
}

export async function readPreparedForm(
  bytes: Uint8Array,
  t: TemplateVersion,
): Promise<PreparedForm> {
  const archive = await JSZip.loadAsync(bytes);
  const json = await archive.file("manifest.json")?.async("string");
  if (!json || json.length > 600000) throw Error("ไม่พบทะเบียนพิกัดฉบับพิมพ์");
  const m = JSON.parse(json) as PreparedManifest;
  if (
    m.format !== 1 ||
    m.templateVersionId !== t.id ||
    m.sourceHash !== t.sourceHash ||
    m.sheet !== t.sheetName ||
    !m.cells ||
    !Array.isArray(m.images) ||
    !archive.file("form.pdf") ||
    !archive.file("form.xlsx")
  )
    throw Error("ชุดพิมพ์ไม่ตรงฉบับแบบฟอร์ม");
  return { archive, manifest: m };
}

function boxAt(cells: PreparedManifest["cells"], address: string) {
  const b = cells[address];
  if (
    !b ||
    !Number.isInteger(b.page) ||
    b.page < 0 ||
    [b.x, b.y, b.width, b.height].some((v) => !Number.isFinite(v)) ||
    b.width <= 0 ||
    b.height <= 0
  )
    throw Error("ยังไม่ยืนยันพิกัดพิมพ์ " + address);
  return b;
}

export async function preparedPdf(
  packageFile: PreparedForm,
  rows: Inspection[],
  t: TemplateVersion,
  month: string,
  context: OriginalFormContext,
  paper: SourcePdfPaper,
) {
  const plan = officeReportPlan(rows, t, month, context);
  const pdf = await PDFDocument.load(
    await packageFile.archive.file("form.pdf")!.async("uint8array"),
  );
  const fonts = await fetch(PDF_FONT_RESOURCE_URL);
  if (!fonts.ok) throw Error("ไม่พบทรัพยากรฟอนต์สำหรับผลตรวจ");
  const text = await createAngsanaText(
    pdf,
    await PDFDocument.load(await fonts.arrayBuffer()),
  );
  const pages = pdf.getPages();
  const box = (address: string) => {
    const b = boxAt(packageFile.manifest.cells, address);
    const page = pages[b.page];
    if (
      !page ||
      b.x < -0.2 ||
      b.y < -0.2 ||
      b.x + b.width > page.getWidth() + 0.2 ||
      b.y + b.height > page.getHeight() + 0.2
    )
      throw Error("พิกัดช่องพิมพ์อยู่นอกกระดาษ " + address);
    return { b, page };
  };
  const { layout, mapping, dateSlots } = officeReportGeometry(
    t,
    context.profile,
  );
  const mutable = { ...plan.cells };
  for (const slot of dateSlots)
    if (!/ชั่วโมง$/.test(slot.text.trim()) && !mutable[slot.address])
      mutable[slot.address] = slot.text;
  for (const [address, value] of Object.entries(mutable)) {
    if (!value) continue;
    const { b, page } = box(address);
    const mark = value === "/" || value === "X";
    const mappedCell = layout.cells.find((cell) => cell.address === address);
    const horizontal =
      mark ||
      mapping.monthCells.includes(address) ||
      dateSlots.some((s) => s.address === address) ||
      layout.styles[mappedCell?.style ?? 0]?.horizontal === "center"
        ? "center"
        : "left";
    page.pushOperators(
      pushGraphicsState(),
      rectangle(b.x, b.y, b.width, b.height),
      clip(),
      endPath(),
    );
    try {
      text.drawBox(
        page,
        value,
        {
          left: b.x,
          right: b.x + b.width,
          top: page.getHeight() - b.y - b.height,
          bottom: page.getHeight() - b.y,
        },
        {
          size: Math.min(mark ? 14 : 11, b.height * (mark ? 0.92 : 0.68)),
          bold: mark || mapping.monthCells.includes(address),
          horizontal,
          vertical: "center",
          wrap: !mark && (horizontal === "left" || value.includes("\n")),
          shrinkToFit: true,
          paddingX: 1.1,
          paddingY: 0.6,
          color: rgb(0.09, 0.07, 0.13),
        },
      );
    } finally {
      page.pushOperators(popGraphicsState());
    }
  }
  for (const signature of plan.signatures) {
    const { b, page } = box(signature.address);
    const target = signature.summary
      ? footerSignatureTarget(signature.address, b, layout, text)
      : { x: b.x + 0.6, y: b.y + 0.6, width: b.width - 1.2, height: b.height - 1.2 };
    const fitted = signatureForBox(signature, target.width, target.height);
    const image = await pdf.embedPng(fitted.bytes);
    page.drawImage(image, {
      x: target.x + (target.width - fitted.width) / 2,
      // Footer signatures sit on the underline; daily cells are centred.
      y: signature.summary
        ? target.y
        : target.y + (target.height - fitted.height) / 2,
      width: fitted.width,
      height: fitted.height,
    });
  }
  if (
    paper === "original" ||
    pages.every(
      (p) =>
        Math.abs(p.getWidth() - 1008) < 1 && Math.abs(p.getHeight() - 612) < 1,
    )
  )
    return pdf.save();
  const f14 = await PDFDocument.create();
  for (const embedded of await f14.embedPages(pages)) {
    const page = f14.addPage([1008, 612]);
    const size = containImage(
      embedded.width,
      embedded.height,
      { x: 0, y: 0, width: 1008, height: 612 },
      0,
    );
    page.drawPage(embedded, size);
  }
  return f14.save();
}

export async function preparedExcel(
  packageFile: PreparedForm,
  rows: Inspection[],
  t: TemplateVersion,
  month: string,
  context: OriginalFormContext,
) {
  const plan = officeReportPlan(rows, t, month, context);
  const { default: ExcelJS } = await import("exceljs");
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(
    (await packageFile.archive
      .file("form.xlsx")!
      .async("arraybuffer")) as never,
  );
  if (
    workbook.worksheets.length !== 1 ||
    workbook.worksheets[0].name !== t.sheetName
  )
    throw Error("Worksheet ไม่ตรงแบบฟอร์ม");
  const sheet = workbook.worksheets[0];
  for (const [address, value] of Object.entries(plan.cells)) {
    const cell = sheet.getCell(address);
    cell.value = value || null;
    if (value.includes("\n"))
      cell.alignment = {
        ...cell.alignment,
        wrapText: true,
        shrinkToFit: true,
        vertical: "middle",
      };
    if (value === "/" || value === "X") {
      cell.alignment = {
        ...cell.alignment,
        horizontal: "center",
        vertical: "middle",
      };
      cell.font = { ...cell.font, bold: true, color: { argb: "FF20202D" } };
    }
  }
  for (const signature of plan.signatures) {
    const rect = boxAt(packageFile.manifest.cells, signature.address);
    const box = {
      x: rect.x,
      y: rect.y,
      width: rect.width,
      height: rect.height,
    };
    const imageId = workbook.addImage({
      base64: signature.signatureImage,
      extension: "png",
    });
    const cell = sheet.getCell(signature.address);
    const first = cellCoordinates(signature.address);
    const master = cell.isMerged ? cell.master.address : cell.address;
    const merge = Object.values(sheet.model.merges ?? [])
      .map(String)
      .find((entry) => entry.split(":")[0] === master);
    const end = merge ? cellCoordinates(merge.split(":")[1]) : first;
    const xSpan = end.c - first.c + 1,
      ySpan = end.r - first.r + 1;
    const area = signature.summary ? 0.38 : 1;
    const size = containImage(
      signature.width,
      signature.height,
      { x: 0, y: 0, width: box.width * area * 0.9, height: box.height * 0.88 },
      0,
    );
    const x0 = first.c + xSpan * (1 - area);
    const dw = (size.width / box.width) * xSpan,
      dh = (size.height / box.height) * ySpan;
    const col = x0 + (xSpan * area - dw) / 2,
      row = first.r + (ySpan - dh) / 2;
    // ExcelJS accepts fractional cell coordinates for both anchors at runtime.
    const range = {
      tl: { col, row },
      br: { col: col + dw, row: row + dh },
      editAs: "oneCell",
    };
    sheet.addImage(imageId, range as Parameters<typeof sheet.addImage>[1]);
  }
  return workbook.xlsx.writeBuffer();
}

type Rect = { x: number; y: number; width: number; height: number };
// Places a footer signature over the underline of labels such as
// "เจ้าหน้าที่(ผู้รับผิดชอบ) ______" by measuring the label with the same
// Angsana metrics, scaled from the Excel cell width to the printed cell.
export function footerSignatureTarget(
  address: string,
  b: Rect,
  layout: { cells: { address: string; text: string; style: number }[]; styles: { size?: number; horizontal?: string }[]; columns: { index: number; width: number }[]; merges: { r1: number; c1: number; r2: number; c2: number }[] },
  text: { width(text: string, size: number): number },
): Rect {
  const fallback = { x: b.x + b.width * 0.55, y: b.y, width: b.width * 0.42, height: b.height * 1.35 };
  const cell = layout.cells.find((c) => c.address === address);
  const match = cell?.text.match(/^(.*?)(_{3,})/);
  const style = cell ? layout.styles[cell.style] : undefined;
  if (!cell || !match || (style?.horizontal && style.horizontal !== "left"))
    return fallback;
  const { r, c } = cellCoordinates(address);
  const merge = layout.merges.find((m) => m.r1 === r && m.c1 === c);
  const last = merge ? merge.c2 : c;
  const excelWidth = layout.columns
    .filter((col) => col.index >= c && col.index <= last)
    .reduce((sum, col) => sum + col.width, 0);
  if (!(excelWidth > 0)) return fallback;
  const scale = b.width / excelWidth,
    size = style?.size || 16,
    indent = 1.5;
  const start = b.x + scale * (indent + text.width(match[1], size));
  // The prepared PDF was typeset by the office renderer, whose underscores
  // run about 12% narrower than the Angsana advance widths measured here.
  const end = Math.min(
    b.x + b.width,
    start + scale * text.width(match[2], size) * 0.88,
  );
  if (!(end - start > 8)) return fallback;
  // Let the signature rise above the thin footer row, like a pen signature.
  return { x: start, y: b.y + b.height * 0.08, width: end - start, height: b.height * 1.45 };
}
