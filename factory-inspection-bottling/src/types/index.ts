import type { FormAudience } from "../lib/form-audience";
import type { Timestamp } from "firebase/firestore";
export type Role = "operator" | "reviewer" | "acknowledger";
export type AccountRole = Role | "technician";
export type SignatureImage = {
  signatureImage: string;
  width: number;
  height: number;
};
export type SignatureVersion = SignatureImage & {
  id: string;
  userId: string;
  role: Role;
  displayName: string;
  signatureVersion: number;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
};
export type SignatureDefault = {
  userId: string;
  role: Role;
  displayName: string;
  signatureVersion: number;
  versionId: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
};
export type SignatureSnapshot = SignatureImage & {
  id: string;
  inspectionId: string;
  userId: string;
  role: Role;
  displayName: string;
  signatureVersion: number;
  versionId: string;
  mappingId: string;
  revision: number;
  signedAt?: Timestamp;
};
export type SignatureRect = {
  x: number;
  y: number;
  width: number;
  height: number;
};
export type SignatureMapping = {
  id: string;
  templateVersionId: string;
  sourceHash: string;
  sheetName: string;
  version: 1;
  pageWidth: number;
  pageHeight: number;
  firstDayColumn: number;
  firstDayX: number;
  dailyColumnWidth: number;
  summaryOffsetX: number;
  summaryWidth: number;
  padding: number;
  pages: {
    pageIndex: number;
    roles: Record<
      Role,
      { row: number; top: number; height: number; summary: SignatureRect }
    >;
  }[];
  createdAt?: Timestamp;
};
export type DocumentSignatures = Partial<Record<Role, SignatureSnapshot>>;
export type Status =
  | "Draft"
  | "Submitted"
  | "Reviewed"
  | "Acknowledged"
  | "Completed"
  | "Returned";
export type UserProfile = {
  uid: string;
  name: string;
  roles: AccountRole[];
  admin: boolean;
  active: boolean;
  email?: string;
  approvalStatus?: "pending" | "approved" | "rejected";
  department?: string;
  machineIds?: string[];
  reviewAudiences?: Exclude<FormAudience, "shared">[];
  updatedBy?: string;
  updatedAt?: Timestamp;
  createdAt?: Timestamp;
};
export type ChecklistItem = {
  id: string;
  order: number;
  title: string;
  method: string;
  standard: string;
  cilt: string;
  minutes: number;
  group: string;
  sourceRow: number;
};
export type Machine = {
  id: string;
  name: string;
  assetCode: string;
  department: string;
  active: boolean;
  templateVersionId: string;
  printProfileId?: string;
  printStatus?: "Ready" | "Print Setup Required";
  updatedAt?: Timestamp;
};
export type Mapping = {
  order: string;
  title: string;
  method: string;
  standard: string;
  cilt: string;
  minutes: string;
  startRow: number;
  endRow: number;
};
export type InspectionFrequency = "daily" | "weekly" | "monthly" | "yearly" | "tbm";
export type TbmTemplate =
  | { mode: "hours"; milestones: number[] }
  | { mode: "items"; itemIds: string[]; dateAlternativeIds?: string[]; bottleAlternativeIds?: string[] };
export type TbmRun = {
  mode: TbmTemplate["mode"];
  targetHours: number | null;
  actualHours: number | null;
  bottleCount: number | null;
  referenceDate: string;
  selected: string[];
};
export type TemplateVersion = {
  id: string;
  machineId: string;
  formCode: string;
  formFamily?: string;
  audience?: FormAudience;
  periodPolicy?: "calendar-v1";
  tbm?: TbmTemplate;
  version: string;
  sheetName: string;
  frequency: InspectionFrequency;
  items: ChecklistItem[];
  sourceHash: string;
  sourceFile: string;
  company: string;
  mapping: Mapping;
  createdAt?: Timestamp;
  printProfile: "robot-ma07" | "source-sheet" | "prepared-sheet" | "unverified";
  printProfileId?: string;
};
export type Result = {
  itemId: string;
  value: "" | "/" | "X";
  minutes?: number;
  note: string;
  reading?: string;
};
export type Inspection = {
  slotId?: string;
  formFamily?: string;
  inspectionType?: InspectionFrequency;
  tbm?: TbmRun;
  inspectionKind?: "normal" | "reinspection";
  reinspectionRequestId?: string;
  parentInspectionId?: string;
  id: string;
  machineId: string;
  machineName: string;
  assetCode: string;
  templateVersionId: string;
  ownerUid: string;
  ownerName: string;
  date: string;
  status: Status;
  results: Result[];
  revision: number;
  reason: string;
  reviewedBy: string;
  reviewedUid: string;
  acknowledgedBy: string;
  acknowledgedUid: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
  submittedAt?: Timestamp | null;
  reviewedAt?: Timestamp | null;
  acknowledgedAt?: Timestamp | null;
  completedAt?: Timestamp | null;
  signatureRefs?: Partial<Record<Role, string>>;
  signatureMappingId?: string;
};
export type AuditLog = {
  id: string;
  inspectionId: string;
  revision: number;
  from: Status | "";
  to: Status;
  actorUid: string;
  actorName: string;
  reason: string;
  results: Result[];
  at?: Timestamp;
  signatureId?: string | null;
  signatureRole?: Role | null;
  signatureVersion?: number | null;
};
