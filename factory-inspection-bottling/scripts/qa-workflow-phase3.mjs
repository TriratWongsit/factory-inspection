// Synthetic local demo only. Never connect this runner to a live project.
import "./qa-ux-phase1-seed.mjs";
import fs from "node:fs/promises";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
const { chromium } = await import(
  process.env.FACTORYCHECK_PLAYWRIGHT_MODULE || "playwright"
);
const base = "http://127.0.0.1:5188";
const out = new URL("../docs/qa/phase3/browser/", import.meta.url).pathname;
await fs.mkdir(out, { recursive: true });
const browser = await chromium.launch({
  executablePath: process.env.FACTORYCHECK_BROWSER_PATH,
});
const errors = [],
  checks = [],
  contexts = [];
let popups = 0,
  cancelNextConfirmation = false;
const confirmations = [];
async function login(uid, role) {
  const context = await browser.newContext({
    viewport: { width: 1440, height: 1000 },
    acceptDownloads: true,
  });
  contexts.push(context);
  await context.route("**/*", (route) =>
    ["localhost", "127.0.0.1"].includes(new URL(route.request().url()).hostname)
      ? route.continue()
      : route.abort(),
  );
  const page = await context.newPage();
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("dialog", async (dialog) => {
    confirmations.push(dialog.message());
    if (cancelNextConfirmation) {
      cancelNextConfirmation = false;
      await dialog.dismiss();
    } else await dialog.accept();
  });
  page.on("popup", () => popups++);
  await page.goto(`${base}/profile`);
  await page.evaluate(async (uid) => {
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
  }, uid);
  await page.goto(`${base}/dashboard`);
  await page.locator("main h1").waitFor();
  if (role) {
    await page.evaluate(async (role) => {
      const { auth } = await import("/src/lib/firebase.ts");
      const { profileFor } = await import("/src/services/repository.ts");
      const { saveDefaultSignature } =
        await import("/src/services/signatures.ts");
      const canvas = document.createElement("canvas");
      canvas.width = 180;
      canvas.height = 50;
      const ctx = canvas.getContext("2d");
      ctx.strokeStyle = "#15352b";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(10, 30);
      ctx.bezierCurveTo(40, 0, 50, 50, 80, 25);
      ctx.bezierCurveTo(110, 0, 120, 50, 165, 20);
      ctx.stroke();
      await saveDefaultSignature(await profileFor(auth.currentUser.uid), role, {
        signatureImage: canvas.toDataURL(),
        width: 180,
        height: 50,
      });
    }, role);
  }
  return page;
}
async function check(name, fn) {
  await fn();
  checks.push(name);
  console.log("PASS", name);
}
async function download(page, name, button) {
  const pending = page.waitForEvent("download");
  await button.click();
  const result = await pending;
  assert.equal(await result.failure(), null);
  await result.saveAs(out + name);
}
try {
  const admin = await login("qa-admin"),
    op = await login("qa-op", "operator"),
    rev = await login("qa-rev", "reviewer"),
    ack = await login("qa-ack", "acknowledger");
  for (const [file, asset, count, label] of [
    [
      fileURLToPath(new URL("../../MA-02/MA-07 Erector.xls", import.meta.url)),
      "TD-1900000019-1",
      13,
      "erector-xls",
    ],
    [
      new URL("../work/phase2-palletizer.xlsx", import.meta.url).pathname,
      "TD-19000000624",
      17,
      "palletizer-xlsx",
    ],
  ]) {
    await check(
      `${label}: upload once, automatic mapping and saved preview`,
      async () => {
        await admin.goto(`${base}/import`);
        await admin.locator('input[type="file"]').setInputFiles(file);
        await admin.getByLabel("ตรวจเครื่อง รายการ และตัวอย่างแล้ว").check();
        await admin
          .getByRole("button", { name: "ยืนยัน Import", exact: true })
          .click({ timeout: 30000 });
        await admin.getByRole("heading", { name: /นำเข้าสำเร็จ/ }).waitFor();
        await admin.screenshot({
          path: out + label + "-import.png",
          fullPage: true,
        });
      },
    );
    let inspectionUrl;
    await check(
      `${label}: draft has no signatures, operator selects / X and signs`,
      async () => {
        await op.goto(`${base}/inspect/new?machine=${asset}`);
        await op
          .getByRole("button", { name: "เริ่มตรวจ", exact: true })
          .click();
        await op.waitForURL(
          (url) =>
            !url.pathname.endsWith("/new") &&
            url.pathname.startsWith("/inspect/"),
        );
        inspectionUrl = op.url();
        for (const width of [360, 390, 430, 768, 1440]) {
          await op.setViewportSize({ width, height: 900 });
          await op.locator("#result-0").waitFor();
          assert.equal(
            await op.evaluate(
              () => document.documentElement.scrollWidth > innerWidth,
            ),
            false,
            `horizontal overflow ${width}`,
          );
          for (const button of [
            op.locator("#result-0"),
            op.getByRole("button", { name: "รายการ 1 ผิดปกติ", exact: true }),
          ]) {
            const box = await button.boundingBox();
            assert.ok(
              box && box.width >= 44 && box.height >= 44,
              `touch target ${width}`,
            );
          }
          if (asset === "TD-1900000019-1")
            await op.screenshot({
              path: `${out}inspection-${width}.png`,
              fullPage: true,
            });
        }
        await op.setViewportSize({ width: 1440, height: 1000 });
        const normal = op.getByRole("button", { name: /รายการ \d+ ปกติ/ });
        await normal.first().waitFor();
        assert.equal(await normal.count(), count);
        for (let i = 0; i < count; i++) await normal.nth(i).click();
        await op
          .getByRole("button", { name: "รายการ 1 ผิดปกติ", exact: true })
          .click();
        await op
          .locator("#note-0")
          .fill("พบเสียงผิดปกติ — ข้อมูลทดสอบสังเคราะห์");
        assert.equal(await op.locator('input[type="number"]').count(), 0);
        const before = await op.evaluate(async () => {
          const { inspection } = await import("/src/services/repository.ts");
          return inspection(
            decodeURIComponent(location.pathname.split("/").pop()),
          );
        });
        assert.deepEqual(before.signatureRefs || {}, {});
        cancelNextConfirmation = true;
        await op
          .getByRole("button", { name: "ส่งตรวจสอบและลงนาม", exact: true })
          .click();
        assert.match(confirmations.at(-1), /ผู้ลงนาม/);
        assert.equal(
          await op.locator("#note-0").inputValue(),
          "พบเสียงผิดปกติ — ข้อมูลทดสอบสังเคราะห์",
        );
        const cancelled = await op.evaluate(async () => {
          const { inspection } = await import("/src/services/repository.ts");
          return inspection(
            decodeURIComponent(location.pathname.split("/").pop()),
          );
        });
        assert.equal(cancelled.status, "Draft");
        assert.deepEqual(cancelled.signatureRefs || {}, {});
        await op
          .getByRole("button", { name: "ส่งตรวจสอบและลงนาม", exact: true })
          .click();
        await op
          .getByText("ส่งให้ผู้ตรวจสอบแล้ว", { exact: true })
          .first()
          .waitFor();
      },
    );
    await check(
      `${label}: reviewer and acknowledger sign, snapshots follow status`,
      async () => {
        await rev.goto(inspectionUrl);
        cancelNextConfirmation = true;
        await rev
          .getByRole("button", { name: "รับรองและลงนาม", exact: true })
          .click();
        assert.match(confirmations.at(-1), /ผู้ลงนาม/);
        assert.equal(
          await rev
            .getByRole("button", { name: "รับรองและลงนาม", exact: true })
            .isVisible(),
          true,
        );
        await rev
          .getByRole("button", { name: "รับรองและลงนาม", exact: true })
          .click();
        await rev
          .getByText("รับรองแล้ว ส่งต่อให้ผู้รับทราบแล้ว", { exact: true })
          .first()
          .waitFor();
        await ack.goto(inspectionUrl);
        cancelNextConfirmation = true;
        await ack
          .getByRole("button", { name: "รับทราบและลงนาม", exact: true })
          .click();
        assert.match(confirmations.at(-1), /ผู้ลงนาม/);
        assert.equal(
          await ack
            .getByRole("button", { name: "รับทราบและลงนาม", exact: true })
            .isVisible(),
          true,
        );
        await ack
          .getByRole("button", { name: "รับทราบและลงนาม", exact: true })
          .click();
        await ack
          .getByRole("button", {
            name: "ปิดเอกสารให้เสร็จสมบูรณ์",
            exact: true,
          })
          .click();
        await ack
          .getByText("ปิดงานเรียบร้อยแล้ว", { exact: true })
          .first()
          .waitFor();
        await ack.screenshot({
          path: out + label + "-signed.png",
          fullPage: true,
        });
      },
    );
    await check(
      `${label}: refresh, preview and download PDF/Excel without another upload`,
      async () => {
        await admin.goto(`${base}/reports?machine=${asset}`);
        await admin
          .getByRole("button", { name: "โหลดผลตรวจจาก Firestore", exact: true })
          .click();
        await admin.getByText("พบ 1 เอกสาร", { exact: true }).first().waitFor();
        await admin
          .getByRole("button", {
            name: "สร้าง Print Preview / PDF",
            exact: true,
          })
          .click();
        await download(
          admin,
          label + ".pdf",
          admin.getByRole("link", { name: "ดาวน์โหลด PDF", exact: true }),
        );
        await download(
          admin,
          label + ".xlsx",
          admin.getByRole("button", { name: "ส่งออก Excel", exact: true }),
        );
        await admin.screenshot({
          path: out + label + "-report.png",
          fullPage: true,
        });
        await download(
          admin,
          label + "-original" + (label.endsWith("xls") ? ".xls" : ".xlsx"),
          admin.getByRole("button", {
            name: "ดาวน์โหลดต้นฉบับที่เก็บไว้ (ไม่มีผลตรวจจากระบบ)",
            exact: true,
          }),
        );
      },
    );
  }
  await check(
    "fresh Google login reused across import, signature save and all signing roles without popup",
    async () => assert.equal(popups, 0),
  );
  assert.deepEqual(errors, []);
} finally {
  await fs.writeFile(
    out + "results.json",
    JSON.stringify(
      {
        checks,
        errors,
        popups,
        synthetic: true,
        project: "demo-factory-inspection",
        at: new Date().toISOString(),
      },
      null,
      2,
    ),
  );
  await Promise.all(contexts.map((c) => c.close()));
  await browser.close();
}
