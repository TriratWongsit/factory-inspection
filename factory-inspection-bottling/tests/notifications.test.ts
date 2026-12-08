import { describe, it, expect } from "vitest";
import fs from "node:fs";
import vm from "node:vm";
import crypto from "node:crypto";
import { restoreNotificationData } from "../scripts/backup-format.mjs";
type Data = Record<string, unknown>;

it("preserves structured Firestore errors from streamed runQuery responses", () => {
  const sandbox = vm.createContext({
    Date,
    ScriptApp: { getOAuthToken: () => "test-token" },
    UrlFetchApp: {
      fetch: () => ({
        getResponseCode: () => 400,
        getContentText: () =>
          JSON.stringify([
            {
              error: {
                message: "The query requires an index",
                status: "FAILED_PRECONDITION",
              },
            },
          ]),
      }),
    },
  });
  vm.runInContext(fs.readFileSync("apps-script/Firestore.gs", "utf8"), sandbox);
  const adapter = sandbox.NotificationFirestore.create(
    "demo-factory-inspection",
  );
  let failure: unknown;
  try {
    adapter.query("notificationOutbox", [], [["availableAt", "ASCENDING"]], 4);
  } catch (error) {
    failure = error;
  }
  expect(failure).toMatchObject({
    code: 400,
    status: "FAILED_PRECONDITION",
    message: "Firestore 400: The query requires an index",
  });
});
it("does not treat a successful HTTP stream containing a Firestore error as an empty queue", () => {
  const sandbox = vm.createContext({
    Date,
    ScriptApp: { getOAuthToken: () => "test-token" },
    UrlFetchApp: {
      fetch: () => ({
        getResponseCode: () => 200,
        getContentText: () =>
          JSON.stringify([
            {
              error: {
                code: 503,
                status: "UNAVAILABLE",
                message: "retry later",
              },
            },
          ]),
      }),
    },
  });
  vm.runInContext(fs.readFileSync("apps-script/Firestore.gs", "utf8"), sandbox);
  const adapter = sandbox.NotificationFirestore.create(
    "demo-factory-inspection",
  );
  expect(() =>
    adapter.query("auditLogs", [], [["at", "ASCENDING"]], 5),
  ).toThrow("retry later");
  try {
    adapter.query("auditLogs", [], [["at", "ASCENDING"]], 5);
  } catch (e) {
    expect(e).toMatchObject({ code: 503, status: "UNAVAILABLE" });
  }
});
interface Row {
  id: string;
  name: string;
  data: Data;
  updateTime: string;
}
interface Write {
  collection: string;
  id: string;
  data: Data;
  condition?: { updateTime?: string; exists?: boolean };
  merge?: boolean;
}
interface Plan extends Data {
  eventType: string;
  inspectionId: string;
  sourceRevision: number;
  auditId: string;
  sourceStatus: string;
  sourceAt: string;
  availableAt: string;
}
interface Message {
  to: string[];
  subject: string;
  body: string;
  htmlBody?: string;
  severity: string;
  url: string;
}
interface Service {
  queue(p: Plan): boolean;
  process(s: Row, c: Data, r: Data, sender: string): unknown;
  recover(s: Row): unknown;
  latestTransition(id: string): Data | null;
}
interface Logic {
  plans(a: Data, h: number): Plan[];
  ready(c: Data, r: Data, sender: string): boolean;
  severity(a: Data, r: Data): string;
  message(
    e: Data,
    a: Data,
    d: Data,
    t: Data,
    r: Data,
    c: Data,
    to: string[],
  ): Message;
  testMessage(e: Data, c: Data): Message;
}
const context = vm.createContext({ console, Date, Intl });
for (const file of [
  "NotificationLogic",
  "FirebaseAuth",
  "RecipientResolver",
  "NotificationService",
])
  vm.runInContext(fs.readFileSync(`apps-script/${file}.gs`, "utf8"), context);
const logic = context.NotificationLogic as Logic;
const factory = context.NotificationService as {
  create(
    s: FakeStore,
    p: Provider,
    c: () => Date,
    h: (v: string) => string,
    auth: { lookup: (uids: string[]) => Data[] },
  ): Service;
};
class FakeStore {
  rows = new Map<string, Row>();
  tick = 0;
  failSentCommit = false;
  get(c: string, id: string) {
    const r = this.rows.get(c + "/" + id);
    return r ? structuredClone(r) : null;
  }
  put(c: string, id: string, data: Data) {
    const row = {
      id,
      name: `root/${c}/${id}`,
      data: structuredClone(data),
      updateTime: String(++this.tick),
    };
    this.rows.set(c + "/" + id, row);
    return structuredClone(row);
  }
  write(
    collection: string,
    id: string,
    data: Data,
    condition?: Write["condition"],
    merge?: boolean,
  ) {
    return { collection, id, data, condition, merge };
  }
  commit(writes: Write[]) {
    if (
      this.failSentCommit &&
      writes.some(
        (w) =>
          w.collection === "notificationOutbox" && w.data.status === "Sent",
      )
    )
      throw new Error("network after send");
    for (const w of writes) {
      const old = this.get(w.collection, w.id);
      if (
        (w.condition?.exists === false && old) ||
        (w.condition?.updateTime && old?.updateTime !== w.condition.updateTime)
      )
        throw new Error("CAS conflict");
    }
    return {
      writeResults: writes.map((w) => {
        const old = this.get(w.collection, w.id);
        return this.put(
          w.collection,
          w.id,
          w.merge ? { ...old?.data, ...w.data } : w.data,
        );
      }),
    };
  }
  patch(c: string, id: string, data: Data) {
    return this.commit([this.write(c, id, data, undefined, true)]);
  }
  createEvent(id: string, data: Data) {
    if (this.get("notificationOutbox", id)) return false;
    this.put("notificationOutbox", id, data);
    return true;
  }
  filter(field: string, op: string, value: unknown) {
    return { field, op, value };
  }
  query(
    c: string,
    filters: { field: string; value: unknown; op?: string }[],
    order: string[][],
    limit: number,
    cursor?: { referenceValue?: string }[],
  ) {
    const scalar = (value: unknown): string | number =>
      value instanceof Date ? value.toISOString() : (value as string | number);
    const field = (r: Row, key: string) =>
      key === "__name__" ? r.name : scalar(r.data[key]);
    const compare = (a: string | number, b: string | number) =>
      a === b ? 0 : a < b ? -1 : 1;
    return [...this.rows.values()]
      .filter(
        (r) =>
          r.name.startsWith(`root/${c}/`) &&
          filters.every((f) => {
            const value = scalar(r.data[f.field]),
              expected = scalar(f.value);
            if (f.op === "ARRAY_CONTAINS")
              return (
                Array.isArray(r.data[f.field]) &&
                (r.data[f.field] as unknown[]).includes(f.value)
              );
            if (f.op === "IN")
              return (f.value as unknown[]).includes(r.data[f.field]);
            if (f.op === "GREATER_THAN_OR_EQUAL") return value >= expected;
            if (f.op === "LESS_THAN_OR_EQUAL") return value <= expected;
            return value === expected;
          }),
      )
      .sort((a, b) => {
        for (const [key, direction] of order) {
          const n = compare(field(a, key), field(b, key));
          if (n) return direction === "DESCENDING" ? -n : n;
        }
        return 0;
      })
      .filter((r) => {
        if (!cursor) return true;
        for (let i = 0; i < cursor.length; i++) {
          const v = cursor[i] as {
            referenceValue?: string;
            timestampValue?: string;
            integerValue?: string;
          };
          const n = compare(
            field(r, order[i][0]),
            v.referenceValue ?? v.timestampValue ?? Number(v.integerValue),
          );
          if (n) return order[i][1] === "DESCENDING" ? n < 0 : n > 0;
        }
        return false;
      })
      .slice(0, limit)
      .map((r) => structuredClone(r));
  }
}
interface Provider {
  name: string;
  remainingQuota(): number;
  send(m: Message): void;
}
const settings = {
  workflowEnabled: false,
  notificationMode: "automatic-role",
  emergencyStop: false,
  expectedSenderEmail: "sender@example.com",
  testRecipient: "test@example.com",
  appBaseUrl: "https://factory.example.com",
  overdueHours: 24,
};
const routing = {
  externalRecipientsEnabled: true,
  active: true,
  reviewerEmails: ["review@example.com"],
  supervisorEmails: ["review@example.com", "head@example.com"],
  acknowledgerEmails: ["ack@example.com"],
  criticalEmails: ["critical@example.com"],
  criticalItemIds: ["item-1"],
};
const audit = {
  id: "audit-1",
  inspectionId: "doc%2F1",
  revision: 2,
  from: "Draft",
  to: "Submitted",
  actorName: "Operator",
  results: [{ itemId: "item-1", value: "X", note: "<script>unsafe</script>" }],
  at: "2026-11-03T00:00:00.000Z",
};
const inspection = {
  machineId: "machine",
  machineName: "Robot",
  assetCode: "TD-001",
  templateVersionId: "template",
  date: "2026-11-03",
  ownerUid: "owner",
  ownerName: "Operator",
  status: "Submitted",
  revision: 2,
  submittedAt: audit.at,
};
function fixture() {
  const store = new FakeStore(),
    sent: Message[] = [];
  let at = new Date("2026-11-04T01:00:00Z"),
    quota = 100;
  store.put("users", "admin", { active: true, admin: true });
  store.put("users", "owner", {
    active: true,
    admin: false,
    roles: ["operator"],
    machineIds: ["machine"],
  });
  store.put("users", "rev", {
    active: true,
    roles: ["reviewer"],
    machineIds: ["machine"],
  });
  store.put("users", "ack", {
    active: true,
    roles: ["acknowledger"],
    machineIds: ["machine"],
  });
  const authUsers = new Map<string, Data>(
    [
      ["owner", "owner@example.com"],
      ["rev", "review@example.com"],
      ["ack", "ack@example.com"],
    ].map(([uid, email]) => [
      uid,
      {
        localId: uid,
        email,
        emailVerified: true,
        disabled: false,
        providerUserInfo: [{ providerId: "google.com", email }],
      },
    ]),
  );
  store.put("notificationRecipients", "owner", {
    active: true,
    email: "owner@example.com",
  });
  store.put("auditLogs", audit.id, audit);
  store.put("inspections", audit.inspectionId, inspection);
  store.put("notificationRoutes", "machine", routing);
  store.put("templateVersions", "template", {
    items: [{ id: "item-1", order: 1, title: "Emergency switch" }],
  });
  const provider: Provider = {
    name: "fake-provider",
    remainingQuota: () => quota,
    send: (message) => {
      sent.push(message);
    },
  };
  const service = factory.create(
    store,
    provider,
    () => at,
    (v) => crypto.createHash("sha256").update(v).digest("hex"),
    {
      lookup: (uids) =>
        uids.flatMap((uid) =>
          authUsers.has(uid) ? [authUsers.get(uid)!] : [],
        ),
    },
  );
  const runtime = {
    workerVersion: 4,
    authLookupReady: true,
    verifiedSender: settings.expectedSenderEmail,
    verifiedTestRecipient: settings.testRecipient,
    lastSuccessfulTestAt: "2026-11-04T00:00:00Z",
  };
  const test = () =>
    store.put("notificationOutbox", "test__admin__id", {
      eventId: "test__admin__id",
      eventType: "Test",
      createdBy: "admin",
      status: "Pending",
      deliveryState: "Idle",
      attempts: 0,
      availableAt: "2026-11-04T00:00:00Z",
      uncertain: false,
    });
  return {
    store,
    authUsers,
    sent,
    provider,
    service,
    runtime,
    test,
    setQuota: (v: number) => {
      quota = v;
    },
    advance: () => {
      at = new Date(at.getTime() + 11 * 60000);
    },
  };
}
describe("notification rules and safe email lifecycle", () => {
  it("queues only X submissions, every Reviewed, and Returned; never no-op transitions", () => {
    expect(logic.plans(audit, 24).map((p) => p.eventType)).toEqual([
      "Submitted",
    ]);
    expect(logic.plans({ ...audit, results: [] }, 24)).toEqual([]);
    expect(logic.plans({ ...audit, results: [{ value: "/" }] }, 24)).toEqual(
      [],
    );
    expect(
      logic.plans(
        { ...audit, from: "Submitted", to: "Reviewed", results: [] },
        24,
      ),
    ).toHaveLength(1);
    expect(
      logic.plans({ ...audit, from: "Submitted", to: "Returned" }, 24),
    ).toHaveLength(1);
    expect(
      logic.plans({ ...audit, from: "Returned", to: "Returned" }, 24),
    ).toEqual([]);
    expect(
      logic.plans({ ...audit, from: "Reviewed", to: "Acknowledged" }, 24),
    ).toEqual([]);
  });
  it("renders canonical data, escaped Thai/HTML, severity and an encoded app link", () => {
    const message = logic.message(
      { ...logic.plans(audit, 24)[0], eventId: "event-1" },
      audit,
      inspection,
      { items: [{ id: "item-1", order: 1, title: "Emergency switch" }] },
      routing,
      settings,
      ["review@example.com"],
    );
    expect(message.body).toContain("TD-001");
    expect(message.body).toContain("2026-11-03");
    expect(message.body).toContain("ผิดปกติ");
    expect(message.url).toBe("https://factory.example.com/inspect/doc%252F1");
    expect(message.htmlBody).not.toContain("<script>");
    expect(message.htmlBody).toContain("&lt;script&gt;");
  });
  it("creates immutable event IDs and does not recreate or resend a Sent event", () => {
    const f = fixture(),
      plan = logic.plans(audit, 24)[0];
    expect(f.service.queue(plan)).toBe(true);
    expect(f.service.queue(plan)).toBe(false);
    const row = [...f.store.rows.values()].find((r) =>
      r.name.startsWith("root/notificationOutbox/"),
    )!;
    f.service.process(row, settings, f.runtime, settings.expectedSenderEmail);
    f.service.process(
      f.store.get("notificationOutbox", row.id)!,
      settings,
      f.runtime,
      settings.expectedSenderEmail,
    );
    expect(f.sent).toHaveLength(1);
  });
  it("requires a successful matching-sender test before workflow notifications, while allowing an authorized test", () => {
    const f = fixture();
    f.service.queue(logic.plans(audit, 24)[0]);
    const row = [...f.store.rows.values()].find((r) =>
      r.name.startsWith("root/notificationOutbox/"),
    )!;
    expect(
      f.service.process(row, settings, {}, settings.expectedSenderEmail),
    ).toBe("Disabled");
    expect(f.sent).toHaveLength(0);
    f.service.process(f.test(), settings, {}, settings.expectedSenderEmail);
    expect(f.sent).toHaveLength(1);
    expect(
      f.store.get("notificationRuntime", "state")!.data.verifiedSender,
    ).toBe(settings.expectedSenderEmail);
  });
  it("allows a trusted server test only with a matching script-owner origin", () => {
    const f = fixture(),
      row = f.store.put("notificationOutbox", "test__worker__server", {
        eventId: "test__worker__server",
        eventType: "Test",
        origin: "apps-script",
        requestedByEmail: settings.expectedSenderEmail,
        createdBy: "worker",
        status: "Pending",
        deliveryState: "Idle",
        attempts: 0,
        availableAt: "2026-11-04T00:00:00Z",
        uncertain: false,
      });
    f.service.process(row, settings, {}, settings.expectedSenderEmail);
    expect(f.sent).toHaveLength(1);
  });
  it("records quota failures as Retry without invoking MailApp and bounds retries", () => {
    const f = fixture();
    f.setQuota(0);
    let row = f.test();
    f.service.process(row, settings, {}, settings.expectedSenderEmail);
    expect(f.sent).toHaveLength(0);
    expect(f.store.get("notificationOutbox", row.id)!.data.status).toBe(
      "Retry",
    );
    row = f.store.put("notificationOutbox", row.id, {
      ...row.data,
      attempts: 4,
    });
    f.service.process(row, settings, {}, settings.expectedSenderEmail);
    expect(f.store.get("notificationOutbox", row.id)!.data.status).toBe(
      "Failed",
    );
  });
  it("uses a conditional claim so competing workers cannot send the same event twice", () => {
    const f = fixture(),
      row = f.test();
    f.service.process(row, settings, {}, settings.expectedSenderEmail);
    expect(() =>
      f.service.process(row, settings, {}, settings.expectedSenderEmail),
    ).toThrow("CAS conflict");
    expect(f.sent).toHaveLength(1);
  });
  it("marks ambiguous provider failures Unknown and never automatically resends", () => {
    const f = fixture(),
      row = f.test();
    f.provider.send = () => {
      throw new Error("timeout after possible acceptance");
    };
    f.service.process(row, settings, {}, settings.expectedSenderEmail);
    const failed = f.store.get("notificationOutbox", row.id)!;
    expect(failed.data.uncertain).toBe(true);
    expect(failed.data.status).toBe("Failed");
    failed.data.status = "Retry";
    expect(
      f.service.process(failed, settings, {}, settings.expectedSenderEmail),
    ).toBe("Uncertain");
  });
  it("recovers a crash after provider success as Unknown rather than resending", () => {
    const f = fixture(),
      row = f.test();
    f.store.failSentCommit = true;
    expect(() =>
      f.service.process(row, settings, {}, settings.expectedSenderEmail),
    ).toThrow("network after send");
    expect(f.sent).toHaveLength(1);
    f.store.failSentCommit = false;
    f.advance();
    f.service.recover(f.store.get("notificationOutbox", row.id)!);
    expect(f.store.get("notificationOutbox", row.id)!.data.uncertain).toBe(
      true,
    );
    expect(f.sent).toHaveLength(1);
  });
  it("does not send legacy pending normal submissions, keeps their history, and does not mark them Sent", () => {
    const f = fixture();
    f.store.put("auditLogs", audit.id, { ...audit, results: [] });
    f.service.queue(logic.plans(audit, 24)[0]);
    const row = [...f.store.rows.values()].find((r) =>
      r.name.startsWith("root/notificationOutbox/"),
    )!;
    f.service.process(row, settings, f.runtime, settings.expectedSenderEmail);
    expect(f.sent).toHaveLength(0);
    expect(f.store.get("notificationOutbox", row.id)?.data).toMatchObject({
      status: "Failed",
      errorCode: "SUPERSEDED",
      retryAllowed: false,
    });
    expect(f.store.get("notificationLogs", row.id + "__1")).not.toBeNull();
  });
  it("requires a persisted matching status transition, never a click, failed transaction, or UI role", () => {
    for (const patch of [
      null,
      { ...audit, from: "Submitted" },
      { ...audit, revision: 500 },
      { ...audit, at: "2026-11-05T00:00:00Z" },
    ]) {
      const f = fixture();
      f.service.queue(logic.plans(audit, 24)[0]);
      if (patch) f.store.put("auditLogs", audit.id, patch);
      else f.store.rows.delete("auditLogs/" + audit.id);
      const row = [...f.store.rows.values()].find((r) =>
        r.name.startsWith("root/notificationOutbox/"),
      )!;
      f.service.process(row, settings, f.runtime, settings.expectedSenderEmail);
      expect(f.sent).toHaveLength(0);
      expect(f.store.get("notificationOutbox", row.id)?.data.status).toBe(
        "Failed",
      );
    }
  });
  it("rejects a forged test actor and never trusts client supplied recipients", () => {
    const f = fixture(),
      row = f.test();
    f.store.put("users", "admin", { active: true, admin: false });
    f.service.process(
      {
        ...row,
        data: { ...row.data, recipientEmails: ["attacker@example.com"] },
      },
      settings,
      {},
      settings.expectedSenderEmail,
    );
    expect(f.sent).toHaveLength(0);
    const g = fixture(),
      other = g.test();
    g.service.process(
      {
        ...other,
        data: { ...other.data, recipientEmails: ["attacker@example.com"] },
      },
      settings,
      {},
      settings.expectedSenderEmail,
    );
    expect(g.sent[0].to).toEqual(["test@example.com"]);
  });
});

function queuedReviewed(f: ReturnType<typeof fixture>) {
  const a = {
    ...audit,
    id: "reviewed-uid-routing",
    from: "Submitted",
    to: "Reviewed",
    results: [],
    actorUid: "rev",
  };
  f.store.put("auditLogs", a.id, a);
  f.store.put("inspections", audit.inspectionId, {
    ...inspection,
    status: "Reviewed",
    reviewedUid: "rev",
  });
  f.store.put("notificationRoutes", "machine", {
    ...routing,
    externalRecipientsEnabled: false,
  });
  const plan = logic.plans(a, 24)[0];
  f.service.queue(plan);
  return [...f.store.rows.values()].find((r) =>
    r.name.startsWith("root/notificationOutbox/"),
  )!;
}
describe("automatic Firestore-role and verified UID email delivery", () => {
  it("sends Reviewed to all eligible Acknowledgers regardless of machine, ignoring editable profiles/cache", () => {
    const f = fixture(),
      row = queuedReviewed(f);
    f.store.put("users", "other-ack", {
      active: true,
      roles: ["acknowledger"],
      machineIds: ["other-machine"],
      email: "wrong@example.com",
    });
    f.store.put("users", "no-assignment", {
      active: true,
      roles: ["acknowledger"],
      email: "everyone@example.com",
    });
    f.store.put("users", "ack", {
      active: true,
      roles: ["acknowledger"],
      machineIds: ["machine"],
      email: "forged-profile@example.com",
    });
    f.store.put("userAuthEmails", "ack", {
      email: "forged-cache@example.com",
      emailVerified: true,
      disabled: false,
    });
    f.authUsers.set("ack", {
      localId: "ack",
      email: "current-google@example.com",
      emailVerified: true,
      providerUserInfo: [
        { providerId: "google.com", email: "current-google@example.com" },
      ],
    });
    for (const uid of ["other-ack", "no-assignment"])
      f.authUsers.set(uid, {
        localId: uid,
        email: uid + "@example.com",
        emailVerified: true,
        providerUserInfo: [
          { providerId: "google.com", email: uid + "@example.com" },
        ],
      });
    f.service.process(row, settings, f.runtime, settings.expectedSenderEmail);
    expect(f.sent[0].to).toEqual([
      "current-google@example.com",
      "no-assignment@example.com",
      "other-ack@example.com",
    ]);
    expect(
      f.store.get("notificationOutbox", row.id)?.data.recipientBindings,
    ).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          uid: "ack",
          role: "acknowledger",
          machineId: "machine",
          source: "firebase-auth",
          assignment: "role",
        }),
      ]),
    );
  });
  it("does not send to revoked, inactive, pending or rejected roles even if legacy routes remain", () => {
    for (const patch of [
      { active: false },
      { approvalStatus: "pending" },
      { roles: ["reviewer"] },
      { approvalStatus: "rejected" },
    ]) {
      const f = fixture(),
        row = queuedReviewed(f);
      f.store.put("users", "ack", {
        active: true,
        roles: ["acknowledger"],
        machineIds: ["machine"],
        ...patch,
      });
      f.service.process(row, settings, f.runtime, settings.expectedSenderEmail);
      expect(f.sent).toHaveLength(0);
      expect(f.store.get("notificationOutbox", row.id)?.data.status).toBe(
        "Failed",
      );
    }
  });
  it("rejects disabled, unverified, non-Google, mismatched and missing Auth accounts without falling back to a profile email", () => {
    const invalid = [
      { disabled: true },
      { emailVerified: false },
      {
        providerUserInfo: [
          { providerId: "password", email: "ack@example.com" },
        ],
      },
      { localId: "different-uid" },
      { email: "changed@example.com" },
    ];
    for (const patch of invalid) {
      const f = fixture(),
        row = queuedReviewed(f);
      f.authUsers.set("ack", { ...f.authUsers.get("ack"), ...patch });
      f.service.process(row, settings, f.runtime, settings.expectedSenderEmail);
      expect(f.sent).toHaveLength(0);
    }
    const f = fixture(),
      row = queuedReviewed(f);
    f.authUsers.delete("ack");
    f.service.process(row, settings, f.runtime, settings.expectedSenderEmail);
    expect(f.sent).toHaveLength(0);
  });
  it("ignores old routes, backup overrides and selected UI roles for workflow delivery", () => {
    const f = fixture(),
      row = queuedReviewed(f);
    f.store.put("notificationRecipients", "ack", {
      active: false,
      delivery: "backup",
      email: "backup@example.com",
    });
    f.store.put("notificationRoutes", "machine", {
      ...routing,
      externalRecipientsEnabled: true,
      acknowledgerEmails: ["outside@example.com"],
    });
    row.data.recipientEmails = ["forged@example.com"];
    row.data.role = "reviewer";
    f.service.process(row, settings, f.runtime, settings.expectedSenderEmail);
    expect(f.sent[0].to).toEqual(["ack@example.com"]);
  });
  it("sends X to all approved reviewers, deduplicates email, and excludes unapproved or non-reviewers", () => {
    const f = fixture();
    for (const [uid, role, active, approvalStatus, email] of [
      ["rev2", "reviewer", true, "approved", "SECOND@example.com"],
      ["rev3", "reviewer", true, "approved", "second@example.com"],
      ["pending", "reviewer", true, "pending", "pending@example.com"],
      ["inactive", "reviewer", false, "approved", "inactive@example.com"],
      ["other", "operator", true, "approved", "other@example.com"],
    ] as const) {
      f.store.put("users", uid, {
        roles: [role],
        active,
        approvalStatus,
        machineIds: [],
      });
      f.authUsers.set(uid, {
        localId: uid,
        email,
        emailVerified: true,
        providerUserInfo: [{ providerId: "google.com", email }],
      });
    }
    f.service.queue(logic.plans(audit, 24)[0]);
    const row = [...f.store.rows.values()].find((r) =>
      r.name.startsWith("root/notificationOutbox/"),
    )!;
    f.service.process(row, settings, f.runtime, settings.expectedSenderEmail);
    expect(f.sent[0].to).toEqual(["review@example.com", "second@example.com"]);
    expect(f.store.get("notificationOutbox", row.id)?.data.status).toBe("Sent");
  });
  it("pages across more than 20 role accounts and never silently truncates eligible recipients", () => {
    const f = fixture();
    for (let i = 0; i < 34; i++) {
      const uid = "reviewer-" + String(i).padStart(2, "0"),
        email = uid + "@example.com";
      f.store.put("users", uid, {
        active: true,
        approvalStatus: "approved",
        roles: ["reviewer"],
      });
      f.authUsers.set(uid, {
        localId: uid,
        email,
        emailVerified: true,
        providerUserInfo: [{ providerId: "google.com", email }],
      });
    }
    f.service.queue(logic.plans(audit, 24)[0]);
    const row = [...f.store.rows.values()].find((r) =>
      r.name.startsWith("root/notificationOutbox/"),
    )!;
    f.service.process(row, settings, f.runtime, settings.expectedSenderEmail);
    expect(f.sent).toHaveLength(1);
    expect(f.sent[0].to).toHaveLength(35);
    expect(new Set(f.sent[0].to).size).toBe(35);
  });
  it("fails visibly without partial delivery when the MailApp per-message recipient limit is exceeded", () => {
    const f = fixture(),
      row = queuedReviewed(f);
    for (let i = 0; i < 50; i++) {
      const uid = "ack-" + String(i).padStart(2, "0"),
        email = uid + "@example.com";
      f.store.put("users", uid, { active: true, roles: ["acknowledger"] });
      f.authUsers.set(uid, {
        localId: uid,
        email,
        emailVerified: true,
        providerUserInfo: [{ providerId: "google.com", email }],
      });
    }
    f.service.process(row, settings, f.runtime, settings.expectedSenderEmail);
    expect(f.sent).toHaveLength(0);
    expect(f.store.get("notificationOutbox", row.id)?.data.errorCode).toBe(
      "NO_VALID_RECIPIENT",
    );
  });
  it("sends Returned only to the actual owner's current Google email by UID", () => {
    const f = fixture(),
      a = { ...audit, from: "Submitted", to: "Returned" };
    f.store.put("auditLogs", a.id, a);
    f.store.put("inspections", a.inspectionId, {
      ...inspection,
      status: "Returned",
    });
    f.store.put("users", "other-owner", { roles: ["operator"], active: true });
    f.service.queue(logic.plans(a, 24)[0]);
    const row = [...f.store.rows.values()].find((r) =>
      r.name.startsWith("root/notificationOutbox/"),
    )!;
    f.service.process(row, settings, f.runtime, settings.expectedSenderEmail);
    expect(f.sent[0].to).toEqual(["owner@example.com"]);
    expect(
      f.store.get("notificationOutbox", row.id)?.data.recipientBindings,
    ).toMatchObject([{ uid: "owner", assignment: "document-owner" }]);
  });
  it("records a missing recipient as Failed, alerts Admin, and never calls the provider", () => {
    const f = fixture(),
      row = queuedReviewed(f);
    f.store.rows.delete("users/ack");
    f.service.process(row, settings, f.runtime, settings.expectedSenderEmail);
    expect(f.sent).toHaveLength(0);
    expect(f.store.get("notificationOutbox", row.id)?.data).toMatchObject({
      status: "Failed",
      errorCode: "NO_VALID_RECIPIENT",
    });
    expect(f.store.get("notificationRuntime", "state")?.data).toMatchObject({
      adminAlertCode: "NO_VALID_RECIPIENT",
      adminAlertEventId: row.id,
    });
    expect(f.store.get("notificationLogs", row.id + "__1")?.data.status).toBe(
      "Failed",
    );
  });
  it("starts automatically without legacy workflow flags or routes, but honors emergency stop and server readiness", () => {
    const f = fixture(),
      row = queuedReviewed(f);
    f.store.rows.delete("notificationRoutes/machine");
    expect(logic.ready(settings, f.runtime, settings.expectedSenderEmail)).toBe(
      true,
    );
    expect(
      f.service.process(
        row,
        { ...settings, emergencyStop: true },
        f.runtime,
        settings.expectedSenderEmail,
      ),
    ).toBe("Disabled");
    expect(f.store.get("notificationOutbox", row.id)?.data.status).toBe(
      "Pending",
    );
    expect(
      f.service.process(
        row,
        settings,
        { ...f.runtime, workerVersion: 1 },
        settings.expectedSenderEmail,
      ),
    ).toBe("Disabled");
    f.service.process(row, settings, f.runtime, settings.expectedSenderEmail);
    expect(f.sent).toHaveLength(1);
  });
});

it("uses the server OAuth Auth lookup endpoint and fails closed on missing IAM/scopes", () => {
  let code = 200,
    body = { users: [{ localId: "ack", email: "ack@example.com" }] };
  const requests: { url: string; options: Data }[] = [];
  const sandbox = vm.createContext({
    ScriptApp: { getOAuthToken: () => "server-only-token" },
    UrlFetchApp: {
      fetch: (url: string, options: Data) => {
        requests.push({ url, options });
        return {
          getResponseCode: () => code,
          getContentText: () => JSON.stringify(body),
        };
      },
    },
  });
  vm.runInContext(
    fs.readFileSync("apps-script/FirebaseAuth.gs", "utf8"),
    sandbox,
  );
  const adapter = sandbox.NotificationAuth.create("demo-factory-inspection");
  expect(adapter.lookup(["ack"])[0].localId).toBe("ack");
  expect(requests[0].url).toBe(
    "https://identitytoolkit.googleapis.com/v1/projects/demo-factory-inspection/accounts:lookup",
  );
  expect(JSON.parse(requests[0].options.payload as string)).toEqual({
    localId: ["ack"],
  });
  expect((requests[0].options.headers as Data)["X-Goog-User-Project"]).toBe("demo-factory-inspection");
  code = 403;
  body = { users: [] };
  expect(() => adapter.lookup(["ack"])).toThrow("firebaseauth.users.get");
  body = { error: { details: [{ reason: "SERVICE_DISABLED", metadata: { secret: "do-not-log" } }] } } as unknown as typeof body;
  expect(() => adapter.lookup(["ack"])).toThrow("[SERVICE_DISABLED]");
  try { adapter.lookup(["ack"]); } catch (e) { expect(String(e)).not.toContain("do-not-log"); }
});

it("invalidates display identity caches and Auth access readiness on restore", () => {
  expect(
    restoreNotificationData("userAuthEmails", {
      userId: "ack",
      email: "old@example.com",
      emailVerified: true,
      provider: "google.com",
      disabled: false,
    }),
  ).toMatchObject({
    userId: "ack",
    email: "",
    emailVerified: false,
    provider: "",
    disabled: true,
  });
  expect(
    restoreNotificationData("notificationRuntime", { authLookupReady: true }),
  ).toMatchObject({ authLookupReady: false });
});

it("holds restored automatic workflow notifications behind the emergency stop", () => {
  expect(
    restoreNotificationData("notificationSettings", { workflowEnabled: true }),
  ).toMatchObject({ workflowEnabled: false, emergencyStop: true });
  expect(
    restoreNotificationData("notificationRuntime", {
      effectiveWorkflowEnabled: true,
    }),
  ).toMatchObject({ effectiveWorkflowEnabled: false });
});

// Execute the actual scheduled Worker as well as its injected Service.
it("uses a new event for each deliberate queued sender test", () => {
  const ids: string[] = [];
  let uuid = 0;
  const sender = "sender@example.test";
  const store = {
    get: (collection: string, id: string) => ({
      data: collection === "notificationSettings"
        ? { expectedSenderEmail: sender, testRecipient: "test@example.test" }
        : collection === "notificationRuntime" ? {} : { status: "Sent", id },
    }),
    createEvent: (id: string) => { ids.push(id); },
  };
  const sandbox = vm.createContext({
    Date, console: { log: () => undefined },
    Utilities: { getUuid: () => `run-${++uuid}` },
    PropertiesService: { getScriptProperties: () => ({ getProperty: () => JSON.stringify({ sender, eventId: "initial" }) }) },
    NotificationLogic: { config: (value: unknown) => value },
  });
  vm.runInContext(fs.readFileSync("apps-script/Worker.gs", "utf8"), sandbox);
  sandbox.notificationHash_ = (value: string) => value;
  sandbox.notificationContext_ = () => ({ store, sender, service: { process: () => undefined } });
  sandbox.sendQueuedTest();
  sandbox.sendQueuedTest();
  expect(ids).toHaveLength(2);
  expect(ids[0]).not.toBe(ids[1]);
});

it("keeps committed events during emergency stop and delivers them once after resuming, without resetting the cursor", () => {
  const f = fixture();
  f.store.put("notificationSettings", "global", {
    ...settings,
    emergencyStop: true,
  });
  f.store.put("notificationRuntime", "state", {
    ...f.runtime,
    workerVersion: 1,
    heartbeatAt: "2026-11-02T00:00:00Z",
    workflowStartedAt: audit.at,
    cursorAt: audit.at,
    cursorName: "",
  });
  const sandbox = vm.createContext({
    Date,
    console,
    NotificationLogic: context.NotificationLogic,
    NotificationRecipients: context.NotificationRecipients,
    LockService: {
      getScriptLock: () => ({
        tryLock: () => true,
        releaseLock: () => undefined,
      }),
    },
  });
  vm.runInContext(fs.readFileSync("apps-script/Worker.gs", "utf8"), sandbox);
  sandbox.notificationContext_ = () => ({
    store: f.store,
    sender: settings.expectedSenderEmail,
    auth: {
      checkAccess: () => true,
      lookup: (uids: string[]) =>
        uids.flatMap((uid) =>
          f.authUsers.has(uid) ? [f.authUsers.get(uid)!] : [],
        ),
    },
    service: f.service,
  });
  sandbox.notificationTick();
  let rows = [...f.store.rows.values()].filter((r) =>
    r.name.startsWith("root/notificationOutbox/"),
  );
  expect(rows).toHaveLength(1);
  expect(rows[0].data.status).toBe("Pending");
  expect(f.sent).toHaveLength(0);
  const cursor = f.store.get("notificationRuntime", "state")?.data.cursorName;
  f.store.patch("notificationSettings", "global", { emergencyStop: false });
  sandbox.notificationTick();
  sandbox.notificationTick();
  rows = [...f.store.rows.values()].filter((r) =>
    r.name.startsWith("root/notificationOutbox/"),
  );
  expect(rows).toHaveLength(1);
  expect(rows[0].data.status).toBe("Sent");
  expect(f.sent).toHaveLength(1);
  expect(f.store.get("notificationRuntime", "state")?.data).toMatchObject({
    workerVersion: 4,
    effectiveWorkflowEnabled: true,
    recipientHealth: { reviewer: "ready", acknowledger: "ready" },
    cursorName: cursor,
  });
});
it("advances the scheduled cursor for normal submissions without queuing or sending an email", () => {
  const f = fixture();
  f.store.put("auditLogs", audit.id, {
    ...audit,
    results: [{ itemId: "item-1", value: "/" }],
  });
  f.store.put("notificationSettings", "global", settings);
  f.store.put("notificationRuntime", "state", {
    ...f.runtime,
    heartbeatAt: "2026-11-02T00:00:00Z",
  });
  const sandbox = vm.createContext({
    Date,
    console,
    NotificationLogic: context.NotificationLogic,
    NotificationRecipients: context.NotificationRecipients,
    LockService: {
      getScriptLock: () => ({
        tryLock: () => true,
        releaseLock: () => undefined,
      }),
    },
  });
  vm.runInContext(fs.readFileSync("apps-script/Worker.gs", "utf8"), sandbox);
  sandbox.notificationContext_ = () => ({
    store: f.store,
    sender: settings.expectedSenderEmail,
    auth: {
      checkAccess: () => true,
      lookup: (uids: string[]) =>
        uids.flatMap((uid) =>
          f.authUsers.has(uid) ? [f.authUsers.get(uid)!] : [],
        ),
    },
    service: f.service,
  });
  sandbox.notificationTick();
  expect(f.sent).toHaveLength(0);
  expect(
    [...f.store.rows.values()].filter((r) =>
      r.name.startsWith("root/notificationOutbox/"),
    ),
  ).toHaveLength(0);
  expect(f.store.get("notificationRuntime", "state")?.data.cursorName).toBe(
    "root/auditLogs/" + audit.id,
  );
});

it("reports missing or unavailable role recipients without claiming they were verified", () => {
  const f = fixture();
  f.store.put("notificationSettings", "global", {
    ...settings,
    emergencyStop: true,
  });
  f.store.put("notificationRuntime", "state", {
    ...f.runtime,
    workflowStartedAt: audit.at,
    cursorAt: audit.at,
    cursorName: "",
  });
  f.authUsers.delete("rev");
  let failLookup = false;
  const sandbox = vm.createContext({
    Date,
    console,
    NotificationLogic: context.NotificationLogic,
    NotificationRecipients: context.NotificationRecipients,
    LockService: {
      getScriptLock: () => ({
        tryLock: () => true,
        releaseLock: () => undefined,
      }),
    },
  });
  vm.runInContext(fs.readFileSync("apps-script/Worker.gs", "utf8"), sandbox);
  sandbox.notificationContext_ = () => ({
    store: f.store,
    sender: settings.expectedSenderEmail,
    auth: {
      checkAccess: () => true,
      lookup: (uids: string[]) => {
        if (failLookup) throw new Error("offline");
        return uids.flatMap((uid) =>
          f.authUsers.has(uid) ? [f.authUsers.get(uid)!] : [],
        );
      },
    },
    service: f.service,
  });
  sandbox.notificationTick();
  expect(
    f.store.get("notificationRuntime", "state")?.data.recipientHealth,
  ).toEqual({ reviewer: "missing", acknowledger: "ready" });
  expect(f.sent).toHaveLength(0);
  failLookup = true;
  sandbox.notificationTick();
  expect(
    f.store.get("notificationRuntime", "state")?.data.recipientHealth,
  ).toEqual({ reviewer: "unknown", acknowledger: "unknown" });
  expect(f.sent).toHaveLength(0);
});
