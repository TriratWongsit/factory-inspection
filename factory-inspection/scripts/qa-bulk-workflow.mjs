// Synthetic local demo only: do not connect to the factory project or send mail.
import "./qa-ux-phase3-seed.mjs";
import { getApps } from "firebase-admin/app";
import { getFirestore, Timestamp } from "firebase-admin/firestore";
import fs from "node:fs/promises";
import assert from "node:assert/strict";
const { chromium } = await import(
  process.env.FACTORYCHECK_PLAYWRIGHT_MODULE || "playwright"
);
const db = getFirestore(getApps()[0]);
const ref = JSON.parse(
  await fs.readFile(
    new URL("../src/data/reference.json", import.meta.url),
    "utf8",
  ),
);
const mapping = JSON.parse(
  await fs.readFile(
    new URL("../src/data/signature-mapping-reference.json", import.meta.url),
    "utf8",
  ),
);
const { id: tid, ...form } = ref.template;
await db
  .doc(`signatureMappings/${tid}`)
  .set({ ...mapping, templateVersionId: tid, createdAt: Timestamp.now() });
const original = (await db.doc("inspections/qa-submitted").get()).data();
for (let i = 1; i <= 21; i++) {
  const date = `2026-10-${String(i).padStart(2, "0")}`,
    id = `bulk-qa-${i}`;
  const slot = `${original.machineId}__routine__${form.frequency}__${date}`;
  const results = original.results.map((r, n) => ({
    ...r,
    value: i === 21 && n === 0 ? "X" : "/",
    note: i === 21 && n === 0 ? "ทดสอบผิดปกติ" : "",
  }));
  await db
    .doc(`inspections/${id}`)
    .set({
      ...original,
      machineName: `Bulk Fixture ${String(i).padStart(2, "0")}`,
      date,
      revision: 1,
      results,
      signatureRefs: {},
      signatureMappingId: tid,
      slotId: slot,
    });
  await db
    .doc(`inspectionSlots/${slot}`)
    .set({
      machineId: original.machineId,
      formFamily: "routine",
      frequency: form.frequency,
      date,
      inspectionId: id,
      status: "Submitted",
      revision: 1,
      createdAt: Timestamp.now(),
      updatedAt: Timestamp.now(),
    });
}
if (process.env.FACTORYCHECK_LEGACY_UI === "1") {
  // Extra read-only fixtures exercise pagination past the first 50. They are
  // deliberately never selected for signing by this test.
  for (let i = 1; i <= 35; i++) {
    await db.doc(`inspections/bulk-page-${i}`).set({
      ...original,
      machineName: `Pagination Fixture ${i}`,
      date: `2026-10-${String(((i - 1) % 31) + 1).padStart(2, "0")}`,
      revision: 1,
      results: original.results.map((r) => ({ ...r, value: "/", note: "" })),
      signatureRefs: {},
      signatureMappingId: tid,
    });
  }
}
const browser = await chromium.launch({
  executablePath: process.env.FACTORYCHECK_BROWSER_PATH,
});
const checks = [],
  errors = [];
let popups = 0,
  dialogs = 0;
async function login(uid, role) {
  const ctx = await browser.newContext({
    viewport: { width: 390, height: 844 },
  });
  await ctx.route("**/*", (r) =>
    ["localhost", "127.0.0.1"].includes(new URL(r.request().url()).hostname)
      ? r.continue()
      : r.abort(),
  );
  const page = await ctx.newPage();
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("popup", () => popups++);
  page.on("dialog", async (dialog) => {
    dialogs++;
    await dialog.accept();
  });
  await page.goto("http://127.0.0.1:5188/profile");
  await page.evaluate(
    async ({ uid, role }) => {
      const { auth } = await import("/src/lib/firebase.ts");
      if (auth.app.options.projectId !== "demo-factory-inspection")
        throw Error("Demo emulator required");
      const { GoogleAuthProvider, signInWithCredential } =
        await import("/node_modules/.vite/deps/firebase_auth.js");
      await signInWithCredential(
        auth,
        GoogleAuthProvider.credential(
          JSON.stringify({
            sub: uid,
            email: `${uid}@example.test`,
            email_verified: true,
            name: uid,
          }),
        ),
      );
      const { profileFor } = await import("/src/services/repository.ts");
      const { saveDefaultSignature } =
        await import("/src/services/signatures.ts");
      const canvas = document.createElement("canvas");
      canvas.width = 180;
      canvas.height = 50;
      const g = canvas.getContext("2d");
      g.lineWidth = 2;
      g.beginPath();
      g.moveTo(10, 30);
      g.bezierCurveTo(40, 0, 50, 50, 80, 25);
      g.bezierCurveTo(110, 0, 120, 50, 165, 20);
      g.stroke();
      await saveDefaultSignature(await profileFor(uid), role, {
        signatureImage: canvas.toDataURL(),
        width: 180,
        height: 50,
      });
    },
    { uid, role },
  );
  await page.goto("http://127.0.0.1:5188/dashboard");
  await page.locator("main h1").waitFor();
  if (process.env.FACTORYCHECK_LEGACY_UI === "1") {
    await page.getByLabel("ตั้งแต่วันที่").fill("2026-10-01");
    await page.getByLabel("ถึงวันที่").fill("2026-10-31");
    await page.getByText("งานที่ต้องดำเนินการ", { exact: true }).waitFor();
  }
  return { page, ctx };
}
try {
  const rev = await login("qa-rev", "reviewer");
  let section = rev.page.getByRole("region", { name: "ดำเนินการหลายเอกสาร" });
  await section
    .getByRole("button", { name: "ยืนยันตรวจสอบทั้งหมด", exact: true })
    .click();
  if (process.env.FACTORYCHECK_LEGACY_UI === "1") {
    await section.getByText("56 รายการรอดำเนินการ", { exact: false }).waitFor();
    await section.getByRole("button", { name: "เลือกทั้งหมดที่แสดง" }).click();
    await section.getByText("เลือก 55 รายการ", { exact: true }).waitFor();
    await section.getByRole("button", { name: "ยกเลิกการเลือก" }).click();
    checks.push("loaded all 56 monthly rows across pages and selected 55 eligible");
  }
  const abnormal = section
    .locator("article")
    .filter({ hasText: "Bulk Fixture 21" });
  assert.equal(await abnormal.getByRole("checkbox").isDisabled(), true);
  await abnormal.locator("summary").click();
  assert.match(await abnormal.innerText(), /ทดสอบผิดปกติ/);
  for (let i = 1; i <= 20; i++)
    await section
      .locator("article")
      .filter({ hasText: `Bulk Fixture ${String(i).padStart(2, "0")}` })
      .getByRole("checkbox")
      .check();
  if (process.env.FACTORYCHECK_LEGACY_UI === "1") {
    assert.equal(await section.evaluate((el) => el.getBoundingClientRect().right <= innerWidth + 1), true);
  } else {
    assert.equal(await rev.page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
  }
  await section
    .getByRole("button", { name: "ยืนยันตรวจสอบทั้งหมด (20)" })
    .click();
  try { await section.getByText("สำเร็จ 20 / 20 รายการ").waitFor({ timeout: 20000 }); }
  catch (error) { console.log("review summary", (await section.innerText()).slice(-4000)); throw error; }
  checks.push("reviewer signs 20; X is blocked and detail visible; bulk controls fit mobile");
  await rev.ctx.close();
  const ack = await login("qa-ack", "acknowledger");
  section = ack.page.getByRole("region", { name: "ดำเนินการหลายเอกสาร" });
  await section
    .getByRole("button", { name: "รับทราบทั้งหมด", exact: true })
    .click();
  for (let i = 1; i <= 20; i++)
    await section
      .locator("article")
      .filter({ hasText: `Bulk Fixture ${String(i).padStart(2, "0")}` })
      .getByRole("checkbox")
      .check();
  await section.getByRole("button", { name: "รับทราบทั้งหมด (20)" }).click();
  await section.getByText("สำเร็จ 20 / 20 รายการ").waitFor({ timeout: 60000 });
  checks.push("acknowledger signs 20 with separate confirmation");
  for (let i = 1; i <= 20; i++) {
    const d = (await db.doc(`inspections/bulk-qa-${i}`).get()).data();
    assert.equal(d.status, "Acknowledged");
    assert.ok(
      (await db.doc(`inspectionSignatures/bulk-qa-${i}_2_reviewer`).get())
        .exists,
    );
    assert.ok(
      (await db.doc(`inspectionSignatures/bulk-qa-${i}_3_acknowledger`).get())
        .exists,
    );
    assert.ok((await db.doc(`auditLogs/bulk-qa-${i}_2`).get()).exists);
    assert.ok((await db.doc(`auditLogs/bulk-qa-${i}_3`).get()).exists);
  }
  assert.equal(dialogs, 2);
  assert.equal(popups, 0);
  assert.deepEqual(errors, []);
  console.log(
    JSON.stringify({
      project: "demo-factory-inspection",
      checks,
      dialogs,
      popups,
      errors,
      emailsSent: 0,
    }),
  );
  await ack.ctx.close();
} finally {
  await browser.close();
}
