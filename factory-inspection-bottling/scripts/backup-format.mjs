import { z } from "zod";
export const collectionNames = [
  "templateChunks",
  "inspectionSlots",
  "inspectionPeriods",
  "inspectionControl",
  "monthlyInspectionIndex",
  "monthlyAcknowledgments",
  "reinspectionRequests",
  "reinspectionAuditLogs",
  "users",
  "userAccessLogs",
  "accessControl",
  "notificationDepartments",
  "machines",
  "machinePhotos",
  "templateVersions",
  "activeTemplateVersions",
  "inspections",
  "auditLogs",
  "importJobs",
  "printProfiles",
  "formPackages",
  "formPackageChunks",
  "ma07Catalog",
  "importSources",
  "importErrors",
  "inspectionSections",
  "signatureDefaults",
  "signatureVersions",
  "signatureMappings",
  "inspectionSignatures",
  "notificationSettings",
  "notificationRoutes",
  "notificationRecipients",
  "userAuthEmails",
  "notificationRuntime",
  "notificationOutbox",
  "notificationLogs",
  "notificationTestLimits",
];
const tbmRun = z.object({
  mode: z.enum(["hours","items"]),
  targetHours: z.number().nonnegative().nullable(),
  actualHours: z.number().min(0).max(1e9).nullable(),
  bottleCount: z.number().int().min(0).max(1e9).nullable(),
  referenceDate: z.union([z.literal(""),z.iso.date()]),
  selected: z.array(z.string()).max(32),
}).strict();
const tbmTemplate = z.discriminatedUnion("mode",[
  z.object({mode:z.literal("hours"),milestones:z.array(z.number().int().positive()).min(1)}).strict(),
  z.object({mode:z.literal("items"),itemIds:z.array(z.string()).min(1).max(32),
    dateAlternativeIds:z.array(z.string()).max(32).optional(),bottleAlternativeIds:z.array(z.string()).max(32).optional()}).strict(),
]);
const result = z
  .object({
    itemId: z.string().min(1),
    value: z.enum(["", "/", "X"]),
    minutes: z.number().min(0).max(1440).optional(),
    note: z.string().max(2000),
    reading: z.string().max(300).optional(),
  })
  .strict();
const item = z
  .object({
    id: z.string(),
    order: z.number().int().positive(),
    title: z.string().min(1),
    method: z.string().min(1),
    standard: z.string().min(1),
    cilt: z.string(),
    minutes: z.number().nonnegative(),
    group: z.string(),
    sourceRow: z.number().int().positive(),
  })
  .strict();
const timestamp = z
  .object({
    __type: z.literal("timestamp"),
    seconds: z.number().int(),
    nanoseconds: z.number().int().min(0).max(999999999),
  })
  .strict();
const status = z.enum([
  "Draft",
  "Submitted",
  "Reviewed",
  "Acknowledged",
  "Completed",
  "Returned",
]);
const role = z.enum(["operator", "reviewer", "acknowledger"]);
const signatureRefs = z
  .object({
    operator: z.string().optional(),
    reviewer: z.string().optional(),
    acknowledger: z.string().optional(),
  })
  .strict();
const imageFields = {
  signatureImage: z
    .string()
    .min(40)
    .max(32790)
    .regex(/^data:image\/png;base64,iVBORw0KGgo[A-Za-z0-9+/]+={0,2}$/),
  width: z.number().int().min(4).max(900),
  height: z.number().int().min(4).max(300),
};
const rect = z
  .object({
    x: z.number().nonnegative(),
    y: z.number().nonnegative(),
    width: z.number().positive(),
    height: z.number().positive(),
  })
  .strict();
const position = z
  .object({
    row: z.number().int().positive(),
    top: z.number().nonnegative(),
    height: z.number().positive(),
    summary: rect,
  })
  .strict();
const reviewedDays = z.record(
  z.iso.date(),
  z
    .object({
      id: z.string().min(1),
      revision: z.number().int().nonnegative(),
    })
    .strict(),
);
const monthlyIdentity = {
  machineId: z.string().min(1),
  templateVersionId: z.string().min(1),
  month: z.string().regex(/^20\d{2}-(0[1-9]|1[0-2])$/),
};
const notificationSchemas = {
  monthlyInspectionIndex: z
    .object({
      ...monthlyIdentity,
      pending: z.array(z.iso.date()).max(31),
      reviewed: reviewedDays.optional(),
      participants: z.array(z.string()).max(62).optional(),
      hasOpenReview: z.boolean().optional(),
      updatedAt: timestamp,
      transitionId: z.string().optional(),
    })
    .strict(),
  monthlyAcknowledgments: z
    .object({
      ...monthlyIdentity,
      ...imageFields,
      monthlyId: z.string().min(1),
      reviewed: reviewedDays,
      signedBy: z.string().min(1),
      signedName: z.string().min(1),
      signedAt: timestamp,
      versionId: z.string().min(1),
      signatureVersion: z.number().int().positive(),
    })
    .strict(),

  templateChunks: z
    .object({
      templateVersionId: z.string(),
      sourceHash: z.string().regex(/^[a-f0-9]{64}$/),
      index: z.number().int().min(0).max(31),
      total: z.number().int().min(1).max(32),
      data: z
        .string()
        .max(873816)
        .regex(/^[A-Za-z0-9+/]*={0,2}$/),
      createdBy: z.string(),
      createdAt: timestamp,
    })
    .strict(),
  inspectionControl: z.record(z.string(), z.unknown()),
  inspectionPeriods: z.union([
    z.object({slotId:z.string().min(1),inspectionId:z.string().min(1)}).strict(),
    z.object({conflict:z.literal(true),inspectionIds:z.array(z.string()).min(2)}).strict(),
  ]),
  formPackages: z.object({sourceHash:z.string().regex(/^[a-f0-9]{64}$/),sheet:z.string(),
    sha256:z.string().regex(/^[a-f0-9]{64}$/),byteLength:z.number().int().positive().max(8*1024*1024),
    chunkCount:z.number().int().positive().max(18)}).strict(),
  formPackageChunks: z.object({templateVersionId:z.string(),sha256:z.string().regex(/^[a-f0-9]{64}$/),
    index:z.number().int().min(0).max(17),data:z.string().max(655360).regex(/^[A-Za-z0-9+/]+={0,2}$/)}).strict(),
  ma07Catalog: z.record(z.string(),z.unknown()),
  inspectionSlots: z
    .object({
      machineId: z.string(),
      formFamily: z.string().regex(/^[a-z0-9-]{1,80}$/),
      frequency: z.enum(["daily", "weekly", "monthly", "yearly", "tbm"]),
      date: z.iso.date(),
      inspectionId: z.string(),
      status: z.union([status, z.literal("Conflict")]),
      revision: z.number().int().min(-1),
      createdAt: timestamp,
      updatedAt: timestamp,
    })
    .strict(),
  reinspectionRequests: z
    .object({
      inspectionDate: z.iso.date(),
      slotId: z.string(),
      parentInspectionId: z.string(),
      machineId: z.string(),
      formFamily: z.string().regex(/^[a-z0-9-]{1,80}$/),
      frequency: z.enum(["daily", "weekly", "monthly", "yearly", "tbm"]),
      date: z.iso.date(),
      reason: z.string().min(1).max(2000),
      requestedBy: z.string(),
      requestedByName: z.string(),
      requestedAt: timestamp,
      status: z.enum(["Pending", "Approved", "Rejected", "Consumed"]),
      revision: z.number().int().min(0).max(2),
      approvedBy: z.string(),
      approvedByName: z.string(),
      decisionReason: z.string().max(2000),
      decidedAt: timestamp.nullable(),
      consumedAt: timestamp.nullable(),
      inspectionId: z.string(),
    })
    .strict(),
  reinspectionAuditLogs: z
    .object({
      requestId: z.string(),
      revision: z.number().int().min(0).max(2),
      from: z.string(),
      to: z.string(),
      actorUid: z.string(),
      reason: z.string().max(2000),
      at: timestamp,
    })
    .strict(),
  userAuthEmails: z
    .object({
      userId: z.string(),
      email: z.union([z.email(), z.literal("")]),
      emailVerified: z.boolean(),
      provider: z.string(),
      disabled: z.boolean(),
      updatedAt: timestamp,
    })
    .strict(),
  userAccessLogs: z.record(z.string(), z.unknown()),
  accessControl: z.record(z.string(), z.unknown()),
  notificationDepartments: z
    .object({
      active: z.boolean(),
      reviewerEmails: z.array(z.email()).max(30),
      supervisorEmails: z.array(z.email()).max(30),
      acknowledgerEmails: z.array(z.email()).max(30),
      criticalEmails: z.array(z.email()).max(30),
      criticalItemIds: z.array(z.string()).max(32),
    })
    .catchall(z.unknown()),
  notificationSettings: z
    .object({
      workflowEnabled: z.boolean(),
      expectedSenderEmail: z.email(),
      testRecipient: z.email(),
      appBaseUrl: z.url(),
      overdueHours: z.number().int().min(1).max(720),
    })
    .catchall(z.unknown()),
  notificationRoutes: z
    .object({
      active: z.boolean(),
      reviewerEmails: z.array(z.email()).max(30),
      supervisorEmails: z.array(z.email()).max(30),
      acknowledgerEmails: z.array(z.email()).max(30),
      criticalEmails: z.array(z.email()).max(30),
      criticalItemIds: z.array(z.string()).max(32),
    })
    .catchall(z.unknown()),
  notificationRecipients: z
    .object({
      userId: z.string(),
      displayName: z.string(),
      email: z.union([z.email(), z.literal("")]),
      delivery: z.enum(["default", "backup", "both"]).optional(),
      active: z.boolean(),
    })
    .catchall(z.unknown()),
  notificationRuntime: z.record(z.string(), z.unknown()),
  notificationOutbox: z
    .object({
      eventId: z.string(),
      eventType: z.string(),
      status: z.enum(["Pending", "Sent", "Failed", "Retry"]),
      deliveryState: z.string(),
      attempts: z.number().int().nonnegative(),
      uncertain: z.boolean(),
      retryAllowed: z.boolean(),
      createdAt: timestamp,
    })
    .catchall(z.unknown()),
  notificationLogs: z
    .object({
      eventId: z.string(),
      attempt: z.number().int().positive(),
      status: z.string(),
      at: timestamp,
    })
    .catchall(z.unknown()),
  notificationTestLimits: z
    .object({
      lastRequestedAt: timestamp,
      updatedBy: z.string(),
      lastEventId: z.string(),
    })
    .strict(),
};
const schemas = {
  ...notificationSchemas,
  signatureDefaults: z
    .object({
      userId: z.string(),
      role,
      displayName: z.string(),
      signatureVersion: z.number().int().positive(),
      versionId: z.string(),
      createdAt: timestamp,
      updatedAt: timestamp,
    })
    .strict(),
  signatureVersions: z
    .object({
      ...imageFields,
      userId: z.string(),
      role,
      displayName: z.string(),
      signatureVersion: z.number().int().positive(),
      createdAt: timestamp,
      updatedAt: timestamp,
    })
    .strict(),
  signatureMappings: z
    .object({
      templateVersionId: z.string(),
      sourceHash: z.string().regex(/^[a-f0-9]{64}$/),
      sheetName: z.string(),
      version: z.literal(1),
      pageWidth: z.number().positive(),
      pageHeight: z.number().positive(),
      firstDayColumn: z.number().int().positive(),
      firstDayX: z.number().nonnegative(),
      dailyColumnWidth: z.number().positive(),
      summaryOffsetX: z.number().nonnegative(),
      summaryWidth: z.number().positive(),
      padding: z.number().nonnegative(),
      pages: z
        .array(
          z
            .object({
              pageIndex: z.number().int().min(0).max(29),
              roles: z
                .object({
                  operator: position,
                  reviewer: position,
                  acknowledger: position,
                })
                .strict(),
            })
            .strict(),
        )
        .min(1)
        .max(30),
      createdAt: timestamp,
    })
    .strict(),
  inspectionSignatures: z
    .object({
      ...imageFields,
      inspectionId: z.string(),
      userId: z.string(),
      role,
      displayName: z.string(),
      signatureVersion: z.number().int().positive(),
      versionId: z.string(),
      mappingId: z.string(),
      revision: z.number().int().nonnegative(),
      signedAt: timestamp,
    })
    .strict(),
  users: z
    .object({
      name: z.string().min(1),
      roles: z.array(
        z.enum(["operator", "reviewer", "acknowledger", "technician"]),
      ),
      admin: z.boolean(),
      active: z.boolean(),
      email: z.string().max(254).optional(),
      approvalStatus: z.enum(["pending", "approved", "rejected"]).optional(),
      department: z.string().max(200).optional(),
      machineIds: z.array(z.string()).max(100).optional(),
      reviewAudiences: z
        .array(z.enum(["production", "maintenance"]))
        .max(2)
        .optional(),
      createdAt: timestamp.optional(),
      updatedAt: timestamp.optional(),
      updatedBy: z.string().optional(),
    })
    .strict(),
  machines: z
    .object({
      name: z.string().min(1),
      assetCode: z.string().min(1),
      department: z.string(),
      active: z.boolean(),
      templateVersionId: z.string(),
      printProfileId: z.string().optional(),
      printStatus: z.enum(["Ready", "Print Setup Required"]).optional(),
      updatedAt: timestamp,
    })
    .strict(),
  machinePhotos: z
    .object({
      image: z
        .string()
        .max(260000)
        .regex(/^data:image\/jpeg;base64,[A-Za-z0-9+/]+={0,2}$/),
      updatedBy: z.string().min(1),
      updatedAt: timestamp,
    })
    .strict(),
  activeTemplateVersions: z
    .object({
      machineId: z.string(),
      formFamily: z.string().regex(/^[a-z0-9-]{1,80}$/),
      frequency: z.enum(["daily", "weekly", "monthly", "yearly", "tbm"]),
      versionId: z.string(),
      updatedAt: timestamp,
    })
    .strict(),
  templateVersions: z
    .object({
      machineId: z.string(),
      formCode: z.string().min(1),
      formFamily: z
        .string()
        .regex(/^[a-z0-9-]{1,80}$/)
        .optional(),
      version: z.string().min(1),
      sheetName: z.string(),
      audience: z.enum(["production", "maintenance", "shared"]).optional(),
      periodPolicy: z.literal("calendar-v1").optional(),
      tbm: tbmTemplate.optional(),
      frequency: z.enum(["daily", "weekly", "monthly", "yearly", "tbm"]),
      items: z.array(item).min(1).max(32),
      sourceHash: z.string().regex(/^[a-f0-9]{64}$/),
      sourceFile: z.string(),
      company: z.string(),
      mapping: z
        .object({
          order: z.string(),
          title: z.string(),
          method: z.string(),
          standard: z.string(),
          cilt: z.string(),
          minutes: z.string(),
          startRow: z.number(),
          endRow: z.number(),
        })
        .strict(),
      createdAt: timestamp,
      printProfile: z.enum(["robot-ma07", "source-sheet", "prepared-sheet", "unverified"]),
      printProfileId: z.string().optional(),
    })
    .strict(),
  inspections: z
    .object({
      slotId: z.string().optional(),
      formFamily: z.string().optional(),
      inspectionType: z
        .enum(["daily", "weekly", "monthly", "yearly", "tbm"])
        .optional(),
      inspectionKind: z.enum(["normal", "reinspection"]).optional(),
      reinspectionRequestId: z.string().optional(),
      parentInspectionId: z.string().optional(),
      machineId: z.string(),
      machineName: z.string(),
      assetCode: z.string(),
      templateVersionId: z.string(),
      ownerUid: z.string(),
      ownerName: z.string(),
      date: z.iso.date(),
      status,
      results: z.array(result).min(1).max(32),
      revision: z.number().int().min(0),
      reason: z.string(),
      reviewedBy: z.string(),
      reviewedUid: z.string(),
      acknowledgedBy: z.string(),
      acknowledgedUid: z.string(),
      createdAt: timestamp,
      updatedAt: timestamp,
      submittedAt: timestamp.nullable(),
      reviewedAt: timestamp.nullable(),
      acknowledgedAt: timestamp.nullable(),
      completedAt: timestamp.nullable(),
      signatureRefs: signatureRefs.optional(),
      signatureMappingId: z.string().optional(),
      tbm: tbmRun.optional(),
    })
    .strict(),
  inspectionSections: z
    .object({
      inspectionId: z.string(),
      index: z.number().int().min(0).max(3),
      results: z.array(result).min(1).max(8),
      complete: z.boolean(),
      readingsComplete: z.boolean().optional(),
      revision: z.number().int().min(0),
      updatedAt: timestamp,
    })
    .strict(),
  auditLogs: z
    .object({
      inspectionId: z.string(),
      revision: z.number().int().min(0),
      from: z.union([status, z.literal("")]),
      to: status,
      actorUid: z.string(),
      actorName: z.string(),
      reason: z.string(),
      results: z.array(result),
      tbm: tbmRun.optional(),
      at: timestamp,
      signatureId: z.string().nullable().optional(),
      signatureRole: role.nullable().optional(),
      signatureVersion: z.number().int().positive().nullable().optional(),
    })
    .strict(),
  printProfiles: z
    .object({
      templateVersionId: z.string(),
      sourceHash: z.string().regex(/^[a-f0-9]{64}$/),
      sourceFile: z.string(),
      sheetName: z.string(),
      status: z.enum(["Ready", "Print Setup Required"]),
      renderer: z.enum(["robot-ma07", "source-sheet", "prepared-sheet", "excel-draft"]),
      layoutJson: z.string().max(700000),
      createdBy: z.string(),
      createdAt: timestamp,
      updatedBy: z.string().optional(),
      updatedAt: timestamp.optional(),
    })
    .strict(),
  importSources: z
    .object({
      sourceHash: z.string(),
      sheetName: z.string(),
      machineId: z.string(),
      templateVersionId: z.string(),
      actorUid: z.string(),
      at: timestamp,
    })
    .strict(),
  importErrors: z
    .object({
      actorUid: z.string(),
      sourceFile: z.string(),
      sourceHash: z.string(),
      message: z.string().max(2000),
      status: z.literal("Import Failed"),
      at: timestamp,
    })
    .strict(),
  importJobs: z
    .object({
      templateVersionId: z.string(),
      sourceFile: z.string(),
      sourceHash: z.string(),
      actorUid: z.string(),
      at: timestamp,
      status: z.literal("Imported").optional(),
      printStatus: z.enum(["Ready", "Print Setup Required"]).optional(),
      origin: z.enum(["migration", "print-adjustment"]).optional(),
    })
    .strict(),
};
const safeId = z
  .string()
  .min(1)
  .max(1500)
  .refine(
    (id) =>
      !id.includes("/") && ![".", ".."].includes(id) && !/^__.*__$/.test(id),
    "Invalid document ID",
  );
const collections = Object.fromEntries(
  collectionNames.map((name) => [
    name,
    [
      "printProfiles",
      "activeTemplateVersions",
      "machinePhotos",
      "inspectionPeriods",
      "formPackages",
      "formPackageChunks",
      "ma07Catalog",
      "importSources",
      "importErrors",
      "signatureDefaults",
      "signatureVersions",
      "signatureMappings",
      "inspectionSignatures",
    ].includes(name) || Object.hasOwn(notificationSchemas, name)
      ? z
          .array(z.object({ id: safeId, data: schemas[name] }).strict())
          .default([])
      : z.array(z.object({ id: safeId, data: schemas[name] }).strict()),
  ]),
);
const schema = z
  .object({
    format: z.literal("factorycheck-backup"),
    version: z.union([z.literal(1), z.literal(2), z.literal(3)]),
    projectId: z.string().min(1),
    exportedAt: z.iso.datetime(),
    collections: z.object(collections).strict(),
  })
  .strict();
export function validateBackup(input) {
  const b = schema.parse(input);
  const guard = b.collections.accessControl.find((r) => r.id === "admins");
  if (guard) {
    const activeAdmins = b.collections.users.filter(
      (r) =>
        r.data.admin &&
        r.data.active &&
        (r.data.approvalStatus || "approved") === "approved",
    ).length;
    if (guard.data.count !== activeAdmins || activeAdmins < 1)
      throw new Error(
        "Administrator counter does not match active approved users",
      );
  }
  for (const [name, rows] of Object.entries(b.collections)) {
    if (new Set(rows.map((r) => r.id)).size !== rows.length)
      throw new Error(`Duplicate ID in ${name}`);
  }
  const m = new Map(b.collections.machines.map((r) => [r.id, r.data])),
    t = new Map(b.collections.templateVersions.map((r) => [r.id, r.data])),
    u = new Set(b.collections.users.map((r) => r.id)),
    docs = new Map(b.collections.inspections.map((r) => [r.id, r.data]));
  for (const { id } of b.collections.machinePhotos)
    if (!m.has(id)) throw Error("Machine photo has no matching machine");
  for (const { id, data } of b.collections.activeTemplateVersions) {
    const current = t.get(data.versionId);
    if (
      !current ||
      current.machineId !== data.machineId ||
      (current.formFamily || "routine") !== data.formFamily ||
      current.frequency !== data.frequency ||
      id !== [data.machineId, data.formFamily, data.frequency].join("__")
    )
      throw Error("Active form binding invalid");
  }
  const printProfiles = new Map(
    b.collections.printProfiles.map((r) => [r.id, r.data]),
  );
  for (const [id, profile] of printProfiles) {
    const template = t.get(id);
    if (
      !template ||
      profile.templateVersionId !== id ||
      profile.sourceHash !== template.sourceHash ||
      profile.sheetName !== template.sheetName
    )
      throw Error("Print profile binding invalid");
    const layout = JSON.parse(profile.layoutJson);
    if (
      layout.format !== 1 ||
      !Array.isArray(layout.cells) ||
      !Array.isArray(layout.rows) ||
      !Array.isArray(layout.columns)
    )
      throw Error("Print source layout invalid");
    if (
      profile.status === "Ready" &&
      (!["robot-ma07", "source-sheet", "prepared-sheet"].includes(profile.renderer) ||
        !(profile.renderer === "prepared-sheet"
          ? b.collections.formPackages.some((r) => r.id === id && r.data.sourceHash === template.sourceHash && r.data.sheet === template.sheetName)
          : b.collections.signatureMappings.some((r) => r.id === id)))
    )
      throw Error("Ready print mapping missing");
  }
  for (const row of b.collections.templateChunks) {
    const d = row.data;
    if (
      row.id !== `${d.templateVersionId}__${d.index}` ||
      t.get(d.templateVersionId)?.sourceHash !== d.sourceHash ||
      d.index >= d.total
    )
      throw Error("Original template chunk binding invalid");
  }
  for (const [id, p] of printProfiles) {
    const a = JSON.parse(p.layoutJson).archive;
    if (!a) continue;
    const owner = a.templateVersionId || id,
      parts = b.collections.templateChunks.filter(
        (c) => c.data.templateVersionId === owner,
      );
    if (
      a.sourceHash !== p.sourceHash ||
      parts.length !== a.chunkCount ||
      parts.some(
        (c) =>
          c.data.total !== a.chunkCount || c.data.sourceHash !== a.sourceHash,
      ) ||
      new Set(parts.map((c) => c.data.index)).size !== a.chunkCount
    )
      throw Error("Original template archive incomplete");
  }
  for (const row of b.collections.importSources) {
    const source = row.data,
      template = t.get(source.templateVersionId);
    if (
      !template ||
      source.sourceHash !== template.sourceHash ||
      source.sheetName !== template.sheetName ||
      source.machineId !== template.machineId ||
      !(row.id === source.sourceHash + "__" + source.sheetName ||
        (printProfiles.get(template.id || source.templateVersionId)?.renderer === "prepared-sheet" &&
          row.id === source.sourceHash + "__" + source.templateVersionId))
    )
      throw Error("Import source binding invalid");
  }
  for (const [id, d] of m) {
    if (
      d.assetCode !== id ||
      !t.has(d.templateVersionId) ||
      (d.printProfileId &&
        (d.printProfileId !== d.templateVersionId ||
          printProfiles.get(d.printProfileId)?.status !== d.printStatus))
    )
      throw new Error("Machine/template reference invalid");
  }
  for (const d of t.values()) {
    if (!m.has(d.machineId)) throw new Error("Template machine missing");
    if (d.printProfileId && !printProfiles.has(d.printProfileId))
      throw Error("Template print profile missing");
  }
  for (const d of docs.values()) {
    const form = t.get(d.templateVersionId);
    if (
      !m.has(d.machineId) ||
      !u.has(d.ownerUid) ||
      !form ||
      form.machineId !== d.machineId ||
      form.items.length !== d.results.length ||
      d.results.some(
        (r, i) =>
          r.itemId !== form.items[i].id || (r.value === "X" && !r.note.trim()),
      ) ||
      (!["Draft", "Returned"].includes(d.status) &&
        d.results.some((r) => !r.value || r.minutes <= 0))
    )
      throw new Error("Inspection reference/results invalid");
  }
  for (const row of b.collections.inspectionSlots) {
    const s = row.data,
      d = docs.get(s.inspectionId),
      form = d && t.get(d.templateVersionId);
    if (
      row.id !== `${s.machineId}__${s.formFamily}__${s.frequency}__${s.date}` ||
      (s.status === "Conflict"
        ? s.inspectionId !== "" || s.revision !== -1
        : !d ||
          !form ||
          d.inspectionKind === "reinspection" ||
          d.machineId !== s.machineId ||
          d.date !== s.date ||
          (form.formFamily || "routine") !== s.formFamily ||
          form.frequency !== s.frequency ||
          d.status !== s.status ||
          d.revision !== s.revision)
    )
      throw Error("Inspection slot binding invalid");
  }
  for (const row of b.collections.reinspectionRequests) {
    const r = row.data,
      original = docs.get(r.parentInspectionId),
      f = original && t.get(original.templateVersionId);
    if (
      !original ||
      !f ||
      !u.has(r.requestedBy) ||
      r.inspectionId !== `reinspect__${row.id}` ||
      r.machineId !== original.machineId ||
      r.date !== original.date ||
      r.formFamily !== (f.formFamily || "routine") ||
      r.frequency !== f.frequency ||
      r.slotId !==
        `${r.machineId}__${r.formFamily}__${r.frequency}__${r.date}` ||
      (r.status !== "Pending" &&
        (!u.has(r.approvedBy) || r.approvedBy === r.requestedBy)) ||
      (r.status === "Consumed" &&
        docs.get(r.inspectionId)?.reinspectionRequestId !== row.id)
    )
      throw Error("Reinspection approval binding invalid");
  }
  for (const row of b.collections.reinspectionAuditLogs) {
    if (
      row.id !== `${row.data.requestId}_${row.data.revision}` ||
      !b.collections.reinspectionRequests.some(
        (r) => r.id === row.data.requestId,
      ) ||
      !u.has(row.data.actorUid)
    )
      throw Error("Reinspection audit binding invalid");
  }
  for (const [id, d] of docs) {
    if (d.inspectionKind === "reinspection") {
      const r = b.collections.reinspectionRequests.find(
        (r) => r.id === d.reinspectionRequestId,
      )?.data;
      if (
        !r ||
        r.status !== "Consumed" ||
        r.inspectionId !== id ||
        r.requestedBy !== d.ownerUid ||
        r.parentInspectionId !== d.parentInspectionId ||
        r.inspectionDate !== d.date
      )
        throw Error("Reinspection document has no consumed approval");
    } else if (
      d.inspectionKind === "normal" &&
      !b.collections.inspectionSlots.some(
        (s) => s.id === d.slotId && s.data.inspectionId === id,
      )
    )
      throw Error("Normal inspection has no bound unique slot");
  }
  for (const row of b.collections.reinspectionRequests) {
    const r = row.data;
    for (let revision = 0; revision <= r.revision; revision++) {
      const a = b.collections.reinspectionAuditLogs.find(
        (a) => a.id === `${row.id}_${revision}`,
      )?.data;
      if (
        !a ||
        (revision === 0 &&
          (a.from !== "" ||
            a.to !== "Pending" ||
            a.actorUid !== r.requestedBy)) ||
        (revision === 1 &&
          (a.from !== "Pending" ||
            !["Approved", "Rejected"].includes(a.to) ||
            a.actorUid !== r.approvedBy)) ||
        (revision === 2 &&
          (a.from !== "Approved" ||
            a.to !== "Consumed" ||
            a.actorUid !== r.requestedBy))
      )
        throw Error("Reinspection approval audit missing or mismatched");
    }
  }
  for (const [id, d] of docs) {
    const pieces = b.collections.inspectionSections
      .filter((r) => r.data.inspectionId === id)
      .sort((a, b) => a.data.index - b.data.index);
    if (
      pieces.length !== Math.ceil(d.results.length / 8) ||
      pieces.some((r, i) => r.id !== `${id}_${i}`) ||
      JSON.stringify(pieces.flatMap((r) => r.data.results)) !==
        JSON.stringify(d.results)
    )
      throw new Error("Inspection sections missing or mismatched");
  }
  for (const r of b.collections.auditLogs) {
    if (
      !docs.has(r.data.inspectionId) ||
      r.id !== `${r.data.inspectionId}_${r.data.revision}`
    )
      throw new Error("Audit reference invalid");
  }
  for (const [id, d] of docs) {
    const log = b.collections.auditLogs.find(
      (r) => r.id === `${id}_${d.revision}`,
    );
    if (
      !log ||
      log.data.to !== d.status ||
      JSON.stringify(log.data.results) !== JSON.stringify(d.results)
    )
      throw new Error("Latest audit log missing/mismatch");
  }
  const versions = new Map(
      b.collections.signatureVersions.map((r) => [r.id, r.data]),
    ),
    snapshots = new Map(
      b.collections.inspectionSignatures.map((r) => [r.id, r.data]),
    ),
    mappings = new Map(
      b.collections.signatureMappings.map((r) => [r.id, r.data]),
    );
  for (const [id, v] of versions) {
    if (
      id !== `${v.userId}__${v.role}__${v.signatureVersion}` ||
      !u.has(v.userId)
    )
      throw new Error("Signature version identity invalid");
    const bytes = atob(v.signatureImage.slice(22)),
      num = (n) =>
        [0, 1, 2, 3].reduce((a, i) => a * 256 + bytes.charCodeAt(n + i), 0);
    if (num(16) !== v.width || num(20) !== v.height)
      throw new Error("Signature PNG dimensions invalid");
  }
  for (const row of b.collections.signatureDefaults) {
    const d = row.data,
      v = versions.get(d.versionId);
    if (
      row.id !== `${d.userId}__${d.role}` ||
      !v ||
      v.userId !== d.userId ||
      v.role !== d.role ||
      v.signatureVersion !== d.signatureVersion
    )
      throw new Error("Default signature reference invalid");
  }
  for (const [id, mapping] of mappings) {
    const form = t.get(id);
    if (
      !form ||
      mapping.templateVersionId !== id ||
      mapping.sourceHash !== form.sourceHash ||
      mapping.sheetName !== form.sheetName
    )
      throw new Error("Signature mapping source invalid");
  }
  for (const [id, snapshot] of snapshots) {
    const d = docs.get(snapshot.inspectionId),
      v = versions.get(snapshot.versionId),
      event = b.collections.auditLogs.find(
        (r) => r.id === `${snapshot.inspectionId}_${snapshot.revision}`,
      )?.data;
    if (
      !d ||
      !v ||
      !(
        (snapshot.mappingId === d.templateVersionId &&
          mappings.has(snapshot.mappingId)) ||
        (snapshot.mappingId === "" &&
          (printProfiles.get(d.templateVersionId)?.status ===
            "Print Setup Required" ||
            ["source-sheet", "robot-ma07","prepared-sheet"].includes(
              printProfiles.get(d.templateVersionId)?.renderer,
            )))
      ) ||
      id !== `${snapshot.inspectionId}_${snapshot.revision}_${snapshot.role}` ||
      v.userId !== snapshot.userId ||
      v.role !== snapshot.role ||
      v.signatureVersion !== snapshot.signatureVersion ||
      v.signatureImage !== snapshot.signatureImage ||
      v.width !== snapshot.width ||
      v.height !== snapshot.height ||
      !event ||
      event.signatureId !== id ||
      event.actorUid !== snapshot.userId ||
      JSON.stringify(event.at) !== JSON.stringify(snapshot.signedAt)
    )
      throw new Error("Signature snapshot/audit invalid");
  }
  for (const [id, d] of docs) {
    if (
      ["Draft", "Returned"].includes(d.status) &&
      Object.keys(d.signatureRefs ?? {}).length
    )
      throw new Error("Unsigned draft contains signatures");
    for (const [r, ref] of Object.entries(d.signatureRefs ?? {})) {
      const s = snapshots.get(ref),
        uid =
          r === "operator"
            ? d.ownerUid
            : r === "reviewer"
              ? d.reviewedUid
              : d.acknowledgedUid,
        at =
          r === "operator"
            ? d.submittedAt
            : r === "reviewer"
              ? d.reviewedAt
              : d.acknowledgedAt;
      if (
        !s ||
        s.inspectionId !== id ||
        s.role !== r ||
        s.userId !== uid ||
        s.mappingId !== d.signatureMappingId ||
        JSON.stringify(s.signedAt) !== JSON.stringify(at)
      )
        throw new Error("Active signature reference invalid");
    }
  }
  for (const row of b.collections.auditLogs) {
    const event = row.data;
    if (event.signatureId) {
      const s = snapshots.get(event.signatureId);
      if (
        !s ||
        event.signatureRole !== s.role ||
        event.signatureVersion !== s.signatureVersion
      )
        throw new Error("Signature audit metadata invalid");
    }
  }

  return b;
}
export function serializeValue(value, isTimestamp) {
  if (value === null || typeof value !== "object") return value;
  if (isTimestamp(value))
    return {
      __type: "timestamp",
      seconds: value.seconds,
      nanoseconds: value.nanoseconds,
    };
  if (Array.isArray(value))
    return value.map((v) => serializeValue(v, isTimestamp));
  return Object.fromEntries(
    Object.entries(value).map(([k, v]) => [k, serializeValue(v, isTimestamp)]),
  );
}
export function reviveValue(value, Timestamp) {
  if (value === null || typeof value !== "object") return value;
  if (value.__type === "timestamp")
    return new Timestamp(value.seconds, value.nanoseconds);
  if (Array.isArray(value)) return value.map((v) => reviveValue(v, Timestamp));
  return Object.fromEntries(
    Object.entries(value).map(([k, v]) => [k, reviveValue(v, Timestamp)]),
  );
}

// Recovery must never replay queued emails or restore a stale test-verification gate.
export function restoreNotificationData(collection, data) {
  if (collection === "inspectionControl")
    return { ...data, state: "needs-migration" };
  if (collection === "userAuthEmails")
    return {
      ...data,
      email: "",
      emailVerified: false,
      provider: "",
      disabled: true,
    };
  if (collection === "notificationSettings")
    return { ...data, workflowEnabled: false, emergencyStop: true };
  if (collection === "notificationRuntime")
    return {
      ...data,
      authLookupReady: false,
      recipientHealth: { reviewer: "unknown", acknowledger: "unknown" },
      recipientHealthAt: null,
      effectiveWorkflowEnabled: false,
      workflowReadinessError:
        "Restored: send a new test and release emergency stop",
      verifiedSender: "",
      verifiedTestRecipient: "",
      lastSuccessfulTestAt: null,
      workflowStartedAt: null,
      cursorAt: "",
      cursorName: "",
      backlogCursor: "",
      lastError: "Restored: reconfigure and send a new test before activation",
    };
  if (collection === "notificationOutbox" && data.status !== "Sent")
    return {
      ...data,
      status: "Failed",
      deliveryState:
        data.deliveryState === "Sending" ? "Unknown" : data.deliveryState,
      uncertain: data.uncertain || data.deliveryState === "Sending",
      retryAllowed: true,
      retryAcknowledgedDuplicateRisk: false,
      errorCode: "RESTORED_QUEUE_HELD",
      lastError: "Restored queue: held for manual review; no automatic replay",
    };
  return data;
}
