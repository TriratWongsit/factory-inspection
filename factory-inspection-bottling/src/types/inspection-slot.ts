import type { InspectionFrequency } from "./index";
import type { Timestamp } from "firebase/firestore";
import type { Status } from ".";
export interface InspectionSlot {
  id: string;
  machineId: string;
  formFamily: string;
  frequency: InspectionFrequency;
  date: string;
  inspectionId: string;
  status: Status | "Conflict";
  revision: number;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}
export interface ReinspectionRequest {
  inspectionDate: string;
  id: string;
  slotId: string;
  parentInspectionId: string;
  machineId: string;
  formFamily: string;
  frequency: InspectionFrequency;
  date: string;
  reason: string;
  requestedBy: string;
  requestedByName: string;
  requestedAt?: Timestamp;
  status: "Pending" | "Approved" | "Rejected" | "Consumed";
  revision: number;
  approvedBy: string;
  approvedByName: string;
  decisionReason: string;
  decidedAt?: Timestamp | null;
  consumedAt?: Timestamp | null;
  inspectionId: string;
}
