import { sameChecklist } from "./checklist-identity";
import { PDFDocument, PDFName, rgb, type PDFPage } from "pdf-lib";
import {
  assertPdfPrintProfile,
  createAngsanaText,
  PDF_HEADER_SIZE,
  PDF_RECORD_SIZE,
  type PdfText,
} from "./pdf-typography";
import reference from "../data/reference.json";
import type {
  Inspection,
  TemplateVersion,
  SignatureSnapshot,
  DocumentSignatures,
} from "../types";
import {
  signedSnapshot,
  validateSignatureExport,
  type SignatureExportContext,
} from "./document-signatures";
import { containImage } from "./signature-image";
import { signatureRoles, uniformSignature } from "./signature-mapping";
import { filledCells } from "./document-mapping";
import { profileLayout } from "./print-profile";
import { cellCoordinates } from "./cell-address";
import { statusLabels, roleLabels } from "./workflow";
import {
  pdfPaper,
  formLayout,
  paperCell,
  signaturePaperRect,
  reportMonthLabel,
} from "./pdf-paper";
export function download(
  data: Uint8Array | ArrayBuffer | string,
  name: string,
  type: string,
) {
  const blob = new Blob([data as BlobPart], { type }),
    url = URL.createObjectURL(blob),
    a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}
export function validateReport(
  rows: Inspection[],
  t: TemplateVersion,
  month: string,
) {
  const dates = new Set<string>();
  for (const d of rows) {
    if (d.machineId !== t.machineId)
      throw Error("ผลตรวจไม่ตรง Machine ID ของแบบฟอร์ม");
    if (d.templateVersionId !== t.id)
      throw new Error("ห้ามรวมแบบฟอร์มต่างเวอร์ชันในเอกสารเดียวกัน");
    if (!d.date.startsWith(month))
      throw new Error("ข้อมูลอยู่นอกเดือนที่เลือก");
    if (dates.has(d.date))
      throw new Error(
        "มีหลายเอกสารในวันเดียวกัน กรุณาเลือกเจ้าหน้าที่หรือเอกสารก่อนส่งออก",
      );
    dates.add(d.date);
  }
}
export interface PdfExportOptions {
  includeDetails?: boolean;
  sourceProfile?: import("../types/print-profile").PrintProfile;
}
export async function monthlyPdf(
  background: Uint8Array,
  rows: Inspection[],
  t: TemplateVersion,
  month: string,
  signatures?: SignatureExportContext,
  options: PdfExportOptions = {},
): Promise<Uint8Array> {
  return composeMonthlyPdf(
    background,
    rows,
    t,
    month,
    async (pdf) => {
      await assertPdfPrintProfile(background, t);
      return createAngsanaText(pdf);
    },
    signatures,
    options,
  );
}

// Layout composition accepts a renderer for geometry tests. App callers must
// use monthlyPdf, which enforces the approved Angsana template before drawing.
export async function composeMonthlyPdf(
  background: Uint8Array,
  rows: Inspection[],
  t: TemplateVersion,
  month: string,
  createText: (pdf: PDFDocument) => Promise<PdfText>,
  signatures?: SignatureExportContext,
  options: PdfExportOptions = {},
): Promise<Uint8Array> {
  if (
    t.printProfile !== "robot-ma07" ||
    t.sourceHash !== reference.template.sourceHash ||
    t.formCode !== reference.template.formCode ||
    !sameChecklist(t.items, reference.template.items)
  )
    throw new Error(
      "แบบฟอร์มนี้ยังไม่มี Print Profile ที่ตรวจเทียบแล้ว กรุณาส่งออกข้อมูล Excel และให้ผู้ดูแลเตรียมต้นฉบับสำหรับพิมพ์",
    );
  validateReport(rows, t, month);
  validateSignatureExport(rows, t, signatures);
  if (
    signatures &&
    (signatures.mapping.pageWidth !== 1008 ||
      signatures.mapping.pageHeight !== 612)
  )
    throw new Error(
      "Signature Mapping ต้องใช้พิกัดอ้างอิง 1008×612 pt และแถว Excel เดิม ก่อนจัดวางใน F14",
    );
  if (
    rows.some(
      (d) =>
        d.machineName !== reference.machine.name ||
        d.assetCode !== reference.machine.assetCode,
    )
  )
    throw new Error(
      "ชื่อหรือรหัสเครื่องจักรต่างจากหัวกระดาษต้นฉบับ กรุณาเตรียม Print Profile ให้ตรงก่อนส่งออก PDF",
    );
  const pdf = await PDFDocument.load(background),
    renderer = await createText(pdf),
    pages = pdf.getPages();
  const signatureImages = new Map<string, ReturnType<typeof pdf.embedPng>>();
  const embedSignature = (snapshot: SignatureSnapshot) => {
    let image = signatureImages.get(snapshot.versionId);
    if (!image) {
      image = pdf.embedPng(snapshot.signatureImage);
      signatureImages.set(snapshot.versionId, image);
    }
    return image;
  };
  if (pages.length !== 2)
    throw new Error("พื้นหลัง PDF ไม่ตรงกับแบบฟอร์มสองส่วน");
  pdf.catalog.set(
    PDFName.of("ViewerPreferences"),
    pdf.context.obj({
      PrintScaling: PDFName.of("None"),
      PickTrayByPDFSize: true,
    }),
  );
  for (let pi = 0; pi < 2; pi++) {
    const page = pages[pi],
      h = page.getHeight(),
      monthCell = paperCell(pi, pi === 0 ? 5 : 32, 7, 31);
    const monthBox = {
      left: monthCell.x + 1,
      top: monthCell.y + 0.4,
      right: monthCell.x + monthCell.width - 1,
      bottom: monthCell.y + monthCell.height - 0.4,
    };
    page.drawRectangle({
      x: monthBox.left,
      y: h - monthBox.bottom,
      width: monthBox.right - monthBox.left,
      height: monthBox.bottom - monthBox.top,
      color: rgb(1, 1, 1),
    });
    renderer.drawBox(page, reportMonthLabel(month), monthBox, {
      size: PDF_HEADER_SIZE,
      shrinkToFit: true,
      bold: false,
      horizontal: "center",
      wrap: false,
      paddingY: 0.5,
    });
    for (const d of rows) {
      if (["Draft", "Returned"].includes(d.status)) continue;
      const day = Number(d.date.slice(8));
      for (const item of t.items) {
        if (
          item.sourceRow < formLayout.pages[pi].firstRow ||
          item.sourceRow > formLayout.pages[pi].lastRow
        )
          continue;
        const result = d.results.find((v) => v.itemId === item.id);
        if (!result) throw new Error("ผลตรวจไม่ตรงรายการ");
        if (!result.value) continue;
        const box = paperCell(pi, item.sourceRow, 6 + day);
        renderer.drawBox(
          page,
          result.value,
          {
            left: box.x,
            top: box.y,
            right: box.x + box.width,
            bottom: box.y + box.height,
          },
          {
            size: PDF_RECORD_SIZE,
            shrinkToFit: true,
            horizontal: "center",
            wrap: false,
            paddingX: 0.5,
            color: result.value === "X" ? rgb(0.7, 0.1, 0.1) : rgb(0, 0, 0),
          },
        );
      }
      if (signatures)
        for (const role of signatureRoles) {
          if (role === "acknowledger") continue;
          const snapshot = signedSnapshot(d, role, signatures);
          if (!snapshot) continue;
          const rect = signaturePaperRect(signatures.mapping, pi, role, day),
            image = await embedSignature(snapshot),
            box = containImage(
              snapshot.width,
              snapshot.height,
              rect,
              Math.min(
                signatures.mapping.padding,
                rect.width / 6,
                rect.height / 6,
              ),
            );
          page.drawImage(image, {
            x: box.x,
            y: h - box.y - box.height,
            width: box.width,
            height: box.height,
          });
        }
    }
    if (options.sourceProfile) {
      if (
        options.sourceProfile.templateVersionId !== t.id ||
        options.sourceProfile.sourceHash !== t.sourceHash ||
        options.sourceProfile.sheetName !== t.sheetName
      )
        throw Error("ต้นฉบับไม่ตรง Template Version ของรายงาน");
      const l = profileLayout(options.sourceProfile),
        updates = filledCells(l, t, rows, month);
      for (const [address, text] of updates) {
        const pos = cellCoordinates(address),
          row = pos.r + 1;
        if (
          !l.mapping?.defects.some((d) => d.rows.includes(row)) ||
          row < formLayout.pages[pi].firstRow ||
          row > formLayout.pages[pi].lastRow
        )
          continue;
        const merge = l.merges.find((m) => m.r1 === pos.r && m.c1 === pos.c),
          box = paperCell(
            pi,
            row,
            pos.c + 1,
            merge ? merge.c2 - merge.c1 + 1 : 1,
            merge ? merge.r2 - merge.r1 + 1 : 1,
          );
        renderer.drawBox(
          page,
          text,
          {
            left: box.x,
            top: box.y,
            right: box.x + box.width,
            bottom: box.y + box.height,
          },
          {
            size: PDF_RECORD_SIZE,
            shrinkToFit: true,
            horizontal: pos.c === 0 ? "center" : "left",
            paddingX: 1,
            paddingY: 0.5,
          },
        );
      }
    }
    if (signatures)
      for (const role of signatureRoles) {
        const snapshot = uniformSignature(rows, signatures.byInspection, role);
        if (!snapshot) continue;
        const rect = signaturePaperRect(signatures.mapping, pi, role),
          image = await embedSignature(snapshot),
          box = containImage(
            snapshot.width,
            snapshot.height,
            rect,
            Math.min(
              signatures.mapping.padding,
              rect.width / 6,
              rect.height / 6,
            ),
          );
        page.drawRectangle({
          x: rect.x,
          y: h - rect.y - rect.height,
          width: rect.width,
          height: rect.height,
          color: rgb(1, 1, 1),
        });
        page.drawImage(image, {
          x: box.x,
          y: h - box.y - box.height,
          width: box.width,
          height: box.height,
        });
      }
  }
  const drawText = async (
    page: PDFPage,
    text: string,
    x: number,
    y: number,
    width = 940,
  ) => {
    const lines = renderer.wrap(text, PDF_RECORD_SIZE, width);
    lines.forEach((line, i) =>
      renderer.draw(page, line, {
        x,
        y: y - 12 - i * 16,
        size: PDF_RECORD_SIZE,
        maxWidth: width,
      }),
    );
    return 16 * lines.length;
  };
  if (options.includeDetails && rows.length) {
    let page = pdf.addPage([pdfPaper.width, pdfPaper.height]),
      y = pdfPaper.height - 30;
    let pageNumber = 1;
    const header = async () => {
      renderer.draw(
        page,
        `ประวัติการตรวจและลงนาม | ${month} | ${t.formCode} | หน้า ${pageNumber}`,
        {
          x: 30,
          y: pdfPaper.height - 22,
          size: PDF_HEADER_SIZE,
          bold: true,
          maxWidth: 940,
        },
      );
      y = pdfPaper.height - 42;
    };
    await header();
    for (const d of rows) {
      const texts = [
        `${d.date} · ${d.machineName} · ${statusLabels[d.status]} · Revision ${d.revision + 1}`,
        `เจ้าหน้าที่: ${d.ownerName} | ส่งตรวจ: ${d.submittedAt?.toDate().toISOString() ?? "ยังไม่ส่ง"}`,
        `ผู้ตรวจสอบ: ${d.reviewedBy || "ยังไม่ตรวจสอบ"} | ${d.reviewedAt?.toDate().toISOString() ?? ""}`,
        `ผู้รับทราบ: ${d.acknowledgedBy || "ยังไม่รับทราบ"} | ${d.acknowledgedAt?.toDate().toISOString() ?? ""}`,
        `เอกสาร: ${d.id}`,
        ...d.results
          .filter((r) => r.value === "X")
          .flatMap((r) => {
            const item = t.items.find((i) => i.id === r.itemId);
            return [`ผิดปกติ #${item?.order}: ${item?.title}`, r.note];
          }),
        ...d.results
          .filter((r) => (r.reading ?? "").trim())
          .map((r) => {
            const item = t.items.find((i) => i.id === r.itemId);
            return `ค่าที่วัด #${item?.order} ${item?.title}: ${r.reading}`;
          }),
        ...(d.reason ? [`เหตุผลส่งกลับ: ${d.reason}`] : []),
      ];
      for (const text of texts.flatMap((text) =>
        renderer.wrap(String(text), PDF_RECORD_SIZE, 940),
      )) {
        if (y < 65) {
          page = pdf.addPage([pdfPaper.width, pdfPaper.height]);
          pageNumber++;
          await header();
        }
        y -= await drawText(page, text, 30, y);
        y -= 3;
      }
      if (signatures)
        for (const role of signatureRoles) {
          const snapshot = signedSnapshot(d, role, signatures);
          if (!snapshot) continue;
          if (y < 120) {
            page = pdf.addPage([pdfPaper.width, pdfPaper.height]);
            pageNumber++;
            await header();
          }
          y -= await drawText(
            page,
            `${roleLabels[role]} · ${snapshot.displayName} · Signature v${snapshot.signatureVersion} · ${snapshot.userId}`,
            30,
            y,
          );
          const box = containImage(
              snapshot.width,
              snapshot.height,
              { x: 30, y: y - 48, width: 160, height: 42 },
              2,
            ),
            img = await embedSignature(snapshot);
          page.drawImage(img, box);
          y -= 54;
          y -= await drawText(page, `Snapshot: ${snapshot.id}`, 30, y);
        }
      y -= 14;
    }
  }
  pdf.setTitle(`รายงานตรวจเครื่องจักร ${month} ${t.formCode}`);
  return pdf.save();
}
// Fill the selected original worksheet; no receipt or technical summary tabs.
export async function exportExcel(
  rows: Inspection[],
  t: TemplateVersion,
  month: string,
  signatures?: SignatureExportContext,
  unplacedSignatures?: Record<string, DocumentSignatures>,
  source?: import("./original-form").OriginalFormContext,
) {
  const { originalExcel } = await import("./original-form");
  if (!source) {
    if (
      t.printProfile !== "robot-ma07" ||
      t.sourceHash !== reference.template.sourceHash ||
      t.sheetName !== reference.template.sheetName ||
      t.machineId !== reference.template.machineId
    )
      throw Error(
        "ไม่พบต้นฉบับที่จัดเก็บไว้ของเครื่องจักรนี้ ไม่สร้างชีตสรุปหรือใช้ฟอร์มเครื่องอื่นแทน",
      );
    const { readWorkbook } = await import("./excel"),
      { captureLayout } = await import("./source-layout"),
      { buildPrintProfile } = await import("./print-profile");
    const response = await fetch("/templates/robot-original.xls");
    if (!response.ok) throw Error("โหลดต้นฉบับ Excel ไม่สำเร็จ");
    const book = readWorkbook(await response.arrayBuffer());
    source = {
      profile: buildPrintProfile(
        t,
        undefined,
        captureLayout(book, t.sheetName),
      ),
      byInspection: signatures?.byInspection || unplacedSignatures,
    };
  }
  return originalExcel(rows, t, month, {
    ...source,
    byInspection:
      source.byInspection || signatures?.byInspection || unplacedSignatures,
  });
}
