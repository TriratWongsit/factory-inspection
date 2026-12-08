import type { Timestamp } from "firebase/firestore";
import type { Inspection, SignatureImage } from "../types";

export type ReviewedDays = Record<string, { id: string; revision: number }>;

export interface MonthlyInspectionIndex {
  id: string;
  machineId: string;
  templateVersionId: string;
  month: string;
  pending?: string[];
  reviewed?: ReviewedDays;
  participants?: string[];
  hasOpenReview?: boolean;
}

export interface MonthlyAcknowledgment extends SignatureImage {
  id: string;
  monthlyId: string;
  machineId: string;
  templateVersionId: string;
  month: string;
  reviewed: ReviewedDays;
  signedBy: string;
  signedName: string;
  signedAt: Timestamp;
  versionId: string;
  signatureVersion: number;
}

export const monthlyId = (templateVersionId: string, month: string) =>
  `${templateVersionId}__${month}`;

export const reviewedDayCount = (index: MonthlyInspectionIndex) =>
  Object.keys(index.reviewed ?? {}).length;

export const receiptId = (index: MonthlyInspectionIndex) =>
  `${index.id}__${reviewedDayCount(index)}`;

export function coversMonthlyReport(
  receipt: MonthlyAcknowledgment,
  rows: Inspection[],
  templateVersionId: string,
  month: string,
) {
  const reviewed = Object.entries(receipt.reviewed);
  return (
    receipt.templateVersionId === templateVersionId &&
    receipt.month === month &&
    reviewed.length === rows.length &&
    rows.every((row) => {
      const covered = receipt.reviewed[row.date];
      return (
        row.templateVersionId === templateVersionId &&
        row.machineId === receipt.machineId &&
        row.inspectionKind !== "reinspection" &&
        ["Reviewed", "Acknowledged", "Completed"].includes(row.status) &&
        covered?.id === row.id &&
        row.revision >= covered.revision
      );
    })
  );
}
