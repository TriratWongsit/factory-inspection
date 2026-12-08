export interface MigrationRow { id: string; data: Record<string, unknown>; }
export function planInspectionSlots(inspections: MigrationRow[], templates: MigrationRow[]): {
  slots: {id: string; machineId: string; formFamily: string; frequency: string; date: string; inspectionId: string; status: string; revision: number}[];
  conflicts: {slotId: string; inspectionIds: string[]; statuses: string[]}[];
  errors: {inspectionId: string; message: string}[];
  inspectionCount: number;
};
