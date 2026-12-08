import { describe, it, expect, vi } from "vitest";
import {
  authenticationIsRecent,
  ensureRecentAuthentication,
  createRecentAuthenticationGuard,
} from "../src/lib/auth-policy";
import { canAccess, homeFor, roleNavigation } from "../src/lib/access";
import type { UserProfile } from "../src/types";
const now = Date.parse("2026-11-04T08:00:00Z");
const profile: UserProfile = {
  uid: "op",
  name: "Operator",
  roles: ["operator"],
  admin: false,
  active: true,
};
describe("authentication policy", () => {
  it("requires Google authentication even if another provider has a fresh auth_time", async () => {
    let provider = "password";
    const user = {
      uid: "op",
      getIdTokenResult: async () => ({
        authTime: new Date(now).toISOString(),
        signInProvider: provider,
        claims: { auth_time: now / 1000 },
      }),
    };
    const popup = vi.fn(async () => {
      provider = "google.com";
    });
    await createRecentAuthenticationGuard()(
      user,
      () => user,
      popup,
      () => now,
    );
    expect(popup).toHaveBeenCalledOnce();
  });
  it("reuses the token auth time within one hour with a request margin", async () => {
    for (const seconds of [0, 120, 300, 1800, 3589])
      expect(
        authenticationIsRecent(
          new Date(now - seconds * 1000).toISOString(),
          now,
        ),
      ).toBe(true);
    for (const seconds of [3590, 3599, 3600, 3601, 7200])
      expect(
        authenticationIsRecent(
          new Date(now - seconds * 1000).toISOString(),
          now,
        ),
      ).toBe(false);
    expect(authenticationIsRecent("invalid", now)).toBe(false);
    expect(
      authenticationIsRecent(new Date(now + 1000).toISOString(), now),
    ).toBe(false);
    const user = {
        uid: "op",
        getIdTokenResult: async () => ({
          signInProvider: "google.com",
          authTime: new Date(now - 10000).toISOString(),
        }),
      },
      popup = vi.fn();
    await ensureRecentAuthentication(
      user,
      () => user,
      popup,
      () => now,
    );
    await ensureRecentAuthentication(
      user,
      () => user,
      popup,
      () => now,
    );
    expect(popup).not.toHaveBeenCalled();
  });
  it("reauthenticates once, reads the updated auth_time and reuses it for subsequent writes", async () => {
    const ensure = createRecentAuthenticationGuard();
    let authTime = (now - 3601000) / 1000;
    const user = {
      uid: "op",
      getIdTokenResult: vi.fn(async () => ({
        signInProvider: "google.com",
        authTime: new Date(authTime * 1000).toISOString(),
        claims: { auth_time: authTime },
      })),
    };
    const popup = vi.fn(async () => {
      authTime = now / 1000;
    });
    await ensure(
      user,
      () => user,
      popup,
      () => now,
    );
    await ensure(
      user,
      () => user,
      popup,
      () => now + 60000,
    );
    expect(popup).toHaveBeenCalledOnce();
    expect(user.getIdTokenResult).toHaveBeenCalledTimes(3);
    for (const args of user.getIdTokenResult.mock.calls)
      expect(args).toEqual([]);
  });
  it("shares one popup across simultaneous components even when token reads overlap", async () => {
    const ensure = createRecentAuthenticationGuard();
    let authTime = (now - 3601000) / 1000;
    let finish!: () => void;
    const gate = new Promise<void>((resolve) => {
      finish = resolve;
    });
    const user = {
      uid: "op",
      getIdTokenResult: async () => ({
        signInProvider: "google.com",
        authTime: new Date(authTime * 1000).toISOString(),
        claims: { auth_time: authTime },
      }),
    };
    let opened!: () => void;
    const popupOpened = new Promise<void>((resolve) => {
      opened = resolve;
    });
    const popup = vi.fn(async () => {
      opened();
      await gate;
      authTime = now / 1000;
    });
    const requests = Array.from({ length: 4 }, () =>
      ensure(
        user,
        () => user,
        popup,
        () => now,
      ),
    );
    await popupOpened;
    expect(popup).toHaveBeenCalledOnce();
    finish();
    await Promise.all(requests);
    await ensure(
      user,
      () => user,
      popup,
      () => now,
    );
    expect(popup).toHaveBeenCalledOnce();
  });
  it("cancels all waiting writes without clearing input and releases the popup lock for retry", async () => {
    const ensure = createRecentAuthenticationGuard();
    let authTime = (now - 3601000) / 1000;
    let cancel!: (error: Error) => void;
    const gate = new Promise<void>((_, reject) => {
      cancel = reject;
    });
    const user = {
      uid: "op",
      getIdTokenResult: async () => ({
        signInProvider: "google.com",
        authTime: new Date(authTime * 1000).toISOString(),
        claims: { auth_time: authTime },
      }),
    };
    const popup = vi.fn(() => gate),
      commit = vi.fn();
    const form = { note: "unsaved draft", minutes: 7 };
    const requests = [
      ensure(
        user,
        () => user,
        popup,
        () => now,
      ).then(commit),
      ensure(
        user,
        () => user,
        popup,
        () => now,
      ).then(commit),
    ];
    const outcomes = Promise.allSettled(requests);
    await Promise.resolve();
    cancel(Error("auth/popup-closed-by-user"));
    for (const result of await outcomes)
      expect(result).toMatchObject({
        status: "rejected",
        reason: { message: "auth/popup-closed-by-user" },
      });
    expect(popup).toHaveBeenCalledOnce();
    expect(commit).not.toHaveBeenCalled();
    expect(form).toEqual({ note: "unsaved draft", minutes: 7 });
    const retry = vi.fn(async () => {
      authTime = now / 1000;
    });
    await ensure(
      user,
      () => user,
      retry,
      () => now,
    );
    expect(retry).toHaveBeenCalledOnce();
  });
  it("does not treat new token issuance or refresh as recent authentication", async () => {
    const ensure = createRecentAuthenticationGuard();
    const user = {
      uid: "op",
      getIdTokenResult: async () => ({
        signInProvider: "google.com",
        authTime: new Date(now).toISOString(),
        claims: { auth_time: (now - 3601000) / 1000, iat: now / 1000 },
      }),
    };
    const popup = vi.fn(async () => {}),
      commit = vi.fn();
    await expect(
      ensure(
        user,
        () => user,
        popup,
        () => now,
      ).then(commit),
    ).rejects.toThrow("ยังไม่อยู่ในช่วงเวลา");
    expect(popup).toHaveBeenCalledOnce();
    expect(commit).not.toHaveBeenCalled();
  });
  it("accepts numeric and SDK string auth_time claims after ordinary token renewal", async () => {
    for (const auth_time of [now / 1000 - 120, String(now / 1000 - 120)]) {
      const user = {
        uid: "op",
        getIdTokenResult: async () => ({
          signInProvider: "google.com",
          authTime: new Date(now - 120000).toISOString(),
          claims: { auth_time, iat: now / 1000 },
        }),
      };
      const popup = vi.fn();
      await createRecentAuthenticationGuard()(
        user,
        () => user,
        popup,
        () => now,
      );
      expect(popup).not.toHaveBeenCalled();
    }
  });
  it("uses persisted token authentication after a page reload or role switch without a local timestamp", async () => {
    const user = {
      uid: "op",
      getIdTokenResult: async () => ({
        signInProvider: "google.com",
        authTime: new Date(now - 120000).toISOString(),
        claims: { auth_time: (now - 120000) / 1000 },
      }),
    };
    const popup = vi.fn();
    await createRecentAuthenticationGuard()(
      user,
      () => user,
      popup,
      () => now,
    );
    await createRecentAuthenticationGuard()(
      user,
      () => user,
      popup,
      () => now,
    );
    expect(popup).not.toHaveBeenCalled();
  });
  it("rejects account changes during the popup and prevents another account opening a concurrent popup", async () => {
    const ensure = createRecentAuthenticationGuard();
    const user = {
      uid: "op",
      getIdTokenResult: async () => ({
        signInProvider: "google.com",
        authTime: new Date(now - 3601000).toISOString(),
      }),
    };
    const other = { ...user, uid: "other" };
    let current = user;
    let finish!: () => void;
    const gate = new Promise<void>((resolve) => {
      finish = resolve;
    });
    const popup = vi.fn(async () => {
      await gate;
      current = other;
    });
    const first = ensure(
      user,
      () => current,
      popup,
      () => now,
    );
    const firstOutcome = expect(first).rejects.toThrow("บัญชีเปลี่ยน");
    const otherPopup = vi.fn();
    await expect(
      ensure(
        other,
        () => other,
        otherPopup,
        () => now,
      ),
    ).rejects.toThrow("บัญชีอื่น");
    expect(otherPopup).not.toHaveBeenCalled();
    finish();
    await firstOutcome;
  });
  it("does not use a different user after the token read", async () => {
    const user = {
      uid: "op",
      getIdTokenResult: async () => ({
        signInProvider: "google.com",
        authTime: new Date(now).toISOString(),
      }),
    };
    await expect(
      ensureRecentAuthentication(
        user,
        () => ({ ...user, uid: "other" }),
        vi.fn(),
        () => now,
      ),
    ).rejects.toThrow("บัญชีเปลี่ยน");
  });
});
describe("role-based navigation and direct URLs", () => {
  it("blocks pending and suspended accounts and denies operator administrative URLs", () => {
    for (const path of [
      "/settings",
      "/settings/users",
      "/settings/audit",
      "/import",
      "/templates/id/signatures",
    ])
      expect(canAccess(profile, path)).toBe(false);
    expect(canAccess(profile, "/dashboard")).toBe(true);
    expect(canAccess(profile, "/reports")).toBe(true);
    expect(canAccess({ ...profile, active: false }, "/reports")).toBe(false);
    expect(canAccess({ ...profile, active: false }, "/machines")).toBe(false);
    expect(
      canAccess({ ...profile, approvalStatus: "pending" }, "/history"),
    ).toBe(false);
    expect(
      roleNavigation("operator").some((n) => n.to.startsWith("/settings")),
    ).toBe(false);
  });
  it("routes one-role users directly and never gives workflow rights to admin", () => {
    expect(homeFor(profile)).toBe("/dashboard");
    const admin = { ...profile, roles: [], admin: true };
    expect(homeFor(admin)).toBe("/dashboard");
    expect(canAccess(admin, "/signature")).toBe(false);
    expect(roleNavigation("reviewer").map((n) => n.name)).toContain(
      "งานรอตรวจสอบ",
    );
    expect(roleNavigation("acknowledger").map((n) => n.name)).toContain(
      "งานรอรับทราบ",
    );
  });
});
