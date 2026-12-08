import { describe, expect, it, vi } from "vitest";
import {
  bulkEligibility,
  bulkTarget,
  processBulk,
} from "../src/lib/bulk-workflow";
import type { Inspection, UserProfile } from "../src/types";

const person = (role: "reviewer" | "acknowledger"): UserProfile => ({
  uid: "signer",
  name: "Signer",
  active: true,
  admin: false,
  roles: [role],
  approvalStatus: "approved",
});
const document = (id: string, patch: Partial<Inspection> = {}) =>
  ({
    id,
    ownerUid: "operator",
    reviewedUid: "other",
    status: "Submitted",
    results: [{ itemId: "i", value: "/", note: "" }],
    ...patch,
  }) as Inspection;

describe("bulk signing boundaries", () => {
  it("allows only the right role, account, status and separation of duties", () => {
    const rev = person("reviewer"),
      ack = person("acknowledger");
    expect(bulkTarget("reviewer")).toBe("Reviewed");
    expect(bulkTarget("acknowledger")).toBe("Acknowledged");
    expect(bulkEligibility(document("1"), "reviewer", rev)).toBe("");
    expect(bulkEligibility(document("1"), "reviewer", ack)).not.toBe("");
    expect(
      bulkEligibility(document("1"), "reviewer", {
        ...rev,
        approvalStatus: "pending",
      }),
    ).not.toBe("");
    expect(
      bulkEligibility(document("1", { ownerUid: rev.uid }), "reviewer", rev),
    ).not.toBe("");
    expect(
      bulkEligibility(
        document("1", { status: "Reviewed" }),
        "acknowledger",
        ack,
      ),
    ).toBe("");
    expect(
      bulkEligibility(
        document("1", { status: "Reviewed", reviewedUid: ack.uid }),
        "acknowledger",
        ack,
      ),
    ).not.toBe("");
    expect(
      bulkEligibility(
        document("1", { status: "Acknowledged" }),
        "acknowledger",
        ack,
      ),
    ).not.toBe("");
  });
  it("blocks all X until critical and hold conditions have an authoritative model", () => {
    const abnormal = document("x", {
      results: [{ itemId: "i", value: "X", note: "broken" }],
    });
    expect(bulkEligibility(abnormal, "reviewer", person("reviewer"))).toContain(
      "พบ X",
    );
    expect(
      bulkEligibility(
        { ...abnormal, status: "Reviewed" },
        "acknowledger",
        person("acknowledger"),
      ),
    ).toContain("พบ X");
  });
  it("processes 20 independently and reports individual failures without claiming all passed", async () => {
    const docs = Array.from({ length: 20 }, (_, i) => document(String(i)));
    const call = vi.fn(async (d: Inspection) => {
      if (d.id === "5") throw new Error("สถานะเปลี่ยนแล้ว");
    });
    const results = await processBulk(docs, call, () => {});
    expect(call).toHaveBeenCalledTimes(20);
    expect(results.filter((r) => r.status === "success")).toHaveLength(19);
    expect(results.find((r) => r.id === "5")?.status).toBe("failed");
  });
  it("stops after an uncertain network outcome and resumes only uncompleted items", async () => {
    const docs = [document("1"), document("2"), document("3")];
    const first = vi.fn(async (d: Inspection) => {
      if (d.id === "2")
        throw Object.assign(new Error("offline"), { code: "unavailable" });
    });
    const results = await processBulk(docs, first, () => {});
    expect(results.map((r) => r.status)).toEqual(["success", "uncertain"]);
    expect(first).toHaveBeenCalledTimes(2);
    const retry = vi.fn(async () => {});
    await processBulk(docs.slice(1), retry, () => {});
    expect(retry).toHaveBeenCalledTimes(2);
  });
  it("stops instead of opening another popup when the signing session expires", async () => {
    const action = vi.fn(async () => {
      throw new Error("การยืนยัน Google หมดอายุระหว่างดำเนินการ");
    });
    const results = await processBulk(
      [document("1"), document("2")],
      action,
      () => {},
    );
    expect(results).toHaveLength(1);
    expect(action).toHaveBeenCalledTimes(1);
  });
});
