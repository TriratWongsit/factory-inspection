import { describe, expect, it } from "vitest";
import {
  inspectionSlotId,
  normalInspectionId,
} from "../src/lib/inspection-slot";
import { localDate } from "../src/lib/workflow";
import { planInspectionSlots } from "../scripts/inspection-slot-plan.mjs";
import reference from "../src/data/reference.json";
import { validateReport } from "../src/lib/reports";
import { restoreNotificationData } from "../scripts/backup-format.mjs";
describe("inspection identity and safe migration", () => {
  it("uses Bangkok dates across Thai midnight independently of the device time zone", () => {
    expect(localDate(new Date("2026-11-03T16:59:59.999Z"))).toBe("2026-11-03");
    expect(localDate(new Date("2026-11-03T17:00:00.000Z"))).toBe("2026-11-04");
    expect(
      inspectionSlotId(
        "machine",
        { frequency: "daily" },
        localDate(new Date("2026-11-03T17:00:00Z")),
      ),
    ).not.toBe(
      inspectionSlotId("machine", { frequency: "daily" }, "2026-11-03"),
    );
  });
  it("has version-independent daily/weekly/family identities and rejects invalid dates", () => {
    const f = { frequency: "daily" as const };
    expect(normalInspectionId("m", f, "2026-11-03")).toBe(
      "normal__m__routine__daily__2026-11-03",
    );
    expect(inspectionSlotId("m", f, "2026-11-03")).not.toBe(
      inspectionSlotId("m", { frequency: "weekly" }, "2026-11-03"),
    );
    expect(inspectionSlotId("m", f, "2026-11-03")).not.toBe(
      inspectionSlotId("m", { ...f, formFamily: "safety" }, "2026-11-03"),
    );
    expect(() => inspectionSlotId("m", f, "2026-02-30")).toThrow();
  });
  it("reports legacy duplicates across owners/versions without selecting, merging or changing them", () => {
    const templates = [
      { id: "v1", data: { machineId: "m", frequency: "daily" } },
      { id: "v2", data: { machineId: "m", frequency: "daily" } },
    ];
    const rows = [
      {
        id: "old-a",
        data: {
          machineId: "m",
          templateVersionId: "v1",
          date: "2026-11-03",
          ownerUid: "a",
          status: "Completed",
          revision: 4,
        },
      },
      {
        id: "old-b",
        data: {
          machineId: "m",
          templateVersionId: "v2",
          date: "2026-11-03",
          ownerUid: "b",
          status: "Draft",
          revision: 0,
        },
      },
    ];
    const before = structuredClone(rows),
      plan = planInspectionSlots(rows, templates);
    expect(plan.errors).toEqual([]);
    expect(plan.conflicts).toHaveLength(1);
    expect(plan.slots[0]).toMatchObject({
      status: "Conflict",
      inspectionId: "",
      revision: -1,
    });
    expect(rows).toEqual(before);
    expect(planInspectionSlots(rows, []).errors).toHaveLength(2);
  });
  it("never overlays normal and reinspection results/signatures on the same daily print cells", () => {
    const t = reference.template;
    const rows = [
      {
        id: "normal",
        machineId: t.machineId,
        date: "2026-11-03",
        templateVersionId: t.id,
      },
      {
        id: "reinspect",
        machineId: t.machineId,
        date: "2026-11-03",
        templateVersionId: t.id,
        inspectionKind: "reinspection",
      },
    ];
    expect(() => validateReport(rows as never, t as never, "2026-11")).toThrow(
      "หลายเอกสาร",
    );
    expect(() =>
      validateReport([rows[1]] as never, t as never, "2026-11"),
    ).not.toThrow();
  });
  it("requires the uniqueness migration to be checked again after restoring backups", () => {
    expect(
      restoreNotificationData("inspectionControl", { state: "ready" }),
    ).toMatchObject({ state: "needs-migration" });
  });
});
