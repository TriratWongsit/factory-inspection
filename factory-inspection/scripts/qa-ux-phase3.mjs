import "./qa-ux-phase3-seed.mjs";
const { chromium } = await import(
  process.env.FACTORYCHECK_PLAYWRIGHT_MODULE || "playwright"
);
import assert from "node:assert/strict";
import fs from "node:fs/promises";
const base = "http://127.0.0.1:5188",
  out = new URL("../docs/qa/phase3/ux", import.meta.url).pathname;
await fs.mkdir(out, { recursive: true });
const browser = await chromium.launch({
  executablePath: process.env.FACTORYCHECK_BROWSER_PATH,
});
const checks = [],
  errors = [];
async function record(name, fn) {
  await fn();
  checks.push(name);
  console.log("PASS", name);
}
async function login(uid, viewport = { width: 1440, height: 1000 }) {
  const context = await browser.newContext({
    viewport,
    reducedMotion: "reduce",
  });
  await context.route("**/*", (route) => {
    const u = new URL(route.request().url());
    return ["127.0.0.1", "localhost"].includes(u.hostname)
      ? route.continue()
      : route.abort();
  });
  const page = await context.newPage();
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("dialog", (dialog) => dialog.accept());
  await page.goto(`${base}/profile`);
  await page.evaluate(async (uid) => {
    const { auth } = await import("/src/lib/firebase.ts");
    if (auth.app.options.projectId !== "demo-factory-inspection")
      throw new Error("Browser QA requires the demo emulator project");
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
  await page.goto(base);
  await page.waitForURL(uid === "qa-pending" ? "**/profile" : "**/dashboard");
  await page.locator("main h1").waitFor();
  if (uid !== "qa-pending") {
    await page
      .getByRole("heading", { level: 1, name: "แดชบอร์ดการตรวจเครื่องจักร" })
      .waitFor();
    await page.locator('main .review-hero a[href="/work"]').click();
    await page.waitForURL("**/work");
    await page.locator("main h1").waitFor();
  }
  return { page, context };
}
async function noOverflow(page) {
  assert.equal(
    await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth,
    ),
    false,
  );
}
async function screenshot(page, name) {
  await page.screenshot({ path: `${out}/${name}.png`, fullPage: true });
}
try {
  const { page: op, context: opContext } = await login("qa-op");
  await record(
    "operator can open own queue from the dashboard, with old drafts and no role switch/admin menu",
    async () => {
      await op
        .getByRole("link", { name: "ตรวจต่อ", exact: true })
        .first()
        .waitFor();
      assert.equal(await op.getByLabel("สลับบทบาทที่ใช้งาน").count(), 0);
      assert.equal(
        await op
          .getByRole("link", { name: "ผู้ใช้งานและสิทธิ์", exact: true })
          .count(),
        0,
      );
      await noOverflow(op);
      await screenshot(op, "phase3-operator-desktop");
    },
  );
  await record(
    "forged workspace in storage cannot grant administrative access",
    async () => {
      await op.evaluate(() => sessionStorage.setItem("viewRole", "admin"));
      await op.reload();
      await op
        .getByRole("heading", { level: 1, name: "งานตรวจเครื่องจักรของฉัน" })
        .waitFor();
      await op.goto(`${base}/settings/users`);
      await op
        .getByText("ไม่มีสิทธิ์เข้าถึงหน้านี้", { exact: true })
        .waitFor();
    },
  );
  await op.goto(`${base}/work`);
  await op.setViewportSize({ width: 375, height: 812 });
  await record(
    "375px operator dashboard and accessible mobile drawer",
    async () => {
      await op
        .getByRole("link", { name: "ตรวจต่อ", exact: true })
        .first()
        .waitFor();
      await noOverflow(op);
      await screenshot(op, "phase3-operator-mobile");
      await op.getByRole("button", { name: "เปิดเมนู", exact: true }).click();
      const drawer = op.getByRole("dialog", { name: "เมนูพื้นที่ทำงาน" });
      await drawer.waitFor();
      assert.equal(await op.locator(".main-shell").getAttribute("inert"), "");
      assert.equal(
        await op.evaluate(() => document.body.style.overflow),
        "hidden",
      );
      await op.keyboard.press("Shift+Tab");
      assert.equal(
        await op.evaluate(() => document.activeElement?.textContent),
        "บัญชีของฉัน",
      );
      await op.keyboard.press("Tab");
      assert.match(
        await op.evaluate(() => document.activeElement?.textContent),
        /Factory/,
      );
      await op.keyboard.press("Escape");
      await drawer.waitFor({ state: "hidden" });
      assert.equal(
        await op
          .getByRole("button", { name: "เปิดเมนู", exact: true })
          .evaluate((el) => el === document.activeElement),
        true,
      );
    },
  );
  await record(
    "start, protect unsaved X from navigation, save explanation, reload without minute input",
    async () => {
      await op
        .locator(".primary-task")
        .getByRole("link", { name: "เริ่มตรวจ / ตรวจต่อ" })
        .click();
      await op.waitForURL("**/inspect/new");
      await op
        .getByRole("heading", { name: "เริ่มตรวจเครื่องจักร", exact: true })
        .waitFor();
      await op
        .getByRole("button", { name: "เริ่มตรวจ", exact: true })
        .or(op.getByRole("link", { name: "ตรวจต่อ", exact: true }))
        .first()
        .waitFor();
      if (
        await op.getByRole("button", { name: "เริ่มตรวจ", exact: true }).count()
      )
        await op
          .getByRole("button", { name: "เริ่มตรวจ", exact: true })
          .click();
      else
        await op
          .getByRole("link", { name: "ตรวจต่อ", exact: true })
          .first()
          .click();
      await op.waitForURL(
        (url) =>
          url.pathname.startsWith("/inspect/") &&
          url.pathname != "/inspect/new",
      );
      await op.locator("#result-0").waitFor();
      assert.equal(await op.locator("input[type=number]").count(), 0);
      assert.equal(await op.locator("main").getByText(/นาที/).count(), 0);
      await op.locator("#result-0").click();
      assert.equal(await op.locator(".defect-field").count(), 0);
      await op
        .getByRole("button", { name: "รายการ 1 ผิดปกติ", exact: true })
        .click();
      await op.locator("#note-0").fill("มีเสียงดังผิดปกติบริเวณมอเตอร์");
      const inspectionUrl = op.url();
      op.removeAllListeners("dialog");
      const dismissed = new Promise((resolve) =>
        op.once("dialog", async (d) => {
          await d.dismiss();
          resolve();
        }),
      );
      await op
        .getByRole("link", { name: "กลับหน้างานของฉัน", exact: true })
        .click();
      await dismissed;
      const backDismissed = new Promise((resolve) =>
        op.once("dialog", async (d) => {
          await d.dismiss();
          resolve();
        }),
      );
      await op.evaluate(() => history.back());
      await backDismissed;
      await op.waitForURL(inspectionUrl);
      assert.equal(op.url(), inspectionUrl);
      assert.equal(
        await op.locator("#note-0").inputValue(),
        "มีเสียงดังผิดปกติบริเวณมอเตอร์",
      );
      op.on("dialog", (d) => d.accept());
      await noOverflow(op);
      assert.ok((await op.locator("#result-0").boundingBox()).height >= 44);
      await screenshot(op, "phase3-inspection-mobile");
      await op
        .getByRole("button", { name: "บันทึกแบบร่าง", exact: true })
        .click();
      await op
        .getByText("บันทึกแล้ว ตรวจต่อหรือกลับมาทำภายหลังได้", { exact: true })
        .waitFor();
      await op.reload();
      await op.locator("#note-0").waitFor();
      assert.equal(
        await op.locator("#note-0").inputValue(),
        "มีเสียงดังผิดปกติบริเวณมอเตอร์",
      );
      await op
        .getByRole("button", { name: "ส่งตรวจสอบและลงนาม", exact: true })
        .click();
      await op.getByRole("alert").waitFor();
      await op
        .getByRole("link", { name: "ไปข้อ 2: เลือกผลตรวจ", exact: true })
        .click();
      assert.equal(
        await op
          .locator("#result-1")
          .evaluate((el) => el === document.activeElement),
        true,
      );
    },
  );
  await record(
    "form landscape and 320px widths have no page overflow",
    async () => {
      for (const viewport of [
        { width: 812, height: 375 },
        { width: 320, height: 640 },
      ]) {
        await op.setViewportSize(viewport);
        await noOverflow(op);
      }
      await op.setViewportSize({ width: 1440, height: 1000 });
      await noOverflow(op);
      await screenshot(op, "phase3-inspection-desktop");
    },
  );
  const { page: rev, context: revContext } = await login("qa-rev");
  await record(
    "reviewer sees pending review as the primary action and opens review controls",
    async () => {
      await rev
        .getByRole("link", { name: "ตรวจสอบเอกสาร", exact: true })
        .first()
        .waitFor();
      await noOverflow(rev);
      await screenshot(rev, "phase3-reviewer-desktop");
      await rev
        .getByRole("link", { name: "ตรวจสอบเอกสาร", exact: true })
        .first()
        .click();
      await rev
        .getByRole("button", { name: "รับรองและลงนาม", exact: true })
        .waitFor();
      assert.equal(
        await rev
          .getByRole("button", { name: "บันทึกแบบร่าง", exact: true })
          .count(),
        0,
      );
      assert.equal(
        await rev
          .getByRole("button", { name: "รับทราบและลงนาม", exact: true })
          .count(),
        0,
      );
    },
  );
  await record("reviewer cannot open direct start URL", async () => {
    await rev.goto(`${base}/inspect/new`);
    await rev.getByText("ไม่มีสิทธิ์เข้าถึงหน้านี้", { exact: true }).waitFor();
  });
  const { page: ack, context: ackContext } = await login("qa-ack", {
    width: 375,
    height: 812,
  });
  await record(
    "acknowledger gets acknowledgement/close-out queue and direct document permissions",
    async () => {
      await ack
        .getByRole("link", { name: "รับทราบผลตรวจ", exact: true })
        .waitFor();
      await ack
        .getByRole("link", { name: "ปิดงานที่รับทราบแล้ว", exact: true })
        .waitFor();
      await noOverflow(ack);
      await screenshot(ack, "phase3-acknowledger-mobile");
      await ack
        .getByRole("link", { name: "รับทราบผลตรวจ", exact: true })
        .click();
      await ack
        .getByRole("button", { name: "รับทราบและลงนาม", exact: true })
        .waitFor();
      assert.equal(
        await ack
          .getByRole("button", { name: "รับรองและลงนาม", exact: true })
          .count(),
        0,
      );
      await ack.goto(`${base}/inspect/qa-submitted`);
      await ack.getByRole("alert").waitFor();
      await ack.goto(`${base}/reinspections`);
      await ack
        .getByText("ไม่มีสิทธิ์เข้าถึงหน้านี้", { exact: true })
        .waitFor();
    },
  );
  const { page: admin, context: adminContext } = await login("qa-admin");
  await record(
    "admin-only account opens admin home without gaining workflow permissions",
    async () => {
      await admin
        .getByRole("heading", { name: "งานดูแลระบบ", exact: true })
        .waitFor();
      assert.equal(await admin.getByLabel("สลับบทบาทที่ใช้งาน").count(), 0);
      await noOverflow(admin);
      await screenshot(admin, "phase3-admin-desktop");
      await admin.goto(`${base}/reports`);
      await admin
        .getByRole("button", { name: "โหลดผลตรวจจาก Firestore", exact: true })
        .click();
      await admin
        .locator(".report-load .muted")
        .filter({ hasText: /พบ \d+ เอกสาร/ })
        .waitFor();
      assert.equal(await admin.getByRole("alert").count(), 0);
      await admin.goto(`${base}/inspect/new`);
      await admin
        .getByText("ไม่มีสิทธิ์เข้าถึงหน้านี้", { exact: true })
        .waitFor();
    },
  );
  const { page: multi, context: multiContext } = await login("qa-multi", {
    width: 375,
    height: 812,
  });
  await record(
    "multi-role switch exposes only assigned workspaces and excludes own review work",
    async () => {
      const select = multi.getByLabel("สลับบทบาทที่ใช้งาน");
      assert.equal(await select.locator("option").count(), 4);
      await select.selectOption("reviewer");
      await multi
        .getByRole("heading", { level: 1, name: "งานรอตรวจสอบ", exact: true })
        .waitFor();
      await multi
        .getByRole("link", { name: "ตรวจสอบเอกสาร", exact: true })
        .waitFor();
      assert.equal(
        await multi.locator('a[href="/inspect/qa-own-submitted"]').count(),
        0,
      );
      await noOverflow(multi);
      await screenshot(multi, "phase3-multirole-mobile");
      await multi.reload();
      assert.equal(await select.inputValue(), "reviewer");
      await select.selectOption("admin");
      await multi
        .getByRole("heading", { level: 1, name: "งานดูแลระบบ", exact: true })
        .waitFor();
      await noOverflow(multi);
    },
  );
  await record(
    "empty state remains actionable and role revocation takes effect live",
    async () => {
      await multi.getByLabel("สลับบทบาทที่ใช้งาน").selectOption("operator");
      await multi
        .getByText("ไม่มีงานค้างในรายการนี้", { exact: true })
        .waitFor();
      const response = await fetch(
        "http://127.0.0.1:8080/v1/projects/demo-factory-inspection/databases/(default)/documents/users/qa-multi?updateMask.fieldPaths=roles&updateMask.fieldPaths=admin",
        {
          method: "PATCH",
          headers: {
            "Content-Type": "application/json",
            Authorization: "Bearer owner",
          },
          body: JSON.stringify({
            fields: {
              roles: { arrayValue: { values: [{ stringValue: "operator" }] } },
              admin: { booleanValue: false },
            },
          }),
        },
      );
      assert.equal(response.ok, true);
      await multi
        .getByLabel("สลับบทบาทที่ใช้งาน")
        .waitFor({ state: "detached" });
      await multi.goto(`${base}/settings/users`);
      await multi
        .getByText("ไม่มีสิทธิ์เข้าถึงหน้านี้", { exact: true })
        .waitFor();
    },
  );
  const { page: pending, context: pendingContext } = await login("qa-pending");
  await record(
    "pending account remains on account approval screen",
    async () => {
      await pending
        .getByText(
          "ลงทะเบียนแล้ว ผู้ดูแลต้องอนุมัติก่อนเข้าถึงข้อมูลเครื่องจักร ไม่ต้องสมัครซ้ำ",
          { exact: true },
        )
        .waitFor();
      await pending.goto(`${base}/dashboard`);
      await pending
        .getByText("ไม่มีสิทธิ์เข้าถึงหน้านี้", { exact: true })
        .waitFor();
    },
  );
  await record(
    "offline save explains failure, retains input, and succeeds after reconnect",
    async () => {
      await op.setViewportSize({ width: 375, height: 812 });
      await op.locator("#note-0").fill("อาการทดสอบขณะเน็ตหลุด");
      await opContext.setOffline(true);
      await op
        .getByText(
          "กำลังออฟไลน์ ข้อมูลที่แสดงอาจยังไม่อัปเดต กรุณาเชื่อมต่ออินเทอร์เน็ตก่อนบันทึก",
          { exact: true },
        )
        .waitFor();
      await op
        .getByRole("button", { name: "บันทึกแบบร่าง", exact: true })
        .click();
      await op.getByRole("alert").waitFor({ timeout: 35000 });
      assert.equal(
        await op.locator("#note-0").inputValue(),
        "อาการทดสอบขณะเน็ตหลุด",
      );
      await opContext.setOffline(false);
      await op
        .getByRole("button", { name: "บันทึกแบบร่าง", exact: true })
        .click();
      await op
        .getByText("บันทึกแล้ว ตรวจต่อหรือกลับมาทำภายหลังได้", { exact: true })
        .waitFor({ timeout: 35000 });
    },
  );
  assert.deepEqual(errors, []);
  await fs.writeFile(
    `${out}/phase3-ux-results.json`,
    JSON.stringify(
      {
        environment:
          "local Firebase Auth/Firestore emulators, synthetic data, Chromium",
        checks,
        passed: checks.length,
        pageErrors: errors,
        screens: [
          { width: 1440, height: 1000 },
          { width: 375, height: 812 },
          { width: 320, height: 640 },
          { width: 812, height: 375 },
        ],
        limitations: [
          "No physical mobile device or live production accounts tested",
          "No actual workflow email sent",
          "Review/acknowledgement commits covered by unchanged server Rules regression suite",
        ],
      },
      null,
      2,
    ),
  );
  for (const context of [
    opContext,
    revContext,
    ackContext,
    adminContext,
    multiContext,
    pendingContext,
  ])
    await context.close();
} finally {
  if (checks.length < 13) {
    for (const context of browser.contexts())
      for (const page of context.pages()) {
        console.log(
          "INCOMPLETE",
          page.url(),
          await page
            .locator("main")
            .innerText()
            .catch(() => "unavailable"),
        );
        await page
          .screenshot({ path: `${out}/phase3-failure.png`, fullPage: true })
          .catch(() => {});
      }
  }
  await browser.close();
}
