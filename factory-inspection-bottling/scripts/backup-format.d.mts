export const collectionNames: string[];
export function validateBackup(input: unknown): {
  format: string;
  version: number;
  projectId: string;
  exportedAt: string;
  collections: Record<string, { id: string; data: Record<string, unknown> }[]>;
};
export function serializeValue(
  value: unknown,
  isTimestamp: (v: unknown) => boolean,
): unknown;
export function reviveValue(value: unknown, Timestamp: unknown): unknown;

export function restoreNotificationData(
  collection: string,
  data: Record<string, unknown>,
): Record<string, unknown>;
