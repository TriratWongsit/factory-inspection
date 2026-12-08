import { describe, expect, it } from "vitest";
import {
  accountState,
  describeAccessChange,
  matchPreset,
  rolePresets,
  rolesSummary,
  withAccountState,
  withPreset,
} from "../src/lib/user-access";
import type { UserProfile } from "../src/types";

const user = (over: Partial<UserProfile> = {}): UserProfile => ({
  uid: "u",
  name: "U",
  roles: [],
  admin: false,
  active: false,
  approvalStatus: "pending",
  ...over,
});

describe("account state", () => {
  it("collapses approval, active and admin into one state", () => {
    expect(accountState({ approvalStatus: "pending", active: false })).toBe("pending");
    expect(accountState({ approvalStatus: "approved", active: true })).toBe("active");
    expect(accountState({ approvalStatus: "approved", active: false })).toBe("suspended");
    expect(accountState({ approvalStatus: undefined, active: true })).toBe("active");
    expect(accountState({ approvalStatus: "rejected", active: false })).toBe("rejected");
  });

  it("keeps the Rules invariants when switching state", () => {
    const admin = user({ approvalStatus: "approved", active: true, admin: true });
    expect(withAccountState(admin, "suspended")).toMatchObject({
      approvalStatus: "approved",
      active: false,
      admin: false,
    });
    expect(withAccountState(admin, "rejected")).toMatchObject({
      approvalStatus: "rejected",
      active: false,
      admin: false,
    });
    expect(withAccountState(user(), "active")).toMatchObject({
      approvalStatus: "approved",
      active: true,
    });
  });
});

describe("role presets", () => {
  it("maps job titles to roles and review scope", () => {
    const lead = rolePresets.find((p) => p.id === "tech-lead")!;
    const p = withPreset(user({ roles: ["operator"] }), lead);
    expect(p.roles).toEqual(["reviewer"]);
    expect(p.reviewAudiences).toEqual(["maintenance"]);
    expect(matchPreset(p)?.id).toBe("tech-lead");
    expect(rolesSummary(p)).toBe("หัวหน้าช่าง");
  });

  it("falls back to custom when roles do not match a preset", () => {
    const p = user({ roles: ["operator", "technician"] });
    expect(matchPreset(p)).toBeNull();
    expect(rolesSummary({ ...p, admin: true })).toBe(
      "เจ้าหน้าที่ตรวจเครื่องจักร · ช่าง · ผู้ดูแลระบบ",
    );
    expect(matchPreset(user({ roles: ["reviewer"], reviewAudiences: [] }))).toBeNull();
    expect(rolesSummary(user())).toBe("ยังไม่กำหนดหน้าที่");
  });
});

describe("access log summary", () => {
  it("describes changes in plain language", () => {
    expect(
      describeAccessChange(
        user(),
        user({ approvalStatus: "approved", active: true, roles: ["reviewer"], reviewAudiences: ["production"] }),
      ),
    ).toEqual(["สถานะ รออนุมัติ → ใช้งาน", "เพิ่ม ผู้ตรวจสอบ", "ตรวจงานของ ฝ่ายผลิต"]);
    expect(describeAccessChange(user(), user())).toEqual(["บันทึกโดยไม่เปลี่ยนสิทธิ์"]);
  });
});
