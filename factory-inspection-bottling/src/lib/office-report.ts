import { cellCoordinates, columnLabel } from "./cell-address";
import { fillBlankAssetHeader, documentMapping } from "./document-mapping";
import { signatureReceipt } from "./document-signatures";
import { coversMonthlyReport } from "./monthly-acknowledgment";
import { isTbmItemSelected } from "./workflow";
import { profileLayout } from "./print-profile";
import type { OriginalFormContext } from "./original-form";
import type {
  Inspection,
  Role,
  SignatureImage,
  TemplateVersion,
} from "../types";

export type OfficeReportPlan = {
  sheet: string;
  sourceHash: string;
  cells: Record<string, string>;
  signatures: Array<
    Pick<SignatureImage, "signatureImage" | "width" | "height"> & {
      address: string;
      summary: boolean;
    }
  >;
};

export function officeReportGeometry(template: TemplateVersion, profile: OriginalFormContext["profile"]) {
  const layout = profileLayout(profile);
  const mapping = documentMapping(layout, template);
  const daily = template.frequency === "daily";
  const hours = template.tbm?.mode === "hours";
  const dateSlots = layout.cells
    .filter(
      (cell) =>
        hours
          ? cellCoordinates(cell.address).r < 8 && /^\d[\d,]*\s*ชั่วโมง$/.test(cell.text.trim())
          : /^วันที่\s*[.…]/.test(cell.text.trim()) &&
            cellCoordinates(cell.address).r === 4,
    )
    .sort(
      (a, b) => cellCoordinates(a.address).c - cellCoordinates(b.address).c,
    );
  if (
    daily
      ? !mapping.firstDayColumn || !mapping.monthCells.length
      : !dateSlots.length
  )
    throw Error("ระบุตำแหน่งช่องวันที่ในต้นฉบับไม่ได้");
  const columns = daily
    ? Array.from({ length: 31 }, (_, day) => mapping.firstDayColumn - 1 + day)
    : dateSlots.map((cell) => cellCoordinates(cell.address).c);
  const roleRows = layout.cells.flatMap((cell) => {
    const pos = cellCoordinates(cell.address);
    if (pos.c >= columns[0]) return [];
    const label = cell.text.trim();
    let role: Role | undefined;
    if (/เจ้าหน้าที่.*ผู้รับผิดชอบ|ช่างผู้ตรวจ.*ปฏิบัติ/.test(label))
      role = "operator";
    else if (/\(รับทราบ\)/.test(label)) role = "acknowledger";
    else if (/\((?:ผู้)?ตรวจสอบ\)/.test(label)) role = "reviewer";
    return role ? [{ role, row: pos.r + 1, label: cell.address }] : [];
  });
  return {layout, mapping, daily, hours, dateSlots, columns, roleRows};
}

function inspectionReferences(tbm: Inspection["tbm"]) {
  if (!tbm) return [];
  return [
    ...(tbm.actualHours === null ? [] : [`${tbm.actualHours.toLocaleString("en-US")} ชม.`]),
    ...(tbm.bottleCount === null ? [] : [`${tbm.bottleCount.toLocaleString("en-US")} ขวด`]),
    ...(tbm.referenceDate ? [tbm.referenceDate] : []),
  ];
}

export function officeReportPlan(
  rows: Inspection[],
  template: TemplateVersion,
  month: string,
  context: OriginalFormContext,
): OfficeReportPlan {
  const layout = profileLayout(context.profile);
  if (
    layout.sheetName !== template.sheetName ||
    context.profile.sourceHash !== template.sourceHash
  )
    throw Error("ไฟล์ต้นฉบับไม่ตรงกับเวอร์ชัน");
  if (!/^20\d{2}-(0[1-9]|1[0-2])$/.test(month))
    throw Error("เดือนของรายงานไม่ถูกต้อง");
  if (
    rows.some(
      (row) =>
        row.machineId !== template.machineId ||
        row.templateVersionId !== template.id ||
        row.date.slice(0, 7) !== month,
    )
  )
    throw Error("ผลตรวจไม่ตรงเครื่อง เวอร์ชัน หรือเดือนที่เลือก");
  if (
    context.monthlyAcknowledgment &&
    !coversMonthlyReport(
      context.monthlyAcknowledgment,
      rows,
      template.id,
      month,
    )
  )
    throw Error("ผลตรวจไม่ตรงกับฉบับที่ผู้รับทราบลงนาม");
  const confirmed = rows
    .filter((row) => !["Draft", "Returned"].includes(row.status))
    .sort((a, b) => a.date.localeCompare(b.date));
  if (new Set(confirmed.map((row) => row.date)).size !== confirmed.length)
    throw Error("พบหลายผลตรวจในวันเดียวกัน กรุณาเลือกฉบับที่จะพิมพ์");
  const { mapping, daily, hours, dateSlots, columns, roleRows } = officeReportGeometry(template, context.profile);
  if (!daily && confirmed.length > dateSlots.length)
    throw Error("ผลตรวจเกินจำนวนช่องในต้นฉบับ กรุณาเลือกพิมพ์ทีละฉบับ");
  const cells: Record<string, string> = {};
  const signatures: OfficeReportPlan["signatures"] = [];
  const asset = fillBlankAssetHeader(layout, template.machineId);
  if (asset) cells[asset.address] = asset.text;
  for (const header of mapping.monthCells)
    cells[header] = `ประจำเดือน ${month.slice(5)} พ.ศ. ${Number(month.slice(0, 4)) + 543}`;
  for (const item of template.items)
    for (const column of columns)
      cells[columnLabel(column) + item.sourceRow] = "";

  const add = (address: string, snap: SignatureImage, summary = false) => {
    const { signatureImage, width, height } = snap;
    signatures.push({ address, signatureImage, width, height, summary });
  };
  const outputRoles = ["operator", "reviewer", "acknowledger"] as const;
  const defects: { order: number; title: string; detail: string }[] = [];
  const usedColumns = new Set<number>();
  for (const [index, row] of confirmed.entries()) {
    const hourIndex = hours ? dateSlots.findIndex(cell =>
      Number(cell.text.match(/^[\d,]+/)?.[0].replaceAll(",", "")) === row.tbm?.targetHours
    ) : -1;
    const column = daily
      ? columns[Number(row.date.slice(8)) - 1]
      : columns[hours ? hourIndex : index];
    if (column === undefined) throw Error("วันตรวจไม่อยู่ในตาราง");
    if (usedColumns.has(column)) throw Error("พบผลตรวจหลายใบในช่องชั่วโมงเดียวกัน กรุณาเลือกใบที่จะส่งออก");
    usedColumns.add(column);
    if (!daily && !hours) cells[dateSlots[index].address] = [row.date, ...inspectionReferences(row.tbm)].join("\n");
    for (const item of template.items) {
      if (!isTbmItemSelected(row.tbm, item.id)) continue;
      const result = row.results.find((r) => r.itemId === item.id);
      if (!result || !["/", "X"].includes(result.value))
        throw Error("ผลตรวจไม่ครบ");
      cells[columnLabel(column) + item.sourceRow] = result.value;
      if (result.value === "X")
        defects.push({
          order: item.order,
          title: item.title,
          detail:
            row.date +
            " · " +
            result.note +
            ((result.reading ?? "").trim() ? " (ค่าที่วัด: " + result.reading + ")" : ""),
        });
    }
    for (const role of outputRoles) {
      if (
        role === "acknowledger" &&
        (context.monthlyAcknowledgment || context.suppressDailyAcknowledgment)
      )
        continue;
      const snap = signatureReceipt(
        row,
        role,
        context.byInspection ?? {},
        row.signatureMappingId,
      );
      if (!snap) continue;
      const locations = roleRows.filter((location) => location.role === role);
      if (!locations.length) throw Error("ไม่พบช่องลายเซ็น " + role);
      for (const location of locations) {
        if (daily) {
          const position = mapping.signatures.find(
            (entry) => entry.role === role && entry.row === location.row,
          );
          if (role !== "acknowledger" && position?.dailyRow)
            add(columnLabel(column) + position.dailyRow, snap);
        } else {
          add(columnLabel(column) + location.row, snap);
        }
      }
    }
  }
  // Daily forms: the footer line carries one signature for the whole month,
  // shown only when every printed day was signed with the same signature.
  if (daily && confirmed.length)
    for (const role of outputRoles) {
      if (
        role === "acknowledger" &&
        (context.monthlyAcknowledgment || context.suppressDailyAcknowledgment)
      )
        continue;
      const snaps = confirmed.map((row) =>
        signatureReceipt(row, role, context.byInspection ?? {}, row.signatureMappingId),
      );
      const first = snaps[0];
      if (!first || snaps.some((s) => !s || s.versionId !== first.versionId))
        continue;
      for (const location of roleRows.filter((l) => l.role === role))
        add(location.label, first, true);
    }
  if (hours && confirmed.length) {
    const entries = confirmed.map(row => `${row.date} · รอบ ${row.tbm?.targetHours?.toLocaleString("en-US")} · ${inspectionReferences(row.tbm).join(" / ")}`);
    for (const header of mapping.monthCells) cells[header] += "     " + entries.join("  |  ");
  }
  if (context.monthlyAcknowledgment) {
    const locations = roleRows.filter(
      (location) => location.role === "acknowledger",
    );
    if (!locations.length) throw Error("ไม่พบช่องรับทราบในต้นฉบับ");
    for (const location of locations)
      add(
        daily ? location.label : columnLabel(columns[0]) + location.row,
        context.monthlyAcknowledgment,
        daily,
      );
  }
  const defectSlots = mapping.defects.flatMap((table) =>
    table.rows.map((row) => ({ row, table })),
  );
  if (defects.length > defectSlots.length)
    throw Error("รายการความผิดปกติเกินจำนวนช่องในต้นฉบับ");
  for (const [index, defect] of defects.entries()) {
    const { row, table } = defectSlots[index];
    cells[columnLabel(table.orderColumn - 1) + row] = String(defect.order);
    cells[columnLabel(table.titleColumn - 1) + row] = defect.title;
    cells[columnLabel(table.noteColumn - 1) + row] = defect.detail;
  }
  return {
    sheet: template.sheetName,
    sourceHash: template.sourceHash,
    cells,
    signatures,
  };
}
