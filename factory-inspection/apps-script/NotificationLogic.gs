/** Pure notification rules. Provider and Firestore APIs are deliberately absent. */
var NotificationLogic = (function () {
  var statuses = {
    Draft: "แบบร่าง",
    Submitted: "รอตรวจสอบ",
    Reviewed: "รอรับทราบ",
    Returned: "ส่งกลับแก้ไข",
    Acknowledged: "รับทราบแล้ว",
    Completed: "เสร็จสมบูรณ์",
  };
  function emails(values) {
    if (!Array.isArray(values) || values.length > 50)
      throw new Error("MailApp รองรับไม่เกิน 50 ผู้รับต่ออีเมล");
    return Array.from(
      new Set(
        values.map(function (value) {
          var email = String(value).trim().toLowerCase();
          if (
            email.length > 254 ||
            !/^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/.test(email)
          )
            throw new Error("อีเมลผู้รับไม่ถูกต้อง");
          return email;
        }),
      ),
    );
  }
  function config(value) {
    if (
      !value ||
      typeof value.workflowEnabled !== "boolean" ||
      !Number.isInteger(value.overdueHours) ||
      value.overdueHours < 1 ||
      value.overdueHours > 720
    )
      throw new Error("ค่าตั้งแจ้งเตือนไม่ถูกต้อง");
    if (!/^https:\/\/[^/?#@\s]+\/?$/.test(value.appBaseUrl))
      throw new Error("URL เว็บต้องเป็น HTTPS origin โดยไม่มี path");
    emails([value.expectedSenderEmail]);
    emails([value.testRecipient]);
    return value;
  }
  function severity(audit) {
    return (audit.results || []).some(function (r) {
      return r.value === "X";
    })
      ? "warning"
      : "normal";
  }
  function enabled(settings, type) {
    // Core workflow notifications are automatic; legacy route/event switches
    // do not override the current role policy.
    return ["Submitted", "Returned", "Reviewed"].indexOf(type) >= 0;
  }
  function qualifies(audit) {
    return (
      audit &&
      audit.from !== audit.to &&
      enabled(null, audit.to) &&
      (audit.to !== "Submitted" || severity(audit) !== "normal")
    );
  }
  function ready(settings, runtime, sender) {
    return (
      settings.emergencyStop !== true &&
      runtime.workerVersion >= 4 &&
      runtime.authLookupReady === true &&
      runtime.verifiedSender === sender &&
      runtime.verifiedTestRecipient === settings.testRecipient &&
      Boolean(runtime.lastSuccessfulTestAt)
    );
  }
  function plans(audit) {
    if (!qualifies(audit)) return [];
    if (!audit.at || !Number.isFinite(Date.parse(audit.at)))
      throw new Error("Audit ไม่มีเวลาที่เชื่อถือได้");
    return [
      {
        eventType: audit.to,
        inspectionId: audit.inspectionId,
        sourceRevision: audit.revision,
        auditId: audit.id,
        sourceStatus: audit.to,
        sourceAt: audit.at,
        availableAt: audit.at,
      },
    ];
  }
  function cut(value, length) {
    value = String(value == null ? "" : value);
    return value.length > length ? value.slice(0, length) + "…" : value;
  }
  function escape(value) {
    return String(value).replace(/[&<>"']/g, function (c) {
      return {
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#39;",
      }[c];
    });
  }
  function time(value) {
    return value
      ? new Date(value).toLocaleString("th-TH", {
          timeZone: "Asia/Bangkok",
          hour12: false,
        })
      : "ยังไม่มีข้อมูล";
  }
  function message(event, audit, inspection, template, routing, settings, to) {
    config(settings);
    var level = severity(audit, routing),
      names = { normal: "ปกติ", warning: "ผิดปกติ", critical: "วิกฤต" },
      action =
        event.eventType === "Overdue"
          ? "เอกสารค้างเกินกำหนด"
          : event.eventType === "Returned"
            ? "ส่งกลับแก้ไข"
            : event.eventType === "Reviewed"
              ? "มีเอกสารตรวจเช็คเครื่องจักรรอรับทราบ"
              : event.eventType === "Acknowledged"
                ? "รับทราบผลตรวจแล้ว"
                : event.eventType === "Completed"
                  ? "ดำเนินการตรวจเช็คเสร็จสมบูรณ์"
                  : "ส่งผลตรวจ",
      url =
        settings.appBaseUrl.replace(/\/$/, "") +
        "/inspect/" +
        encodeURIComponent(event.inspectionId),
      abnormal = (audit.results || [])
        .filter(function (r) {
          return r.value === "X";
        })
        .map(function (r) {
          var item = template.items.find(function (i) {
            return i.id === r.itemId;
          });
          if (!item) throw new Error("ผลตรวจไม่ตรงกับ Template ต้นฉบับ");
          return (
            "ข้อ " +
            item.order +
            " " +
            cut(item.title, 200) +
            " — " +
            cut(r.note, 500)
          );
        }),
      subject = cut(
        "[FactoryCheck][" +
          names[level] +
          "] " +
          action +
          " · " +
          inspection.assetCode +
          " [" +
          event.eventId.slice(-12) +
          "]",
        180,
      ).replace(/[\r\n]+/g, " "),
      lines = [
        action,
        "เครื่องจักร: " + cut(inspection.machineName, 200),
        "รหัสทรัพย์สิน: " + cut(inspection.assetCode, 200),
        "วันที่ตรวจ: " + inspection.date,
        "เวลาส่งผลตรวจ: " +
          time(
            inspection.submittedAt ||
              (audit.to === "Submitted" ? audit.at : null),
          ),
        "เวลาเหตุการณ์: " + time(audit.at),
        "ผู้ตรวจ: " + cut(inspection.ownerName, 200),
        "ผู้ดำเนินการ: " + cut(audit.actorName, 200),
        "ระดับความรุนแรง: " + names[level],
        "สถานะในเหตุการณ์: " + statuses[audit.to],
        "สถานะปัจจุบัน: " + statuses[inspection.status],
        "รายการผิดปกติ:",
        abnormal.length ? abnormal.join("\n") : "ไม่พบ X",
        audit.to === "Returned"
          ? "เหตุผลส่งกลับ: " + cut(audit.reason, 500)
          : "",
        "เปิดเอกสาร (ต้องยืนยันตัวตนและมีสิทธิ์): " + url,
        "Event ID: " + event.eventId,
        "เวลาข้างต้นเป็นเวลาส่งผล/เหตุการณ์ ระบบเดิมไม่ได้เก็บเวลาเริ่มตรวจแยกจากวันที่ตรวจ",
      ];
    return {
      to: emails(to),
      subject: subject,
      body: lines.filter(Boolean).join("\n"),
      htmlBody:
        '<div style="font-family:sans-serif;white-space:pre-wrap">' +
        lines.filter(Boolean).map(escape).join("\n") +
        '</div><p><a href="' +
        escape(url) +
        '">เปิดเอกสาร</a></p>',
      severity: level,
      url: url,
    };
  }
  function testMessage(event, settings) {
    config(settings);
    return {
      to: emails([settings.testRecipient]),
      subject:
        "[FactoryCheck] ทดสอบระบบอีเมล [" + event.eventId.slice(-12) + "]",
      body:
        "ทดสอบคิวแจ้งเตือน Google Apps Script + MailApp\nผู้ขอ: " +
        event.createdBy +
        "\nEvent ID: " +
        event.eventId +
        "\nไม่มีผลตรวจหรือลายเซ็นบุคคลจริง",
      severity: "normal",
      url: settings.appBaseUrl,
    };
  }
  return {
    enabled: enabled,
    emails: emails,
    config: config,
    qualifies: qualifies,
    ready: ready,
    severity: severity,
    plans: plans,
    message: message,
    testMessage: testMessage,
  };
})();
