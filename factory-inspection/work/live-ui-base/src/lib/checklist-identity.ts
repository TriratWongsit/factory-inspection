import type { ChecklistItem } from "../types";
// Firestore map ordering is not part of checklist identity.
export function sameChecklist(a: ChecklistItem[], b: ChecklistItem[]) {
  const keys = [
    "id",
    "order",
    "title",
    "method",
    "standard",
    "cilt",
    "minutes",
    "group",
    "sourceRow",
  ] as const;
  return (
    a.length === b.length &&
    a.every((item, index) => keys.every((key) => item[key] === b[index][key]))
  );
}
