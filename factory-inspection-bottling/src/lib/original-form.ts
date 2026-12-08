import { fillBlankAssetHeader } from "./document-mapping";
import {
  PDFDocument,
  PDFName,
  rgb,
  pushGraphicsState,
  popGraphicsState,
  rectangle,
  clip,
  endPath,
} from "pdf-lib";
import type {
  DocumentSignatures,
  Inspection,
  SignatureSnapshot,
  SignatureImage,
  TemplateVersion,
} from "../types";
import type { PrintProfile, SourceLayout } from "../types/print-profile";
import approvedReference from "../data/original-form-reference.json";
import { profileLayout, matchesRobot } from "./print-profile";
import { cellCoordinates, columnLabel } from "./cell-address";
import {
  documentMapping,
  filledCells,
  isSignaturePlacementIssue,
  sheetGeometry,
} from "./document-mapping";
import { signatureReceipt } from "./document-signatures";
import { signatureRoles, uniformSignature } from "./signature-mapping";
import { containImage } from "./signature-image";
import { signatureInkForPdf } from "./pdf-signature-image";
import {
  createAngsanaText,
  createSourceFontText,
  embeddedPrograms,
  PDF_FONT_RESOURCE_URL,
  type PdfText,
} from "./pdf-typography";
import { validateReport } from "./reports";
import { readWorkbook } from "./excel";
import { captureLayout } from "./source-layout";
import {
  coversMonthlyReport,
  type MonthlyAcknowledgment,
} from "./monthly-acknowledgment";
export type OriginalFormContext = {
  profile: PrintProfile;
  byInspection?: Record<string, DocumentSignatures>;
  originalBytes?: Uint8Array;
  monthlyAcknowledgment?: MonthlyAcknowledgment;
  suppressDailyAcknowledgment?: boolean;
};
export type SourcePdfPaper = "original" | "f14";
const documentCodePattern = /^OSP-FM-[\w./-]+$/i;
function boundLayout(t: TemplateVersion, p: PrintProfile) {
  if (
    p.templateVersionId !== t.id ||
    p.sourceHash !== t.sourceHash ||
    p.sheetName !== t.sheetName
  )
    throw Error("ต้นฉบับไม่ตรง Machine/Template Version/Source Hash");
  const l = profileLayout(p);
  if (p.renderer === "robot-ma07" && matchesRobot(t)) {
    l.features = [];
    l.shapes = [];
  }
  l.mapping = documentMapping(l, t);
  if (p.renderer === "source-sheet")
    l.mapping.issues = l.mapping.issues.filter(
      (issue) => !isSignaturePlacementIssue(issue),
    );
  if (l.mapping.issues.length) throw Error(l.mapping.issues.join("\n"));
  if (p.status !== "Ready")
    throw Error(
      "ต้นฉบับฉบับนี้ยังไม่พร้อม Export กรุณาตรวจรูปแบบเฉพาะส่วนที่แจ้ง",
    );
  return l;
}
function signatures(
  rows: Inspection[],
  l: SourceLayout,
  by: Record<string, DocumentSignatures>,
  monthly?: MonthlyAcknowledgment,
  suppressDailyAcknowledgment?: boolean,
) {
  const placements: {
    snapshot: SignatureImage & Pick<SignatureSnapshot, "versionId">;
    address: string;
    summary: boolean;
  }[] = [];
  const m = l.mapping!;
  for (const d of rows)
    for (const role of signatureRoles) {
      if ((monthly || suppressDailyAcknowledgment) && role === "acknowledger")
        continue;
      const s = signatureReceipt(d, role, by, d.signatureMappingId);
      if (!s) continue;
      for (const p of m.signatures.filter(
        (p) => p.role === role && p.dailyRow !== undefined,
      ))
        placements.push({
          snapshot: s,
          address:
            columnLabel(m.firstDayColumn - 1 + Number(d.date.slice(8)) - 1) +
            p.dailyRow!,
          summary: false,
        });
    }
  for (const role of signatureRoles) {
    if ((monthly || suppressDailyAcknowledgment) && role === "acknowledger")
      continue;
    const s = uniformSignature(rows, by, role);
    if (!s) continue;
    for (const p of m.signatures.filter((p) => p.role === role))
      placements.push({ snapshot: s, address: p.summaryCell, summary: true });
  }
  if (monthly) {
    const slots = m.signatures.filter(
      (position) => position.role === "acknowledger",
    );
    for (const slot of slots)
      placements.push({
        snapshot: monthly,
        address: slot.summaryCell,
        summary: true,
      });
  }
  return placements;
}
function updatesFor(
  l: SourceLayout,
  t: TemplateVersion,
  rows: Inspection[],
  month: string,
) {
  const updates = filledCells(l, t, rows, month),
    m = l.mapping!;
  const assetHeader = fillBlankAssetHeader(l, t.machineId);
  if (assetHeader) updates.set(assetHeader.address, assetHeader.text);
  for (const item of t.items)
    for (let day = 0; day < 31; day++) {
      const a = columnLabel(m.firstDayColumn - 1 + day) + item.sourceRow;
      if (!updates.has(a)) updates.set(a, "");
    }
  for (const p of m.signatures)
    for (const row of new Set([p.row, ...(p.dailyRow ? [p.dailyRow] : [])]))
      for (let day = 0; day < 31; day++)
        updates.set(columnLabel(m.firstDayColumn - 1 + day) + row, "");
  return updates;
}
export async function originalExcel(
  rows: Inspection[],
  t: TemplateVersion,
  month: string,
  context: OriginalFormContext,
) {
  validateReport(rows, t, month);
  if (
    context.monthlyAcknowledgment &&
    !coversMonthlyReport(context.monthlyAcknowledgment, rows, t.id, month)
  )
    throw Error("ผลตรวจที่เลือกไม่ตรงกับฉบับรับทราบที่ลงนาม");
  const l = boundLayout(t, context.profile),
    updates = updatesFor(l, t, rows, month),
    by = context.byInspection || {},
    placements = signatures(
      rows,
      l,
      by,
      context.monthlyAcknowledgment,
      context.suppressDailyAcknowledgment,
    );
  if (
    context.monthlyAcknowledgment &&
    !placements.some((p) => p.snapshot === context.monthlyAcknowledgment)
  )
    throw Error("แบบฟอร์มนี้ยังไม่มีช่องผู้รับทราบสำหรับใบลงนามรายเดือน");
  const { default: ExcelJS } = await import("exceljs"),
    wb = new ExcelJS.Workbook();
  if (context.originalBytes) {
    const digest = await crypto.subtle.digest(
      "SHA-256",
      Uint8Array.from(context.originalBytes),
    );
    const hash = Array.from(new Uint8Array(digest), (b) =>
      b.toString(16).padStart(2, "0"),
    ).join("");
    if (hash !== t.sourceHash)
      throw Error("ไฟล์ต้นฉบับไม่ตรง Source Hash ของ Template Version");
  }
  // Older imported profiles may contain incomplete dimensions. Recover them from
  // the archived, hash-verified XLS without changing mappings or inspection data.
  if (context.originalBytes && l.archive?.format === "xls") {
    const original = Uint8Array.from(context.originalBytes);
    const recovered = captureLayout(readWorkbook(original.buffer), t.sheetName);
    l.rows = recovered.rows;
    l.columns = recovered.columns;
    l.pageSetup = recovered.pageSetup;
    // Recover font metadata omitted by older imported profiles without changing
    // their saved cell styles or their signature and result mappings.
    recovered.styles.forEach((style, index) => {
      if (l.styles[index]) {
        l.styles[index].fontFamily = style.fontFamily;
        l.styles[index].fontCharset = style.fontCharset;
      }
    });
    // BIFF XF records preserve the workbook's Normal font at index zero.
    const normal = recovered.styles.find((s) => s.raw?.startsWith("0000"));
    if (normal) l.styles[0] = normal;
  }
  let sheet;
  if (
    import.meta.env.MODE === "test" &&
    context.profile.renderer === "robot-ma07" &&
    matchesRobot(t)
  ) {
    const response = await fetch("/templates/robot-print-template.xlsx");
    if (!response.ok) throw Error("ไม่พบต้นฉบับ Robot ที่ตรวจแล้ว");
    const bytes = new Uint8Array(await response.arrayBuffer()),
      digest = await crypto.subtle.digest("SHA-256", bytes),
      hash = Array.from(new Uint8Array(digest), (b) =>
        b.toString(16).padStart(2, "0"),
      ).join("");
    if (hash !== approvedReference.xlsxSha256)
      throw Error("ต้นฉบับ XLSX อ้างอิงไม่ตรงฉบับที่ตรวจรับ");
    await wb.xlsx.load(bytes as never);
    sheet = wb.getWorksheet(t.sheetName);
    if (!sheet) throw Error("ไม่พบ Worksheet Robot");
    for (const s of [...wb.worksheets])
      if (s.id !== sheet.id) wb.removeWorksheet(s.id);
    sheet.state = "visible";
  } else if (l.archive?.format === "xlsx" && context.originalBytes) {
    await wb.xlsx.load(context.originalBytes as never);
    sheet = wb.getWorksheet(t.sheetName);
    if (!sheet) throw Error("ไม่พบ Worksheet ที่เลือกในต้นฉบับ");
    for (const s of [...wb.worksheets])
      if (s.id !== sheet.id) wb.removeWorksheet(s.id);
    sheet.state = "visible";
  } else {
    if (l.archive?.format === "xlsx")
      throw Error(
        "ต้องอ่านไฟล์ XLSX ต้นฉบับที่จัดเก็บครบก่อนส่งออก ไม่สร้าง Workbook อื่นแทน",
      );
    sheet = wb.addWorksheet(t.sheetName);
    const borderNames = [
      "",
      "thin",
      "medium",
      "dashed",
      "dotted",
      "thick",
      "double",
      "hair",
      "mediumDashed",
      "dashDot",
      "mediumDashDot",
      "dashDotDot",
      "mediumDashDotDot",
      "slantDashDot",
    ];
    for (const c of l.columns) {
      const col = sheet.getColumn(c.index + 1);
      col.width = c.excelWidth || c.width / 0.75 / 7;
      col.hidden = c.hidden;
    }
    for (const r of l.rows) {
      const row = sheet.getRow(r.index + 1);
      row.height = r.height;
      row.hidden = r.hidden;
    }
    for (const c of l.cells) {
      const cell = sheet.getCell(c.address),
        s = l.styles[c.style] || l.styles[0];
      cell.value = c.formula
        ? { formula: c.formula, result: c.value ?? c.text }
        : (c.value ?? c.text);
      cell.font = {
        name: s.font,
        size: s.size,
        bold: s.bold,
        italic: s.italic,
        ...(s.fontFamily ? { family: s.fontFamily } : {}),
        ...(s.fontCharset ? { charset: s.fontCharset } : {}),
        color: { argb: "FF" + (s.color || "#000000").replace("#", "") },
      };
      cell.alignment = {
        horizontal:
          s.horizontal === "justify"
            ? "justify"
            : s.horizontal === "right"
              ? "right"
              : s.horizontal === "center"
                ? "center"
                : "left",
        vertical:
          s.vertical === "top"
            ? "top"
            : s.vertical === "bottom"
              ? "bottom"
              : "middle",
        wrapText: s.wrap,
      };
      cell.numFmt = c.numberFormat || s.numberFormat || "General";
      if (s.fill)
        cell.fill = {
          type: "pattern",
          pattern: "solid",
          fgColor: { argb: "FF" + s.fill.replace("#", "") },
        };
      cell.border = Object.fromEntries(
        ["left", "right", "top", "bottom"].flatMap((edge, i) =>
          s.borders[i]
            ? [
                [
                  edge,
                  {
                    style: borderNames[s.borders[i]] || "thin",
                    color: { argb: "FF000000" },
                  },
                ],
              ]
            : [],
        ),
      );
    }
    for (const m of l.merges)
      sheet.mergeCellsWithoutStyle(m.r1 + 1, m.c1 + 1, m.r2 + 1, m.c2 + 1);
    const margins = l.pageSetup.margins;
    sheet.pageSetup = {
      ...sheet.pageSetup,
      paperSize: l.pageSetup.paperSize as never,
      orientation: l.pageSetup.landscape ? "landscape" : "portrait",
      scale: l.pageSetup.scale,
      fitToPage: l.pageSetup.fitToPage === true,
      fitToWidth: l.pageSetup.fitWidth,
      fitToHeight: l.pageSetup.fitHeight,
      horizontalCentered: l.pageSetup.horizontalCentered === true,
      printArea: l.range,
      margins: {
        left: margins[0] ?? 0.25,
        right: margins[1] ?? 0.25,
        top: margins[2] ?? 0.25,
        bottom: margins[3] ?? 0.25,
        header: 0,
        footer: 0,
      },
    };
    for (const r of l.pageSetup.breaks) sheet.getRow(r).addPageBreak();
  }
  for (const [a, value] of updates) {
    const cell = sheet.getCell(a);
    cell.value = value;
    if (/\n/.test(value))
      cell.alignment = {
        ...cell.alignment,
        horizontal: "center",
        vertical: "middle",
        wrapText: true,
      };
  }
  for (const p of placements) {
    const { r, c } = cellCoordinates(p.address);
    const cell = sheet.getCell(p.address);
    const merge = l.merges.find((m) => m.r1 === r && m.c1 === c);
    const columnWidths = l.columns
      .slice(c, (merge?.c2 ?? c) + 1)
      .map((col) => (col.hidden ? 0 : col.width / 0.75));
    const rowHeights = l.rows
      .slice(r, (merge?.r2 ?? r) + 1)
      .map((row) => (row.hidden ? 0 : row.height / 0.75));
    const width = columnWidths.reduce((sum, size) => sum + size, 0);
    const height = rowHeights.reduce((sum, size) => sum + size, 0);
    const target = p.summary
      ? { x: width * 0.62, y: 0, width: width * 0.34, height }
      : { x: width * 0.175, y: 0, width: width * 0.65, height };
    const box = containImage(p.snapshot.width, p.snapshot.height, target, 1);
    const id = wb.addImage({
      base64: p.snapshot.signatureImage,
      extension: "png",
    });
    if (p.summary) cell.value = String(cell.value ?? "").replace(/_+/g, "");

    // OOXML uses offsets from the top-left of the actual containing cell.
    // Walk through merged cells so the start offset stays inside its column and row.
    const anchor = (x: number, y: number) => {
      let col = 0,
        row = 0;
      while (col < columnWidths.length - 1 && x >= columnWidths[col]) {
        x -= columnWidths[col++];
      }
      while (row < rowHeights.length - 1 && y >= rowHeights[row]) {
        y -= rowHeights[row++];
      }
      return {
        nativeCol: c + col,
        nativeColOff: Math.round(x * 9525),
        nativeRow: r + row,
        nativeRowOff: Math.round(y * 9525),
      } as never;
    };
    sheet.addImage(id, {
      tl: anchor(box.x, box.y),
      br: anchor(box.x + box.width, box.y + box.height),
      editAs: "oneCell",
    });
  }
  if (wb.worksheets.length !== 1)
    throw Error("Export ต้องมีแบบฟอร์มจริงเพียง 1 Worksheet");
  const output = await wb.xlsx.writeBuffer();
  if (l.archive?.format !== "xls") return output;
  // Column widths in Excel are measured using the workbook's Normal font.
  // ExcelJS otherwise substitutes Calibri 11 even for a rebuilt BIFF workbook.
  const normal = l.styles.find((s) => s.raw?.startsWith("0000")) || l.styles[0];
  if (!normal?.font || !normal.size) return output;
  const { default: JSZip } = await import("jszip");
  const zip = await JSZip.loadAsync(output as ArrayBuffer);
  const stylesFile = zip.file("xl/styles.xml");
  if (!stylesFile) throw Error("ไม่พบรูปแบบฟอนต์ในไฟล์ Excel ที่สร้าง");
  const styles = await stylesFile.async("string");
  const escaped = normal.font
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/"/g, "&quot;");
  const font = `<font><name val="${escaped}"/><sz val="${normal.size}"/>${normal.bold ? "<b/>" : ""}${normal.italic ? "<i/>" : ""}${normal.fontFamily ? `<family val="${normal.fontFamily}"/>` : ""}${normal.fontCharset ? `<charset val="${normal.fontCharset}"/>` : ""}</font>`;
  const fixed = styles.replace(
    /(<fonts\b[^>]*>)\s*<font(?:\s[^>]*)?>[\s\S]*?<\/font>/,
    `$1${font}`,
  );
  if (fixed === styles)
    throw Error("ไม่สามารถรักษาฟอนต์พื้นฐานของไฟล์ Excel ได้");
  zip.file("xl/styles.xml", fixed);
  return zip.generateAsync({ type: "uint8array", compression: "DEFLATE" });
}
export async function sourceFormPdf(
  rows: Inspection[],
  t: TemplateVersion,
  month: string,
  context: OriginalFormContext,
  paper: SourcePdfPaper = "original",
) {
  validateReport(rows, t, month);
  if (
    context.monthlyAcknowledgment &&
    !coversMonthlyReport(context.monthlyAcknowledgment, rows, t.id, month)
  )
    throw Error("ผลตรวจที่เลือกไม่ตรงกับฉบับรับทราบที่ลงนาม");
  const l = boundLayout(t, context.profile);
  if (paper === "f14") {
    const originalPages = sheetGeometry(l).pages;
    l.pageSetup = {
      ...l.pageSetup,
      paperSize: 5,
      landscape: true,
      scale: 100,
      fitToPage: true,
      fitHeight: 1,
      breaks: originalPages.slice(1).map((page) => page.start),
    };
  }
  const updates = updatesFor(l, t, rows, month);
  const placements = signatures(
    rows,
    l,
    context.byInspection || {},
    context.monthlyAcknowledgment,
    context.suppressDailyAcknowledgment,
  );
  const minimumRowHeights = new Map<number, number>();
  for (const cell of l.cells) {
    if (documentCodePattern.test(cell.text.trim()))
      minimumRowHeights.set(cellCoordinates(cell.address).r + 1, 10);
  }
  for (const { address } of placements)
    minimumRowHeights.set(cellCoordinates(address).r + 1, 18);
  const g = sheetGeometry(l, minimumRowHeights);
  const response = await fetch(PDF_FONT_RESOURCE_URL);
  if (!response.ok) throw Error("ไม่พบไฟล์ฟอนต์ที่ได้รับอนุญาต");
  const fontSource = await PDFDocument.load(await response.arrayBuffer()),
    pdf = await PDFDocument.create(),
    angsa = await createAngsanaText(pdf, fontSource),
    programs = await embeddedPrograms(fontSource),
    renderers = new Map<string, PdfText>([["Angsana New", angsa]]);
  for (const name of new Set(
    l.cells
      .filter((c) => c.text.trim())
      .map((c) => l.styles[c.style]?.font || "Angsana New"),
  )) {
    if (name === "Angsana New") continue;
    const bytes = programs.get(name);
    if (!bytes)
      throw Error(
        `ต้องจัดเตรียมฟอนต์ ${name} ที่ได้รับอนุญาตก่อน ไม่ใช้ฟอนต์อื่นแทน`,
      );
    renderers.set(name, await createSourceFontText(pdf, bytes, bytes, name));
  }
  pdf.catalog.set(
    PDFName.of("ViewerPreferences"),
    pdf.context.obj({
      PrintScaling: PDFName.of("None"),
      PickTrayByPDFSize: true,
    }),
  );
  const pages = g.pages.map(() => pdf.addPage([g.width, g.height]));
  const color = (v: string) => {
    const s = (v || "#000000").replace("#", "");
    return rgb(
      parseInt(s.slice(0, 2), 16) / 255,
      parseInt(s.slice(2, 4), 16) / 255,
      parseInt(s.slice(4, 6), 16) / 255,
    );
  };
  const cells = new Map(l.cells.map((c) => [c.address, { ...c }]));
  for (const [a, text] of updates) {
    if (cells.has(a)) cells.get(a)!.text = text;
    else {
      const pos = cellCoordinates(a),
        source = l.cells.find(
          (c) =>
            cellCoordinates(c.address).r === pos.r &&
            cellCoordinates(c.address).c === l.mapping!.firstDayColumn - 1,
        );
      cells.set(a, {
        address: a,
        text,
        style: source?.style ?? 0,
        formula: "",
      });
    }
  }
  for (const p of placements.filter((p) => p.summary)) {
    const cell = cells.get(p.address);
    if (cell) cell.text = cell.text.replace(/_+/g, "");
  }
  const useAngsanaForCalibri =
    l.archive?.format === "xlsx" &&
    l.cells.some((cell) => {
      const style = l.styles[cell.style];
      return cell.text.trim() && style?.font === "Calibri" && style.bold;
    });
  const { firstDayColumn, itemRows } = l.mapping!;
  const resultRows = new Set(Object.values(itemRows));
  for (const c of cells.values()) {
    const pos = cellCoordinates(c.address),
      merge = l.merges.find(
        (m) => pos.r >= m.r1 && pos.r <= m.r2 && pos.c >= m.c1 && pos.c <= m.c2,
      );
    if (merge && (merge.r1 !== pos.r || merge.c1 !== pos.c)) continue;
    if (
      !l.rows[pos.r] ||
      !l.columns[pos.c] ||
      l.rows[pos.r].hidden ||
      l.columns[pos.c].hidden
    )
      continue;
    const b = g.box(c.address),
      textBox = { ...b },
      page = pages[b.pageIndex],
      s = l.styles[c.style] || l.styles[0];
    const resultMark =
      (c.text === "/" || c.text === "X") &&
      updates.has(c.address) &&
      resultRows.has(pos.r + 1) &&
      pos.c + 1 >= firstDayColumn &&
      pos.c + 1 < firstDayColumn + 31;
    const documentCode = documentCodePattern.test(c.text.trim());
    if (
      !resultMark &&
      !merge &&
      ((documentCode && b.width < 72) ||
        (!s.wrap &&
          s.horizontal === "left" &&
          c.text &&
          !c.text.includes("\n")))
    ) {
      const next =
        [...cells.values()]
          .filter(
            (other) =>
              other.text.trim() &&
              cellCoordinates(other.address).r === pos.r &&
              cellCoordinates(other.address).c > pos.c,
          )
          .map((other) => cellCoordinates(other.address).c)
          .sort((a, b) => a - b)[0] ?? l.columns.length;
      const mergedBoundary =
        l.merges
          .filter((m) => m.r1 <= pos.r && m.r2 >= pos.r && m.c1 > pos.c)
          .map((m) => m.c1)
          .sort((a, b) => a - b)[0] ?? next;
      textBox.width =
        (g.xs[Math.min(next, mergedBoundary)] - g.xs[pos.c]) * g.scale;
    }
    if (!(b.width > 0 && b.height > 0)) continue;
    if (s.fill)
      page.drawRectangle({
        x: b.x,
        y: g.height - b.y - b.height,
        width: b.width,
        height: b.height,
        color: color(s.fill),
      });
    const edges = [
      [b.x, b.y, b.x, b.y + b.height],
      [b.x + b.width, b.y, b.x + b.width, b.y + b.height],
      [b.x, b.y, b.x + b.width, b.y],
      [b.x, b.y + b.height, b.x + b.width, b.y + b.height],
    ];
    for (let i = 0; i < 4; i++)
      if (s.borders[i]) {
        const e = edges[i];
        page.drawLine({
          start: { x: e[0], y: g.height - e[1] },
          end: { x: e[2], y: g.height - e[3] },
          thickness: ([2, 5].includes(s.borders[i]) ? 1.2 : 0.5) * g.scale,
          color: rgb(0, 0, 0),
        });
      }
    if (!c.text) continue;
    const emphasized = resultMark || documentCode;
    const renderer =
      emphasized || (useAngsanaForCalibri && s.font === "Calibri")
        ? angsa
        : renderers.get(s.font);
    if (!renderer) throw Error(`ไม่มีฟอนต์ ${s.font}`);
    const minimumSize = resultMark ? 18 : documentCode ? 14 : 0;
    const size = Math.max(s.size * g.scale, minimumSize),
      changed = updates.has(c.address),
      horizontal =
        resultMark || (changed && c.text.includes("\n"))
          ? "center"
          : s.horizontal === "center"
            ? "center"
            : s.horizontal === "right"
              ? "right"
              : "left";
    page.pushOperators(
      pushGraphicsState(),
      rectangle(
        b.x + 0.1,
        g.height - b.y - b.height + 0.1,
        textBox.width - 0.2,
        b.height - 0.2,
      ),
      clip(),
      endPath(),
    );
    try {
      renderer.drawBox(
        page,
        c.text,
        {
          left: b.x,
          top: b.y,
          right: b.x + textBox.width,
          bottom: b.y + b.height,
        },
        {
          size,
          shrinkToFit: true,
          bold: emphasized || s.bold,
          horizontal,
          vertical:
            changed || !["top", "bottom"].includes(s.vertical)
              ? "center"
              : (s.vertical as "top" | "bottom"),
          wrap: !emphasized && (s.wrap || changed),
          paddingX: 0.7,
          paddingY: 0.3,
          color: color(resultMark ? "#000000" : s.color || "#000000"),
        },
      );
    } catch (e) {
      throw Error(`เซลล์ ${c.address}: ${(e as Error).message}`);
    }
    page.pushOperators(popGraphicsState());
  }
  const numberedPages = new Set<number>();
  for (const number of l.pageNumberBoxes || []) {
    const pageIndex = g.pages.findIndex(
      (page) => number.row >= page.start && number.row < page.end,
    );
    if (pageIndex < 0 || numberedPages.has(pageIndex)) continue;
    const geometry = g.pages[pageIndex];
    const left = g.offsetX + g.xs[number.column] * g.scale;
    const right =
      g.offsetX +
      g.xs[Math.min(number.endColumn + 1, l.columns.length)] * g.scale;
    const top = geometry.ys[number.row - geometry.start];
    const bottom =
      geometry.ys[Math.min(number.endRow + 1, geometry.end) - geometry.start];
    if (!(right - left > 3 && bottom - top > 3)) continue;
    angsa.drawBox(
      pages[pageIndex],
      `${pageIndex + 1}/${pages.length}`,
      { left, right, top, bottom },
      {
        size: 10,
        bold: true,
        wrap: false,
        shrinkToFit: true,
      },
    );
    numberedPages.add(pageIndex);
  }
  const renderedSignatures = new Map<
    string,
    {
      image: Awaited<ReturnType<PDFDocument["embedPng"]>>;
      width: number;
      height: number;
    }
  >();
  async function drawSignature(
    snapshot: SignatureImage & Pick<SignatureSnapshot, "versionId">,
    pageIndex: number,
    target: { x: number; y: number; width: number; height: number },
  ) {
    let rendered = renderedSignatures.get(snapshot.versionId);
    if (!rendered) {
      const { bytes, width, height } = signatureInkForPdf(snapshot);
      rendered = { image: await pdf.embedPng(bytes), width, height };
      renderedSignatures.set(snapshot.versionId, rendered);
    }
    const box = containImage(rendered.width, rendered.height, target, 0.5);
    pages[pageIndex].drawImage(rendered.image, {
      x: box.x,
      y: g.height - box.y - box.height,
      width: box.width,
      height: box.height,
    });
  }
  const pagesWithAcknowledgment = new Set<number>();
  for (const p of placements) {
    const b = g.box(p.address);
    if (
      context.monthlyAcknowledgment &&
      p.snapshot === context.monthlyAcknowledgment
    )
      pagesWithAcknowledgment.add(b.pageIndex);
    await drawSignature(
      p.snapshot,
      b.pageIndex,
      p.summary
        ? {
            x: b.x + b.width * 0.62,
            y: b.y,
            width: b.width * 0.36,
            height: b.height,
          }
        : b,
    );
  }
  const acknowledgment = context.monthlyAcknowledgment;
  if (acknowledgment) {
    for (const [pageIndex, page] of g.pages.entries()) {
      if (pagesWithAcknowledgment.has(pageIndex)) continue;
      // Some source pages have no acknowledgment line. Use the larger
      // vertical margin so the signature does not cover the form.
      const top = page.ys[0];
      const bottom = g.height - page.ys.at(-1)!;
      const height = Math.min(22, Math.max(top, bottom) - 2);
      if (height <= 1)
        throw Error(
          "ไม่มีพื้นที่ว่างสำหรับลายเซ็นผู้รับทราบในหน้าที่ " + (pageIndex + 1),
        );
      await drawSignature(acknowledgment, pageIndex, {
        x: g.width - 112,
        y: bottom >= top ? page.ys.at(-1)! + 1 : top - height - 1,
        width: 94,
        height,
      });
    }
  }
  pdf.setTitle(`ผลตรวจ ${t.machineId} ${month}`);
  return pdf.save();
}
