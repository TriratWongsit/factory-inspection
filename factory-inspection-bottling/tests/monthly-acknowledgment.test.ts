import { describe, expect, it } from "vitest";
import { monthlySignBlock } from "../src/services/monthly-acknowledgments";
import type { UserProfile } from "../src/types";

describe("monthly acknowledgment eligibility", () => {
  it("allows pending work and still requires a separate signer", () => {
    const profile: UserProfile = {
      uid: "ack",
      name: "Acknowledger",
      roles: ["acknowledger"],
      active: true,
      admin: false,
    };
    const index = {
      id: "form__2026-11",
      machineId: "machine",
      templateVersionId: "form",
      month: "2026-11",
      pending: ["2026-11-03"],
      reviewed: { "2026-11-02": { id: "day", revision: 2 } },
      participants: ["operator", "reviewer"],
      hasOpenReview: true,
    };
    expect(monthlySignBlock(index, profile)).toBe("");
    expect(monthlySignBlock(index, { ...profile, uid: "reviewer" })).toContain(
      "คนละบัญชี",
    );
  });
});
