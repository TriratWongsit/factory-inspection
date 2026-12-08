import { describe, expect, it } from "vitest";
import {
  availableWorkspaces,
  canAccess,
  navigationIsActive,
  resolveWorkspace,
  roleNavigation,
} from "../src/lib/access";
import { isWorkspaceTask, taskAction } from "../src/lib/workspace-tasks";
import type { Inspection, UserProfile } from "../src/types";
const p: UserProfile = {
  uid: "me",
  name: "Test",
  active: true,
  admin: false,
  roles: ["operator"],
};
const document = (patch: Partial<Inspection> = {}) =>
  ({
    ownerUid: "other",
    status: "Submitted",
    reviewedUid: "reviewer",
    acknowledgedUid: "",
    ...patch,
  }) as Inspection;
describe("workspace permission boundaries", () => {
  it("ignores a forged, stale, revoked, or suspended workspace preference", () => {
    for (const role of ["admin", "reviewer", "acknowledger", "invented"])
      expect(resolveWorkspace(p, role)).toBe("operator");
    expect(resolveWorkspace({ ...p, active: false }, "operator")).toBeNull();
    expect(
      resolveWorkspace({ ...p, approvalStatus: "pending" }, "operator"),
    ).toBeNull();
    expect(resolveWorkspace({ ...p, roles: [] }, "operator")).toBeNull();
    const multi = {
      ...p,
      roles: ["operator", "reviewer"] as UserProfile["roles"],
      admin: true,
    };
    expect(availableWorkspaces(multi)).toEqual([
      "operator",
      "reviewer",
      "admin",
    ]);
    expect(resolveWorkspace(multi, "admin")).toBe("admin");
    expect(resolveWorkspace({ ...multi, admin: false }, "admin")).toBe(
      "operator",
    );
  });
  it("guards direct start/admin/reinspection URLs and all navigation destinations", () => {
    const admin = { ...p, roles: [], admin: true };
    const ack = { ...p, roles: ["acknowledger"] as UserProfile["roles"] };
    expect(canAccess(admin, "/inspect/new")).toBe(false);
    expect(canAccess(ack, "/inspect/new/")).toBe(false);
    expect(canAccess(ack, "/reinspections")).toBe(false);
    expect(canAccess(p, "/templates/template/signatures/")).toBe(false);
    expect(canAccess(p, "/unknown-route")).toBe(false);
    for (const role of [
      "operator",
      "technician",
      "reviewer",
      "acknowledger",
      "admin",
    ] as const) {
      const profile = {
        ...p,
        roles: role === "admin" ? [] : [role],
        admin: role === "admin",
      };
      for (const n of roleNavigation(role))
        expect(canAccess(profile, n.to), n.to).toBe(true);
      expect(roleNavigation(role).some((n) => n.to === "/reports")).toBe(true);
    }
  });
  it("marks only the exact destination, including query/hash, as current", () => {
    expect(navigationIsActive("/history", "/history", "?view=pending")).toBe(
      false,
    );
    expect(
      navigationIsActive("/history?view=pending", "/history", "?view=pending"),
    ).toBe(true);
    expect(navigationIsActive("/settings", "/settings/users")).toBe(false);
    expect(
      navigationIsActive("/settings#backup", "/settings", "", "#notifications"),
    ).toBe(false);
  });
});
describe("actionable work without changing workflow", () => {
  it("shows only the operator's own draft or returned work", () => {
    expect(
      isWorkspaceTask(
        document({ ownerUid: "me", status: "Draft" }),
        "operator",
        p,
      ),
    ).toBe(true);
    expect(
      isWorkspaceTask(
        document({ ownerUid: "me", status: "Returned" }),
        "operator",
        p,
      ),
    ).toBe(true);
    expect(isWorkspaceTask(document({ status: "Draft" }), "operator", p)).toBe(
      false,
    );
    expect(isWorkspaceTask(document({ ownerUid: "me" }), "operator", p)).toBe(
      false,
    );
  });
  it("excludes a reviewer's own documents even on a multi-role account", () => {
    const multi = {
      ...p,
      roles: ["operator", "reviewer"] as UserProfile["roles"],
    };
    expect(isWorkspaceTask(document(), "reviewer", multi)).toBe(true);
    expect(
      isWorkspaceTask(document({ ownerUid: "me" }), "reviewer", multi),
    ).toBe(false);
    expect(
      isWorkspaceTask(document({ status: "Reviewed" }), "reviewer", multi),
    ).toBe(false);
    expect(isWorkspaceTask(document(), "reviewer", p)).toBe(false);
  });
  it("keeps acknowledgement and close-out restrictions, including separation of duties", () => {
    const ack = { ...p, roles: ["acknowledger"] as UserProfile["roles"] };
    expect(
      isWorkspaceTask(document({ status: "Reviewed" }), "acknowledger", ack),
    ).toBe(true);
    for (const patch of [{ ownerUid: "me" }, { reviewedUid: "me" }])
      expect(
        isWorkspaceTask(
          document({ status: "Reviewed", ...patch }),
          "acknowledger",
          ack,
        ),
      ).toBe(false);
    expect(
      isWorkspaceTask(
        document({ status: "Acknowledged", acknowledgedUid: "me" }),
        "acknowledger",
        ack,
      ),
    ).toBe(true);
    expect(
      isWorkspaceTask(
        document({ status: "Acknowledged", acknowledgedUid: "other" }),
        "acknowledger",
        ack,
      ),
    ).toBe(false);
    expect(
      taskAction(document({ status: "Acknowledged" }), "acknowledger"),
    ).toBe("ปิดงานที่รับทราบแล้ว");
  });
});
