/** Trusted Firestore roles + live Firebase Auth; no UI role or manual routes. */
var NotificationRecipients = (function () {
  function approved(p) {
    // Existing pre-approval-system accounts are approved by the same legacy
    // convention as RBAC Rules; pending/rejected/disabled accounts never qualify.
    return (
      p &&
      p.active === true &&
      (!p.approvalStatus || p.approvalStatus === "approved")
    );
  }
  function missing(message) {
    var error = new Error(message);
    error.notificationCode = "NO_VALID_RECIPIENT";
    throw error;
  }
  function create(store, auth) {
    function resolve(event, audit, inspection) {
      if (!auth)
        throw new Error("ต้องอัปเดต Worker สำหรับตรวจ Firebase Authentication");
      var role, selected;
      if (event.eventType === "Returned") {
        role = "operator";
        var owner =
          inspection.ownerUid && store.get("users", inspection.ownerUid);
        selected = owner ? [owner] : [];
      } else {
        role =
          event.eventType === "Submitted"
            ? "reviewer"
            : event.eventType === "Reviewed"
              ? "acknowledger"
              : "";
        if (!role) throw new Error("ประเภทผู้รับไม่ถูกต้อง");
        // Bounded pagination scans inactive entries too, so they cannot hide
        // active users after the first page. Never send a truncated recipient list.
        selected = [];
        var cursor = null;
        for (var page = 0; page < 5; page++) {
          var rows = store.query(
            "users",
            [store.filter("roles", "ARRAY_CONTAINS", role)],
            [["__name__", "ASCENDING"]],
            20,
            cursor,
          );
          selected = selected.concat(
            rows.filter(function (row) {
              return approved(row.data);
            }),
          );
          if (rows.length < 20) break;
          if (page === 4)
            missing(
              "บัญชีในบทบาทเกินขอบเขตตรวจต่อรอบ ไม่ส่งรายชื่อที่ไม่ครบ กรุณาติดต่อผู้ดูแล",
            );
          cursor = [{ referenceValue: rows[rows.length - 1].name }];
        }
      }
      selected = selected.filter(function (row) {
        return approved(row.data) && (row.data.roles || []).indexOf(role) >= 0;
      });
      if (!selected.length)
        missing("ไม่พบผู้รับ " + role + " ที่ Active และได้รับอนุมัติ");
      var accounts = auth.lookup(
          selected.map(function (row) {
            return row.id;
          }),
        ),
        bindings = [];
      selected.forEach(function (row) {
        var account = accounts.find(function (a) {
          return a.localId === row.id;
        });
        var email = NotificationAuth.verifiedGoogleEmail(account, row.id);
        if (email)
          bindings.push({
            uid: row.id,
            role: role,
            machineId: inspection.machineId,
            email: email,
            source: "firebase-auth",
            assignment:
              event.eventType === "Returned" ? "document-owner" : "role",
          });
      });
      var to = Array.from(
        new Set(
          bindings.map(function (b) {
            return b.email;
          }),
        ),
      );
      if (!to.length)
        missing(
          "ไม่มีอีเมล Google ที่ยืนยันแล้วสำหรับ " +
            role +
            " กรุณาตรวจบัญชีผู้ใช้",
        );
      if (to.length > 50)
        missing(
          "ผู้รับเกิน 50 อีเมลต่อข้อความตามข้อจำกัด MailApp ไม่ได้ส่งบางส่วน",
        );
      return { to: NotificationLogic.emails(to), bindings: bindings };
    }
    return { resolve: resolve };
  }
  return { create: create };
})();
