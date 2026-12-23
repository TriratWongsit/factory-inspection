import { localDate } from "../src/lib/workflow";
import { receiptId } from "../src/lib/monthly-acknowledgment";
import {
  currentMonthlyReceipt,
  getMonthlyReceipt,
  getMonthlyIndex,
  monthlyIndexes,
  monthlyReceipts,
  signMonthlyInspection,
} from "../src/services/monthly-acknowledgments";
import { prepareOriginalTemplate } from "../src/lib/unified-template";
import { captureLayout } from "../src/lib/source-layout";
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
  type RulesTestEnvironment,
} from "@firebase/rules-unit-testing";
import {
  collection,
  doc,
  deleteDoc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from "firebase/firestore";
import fs from "node:fs";
import vm from "node:vm";
import { execFileSync } from "node:child_process";
import {
  newInspection,
  inspectionPage,
  saveDraft,
  transition,
  importTemplate,
  enrollOperator,
} from "../src/services/repository";
import type { Inspection, TemplateVersion, UserProfile } from "../src/types";
const shared = vi.hoisted(() => ({ db: null as unknown }));
vi.mock("../src/lib/firebase", () => ({
  database: () => shared.db,
  verifySignature: async () => {},
}));
import {
  inspectionSlot,
  requestReinspection,
  decideReinspection,
  startReinspection,
} from "../src/services/inspection-slots";
import { changeUserAccess } from "../src/services/users";
import { buildPrintProfile } from "../src/lib/print-profile";
import {
  readWorkbook,
  parseSheet,
  defaultMapping,
  hashBytes,
  suggestMapping,
  detectMetadata,
} from "../src/lib/excel";
import {
  migratePrintProfile,
  saveDraftPrintProfile,
  forkPrintVersion,
  loadPrintProfile,
} from "../src/services/print-profiles";
import { templateIdentity } from "../src/lib/identity";
import crypto from "node:crypto";
import {
  collectionNames,
  validateBackup,
  serializeValue,
} from "../scripts/backup-format.mjs";
import { Timestamp } from "firebase/firestore";
import { exportExcel } from "../src/lib/reports";
import { reportSignatures } from "../src/services/signatures";
import reference from "../src/data/reference.json";
import { signatureFixture } from "./signature-fixture";
import { originalFixture, publicFetch } from "./original-form-fixture";
import { originalExcel, sourceFormPdf } from "../src/lib/original-form";
import { PDFDocument } from "pdf-lib";
import { originalTemplateBytes } from "../src/services/template-archives";
import { referenceSignatureMapping } from "../src/lib/signature-mapping";
import {
  saveDefaultSignature,
  defaultSignature,
  inspectionSignatures,
} from "../src/services/signatures";
import { machinePhoto, saveMachinePhoto } from "../src/services/machine-photos";
let env: RulesTestEnvironment;
const recent = {
  auth_time: Math.floor(Date.now() / 1000),
  firebase: { sign_in_provider: "google.com" as const },
};
const context = (uid: string, stale = false) =>
  env
    .authenticatedContext(uid, {
      ...recent,
      ...(stale ? { auth_time: 1 } : {}),
    })
    .firestore();
const t = reference.template,
  { id: tid, ...templateData } = t;
void templateData;
const slotKey = `${t.machineId}__routine__${t.frequency}__2026-11-03`;
const id = `normal__${slotKey}`;
const results = t.items.map((i) => ({
  itemId: i.id,
  value: "/",
  minutes: i.minutes,
  note: "",
}));
const base = {
  slotId: slotKey,
  formFamily: "routine",
  inspectionType: t.frequency,
  inspectionKind: "normal",
  reinspectionRequestId: "",
  parentInspectionId: "",
  machineId: t.machineId,
  machineName: reference.machine.name,
  assetCode: t.machineId,
  templateVersionId: tid,
  ownerUid: "op",
  ownerName: "Operator",
  date: "2026-11-03",
  status: "Draft",
  results,
  revision: 0,
  reason: "",
  reviewedBy: "",
  reviewedUid: "",
  acknowledgedBy: "",
  acknowledgedUid: "",
  createdAt: serverTimestamp(),
  updatedAt: serverTimestamp(),
  submittedAt: null,
  reviewedAt: null,
  acknowledgedAt: null,
  completedAt: null,
};
async function commit(
  uid: string,
  revision: number,
  from: string,
  to: string,
  patch: Record<string, unknown> = {},
  stale = false,
) {
  const db = context(uid, stale),
    batch = writeBatch(db),
    name =
      { op: "Operator", rev: "Reviewer", ack: "Acknowledger", other: "Other" }[
        uid
      ] ?? uid;
  const signingRole =
    to === "Submitted"
      ? "operator"
      : to === "Reviewed"
        ? "reviewer"
        : to === "Acknowledged"
          ? "acknowledger"
          : null;
  let signatureId: string | null = null,
    signatureVersion: number | null = null;
  if (signingRole) {
    const prior = await getDoc(doc(db, "inspections", id)),
      versionId = `${uid}__${signingRole}__1`,
      v = (await getDoc(doc(db, "signatureVersions", versionId))).data()!;
    signatureId = `${id}_${revision}_${signingRole}`;
    signatureVersion = 1;
    patch = {
      ...patch,
      signatureRefs: {
        ...(prior.data()?.signatureRefs ?? {}),
        [signingRole]: signatureId,
      },
      signatureMappingId: tid,
    };
    batch.set(doc(db, "inspectionSignatures", signatureId), {
      inspectionId: id,
      userId: uid,
      role: signingRole,
      displayName: name,
      signatureVersion: 1,
      versionId,
      signatureImage: v.signatureImage,
      width: v.width,
      height: v.height,
      mappingId: tid,
      revision,
      signedAt: serverTimestamp(),
    });
  }
  if (to === "Returned") patch = { ...patch, signatureRefs: {} };
  const data = {
    ...base,
    ...patch,
    status: to,
    revision,
    updatedAt: serverTimestamp(),
  };
  if (["Draft", "Returned"].includes(to) && uid === "op") {
    const all = (patch.results ?? results) as typeof results;
    for (let index = 0; index < Math.ceil(all.length / 8); index++) {
      const rs = all.slice(index * 8, index * 8 + 8);
      batch.set(doc(db, "inspectionSections", `${id}_${index}`), {
        inspectionId: id,
        index,
        results: rs,
        complete: rs.every((r) => Boolean(r.value) && r.minutes > 0),
        revision,
        updatedAt: serverTimestamp(),
      });
    }
  }
  if (revision === 0) {
    batch.set(doc(db, "inspectionSlots", slotKey), {
      machineId: t.machineId,
      formFamily: "routine",
      frequency: t.frequency,
      date: base.date,
      inspectionId: id,
      status: to,
      revision,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    batch.set(doc(db, "inspections", id), data);
  } else
    batch.update(doc(db, "inspections", id), {
      ...patch,
      status: to,
      revision,
      updatedAt: serverTimestamp(),
    });
  if (revision > 0)
    batch.update(doc(db, "inspectionSlots", slotKey), {
      status: to,
      revision,
      updatedAt: serverTimestamp(),
    });
  batch.set(doc(db, "auditLogs", `${id}_${revision}`), {
    inspectionId: id,
    revision,
    from,
    to,
    actorUid: uid,
    actorName: name,
    reason: patch.reason ?? "",
    results: patch.results ?? results,
    at: serverTimestamp(),
    signatureId,
    signatureRole: signingRole,
    signatureVersion,
  });
  return batch.commit();
}
beforeAll(async () => {
  env = await initializeTestEnvironment({
    projectId: "demo-factory-inspection",
    firestore: {
      rules: fs.readFileSync("firestore.rules", "utf8"),
      host: "127.0.0.1",
      port: 8080,
    },
  });
}, 30000);
beforeEach(async () => {
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async (c) => {
    const db = c.firestore();
    await setDoc(doc(db, "inspectionControl", "uniqueness"), {
      state: "ready",
    });
    for (const [uid, roles, admin, name] of [
      ["op", ["operator"], false, "Operator"],
      ["rev", ["reviewer"], false, "Reviewer"],
      ["ack", ["acknowledger"], false, "Acknowledger"],
      ["other", ["operator"], false, "Other"],
      ["admin", [], true, "Admin"],
    ] as const)
      await setDoc(doc(db, "users", uid), { roles, admin, name, active: true });
    await setDoc(doc(db, "accessControl", "admins"), {
      count: 1,
      targetUid: "admin",
      auditId: "bootstrap",
      updatedBy: "worker",
      updatedAt: serverTimestamp(),
    });
    const { id: mid, ...machine } = reference.machine;
    await setDoc(doc(db, "machines", mid), {
      ...machine,
      updatedAt: serverTimestamp(),
    });
  });
  await env.withSecurityRulesDisabled(async (c) => {
    const { id: ignored, ...data } = t;
    void ignored;
    await setDoc(doc(c.firestore(), "templateVersions", tid), {
      ...data,
      createdAt: serverTimestamp(),
    });
  });
  await env.withSecurityRulesDisabled(async (c) => {
    const db = c.firestore(),
      { id: mapId, ...mapping } = referenceSignatureMapping(
        t as TemplateVersion,
      );
    await setDoc(doc(db, "signatureMappings", mapId), {
      ...mapping,
      createdAt: serverTimestamp(),
    });
    for (const [uid, role, name] of [
      ["op", "operator", "Operator"],
      ["rev", "reviewer", "Reviewer"],
      ["ack", "acknowledger", "Acknowledger"],
      ["other", "operator", "Other"],
    ] as const) {
      const versionId = `${uid}__${role}__1`;
      await setDoc(doc(db, "signatureVersions", versionId), {
        ...signatureFixture(
          role === "reviewer" ? 1 : role === "acknowledger" ? 2 : 0,
        ),
        userId: uid,
        role,
        displayName: name,
        signatureVersion: 1,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      await setDoc(doc(db, "signatureDefaults", `${uid}__${role}`), {
        userId: uid,
        role,
        displayName: name,
        signatureVersion: 1,
        versionId,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  });
});
afterAll(async () => {
  await env?.cleanup();
});
it("signs 20 reviewed and 20 acknowledged documents with per-document audit and safe retries", async () => {
  const drafts = Array.from({ length: 20 }, (_, index) => {
    const date = `2026-10-${String(index + 1).padStart(2, "0")}`;
    return {
      ...base,
      id: `bulk-${index}`,
      date,
      slotId: `${t.machineId}__routine__${t.frequency}__${date}`,
      status: "Submitted",
      revision: 1,
      signatureRefs: {},
      signatureMappingId: tid,
    } as unknown as import("../src/types").Inspection;
  });
  await env.withSecurityRulesDisabled(async (c) => {
    for (const { id: documentId, ...data } of drafts) {
      await setDoc(doc(c.firestore(), "inspections", documentId), data);
      await setDoc(doc(c.firestore(), "inspectionSlots", data.slotId!), {
        machineId: data.machineId,
        formFamily: "routine",
        frequency: t.frequency,
        date: data.date,
        inspectionId: documentId,
        status: "Submitted",
        revision: 1,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  });
  const reviewer: UserProfile = {
    uid: "rev",
    name: "Reviewer",
    roles: ["reviewer"],
    active: true,
    admin: false,
  };
  const acknowledger: UserProfile = {
    uid: "ack",
    name: "Acknowledger",
    roles: ["acknowledger"],
    active: true,
    admin: false,
  };
  shared.db = context("rev");
  const raced = await Promise.allSettled(
    [0, 1].map(() =>
      transition(drafts[0], "Reviewed", reviewer, t as TemplateVersion, "", {
        interactive: false,
        strictRevision: true,
      }),
    ),
  );
  expect(
    raced.some((result) => result.status === "fulfilled" && result.value === 2),
  ).toBe(true);
  for (const d of drafts.slice(1))
    expect(
      await transition(d, "Reviewed", reviewer, t as TemplateVersion, "", {
        interactive: false,
        strictRevision: true,
      }),
    ).toBe(2);
  // An ambiguous response may be retried by the same signer, without a new
  // revision, snapshot or audit. A different signer cannot claim it.
  expect(
    await transition(
      drafts[0],
      "Reviewed",
      reviewer,
      t as TemplateVersion,
      "",
      { interactive: false, strictRevision: true },
    ),
  ).toBe(2);
  await expect(
    transition(
      drafts[0],
      "Reviewed",
      { ...reviewer, uid: "other", name: "Other" },
      t as TemplateVersion,
      "",
      { strictRevision: true },
    ),
  ).rejects.toThrow("เอกสารนี้มีผู้ดำเนินการแล้ว");
  const reviewed = await Promise.all(
    drafts.map(
      async (d) =>
        ({
          ...(await getDoc(doc(context("rev"), "inspections", d.id))).data(),
          id: d.id,
        }) as import("../src/types").Inspection,
    ),
  );
  shared.db = context("ack");
  for (const d of reviewed)
    expect(
      await transition(
        d,
        "Acknowledged",
        acknowledger,
        t as TemplateVersion,
        "",
        { interactive: false, strictRevision: true },
      ),
    ).toBe(3);
  for (const d of drafts) {
    const signed = (
      await getDoc(doc(context("ack"), "inspections", d.id))
    ).data()!;
    expect(signed.status).toBe("Acknowledged");
    expect(signed.results).toEqual(results);
    for (const [revision, role, uid] of [
      [2, "reviewer", "rev"],
      [3, "acknowledger", "ack"],
    ] as const) {
      expect(
        (
          await getDoc(
            doc(
              context("ack"),
              "inspectionSignatures",
              `${d.id}_${revision}_${role}`,
            ),
          )
        ).data(),
      ).toMatchObject({ userId: uid, role, revision });
      expect(
        (
          await getDoc(doc(context("ack"), "auditLogs", `${d.id}_${revision}`))
        ).data(),
      ).toMatchObject({ actorUid: uid, signatureRole: role, revision });
    }
  }
}, 60000);
describe("Firestore production authorization", () => {
  it("starts a new inspection only on an edition the series allows", async () => {
    const pointer = (data: Record<string, unknown>) =>
      env.withSecurityRulesDisabled((c) =>
        setDoc(doc(c.firestore(), "activeTemplateVersions", `${t.machineId}__routine__${t.frequency}`), {
          machineId: t.machineId, formFamily: "routine", frequency: t.frequency, ...data,
        }),
      );
    await pointer({ versionId: "other-edition" });
    await assertFails(commit("op", 0, "", "Draft"));
    await pointer({ versionId: "other-edition", versionIds: ["other-edition", tid] });
    await assertSucceeds(commit("op", 0, "", "Draft"));
  });
  it("stores a machine photo separately, lets members read it, and rejects unauthorized changes", async () => {
    const admin: UserProfile = {
      uid: "admin",
      name: "Admin",
      admin: true,
      active: true,
      roles: [],
    };
    const id = reference.machine.id;
    const image = "data:image/jpeg;base64," + "/9j/" + "AA==";
    shared.db = context("admin");
    await saveMachinePhoto(id, image, admin);
    expect(await machinePhoto(id)).toBe(image);
    await assertSucceeds(
      getDocs(query(collection(context("admin"), "machinePhotos"), limit(100))),
    );

    shared.db = context("op");
    expect(await machinePhoto(id)).toBe(image);
    await assertFails(
      getDocs(query(collection(context("op"), "machinePhotos"), limit(100))),
    );
    const fields = { image, updatedAt: serverTimestamp() };
    await assertFails(
      setDoc(doc(context("op"), "machinePhotos", id), {
        ...fields,
        updatedBy: "op",
      }),
    );
    await assertFails(
      getDoc(
        doc(env.unauthenticatedContext().firestore(), "machinePhotos", id),
      ),
    );
    await assertFails(
      setDoc(doc(context("admin", true), "machinePhotos", id), {
        ...fields,
        updatedBy: "admin",
      }),
    );
    await assertFails(
      setDoc(doc(context("admin"), "machinePhotos", "missing"), {
        ...fields,
        updatedBy: "admin",
      }),
    );
    await assertFails(
      setDoc(doc(context("admin"), "machinePhotos", id), {
        ...fields,
        updatedBy: "admin",
        image: "data:image/svg+xml;base64,AAAA",
      }),
    );
    await assertFails(
      setDoc(doc(context("admin"), "machinePhotos", id), {
        ...fields,
        updatedBy: "admin",
        image: "data:image/jpeg;base64," + "A".repeat(260000),
      }),
    );
    expect(await machinePhoto(id)).toBe(image);
  });
  const registration = {
    name: "New operator",
    roles: [],
    admin: false,
    active: false,
    approvalStatus: "pending",
    department: "",
    machineIds: [],
  };
  const newGoogle = (uid: string) =>
    env
      .authenticatedContext(uid, {
        ...recent,
        email: `${uid}@example.com`,
        email_verified: true,
      })
      .firestore();

  it("registers Google users as pending without access and preserves the registration on refresh", async () => {
    const db = newGoogle("new-google");
    shared.db = db;
    await assertFails(getDoc(doc(db, "machines", t.machineId)));
    expect(
      await enrollOperator(
        "new-google",
        "New operator",
        "new-google@example.com",
      ),
    ).toMatchObject({ ...registration, uid: "new-google" });
    await assertFails(getDoc(doc(db, "machines", t.machineId)));
    expect(
      await enrollOperator(
        "new-google",
        "Changed name",
        "new-google@example.com",
      ),
    ).toMatchObject({ ...registration, uid: "new-google" });
    await assertFails(
      updateDoc(doc(db, "users", "new-google"), {
        active: true,
        roles: ["operator"],
        approvalStatus: "approved",
      }),
    );
  });
  it("rejects privileged, forged and unverified self-registration", async () => {
    const db = newGoogle("signup-attempt");
    for (const patch of [
      { admin: true },
      { roles: ["reviewer"] },
      { roles: ["acknowledger"] },
      { roles: ["operator", "reviewer"] },
      { extra: "injected" },
      { active: false },
    ])
      await assertFails(
        setDoc(doc(db, "users", "signup-attempt"), {
          ...registration,
          ...patch,
        }),
      );
    await assertFails(setDoc(doc(db, "users", "someone-else"), registration));
    await assertFails(
      setDoc(
        doc(env.unauthenticatedContext().firestore(), "users", "unsigned"),
        registration,
      ),
    );
    await assertFails(
      setDoc(
        doc(
          env
            .authenticatedContext("unverified", {
              ...recent,
              email_verified: false,
            })
            .firestore(),
          "users",
          "unverified",
        ),
        registration,
      ),
    );
    await assertFails(
      setDoc(
        doc(
          env
            .authenticatedContext("anonymous", {
              email_verified: true,
              firebase: { sign_in_provider: "anonymous" },
            })
            .firestore(),
          "users",
          "anonymous",
        ),
        registration,
      ),
    );
  });

  it("preserves existing administrator permissions and disabled accounts during enrollment", async () => {
    shared.db = context("admin");
    expect(await enrollOperator("admin", "Replacement")).toMatchObject({
      name: "Admin",
      admin: true,
      roles: [],
    });
    await env.withSecurityRulesDisabled(async (c) =>
      setDoc(doc(c.firestore(), "users", "disabled-google"), {
        ...registration,
        active: false,
      }),
    );
    const db = newGoogle("disabled-google");
    shared.db = db;
    expect(await enrollOperator("disabled-google", "New name")).toMatchObject({
      active: false,
    });
    await assertFails(
      setDoc(doc(db, "users", "disabled-google"), registration),
    );
    await assertFails(getDoc(doc(db, "machines", t.machineId)));
  });
  it("allows admin approvals and role edits only with atomic access audit and counter", async () => {
    shared.db = newGoogle("pending-employee");
    await enrollOperator(
      "pending-employee",
      "Employee",
      "pending-employee@example.com",
    );
    shared.db = context("admin");
    const actor: UserProfile = {
      uid: "admin",
      name: "Admin",
      roles: [],
      active: true,
      admin: true,
    };
    const target: UserProfile = {
      uid: "pending-employee",
      name: "Employee",
      email: "pending-employee@example.com",
      roles: ["operator", "reviewer"],
      admin: false,
      active: true,
      approvalStatus: "approved",
      department: "Packing",
      machineIds: [t.machineId],
    };
    await changeUserAccess(actor, target);
    expect(
      (await getDoc(doc(context("admin"), "users", target.uid))).data(),
    ).toMatchObject({ roles: ["operator", "reviewer"], active: true });
    expect(
      (
        await getDocs(
          query(collection(context("admin"), "userAccessLogs"), limit(100)),
        )
      ).size,
    ).toBe(1);
    await assertFails(
      updateDoc(doc(context("admin"), "users", target.uid), {
        roles: ["acknowledger"],
      }),
    );
    await changeUserAccess(actor, { ...target, active: false });
    await assertFails(
      getDoc(doc(context(target.uid), "machines", t.machineId)),
    );
    await assertFails(
      updateDoc(doc(context("admin", true), "users", target.uid), {
        active: true,
      }),
    );
  });
  it("prevents last-admin removal including forged count and parallel demotion", async () => {
    const actor: UserProfile = {
      uid: "admin",
      name: "Admin",
      roles: [],
      active: true,
      admin: true,
    };
    shared.db = context("admin");
    await expect(
      changeUserAccess(actor, { ...actor, admin: false }),
    ).rejects.toThrow("คนสุดท้าย");
    await assertFails(
      updateDoc(doc(context("admin"), "accessControl", "admins"), {
        count: 99,
      }),
    );
    shared.db = context("admin");
    await changeUserAccess(actor, {
      uid: "other",
      name: "Other",
      roles: [],
      admin: true,
      active: true,
      approvalStatus: "approved",
    });
    // A valid transaction can remove one of two admins, but never the remaining one.
    await changeUserAccess(actor, { ...actor, admin: false });
    shared.db = context("other");
    await expect(
      changeUserAccess(
        { uid: "other", name: "Other", roles: [], admin: true, active: true },
        { uid: "other", name: "Other", roles: [], admin: false, active: true },
      ),
    ).rejects.toThrow("คนสุดท้าย");
    expect(
      (await getDoc(doc(context("other"), "accessControl", "admins"))).data()
        ?.count,
    ).toBe(1);
  });
  it("registers the first private signature with real service transactions for all three roles", async () => {
    for (const role of ["operator", "reviewer", "acknowledger"] as const) {
      const uid = `fresh-${role}`;
      await env.withSecurityRulesDisabled(async (c) => {
        await setDoc(doc(c.firestore(), "users", uid), {
          name: uid,
          roles: [role],
          active: true,
          admin: false,
        });
      });
      shared.db = context(uid);
      const profile: UserProfile = {
        uid,
        name: uid,
        roles: [role],
        active: true,
        admin: false,
      };
      expect(await defaultSignature(uid, role)).toBeNull();
      await saveDefaultSignature(profile, role, signatureFixture());
      const loaded = await defaultSignature(uid, role);
      expect(loaded?.signatureVersion).toBe(1);
      expect(loaded?.signatureImage).toBe(signatureFixture().signatureImage);
      expect(loaded?.userId).toBe(uid);
    }
  });
  it("rejects unauthenticated access and role self-escalation", async () => {
    await assertFails(
      getDoc(
        doc(env.unauthenticatedContext().firestore(), "machines", t.machineId),
      ),
    );
    await assertFails(
      updateDoc(doc(context("op"), "users", "op"), {
        admin: true,
        roles: ["reviewer"],
      }),
    );
  });
  it("enforces the one-hour boundary for signing but not ordinary draft writes", async () => {
    await commit("op", 0, "", "Draft");
    const uid = "op",
      staleDb = env
        .authenticatedContext(uid, {
          ...recent,
          auth_time: Math.floor(Date.now() / 1000) - 3601,
        })
        .firestore();
    shared.db = staleDb;
    const draft = (await getDoc(doc(staleDb, "inspections", id))).data()!;
    await saveDraft(
      { ...draft, id } as unknown as import("../src/types").Inspection,
      {
        uid,
        name: "Operator",
        roles: ["operator"],
        admin: false,
        active: true,
      },
      t as TemplateVersion,
    );
    const img = signatureFixture();
    await assertFails(
      saveDefaultSignature(
        {
          uid,
          name: "Operator",
          roles: ["operator"],
          admin: false,
          active: true,
        },
        "operator",
        img,
      ),
    );
    const recentDb = env
      .authenticatedContext(uid, {
        ...recent,
        auth_time: Math.floor(Date.now() / 1000) - 3570,
      })
      .firestore();
    shared.db = recentDb;
    await saveDefaultSignature(
      {
        uid,
        name: "Operator",
        roles: ["operator"],
        admin: false,
        active: true,
      },
      "operator",
      img,
    );
    shared.db = env
      .authenticatedContext(uid, {
        ...recent,
        auth_time: Math.floor(Date.now() / 1000) - 120,
      })
      .firestore();
    const saved = (
      await getDoc(
        doc(shared.db as ReturnType<typeof context>, "inspections", id),
      )
    ).data()!;
    await transition(
      { ...saved, id } as unknown as import("../src/types").Inspection,
      "Submitted",
      {
        uid,
        name: "Operator",
        roles: ["operator"],
        admin: false,
        active: true,
      },
      t as TemplateVersion,
    );
    expect(
      (
        await getDoc(
          doc(shared.db as ReturnType<typeof context>, "auditLogs", `${id}_2`),
        )
      ).data(),
    ).toMatchObject({
      to: "Submitted",
      signatureRole: "operator",
      signatureVersion: 2,
    });
  });
  it("rejects future auth_time and a fresh non-Google provider on signature writes", async () => {
    const actor: UserProfile = {
      uid: "op",
      name: "Operator",
      roles: ["operator"],
      admin: false,
      active: true,
    };
    for (const claims of [
      {
        auth_time: Math.floor(Date.now() / 1000) + 3600,
        firebase: { sign_in_provider: "google.com" },
      },
      {
        auth_time: Math.floor(Date.now() / 1000),
        firebase: { sign_in_provider: "password" },
      },
    ] as const) {
      shared.db = env.authenticatedContext("op", claims).firestore();
      await assertFails(
        saveDefaultSignature(actor, "operator", signatureFixture()),
      );
    }
  });
  it.each([16, 32])(
    "saves %i results without minute fields, including partial X notes, within Rules expression limits",
    async (count) => {
      const form: TemplateVersion = {
        ...(t as TemplateVersion),
        id: `qa-no-minutes-${count}`,
        items: Array.from({ length: count }, (_, i) => ({
          ...t.items[i % t.items.length],
          id: `item-${i}`,
          order: i + 1,
        })),
      };
      await env.withSecurityRulesDisabled((c) =>
        setDoc(doc(c.firestore(), "templateVersions", form.id), form),
      );
      const actor: UserProfile = {
        uid: "op",
        name: "Operator",
        roles: ["operator"],
        admin: false,
        active: true,
      };
      shared.db = context("op");
      const d = newInspection(reference.machine, form, actor, "2026-11-07");
      d.revision = await saveDraft(d, actor, form);
      d.results[0] = {
        itemId: form.items[0].id,
        value: "X",
        note: "มีเสียงดังผิดปกติบริเวณมอเตอร์",
      };
      d.revision = await saveDraft(d, actor, form);
      expect(d.revision).toBe(1);
      expect(
        (await getDoc(doc(context("op"), "inspections", d.id))).data()
          ?.results[0].note,
      ).toBe(d.results[0].note);
    },
  );
  it("saves a partial X for the original Robot template and approved profile", async () => {
    await env.withSecurityRulesDisabled(async (c) =>
      updateDoc(doc(c.firestore(), "users", "op"), {
        approvalStatus: "approved",
      }),
    );
    const actor: UserProfile = {
      uid: "op",
      name: "Operator",
      roles: ["operator"],
      admin: false,
      active: true,
    };
    shared.db = context("op");
    const form = t as TemplateVersion;
    const d = newInspection(reference.machine, form, actor, "2026-11-07");
    d.revision = await saveDraft(d, actor, form);
    d.results[0] = {
      ...d.results[0],
      value: "X",
      note: "มีเสียงดังผิดปกติบริเวณมอเตอร์",
    };
    d.revision = await saveDraft(d, actor, form);
    expect(d.revision).toBe(1);
  });
  it("creates a real 16-result draft only with matching audit", async () => {
    await assertSucceeds(commit("op", 0, "", "Draft"));
    await assertSucceeds(getDoc(doc(context("op"), "inspections", id)));
  });
  it("rejects missing audit, spoofed owner, and forged signatures", async () => {
    await assertFails(setDoc(doc(context("op"), "inspections", id), base));
    await assertFails(commit("other", 0, "", "Draft"));
    await assertFails(commit("op", 0, "", "Draft", { reviewedBy: "Forged" }));
  });
  it("rejects result ID tampering and missing abnormal note", async () => {
    await assertFails(
      commit("op", 0, "", "Draft", {
        results: results.map((r, i) =>
          i === 15 ? { ...r, itemId: "fake" } : r,
        ),
      }),
    );
    await assertFails(
      commit("op", 0, "", "Draft", {
        results: results.map((r, i) =>
          i === 0 ? { ...r, value: "X", note: "" } : r,
        ),
      }),
    );
  });
  it("blocks submission of incomplete draft and stale authentication", async () => {
    const partial = results.map((r, i) =>
      i === 0 ? { ...r, value: "", minutes: 0 } : r,
    );
    await assertSucceeds(commit("op", 0, "", "Draft", { results: partial }));
    await assertFails(
      commit("op", 1, "Draft", "Submitted", {
        results: partial,
        submittedAt: serverTimestamp(),
      }),
    );
    await assertFails(
      commit(
        "op",
        1,
        "Draft",
        "Submitted",
        { submittedAt: serverTimestamp() },
        true,
      ),
    );
  });
  it("enforces full Draft → Submitted → Reviewed → Acknowledged → Completed workflow", async () => {
    await assertSucceeds(commit("op", 0, "", "Draft"));
    await assertSucceeds(
      commit("op", 1, "Draft", "Submitted", { submittedAt: serverTimestamp() }),
    );
    await assertFails(
      updateDoc(doc(context("op"), "inspections", id), { results: [] }),
    );
    await assertSucceeds(
      commit("rev", 2, "Submitted", "Reviewed", {
        reviewedBy: "Reviewer",
        reviewedUid: "rev",
        reviewedAt: serverTimestamp(),
      }),
    );
    await assertSucceeds(
      commit("ack", 3, "Reviewed", "Acknowledged", {
        acknowledgedBy: "Acknowledger",
        acknowledgedUid: "ack",
        acknowledgedAt: serverTimestamp(),
      }),
    );
    await assertSucceeds(
      commit("ack", 4, "Acknowledged", "Completed", {
        completedAt: serverTimestamp(),
      }),
    );
    await assertFails(
      commit("ack", 4, "Acknowledged", "Completed", {
        completedAt: serverTimestamp(),
      }),
    );
  });
  it("supports return, editable returned draft, and resubmission", async () => {
    await commit("op", 0, "", "Draft");
    await commit("op", 1, "Draft", "Submitted", {
      submittedAt: serverTimestamp(),
    });
    await assertFails(commit("rev", 2, "Submitted", "Returned"));
    await assertSucceeds(
      commit("rev", 2, "Submitted", "Returned", { reason: "Please correct" }),
    );
    await assertSucceeds(
      commit("op", 3, "Returned", "Returned", {
        reason: "Please correct",
        results,
      }),
    );
    await assertSucceeds(
      commit("op", 4, "Returned", "Submitted", {
        reason: "Please correct",
        submittedAt: serverTimestamp(),
      }),
    );
  });
  it("prevents another operator reading the document and permits filtered history", async () => {
    await commit("op", 0, "", "Draft");
    await assertFails(getDoc(doc(context("other"), "inspections", id)));
    await assertFails(
      getDocs(query(collection(context("op"), "inspections"), limit(50))),
    );
    await assertSucceeds(
      getDocs(
        query(
          collection(context("op"), "inspections"),
          where("ownerUid", "==", "op"),
          limit(50),
        ),
      ),
    );
    await assertFails(getDoc(doc(context("ack"), "inspections", id)));
  });
  it("keeps audit logs and template versions immutable", async () => {
    await commit("op", 0, "", "Draft");
    await assertFails(
      updateDoc(doc(context("op"), "auditLogs", `${id}_0`), {
        actorName: "fake",
      }),
    );
    await assertFails(
      updateDoc(doc(context("admin"), "templateVersions", tid), {
        company: "fake",
      }),
    );
  });
  it("rejects revision conflicts and unauthorized master data changes", async () => {
    await commit("op", 0, "", "Draft");
    await assertFails(commit("op", 0, "", "Draft"));
    await assertFails(
      updateDoc(doc(context("op"), "machines", t.machineId), {
        name: "fake",
        updatedAt: serverTimestamp(),
      }),
    );
  });
  it("runs actual repository save, transition and revision-conflict operations", async () => {
    shared.db = context("op");
    const p: UserProfile = {
      uid: "op",
      name: "Operator",
      roles: ["operator"],
      admin: false,
      active: true,
    };
    const draft = newInspection(
      reference.machine,
      t as TemplateVersion,
      p,
      "2026-11-03",
    );
    draft.results = results.map((r) => ({ ...r, value: "/" as const }));
    const rev = await saveDraft(draft, p, t as TemplateVersion);
    expect(rev).toBe(0);
    await expect(saveDraft(draft, p, t as TemplateVersion)).rejects.toThrow(
      "อุปกรณ์อื่น",
    );
    draft.revision = rev;
    expect(await transition(draft, "Submitted", p, t as TemplateVersion)).toBe(
      1,
    );
  });
  it("imports a new immutable version atomically and rejects duplicates", async () => {
    shared.db = context("admin");
    const p: UserProfile = {
      uid: "admin",
      name: "Admin",
      roles: [],
      admin: true,
      active: true,
    };
    const form = {
      ...t,
      version: "2",
      sourceHash: "a".repeat(64),
      printProfile: "unverified",
    } as TemplateVersion;
    const imported = await importTemplate(reference.machine, form, p);
    expect(imported).toContain("__2");
    await expect(importTemplate(reference.machine, form, p)).rejects.toThrow(
      "นำเข้าไฟล์นี้แล้ว",
    );
  });
  it("replaces the active Bottle Washer form and retains historical inspections and exact workbook bytes", async () => {
    await env.withSecurityRulesDisabled(async (c) => {
      await setDoc(doc(c.firestore(), "users", "admin"), {
        name: "Admin",
        roles: [],
        active: true,
        admin: true,
      });
    });
    shared.db = context("admin");
    const actor: UserProfile = {
      uid: "admin",
      name: "Admin",
      roles: [],
      active: true,
      admin: true,
    };
    const name = "OSP-FM-MA-07_Bottle Washer_(รายวัน,สัปดาห์,เดือน).xls";
    const oldName = "MA-07 Washer.xls";
    const oldBytes = Uint8Array.from(
      fs.readFileSync("../MA-02/" + oldName),
    ).buffer;
    const oldBook = readWorkbook(oldBytes);
    const oldSheet = "Washer_2024";
    const oldWorksheet = oldBook.Sheets[oldSheet];
    const previous = prepareOriginalTemplate(
      oldBook,
      oldSheet,
      {
        ...detectMetadata(oldWorksheet),
        name: "Bottle Washer",
        assetCode: "TD-1900000124",
        version: "1",
        company: "QA",
        department: "ฝ่ายผลิต",
        frequency: "daily",
      },
      suggestMapping(oldWorksheet),
      oldBytes,
      await hashBytes(oldBytes),
      oldName,
    );
    await importTemplate(
      previous.machine,
      previous.template,
      actor,
      previous.profile,
      previous.chunks,
    );
    const operator: UserProfile = {
      uid: "op",
      roles: ["operator"],
      name: "Operator",
      active: true,
      admin: false,
    };
    await env.withSecurityRulesDisabled(async (c) => {
      await setDoc(doc(c.firestore(), "users", operator.uid), {
        roles: operator.roles,
        active: true,
        admin: false,
        name: operator.name,
      });
    });
    shared.db = context(operator.uid);
    const historical = newInspection(
      previous.machine,
      previous.template,
      operator,
      "2026-11-22",
    );
    historical.revision = await saveDraft(
      historical,
      operator,
      previous.template,
    );
    shared.db = context("admin");
    const bytes = Uint8Array.from(
      fs.readFileSync("source-forms/ma07-2568/" + name),
    ).buffer;
    const book = readWorkbook(bytes);
    const sheet = "op_รายวัน";
    const form = prepareOriginalTemplate(
      book,
      sheet,
      {
        ...detectMetadata(book.Sheets[sheet]),
        name: "Bottle Washer",
        assetCode: "TD-1900000124",
        version: "2568",
        company: "QA",
        department: "ฝ่ายผลิต",
        frequency: "daily",
      },
      suggestMapping(book.Sheets[sheet]),
      bytes,
      await hashBytes(bytes),
      name,
    );
    expect(form.template.items).toHaveLength(13);
    expect(form.template.items[0].minutes).toBe(0);
    const templateId = await importTemplate(
      form.machine,
      form.template,
      actor,
      form.profile,
      form.chunks,
    );
    expect(
      (await getDoc(doc(context("admin"), "machines", form.machine.id))).data()
        ?.templateVersionId,
    ).toBe(templateId);
    expect(
      Buffer.from((await originalTemplateBytes(form.profile)) ?? []).equals(
        Buffer.from(bytes),
      ),
    ).toBe(true);
    expect(
      Buffer.from((await originalTemplateBytes(previous.profile)) ?? []).equals(
        Buffer.from(oldBytes),
      ),
    ).toBe(true);
    shared.db = context(operator.uid);
    historical.revision = await saveDraft(
      historical,
      operator,
      previous.template,
    );
    const outdated = newInspection(
      previous.machine,
      previous.template,
      operator,
      "2026-11-21",
    );
    await expect(
      saveDraft(outdated, operator, previous.template),
    ).rejects.toThrow();
    expect(
      (
        await getDoc(doc(context(operator.uid), "inspections", historical.id))
      ).data()?.templateVersionId,
    ).toBe(previous.template.id);
    const technician: UserProfile = {
      uid: "tech",
      roles: ["technician"],
      name: "Technician",
      active: true,
      admin: false,
    };
    await env.withSecurityRulesDisabled(async (c) => {
      const db = c.firestore();
      await setDoc(doc(db, "users", technician.uid), {
        roles: technician.roles,
        active: true,
        admin: false,
        name: technician.name,
      });
    });
    shared.db = context(technician.uid);
    const signature = signatureFixture();
    await saveDefaultSignature(technician, "operator", signature);
    const draft = newInspection(
      form.machine,
      form.template,
      technician,
      "2026-11-23",
    );
    draft.results = draft.results.map((row) => ({ ...row, value: "/" }));
    // An OP daily form is not a technician form: a technician-only account cannot start it.
    await assertFails(saveDraft(draft, technician, form.template));
    technician.roles = ["operator", "technician"];
    await env.withSecurityRulesDisabled(async (c) => {
      await updateDoc(doc(c.firestore(), "users", technician.uid), {
        roles: technician.roles,
      });
    });
    draft.revision = await saveDraft(draft, technician, form.template);
    await transition(draft, "Submitted", technician, form.template);
    const saved = await getDoc(
      doc(context(technician.uid), "inspections", draft.id),
    );
    expect(saved.data()?.status).toBe("Submitted");
    expect(saved.data()?.templateVersionId).toBe(templateId);
    expect(saved.data()?.signatureRefs.operator).toBeTruthy();
  });
  it.skipIf(!process.env.FACTORYCHECK_OFFICE_QA_OUT)(
    "prints completed 2568 OP and MT forms with their saved signature snapshots",
    async () => {
      const actor: UserProfile = {
        uid: "admin",
        name: "Admin",
        admin: true,
        active: true,
        roles: [],
      };
      const filename = "OSP-FM-MA-07_Bottle Washer_(รายวัน,สัปดาห์,เดือน).xls";
      const raw = Uint8Array.from(
        fs.readFileSync("source-forms/ma07-2568/" + filename),
      ).buffer;
      const workbook = readWorkbook(raw);
      const { officeReportPlan } = await import("../src/lib/office-report");
      for (const [sheet, audience, frequency, result] of [
        ["op_รายวัน", "production", "daily", "OP"],
        ["MT_รายเดือน", "maintenance", "monthly", "MT"],
      ] as const) {
        const { machine, template, profile, chunks } = prepareOriginalTemplate(
          workbook,
          sheet,
          {
            ...detectMetadata(workbook.Sheets[sheet]),
            name: "Bottle Washer",
            assetCode: "TD-1900000124",
            version: "2568",
            company: "QA",
            department: "QA",
            audience,
            frequency,
          },
          suggestMapping(workbook.Sheets[sheet]),
          raw,
          await hashBytes(raw),
          filename,
        );
        shared.db = context("admin");
        await importTemplate(machine, template, actor, profile, chunks);
        const role = audience === "maintenance" ? "technician" : "operator";
        const wrong = role === "technician" ? "operator" : "technician";
        const setRole = (accountRole: "operator" | "technician") =>
          env.withSecurityRulesDisabled(async (c) => {
            await updateDoc(doc(c.firestore(), "users", "op"), {
              roles: [accountRole],
            });
          });
        await setRole(wrong);
        const submitter: UserProfile = {
          uid: "op",
          name: "Operator",
          admin: false,
          active: true,
          roles: [role],
        };
        shared.db = context("op");
        const draft = newInspection(machine, template, submitter, "2026-11-03");
        draft.results = draft.results.map((r, index) => ({
          ...r,
          value: index === 0 ? "X" : "/",
          note: index === 0 ? "ทดสอบเอกสารปี 68" : "",
        }));
        await expect(
          saveDraft(draft, { ...submitter, roles: [wrong] }, template),
        ).rejects.toThrow();
        await setRole(role);
        draft.revision = await saveDraft(draft, submitter, template);
        await transition(draft, "Submitted", submitter, template);
        for (const [uid, name, nextRole, status] of [
          ["rev", "Reviewer", "reviewer", "Reviewed"],
          ["ack", "Acknowledger", "acknowledger", "Acknowledged"],
          ["ack", "Acknowledger", "acknowledger", "Completed"],
        ] as const) {
          shared.db = context(uid);
          const current = {
            ...(
              await getDoc(doc(context(uid), "inspections", draft.id))
            ).data(),
            id: draft.id,
          } as unknown as import("../src/types").Inspection;
          await transition(
            current,
            status,
            { uid, name, admin: false, active: true, roles: [nextRole] },
            template,
          );
        }
        shared.db = context("admin");
        const current = {
          ...(
            await getDoc(doc(context("admin"), "inspections", draft.id))
          ).data(),
          id: draft.id,
        } as unknown as import("../src/types").Inspection;
        const snapshots = await reportSignatures([current]);
        expect(current.status).toBe("Completed");
        expect(Object.keys(snapshots[current.id])).toHaveLength(3);
        const payload = officeReportPlan([current], template, "2026-11", {
          profile,
          byInspection: snapshots,
        });
        expect(payload.signatures.length).toBeGreaterThanOrEqual(3);
        const response = await fetch(
          "http://127.0.0.1:5190/__factorycheck/office-report",
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(payload),
          },
        );
        if (!response.ok) throw Error(await response.text());
        const pdf = await PDFDocument.load(await response.arrayBuffer());
        expect(pdf.getPageCount()).toBeGreaterThan(0);
        const { StandardFonts, rgb } = await import("pdf-lib");
        const font = await pdf.embedFont(StandardFonts.HelveticaBold);
        for (const page of pdf.getPages()) {
          expect([page.getWidth(), page.getHeight()]).toEqual([1008, 612]);
          page.drawText("TEST ONLY - SAMPLE SIGNATURES", {
            x: 15,
            y: 6,
            size: 8,
            font,
            color: rgb(0.36, 0.16, 0.22),
          });
        }
        fs.writeFileSync(
          process.env.FACTORYCHECK_OFFICE_QA_OUT +
            "/FactoryCheck-2568-" +
            result +
            "-Washer-signed.pdf",
          await pdf.save(),
        );
      }
    },
  );
  it("imports Robot once with its ready profile/mapping and rejects the same file even with a different version", async () => {
    await env.clearFirestore();
    await env.withSecurityRulesDisabled(async (c) => {
      await setDoc(doc(c.firestore(), "users", "admin"), {
        name: "Admin",
        roles: [],
        active: true,
        admin: true,
      });
    });
    shared.db = context("admin");
    const actor: UserProfile = {
      uid: "admin",
      name: "Admin",
      roles: [],
      admin: true,
      active: true,
    };
    const bytes = fs.readFileSync("docs/legacy/templates/robot-original.xls"),
      book = readWorkbook(
        bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length),
      );
    const profile = buildPrintProfile(
      t as TemplateVersion,
      reference.machine,
      captureLayout(book, t.sheetName),
    );
    const imported = await importTemplate(
      reference.machine,
      t as TemplateVersion,
      actor,
      profile,
    );
    for (const name of [
      "machines",
      "templateVersions",
      "printProfiles",
      "signatureMappings",
      "importJobs",
      "importSources",
    ]) {
      const rows = await getDocs(
        query(collection(context("admin"), name), limit(100)),
      );
      expect(rows.size).toBe(1);
    }
    expect(
      (await getDoc(doc(context("admin"), "printProfiles", imported))).data(),
    ).toMatchObject({ status: "Ready", renderer: "robot-ma07" });
    await expect(
      importTemplate(
        reference.machine,
        { ...t, version: "99" } as TemplateVersion,
        actor,
        profile,
      ),
    ).rejects.toThrow("นำเข้าไฟล์นี้แล้ว");
    await assertFails(
      updateDoc(doc(context("admin"), "printProfiles", imported), {
        layoutJson: "{}",
        updatedBy: "admin",
        updatedAt: serverTimestamp(),
      }),
    );
    await assertFails(
      updateDoc(doc(context("op"), "printProfiles", imported), {
        layoutJson: "{}",
      }),
    );
  });
  it("recovers an already-imported footer-only draft without rewriting it or its signatures", async () => {
    const f = await originalFixture("MA-07 กดไส้กล่อง.xls"),
      l = JSON.parse(f.profile.layoutJson);
    l.mapping.issues = ["ไม่มีช่อง operator หน้า 2"];
    const old = {
      ...f.profile,
      status: "Print Setup Required" as const,
      renderer: "excel-draft" as const,
      layoutJson: JSON.stringify(l),
    };
    const admin: UserProfile = {
      uid: "admin",
      name: "Admin",
      roles: [],
      admin: true,
      active: true,
    };
    shared.db = context("admin");
    await importTemplate(f.machine, f.template, admin, old, f.chunks);
    const before = (
      await getDoc(doc(context("admin"), "printProfiles", f.template.id))
    ).data();
    const priorFetch = globalThis.fetch;
    try {
      globalThis.fetch = publicFetch;
      const effective = await loadPrintProfile(f.template);
      expect(effective).toMatchObject({
        status: "Ready",
        renderer: "source-sheet",
      });
      expect(
        (
          await getDoc(doc(context("admin"), "printProfiles", f.template.id))
        ).data(),
      ).toEqual(before);
      const operator: UserProfile = {
        uid: "op",
        name: "Operator",
        roles: ["operator"],
        admin: false,
        active: true,
      };
      shared.db = context("op");
      const d = newInspection(f.machine, f.template, operator, "2026-11-03");
      d.results = d.results.map((r) => ({ ...r, value: "/" }));
      d.revision = await saveDraft(d, operator, f.template);
      await transition(d, "Submitted", operator, f.template);
      const saved = {
        ...(await getDoc(doc(context("op"), "inspections", d.id))).data(),
        id: d.id,
      } as unknown as import("../src/types").Inspection;
      expect(saved.signatureMappingId).toBe("");
      const receipts = await reportSignatures([saved]);
      const snapshotBefore = { ...receipts[d.id].operator };
      const pdf = await sourceFormPdf([saved], f.template, "2026-11", {
        profile: effective!,
        byInspection: receipts,
      });
      expect((await PDFDocument.load(pdf)).getPageCount()).toBe(1);
      const bytes = await originalExcel([saved], f.template, "2026-11", {
        profile: effective!,
        byInspection: receipts,
        originalBytes: await originalTemplateBytes(effective!),
      });
      const { default: ExcelJS } = await import("exceljs");
      const wb = new ExcelJS.Workbook();
      await wb.xlsx.load(bytes as never);
      expect(wb.worksheets).toHaveLength(1);
      expect(wb.worksheets[0].getImages()).toHaveLength(2);
      expect((await reportSignatures([saved]))[d.id].operator).toEqual(
        snapshotBefore,
      );
    } finally {
      globalThis.fetch = priorFetch;
    }
  });
  it.each([
    "MA-07 Erector.xls",
    "MA-07 Palletizer.XLS",
    "MA-07 Washer.xls",
    "native.xlsx",
  ])(
    "imports %s once, inspects, signs, previews and exports from its saved archive",
    async (file) => {
      const baseline = await originalFixture(
        file === "native.xlsx" ? "MA-07 Erector.xls" : file,
      );
      const f =
        file === "native.xlsx"
          ? await originalFixture(
              file,
              new Uint8Array(
                (await originalExcel(
                  [],
                  baseline.template,
                  "2026-11",
                  baseline.context,
                )) as ArrayBuffer,
              ),
            )
          : baseline;
      const form = f.template;
      if (file === "MA-07 Washer.xls") expect(f.chunks).toHaveLength(2);
      const actor: UserProfile = {
        uid: "admin",
        name: "Admin",
        roles: [],
        admin: true,
        active: true,
      };
      shared.db = context("admin");
      await expect(
        importTemplate(f.machine, form, actor, f.profile, f.chunks.slice(1)),
      ).rejects.toThrow("ไม่ครบ");
      expect(
        (
          await getDoc(doc(context("admin"), "templateVersions", form.id))
        ).exists(),
      ).toBe(false);
      await importTemplate(f.machine, form, actor, f.profile, f.chunks);
      expect(
        (await getDoc(doc(context("admin"), "machines", f.machine.id))).data()
          ?.printStatus,
      ).toBe("Ready");
      expect(await originalTemplateBytes(f.profile)).toEqual(
        new Uint8Array(f.raw),
      );
      await expect(
        importTemplate(f.machine, form, actor, f.profile, f.chunks),
      ).rejects.toThrow("นำเข้าไฟล์นี้แล้ว");
      const operator: UserProfile = {
        uid: "op",
        name: "Operator",
        roles: ["operator"],
        admin: false,
        active: true,
      };
      shared.db = context("op");
      const d = newInspection(f.machine, form, operator, "2026-11-03");
      d.results = d.results.map((r) => ({ ...r, value: "/" }));
      expect(d.results.every((r) => !("minutes" in r))).toBe(true);
      d.revision = await saveDraft(d, operator, form);
      d.revision = await transition(d, "Submitted", operator, form);
      for (const [uid, role, to] of [
        ["rev", "reviewer", "Reviewed"],
        ["ack", "acknowledger", "Acknowledged"],
        ["ack", "acknowledger", "Completed"],
      ] as const) {
        const saved = {
          ...(await getDoc(doc(context(uid), "inspections", d.id))).data(),
          id: d.id,
        } as unknown as import("../src/types").Inspection;
        shared.db = context(uid);
        await transition(
          saved,
          to,
          {
            uid,
            name: uid === "rev" ? "Reviewer" : "Acknowledger",
            roles: [role],
            admin: false,
            active: true,
          },
          form,
        );
      }
      shared.db = context("admin");
      const completed = {
        ...(await getDoc(doc(context("admin"), "inspections", d.id))).data(),
        id: d.id,
      } as unknown as import("../src/types").Inspection;
      const byInspection = await reportSignatures([completed]);
      expect(byInspection[d.id].operator?.mappingId).toBe(form.id);
      const bytes = await exportExcel(
        [completed],
        form,
        "2026-11",
        undefined,
        undefined,
        {
          profile: f.profile,
          byInspection,
          originalBytes: await originalTemplateBytes(f.profile),
        },
      );
      const { default: ExcelJS } = await import("exceljs");
      const wb = new ExcelJS.Workbook();
      await wb.xlsx.load(bytes as never);
      expect(wb.worksheets.map((s) => s.name)).toEqual([form.sheetName]);
      expect(wb.worksheets[0].getImages()).toHaveLength(10);
      const fetchBefore = globalThis.fetch;
      try {
        globalThis.fetch = publicFetch;
        const preview = await sourceFormPdf([completed], form, "2026-11", {
          profile: f.profile,
          byInspection,
        });
        expect((await PDFDocument.load(preview)).getPageCount()).toBe(2);
      } finally {
        globalThis.fetch = fetchBefore;
      }
      await assertFails(
        updateDoc(doc(context("admin"), "templateChunks", form.id + "__0"), {
          data: "AAAA",
        }),
      );
      await assertFails(
        setDoc(doc(context("op"), "templateChunks", "forged__0"), {
          ...f.chunks[0],
          createdBy: "op",
          createdAt: serverTimestamp(),
        }),
      );
      await assertFails(
        setDoc(doc(context("admin"), "templateChunks", "forged__0"), {
          ...f.chunks[0],
          templateVersionId: "forged",
          sourceHash: "0".repeat(64),
          createdBy: "admin",
          createdAt: serverTimestamp(),
        }),
      );
      await assertFails(
        updateDoc(doc(context("admin"), "printProfiles", form.id), {
          layoutJson: "{}",
          updatedBy: "admin",
          updatedAt: serverTimestamp(),
        }),
      );
    },
  );
  it("imports another real machine atomically, permits the signed workflow before print setup, and keeps old snapshots on profile edits", async () => {
    const bytes = fs.readFileSync("../MA-02/MA-07 Erector.xls"),
      book = readWorkbook(
        bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length),
      ),
      sheet = book.SheetNames.find(
        (_, i) => !book.Workbook?.Sheets?.[i]?.Hidden,
      )!,
      meta = detectMetadata(book.Sheets[sheet]);
    const form: TemplateVersion = {
      ...(t as TemplateVersion),
      id: "",
      machineId: meta.assetCode,
      formCode: meta.formCode,
      sheetName: sheet,
      sourceHash: crypto.createHash("sha256").update(bytes).digest("hex"),
      sourceFile: "MA-07 Erector.xls",
      company: meta.company,
      items: parseSheet(book.Sheets[sheet], defaultMapping),
      printProfile: "unverified",
    };
    form.id = templateIdentity(form);
    form.printProfileId = form.id;
    const machine = {
      id: form.machineId,
      assetCode: form.machineId,
      name: meta.name || "Erector",
      department: "บรรจุ",
      active: true,
      templateVersionId: form.id,
    };
    const actor: UserProfile = {
        uid: "admin",
        name: "Admin",
        roles: [],
        admin: true,
        active: true,
      },
      profile = buildPrintProfile(form, machine, {
        ...captureLayout(book, sheet),
        features: ["วัตถุทดสอบที่ยังไม่รองรับ"],
      });
    shared.db = context("admin");
    await importTemplate(machine, form, actor, profile);
    expect(
      (await getDoc(doc(context("admin"), "machines", machine.id))).data(),
    ).toMatchObject({ printStatus: "Print Setup Required" });
    const draft = newInspection(
      machine,
      form,
      {
        uid: "op",
        name: "Operator",
        roles: ["operator"],
        admin: false,
        active: true,
      },
      "2026-11-03",
    );
    draft.results = draft.results.map((r) => ({
      ...r,
      value: "/",
      minutes: 1,
    }));
    shared.db = context("op");
    draft.revision = await saveDraft(
      draft,
      {
        uid: "op",
        name: "Operator",
        roles: ["operator"],
        admin: false,
        active: true,
      },
      form,
    );
    draft.revision = await transition(
      draft,
      "Submitted",
      {
        uid: "op",
        name: "Operator",
        roles: ["operator"],
        admin: false,
        active: true,
      },
      form,
    );
    const snapshot = await getDoc(
      doc(context("op"), "inspectionSignatures", `${draft.id}_1_operator`),
    );
    expect(snapshot.data()).toMatchObject({
      mappingId: "",
      userId: "op",
      signatureVersion: 1,
    });
    const submitted = {
      ...(await getDoc(doc(context("op"), "inspections", draft.id))).data(),
      id: draft.id,
    } as unknown as import("../src/types").Inspection;
    shared.db = context("rev");
    await transition(
      submitted,
      "Reviewed",
      {
        uid: "rev",
        name: "Reviewer",
        roles: ["reviewer"],
        admin: false,
        active: true,
      },
      form,
    );
    const reviewedDoc = {
      ...(await getDoc(doc(context("rev"), "inspections", draft.id))).data(),
      id: draft.id,
    } as unknown as import("../src/types").Inspection;
    shared.db = context("ack");
    const acknowledger: UserProfile = {
      uid: "ack",
      name: "Acknowledger",
      roles: ["acknowledger"],
      admin: false,
      active: true,
    };
    await transition(reviewedDoc, "Acknowledged", acknowledger, form);
    const acknowledged = {
      ...(await getDoc(doc(context("ack"), "inspections", draft.id))).data(),
      id: draft.id,
    } as unknown as import("../src/types").Inspection;
    await transition(acknowledged, "Completed", acknowledger, form);
    shared.db = context("admin");
    const layout = JSON.parse(profile.layoutJson);
    layout.offsetX = 20;
    await saveDraftPrintProfile(
      { ...profile, layoutJson: JSON.stringify(layout) },
      actor,
    );
    expect(
      (
        await getDoc(
          doc(context("op"), "inspectionSignatures", `${draft.id}_1_operator`),
        )
      ).data(),
    ).toEqual(snapshot.data());
    await assertFails(
      updateDoc(doc(context("admin"), "printProfiles", form.id), {
        status: "Ready",
        updatedAt: serverTimestamp(),
        updatedBy: "admin",
      }),
    );
    const collections: Record<string, unknown[]> = {};
    for (const name of collectionNames) {
      const rows = await getDocs(
        query(collection(context("admin"), name), limit(100)),
      );
      collections[name] = rows.docs.map((d) => ({
        id: d.id,
        data: serializeValue(d.data(), (v) => v instanceof Timestamp),
      }));
    }
    expect(() =>
      validateBackup({
        format: "factorycheck-backup",
        version: 3,
        projectId: "demo-factory-inspection",
        exportedAt: new Date().toISOString(),
        collections,
      }),
    ).not.toThrow();
    const reviewed = {
      ...(await getDoc(doc(context("admin"), "inspections", draft.id))).data(),
      id: draft.id,
    } as unknown as import("../src/types").Inspection;
    await expect(
      exportExcel(
        [reviewed],
        form,
        "2026-11",
        undefined,
        await reportSignatures([reviewed]),
        { profile, byInspection: await reportSignatures([reviewed]) },
      ),
    ).rejects.toThrow("วัตถุทดสอบที่ยังไม่รองรับ");
    const next = await forkPrintVersion(form, "2", actor);
    expect(next).not.toBe(form.id);
    expect(
      (await getDoc(doc(context("op"), "inspections", draft.id))).data()
        ?.templateVersionId,
    ).toBe(form.id);
  });
  it("deduplicates concurrent import requests through an atomic file/sheet identity", async () => {
    shared.db = context("admin");
    const actor: UserProfile = {
      uid: "admin",
      name: "Admin",
      roles: [],
      admin: true,
      active: true,
    };
    const form = {
      ...t,
      version: "race",
      sourceHash: "b".repeat(64),
      printProfile: "unverified",
    } as TemplateVersion;
    const outcomes = await Promise.allSettled([
      importTemplate(reference.machine, form, actor),
      importTemplate(reference.machine, form, actor),
    ]);
    expect(outcomes.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(outcomes.filter((r) => r.status === "rejected")).toHaveLength(1);
    const versions = await getDocs(
      query(
        collection(context("admin"), "templateVersions"),
        where("sourceHash", "==", form.sourceHash),
        limit(100),
      ),
    );
    expect(versions.size).toBe(1);
  });
  it("rejects an incomplete unified import atomically and leaves no machine or version behind", async () => {
    const machine = "TD-INCOMPLETE",
      version = templateIdentity({ ...t, machineId: machine, version: "1" });
    const db = context("admin"),
      batch = writeBatch(db);
    const { id: ignored, ...data } = t;
    void ignored;
    batch.set(doc(db, "templateVersions", version), {
      ...data,
      machineId: machine,
      printProfileId: version,
      createdAt: serverTimestamp(),
    });
    batch.set(doc(db, "machines", machine), {
      name: "Incomplete",
      assetCode: machine,
      department: "Test",
      active: true,
      templateVersionId: version,
      printProfileId: version,
      printStatus: "Ready",
      updatedAt: serverTimestamp(),
    });
    await assertFails(batch.commit());
    expect((await getDoc(doc(db, "machines", machine))).exists()).toBe(false);
    expect((await getDoc(doc(db, "templateVersions", version))).exists()).toBe(
      false,
    );
  });
  it("migrates existing template links create-only without changing signed documents or mapping", async () => {
    await commit("op", 0, "", "Draft");
    await commit("op", 1, "Draft", "Submitted", {
      submittedAt: serverTimestamp(),
    });
    const docBefore = (
        await getDoc(doc(context("admin"), "inspections", id))
      ).data(),
      mapBefore = (
        await getDoc(doc(context("admin"), "signatureMappings", tid))
      ).data(),
      templateBefore = (
        await getDoc(doc(context("admin"), "templateVersions", tid))
      ).data();
    shared.db = context("admin");
    const actor: UserProfile = {
      uid: "admin",
      name: "Admin",
      roles: [],
      admin: true,
      active: true,
    };
    await migratePrintProfile(t as TemplateVersion, actor);
    await migratePrintProfile(t as TemplateVersion, actor);
    expect(
      (await getDoc(doc(context("admin"), "inspections", id))).data(),
    ).toEqual(docBefore);
    expect(
      (await getDoc(doc(context("admin"), "signatureMappings", tid))).data(),
    ).toEqual(mapBefore);
    expect(
      (await getDoc(doc(context("admin"), "templateVersions", tid))).data(),
    ).toEqual(templateBefore);
    expect(
      (await getDoc(doc(context("admin"), "machines", t.machineId))).data(),
    ).toMatchObject({ printProfileId: tid, printStatus: "Ready" });
  });
  it("validates all 32 results in four bounded sections without rule expression overflow", async () => {
    const expanded = Array.from({ length: 32 }, (_, i) => ({
      ...t.items[i % 16],
      id: `item-${i + 1}`,
      order: i + 1,
    }));
    await env.withSecurityRulesDisabled(async (c) => {
      await updateDoc(doc(c.firestore(), "templateVersions", tid), {
        items: expanded,
      });
    });
    const rs = expanded.map((i) => ({
      itemId: i.id,
      value: "/",
      minutes: 2,
      note: "",
    }));
    await assertSucceeds(commit("op", 0, "", "Draft", { results: rs }));
    await assertSucceeds(
      commit("op", 1, "Draft", "Submitted", {
        results: rs,
        submittedAt: serverTimestamp(),
      }),
    );
    await assertSucceeds(
      commit("rev", 2, "Submitted", "Reviewed", {
        results: rs,
        reviewedUid: "rev",
        reviewedBy: "Reviewer",
        reviewedAt: serverTimestamp(),
      }),
    );
    await assertSucceeds(
      commit("ack", 3, "Reviewed", "Acknowledged", {
        results: rs,
        acknowledgedUid: "ack",
        acknowledgedBy: "Acknowledger",
        acknowledgedAt: serverTimestamp(),
      }),
    );
    await assertSucceeds(
      commit("ack", 4, "Acknowledged", "Completed", {
        results: rs,
        completedAt: serverTimestamp(),
      }),
    );
  });
  it("round-trips a signed database backup through dry-run and create-only restore", async () => {
    await commit("op", 0, "", "Draft");
    await commit("op", 1, "Draft", "Submitted", {
      submittedAt: serverTimestamp(),
    });
    await commit("rev", 2, "Submitted", "Reviewed", {
      reviewedBy: "Reviewer",
      reviewedUid: "rev",
      reviewedAt: serverTimestamp(),
    });
    await commit("ack", 3, "Reviewed", "Acknowledged", {
      acknowledgedBy: "Acknowledger",
      acknowledgedUid: "ack",
      acknowledgedAt: serverTimestamp(),
    });
    await commit("ack", 4, "Acknowledged", "Completed", {
      completedAt: serverTimestamp(),
    });
    await env.withSecurityRulesDisabled(async (c) => {
      const db = c.firestore();
      await setDoc(doc(db, "notificationSettings", "global"), {
        workflowEnabled: true,
        expectedSenderEmail: "sender@example.com",
        testRecipient: "test@example.com",
        appBaseUrl: "https://factory.example.com",
        overdueHours: 24,
      });
      await setDoc(doc(db, "notificationRuntime", "state"), {
        verifiedSender: "sender@example.com",
        verifiedTestRecipient: "test@example.com",
        workerVersion: 2,
        lastSuccessfulTestAt: serverTimestamp(),
      });
      await setDoc(doc(db, "notificationOutbox", "pending-mail"), {
        eventId: "pending-mail",
        eventType: "Test",
        status: "Pending",
        deliveryState: "Sending",
        attempts: 1,
        uncertain: false,
        retryAllowed: true,
        createdAt: serverTimestamp(),
      });
      await setDoc(doc(db, "notificationOutbox", "sent-mail"), {
        eventId: "sent-mail",
        eventType: "Test",
        status: "Sent",
        deliveryState: "Idle",
        attempts: 1,
        uncertain: false,
        retryAllowed: false,
        createdAt: serverTimestamp(),
      });
      await setDoc(doc(db, "notificationLogs", "sent-mail__1"), {
        eventId: "sent-mail",
        attempt: 1,
        status: "Sent",
        at: serverTimestamp(),
      });
    });
    for (const name of collectionNames) {
      await assertSucceeds(
        getDocs(query(collection(context("admin"), name), limit(100))),
      );
    }
    await assertFails(
      getDocs(query(collection(context("op"), "accessControl"), limit(100))),
    );
    await assertFails(getDocs(collection(context("admin"), "accessControl")));
    const path = fs.mkdtempSync("/tmp/factory-backup-test-") + "/backup.json";
    const run = (script: string, args: string[] = []) =>
      execFileSync(process.execPath, [`scripts/${script}.mjs`, ...args], {
        env: {
          ...process.env,
          FIRESTORE_EMULATOR_HOST: "127.0.0.1:8080",
          FIREBASE_PROJECT_ID: "demo-factory-inspection",
        },
        encoding: "utf8",
        timeout: 15000,
      });
    expect(run("backup", ["--out", path])).toContain("Saved");
    await env.clearFirestore();
    expect(run("restore", ["--file", path])).toContain("DRY RUN");
    expect(
      run("restore", [
        "--file",
        path,
        "--apply",
        "--confirm-project",
        "demo-factory-inspection",
      ]),
    ).toContain("Restore complete");
    await assertSucceeds(getDoc(doc(context("op"), "inspections", id)));
    const restored = (
      await getDoc(
        doc(context("op"), "inspectionSignatures", `${id}_1_operator`),
      )
    ).data()!;
    expect(restored.signatureImage).toBe(signatureFixture().signatureImage);
    expect(restored.signatureVersion).toBe(1);
    const restoredSettings = (
      await getDoc(doc(context("admin"), "notificationSettings", "global"))
    ).data()!;
    const restoredRuntime = (
      await getDoc(doc(context("admin"), "notificationRuntime", "state"))
    ).data()!;
    const held = (
      await getDoc(doc(context("admin"), "notificationOutbox", "pending-mail"))
    ).data()!;
    expect(restoredSettings.workflowEnabled).toBe(false);
    expect(restoredRuntime.lastSuccessfulTestAt).toBeNull();
    expect(held.status).toBe("Failed");
    expect(held.uncertain).toBe(true);
    expect(held.retryAcknowledgedDuplicateRisk).toBe(false);
    expect(
      (
        await getDoc(doc(context("admin"), "notificationOutbox", "sent-mail"))
      ).data()!.status,
    ).toBe("Sent");
    expect(
      (
        await getDoc(doc(context("admin"), "notificationLogs", "sent-mail__1"))
      ).data()!.status,
    ).toBe("Sent");

    expect(() =>
      run("restore", [
        "--file",
        path,
        "--apply",
        "--confirm-project",
        "demo-factory-inspection",
      ]),
    ).toThrow();
  });
  it("keeps a signed snapshot unchanged after replacing the default signature and after refresh", async () => {
    shared.db = context("op");
    const p: UserProfile = {
      uid: "op",
      name: "Operator",
      roles: ["operator"],
      admin: false,
      active: true,
    };
    const d = newInspection(
      reference.machine,
      t as TemplateVersion,
      p,
      "2026-11-03",
    );
    d.results = results.map((r) => ({ ...r, value: "/" as const }));
    d.revision = await saveDraft(d, p, t as TemplateVersion);
    await transition(d, "Submitted", p, t as TemplateVersion);
    const saved = {
      ...(await getDoc(doc(context("op"), "inspections", id))).data(),
      id,
    } as import("../src/types").Inspection;
    const old = (await inspectionSignatures(saved)).operator!;
    await saveDefaultSignature(p, "operator", signatureFixture(3));
    expect((await defaultSignature("op", "operator"))?.signatureVersion).toBe(
      2,
    );
    const refreshed = (await inspectionSignatures(saved)).operator!;
    expect(refreshed.signatureVersion).toBe(1);
    expect(refreshed.signatureImage).toBe(old.signatureImage);
    expect(refreshed.signatureImage).not.toBe(
      signatureFixture(3).signatureImage,
    );
  });
  it("denies reading another master, updating a snapshot, and placing another role signature", async () => {
    await assertFails(
      getDoc(doc(context("rev"), "signatureVersions", "op__operator__1")),
    );
    await assertFails(
      getDoc(doc(context("rev"), "signatureDefaults", "op__operator")),
    );
    await commit("op", 0, "", "Draft");
    await commit("op", 1, "Draft", "Submitted", {
      submittedAt: serverTimestamp(),
    });
    await assertFails(
      updateDoc(
        doc(context("op"), "inspectionSignatures", `${id}_1_operator`),
        { signatureImage: signatureFixture(2).signatureImage },
      ),
    );
    const snap = (
      await getDoc(
        doc(context("op"), "inspectionSignatures", `${id}_1_operator`),
      )
    ).data()!;
    await assertFails(
      setDoc(doc(context("op"), "inspectionSignatures", `${id}_2_reviewer`), {
        ...snap,
        role: "reviewer",
        revision: 2,
        userId: "rev",
      }),
    );
  });
  it("rejects an atomic approval that substitutes another person's image and rejects immutable master or mapping edits", async () => {
    await commit("op", 0, "", "Draft");
    await commit("op", 1, "Draft", "Submitted", {
      submittedAt: serverTimestamp(),
    });
    const db = context("rev"),
      batch = writeBatch(db),
      signatureId = `${id}_2_reviewer`;
    batch.update(doc(db, "inspections", id), {
      status: "Reviewed",
      revision: 2,
      reviewedBy: "Reviewer",
      reviewedUid: "rev",
      reviewedAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
      signatureRefs: { operator: `${id}_1_operator`, reviewer: signatureId },
      signatureMappingId: tid,
    });
    batch.set(doc(db, "inspectionSignatures", signatureId), {
      ...signatureFixture(),
      inspectionId: id,
      userId: "rev",
      role: "reviewer",
      displayName: "Reviewer",
      signatureVersion: 1,
      versionId: "rev__reviewer__1",
      mappingId: tid,
      revision: 2,
      signedAt: serverTimestamp(),
    });
    batch.set(doc(db, "auditLogs", `${id}_2`), {
      inspectionId: id,
      revision: 2,
      from: "Submitted",
      to: "Reviewed",
      actorUid: "rev",
      actorName: "Reviewer",
      reason: "",
      results,
      at: serverTimestamp(),
      signatureId,
      signatureRole: "reviewer",
      signatureVersion: 1,
    });
    await assertFails(batch.commit());
    expect((await getDoc(doc(db, "inspections", id))).data()!.status).toBe(
      "Submitted",
    );
    expect(
      (await getDoc(doc(db, "inspectionSignatures", signatureId))).exists(),
    ).toBe(false);
    await assertFails(
      updateDoc(doc(context("op"), "signatureVersions", "op__operator__1"), {
        ...signatureFixture(4),
      }),
    );
    await assertFails(
      updateDoc(doc(context("rev"), "signatureDefaults", "op__operator"), {
        versionId: "rev__reviewer__1",
      }),
    );
    await assertFails(
      updateDoc(doc(context("admin"), "signatureMappings", tid), {
        firstDayX: 1,
      }),
    );
  });
  it("requires a snapshot and matching audit to approve, and rejects oversized signatures and stale registration", async () => {
    await commit("op", 0, "", "Draft");
    await commit("op", 1, "Draft", "Submitted", {
      submittedAt: serverTimestamp(),
    });
    await assertFails(
      updateDoc(doc(context("rev"), "inspections", id), {
        status: "Reviewed",
        revision: 2,
        reviewedBy: "Reviewer",
        reviewedUid: "rev",
        reviewedAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      }),
    );
    shared.db = context("op", true);
    await expect(
      saveDefaultSignature(
        {
          uid: "op",
          name: "Operator",
          roles: ["operator"],
          admin: false,
          active: true,
        },
        "operator",
        signatureFixture(2),
      ),
    ).rejects.toThrow();
    shared.db = context("op");
    await expect(
      saveDefaultSignature(
        {
          uid: "op",
          name: "Operator",
          roles: ["operator"],
          admin: false,
          active: true,
        },
        "operator",
        {
          ...signatureFixture(),
          signatureImage: "data:image/png;base64," + "a".repeat(40000),
        },
      ),
    ).rejects.toThrow("24 KB");
  });
  it("clears active signatures on return, preserves historic receipt, and creates a fresh receipt on resubmission", async () => {
    await commit("op", 0, "", "Draft");
    await commit("op", 1, "Draft", "Submitted", {
      submittedAt: serverTimestamp(),
    });
    await commit("rev", 2, "Submitted", "Returned", { reason: "Correct this" });
    const returned = (
      await getDoc(doc(context("op"), "inspections", id))
    ).data()!;
    expect(returned.signatureRefs).toEqual({});
    await assertSucceeds(
      getDoc(doc(context("op"), "inspectionSignatures", `${id}_1_operator`)),
    );
    await commit("op", 3, "Returned", "Submitted", {
      reason: "Correct this",
      submittedAt: serverTimestamp(),
    });
    const submitted = (
      await getDoc(doc(context("op"), "inspections", id))
    ).data()!;
    expect(submitted.signatureRefs.operator).toBe(`${id}_3_operator`);
  });
});

describe("notification authorization", () => {
  const settings = () => ({
    workflowEnabled: false,
    expectedSenderEmail: "sender@example.com",
    testRecipient: "test@example.com",
    appBaseUrl: "https://factory.example.com",
    overdueHours: 24,
    updatedAt: serverTimestamp(),
    updatedBy: "admin",
  });
  async function testRequest(
    uid: string,
    eventId: string,
    extra: Record<string, unknown> = {},
  ) {
    const db = context(uid),
      batch = writeBatch(db);
    batch.set(doc(db, "notificationOutbox", eventId), {
      eventId,
      eventType: "Test",
      inspectionId: "",
      sourceRevision: -1,
      auditId: "",
      sourceStatus: "",
      sourceAt: "",
      createdBy: uid,
      status: "Pending",
      deliveryState: "Idle",
      attempts: 0,
      uncertain: false,
      retryAllowed: true,
      createdAt: serverTimestamp(),
      availableAt: serverTimestamp(),
      ...extra,
    });
    batch.set(doc(db, "notificationTestLimits", uid), {
      lastRequestedAt: serverTimestamp(),
      updatedBy: uid,
      lastEventId: eventId,
    });
    return batch.commit();
  }
  it("allows fresh authenticated admins to configure recipients, but rejects role selection and stale auth", async () => {
    await assertSucceeds(
      setDoc(
        doc(context("admin"), "notificationSettings", "global"),
        settings(),
      ),
    );
    await assertFails(
      setDoc(doc(context("op"), "notificationSettings", "global"), {
        ...settings(),
        updatedBy: "op",
      }),
    );
    await assertFails(
      setDoc(
        doc(context("admin", true), "notificationSettings", "global"),
        settings(),
      ),
    );
    await assertFails(
      getDoc(doc(context("op"), "notificationSettings", "global")),
    );
  });
  it("allows Admin emergency control without manual recipient proofs, keeps legacy workers off and runtime server-only", async () => {
    const config = {
      ...settings(),
      notificationMode: "automatic-role",
      emergencyStop: false,
    };
    await assertSucceeds(
      setDoc(doc(context("admin"), "notificationSettings", "global"), config),
    );
    await assertSucceeds(
      updateDoc(doc(context("admin"), "notificationSettings", "global"), {
        emergencyStop: true,
        updatedAt: serverTimestamp(),
      }),
    );
    await assertFails(
      setDoc(doc(context("admin"), "notificationSettings", "global"), {
        ...config,
        workflowEnabled: true,
      }),
    );
    await assertFails(
      setDoc(doc(context("admin"), "notificationSettings", "global"), {
        ...config,
        emergencyStop: "false",
      }),
    );
    await assertFails(
      setDoc(doc(context("admin"), "notificationSettings", "global"), {
        ...config,
        notificationMode: "manual",
      }),
    );
    await assertFails(
      setDoc(doc(context("op"), "notificationSettings", "global"), {
        ...config,
        updatedBy: "op",
      }),
    );
    await assertFails(
      setDoc(doc(context("admin"), "notificationRuntime", "state"), {
        workerVersion: 4,
        authLookupReady: true,
        effectiveWorkflowEnabled: true,
      }),
    );
  });
  it("accepts only the signed user's verified Google email, not an admin edit or another UID", async () => {
    const verified = env
      .authenticatedContext("op", {
        ...recent,
        email: "op@example.com",
        email_verified: true,
      })
      .firestore();
    const cache = {
      userId: "op",
      email: "op@example.com",
      emailVerified: true,
      provider: "google.com",
      disabled: false,
      updatedAt: serverTimestamp(),
    };
    await assertSucceeds(setDoc(doc(verified, "userAuthEmails", "op"), cache));
    await assertFails(
      setDoc(doc(verified, "userAuthEmails", "op"), {
        ...cache,
        email: "forged@example.com",
      }),
    );
    await assertFails(
      setDoc(doc(verified, "userAuthEmails", "rev"), {
        ...cache,
        userId: "rev",
      }),
    );
    await assertFails(
      setDoc(doc(context("admin"), "userAuthEmails", "op"), {
        ...cache,
        email: "edited@example.com",
      }),
    );
    const unverified = env
      .authenticatedContext("op", {
        ...recent,
        email: "op@example.com",
        email_verified: false,
      })
      .firestore();
    await assertFails(setDoc(doc(unverified, "userAuthEmails", "op"), cache));
  });
  it("accepts only bounded admin Test requests with an atomic cooldown record", async () => {
    await assertSucceeds(testRequest("admin", "test__admin__first"));
    await assertFails(testRequest("admin", "test__admin__second"));
    await assertFails(testRequest("op", "test__op__first"));
    await assertFails(
      setDoc(
        doc(context("admin"), "notificationOutbox", "test__admin__notAtomic"),
        { eventType: "Test" },
      ),
    );
  });
  it("rejects forged workflow events, recipients, actors and mail success records from every frontend", async () => {
    await assertFails(
      testRequest("admin", "test__admin__forged", {
        eventType: "Submitted",
        inspectionId: id,
      }),
    );
    await assertFails(
      testRequest("admin", "test__admin__extra", {
        recipientEmails: ["attacker@example.com"],
      }),
    );
    await assertFails(
      testRequest("op", "test__admin__actor", { createdBy: "admin" }),
    );
    await assertSucceeds(testRequest("admin", "test__admin__valid"));
    await assertFails(
      updateDoc(
        doc(context("admin"), "notificationOutbox", "test__admin__valid"),
        { status: "Sent" },
      ),
    );
    await assertFails(
      setDoc(doc(context("admin"), "notificationLogs", "fake"), {
        status: "Sent",
      }),
    );
    await assertFails(
      getDoc(
        doc(
          env.unauthenticatedContext().firestore(),
          "notificationOutbox",
          "test__admin__valid",
        ),
      ),
    );
  });
  it("requires explicit duplicate-risk acknowledgement for an ambiguous retry and prevents payload edits", async () => {
    await env.withSecurityRulesDisabled(async (c) =>
      setDoc(doc(c.firestore(), "notificationOutbox", "uncertain"), {
        eventId: "uncertain",
        status: "Failed",
        deliveryState: "Unknown",
        uncertain: true,
        retryAllowed: true,
        attempts: 1,
        createdAt: serverTimestamp(),
      }),
    );
    const patch = {
      status: "Retry",
      availableAt: serverTimestamp(),
      retryRequestedAt: serverTimestamp(),
      retryApprovedBy: "admin",
      retryAcknowledgedDuplicateRisk: false,
    };
    await assertFails(
      updateDoc(
        doc(context("admin"), "notificationOutbox", "uncertain"),
        patch,
      ),
    );
    await assertFails(
      updateDoc(doc(context("admin"), "notificationOutbox", "uncertain"), {
        ...patch,
        retryAcknowledgedDuplicateRisk: true,
        recipientEmails: ["attacker@example.com"],
      }),
    );
    await assertSucceeds(
      updateDoc(doc(context("admin"), "notificationOutbox", "uncertain"), {
        ...patch,
        retryAcknowledgedDuplicateRisk: true,
      }),
    );
  });
});

describe("Apps Script Firestore REST protocol", () => {
  it("round-trips typed values, queries with cursors and applies atomic preconditions against Firestore", () => {
    type Data = Record<string, unknown>;
    interface Snapshot {
      id: string;
      name: string;
      updateTime: string;
      data: Data;
    }
    interface RestStore {
      get(c: string, id: string): Snapshot | null;
      createEvent(id: string, data: Data): boolean;
      patch(c: string, id: string, d: Data, time?: string): unknown;
      query(
        c: string,
        f: unknown[],
        o: string[][],
        n: number,
        cursor?: unknown[],
      ): Snapshot[];
      filter(f: string, o: string, v: unknown): unknown;
    }
    const sandbox = vm.createContext({
      Date,
      console,
      ScriptApp: { getOAuthToken: () => "owner" },
      UrlFetchApp: {
        fetch: (url: string, options: { method: string; payload?: string }) => {
          const local = url.replace(
            "https://firestore.googleapis.com",
            "http://127.0.0.1:8080",
          );
          if (!local.startsWith("http://127.0.0.1:8080/"))
            throw new Error("Network outside emulator blocked");
          const args = [
            "-sS",
            "--max-time",
            "5",
            "-X",
            options.method.toUpperCase(),
            "-H",
            "Authorization: Bearer owner",
            "-H",
            "Content-Type: application/json",
            "-w",
            "\n%{http_code}",
            ...(options.payload ? ["--data-binary", options.payload] : []),
            local,
          ];
          const response = execFileSync("curl", args, { encoding: "utf8" }),
            index = response.lastIndexOf("\n");
          return {
            getResponseCode: () => Number(response.slice(index + 1)),
            getContentText: () => response.slice(0, index),
          };
        },
      },
    });
    vm.runInContext(
      fs.readFileSync("apps-script/Firestore.gs", "utf8"),
      sandbox,
    );
    const store = (
      sandbox.NotificationFirestore as { create(p: string): RestStore }
    ).create("demo-factory-inspection");
    expect(store.get("notificationOutbox", "missing-rest-test")).toBeNull();
    const time = new Date("2026-11-04T00:00:00.000Z"),
      data = {
        status: "Pending",
        availableAt: time,
        createdAt: time,
        list: ["Thai", "ไทย"],
        count: 1,
        nested: { enabled: true },
        empty: null,
      };
    expect(store.createEvent("rest-a", data)).toBe(true);
    expect(store.createEvent("rest-a", data)).toBe(false);
    expect(store.createEvent("rest-b", data)).toBe(true);
    const first = store.get("notificationOutbox", "rest-a")!;
    expect(first.data.list).toEqual(["Thai", "ไทย"]);
    expect(first.data.nested).toEqual({ enabled: true });
    expect(first.data.count).toBe(1);
    expect(Date.parse(String(first.data.availableAt))).toBe(time.getTime());
    const filters = [
        store.filter("status", "IN", ["Pending", "Retry"]),
        store.filter("availableAt", "LESS_THAN_OR_EQUAL", time),
      ],
      order = [
        ["availableAt", "ASCENDING"],
        ["__name__", "ASCENDING"],
      ];
    const rows = store.query("notificationOutbox", filters, order, 1);
    expect(rows[0].id).toBe("rest-a");
    const after = store.query("notificationOutbox", filters, order, 5, [
      { timestampValue: rows[0].data.availableAt },
      { referenceValue: rows[0].name },
    ]);
    expect(after.map((r) => r.id)).toEqual(["rest-b"]);
    store.patch(
      "notificationOutbox",
      "rest-a",
      { status: "Sent" },
      first.updateTime,
    );
    expect(() =>
      store.patch(
        "notificationOutbox",
        "rest-a",
        { status: "Retry" },
        first.updateTime,
      ),
    ).toThrow();
    expect(store.get("notificationOutbox", "rest-a")!.data.status).toBe("Sent");
  });
});

describe("database-enforced unique inspection slots and approved reinspections", () => {
  const p = (uid = "op"): UserProfile => ({
    uid,
    name: uid === "op" ? "Operator" : "Other",
    roles: ["operator"],
    admin: false,
    active: true,
  });
  const form = t as TemplateVersion;
  const draft = (uid = "op", f = form, date = "2026-11-03") =>
    newInspection(reference.machine, f, p(uid), date);
  async function rawCreate(
    uid: string,
    d: ReturnType<typeof newInspection>,
    makeSlot = true,
  ) {
    const db = context(uid),
      batch = writeBatch(db),
      { id: did, ...data } = d;
    batch.set(doc(db, "inspections", did), {
      ...data,
      revision: 0,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
      submittedAt: null,
      reviewedAt: null,
      acknowledgedAt: null,
      completedAt: null,
    });
    for (let i = 0; i < Math.ceil(d.results.length / 8); i++)
      batch.set(doc(db, "inspectionSections", `${did}_${i}`), {
        inspectionId: did,
        index: i,
        results: d.results.slice(i * 8, i * 8 + 8),
        complete: false,
        revision: 0,
        updatedAt: serverTimestamp(),
      });
    if (makeSlot)
      batch.set(doc(db, "inspectionSlots", d.slotId!), {
        machineId: d.machineId,
        formFamily: d.formFamily,
        frequency: d.inspectionType,
        date: d.date,
        inspectionId: did,
        status: "Draft",
        revision: 0,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    batch.set(doc(db, "auditLogs", `${did}_0`), {
      inspectionId: did,
      revision: 0,
      from: "",
      to: "Draft",
      actorUid: uid,
      actorName: p(uid).name,
      reason: "",
      results: d.results,
      at: serverTimestamp(),
    });
    return batch.commit();
  }
  it.each([
    ["weekly", "2026-11-02", "2026-11-08", "2026-11-09"],
    ["monthly", "2026-11-01", "2026-11-30", "2026-12-01"],
    ["yearly", "2026-01-01", "2026-12-31", "2027-01-01"],
  ] as const)("enforces the %s period on concurrent dates and permits the next period", async (frequency, start, within, after) => {
    const calendar = { ...form, id: "calendar-" + frequency, frequency, periodPolicy: "calendar-v1" as const };
    await env.withSecurityRulesDisabled(c => setDoc(doc(c.firestore(), "templateVersions", calendar.id), calendar));
    // A direct write with a daily slot and audit, but no period, is insufficient.
    await assertFails(rawCreate("op", draft("op", calendar, start)));
    shared.db = context("op");
    const first = saveDraft(draft("op", calendar, start), p(), calendar);
    shared.db = context("other");
    const second = saveDraft(draft("other", calendar, within), p("other"), calendar);
    const attempts = await Promise.allSettled([first, second]);
    const states = attempts.map(v => v.status === "rejected" ? String(v.reason) : "fulfilled");
    expect(states, states.join("\n")).toContain("fulfilled");
    expect(attempts.filter(v => v.status === "fulfilled")).toHaveLength(1);
    const firstWon = attempts[0].status === "fulfilled";
    const owner = firstWon ? "op" : "other";
    shared.db = context(owner);
    const slot = await inspectionSlot(calendar.machineId, calendar, firstWon ? within : start);
    expect(slot?.inspectionId).toBe(draft(owner, calendar, firstWon ? start : within).id);
    const stored = await getDoc(doc(context(owner), "inspections", slot!.inspectionId));
    expect(stored.data()?.date).toBe(firstWon ? start : within);
    await assertSucceeds(saveDraft({ ...stored.data(), id: stored.id } as ReturnType<typeof newInspection>, p(owner), calendar));
    await assertSucceeds(saveDraft(draft(owner, calendar, after), p(owner), calendar));
  });
  it("creates a shared monthly record across OP and MT and allows only the owner to resume", async () => {
    const sharedForm = { ...form, id: "calendar-shared", frequency: "monthly" as const,
      formFamily: "shared", periodPolicy: "calendar-v1" as const, audience: "shared" as const };
    await env.withSecurityRulesDisabled(async c => {
      await setDoc(doc(c.firestore(), "templateVersions", sharedForm.id), sharedForm);
      await updateDoc(doc(c.firestore(), "users", "other"), {roles: ["technician"]});
    });
    shared.db = context("other");
    const mt = { ...p("other"), roles: ["technician" as const] };
    const saved = newInspection(reference.machine, sharedForm, mt, "2026-11-17");
    expect(await saveDraft(saved, mt, sharedForm)).toBe(0);
    shared.db = context("op");
    const slot = await inspectionSlot(saved.machineId, sharedForm, "2026-11-03");
    expect(slot?.inspectionId).toBe(saved.id);
    await assertFails(getDoc(doc(context("op"), "inspections", saved.id)));
    await expect(saveDraft(draft("op", sharedForm), p(), sharedForm)).rejects.toThrow("รอบที่เลือก");
  });
  it.each(["hours", "items"] as const)("validates TBM %s from the technician through a signed submission", async mode => {
    const items = form.items.slice(0,3);
    const tbm: TemplateVersion["tbm"] = mode === "hours" ? { mode, milestones: [1000,2000] }
      : { mode, itemIds: items.map(i => i.id), bottleAlternativeIds: [items[2].id] };
    const testForm: TemplateVersion = { ...form, id: "test-tbm-"+mode, frequency:"tbm", audience:"maintenance",
      formFamily: "test-tbm-"+mode, items, tbm, printProfile:"prepared-sheet", printProfileId:"test-tbm-"+mode };
    await env.withSecurityRulesDisabled(async c => {
      const db = c.firestore();
      await setDoc(doc(db,"templateVersions",testForm.id),testForm);
      await setDoc(doc(db,"printProfiles",testForm.id),{renderer:"prepared-sheet",status:"Ready",
        templateVersionId:testForm.id,sourceHash:testForm.sourceHash});
      await updateDoc(doc(db,"users","op"),{roles:["technician"]});
    });
    const mt = { ...p(), roles: ["technician" as const] };
    shared.db = context("other");
    await assertFails(saveDraft(newInspection(reference.machine,testForm,p("other"),"2026-11-03"),p("other"),testForm));
    shared.db = context("op");
    const d = newInspection(reference.machine,testForm,mt,"2026-11-03");
    if(mode === "hours") {
      d.tbm = { ...d.tbm!, targetHours:999, actualHours:1002 };
      await expect(saveDraft(d,mt,testForm)).rejects.toThrow("เลือกรอบชั่วโมง");
      d.tbm.targetHours = 1000;
    } else {
      d.tbm = { ...d.tbm!, selected:[items[0].id,items[2].id], actualHours:1002,bottleCount:99000000 };
    }
    d.results = d.results.map(r => ({ ...r, value: mode === "items" && r.itemId===items[1].id ? "" : "/" }));
    d.revision = await saveDraft(d,mt,testForm);
    // Technician forms need a measured value or observed condition for every checked item.
    await expect(transition(d,"Submitted",mt,testForm)).rejects.toThrow("ค่าที่วัด");
    d.results = d.results.map(r => r.value ? { ...r, reading: "12.4 A" } : r);
    d.revision = await saveDraft(d,mt,testForm);
    // Rules, not only the client, refuse a technician submission whose sections lack readings.
    await env.withSecurityRulesDisabled(async c => {
      await updateDoc(doc(c.firestore(),"inspectionSections",d.id+"_0"),{readingsComplete:false});
    });
    await assertFails(transition(d,"Submitted",mt,testForm));
    await env.withSecurityRulesDisabled(async c => {
      await updateDoc(doc(c.firestore(),"inspectionSections",d.id+"_0"),{readingsComplete:true});
    });
    await assertSucceeds(transition(d,"Submitted",mt,testForm));
    const record = await getDoc(doc(context("op"),"inspections",d.id));
    expect(record.data()).toMatchObject({tbm:d.tbm,status:"Submitted"});
    if (mode === "hours") {
      // A reviewer scoped to OP forms cannot review a technician form, even if the client allows it.
      const reviewer: UserProfile = { uid:"rev", name:"Reviewer", roles:["reviewer"], admin:false, active:true };
      await env.withSecurityRulesDisabled(async c => {
        await updateDoc(doc(c.firestore(),"users","rev"),{reviewAudiences:["production"]});
      });
      shared.db = context("rev");
      const submitted = { ...(await getDoc(doc(context("rev"),"inspections",d.id))).data(), id: d.id } as Inspection;
      await assertFails(transition(submitted,"Reviewed",reviewer,testForm,"",{interactive:false}));
      await env.withSecurityRulesDisabled(async c => {
        await updateDoc(doc(c.firestore(),"users","rev"),{reviewAudiences:["maintenance"]});
      });
      await assertSucceeds(transition(submitted,"Reviewed",reviewer,testForm,"",{interactive:false}));
      shared.db = context("op");
    }
    expect((await getDoc(doc(context("admin"),"auditLogs",d.id+"_1"))).data()?.tbm).toEqual(d.tbm);
  });
  it("claims once across two independent client devices for the same operator and resumes after refresh", async () => {
    const a = draft(),
      b = draft(),
      db1 = context("op"),
      db2 = context("op");
    shared.db = db1;
    const first = saveDraft(a, p(), form);
    shared.db = db2;
    const second = saveDraft(b, p(), form);
    const outcomes = await Promise.allSettled([first, second]);
    expect(outcomes.filter((o) => o.status === "fulfilled")).toHaveLength(1);
    const persisted = await getDoc(doc(db2, "inspections", a.id));
    expect(persisted.data()?.revision).toBe(0);
    shared.db = db2;
    await assertSucceeds(
      saveDraft({ ...persisted.data(), id: a.id } as typeof a, p(), form),
    );
    expect(
      (await getDoc(doc(db2, "inspectionSlots", a.slotId!))).data()?.revision,
    ).toBe(1);
  });
  it("allows only one of two operators racing, with no leaked owner names in the shared slot", async () => {
    const a = draft(),
      b = draft("other");
    expect(a.id).toBe(b.id);
    shared.db = context("op");
    const first = saveDraft(a, p(), form);
    shared.db = context("other");
    const second = saveDraft(b, p("other"), form);
    const outcomes = await Promise.allSettled([first, second]);
    expect(outcomes.filter((o) => o.status === "fulfilled")).toHaveLength(1);
    const slots = await getDocs(
      query(collection(context("admin"), "inspectionSlots"), limit(100)),
    );
    expect(slots.size).toBe(1);
    expect(slots.docs[0].data()).not.toHaveProperty("ownerName");
    expect(
      (
        await getDocs(
          query(collection(context("admin"), "inspections"), limit(100)),
        )
      ).size,
    ).toBe(1);
  });
  it("rejects direct old UID/version IDs, forged family slots and orphan reservations through Rules", async () => {
    const d = draft();
    await assertFails(
      rawCreate("op", { ...d, id: `op__${t.machineId}__${tid}__${d.date}` }),
    );
    await assertFails(
      rawCreate("op", {
        ...d,
        formFamily: "fake",
        slotId: `${t.machineId}__fake__daily__${d.date}`,
        id: `normal__${t.machineId}__fake__daily__${d.date}`,
      }),
    );
    await assertFails(rawCreate("op", d, false));
    await assertFails(
      setDoc(doc(context("op"), "inspectionSlots", d.slotId!), {
        inspectionId: d.id,
        status: "Draft",
      }),
    );
    expect(
      (await getDoc(doc(context("op"), "inspections", d.id))).exists(),
    ).toBe(false);
  });
  it("keeps Returned editable in the original and forbids duplicates at every signed stage including Completed", async () => {
    await commit("op", 0, "", "Draft");
    await assertFails(rawCreate("other", draft("other")));
    await commit("op", 1, "Draft", "Submitted", {
      submittedAt: serverTimestamp(),
    });
    await assertFails(rawCreate("other", draft("other")));
    await commit("rev", 2, "Submitted", "Returned", { reason: "แก้ไขผลตรวจ" });
    shared.db = context("op");
    let current = {
      ...(await getDoc(doc(context("op"), "inspections", id))).data(),
      id,
    } as ReturnType<typeof newInspection>;
    await assertSucceeds(saveDraft(current, p(), form));
    await assertFails(rawCreate("other", draft("other")));
    current = {
      ...(await getDoc(doc(context("op"), "inspections", id))).data(),
      id,
    } as typeof current;
    await transition(current, "Submitted", p(), form);
    shared.db = context("rev");
    let stage = {
      ...(await getDoc(doc(context("rev"), "inspections", id))).data(),
      id,
    } as typeof current;
    await transition(
      stage,
      "Reviewed",
      {
        uid: "rev",
        name: "Reviewer",
        roles: ["reviewer"],
        admin: false,
        active: true,
      },
      form,
    );
    await assertFails(rawCreate("other", draft("other")));
    shared.db = context("ack");
    stage = {
      ...(await getDoc(doc(context("ack"), "inspections", id))).data(),
      id,
    } as typeof current;
    const acknowledger = {
      uid: "ack",
      name: "Acknowledger",
      roles: ["acknowledger" as const],
      admin: false,
      active: true,
    };
    await transition(stage, "Acknowledged", acknowledger, form);
    stage = {
      ...(await getDoc(doc(context("ack"), "inspections", id))).data(),
      id,
    } as typeof current;
    await transition(stage, "Completed", acknowledger, form);
    await assertFails(rawCreate("other", draft("other")));
    expect(
      (await getDoc(doc(context("op"), "inspectionSlots", slotKey))).data()
        ?.status,
    ).toBe("Completed");
  });
  it("does not reset uniqueness on Template Version changes, but accepts a weekly type and next Bangkok date", async () => {
    const daily = draft();
    shared.db = context("op");
    await saveDraft(daily, p(), form);
    const newer = { ...form, id: "new-version", version: "999" },
      weekly = { ...form, id: "weekly-version", frequency: "weekly" as const };
    await env.withSecurityRulesDisabled(async (c) => {
      for (const f of [newer, weekly]) {
        const { id, ...data } = f;
        await setDoc(doc(c.firestore(), "templateVersions", id), data);
      }
    });
    expect(draft("other", newer).id).toBe(daily.id);
    await assertFails(rawCreate("other", draft("other", newer)));
    shared.db = context("op");
    await assertSucceeds(saveDraft(draft("op", weekly), p(), weekly));
    await assertSucceeds(saveDraft(draft("op", form, "2026-11-04"), p(), form));
    expect(
      (
        await getDocs(
          query(collection(context("admin"), "inspections"), limit(100)),
        )
      ).size,
    ).toBe(3);
  });
  it("blocks creation during migration and conflict slots, without deleting legacy records", async () => {
    await env.withSecurityRulesDisabled(async (c) => {
      await setDoc(doc(c.firestore(), "inspectionControl", "uniqueness"), {
        state: "migrating",
      });
    });
    await assertFails(rawCreate("op", draft()));
    await env.withSecurityRulesDisabled(async (c) => {
      await setDoc(doc(c.firestore(), "inspectionControl", "uniqueness"), {
        state: "ready",
      });
      await setDoc(doc(c.firestore(), "inspectionSlots", slotKey), {
        machineId: t.machineId,
        formFamily: "routine",
        frequency: t.frequency,
        date: "2026-11-03",
        inspectionId: "",
        status: "Conflict",
        revision: -1,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    });
    await assertFails(rawCreate("op", draft()));
    await assertFails(
      updateDoc(doc(context("admin"), "inspectionControl", "uniqueness"), {
        state: "ready",
      }),
    );
    await assertFails(
      updateDoc(doc(context("admin"), "inspectionSlots", slotKey), {
        status: "Draft",
      }),
    );
  });
  it("continues migrated legacy IDs without rewriting old audit or creating a second normal document", async () => {
    const legacyId = `op__${t.machineId}__${tid}__2026-11-03`;
    const {
      slotId: _s,
      formFamily: _f,
      inspectionType: _t,
      inspectionKind: _k,
      reinspectionRequestId: _r,
      parentInspectionId: _p,
      ...legacy
    } = base;
    void [_s, _f, _t, _k, _r, _p];
    await env.withSecurityRulesDisabled(async (c) => {
      const db = c.firestore();
      await setDoc(doc(db, "inspections", legacyId), legacy);
      for (let i = 0; i < Math.ceil(results.length / 8); i++)
        await setDoc(doc(db, "inspectionSections", `${legacyId}_${i}`), {
          inspectionId: legacyId,
          index: i,
          results: results.slice(i * 8, i * 8 + 8),
          complete: true,
          revision: 0,
          updatedAt: serverTimestamp(),
        });
      await setDoc(doc(db, "auditLogs", `${legacyId}_0`), {
        inspectionId: legacyId,
        revision: 0,
        from: "",
        to: "Draft",
        actorUid: "op",
        actorName: "Operator",
        reason: "",
        results,
        at: serverTimestamp(),
      });
      await setDoc(doc(db, "inspectionSlots", slotKey), {
        machineId: t.machineId,
        formFamily: "routine",
        frequency: t.frequency,
        date: base.date,
        inspectionId: legacyId,
        status: "Draft",
        revision: 0,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    });
    shared.db = context("op");
    const loaded = {
      ...(await getDoc(doc(context("op"), "inspections", legacyId))).data(),
      id: legacyId,
    } as ReturnType<typeof newInspection>;
    const originalAudit = (
      await getDoc(doc(context("op"), "auditLogs", `${legacyId}_0`))
    ).data();
    await saveDraft(loaded, p(), form);
    const savedLegacy = {
      ...(await getDoc(doc(context("op"), "inspections", legacyId))).data(),
      id: legacyId,
    } as typeof loaded;
    await assertSucceeds(transition(savedLegacy, "Submitted", p(), form));
    await assertFails(rawCreate("other", draft("other")));
    expect(
      (await getDoc(doc(context("op"), "auditLogs", `${legacyId}_0`))).data(),
    ).toEqual(originalAudit);
    expect(
      (await getDoc(doc(context("op"), "inspectionSlots", slotKey))).data()
        ?.inspectionId,
    ).toBe(legacyId);
  });
  it("does not report success or claim a slot when a transaction is rejected by the server", async () => {
    const db = context("op"),
      d = draft();
    shared.db = db;
    await env.withSecurityRulesDisabled(async (c) => {
      await updateDoc(doc(c.firestore(), "users", "op"), { active: false });
    });
    await expect(saveDraft(d, p(), form)).rejects.toThrow();
    expect(
      (await getDoc(doc(context("admin"), "inspections", d.id))).exists(),
    ).toBe(false);
    expect(
      (
        await getDoc(doc(context("admin"), "inspectionSlots", d.slotId!))
      ).exists(),
    ).toBe(false);
    expect(d.revision).toBe(-1);
  });
  it("approves a repair reinspection separately, consumes approval once and preserves original signatures/audit", async () => {
    await commit("op", 0, "", "Draft");
    await commit("op", 1, "Draft", "Submitted", {
      submittedAt: serverTimestamp(),
    });
    await commit("rev", 2, "Submitted", "Reviewed", {
      reviewedAt: serverTimestamp(),
      reviewedUid: "rev",
      reviewedBy: "Reviewer",
    });
    await commit("ack", 3, "Reviewed", "Acknowledged", {
      acknowledgedAt: serverTimestamp(),
      acknowledgedUid: "ack",
      acknowledgedBy: "Acknowledger",
    });
    await commit("ack", 4, "Acknowledged", "Completed", {
      completedAt: serverTimestamp(),
    });
    const original = (
      await getDoc(doc(context("op"), "inspections", id))
    ).data();
    shared.db = context("op");
    const slot = await inspectionSlot(t.machineId, form, "2026-11-03");
    const rid = await requestReinspection(
      slot!,
      "ตรวจซ้ำหลังซ่อมสวิตช์",
      p(),
      "2026-11-04",
    );
    const readRequest = async () =>
      ({
        ...(
          await getDoc(doc(context("op"), "reinspectionRequests", rid))
        ).data(),
        id: rid,
      }) as Awaited<
        ReturnType<
          typeof import("../src/services/inspection-slots").reinspectionRequests
        >
      >[number];
    const request = await readRequest();
    await assertFails(
      rawCreate(
        "op",
        {
          ...draft(),
          id: request.inspectionId,
          inspectionKind: "reinspection",
          reinspectionRequestId: rid,
          parentInspectionId: id,
        },
        false,
      ),
    );
    await expect(
      startReinspection(request, reference.machine, form, p()),
    ).rejects.toThrow("คำขอ");
    await assertFails(
      updateDoc(doc(context("op"), "reinspectionRequests", rid), {
        status: "Approved",
        approvedBy: "op",
        revision: 1,
        decidedAt: serverTimestamp(),
        decisionReason: "อนุมัติเอง",
      }),
    );
    // Even a user holding both roles cannot approve their own exception.
    await env.withSecurityRulesDisabled(async (c) => {
      await updateDoc(doc(c.firestore(), "users", "op"), {
        roles: ["operator", "reviewer"],
      });
    });
    const selfDb = context("op"),
      selfBatch = writeBatch(selfDb);
    selfBatch.update(doc(selfDb, "reinspectionRequests", rid), {
      status: "Approved",
      approvedBy: "op",
      approvedByName: "Operator",
      revision: 1,
      decidedAt: serverTimestamp(),
      decisionReason: "อนุมัติเอง",
    });
    selfBatch.set(doc(selfDb, "reinspectionAuditLogs", `${rid}_1`), {
      requestId: rid,
      revision: 1,
      from: "Pending",
      to: "Approved",
      actorUid: "op",
      reason: "อนุมัติเอง",
      at: serverTimestamp(),
    });
    await assertFails(selfBatch.commit());
    await env.withSecurityRulesDisabled(async (c) => {
      await updateDoc(doc(c.firestore(), "users", "op"), {
        roles: ["operator"],
      });
    });
    shared.db = context("rev");
    await decideReinspection(request, true, "ซ่อมแล้ว ให้ตรวจยืนยัน", {
      uid: "rev",
      name: "Reviewer",
      roles: ["reviewer"],
      admin: false,
      active: true,
    });
    shared.db = context("op");
    const approved = await readRequest();
    const created = await startReinspection(
      approved,
      reference.machine,
      form,
      p(),
    );
    expect(created.id).toBe(`reinspect__${rid}`);
    expect(created.date).toBe("2026-11-04");
    expect(created.inspectionKind).toBe("reinspection");
    await expect(
      startReinspection(approved, reference.machine, form, p()),
    ).rejects.toThrow();
    expect(
      (await getDoc(doc(context("op"), "inspections", id))).data(),
    ).toEqual(original);
    expect(
      (await getDoc(doc(context("op"), "inspectionSlots", slotKey))).data()
        ?.inspectionId,
    ).toBe(id);
    expect(
      (await getDoc(doc(context("op"), "reinspectionRequests", rid))).data()
        ?.status,
    ).toBe("Consumed");
    expect(
      (
        await getDoc(doc(context("op"), "reinspectionAuditLogs", `${rid}_2`))
      ).data()?.to,
    ).toBe("Consumed");
    const filled = { ...created, results: results as typeof created.results };
    await saveDraft(filled, p(), form);
    const loaded = {
      ...(await getDoc(doc(context("op"), "inspections", created.id))).data(),
      id: created.id,
    } as typeof created;
    await assertSucceeds(transition(loaded, "Submitted", p(), form));
    expect(
      (
        await getDoc(
          doc(
            context("op"),
            "inspectionSignatures",
            `${created.id}_2_operator`,
          ),
        )
      ).data()?.userId,
    ).toBe("op");
    await assertFails(
      updateDoc(doc(context("admin"), "reinspectionAuditLogs", `${rid}_1`), {
        reason: "แก้ย้อนหลัง",
      }),
    );
    const all: Record<string, unknown[]> = {};
    for (const name of collectionNames) {
      const rows = await getDocs(
        query(collection(context("admin"), name), limit(100)),
      );
      all[name] = rows.docs.map((d) => ({
        id: d.id,
        data: serializeValue(d.data(), (v) => v instanceof Timestamp),
      }));
    }
    expect(() =>
      validateBackup({
        format: "factorycheck-backup",
        version: 3,
        projectId: "demo-factory-inspection",
        exportedAt: new Date().toISOString(),
        collections: all,
      }),
    ).not.toThrow();
  });
});

describe("Phase 1 workspace queue queries", () => {
  it("loads older work with existing role restrictions and rejects a forged role", async () => {
    await env.withSecurityRulesDisabled(async (c) => {
      for (const [key, status, ownerUid] of [
        ["old-draft", "Draft", "op"],
        ["old-submitted", "Submitted", "other"],
        ["old-reviewed", "Reviewed", "other"],
        ["old-acknowledged", "Acknowledged", "other"],
      ]) {
        await setDoc(doc(c.firestore(), "inspections", key), {
          ...base,
          date: "2025-01-01",
          status,
          ownerUid,
        });
      }
    });
    const user = (
      uid: string,
      role: "operator" | "reviewer" | "acknowledger",
    ): UserProfile => ({
      uid,
      name: uid,
      roles: [role],
      admin: false,
      active: true,
    });
    shared.db = context("op");
    expect(
      (
        await inspectionPage(
          user("op", "operator"),
          "operator",
          "0001-01-01",
          "9999-12-31",
        )
      ).rows.map((d) => d.id),
    ).toEqual(["old-draft"]);
    await expect(
      inspectionPage(
        user("op", "operator"),
        "reviewer",
        "0001-01-01",
        "9999-12-31",
      ),
    ).rejects.toThrow("ไม่มีสิทธิ์");
    // A forged client profile still fails the actual server Rules.
    await assertFails(
      inspectionPage(
        user("op", "reviewer"),
        "reviewer",
        "0001-01-01",
        "9999-12-31",
        undefined,
        ["Submitted"],
      ),
    );
    shared.db = context("rev");
    expect(
      (
        await inspectionPage(
          user("rev", "reviewer"),
          "reviewer",
          "0001-01-01",
          "9999-12-31",
          undefined,
          ["Submitted"],
        )
      ).rows.map((d) => d.id),
    ).toEqual(["old-submitted"]);
    shared.db = context("ack");
    const visible = await inspectionPage(
      user("ack", "acknowledger"),
      "acknowledger",
      "0001-01-01",
      "9999-12-31",
      undefined,
      ["Reviewed", "Acknowledged"],
    );
    expect(visible.rows.map((d) => d.id).sort()).toEqual([
      "old-acknowledged",
      "old-reviewed",
    ]);
    await assertFails(
      getDoc(doc(context("ack"), "inspections", "old-submitted")),
    );
    const admin: UserProfile = {
      uid: "admin",
      name: "Admin",
      roles: [],
      admin: true,
      active: true,
    };
    shared.db = context("admin");
    expect(
      (await inspectionPage(admin, "reviewer", "0001-01-01", "9999-12-31"))
        .rows,
    ).toHaveLength(4);
    shared.db = context("op");
    await assertFails(
      inspectionPage(
        { ...admin, uid: "op" },
        "reviewer",
        "0001-01-01",
        "9999-12-31",
      ),
    );
  });
});

describe("monthly acknowledgment", () => {
  const form = t as TemplateVersion;
  const profile = (
    uid: string,
    name: string,
    role: UserProfile["roles"][number],
  ): UserProfile => ({
    uid,
    name,
    roles: [role],
    active: true,
    admin: false,
  });
  const op = profile("op", "Operator", "operator");
  const rev = profile("rev", "Reviewer", "reviewer");
  const ack = profile("ack", "Acknowledger", "acknowledger");
  const start = async (date: string, selectedForm = form) => {
    shared.db = context(op.uid);
    const draft = newInspection(reference.machine, selectedForm, op, date);
    draft.results = selectedForm.items.map((item) => ({
      itemId: item.id,
      value: "/",
      note: "",
    }));
    await saveDraft(draft, op, selectedForm);
    return draft.id;
  };
  const move = async (
    actor: UserProfile,
    id: string,
    status: "Submitted" | "Reviewed" | "Returned" | "Acknowledged",
    selectedForm = form,
  ) => {
    const db = context(actor.uid);
    shared.db = db;
    const saved = (await getDoc(doc(db, "inspections", id))).data();
    return transition(
      { ...saved, id } as ReturnType<typeof newInspection>,
      status,
      actor,
      selectedForm,
      status === "Returned" ? "ตรวจใหม่" : "",
    );
  };
  const switchOn = () =>
    env.withSecurityRulesDisabled(async (c) => {
      await setDoc(
        doc(c.firestore(), "inspectionControl", "monthlyAcknowledgment"),
        { state: "ready" },
      );
    });
  it("indexes a maximum 32-item form without exhausting rules limits", async () => {
    await switchOn();
    const large = {
      ...form,
      items: Array.from({ length: 32 }, (_, i) => ({
        ...form.items[i % form.items.length],
        id: `item-${i + 1}`,
        order: i + 1,
      })),
    };
    await env.withSecurityRulesDisabled(async (c) => {
      await updateDoc(doc(c.firestore(), "templateVersions", tid), {
        items: large.items,
      });
    });
    const month = localDate().slice(0, 7);
    const id = await start(month + "-03", large);
    await move(op, id, "Submitted", large);
    await move(rev, id, "Reviewed", large);
    shared.db = context(ack.uid);
    expect((await monthlyIndexes(month))[0].reviewed?.[month + "-03"].id).toBe(
      id,
    );
  });
  it("indexes calendar (weekly/monthly) forms when monthly acknowledgment is on", async () => {
    await switchOn();
    const monthly = { ...form, frequency: "monthly" as const, periodPolicy: "calendar-v1" as const };
    await env.withSecurityRulesDisabled(async (c) => {
      await updateDoc(doc(c.firestore(), "templateVersions", tid), {
        frequency: "monthly",
        periodPolicy: "calendar-v1",
      });
    });
    const id = await start("2026-11-18", monthly);
    await move(op, id, "Submitted", monthly);
    await move(rev, id, "Reviewed", monthly);
  });
  // Worst case on production 2568 forms: 32 items with readings, a prepared-sheet
  // print profile and no signature mapping, while monthly acknowledgment is on.
  it.each([4, 32])(
    "lets a technician submit and a reviewer approve a %i-item monthly maintenance form within Rules limits",
    async (size) => {
      await switchOn();
      const tech: UserProfile = { ...op, roles: ["operator", "technician"] };
      const items = Array.from({ length: size }, (_, i) => ({
        ...form.items[i % form.items.length],
        id: `item-${i + 1}`,
        order: i + 1,
      }));
      const maintenance = { ...form, items, frequency: "monthly" as const, periodPolicy: "calendar-v1" as const,
        audience: "maintenance" as const, formFamily: "maintenance" };
      await env.withSecurityRulesDisabled(async (c) => {
        await updateDoc(doc(c.firestore(), "templateVersions", tid), {
          items, frequency: "monthly", periodPolicy: "calendar-v1", audience: "maintenance", formFamily: "maintenance",
        });
        await updateDoc(doc(c.firestore(), "users", op.uid), { roles: tech.roles });
        await deleteDoc(doc(c.firestore(), "signatureMappings", tid));
        await setDoc(doc(c.firestore(), "printProfiles", tid), { renderer: "prepared-sheet", status: "Ready",
          templateVersionId: tid, sourceHash: form.sourceHash });
      });
      shared.db = context(op.uid);
      const draft = newInspection(reference.machine, maintenance, tech, "2026-11-18");
      draft.results = items.map((item) => ({ itemId: item.id, value: "/", note: "", reading: "380 V" }));
      await saveDraft(draft, tech, maintenance);
      await move(tech, draft.id, "Submitted", maintenance);
      await move(rev, draft.id, "Reviewed", maintenance);
      shared.db = context(ack.uid);
      expect((await getMonthlyIndex(tid, "2026-11"))?.reviewed?.["2026-11-18"].id).toBe(draft.id);
    },
  );
  it("signs an incomplete month and keeps the original while signing a late amendment", async () => {
    await switchOn();
    const month = "2026-10";
    const first = await start(month + "-01");
    const second = await start(month + "-02");
    await move(op, first, "Submitted");
    await move(op, second, "Submitted");
    await move(rev, first, "Reviewed");
    await move(rev, second, "Returned");
    shared.db = context(ack.uid);
    const pending = (await getMonthlyIndex(tid, month))!;
    expect(pending.pending).toEqual([month + "-02"]);
    expect(Object.keys(pending.reviewed!)).toEqual([month + "-01"]);
    const firstId = await signMonthlyInspection(pending, ack);
    const original = (await getMonthlyReceipt(firstId))!;
    expect(original.reviewed).toEqual(pending.reviewed);
    expect(original.signedBy).toBe(ack.uid);
    expect(await currentMonthlyReceipt(tid, month)).toEqual(original);
    await expect(move(ack, first, "Acknowledged")).rejects.toThrow(
      "ใบรายเดือน",
    );
    await move(op, second, "Submitted");
    await move(rev, second, "Reviewed");
    await start(month + "-05"); // Draft must not be included.
    shared.db = context(ack.uid);
    const ready = (await getMonthlyIndex(tid, month))!;
    expect(ready.pending).toEqual([]);
    expect(Object.keys(ready.reviewed!)).toEqual([
      month + "-01",
      month + "-02",
    ]);
    await expect(
      signMonthlyInspection(ready, { ...rev, roles: ["acknowledger"] }),
    ).rejects.toThrow("คนละบัญชี");
    await assertFails(
      updateDoc(doc(context(ack.uid), "monthlyAcknowledgments", firstId), {
        signedName: "Edited",
      }),
    );
    const late = await start(month + "-03");
    await move(op, late, "Submitted");
    await move(rev, late, "Reviewed");
    shared.db = context(ack.uid);
    const amended = (await getMonthlyIndex(tid, month))!;
    expect(await currentMonthlyReceipt(tid, month)).toBeNull();
    const ids = await Promise.all([
      signMonthlyInspection(ready, ack),
      signMonthlyInspection(amended, ack),
    ]);
    expect(ids[0]).toBe(ids[1]);
    expect(ids[0]).not.toBe(firstId);
    expect(await getMonthlyReceipt(firstId)).toEqual(original);
    expect(
      Object.keys((await getMonthlyReceipt(ids[0]))!.reviewed),
    ).toHaveLength(3);
  }, 30000);

  it("signs in the current month before any submitted day is reviewed", async () => {
    await switchOn();
    const month = localDate().slice(0, 7);
    const id = await start(month + "-01");
    await move(op, id, "Submitted");
    const previous = await start("2026-10-01");
    await move(op, previous, "Submitted");
    const db = context(ack.uid);
    shared.db = db;
    const index = (await getMonthlyIndex(tid, month))!;
    expect(index.pending).toEqual([month + "-01"]);
    const receipt = await signMonthlyInspection(index, ack);
    expect((await currentMonthlyReceipt(tid, month))?.reviewed).toEqual({});
    expect(receipt).toBe(receiptId(index));
    const queue = await monthlyIndexes();
    expect(queue.map((form) => form.month)).toEqual(
      expect.arrayContaining(["2026-10", month]),
    );
    const receipts = await monthlyReceipts(queue.map((form) => form.id));
    expect(receipts.get(index.id)?.map((signed) => signed.id)).toEqual([
      receipt,
    ]);
    expect(receipts.has(queue.find((form) => form.id !== index.id)!.id)).toBe(
      false,
    );
    expect(
      (await getDoc(doc(context(rev.uid), "inspections", id))).data()?.status,
    ).toBe("Submitted");
    await move(rev, id, "Reviewed");
    shared.db = db;
    const next = (await getMonthlyIndex(tid, month))!;
    expect(await currentMonthlyReceipt(tid, month)).toBeNull();
    expect((await getMonthlyReceipt(receipt))?.reviewed).toEqual({});
    const amended = await signMonthlyInspection(next, ack);
    expect(
      Object.values((await getMonthlyReceipt(amended))!.reviewed)[0].id,
    ).toBe(id);
  }, 15000);
});
