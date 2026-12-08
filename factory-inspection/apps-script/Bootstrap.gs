/** Run this first, signed in as the intended sender. No web app deployment. */
function sendInitialTest() {
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(1000)) throw new Error("มีการส่งทดสอบกำลังทำงาน");
  try {
    var properties = PropertiesService.getScriptProperties();
    var expected = (
      properties.getProperty("EXPECTED_SENDER") ||
      "machine.inspection.notify@gmail.com"
    ).toLowerCase();
    var recipient = (
      properties.getProperty("TEST_RECIPIENT") || ""
    ).toLowerCase();
    var actual = String(Session.getEffectiveUser().getEmail()).toLowerCase();
    if (!actual || actual !== expected)
      throw new Error("ให้เรียกด้วยบัญชีผู้ส่ง " + expected + " เท่านั้น");
    if (!/^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/.test(recipient))
      throw new Error("อีเมลทดสอบไม่ถูกต้อง");
    var key =
      "INITIAL_TEST_" +
      Utilities.base64EncodeWebSafe(expected + "|" + recipient).replace(
        /=+$/,
        "",
      );
    var previous = JSON.parse(properties.getProperty(key) || "null");
    if (previous && previous.status === "Sent") {
      console.log(JSON.stringify(previous));
      return previous; // Same sender/recipient pair is not sent twice.
    }
    if (previous && ["Sending", "Unknown"].indexOf(previous.status) >= 0)
      throw new Error(
        "ผลส่งเดิมยังไม่ชัดเจน ต้องตรวจกล่อง Sent ด้วย Event ID ก่อน ห้ามลองส่งซ้ำอัตโนมัติ",
      );
    if (MailApp.getRemainingDailyQuota() < 1)
      throw new Error("โควตา MailApp ไม่พอ ยังไม่ได้ส่ง");
    var event = {
      eventId: "initial-test-" + Utilities.getUuid(),
      sender: actual,
      recipient: recipient,
      status: "Sending",
      startedAt: new Date().toISOString(),
    };
    properties.setProperty(key, JSON.stringify(event));
    try {
      MailApp.sendEmail({
        to: recipient,
        name: "FactoryCheck",
        subject: "[FactoryCheck] ทดสอบระบบอีเมล [" + event.eventId + "]",
        body:
          "ทดสอบ Google Apps Script + MailApp สำหรับ Factory Machine Inspection\n\n" +
          "ผู้ส่ง: " +
          actual +
          "\nผู้รับ: " +
          recipient +
          "\nเวลา: " +
          event.startedAt +
          "\nEvent ID: " +
          event.eventId +
          "\n\nอีเมลนี้เป็นข้อมูลทดสอบ ไม่มีผลตรวจหรือลายเซ็นบุคคลจริง\n" +
          "กรุณาตรวจกล่องขาเข้าและ Spam เพื่อยืนยันว่าได้รับอีเมล",
      });
    } catch (error) {
      event.status = "Unknown";
      event.error = String(error.message || error).slice(0, 500);
      properties.setProperty(key, JSON.stringify(event));
      throw error; // MailApp has no provider idempotency key or delivery lookup.
    }
    event.status = "Sent";
    event.sentAt = new Date().toISOString();
    properties.setProperty(key, JSON.stringify(event));
    properties.setProperty("BOOTSTRAP_SUCCESS", JSON.stringify(event));
    console.log(JSON.stringify(event));
    return event;
  } finally {
    lock.releaseLock();
  }
}
