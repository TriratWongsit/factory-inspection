import { describe, expect, it } from "vitest";
import {
  canStartForm,
  inReviewScope,
  inspectionAudience,
  needsReading,
} from "../src/lib/form-audience";
import {
  canTransition,
  formPeriodLabel,
  inspectionKindLabel,
  isResultIncomplete,
  validateInspection,
} from "../src/lib/workflow";
import type { Inspection, UserProfile } from "../src/types";

describe("form audience", () => {
  it("treats untagged legacy templates as OP forms", () => {
    expect(canStartForm({}, "operator")).toBe(true);
    expect(canStartForm({}, "technician")).toBe(false);
    expect(canStartForm({ audience: "maintenance" }, "technician")).toBe(true);
    expect(canStartForm({ audience: "maintenance" }, "operator")).toBe(false);
    expect(canStartForm({ audience: "shared" }, "technician")).toBe(true);
  });

  it("derives the audience of an inspection from its form family", () => {
    expect(inspectionAudience({})).toBe("production");
    expect(inspectionAudience({ formFamily: "routine" })).toBe("production");
    expect(inspectionAudience({ formFamily: "maintenance" })).toBe("maintenance");
    expect(inspectionAudience({ formFamily: "tbm-1000" })).toBe("maintenance");
    expect(inspectionAudience({ formFamily: "shared" })).toBe("shared");
  });

  it("labels OP and technician documents differently", () => {
    expect(inspectionKindLabel({ inspectionType: "daily" })).toBe("OP · รายวัน");
    expect(
      inspectionKindLabel({ formFamily: "maintenance", inspectionType: "monthly" }),
    ).toBe("ช่าง · รายเดือน");
    expect(
      inspectionKindLabel({ formFamily: "tbm-2000", inspectionType: "tbm" }),
    ).toBe("ช่าง · TBM 2,000 ชม.");
  });
});

describe("form period labels", () => {
  it("keeps sibling TBM series distinct in the form picker", () => {
    expect(formPeriodLabel("tbm-1000", "tbm")).toBe("TBM 1,000 ชม.");
    expect(formPeriodLabel("tbm-2000", "tbm")).toBe("TBM 2,000 ชม.");
    expect(formPeriodLabel("tbm-ebi", "tbm")).toBe("TBM EBI");
    expect(formPeriodLabel("maintenance", "monthly")).toBe("รายเดือน");
    expect(formPeriodLabel(undefined, undefined)).toBe("รายวัน");
  });
});

describe("technician readings", () => {
  const base = {
    date: "2026-12-08",
    tbm: undefined,
    results: [{ itemId: "a", value: "/" as const, note: "" }],
  };

  it("is required only for maintenance forms", () => {
    expect(needsReading({ audience: "maintenance" })).toBe(true);
    expect(needsReading({})).toBe(false);
    expect(validateInspection(base, ["a"], true, false)).toEqual([]);
    expect(validateInspection(base, ["a"], true, true)).toHaveLength(1);
    expect(validateInspection(base, ["a"], false, true)).toEqual([]);
    expect(
      validateInspection(
        { ...base, results: [{ ...base.results[0], reading: "380 V" }] },
        ["a"],
        true,
        true,
      ),
    ).toEqual([]);
  });

  it("counts an item without a reading as incomplete", () => {
    const r = base.results[0];
    expect(isResultIncomplete(r, undefined, true)).toBe(true);
    expect(isResultIncomplete({ ...r, reading: " 12 A " }, undefined, true)).toBe(false);
    expect(isResultIncomplete(r, undefined, false)).toBe(false);
  });
});

describe("reviewer scope", () => {
  const reviewer = (reviewAudiences?: UserProfile["reviewAudiences"]) =>
    ({
      uid: "r",
      name: "R",
      roles: ["reviewer"],
      admin: false,
      active: true,
      reviewAudiences,
    }) as UserProfile;
  const doc = (formFamily?: string) =>
    ({ ownerUid: "o", status: "Submitted", formFamily }) as Inspection;

  it("keeps reviewers without a scope able to review everything", () => {
    expect(canTransition(doc(), "Reviewed", reviewer())).toBe(true);
    expect(canTransition(doc("maintenance"), "Reviewed", reviewer([]))).toBe(true);
  });

  it("routes OP and technician documents to their own reviewers", () => {
    const op = reviewer(["production"]),
      mt = reviewer(["maintenance"]);
    expect(canTransition(doc("routine"), "Reviewed", op)).toBe(true);
    expect(canTransition(doc("maintenance"), "Reviewed", op)).toBe(false);
    expect(canTransition(doc("maintenance"), "Returned", mt)).toBe(true);
    expect(canTransition(doc("tbm-1000"), "Reviewed", mt)).toBe(true);
    expect(canTransition(doc("routine"), "Reviewed", mt)).toBe(false);
    expect(inReviewScope({ reviewAudiences: ["production"] }, { formFamily: "shared" })).toBe(true);
  });
});
