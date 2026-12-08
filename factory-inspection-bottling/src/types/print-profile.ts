import type { Timestamp } from "firebase/firestore";
export type PrintStatus = "Ready" | "Print Setup Required";
export interface SourceStyle {
  font: string;
  size: number;
  bold: boolean;
  italic: boolean;
  fontFamily?: number;
  fontCharset?: number;
  horizontal: string;
  vertical: string;
  wrap: boolean;
  borders: number[];
  fill: string;
  color?: string;
  borderColors?: string[];
  numberFormat?: string;
  raw?: string;
}
export interface SourceLayout {
  format: 1;
  readerVersion?: 2;
  mapping?: DocumentMapping;
  archive?: TemplateArchive;
  features?: string[];
  ignoredPictures?: number;
  pageNumberBoxes?: {
    row: number;
    column: number;
    endRow: number;
    endColumn: number;
  }[];
  shapes?: {
    row: number;
    column: number;
    dx: number;
    dy: number;
    endRow: number;
    endColumn: number;
    endDx: number;
    endDy: number;
    text: string;
    font: string;
    size: number;
    bold: boolean;
  }[];
  formatNotes?: string[];
  sheetName: string;
  sheets: { name: string; hidden: number }[];
  range: string;
  printArea: string;
  rows: { index: number; height: number; hidden: boolean }[];
  columns: {
    index: number;
    width: number;
    excelWidth?: number;
    hidden: boolean;
  }[];
  merges: { r1: number; c1: number; r2: number; c2: number }[];
  cells: {
    address: string;
    text: string;
    formula: string;
    style: number;
    value?: string | number | boolean;
    numberFormat?: string;
  }[];
  styles: SourceStyle[];
  pageSetup: {
    paperSize: number;
    scale: number;
    fitWidth: number;
    fitHeight: number;
    landscape: boolean;
    breaks: number[];
    margins: number[];
    horizontalCentered?: boolean;
    fitToPage?: boolean;
  };
  signatureCandidates: { role: string; address: string }[];
  warnings: string[];
  rawStyles: string;
  offsetX: number;
  offsetY: number;
}
export interface PrintProfile {
  id: string;
  templateVersionId: string;
  sourceHash: string;
  sourceFile: string;
  sheetName: string;
  status: PrintStatus;
  renderer: "robot-ma07" | "source-sheet" | "excel-draft" | "prepared-sheet";
  layoutJson: string;
  createdBy?: string;
  createdAt?: Timestamp;
  updatedBy?: string;
  updatedAt?: Timestamp;
}
export interface DocumentMapping {
  version: 1;
  firstDayColumn: number;
  monthCells: string[];
  itemRows: Record<string, number>;
  signatures: {
    role: "operator" | "reviewer" | "acknowledger";
    row: number;
    summaryCell: string;
    dailyRow?: number;
    pageIndex: number;
  }[];
  defects: {
    pageIndex: number;
    rows: number[];
    orderColumn: number;
    titleColumn: number;
    noteColumn: number;
  }[];
  issues: string[];
}
export interface TemplateArchive {
  templateVersionId?: string;
  format: "xls" | "xlsx";
  sourceHash: string;
  byteLength: number;
  chunkCount: number;
  chunkBytes?: number;
}
export interface TemplateChunk {
  templateVersionId: string;
  sourceHash: string;
  index: number;
  total: number;
  data: string;
}
