function notificationHash_(value) {
  return Utilities.computeDigest(
    Utilities.DigestAlgorithm.SHA_256,
    value,
    Utilities.Charset.UTF_8,
  )
    .map(function (b) {
      return ("0" + ((b + 256) % 256).toString(16)).slice(-2);
    })
    .join("");
}
function notificationContext_() {
  var props = PropertiesService.getScriptProperties(),
    project = props.getProperty("PROJECT_ID"),
    sender = String(Session.getEffectiveUser().getEmail()).toLowerCase(),
    expected = (
      props.getProperty("EXPECTED_SENDER") || ""
    ).toLowerCase();
  if (project !== "factorycheck-bottling-2570" || !expected)
    throw new Error("ตั้งค่า PROJECT_ID และ EXPECTED_SENDER ของหน่วยบรรจุสุราก่อน");
  if (!sender || sender !== expected)
    throw new Error("รันด้วยบัญชีผู้ส่ง " + expected + " เท่านั้น");
  var store = NotificationFirestore.create(project);
  return {
    store: store,
    sender: sender,
    auth: NotificationAuth.create(project),
    service: NotificationService.create(
      store,
      GmailMailAppProvider,
      function () {
        return new Date();
      },
      notificationHash_,
      NotificationAuth.create(project),
    ),
  };
}
/** Run after the standalone MailApp test succeeded. Creates only notification data. */
function initializeNotifications() {
  var props = PropertiesService.getScriptProperties(),
    test = JSON.parse(props.getProperty("BOOTSTRAP_SUCCESS") || "null"),
    context = notificationContext_(),
    s = context.store;
  if (!test || test.status !== "Sent" || test.sender !== context.sender)
    throw new Error("ต้องส่ง sendInitialTest ด้วยบัญชีนี้ให้สำเร็จก่อน");
  var existing = s.get("notificationSettings", "global");
  if (!existing)
    s.commit([
      s.write(
        "notificationSettings",
        "global",
        {
          workflowEnabled: false,
          notificationMode: "automatic-role",
          emergencyStop: false,
          expectedSenderEmail: context.sender,
          testRecipient: test.recipient,
          appBaseUrl: "https://factorycheck-bottling-2570.web.app",
          overdueHours: 24,
          updatedAt: new Date(),
          updatedBy: "worker",
        },
        { exists: false },
      ),
    ]);
  if (
    existing &&
    existing.data.expectedSenderEmail.toLowerCase() !== context.sender
  )
    throw new Error("ค่าผู้ส่งใน Firestore ไม่ตรงบัญชีนี้");
  var now = new Date(),
    id = "test__bootstrap__" + notificationHash_(test.eventId);
  s.createEvent(id, {
    eventId: id,
    eventType: "Test",
    inspectionId: "",
    sourceRevision: -1,
    auditId: "",
    sourceStatus: "",
    sourceAt: test.startedAt,
    createdBy: "bootstrap",
    status: "Sent",
    deliveryState: "Idle",
    attempts: 1,
    uncertain: false,
    retryAllowed: false,
    sender: test.sender,
    recipientEmails: [test.recipient],
    createdAt: new Date(test.startedAt),
    availableAt: new Date(test.startedAt),
    sentAt: new Date(test.sentAt),
    bootstrapEventId: test.eventId,
  });
  try {
    s.commit([
      s.write(
        "notificationLogs",
        id + "__1",
        {
          eventId: id,
          eventType: "Test",
          attempt: 1,
          inspectionId: "",
          sourceRevision: -1,
          status: "Sent",
          provider: "gmail-mailapp",
          sender: test.sender,
          recipientEmails: [test.recipient],
          at: new Date(test.sentAt),
          subject: "Bootstrap MailApp test",
          uncertain: false,
        },
        { exists: false },
      ),
    ]);
  } catch (e) {
    if (
      e.code !== 409 &&
      e.code !== 412 &&
      e.status !== "ALREADY_EXISTS" &&
      e.status !== "FAILED_PRECONDITION"
    )
      throw e;
  }
  s.patch("notificationRuntime", "state", {
    verifiedSender: test.sender,
    verifiedTestRecipient: test.recipient,
    lastSuccessfulTestAt: new Date(test.sentAt),
    lastTestEventId: id,
    heartbeatAt: now,
    workerVersion: 4,
    triggerMinutes: 5,
    lastError: "",
  });
  console.log(
    "Firestore notification collections initialized; v4 uses automatic role notifications after readiness checks",
  );
}
function installNotificationTrigger() {
  var context = notificationContext_(),
    settings = context.store.get("notificationSettings", "global"),
    runtime = context.store.get("notificationRuntime", "state");
  if (
    !settings ||
    !runtime ||
    runtime.data.verifiedSender !== context.sender ||
    !runtime.data.lastSuccessfulTestAt
  )
    throw new Error(
      "ตั้งค่า Firestore และส่งทดสอบให้สำเร็จก่อนติดตั้ง Trigger",
    );
  var triggers = ScriptApp.getProjectTriggers().filter(function (t) {
    return t.getHandlerFunction() === "notificationTick";
  });
  if (!triggers.length)
    ScriptApp.newTrigger("notificationTick")
      .timeBased()
      .everyMinutes(5)
      .create();
  console.log(
    "Trigger every 5 minutes; scheduling may be delayed by Google or quotas",
  );
}
function notificationTick() {
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(1000)) return;
  var s;
  try {
    var context = notificationContext_();
    s = context.store;
    var settingSnapshot = s.get("notificationSettings", "global"),
      runtimeSnapshot = s.get("notificationRuntime", "state");
    if (!settingSnapshot || !runtimeSnapshot)
      throw new Error("เรียก initializeNotifications ก่อน");
    var settings = NotificationLogic.config(settingSnapshot.data),
      runtime = runtimeSnapshot.data,
      now = new Date(),
      service = context.service;
    try {
      runtime.authLookupReady = context.auth.checkAccess(context.sender);
      runtime.authLookupError = "";
    } catch (authError) {
      runtime.authLookupReady = false;
      runtime.authLookupError = String(authError.message || authError).slice(
        0,
        500,
      );
    }
    s.patch("notificationRuntime", "state", {
      workerVersion: 4,
      authLookupReady: runtime.authLookupReady,
      authLookupError: runtime.authLookupError,
    });
    if (settings.expectedSenderEmail.toLowerCase() !== context.sender)
      throw new Error("ผู้ส่งเปลี่ยนแล้ว ให้ติดตั้ง/ทดสอบด้วยบัญชีใหม่");
    runtime.workerVersion = 4;
    var ready = NotificationLogic.ready(settings, runtime, context.sender);
    s.patch("notificationRuntime", "state", {
      effectiveWorkflowEnabled: Boolean(ready),
      workflowReadinessError:
        settings.emergencyStop === true
          ? "ผู้ดูแลหยุดแจ้งเตือนฉุกเฉิน"
          : !runtime.authLookupReady
            ? runtime.authLookupError
            : !ready
              ? "ต้องส่งทดสอบจากบัญชีผู้ส่งนี้ให้สำเร็จก่อน"
              : "",
    });
    // Ingest committed transitions even while paused/unready. Delivery is held,
    // and the durable cursor prevents losing events during emergency stop.
    {
      if (!runtime.workflowStartedAt) {
        s.patch("notificationRuntime", "state", {
          workflowStartedAt: new Date(runtime.heartbeatAt || now),
          cursorAt: new Date(runtime.heartbeatAt || now).toISOString(),
          cursorName: "",
          backlogCursor: "",
        });
        runtime.workflowStartedAt = new Date(
          runtime.heartbeatAt || now,
        ).toISOString();
        runtime.cursorAt = runtime.workflowStartedAt;
        runtime.cursorName = "";
      }
      var cursor = runtime.cursorName
        ? [
            { timestampValue: runtime.cursorAt },
            { referenceValue: runtime.cursorName },
          ]
        : null;
      var audits = s.query(
        "auditLogs",
        [
          s.filter(
            "at",
            "GREATER_THAN_OR_EQUAL",
            new Date(runtime.workflowStartedAt),
          ),
        ],
        [
          ["at", "ASCENDING"],
          ["__name__", "ASCENDING"],
        ],
        5,
        cursor,
      );
      audits.forEach(function (row) {
        NotificationLogic.plans(
          Object.assign({ id: row.id }, row.data),
          settings.overdueHours,
        ).forEach(function (p) {
          if (NotificationLogic.enabled(settings, p.eventType))
            service.queue(p);
        });
        s.patch("notificationRuntime", "state", {
          cursorAt: row.data.at,
          cursorName: row.name,
        });
      });
    }
    var expired = s.query(
      "notificationOutbox",
      [
        s.filter("deliveryState", "EQUAL", "Sending"),
        s.filter("leaseUntil", "LESS_THAN_OR_EQUAL", now),
      ],
      [
        ["leaseUntil", "ASCENDING"],
        ["__name__", "ASCENDING"],
      ],
      2,
    );
    expired.forEach(function (row) {
      service.recover(row);
    });
    var dueFilters = [
      s.filter("status", "IN", ["Pending", "Retry"]),
      s.filter("availableAt", "LESS_THAN_OR_EQUAL", now),
    ];
    if (!ready) dueFilters.push(s.filter("eventType", "EQUAL", "Test"));
    var due = s.query(
      "notificationOutbox",
      dueFilters,
      [
        ["availableAt", "ASCENDING"],
        ["__name__", "ASCENDING"],
      ],
      4,
    );
    due.forEach(function (row) {
      service.process(row, settings, runtime, context.sender);
    });
    // This is a health snapshot, not a recipient list or a delivery gate.
    // Each event still resolves recipients again immediately before sending.
    var recipientHealth = { reviewer: "unknown", acknowledger: "unknown" };
    if (runtime.authLookupReady) {
      var resolver = NotificationRecipients.create(s, context.auth);
      [
        ["reviewer", "Submitted"],
        ["acknowledger", "Reviewed"],
      ].forEach(function (entry) {
        try {
          var found = resolver.resolve(
            { eventType: entry[1] },
            {},
            { machineId: "" },
          );
          recipientHealth[entry[0]] = found.to.length ? "ready" : "missing";
        } catch (e) {
          recipientHealth[entry[0]] =
            e.notificationCode === "NO_VALID_RECIPIENT" ? "missing" : "unknown";
        }
      });
    }
    s.patch("notificationRuntime", "state", {
      heartbeatAt: new Date(),
      sender: context.sender,
      lastError: "",
      workerVersion: 4,
      triggerMinutes: 5,
      recipientHealth: recipientHealth,
      recipientHealthAt: new Date(),
    });
  } catch (error) {
    if (s) {
      try {
        s.patch("notificationRuntime", "state", {
          heartbeatAt: new Date(),
          lastError: String(error.message || error).slice(0, 500),
        });
      } catch (ignored) {
        console.error("Cannot persist worker error");
      }
    }
    throw error;
  } finally {
    lock.releaseLock();
  }
}
/** End-to-end queue test by the trusted Apps Script owner; no public endpoint. */
function sendQueuedTest() {
  var c = notificationContext_(),
    settings = c.store.get("notificationSettings", "global"),
    runtime = c.store.get("notificationRuntime", "state");
  if (!settings || !runtime)
    throw new Error("เรียก initializeNotifications ก่อน");
  var config = NotificationLogic.config(settings.data),
    bootstrap = JSON.parse(
      PropertiesService.getScriptProperties().getProperty(
        "BOOTSTRAP_SUCCESS",
      ) || "null",
    );
  if (
    !bootstrap ||
    bootstrap.sender !== c.sender ||
    config.expectedSenderEmail.toLowerCase() !== c.sender
  )
    throw new Error("ผู้ส่ง/ผลทดสอบไม่ตรง");
  var id =
      "test__worker__" +
      notificationHash_(
        bootstrap.eventId + "|" + c.sender + "|" + config.testRecipient + "|" + Utilities.getUuid(),
      ),
    now = new Date();
  c.store.createEvent(id, {
    eventId: id,
    eventType: "Test",
    origin: "apps-script",
    requestedByEmail: c.sender,
    inspectionId: "",
    sourceRevision: -1,
    auditId: "",
    sourceStatus: "",
    sourceAt: "",
    createdBy: "worker",
    status: "Pending",
    deliveryState: "Idle",
    attempts: 0,
    uncertain: false,
    retryAllowed: true,
    createdAt: now,
    availableAt: now,
  });
  c.service.process(
    c.store.get("notificationOutbox", id),
    config,
    runtime.data,
    c.sender,
  );
  var result = c.store.get("notificationOutbox", id).data;
  console.log(
    JSON.stringify({
      eventId: id,
      status: result.status,
      errorCode: result.errorCode || "",
    }),
  );
}
