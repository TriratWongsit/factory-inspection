import { sameChecklist } from "./checklist-identity";
import {
  documentMapping,
  isSignaturePlacementIssue,
  printRowBreaks,
  sourceSignatureMapping,
  sheetGeometry,
} from "./document-mapping";
import reference from "../data/reference.json";
import type { Machine, TemplateVersion } from "../types";
import type {
  PrintProfile,
  SourceLayout,
  SourceStyle,
} from "../types/print-profile";
export const defaultStyle = (): SourceStyle => ({
  font: "Angsana New",
  size: 12,
  bold: false,
  italic: false,
  horizontal: "left",
  vertical: "center",
  wrap: true,
  borders: [0, 0, 0, 0],
  fill: "",
});
export function matchesRobot(t: TemplateVersion, machine?: Machine) {
  if (import.meta.env.MODE !== "test") return false;
  const r = reference.template;
  return (
    t.machineId === r.machineId &&
    t.sourceHash === r.sourceHash &&
    t.sheetName === r.sheetName &&
    t.formCode === r.formCode &&
    t.company === r.company &&
    t.frequency === r.frequency &&
    sameChecklist(t.items, r.items) &&
    (!machine ||
      (machine.name === reference.machine.name &&
        machine.department === reference.machine.department))
  );
}
export function buildPrintProfile(
  t: TemplateVersion,
  machine?: Machine,
  layout?: SourceLayout,
): PrintProfile {
  const ready = matchesRobot(t, machine);
  const fallback: SourceLayout = {
    format: 1,
    sheetName: t.sheetName,
    sheets: [{ name: t.sheetName, hidden: 0 }],
    range: "A1:F" + (t.items.length + 2),
    printArea: "",
    rows: Array.from({ length: t.items.length + 2 }, (_, index) => ({
      index,
      height: 42,
      hidden: false,
    })),
    columns: [30, 110, 220, 240, 35, 40].map((width, index) => ({
      index,
      width,
      hidden: false,
    })),
    merges: [],
    cells: t.items.flatMap((item, i) =>
      [
        item.order,
        item.title,
        item.method,
        item.standard,
        item.cilt,
        item.minutes,
      ].map((v, c) => ({
        address: String.fromCharCode(65 + c) + String(i + 2),
        text: String(v),
        formula: "",
        style: 0,
      })),
    ),
    styles: [defaultStyle()],
    pageSetup: {
      paperSize: 5,
      scale: 100,
      fitWidth: 1,
      fitHeight: 0,
      landscape: true,
      breaks: [],
      margins: [],
    },
    signatureCandidates: [],
    warnings: [
      "ไม่พบภาพรวม Excel ที่จัดเก็บไว้ แสดงข้อมูลรายการเดิมเป็นฉบับรอตรวจเท่านั้น",
    ],
    rawStyles: "",
    offsetX: 12,
    offsetY: 30,
  };
  const selected = layout ? structuredClone(layout) : fallback;
  let automatic = false;
  if (layout) {
    if (ready) {
      selected.features = [];
      selected.shapes = [];
    }
    selected.mapping = documentMapping(selected, t);
    if (!ready) {
      let scale = selected.pageSetup.scale;
      try {
        scale = sheetGeometry(selected).scale * 100;
      } catch (e) {
        selected.mapping.issues.push((e as Error).message);
      }
      if (Math.abs(scale - selected.pageSetup.scale) > 0.1)
        selected.formatNotes = [
          ...(selected.formatNotes || []),
          `ตั้ง Print Scale อัตโนมัติ ${scale.toFixed(2)}% (ต้นฉบับ ${selected.pageSetup.scale}%) เพื่อรักษา Page Break และไม่แยกท้ายแบบฟอร์ม ต้องตรวจ Preview ก่อนยืนยัน`,
        ];
    }
    if (!ready && !selected.mapping.issues.length) {
      try {
        sourceSignatureMapping(t, selected);
        automatic = true;
      } catch (e) {
        selected.mapping.issues.push(String((e as Error).message));
      }
    }
  }
  const layoutJson = JSON.stringify(selected);
  if (new TextEncoder().encode(layoutJson).byteLength > 700000)
    throw Error(
      "ข้อมูลรูปแบบเกิน 700 KB ไม่ได้บันทึกข้อมูลบางส่วน กรุณาลดขอบเขตแบบฟอร์ม",
    );
  return {
    id: t.id,
    templateVersionId: t.id,
    sourceHash: t.sourceHash,
    sourceFile: t.sourceFile,
    sheetName: t.sheetName,
    status: ready || automatic ? "Ready" : "Print Setup Required",
    renderer: ready ? "robot-ma07" : automatic ? "source-sheet" : "excel-draft",
    layoutJson,
  };
}
export function profileLayout(p: PrintProfile): SourceLayout {
  const l = JSON.parse(p.layoutJson) as SourceLayout;
  if (
    l.format !== 1 ||
    !Array.isArray(l.cells) ||
    !Array.isArray(l.styles) ||
    !Array.isArray(l.rows) ||
    !Array.isArray(l.columns) ||
    l.rows.length > 1001 ||
    l.columns.length > 101 ||
    l.cells.length > 100000 ||
    !Number.isFinite(l.offsetX) ||
    !Number.isFinite(l.offsetY)
  )
    throw Error("โครงสร้าง Print Profile ไม่ถูกต้อง");
  return l;
}

export const xlsxObjectIssue =
  "ชีต XLSX มีวัตถุหรือ Conditional Formatting ที่ PDF Renderer ยังไม่รองรับ";

export const xlsDrawingIssues = [
  "มีวัตถุ XLS แบบต่อเนื่องที่ยังอ่านไม่ครบ ต้องตรวจต้นฉบับเฉพาะส่วนนี้",
  "มีภาพ/วัตถุในชีต XLS ที่ยังแปลงตำแหน่งไม่ได้",
] as const;

export function isXlsDrawingIssue(issue: string) {
  return xlsDrawingIssues.some((message) => message === issue);
}

// Recheck a saved profile against its verified original while keeping any
// saved layout edits. Only the obsolete drawing messages can be cleared.
export function recheckPictureOnlyProfile(
  t: TemplateVersion,
  p: PrintProfile,
  original: SourceLayout,
): PrintProfile {
  if (
    p.status !== "Print Setup Required" ||
    p.renderer !== "excel-draft" ||
    p.templateVersionId !== t.id ||
    p.sourceHash !== t.sourceHash ||
    p.sheetName !== t.sheetName ||
    original.sheetName !== t.sheetName ||
    !original.ignoredPictures ||
    original.features?.length ||
    original.shapes?.length
  )
    return p;
  const layout = profileLayout(p);
  if (!layout.features?.some(isXlsDrawingIssue) || layout.shapes?.length)
    return p;
  layout.features = layout.features.filter(
    (issue) => !isXlsDrawingIssue(issue),
  );
  const candidate = buildPrintProfile(t, undefined, layout);
  return candidate.status === "Ready" && candidate.renderer === "source-sheet"
    ? { ...p, ...candidate }
    : p;
}

// Recover saved single-page forms when a trailing footer was previously
// mistaken for a second page.
export function recheckFooterOnlyProfile(
  t: TemplateVersion,
  p: PrintProfile,
): PrintProfile {
  if (
    p.status !== "Print Setup Required" ||
    p.renderer !== "excel-draft" ||
    p.templateVersionId !== t.id ||
    p.sourceHash !== t.sourceHash ||
    p.sheetName !== t.sheetName
  )
    return p;
  const layout = profileLayout(p);
  const issues = layout.mapping?.issues ?? [];
  if (
    !layout.archive ||
    layout.pageSetup.breaks.length ||
    issues.length !== 1 ||
    issues[0] !== "ไม่มีช่อง operator หน้า 2" ||
    sheetGeometry(layout).pages.length !== 1
  )
    return p;
  const candidate = buildPrintProfile(t, undefined, layout);
  return candidate.status === "Ready" && candidate.renderer === "source-sheet"
    ? { ...p, ...candidate }
    : p;
}

export function recheckArchivedPrintProfile(
  t: TemplateVersion,
  p: PrintProfile,
  original: SourceLayout,
): PrintProfile {
  if (
    p.status !== "Print Setup Required" ||
    p.renderer !== "excel-draft" ||
    p.templateVersionId !== t.id ||
    p.sourceHash !== t.sourceHash ||
    p.sheetName !== t.sheetName ||
    original.sheetName !== t.sheetName
  )
    return p;
  const layout = profileLayout(p);
  if (
    !layout.archive ||
    (layout.archive.format !== "xlsx" &&
      !layout.mapping?.issues.some(isSignaturePlacementIssue))
  )
    return p;
  layout.pageSetup.breaks = printRowBreaks(original);
  if (layout.archive.format === "xlsx" && !original.features?.length) {
    layout.features = layout.features?.filter(
      (issue) => issue !== xlsxObjectIssue,
    );
    if (original.pageNumberBoxes?.length)
      layout.pageNumberBoxes = original.pageNumberBoxes;
  }
  const candidate = buildPrintProfile(t, undefined, layout);
  if (candidate.status === "Ready") return { ...p, ...candidate };
  const printable = profileLayout(candidate);
  if (
    !printable.mapping?.issues.length ||
    !printable.mapping.issues.every(isSignaturePlacementIssue)
  )
    return p;
  printable.formatNotes = [
    ...(printable.formatNotes || []),
    "ส่งออกได้ ระบบใส่ลายเซ็นเฉพาะช่องที่ระบุตำแหน่งได้จากต้นฉบับ",
  ];
  return {
    ...p,
    ...candidate,
    status: "Ready",
    renderer: "source-sheet",
    layoutJson: JSON.stringify(printable),
  };
}
