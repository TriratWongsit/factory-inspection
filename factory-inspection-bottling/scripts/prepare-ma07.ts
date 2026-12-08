import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import ExcelJS from "exceljs";
import JSZip from "jszip";
import { PDFDocument } from "pdf-lib";
import {
  readWorkbook,
  detectMetadata,
  parseSheet,
  suggestMapping,
} from "../src/lib/excel";
import { recognizeFormSheet } from "../src/lib/form-audience";
import { prepareOriginalTemplate } from "../src/lib/unified-template";
import {
  officeReportGeometry,
  officeReportPlan,
} from "../src/lib/office-report";
import {
  preparedAddresses,
  preparedExcel,
  preparedPdf,
  readPreparedForm,
  type PreparedManifest,
} from "../src/lib/prepared-form";
import { fillBlankAssetHeader } from "../src/lib/document-mapping";
import { suggestRegisteredAsset } from "./form-register";
import { signedFixture } from "../tests/signature-fixture";
import { newTbmRun } from "../src/lib/tbm";
import type { InspectionFrequency, Inspection } from "../src/types";

const dir = "source-forms/ma07-2568";
const output = process.env.MA07_OUTPUT || "source-forms/prepared-2568";
const sourcePrints = JSON.parse(
  fs.readFileSync("source-forms/print-2568/manifest.json", "utf8"),
) as {
  name: string;
  id: string;
  forms: { file: string; sheet: string; sha256: string }[];
}[];
const java = process.env.MA07_JAVA;
const classpath = process.env.MA07_CLASSPATH;
const python = process.env.MA07_PYTHON || "python3";
const selection = process.env.MA07_FILTER
  ? new RegExp(process.env.MA07_FILTER, "i")
  : null;
type Allocation = {
  asset: string;
  workbookHash: string;
  sheet: string;
  confirmedBy: string;
  groups: Partial<Record<"weekly" | "monthly" | "yearly", number[]>>;
};
const approvals = process.env.MA07_ALLOCATIONS
  ? (JSON.parse(
      fs.readFileSync(process.env.MA07_ALLOCATIONS, "utf8"),
    ) as Allocation[])
  : [];
const nativeFetch = globalThis.fetch;
globalThis.fetch = async (input, options) =>
  typeof input === "string" && input === "/fonts/pdf-font-resources.pdf"
    ? new Response(Uint8Array.from(fs.readFileSync("public" + input)))
    : nativeFetch(input, options);
const hash = (b: Uint8Array) => createHash("sha256").update(b).digest("hex");

const entries = [];
fs.mkdirSync(output, { recursive: true });
for (const manifest of sourcePrints) {
  const source = path.join(dir, manifest.name);
  const bytes = Uint8Array.from(fs.readFileSync(source));
  if (manifest.id !== hash(bytes))
    throw Error("ต้นฉบับและทะเบียนมี hash ต่างกัน " + manifest.name);
  const workbook = readWorkbook(bytes.buffer);
  for (const originalPrint of manifest.forms) {
    const sheet = originalPrint.sheet;
    const ws = workbook.Sheets[sheet];
    const kind = recognizeFormSheet(sheet);
    if (!ws || !kind) throw Error("ไม่พบชีตต้นฉบับ " + sheet);
    const meta = detectMetadata(ws);
    const registered = suggestRegisteredAsset(manifest.name, meta.name);
    const direct = meta.assetCode;
    const asset =
      registered && (!direct || direct === registered) ? registered : "";
    const record = {
      file: manifest.name,
      sheet,
      sourceHash: manifest.id,
      machine: meta.name,
      asset,
      detectedAsset: direct,
      audience: kind.audience,
      periods: kind.periods,
      reference: originalPrint.file,
      imageCount: 0,
      packages: [] as string[],
      status: "pending",
      reason: "",
    };
    entries.push(record);
    const pending = (reason: string) => {
      record.reason = reason;
      console.log("PENDING", manifest.name, sheet, reason);
    };
    const isTbm = kind.periods.includes("ตามชั่วโมงเครื่อง");
    const allocation = approvals.find(
      (a) =>
        a.workbookHash === manifest.id &&
        a.sheet === sheet &&
        a.asset === asset &&
        a.confirmedBy.trim(),
    );
    if (!asset) {
      pending("ยังไม่ยืนยันเครื่องในหัวแบบฟอร์มกับทะเบียน");
      continue;
    }
    if (!kind.frequency && !isTbm && !allocation) {
      pending("รอหัวหน้างานยืนยันรายการแยกตามรอบ");
      try {
        const items = parseSheet(ws, suggestMapping(ws));
        fs.writeFileSync(
          path.join(
            output,
            "review-" +
              manifest.id.slice(0, 12) +
              "-" +
              Number.parseInt(originalPrint.file) +
              ".json",
          ),
          JSON.stringify(
            {
              workbookHash: manifest.id,
              sheet,
              asset,
              confirmedBy: "",
              groups: { weekly: [], monthly: [], yearly: [] },
              items: items.map(({ order, title, method, sourceRow }) => ({
                order,
                title,
                method,
                sourceRow,
              })),
            },
            null,
            2,
          ),
        );
      } catch {
        /* The ledger already identifies sheets needing source review. */
      }
      continue;
    }
    if (selection && !selection.test(manifest.name + " " + sheet)) {
      pending("ยังไม่ได้เตรียมชุดพิมพ์รอบนี้");
      continue;
    }
    try {
      if (!java || !classpath)
        throw Error("ตั้ง MA07_JAVA และ MA07_CLASSPATH ก่อนเตรียมไฟล์");
      const frequencies: InspectionFrequency[] = isTbm
        ? ["tbm"]
        : kind.frequency
          ? [kind.frequency]
          : ["weekly", "monthly", "yearly"];
      for (const frequency of frequencies) {
        const tbmGroup = /\b(1000|2000)\b/i.exec(sheet)?.[1];
        const mapping = suggestMapping(ws);
        if (isTbm && tbmGroup) {
          const legend = Object.entries(ws).find(
            ([address, cell]) =>
              /^A[1-9]\d*$/.test(address) &&
              /^\/\s*หมายถึง/.test(String(cell.v ?? "").trim()),
          );
          if (!legend) throw Error("ไม่พบแถวจบรายการชั่วโมง");
          Object.assign(mapping, {
            order: "A",
            title: "C",
            method: "D",
            standard: "E",
            cilt: "F",
            minutes: "G",
            startRow: 7,
            endRow: Number(legend[0].slice(1)) - 1,
          });
        }
        const result = prepareOriginalTemplate(
          workbook,
          sheet,
          {
            ...meta,
            assetCode: asset,
            version: process.env.MA07_VERSION || "2568-r1",
            audience: kind.audience,
            frequency,
            company: meta.company || "บริษัท ธนภักดี จำกัด",
            department: "หน่วยบรรจุสุรา",
            ...(["weekly", "monthly", "yearly"].includes(frequency)
              ? { periodPolicy: "calendar-v1" as const }
              : {}),
            ...(frequency === "tbm"
              ? { formFamily: tbmGroup ? "tbm-" + tbmGroup : "tbm-ebi" }
              : !kind.frequency
                ? { formFamily: "palletizer-multi-" + kind.audience }
                : {}),
          },
          mapping,
          bytes.buffer,
          manifest.id,
          manifest.name,
        );
        const t = result.template;
        if (!kind.frequency && !isTbm) {
          const planned =
            allocation!.groups[frequency as "weekly" | "monthly" | "yearly"];
          if (!planned?.length) throw Error("ยังไม่ยืนยันรายการ " + frequency);
          const orders = new Set(planned);
          const approvedOrders = new Set(
            Object.values(allocation!.groups).flat(),
          );
          if (
            orders.size !== planned.length ||
            t.items.filter((i) => orders.has(i.order)).length !==
              planned.length ||
            t.items.some((i) => !approvedOrders.has(i.order))
          )
            throw Error("ลำดับรอบตรวจไม่ครบหรือไม่ตรงกับต้นฉบับ");
          t.items = t.items.filter((i) => orders.has(i.order));
        }
        if (isTbm) {
          if (tbmGroup) {
            t.tbm = {
              mode: "hours",
              milestones: officeReportGeometry(
                { ...t, tbm: { mode: "hours", milestones: [] } },
                result.profile,
              ).dateSlots.map((c) =>
                Number(c.text.match(/^[\d,]+/)?.[0].replaceAll(",", "")),
              ),
            };
            if (
              !t.tbm.milestones.length ||
              new Set(t.tbm.milestones).size !== t.tbm.milestones.length
            )
              throw Error("หัวตารางรอบชั่วโมงไม่ชัดเจน");
          } else {
            t.tbm = {
              mode: "items",
              itemIds: t.items.map((i) => i.id),
              dateAlternativeIds: t.items
                .filter((i) =>
                  /หรือ\s*1\s*ปี/.test(i.method + " " + i.standard),
                )
                .map((i) => i.id),
              bottleAlternativeIds: t.items
                .filter((i) => /ขวด\s*หรือ/.test(i.method + " " + i.standard))
                .map((i) => i.id),
            };
          }
        }
        const addresses = preparedAddresses(t, result.profile);
        const geometry = officeReportGeometry(t, result.profile);
        if (!geometry.mapping.defects.length)
          throw Error("ตารางความผิดปกติในต้นฉบับยังไม่ชัดเจน");
        const work = fs.mkdtempSync("/tmp/fc-ma07-");
        try {
          const operations: string[] = [];
          const staticHeader = fillBlankAssetHeader(geometry.layout, asset);
          const oldAsset = geometry.layout.cells.find((c) =>
            c.text.includes(asset),
          );
          if (!staticHeader && !oldAsset)
            throw Error("ช่องรหัสทรัพย์สินในเอกสารยังไม่ชัดเจน");
          for (const [index, address] of addresses.entries())
            operations.push(["probe", address, index + 1].join("\t"));
          const ops = path.join(work, "ops.tsv");
          fs.writeFileSync(ops, operations.join("\n") + "\n");
          const stdout = execFileSync(
            java,
            [
              "-cp",
              classpath,
              "PrintSourceWorkbook",
              process.env.MA07_OFFICE_PORT || "20168",
              source,
              work,
              sheet,
              ops,
              "package",
            ],
            { encoding: "utf8", timeout: 180000 },
          );
          const seq = /^(\d+)\t/m.exec(stdout)?.[1];
          if (seq === undefined) throw Error("ไม่พบไฟล์ PDF ต้นฉบับที่เตรียม");
          const rawPdf = path.join(work, seq + ".pdf");
          const xlsx = fs.readFileSync(path.join(work, "form.xlsx"));
          const probes = JSON.parse(
            execFileSync(
              python,
              [
                "scripts/read-print-probes.py",
                path.join(work, "positions.pdf"),
              ],
              { encoding: "utf8", timeout: 45000 },
            ),
          ) as {
            pages: number;
            cells: Record<number, PreparedManifest["cells"][string]>;
          };
          const count = (
            await PDFDocument.load(fs.readFileSync(rawPdf))
          ).getPageCount();
          if (
            count !== probes.pages ||
            Object.keys(probes.cells).length !== addresses.length
          )
            throw Error(
              `พิกัดตรงต้นฉบับ ${Object.keys(probes.cells).length}/${addresses.length} ช่อง`,
            );
          const replace = [
            ...geometry.mapping.monthCells,
            ...(geometry.hours
              ? []
              : geometry.dateSlots.map((slot) => slot.address)),
            ...(staticHeader ? [staticHeader.address] : []),
          ];
          // Clean dynamic text in the PDF only. Editing Calc before printing can
          // change its fit-to-page layout and the geometry of a blank source sheet.
          const pdfPath = path.join(work, "background.pdf");
          const boxes = path.join(work, "clear.json");
          fs.writeFileSync(
            boxes,
            JSON.stringify(
              replace.map(
                (address) => probes.cells[addresses.indexOf(address) + 1],
              ),
            ),
          );
          execFileSync(
            python,
            ["scripts/clear-print-fields.py", rawPdf, boxes, pdfPath],
            { timeout: 45000 },
          );
          const pdf = fs.readFileSync(pdfPath);
          const x = new ExcelJS.Workbook();
          await x.xlsx.load(xlsx as never);
          if (x.worksheets.length !== 1 || x.worksheets[0].name !== sheet)
            throw Error("Excel ไม่เหลือเฉพาะชีตที่เลือก");
          const zip = new JSZip();
          const images: PreparedManifest["images"] = [];
          for (const [index, anchor] of x.worksheets[0].getImages().entries()) {
            const image = x.getImage(Number(anchor.imageId));
            if (!image?.buffer) continue;
            const ext = image.extension.toLowerCase();
            if (!["png", "jpeg", "jpg"].includes(ext))
              throw Error("ต้องยืนยันรูปประกอบที่แปลงไม่ได้");
            const first = Math.floor(anchor.range.tl.row) + 1,
              last = Math.ceil(anchor.range.br?.row ?? first);
            const intersects = t.items.filter(
              (i) => i.sourceRow >= first && i.sourceRow <= last,
            );
            const file = "image-" + index + "." + ext;
            images.push({
              path: file,
              sourceRow: first,
              description: "ภาพจากแบบฟอร์ม " + sheet,
              ...(intersects.length === 1
                ? { itemId: intersects[0].id }
                : intersects.length > 1 &&
                    new Set(intersects.map((i) => i.group)).size === 1
                  ? { group: intersects[0].group }
                  : {}),
            });
            zip.file(file, image.buffer);
          }
          record.imageCount = Math.max(record.imageCount, images.length);
          const manifestOut: PreparedManifest = {
            format: 1,
            templateVersionId: t.id,
            sourceHash: t.sourceHash,
            sheet,
            cells: Object.fromEntries(
              addresses.map((v, i) => [v, probes.cells[i + 1]]),
            ),
            images,
          };
          zip.file("manifest.json", JSON.stringify(manifestOut));
          zip.file("form.xlsx", xlsx);
          zip.file("form.pdf", pdf);
          const bundle = await zip.generateAsync({
            type: "uint8array",
            compression: "DEFLATE",
          });
          if (bundle.length > 8 * 1024 * 1024)
            throw Error("ชุดพิมพ์เกินขนาดที่อนุญาต");
          const loaded = await readPreparedForm(bundle, t);
          const { inspection: signed, byRole } = signedFixture({
            id: "qa",
            machineId: t.machineId,
            machineName: meta.name,
            assetCode: asset,
            templateVersionId: t.id,
            ownerUid: "qa-op",
            ownerName: "Test",
            date: "2026-11-03",
            status: "Draft",
            revision: 0,
            results: t.items.map((item, index) => ({
              itemId: item.id,
              value: index === 0 ? "X" : "/",
              note: index === 0 ? "ตัวอย่างทดสอบ" : "",
            })),
            ...(t.tbm
              ? {
                  tbm: {
                    ...newTbmRun(t.tbm),
                    actualHours:
                      t.tbm.mode === "hours" ? t.tbm.milestones[0] : 1000,
                    targetHours:
                      t.tbm.mode === "hours" ? t.tbm.milestones[0] : null,
                    selected:
                      t.tbm.mode === "items"
                        ? t.items.slice(0, 2).map((i) => i.id)
                        : [],
                  },
                }
              : {}),
          } as Inspection);
          const context = {
            profile: result.profile,
            byInspection: { [signed.id]: byRole },
          };
          const plan = officeReportPlan([signed], t, "2026-11", context);
          if (
            plan.signatures.length < 3 ||
            !Object.values(plan.cells).includes("X")
          )
            throw Error("ข้อมูลทดสอบผลและลายเซ็นไม่ครบ");
          const finalPdf = await preparedPdf(
            loaded,
            [signed],
            t,
            "2026-11",
            context,
            "original",
          );
          const finalBook = await preparedExcel(
            loaded,
            [signed],
            t,
            "2026-11",
            context,
          );
          const checked = await PDFDocument.load(finalPdf);
          const checkExcel = new ExcelJS.Workbook();
          await checkExcel.xlsx.load(finalBook as never);
          if (
            checked.getPageCount() !== count ||
            checkExcel.worksheets.length !== 1 ||
            checkExcel.worksheets[0].getImages().length !==
              images.length + plan.signatures.length
          )
            throw Error("ตรวจจำนวนรูป ลายเซ็น หรือหน้าไม่ตรงกับต้นฉบับ");
          if (
            Object.entries(plan.cells).some(
              ([a, v]) => v && checkExcel.worksheets[0].getCell(a).text !== v,
            )
          )
            throw Error("มีค่าที่เติม Excel ไม่ตรงพิกัด");
          const key = hash(Buffer.from(t.id)).slice(0, 16);
          const target = path.join(output, key);
          fs.mkdirSync(target, { recursive: true });
          fs.writeFileSync(path.join(target, "package.zip"), bundle);
          fs.writeFileSync(
            path.join(target, "candidate.json"),
            JSON.stringify(
              {
                template: t,
                profile: result.profile,
                machine: result.machine,
                sourceFile: manifest.name,
                imageCount: images.length,
                unmappedImages: images.filter((i) => !i.itemId && !i.group)
                  .length,
                sha256: hash(bundle),
              },
              null,
              2,
            ),
          );
          fs.writeFileSync(path.join(target, "qa-signed.pdf"), finalPdf);
          fs.writeFileSync(
            path.join(target, "qa-signed.xlsx"),
            Buffer.from(finalBook),
          );
          fs.writeFileSync(path.join(target, "qa-original.pdf"), pdf);
          record.packages.push(key);
          record.status = "prepared";
          console.log("PREPARED", key, t.id, sheet, count, images.length);
        } finally {
          fs.rmSync(work, { recursive: true, force: true });
        }
      }
    } catch (e) {
      pending(e instanceof Error ? e.message : String(e));
    }
  }
}
if (entries.length !== 49) throw Error("จำนวนชีตไม่ตรงทะเบียน");
fs.writeFileSync(
  path.join(output, "registry.json"),
  JSON.stringify(entries, null, 2) + "\n",
);
console.log(
  "REGISTRY",
  entries.length,
  "prepared",
  entries.filter((r) => r.status === "prepared").length,
);
