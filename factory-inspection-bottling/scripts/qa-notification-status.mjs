// Local demo only; never use a live account or transmit email.
import "./qa-ux-phase1-seed.mjs";
import { getApps } from "firebase-admin/app";
import { getFirestore, Timestamp } from "firebase-admin/firestore";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
const { chromium } = await import(
  process.env.FACTORYCHECK_PLAYWRIGHT_MODULE || "playwright"
);
const db = getFirestore(getApps()[0]),
  now = Timestamp.now();
const settings = {
  workflowEnabled: false,
  notificationMode: "automatic-role",
  emergencyStop: false,
  expectedSenderEmail: "sender@example.test",
  testRecipient: "test@example.test",
  appBaseUrl: "https://demo.example.test",
  overdueHours: 24,
};
await db.doc("notificationSettings/global").set(settings);
await db
  .doc("notificationRuntime/state")
  .set({
    workerVersion: 1,
    heartbeatAt: now,
    lastSuccessfulTestAt: now,
    sender: "sender@example.test",
  });
for (const [id, status] of [
  ["sample-pending", "Pending"],
  ["sample-failed", "Failed"],
  ["sample-sent", "Sent"],
])
  await db
    .doc(`notificationOutbox/${id}`)
    .set({
      eventId: id,
      eventType: "Test",
      inspectionId: "",
      sourceRevision: -1,
      sourceStatus: "",
      status,
      deliveryState: "Idle",
      attempts: 1,
      uncertain: false,
      retryAllowed: false,
      createdBy: "qa-admin",
      createdAt: now,
      availableAt: now,
    });
const browser = await chromium.launch({
  executablePath: process.env.FACTORYCHECK_BROWSER_PATH,
});
const context = await browser.newContext({
  viewport: { width: 390, height: 844 },
});
const errors = [];
const checks = [];
try {
  await context.route("**/*", (r) =>
    ["127.0.0.1", "localhost"].includes(new URL(r.request().url()).hostname)
      ? r.continue()
      : r.abort(),
  );
  const page = await context.newPage();
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("http://127.0.0.1:5188/profile");
  await page.evaluate(async () => {
    const { auth } = await import("/src/lib/firebase.ts");
    if (auth.app.options.projectId !== "demo-factory-inspection")
      throw Error("Demo project required");
    const { GoogleAuthProvider, signInWithCredential } =
      await import("/node_modules/.vite/deps/firebase_auth.js");
    await signInWithCredential(
      auth,
      GoogleAuthProvider.credential(
        JSON.stringify({
          sub: "qa-admin",
          email: "qa-admin@example.test",
          email_verified: true,
          name: "qa-admin",
        }),
      ),
    );
  });
  await page.goto("http://127.0.0.1:5188/settings#notifications");
  const section = page.locator("#notifications");
  await section.getByText(/ระบบแจ้งเตือนยังไม่พร้อม/).waitFor();
  assert.match(
    await section.innerText(),
    /รอส่ง\/รอลองใหม่ 1 · ส่งไม่สำเร็จ 1/,
  );
  checks.push("v1 not ready and bounded queue totals");
  await db
    .doc("notificationRuntime/state")
    .set({
      workerVersion: 4,
      heartbeatAt: Timestamp.now(),
      recipientHealthAt: Timestamp.now(),
      recipientHealth: { reviewer: "ready", acknowledger: "ready" },
      authLookupReady: true,
      effectiveWorkflowEnabled: true,
      verifiedSender: settings.expectedSenderEmail,
      verifiedTestRecipient: settings.testRecipient,
      lastSuccessfulTestAt: now,
      lastError: "",
    });
  await section.getByRole("button", { name: "อัปเดตสถานะ" }).click();
  await section.getByText(/พร้อมส่งอีเมลอัตโนมัติ/).waitFor();
  checks.push("v4 with server-verified roles and sender ready");
  await db
    .doc("notificationRuntime/state")
    .update({ "recipientHealth.reviewer": "missing" });
  await section.getByRole("button", { name: "อัปเดตสถานะ" }).click();
  await section.getByText(/รอตรวจบัญชีผู้รับ/).waitFor();
  checks.push("missing recipient prevents ready display");
  await db.doc("notificationSettings/global").update({ emergencyStop: true });
  await section.getByRole("button", { name: "อัปเดตสถานะ" }).click();
  await section.getByText(/หยุดแจ้งเตือนฉุกเฉินโดยผู้ดูแล/).waitFor();
  checks.push("emergency stop visible");
  assert.equal(
    await page.evaluate(
      () => document.documentElement.scrollWidth > innerWidth,
    ),
    false,
  );
  assert.deepEqual(errors, []);
  await fs.mkdir("docs/qa/email-v4", { recursive: true });
  await page.screenshot({
    path: "docs/qa/email-v4/settings-mobile.png",
    fullPage: true,
  });
  console.log(
    JSON.stringify({
      project: "demo-factory-inspection",
      checks,
      pageErrors: errors,
      emailsSent: 0,
    }),
  );
} finally {
  await context.close();
  await browser.close();
}
