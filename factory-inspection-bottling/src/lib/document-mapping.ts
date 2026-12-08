import type { Inspection, SignatureMapping, TemplateVersion } from "../types";
import type { DocumentMapping, SourceLayout } from "../types/print-profile";
import { cellCoordinates, columnLabel } from "./cell-address";
import { signatureRoles } from "./signature-mapping";

export function printRowBreaks(l: SourceLayout) {
  return [...new Set(l.pageSetup.breaks)]
    .filter((row) => Number.isInteger(row) && row > 0 && row < l.rows.length)
    .sort((a, b) => a - b);
}

export function isSignaturePlacementIssue(issue: string) {
  return (
    /^ช่องลายเซ็น (operator|reviewer|acknowledger) หน้า \d+ ไม่ชัดเจน$/.test(
      issue,
    ) || /^ไม่มีช่อง (operator|reviewer|acknowledger) หน้า \d+$/.test(issue)
  );
}

const blankAssetPattern = /(รหัสทรัพย์สิน)\s*[:：]?\s*(?:[._…–-]{2,})?\s*$/;
export function blankAssetHeader(layout: SourceLayout) {
  const candidates = layout.cells.filter(
    (cell) =>
      cellCoordinates(cell.address).r < 7 && blankAssetPattern.test(cell.text),
  );
  return candidates.length === 1 ? candidates[0] : undefined;
}
export function fillBlankAssetHeader(layout: SourceLayout, machineId: string) {
  const header = blankAssetHeader(layout);
  if (!header || !/^TD-\d+(?:-\d+)*$/i.test(machineId)) return undefined;
  return {
    address: header.address,
    text: header.text.replace(blankAssetPattern, "$1 " + machineId),
  };
}
export function documentMapping(
  l: SourceLayout,
  t: TemplateVersion,
): DocumentMapping {
  const issues: string[] = [],
    cells = new Map(l.cells.map((c) => [c.address, c]));
  const headers: { row: number; col: number }[] = [];
  for (const c of l.cells) {
    if (c.text.trim() !== "1") continue;
    const p = cellCoordinates(c.address);
    if (
      Array.from(
        { length: 31 },
        (_, i) =>
          cells.get(columnLabel(p.c + i) + (p.r + 1))?.text.trim() ===
          String(i + 1),
      ).every(Boolean)
    )
      headers.push({ row: p.r + 1, col: p.c + 1 });
  }
  if (!headers.length || headers.some((h) => h.col !== headers[0].col))
    issues.push(
      "ไม่พบตารางวันที่ 1–31 ที่ต่อเนื่องและใช้คอลัมน์เดียวกันทุกหน้า",
    );
  const monthCells = l.cells
    .filter((c) => /ประจำเดือน/.test(c.text))
    .map((c) => c.address);
  const monthHeaders = new Set(monthCells);
  for (const cell of l.cells) {
    // Some Excel footers store a same-column R1C1 reference as plain text.
    const reference = /^=\+?R\[(-?\d+)\]C$/i.exec(cell.text.trim());
    if (!reference) continue;
    const { r, c } = cellCoordinates(cell.address);
    const target = columnLabel(c) + (r + Number(reference[1]) + 1);
    if (monthHeaders.has(target)) monthCells.push(cell.address);
  }
  if (!monthCells.length) issues.push("ไม่พบช่องเดือน/ปี");
  const breaks = [0, ...printRowBreaks(l)];
  const pageFor = (row: number) =>
    Math.max(0, breaks.filter((b) => b < row).length - 1);
  const signatures: DocumentMapping["signatures"] = [];
  for (const c of l.cells) {
    let role: (typeof signatureRoles)[number] | undefined;
    if (/เจ้าหน้าที่.*ผู้รับผิดชอบ/.test(c.text)) role = "operator";
    else if (/ผู้รับผิดชอบงานส่วน.*รับทราบ/.test(c.text)) role = "acknowledger";
    else if (/ผู้รับผิดชอบงาน.*ผู้ตรวจสอบ/.test(c.text)) role = "reviewer";
    if (role) {
      const row = cellCoordinates(c.address).r + 1;
      signatures.push({
        role,
        row,
        summaryCell: c.address,
        pageIndex: pageFor(row),
      });
    }
  }
  // Daily labels are separate from the three summary signing lines.
  // Acknowledgment is a summary signature only.
  for (const position of signatures) {
    if (position.role === "acknowledger") continue;
    const labels = l.cells.filter((cell) => {
      const p = cellCoordinates(cell.address);
      return (
        pageFor(p.r + 1) === position.pageIndex &&
        p.c < (headers[0]?.col || 1) - 1 &&
        (position.role === "operator"
          ? /^ผู้ป[ฏฎ]ิบัติ$/.test(cell.text.trim())
          : /^ผู้ตรวจสอบ$/.test(cell.text.trim()))
      );
    });
    if (labels.length > 1)
      issues.push(
        `ช่องลายเซ็น ${position.role} หน้า ${position.pageIndex + 1} ไม่ชัดเจน`,
      );
    else
      position.dailyRow = labels[0]
        ? cellCoordinates(labels[0].address).r + 1
        : position.row;
  }
  const verifiedSignatures: DocumentMapping["signatures"] = [];
  for (let page = 0; page < breaks.length; page++)
    for (const role of signatureRoles) {
      const matches = signatures.filter(
        (s) => s.pageIndex === page && s.role === role,
      );
      if (matches.length === 1) verifiedSignatures.push(matches[0]);
      else issues.push(`ช่องลายเซ็น ${role} หน้า ${page + 1} ไม่ชัดเจน`);
    }
  const defects: DocumentMapping["defects"] = [];
  for (const c of l.cells.filter((c) => /รายการความผิดปกติ/.test(c.text))) {
    const row = cellCoordinates(c.address).r + 1;
    const end = l.cells
      .filter(
        (c) =>
          /^หมายเหตุ\s*ระบุเวลา/.test(c.text) &&
          cellCoordinates(c.address).r + 1 > row,
      )
      .map((c) => cellCoordinates(c.address).r + 1)
      .sort((a, b) => a - b)[0];
    if (!end) {
      issues.push(`ไม่พบขอบตารางความผิดปกติหลังแถว ${row}`);
      continue;
    }
    const rows = Array.from(
      { length: Math.max(0, end - row - 2) },
      (_, i) => row + 2 + i,
    ).filter((r) => !cells.get("A" + r)?.text.trim());
    defects.push({
      pageIndex: pageFor(row),
      rows,
      orderColumn: 1,
      titleColumn: 2,
      noteColumn: 3,
    });
  }
  const itemRows = Object.fromEntries(t.items.map((i) => [i.id, i.sourceRow]));
  for (const i of t.items) {
    if (
      cells.get(t.mapping.title + i.sourceRow)?.text.trim() !== i.title.trim()
    )
      issues.push(
        `รายการ ${i.order} ไม่ตรงเซลล์ต้นฉบับ ${t.mapping.title + i.sourceRow}`,
      );
  }
  const text = l.cells.map((c) => c.text).join("\n"),
    asset = text.match(/TD-\d+(?:-\d+)*/i)?.[0]?.toUpperCase();
  if (
    asset !== t.machineId.toUpperCase() &&
    !(!asset && /^TD-\d+(?:-\d+)*$/i.test(t.machineId) && blankAssetHeader(l))
  )
    issues.push("รหัสทรัพย์สินใน Worksheet ไม่ตรง Machine ID");
  const usedFonts = new Set(
    l.cells
      .filter((c) => c.text.trim())
      .map((c) => l.styles[c.style]?.font || "Angsana New"),
  );
  for (const font of usedFonts)
    if (!["Angsana New", "Calibri", "Tahoma"].includes(font))
      issues.push(`ยังไม่มีฟอนต์ ${font} สำหรับ PDF ของแบบฟอร์มนี้`);
  for (const feature of l.features || []) issues.push(feature);
  if (l.shapes?.length)
    issues.push(
      "มี Text Box/วัตถุ XLS ที่ยังแปลงครบทั้ง Excel/PDF ไม่ได้ ต้องตรวจเฉพาะส่วนนี้",
    );
  if (!/^A1:/i.test(l.range))
    issues.push("Print Area ที่ไม่ได้เริ่ม A1 ยังต้องตรวจตำแหน่งเพิ่มเติม");
  for (const c of l.cells.filter((c) => c.text.trim())) {
    const s = l.styles[c.style];
    if (s?.italic)
      issues.push("ต้องจัดเตรียมฟอนต์ตัวเอียงจริงก่อนแปลงแบบฟอร์มนี้");
    if (
      s?.bold &&
      s.font !== "Angsana New" &&
      !(s.font === "Calibri" && l.archive?.format === "xlsx")
    )
      issues.push(`ยังไม่มีฟอนต์ ${s.font} Bold ที่ได้รับอนุญาต`);
  }
  return {
    version: 1,
    firstDayColumn: headers[0]?.col || 0,
    monthCells,
    itemRows,
    signatures: verifiedSignatures,
    defects,
    issues: [...new Set(issues)],
  };
}
export function paperSize(l: SourceLayout): [number, number] {
  const sizes: Record<number, [number, number]> = {
    1: [612, 792],
    5: [612, 1008],
    8: [841.89, 1190.55],
    9: [595.28, 841.89],
    11: [419.53, 595.28],
    13: [515.91, 728.5],
  };
  const size = sizes[l.pageSetup.paperSize];
  if (!size) throw Error(`ยังไม่รองรับขนาดกระดาษรหัส ${l.pageSetup.paperSize}`);
  return l.pageSetup.landscape ? [size[1], size[0]] : size;
}
export function sheetGeometry(
  l: SourceLayout,
  minimumRowHeights?: ReadonlyMap<number, number>,
) {
  const [width, height] = paperSize(l),
    margins = l.pageSetup.margins;
  const left = (margins[0] ?? 0.25) * 72,
    right = (margins[1] ?? 0.25) * 72,
    top = (margins[2] ?? 0.25) * 72,
    bottom = (margins[3] ?? 0.25) * 72;
  const xs = [0];
  for (const c of l.columns) xs.push(xs.at(-1)! + (c.hidden ? 0 : c.width));
  const breaks = printRowBreaks(l);
  const cuts = [0, ...breaks, l.rows.length];
  const tallest = Math.max(
    ...cuts
      .slice(0, -1)
      .map((start, i) =>
        l.rows
          .slice(start, cuts[i + 1])
          .reduce((sum, r) => sum + (r.hidden ? 0 : r.height), 0),
      ),
  );
  let scale =
    Math.floor(
      100 *
        Math.min(
          (l.pageSetup.scale || 100) / 100,
          (width - left - right) / Math.max(1, xs.at(-1)!),
          breaks.length ||
            (l.pageSetup.fitToPage && l.pageSetup.fitHeight === 1)
            ? (height - top - bottom) / Math.max(1, tallest)
            : Infinity,
        ),
    ) / 100;
  // A single-page form can spill only its document footer onto a second page
  // because of printer rounding. Fit that footer with the form, but never
  // compress actual inspection rows or override an explicit page break.
  if (!breaks.length && scale > 0) {
    let y = top;
    const overflow = l.rows.findIndex((row) => {
      y += row.hidden ? 0 : row.height * scale;
      return y > height - bottom + 0.1;
    });
    if (overflow > 0) {
      const trailing = l.cells.filter(
        (cell) =>
          cellCoordinates(cell.address).r >= overflow && cell.text.trim(),
      );
      if (
        trailing.length > 0 &&
        trailing.every((cell) =>
          /^(วันที่มีผลบังคับใช้|OSP-FM-)/i.test(cell.text.trim()),
        )
      ) {
        scale =
          Math.floor(100 * Math.min(scale, (height - top - bottom) / tallest)) /
          100;
      }
    }
  }
  const offsetX =
    left +
    (l.pageSetup.horizontalCentered
      ? Math.max(0, (width - left - right - xs.at(-1)! * scale) / 2)
      : 0);
  const pages: { start: number; end: number; ys: number[] }[] = [];
  let start = 0,
    ys = [top],
    y = top;
  for (let r = 0; r < l.rows.length; r++) {
    const h = l.rows[r].hidden ? 0 : l.rows[r].height * scale;
    if (r > start && (breaks.includes(r) || y + h > height - bottom + 0.1)) {
      pages.push({ start, end: r, ys });
      start = r;
      y = top;
      ys = [y];
    }
    y += h;
    ys.push(y);
  }
  pages.push({ start, end: l.rows.length, ys });
  if (pages.length > 30) throw Error("แบบฟอร์มเกิน 30 หน้าที่ระบบรองรับ");
  if (minimumRowHeights) {
    for (const page of pages) {
      const extra = page.ys
        .slice(1)
        .map((next, index) =>
          Math.max(
            0,
            (minimumRowHeights.get(page.start + index + 1) ?? 0) -
              (next - page.ys[index]),
          ),
        );
      const wanted = extra.reduce((sum, value) => sum + value, 0);
      if (!wanted) continue;
      // Use only space available on the existing page; retain its row breaks.
      const available = Math.max(0, height - bottom - page.ys.at(-1)!);
      const portion = Math.min(1, available / wanted);
      let shift = 0;
      page.ys = page.ys.map((value, index) => {
        shift += (extra[index - 1] ?? 0) * portion;
        return value + shift;
      });
    }
  }
  const box = (address: string) => {
    const p = cellCoordinates(address),
      m = l.merges.find(
        (m) => p.r >= m.r1 && p.r <= m.r2 && p.c >= m.c1 && p.c <= m.c2,
      ),
      pageIndex = pages.findIndex(
        (page) => p.r >= page.start && p.r < page.end,
      ),
      page = pages[pageIndex];
    if (!page) throw Error("เซลล์อยู่นอกหน้าพิมพ์ " + address);
    return {
      pageIndex,
      x: offsetX + xs[p.c] * scale,
      y: page.ys[p.r - page.start],
      width: (xs[(m?.c2 ?? p.c) + 1] - xs[p.c]) * scale,
      height:
        page.ys[Math.min(page.end, (m?.r2 ?? p.r) + 1) - page.start] -
        page.ys[p.r - page.start],
    };
  };
  return { width, height, xs, scale, offsetX, pages, box };
}
export function sourceSignatureMapping(
  t: TemplateVersion,
  l: SourceLayout,
): SignatureMapping {
  const m = l.mapping || documentMapping(l, t);
  if (m.issues.length) throw Error(m.issues.join("\n"));
  const g = sheetGeometry(l),
    col = m.firstDayColumn;
  const pages = g.pages.map((page, pageIndex) => ({
    pageIndex,
    roles: Object.fromEntries(
      signatureRoles.map((role) => {
        const position = m.signatures.find(
          (s) =>
            s.role === role && s.row - 1 >= page.start && s.row - 1 < page.end,
        );
        if (!position) throw Error(`ไม่มีช่อง ${role} หน้า ${pageIndex + 1}`);
        const b = g.box(columnLabel(col - 1) + position.row),
          s = g.box(position.summaryCell);
        return [
          role,
          {
            row: position.row,
            top: b.y,
            height: b.height,
            summary: {
              x: s.x + s.width * 0.62,
              y: s.y + 1,
              width: s.width * 0.36,
              height: Math.max(3, s.height - 2),
            },
          },
        ];
      }),
    ) as SignatureMapping["pages"][number]["roles"],
  }));
  return {
    id: t.id,
    templateVersionId: t.id,
    sourceHash: t.sourceHash,
    sheetName: t.sheetName,
    version: 1,
    pageWidth: g.width,
    pageHeight: g.height,
    firstDayColumn: col,
    firstDayX:
      g.offsetX + (g.xs[col - 1] + (g.xs[col] - g.xs[col - 1]) / 2) * g.scale,
    dailyColumnWidth: (g.xs[col] - g.xs[col - 1]) * g.scale,
    summaryOffsetX: 0,
    summaryWidth: 40,
    padding: 0.5,
    pages,
  };
}
export function filledCells(
  l: SourceLayout,
  t: TemplateVersion,
  rows: Inspection[],
  month: string,
) {
  const map = l.mapping || documentMapping(l, t);
  if (map.issues.length) throw Error(map.issues.join("\n"));
  const updates = new Map<string, string>();
  // A source may be a previously filled month. Clear the mapped defect area
  // before applying this report so old findings cannot survive in blank slots.
  for (const table of map.defects)
    for (const row of table.rows)
      for (const column of [
        table.orderColumn,
        table.titleColumn,
        table.noteColumn,
      ])
        updates.set(columnLabel(column - 1) + row, "");
  for (const a of map.monthCells)
    updates.set(
      a,
      `ประจำเดือน ${month.slice(5)} พ.ศ. ${Number(month.slice(0, 4)) + 543}`,
    );
  const defects = new Map<
    number,
    { order: number; title: string; note: string }[]
  >();
  for (const d of rows) {
    if (d.machineId !== t.machineId || d.templateVersionId !== t.id)
      throw Error("ข้อมูลผลตรวจไม่ตรงเครื่องจักร/Template Version");
    if (["Draft", "Returned"].includes(d.status)) continue;
    for (const item of t.items) {
      const r = d.results.find((r) => r.itemId === item.id);
      if (!r) throw Error("ผลตรวจไม่ครบตามรายการต้นฉบับ");
      if (!r.value) continue;
      updates.set(
        columnLabel(map.firstDayColumn - 1 + Number(d.date.slice(8)) - 1) +
          map.itemRows[item.id],
        r.value,
      );
      if (r.value === "X") {
        const page = sheetGeometry(l).pages.findIndex(
          (p) => item.sourceRow - 1 >= p.start && item.sourceRow - 1 < p.end,
        );
        const list = defects.get(page) || [];
        list.push({
          order: item.order,
          title: item.title,
          note: `${d.date} · ${r.note}`,
        });
        defects.set(page, list);
      }
    }
  }
  for (const [page, list] of defects) {
    const table = map.defects.find((t) => t.pageIndex === page);
    if (!table || list.length > table.rows.length)
      throw Error(
        `ความผิดปกติหน้า ${page + 1} มี ${list.length} รายการ เกิน ${table?.rows.length || 0} ช่องของต้นฉบับ ไม่ได้ตัดข้อมูลหรือเพิ่มชีต`,
      );
    list.forEach((d, i) => {
      const row = table.rows[i];
      updates.set(columnLabel(table.orderColumn - 1) + row, String(d.order));
      updates.set(columnLabel(table.titleColumn - 1) + row, d.title);
      updates.set(columnLabel(table.noteColumn - 1) + row, d.note);
    });
  }
  return updates;
}
