/** Queue lifecycle. All calls that can send email go through the injected provider. */
var NotificationService = (function () {
  function create(store, provider, clock, hash, auth) {
    var recipients = NotificationRecipients.create(store, auth, clock);
    function idFor(plan) {
      return (
        "ev_" +
        hash(plan.auditId + "|" + plan.sourceRevision + "|" + plan.eventType)
      );
    }
    function queue(plan) {
      var id = idFor(plan),
        now = clock();
      return store.createEvent(
        id,
        Object.assign({}, plan, {
          eventId: id,
          status: "Pending",
          deliveryState: "Idle",
          attempts: 0,
          uncertain: false,
          retryAllowed: true,
          createdBy: "worker",
          createdAt: now,
          availableAt: new Date(plan.availableAt),
        }),
      );
    }
    function commitAttempt(snap, patch, log, existingAttempt) {
      var attempt = existingAttempt || snap.data.attempts + 1,
        logId = snap.id + "__" + attempt;
      var result = store.commit([
        store.write(
          "notificationOutbox",
          snap.id,
          Object.assign({ updatedAt: clock(), attempts: attempt }, patch),
          { updateTime: snap.updateTime },
          true,
        ),
        store.write(
          "notificationLogs",
          logId,
          Object.assign(
            {
              eventId: snap.id,
              attempt: attempt,
              eventType: snap.data.eventType,
              inspectionId: snap.data.inspectionId || "",
              sourceRevision: snap.data.sourceRevision,
              provider: provider.name,
              at: clock(),
            },
            log,
          ),
          existingAttempt ? undefined : { exists: false },
          Boolean(existingAttempt),
        ),
      ]);
      return {
        id: snap.id,
        updateTime: result.writeResults[0].updateTime,
        data: Object.assign({}, snap.data, patch, { attempts: attempt }),
      };
    }
    function failed(snap, code, error, uncertain, existingAttempt) {
      var result = commitAttempt(
        snap,
        {
          status: "Failed",
          deliveryState: uncertain ? "Unknown" : "Idle",
          uncertain: Boolean(uncertain),
          retryAllowed: code !== "SUPERSEDED" && code !== "INVALID_REQUEST",
          errorCode: code,
          lastError: String(error).slice(0, 500),
        },
        {
          status: "Failed",
          errorCode: code,
          errorMessage: String(error).slice(0, 500),
          uncertain: Boolean(uncertain),
        },
        existingAttempt,
      );
      if (code !== "SUPERSEDED")
        store.patch("notificationRuntime", "state", {
          adminAlert: String(error).slice(0, 500),
          adminAlertCode: code,
          adminAlertEventId: snap.id,
          adminAlertAt: clock(),
        });
      return result;
    }
    function retry(snap, error) {
      var attempt = snap.data.attempts + 1;
      if (attempt >= 5) return failed(snap, "RETRY_EXHAUSTED", error, false);
      return commitAttempt(
        snap,
        {
          status: "Retry",
          deliveryState: "Idle",
          uncertain: false,
          retryAllowed: true,
          errorCode: "PRE_SEND_RETRY",
          lastError: String(error).slice(0, 500),
          availableAt: new Date(
            clock().getTime() +
              Math.min(60, Math.pow(2, attempt - 1) * 5) * 60000,
          ),
        },
        {
          status: "Retry",
          errorCode: "PRE_SEND_RETRY",
          errorMessage: String(error).slice(0, 500),
          uncertain: false,
        },
      );
    }
    function latestTransition(inspectionId) {
      var cursor = null;
      for (var page = 0; page < 5; page++) {
        var rows = store.query(
          "auditLogs",
          [store.filter("inspectionId", "EQUAL", inspectionId)],
          [
            ["revision", "DESCENDING"],
            ["__name__", "DESCENDING"],
          ],
          20,
          cursor,
        );
        var found = rows.find(function (row) {
          return row.data.from !== row.data.to;
        });
        if (found) return Object.assign({ id: found.id }, found.data);
        if (rows.length < 20) return null;
        var last = rows[rows.length - 1];
        cursor = [
          { integerValue: String(last.data.revision) },
          { referenceValue: last.name },
        ];
      }
      throw new Error("ประวัติเปลี่ยนสถานะยาวเกินรอบตรวจ ไม่ส่งโดยเดาสถานะ");
    }
    function process(snap, settings, runtime, sender) {
      var event = snap.data,
        now = clock(),
        payload;
      if (
        ["Pending", "Retry"].indexOf(event.status) < 0 ||
        event.deliveryState === "Sending" ||
        Date.parse(event.availableAt) > now.getTime()
      )
        return "Skipped";
      if (event.uncertain && !event.retryAcknowledgedDuplicateRisk)
        return "Uncertain";
      if (sender !== settings.expectedSenderEmail.toLowerCase())
        throw new Error("ผู้ส่งไม่ตรงค่าตั้ง");
      try {
        if (event.eventType === "Test") {
          var serverTest =
            event.origin === "apps-script" &&
            event.createdBy === "worker" &&
            event.requestedByEmail === sender;
          var actor = serverTest ? null : store.get("users", event.createdBy);
          if (
            (!serverTest &&
              (!actor || !actor.data.active || !actor.data.admin)) ||
            snap.id.indexOf("test__" + event.createdBy + "__") !== 0
          )
            return failed(
              snap,
              "INVALID_REQUEST",
              "ผู้ขอทดสอบไม่มีสิทธิ์ผู้ดูแล",
              false,
            );
          payload = NotificationLogic.testMessage(event, settings);
        } else {
          if (!NotificationLogic.ready(settings, runtime, sender))
            return "Disabled";
          if (!NotificationLogic.enabled(settings, event.eventType))
            return failed(
              snap,
              "SUPERSEDED",
              "ปิดแจ้งเตือนเหตุการณ์นี้",
              false,
            );
          var auditSnapshot = store.get("auditLogs", event.auditId),
            inspectionSnapshot = store.get("inspections", event.inspectionId);
          if (!auditSnapshot || !inspectionSnapshot)
            return failed(
              snap,
              "INVALID_REQUEST",
              "ไม่พบต้นฉบับเหตุการณ์/เอกสาร",
              false,
            );
          var audit = Object.assign(
              { id: auditSnapshot.id },
              auditSnapshot.data,
            ),
            inspection = inspectionSnapshot.data;
          if (
            audit.inspectionId !== event.inspectionId ||
            audit.revision !== event.sourceRevision ||
            audit.to !== event.sourceStatus ||
            audit.from === audit.to
          )
            return failed(
              snap,
              "INVALID_REQUEST",
              "Event ไม่ตรง Audit ที่บันทึกจริง",
              false,
            );
          if (
            event.eventType !== audit.to ||
            audit.at !== event.sourceAt ||
            inspection.revision < audit.revision
          )
            return failed(
              snap,
              "INVALID_REQUEST",
              "ประเภท/เวลา/Revision ไม่ตรง Audit ที่บันทึกจริง",
              false,
            );
          if (!NotificationLogic.qualifies(audit))
            return failed(
              snap,
              "SUPERSEDED",
              "ผลตรวจปกติ ไม่มี X จึงไม่ส่งอีเมลแจ้งความผิดปกติ",
              false,
            );
          var template = store.get(
              "templateVersions",
              inspection.templateVersionId,
            ),
            route = {};
          if (!template) throw new Error("ไม่พบ Template ต้นฉบับ");
          var resolved = recipients.resolve(event, audit, inspection, route),
            to = resolved.to;
          payload = NotificationLogic.message(
            event,
            audit,
            inspection,
            template.data,
            route,
            settings,
            to,
          );
          payload.recipientBindings = resolved.bindings;
        }
        payload.eventId = snap.id;
        if (provider.remainingQuota() < payload.to.length)
          return retry(
            snap,
            "โควตาผู้รับ MailApp ไม่พอ ยังไม่ได้เรียก sendEmail",
          );
      } catch (error) {
        // Every failure in this block is known to precede any provider send.
        if (
          error.code === 429 ||
          error.code >= 500 ||
          /BUDGET_EXCEEDED/.test(error.message || "")
        )
          return retry(snap, error.message);
        return failed(
          snap,
          error.notificationCode || "PRE_SEND_ERROR",
          error.message || error,
          false,
        );
      }
      var lease = commitAttempt(
        snap,
        {
          deliveryState: "Sending",
          uncertain: false,
          retryAcknowledgedDuplicateRisk: false,
          leaseUntil: new Date(now.getTime() + 10 * 60000),
          lastAttemptAt: now,
          sender: sender,
          recipientEmails: payload.to,
          recipientBindings: payload.recipientBindings || [],
          subject: payload.subject,
          severity: payload.severity,
          errorCode: "",
          lastError: "",
        },
        {
          status: "Sending",
          sender: sender,
          recipientEmails: payload.to,
          recipientBindings: payload.recipientBindings || [],
          subject: payload.subject,
          uncertain: false,
        },
      );
      try {
        provider.send(payload);
      } catch (error) {
        // MailApp cannot distinguish accepted-then-timed-out from not accepted.
        // Never automatically resend this event after an ambiguous provider call.
        return failed(
          lease,
          "PROVIDER_OUTCOME_UNKNOWN",
          error.message || error,
          true,
          lease.data.attempts,
        );
      }
      // If this commit fails after send, the durable Sending lease is recovered
      // as Unknown. Retrying a commit must never re-invoke provider.send().
      var sent = commitAttempt(
        lease,
        {
          status: "Sent",
          deliveryState: "Idle",
          uncertain: false,
          retryAllowed: false,
          sentAt: clock(),
          errorCode: "",
          lastError: "",
        },
        {
          status: "Sent",
          sender: sender,
          recipientEmails: payload.to,
          recipientBindings: payload.recipientBindings || [],
          subject: payload.subject,
          uncertain: false,
        },
        lease.data.attempts,
      );
      if (runtime.adminAlertEventId === snap.id)
        store.patch("notificationRuntime", "state", {
          adminAlert: "",
          adminAlertCode: "",
          adminAlertEventId: "",
        });
      if (event.eventType === "Test")
        store.patch("notificationRuntime", "state", {
          verifiedSender: sender,
          verifiedTestRecipient: settings.testRecipient,
          lastSuccessfulTestAt: clock(),
          lastTestEventId: snap.id,
        });
      return sent;
    }
    function recover(snap) {
      return failed(
        snap,
        "PROVIDER_OUTCOME_UNKNOWN",
        "Sending lease หมดอายุ ต้องตรวจ Sent ด้วย Event ID ก่อนอนุมัติส่งซ้ำ",
        true,
        snap.data.attempts,
      );
    }
    return {
      queue: queue,
      process: process,
      recover: recover,
      latestTransition: latestTransition,
      idFor: idFor,
    };
  }
  return { create: create };
})();
