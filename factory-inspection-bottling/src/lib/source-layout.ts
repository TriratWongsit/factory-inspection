import * as XLSX from "xlsx";
import type { SourceLayout, SourceStyle } from "../types/print-profile";
import {
  defaultStyle,
  xlsDrawingIssues,
  xlsxObjectIssue,
} from "./print-profile";
import { isBottlingForm } from "./excel";
const hex = (b: Uint8Array) =>
  Array.from(b, (v) => v.toString(16).padStart(2, "0")).join("");
const clean = <T>(value: T): T => JSON.parse(JSON.stringify(value));
type SourceBook = XLSX.WorkBook & {
  cfb?: { FileIndex: { name: string; content: Uint8Array }[] };
  files?: Record<string, { content: string | Uint8Array }>;
  Styles?: {
    Fonts?: Record<string, unknown>[];
    CellXf?: Record<string, unknown>[];
  };
};
// Supplement SheetJS's public workbook model with printer/style records it does
// not expose. This scans the already-decoded workbook stream, never reads Excel again.
function biffStyles(w: SourceBook, sheetName: string) {
  const stream = w.cfb?.FileIndex.find((f) =>
    /^(Workbook|Book)$/.test(f.name),
  )?.content;
  const styles: SourceStyle[] = [],
    cellStyles: Record<string, number> = {},
    rowHeights: Record<number, number> = {};
  const setup: SourceLayout["pageSetup"] = {
    paperSize: 5,
    scale: 100,
    fitWidth: 1,
    fitHeight: 0,
    landscape: true,
    breaks: [],
    margins: [],
  };
  if (!stream)
    return {
      styles,
      cellStyles,
      setup,
      features: [],
      ignoredPictures: 0,
      shapes: [],
      found: false,
      defaultRowHeight: 15,
      rowHeights,
    };
  const b = Uint8Array.from(stream),
    view = new DataView(b.buffer);
  const fonts: {
    font: string;
    size: number;
    bold: boolean;
    italic: boolean;
    fontFamily?: number;
    fontCharset?: number;
    color?: string;
  }[] = [];
  const palette: Record<number, string> = {
    8: "#000000",
    9: "#ffffff",
    10: "#ff0000",
    11: "#00ff00",
    12: "#0000ff",
    13: "#ffff00",
    14: "#ff00ff",
    15: "#00ffff",
  };
  const features: string[] = [],
    shapes: NonNullable<SourceLayout["shapes"]> = [];
  let lastAnchor:
    | Omit<
        NonNullable<SourceLayout["shapes"]>[number],
        "text" | "font" | "size" | "bold"
      >
    | undefined;
  let textLeft = 0,
    shapeText = "",
    awaitingRuns = false;
  let ignoredPictures = 0;
  let objectType = -1;
  function isStaticPicture(drawingStart: number, drawingEnd: number) {
    // The associated Obj follows the OfficeArtClientData marker. A drawing
    // may carry adjacent Continue records before that marker.
    let obj = drawingEnd;
    while (obj + 4 <= b.length && view.getUint16(obj, true) === 0x003c) {
      obj += 4 + view.getUint16(obj + 2, true);
    }
    if (
      obj - drawingStart < 8 ||
      obj + 42 > b.length ||
      view.getUint16(obj - 6, true) !== 0xf011 ||
      view.getUint32(obj - 4, true) !== 0 ||
      view.getUint16(obj, true) !== 0x005d ||
      view.getUint16(obj + 2, true) !== 38
    )
      return false;
    const at = obj + 4;
    // FtCmo (Picture), FtCf, FtPioGrbit and FtEnd. Additional subrecords
    // or flags for OLE, ActiveX, camera pictures, and links stay unsupported.
    return (
      view.getUint16(at, true) === 0x0015 &&
      view.getUint16(at + 2, true) === 18 &&
      view.getUint16(at + 4, true) === 0x0008 &&
      view.getUint16(at + 22, true) === 0x0007 &&
      view.getUint16(at + 24, true) === 2 &&
      view.getUint16(at + 28, true) === 0x0008 &&
      view.getUint16(at + 30, true) === 2 &&
      (view.getUint16(at + 32, true) & ~0x0101) === 0 &&
      view.getUint32(at + 34, true) === 0
    );
  }
  function escher(bytes: Uint8Array) {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    function walk(start: number, end: number) {
      for (let pos = start; pos + 8 <= end;) {
        const tag = view.getUint16(pos + 2, true),
          n = view.getUint32(pos + 4, true),
          next = pos + 8 + n;
        if (next > end) {
          // BIFF8 splits one drawing across MSODRAWING records at shape
          // boundaries, so an open container continues in the next record.
          // Only an atom cut mid-way is unreadable.
          if ((view.getUint16(pos, true) & 15) === 15) walk(pos + 8, end);
          else features.push(xlsDrawingIssues[0]);
          break;
        }
        if (tag === 0xf010 && n >= 18) {
          const u = (i: number) => view.getUint16(pos + 8 + i * 2, true);
          lastAnchor = {
            column: u(1),
            dx: u(2) / 1024,
            row: u(3),
            dy: u(4) / 256,
            endColumn: u(5),
            endDx: u(6) / 1024,
            endRow: u(7),
            endDy: u(8) / 256,
          };
        } else if ((view.getUint16(pos, true) & 15) === 15) walk(pos + 8, next);
        pos = next;
      }
    }
    walk(0, bytes.length);
  }
  const standardPalette = [
    "000000",
    "FFFFFF",
    "FF0000",
    "00FF00",
    "0000FF",
    "FFFF00",
    "FF00FF",
    "00FFFF",
    "800000",
    "008000",
    "000080",
    "808000",
    "800080",
    "008080",
    "C0C0C0",
    "808080",
    "9999FF",
    "993366",
    "FFFFCC",
    "CCFFFF",
    "660066",
    "FF8080",
    "0066CC",
    "CCCCFF",
    "000080",
    "FF00FF",
    "FFFF00",
    "00FFFF",
    "800080",
    "800000",
    "008080",
    "0000FF",
    "00CCFF",
    "CCFFFF",
    "CCFFCC",
    "FFFF99",
    "99CCFF",
    "FF99CC",
    "CC99FF",
    "FFCC99",
    "3366FF",
    "33CCCC",
    "99CC00",
    "FFCC00",
    "FF9900",
    "FF6600",
    "666699",
    "969696",
    "003366",
    "339966",
    "003300",
    "333300",
    "993300",
    "993366",
    "333399",
    "333333",
  ];
  standardPalette.forEach((color, index) => (palette[index + 8] = "#" + color));
  let defaultRowHeight = 15;
  let sheetIndex = -1,
    selectedOffset = -1,
    selected = false;
  for (let p = 0; p + 4 <= b.length;) {
    const id = view.getUint16(p, true),
      len = view.getUint16(p + 2, true),
      start = p + 4;
    if (start + len > b.length) break;
    const v = new DataView(b.buffer, start, len),
      u16 = (n: number) => v.getUint16(n, true);
    if (id === 0x85 && len >= 8) {
      sheetIndex++;
      if (w.SheetNames[sheetIndex] === sheetName)
        selectedOffset = v.getUint32(0, true);
    }
    if (id === 0x92 && len >= 2)
      for (let i = 0; i < u16(0) && 2 + i * 4 + 4 <= len; i++)
        palette[i + 8] =
          "#" + hex(b.subarray(start + 2 + i * 4, start + 5 + i * 4));
    if (id === 0x31 && len >= 16) {
      const count = b[start + 14],
        wide = b[start + 15] & 1;
      let name = "";
      for (let i = 0; i < count && 16 + i * (wide ? 2 : 1) < len; i++)
        name += String.fromCharCode(wide ? u16(16 + i * 2) : b[start + 16 + i]);
      if (fonts.length === 4) fonts.push(fonts[0]);
      fonts.push({
        font: name,
        size: u16(0) / 20,
        color: palette[u16(4)] || "#000000",
        bold: u16(6) >= 700,
        italic: Boolean(u16(2) & 2),
        fontFamily: b[start + 11],
        fontCharset: b[start + 12],
      });
    }
    if (id === 0xe0 && len >= 20) {
      const align = b[start + 6],
        border = v.getUint32(10, true);
      styles.push({
        ...defaultStyle(),
        ...(fonts[u16(0)] || {}),
        horizontal: [
          "left",
          "left",
          "center",
          "right",
          "fill",
          "justify",
          "center",
          "distributed",
        ][align & 7],
        vertical:
          ["top", "center", "bottom", "justify", "distributed"][
            (align >> 4) & 7
          ] || "center",
        wrap: Boolean(align & 8),
        borders: [
          border & 15,
          (border >> 4) & 15,
          (border >> 8) & 15,
          (border >> 12) & 15,
        ],
        raw: hex(b.subarray(start, start + len)),
      });
    }
    if (p === selectedOffset) selected = true;
    if (selected) {
      if (id === 0x83 && len >= 2) setup.horizontalCentered = Boolean(u16(0));
      if (id === 0x81 && len >= 2) setup.fitToPage = Boolean(u16(0) & 0x100);
      if (id === 0xec) {
        if (isStaticPicture(start, start + len)) ignoredPictures++;
        else escher(b.subarray(start, start + len));
      }
      // Obj/ftCmo: 0x19 is a cell comment (Note), which Excel does not print.
      if (id === 0x5d && len >= 6 && u16(0) === 0x15) objectType = u16(4);
      if (id === 0x1b6 && len >= 14) {
        textLeft = u16(10);
        shapeText = "";
        awaitingRuns = false;
      }
      if (id === 0x3c && textLeft > 0 && len > 1) {
        const wide = b[start] & 1,
          n = Math.min(textLeft, Math.floor((len - 1) / (wide ? 2 : 1)));
        for (let i = 0; i < n; i++)
          shapeText += String.fromCharCode(
            wide ? u16(1 + i * 2) : b[start + 1 + i],
          );
        textLeft -= n;
        if (!textLeft) awaitingRuns = true;
      } else if (id === 0x3c && awaitingRuns && lastAnchor && objectType === 0x19) {
        awaitingRuns = false;
        lastAnchor = undefined;
      } else if (id === 0x3c && awaitingRuns && lastAnchor) {
        const font = fonts[len >= 4 ? u16(2) : 0] || fonts[0];
        shapes.push({
          ...lastAnchor,
          text: shapeText,
          font: font?.font || "Calibri",
          size: font?.size || 10,
          bold: font?.bold || false,
        });
        awaitingRuns = false;
        lastAnchor = undefined;
      }
      if ([0x1b0, 0x1b1].includes(id))
        features.push(
          "มี Conditional Formatting ในชีต ต้องตรวจการแปลงเพิ่มเติม",
        );
      if (id === 0x225 && len >= 4) defaultRowHeight = u16(2) / 20;
      if (id === 0x208 && len >= 8) rowHeights[u16(0)] = (u16(6) & 0x7fff) / 20;
      if (id === 0xa1 && len >= 12)
        Object.assign(setup, {
          paperSize: u16(0),
          scale: u16(2),
          fitWidth: u16(6),
          fitHeight: u16(8),
          landscape: !(u16(10) & 2),
        });
      if (id >= 0x26 && id <= 0x29 && len === 8)
        setup.margins[id - 0x26] = v.getFloat64(0, true);
      if (id === 0x1b && len >= 2)
        for (let i = 0; i < u16(0) && 2 + i * 6 + 2 <= len; i++)
          setup.breaks.push(u16(2 + i * 6));
      if (
        [0xfd, 0x203, 0x27e, 0x201, 0x6, 0x205, 0x204].includes(id) &&
        len >= 6
      )
        cellStyles[XLSX.utils.encode_cell({ r: u16(0), c: u16(2) })] = u16(4);
      if ([0xbd, 0xbe].includes(id) && len >= 6) {
        const first = u16(2),
          last = u16(len - 2),
          step = id === 0xbd ? 6 : 2;
        for (let c = first; c <= last && 4 + (c - first) * step + 2 <= len; c++)
          cellStyles[XLSX.utils.encode_cell({ r: u16(0), c })] = u16(
            4 + (c - first) * step,
          );
      }
      if (id === 0xa) {
        if (lastAnchor) features.push(xlsDrawingIssues[1]);
        selected = false;
      }
    }
    p = start + len;
  }
  for (const style of styles) {
    if (!style.raw) continue;
    const bytes = Uint8Array.from(
        style.raw.match(/../g)!.map((n) => parseInt(n, 16)),
      ),
      v = new DataView(bytes.buffer);
    if (bytes.length >= 20 && v.getUint32(14, true) >>> 26)
      style.fill = palette[v.getUint16(18, true) & 127] || "";
  }
  return {
    styles,
    cellStyles,
    setup,
    features: [...new Set(features)],
    ignoredPictures,
    shapes,
    found: true,
    defaultRowHeight,
    rowHeights,
  };
}
const xmlText = (v: string | Uint8Array | undefined) =>
  v === undefined
    ? ""
    : typeof v === "string"
      ? v
      : new TextDecoder().decode(v);
const attrs = (xml: string) =>
  Object.fromEntries(
    [...xml.matchAll(/([\w:]+)="([^"]*)"/g)].map((m) => [m[1], m[2]]),
  );
function openXmlStyles(w: SourceBook, sheetName: string) {
  const raw = xmlText(w.files?.["xl/styles.xml"]?.content);
  const index = w.SheetNames.indexOf(sheetName) + 1;
  const elements = (xml: string, tag: string) =>
    [
      ...xml.matchAll(
        new RegExp(`<${tag}\\b[^>]*?(?:/>|>[\\s\\S]*?</${tag}>)`, "g"),
      ),
    ].map((m) => m[0]);
  // Sheet order and physical filenames can differ after sheets are deleted or
  // reordered. Follow the workbook relationship instead of guessing sheetN.xml.
  const workbook = xmlText(w.files?.["xl/workbook.xml"]?.content);
  const sheet = elements(workbook, "sheet")[index - 1];
  const relationshipId = attrs(sheet || "")["r:id"];
  const relations = xmlText(w.files?.["xl/_rels/workbook.xml.rels"]?.content);
  const relation = elements(relations, "Relationship")
    .map(attrs)
    .find((r) => r.Id === relationshipId);
  const target = relation?.Target;
  const sheetPath = target
    ? target.startsWith("/")
      ? target.slice(1)
      : `xl/${target.replace(/^\.\//, "")}`
    : `xl/worksheets/sheet${index}.xml`;
  const xml = xmlText(w.files?.[sheetPath]?.content);
  const cellStyles: Record<string, number> = {};
  const block = (tag: string) =>
    raw.match(new RegExp(`<${tag}[^>]*>([\\s\\S]*?)</${tag}>`))?.[1] || "";
  const fonts = elements(block("fonts"), "font").map((m) => ({
    font: attrs(m.match(/<name[^>]*>/)?.[0] || "").val || "",
    size: Number(attrs(m.match(/<sz[^>]*>/)?.[0] || "").val) || 12,
    bold: /<b(?:\s|\/>|>)/.test(m) && !/<b\b[^>]*val="0"/.test(m),
    italic: /<i(?:\s|\/>|>)/.test(m) && !/<i\b[^>]*val="0"/.test(m),
    ...(attrs(m.match(/<color\b[^>]*>/)?.[0] || "").rgb
      ? {
          color:
            "#" + attrs(m.match(/<color\b[^>]*>/)?.[0] || "").rgb.slice(-6),
        }
      : {}),
  }));
  const borders = elements(block("borders"), "border").map((m) =>
    ["left", "right", "top", "bottom"].map((edge) =>
      /style="/.test(m.match(new RegExp(`<${edge}[^>]*>`))?.[0] || "") ? 1 : 0,
    ),
  );
  const fills = elements(block("fills"), "fill").map((m) => {
    const a = attrs(m.match(/<fgColor[^>]*>/)?.[0] || "");
    return a.rgb ? "#" + a.rgb.slice(-6) : "";
  });
  const styles = elements(block("cellXfs"), "xf").map((m) => {
    const a = attrs(m.split(">")[0]),
      alignment = attrs(m.match(/<alignment[^>]*>/)?.[0] || "");
    return {
      ...defaultStyle(),
      ...(fonts[Number(a.fontId)] || {}),
      borders: borders[Number(a.borderId)] || [0, 0, 0, 0],
      fill: fills[Number(a.fillId)] || "",
      horizontal: alignment.horizontal || "left",
      vertical: alignment.vertical || "center",
      wrap: alignment.wrapText === "1",
    };
  });
  for (const m of xml.matchAll(/<c\b[^>]*>/g)) {
    const a = attrs(m[0]);
    if (a.r) cellStyles[a.r] = Number(a.s) || 0;
  }
  const setup = attrs(xml.match(/<pageSetup[^>]*>/)?.[0] || "");
  const drawingId = attrs(xml.match(/<drawing\b[^>]*>/)?.[0] || "")["r:id"];
  const drawingRelations = xmlText(
    w.files?.[sheetPath.replace(/([^/]+)$/, "_rels/$1.rels")]?.content,
  );
  const drawingTarget = elements(drawingRelations, "Relationship")
    .map(attrs)
    .find((r) => r.Id === drawingId && r.Type?.endsWith("/drawing"))?.Target;
  const drawingPath = drawingTarget?.startsWith("/")
    ? drawingTarget.slice(1)
    : drawingTarget?.replace(/^\.\.\//, "xl/");
  const drawing = drawingPath ? xmlText(w.files?.[drawingPath]?.content) : "";
  return { styles, cellStyles, raw, setup, xml, drawing };
}

function xlsxPageNumbers(xml: string, lastRow: number, lastColumn: number) {
  if (!xml || /<(?:\w+:)?(?:oneCellAnchor|absoluteAnchor)\b/.test(xml)) return;
  const anchors = [
    ...xml.matchAll(
      /<xdr:twoCellAnchor\b[^>]*>([\s\S]*?)<\/xdr:twoCellAnchor>/g,
    ),
  ];
  if (!anchors.length) return;
  const boxes: NonNullable<SourceLayout["pageNumberBoxes"]> = [];
  for (const [, anchor] of anchors) {
    const from = anchor.match(/<xdr:from>([\s\S]*?)<\/xdr:from>/)?.[1] ?? "";
    const to = anchor.match(/<xdr:to>([\s\S]*?)<\/xdr:to>/)?.[1] ?? "";
    const position = (part: string, tag: string) =>
      Number(part.match(new RegExp(`<xdr:${tag}>(\\d+)</xdr:${tag}>`))?.[1]);
    const row = position(from, "row"),
      column = position(from, "col");
    const endRow = position(to, "row"),
      endColumn = position(to, "col");
    if (![row, column, endRow, endColumn].every(Number.isInteger)) return;
    if (row > lastRow || column > lastColumn) continue;
    if (
      row === endRow &&
      position(from, "rowOff") === position(to, "rowOff") &&
      /<a:ext\b[^>]*\bcy="0"/.test(anchor)
    )
      continue;
    const label = [...anchor.matchAll(/<a:t>([^<]*)<\/a:t>/g)]
      .map((m) => m[1])
      .join("")
      .trim();
    if (
      !/<xdr:cNvSpPr\b[^>]*\btxBox="1"/.test(anchor) ||
      /<xdr:(?:pic|graphicFrame|grpSp|cxnSp)\b/.test(anchor) ||
      !/^\d+\s*\/\s*\d+$/.test(label)
    )
      return;
    boxes.push({ row, column, endRow, endColumn });
  }
  return boxes;
}
export function captureLayout(
  w: XLSX.WorkBook,
  sheetName: string,
): SourceLayout {
  const sheet = w.Sheets[sheetName];
  if (!sheet) throw Error("ไม่พบชีตต้นฉบับ");
  const range = sheet["!ref"] || "A1:A1",
    bounds = XLSX.utils.decode_range(range);
  const originalBounds = { r: bounds.e.r, c: bounds.e.c };
  bounds.e.r = Math.min(1000, bounds.e.r);
  bounds.e.c = Math.min(100, bounds.e.c);
  const source = w as SourceBook,
    biff = biffStyles(source, sheetName);
  const openXml = !biff.found ? openXmlStyles(source, sheetName) : null;
  if (openXml?.styles.length) {
    biff.styles = openXml.styles;
    Object.assign(biff.cellStyles, openXml.cellStyles);
    Object.assign(biff.setup, {
      paperSize: Number(openXml.setup.paperSize) || 5,
      landscape: openXml.setup.orientation !== "portrait",
      scale: Number(openXml.setup.scale) || 100,
      fitWidth: Number(openXml.setup.fitToWidth) || 1,
      fitHeight: Number(openXml.setup.fitToHeight) || 0,
    });
    const margins = attrs(openXml.xml.match(/<pageMargins[^>]*>/)?.[0] || "");
    biff.setup.margins = [
      Number(margins.left || 0),
      Number(margins.right || 0),
      Number(margins.top || 0),
      Number(margins.bottom || 0),
    ];
    biff.setup.horizontalCentered =
      /<printOptions[^>]*horizontalCentered="1"/.test(openXml.xml);
    biff.setup.fitToPage = /<pageSetUpPr[^>]*fitToPage="1"/.test(openXml.xml);
    if (/<drawing|<conditionalFormatting|<oleObject|<control/.test(openXml.xml))
      biff.features = [xlsxObjectIssue];
    biff.setup.breaks = [
      ...(
        openXml.xml.match(/<rowBreaks\b[^>]*>([\s\S]*?)<\/rowBreaks>/)?.[1] ??
        ""
      ).matchAll(/<brk\b[^>]*id="(\d+)"[^>]*>/g),
    ].map((m) => Number(m[1]));
  }
  const named = w.Workbook?.Names?.find(
    (n) =>
      /Print_Area$/i.test(n.Name) &&
      (n.Sheet === w.SheetNames.indexOf(sheetName) ||
        n.Ref.includes(sheetName)),
  );
  const printArea = named?.Ref || "";
  let selectedRange = printArea.replace(/^.*!/, "").replaceAll("$", "");
  if (!/^[A-Z]+[1-9][0-9]*:[A-Z]+[1-9][0-9]*$/.test(selectedRange)) {
    const content = Object.entries(sheet).filter(
      ([a, c]) => !a.startsWith("!") && String(c.v ?? "").trim(),
    );
    const endRow = Math.max(
      0,
      ...content.map(([a]) => XLSX.utils.decode_cell(a).r),
    );
    const endCol = Math.max(
      0,
      ...content.map(([a]) => XLSX.utils.decode_cell(a).c),
      ...(sheet["!merges"] || [])
        .filter((m) => m.s.r <= endRow)
        .map((m) => m.e.c),
    );
    selectedRange = XLSX.utils.encode_range({
      s: { r: 0, c: 0 },
      e: { r: endRow, c: endCol },
    });
  }
  const printBounds = XLSX.utils.decode_range(selectedRange);
  bounds.e.r = Math.min(1000, printBounds.e.r);
  bounds.e.c = Math.min(100, printBounds.e.c);
  // XLS text boxes that only print "n/m" are page numbers, like the XLSX ones.
  const biffShapes = (biff.shapes || []).filter((s) => s.row <= bounds.e.r && s.column <= bounds.e.c);
  const biffPageNumbers =
    biff.found && biffShapes.length && biffShapes.every((s) => /^\d+\s*\/\s*\d+$/.test(s.text.trim()))
      ? biffShapes.map(({ row, column, endRow, endColumn }) => ({ row, column, endRow, endColumn }))
      : undefined;
  if (biffPageNumbers) biff.shapes = [];
  const pageNumberBoxes =
    biffPageNumbers ??
    (openXml &&
    /<drawing\b/.test(openXml.xml) &&
    !/<conditionalFormatting\b|<oleObjects?\b|<controls?\b/.test(openXml.xml)
      ? xlsxPageNumbers(openXml.drawing, bounds.e.r, bounds.e.c)
      : undefined);
  if (pageNumberBoxes && !biffPageNumbers) biff.features = [];
  const isWithinBounds = (address: string) => {
    const { r, c } = XLSX.utils.decode_cell(address);
    return r <= bounds.e.r && c <= bounds.e.c;
  };
  const cells = Object.entries(sheet)
    .filter(([a]) => !a.startsWith("!") && isWithinBounds(a))
    .map(([address, c]) => ({
      address,
      text: String(c.w ?? c.v ?? ""),
      formula: c.f || "",
      style: biff.cellStyles[address] ?? 0,
      ...(typeof c.v === "string" ||
      typeof c.v === "number" ||
      typeof c.v === "boolean"
        ? { value: c.v }
        : {}),
      numberFormat: c.z || "General",
    }));
  for (const [address, style] of Object.entries(biff.cellStyles))
    if (!sheet[address] && isWithinBounds(address))
      cells.push({
        address,
        text: "",
        formula: "",
        style,
        numberFormat: "General",
      });
  const warnings = [
    "ฉบับรอตรวจ: ต้องเทียบการแบ่งหน้า ฟอนต์ และตำแหน่งข้อมูล/ลายเซ็นก่อนใช้งานจริง",
  ];
  if (originalBounds.r > 1000 || originalBounds.c > 100)
    warnings.push(
      "Preview แสดงเฉพาะ 1,001 แถว / 101 คอลัมน์แรก ต้องตรวจขอบเขตพิมพ์เพิ่มเติม เซลล์ต้นฉบับที่อ่านได้ยังอยู่ในข้อมูลรูปแบบ",
    );
  if (!biff.setup.breaks.length) {
    const company = String(sheet.A1?.v || "").trim();
    const repeats = cells
      .filter(
        (c) =>
          company &&
          c.text.trim() === company &&
          XLSX.utils.decode_cell(c.address).c === 0 &&
          XLSX.utils.decode_cell(c.address).r > 8,
      )
      .map((c) => XLSX.utils.decode_cell(c.address).r);
    if (repeats.length) {
      biff.setup.breaks = repeats;
      warnings.push(
        "เสนอจุดแบ่งหน้าจากหัวบริษัทที่ซ้ำ ต้องตรวจเทียบต้นฉบับก่อนพิมพ์จริง",
      );
    }
  }
  if (!printArea)
    warnings.push(
      "ไม่พบ Print Area ที่โปรแกรมอ่านได้ ใช้ขอบเขตเซลล์เป็นฉบับรอตรวจ",
    );
  if (!biff.found && !openXml?.styles.length)
    warnings.push(
      "Page Setup/Style ของไฟล์นี้อาจอ่านไม่ครบ ต้องตรวจต้นฉบับเพิ่ม",
    );

  return clean({
    format: 1,
    readerVersion: 2,
    sheetName,
    sheets: w.SheetNames.map((name, i) => ({
      name,
      hidden: w.Workbook?.Sheets?.[i]?.Hidden || 0,
    })),
    range: selectedRange,
    printArea: printArea || selectedRange,
    features: biff.features || [],
    ...(pageNumberBoxes?.length ? { pageNumberBoxes } : {}),
    ...(biff.ignoredPictures ? { ignoredPictures: biff.ignoredPictures } : {}),
    shapes: biff.shapes || [],
    formatNotes: biff.found
      ? [
          "แปลงโครงสร้างเซลล์/รูปแบบ BIFF XLS เป็น XLSX ในเครื่อง ไม่รัน Macro; วัตถุที่อ่านไม่ได้จะแจ้งเฉพาะชีต",
        ]
      : [],
    rows: Array.from({ length: bounds.e.r + 1 }, (_, index) => ({
      index,
      height:
        biff.rowHeights[index] ||
        sheet["!rows"]?.[index]?.hpt ||
        biff.defaultRowHeight,
      hidden: Boolean(sheet["!rows"]?.[index]?.hidden),
    })),
    columns: Array.from({ length: bounds.e.c + 1 }, (_, index) => ({
      index,
      width: (sheet["!cols"]?.[index]?.wpx || 64) * 0.75,
      excelWidth:
        sheet["!cols"]?.[index]?.width ||
        (sheet["!cols"]?.[index]?.wpx || 64) / 7,
      hidden: Boolean(sheet["!cols"]?.[index]?.hidden),
    })),
    merges: (sheet["!merges"] || [])
      .filter((m) => m.s.r <= bounds.e.r && m.s.c <= bounds.e.c)
      .map((m) => ({
        r1: m.s.r,
        c1: m.s.c,
        r2: m.e.r,
        c2: m.e.c,
      })),
    cells,
    styles: biff.styles.length ? biff.styles : [defaultStyle()],
    pageSetup: biff.setup,
    signatureCandidates: cells
      .filter((c) => /เจ้าหน้าที่|ผู้ตรวจสอบ|รับทราบ/.test(c.text))
      .map((c) => ({
        role: /รับทราบ/.test(c.text)
          ? "acknowledger"
          : /ผู้ตรวจสอบ/.test(c.text)
            ? "reviewer"
            : "operator",
        address: c.address,
      })),
    warnings: warnings.filter(
      (w) => !w.includes("1,001 แถว") && !w.includes("Print Area"),
    ),
    rawStyles: isBottlingForm(sheet) ? "" : openXml?.raw || "",
    offsetX: 12,
    offsetY: 30,
  });
}
