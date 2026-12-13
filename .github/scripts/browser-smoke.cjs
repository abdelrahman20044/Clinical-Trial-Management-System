const assert = require("node:assert/strict");
const { mkdir } = require("node:fs/promises");
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || "playwright");

const origin = "http://localhost:8080";
const output = "verification-output";
const password = process.env.DEMO_PASSWORD;
const utcDay = (offset = 0, date = Date.now()) =>
  new Date(date + offset * 86400000).toISOString().slice(0, 10);

async function smoke() {
  assert.ok(password, "Set DEMO_PASSWORD to the seeded development password.");
  await mkdir(output, { recursive: true });
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({
      viewport: { width: 1440, height: 1000 },
    });
    page.setDefaultTimeout(15000);
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    page.on("dialog", (dialog) => dialog.accept());
    const button = (name) => page.getByRole("button", { name, exact: true });
    const heading = (name) => page.getByRole("heading", { name, exact: true });
    const badge = (value) =>
      page.locator(".page-heading").getByText(value, { exact: true });
    const fill = (label, value) =>
      page.getByLabel(label, { exact: true }).fill(value);
    const link = (name) =>
      page.getByRole("navigation").getByRole("link", { name, exact: true });
    const signIn = async (role) => {
      await fill("Email address", role + "@ctms.example");
      await fill("Password", password);
      await button("Sign in").click();
      await heading("Operational overview").waitFor();
    };

    const desktop = { width: 1440, height: 1000 };
    const mobile = { width: 390, height: 844 };
    async function capture(name, fullPage = true) {
      await page
        .locator(".notice")
        .filter({ hasText: /Loading/ })
        .first()
        .waitFor({ state: "hidden" });
      assert.equal(
        await page.locator('[role="alert"]').count(),
        0,
        name + " has an error",
      );
      assert.ok(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
        name + " overflows the viewport",
      );
      await page.screenshot({
        path: output + "/" + name + ".png",
        fullPage,
      });
    }
    const health = await page.request.get(origin + "/api/health");
    assert.equal(health.status(), 200);
    assert.deepEqual(await health.json(), { status: "ready" });
    await page.goto(origin);
    await heading("Clinical Trial Management").waitFor();
    await capture("00-login");
    await signIn("admin");
    await page.getByText("24 / 600", { exact: true }).waitFor();
    await page.locator(".recharts-surface").first().waitFor();
    await page.screenshot({
      path: output + "/01-overview.png",
      fullPage: true,
    });

    await link("Studies").click();
    await page.locator('a[href^="/studies/"]').first().waitFor();
    await capture("03-studies");
    await page.locator('a[href^="/studies/"]').first().click();
    await heading("Study progress").waitFor();
    await capture("04-study");
    await button("Protocols").click();
    await page.locator("summary").first().click();
    await capture("05-protocol");
    await link("Research sites").click();
    await page.locator('a[href^="/sites/"]').first().waitFor();
    await capture("06-sites");
    await page.locator('a[href^="/sites/"]').first().click();
    await heading("Study assignments").waitFor();
    await capture("07-site");
    await link("Audit trail").click();
    await page.locator("td summary").first().click();
    await capture("08-audit");
    await page.setViewportSize(mobile);
    await button("Menu").click();
    await link("Users").waitFor();
    await capture("09-admin-menu", false);
    await link("Users").click();
    await heading("Users").waitFor();
    await page.locator("tbody tr").first().waitFor();
    assert.equal(await button("Menu").getAttribute("aria-expanded"), "false");
    await capture("10-mobile-users");
    await page.setViewportSize(desktop);
    await capture("11-users");
    await link("Studies").click();
    await button("New study").click();
    await fill("Study code", "SMOKE-001");
    await fill("Study title", "Synthetic workflow verification");
    await fill("Sponsor", "Fictional sponsor");
    await fill("Start date (UTC)", utcDay(-1));
    await fill("End date (UTC)", utcDay(90));
    await fill("Enrollment target", "10");
    await fill(
      "Description",
      "Synthetic study created by the browser smoke test.",
    );
    await capture("12-study-form");
    await button("Save").click();
    await heading("SMOKE-001").waitFor();

    await button("Research sites").click();
    await button("Link a research site").click();
    const site = "Alexandria Research Center";
    await page.locator('select[name="site"]').selectOption({ label: site });
    await fill("Enrollment target", "10");
    await button("Link site").click();
    await page
      .getByRole("row")
      .filter({ hasText: site })
      .getByRole("button", { name: "Edit" })
      .click();
    await page.locator('select[name="status"]').selectOption("Active");
    await button("Save study site").click();
    await page
      .getByRole("row")
      .filter({ hasText: site })
      .getByText("Active", { exact: true })
      .waitFor();

    await button("Protocols").click();
    await button("New protocol version").click();
    await fill("Version", "1");
    await fill("Effective date (UTC)", utcDay(-1));
    await fill(
      "Operational eligibility requirements",
      "Confirm the synthetic screening checklist.",
    );
    await fill(
      "Consent requirements",
      "Record the consent date before enrollment.",
    );
    await fill("Visit name", "Baseline");
    const daysAfter = page.getByLabel("Days after", { exact: true });
    await daysAfter.press("ControlOrMeta+a");
    await daysAfter.press("2");
    const saveProtocol = page.waitForResponse(
      (response) =>
        new URL(response.url()).pathname.endsWith("/protocols") &&
        response.request().method() === "POST",
    );
    await button("Save").click();
    const protocolResponse = await saveProtocol;
    assert.ok(protocolResponse.ok(), "Protocol creation must succeed.");
    assert.equal((await protocolResponse.json()).templates[0].after, 2);
    await page.locator("summary").filter({ hasText: "Version 1" }).click();
    await button("Publish").click();
    await page
      .locator("summary")
      .getByText("Published", { exact: true })
      .waitFor();

    await button("Staff").click();
    await button("Assign staff").click();
    const staff = page.locator('select[name="user"]');
    const coordinator = staff
      .locator("option")
      .filter({ hasText: "Sam Rivera" });
    await staff.selectOption(await coordinator.getAttribute("value"));
    await page.locator('select[name="site"]').selectOption({ label: site });
    await button("Assign").click();
    await page.getByRole("row").filter({ hasText: "Sam Rivera" }).waitFor();

    await button("Overview").click();
    await button("Activate").click();
    await badge("Active").waitFor();
    await button("Sign out").click();
    await heading("Clinical Trial Management").waitFor();
    await page.goto(origin);
    await signIn("crc");

    await link("Participants").click();
    await page.getByRole("link", { name: "P-003", exact: true }).waitFor();
    await capture("13-participants");
    await page.getByRole("link", { name: "P-003", exact: true }).click();
    await heading("P-003").waitFor();
    await button("Update visit").first().waitFor();
    await capture("14-participant");
    await button("Update visit").first().click();
    await page.locator('select[name="action"]').selectOption("reschedule");
    await fill("Reason", "Participant availability");
    await capture("15-inline-editor");
    await page.setViewportSize(mobile);
    await capture("16-mobile-editor");
    await button("Close").click();
    await button("Menu").click();
    assert.equal(await link("Users").count(), 0);
    assert.equal(await link("Audit trail").count(), 0);
    await link("Visits").click();
    await heading("Visits").waitFor();
    await page.locator(".agenda time").first().waitFor();
    await capture("17-mobile-visits");
    await page.setViewportSize(desktop);
    await capture("18-visits");
    await link("Deviations").click();
    await button("Report deviation").click();
    await capture("19-deviations");
    await link("Participants").click();
    await button("Register participant").click();
    const code = page.getByLabel("Pseudonymous participant code");
    const registration = page.locator("form").filter({ has: code });
    await registration
      .locator('select[name="study"]')
      .selectOption({ label: "SMOKE-001" });
    await registration
      .locator('select[name="site"]')
      .selectOption({ label: site });
    await code.fill("SMOKE-P-001");
    await button("Register").click();
    await heading("SMOKE-P-001").waitFor();
    await badge("Screening").waitFor();
    await button("Confirm eligibility").click();
    await badge("Eligible").waitFor();
    await button("Record consent").click();
    const consentDate = page.getByLabel("Confirmed consent date (UTC)");
    await consentDate.fill(utcDay());
    await page
      .locator("form")
      .filter({ has: consentDate })
      .getByRole("button", { name: "Record consent" })
      .click();
    const enrollmentDay = Date.now();
    await button("Enroll participant").click();
    await badge("Enrolled").waitFor();
    const baseline = page.getByRole("row").filter({ hasText: "Baseline" });
    await baseline.waitFor();
    assert.equal(await baseline.count(), 1);
    await page.screenshot({
      path: output + "/02-enrollment-and-visits.png",
      fullPage: true,
    });
    assert.equal(
      (await baseline.getByRole("cell").allTextContents())[3],
      utcDay(0, enrollmentDay) + " – " + utcDay(2, enrollmentDay),
      "Baseline must display the enrollment day and the two-day window.",
    );
    await baseline.getByRole("button", { name: "Update visit" }).click();
    await page.locator('select[name="action"]').selectOption("reschedule");
    await fill("New date (UTC)", utcDay(1, enrollmentDay));
    await fill("Reason", "Synthetic schedule adjustment");
    await button("Apply visit action").click();
    await baseline
      .locator('time[datetime="' + utcDay(1, enrollmentDay) + '"]')
      .waitFor();
    assert.equal(
      (await baseline.getByRole("cell").allTextContents())[3],
      utcDay(0, enrollmentDay) + " \u2013 " + utcDay(2, enrollmentDay),
    );
    await page.setViewportSize({ width: 820, height: 1100 });
    await button("Menu").click();
    await link("Overview").click();
    await page.locator(".recharts-surface").first().waitFor();
    await capture("20-tablet-overview");
    await page.setViewportSize(mobile);
    // Recharts redraws on the next ResizeObserver notification.
    await page.waitForFunction(() => {
      const chart = document.querySelector(".chart");
      const svg = chart?.querySelector(".recharts-surface");
      return (
        svg &&
        svg.clientWidth > 0 &&
        Math.abs(svg.viewBox.baseVal.width - chart.clientWidth) <= 1
      );
    });
    await capture("21-mobile-overview");
    await page.reload();
    await page.locator(".recharts-surface").first().waitFor();
    await capture("22-phone-reload");
    for (const role of ["pi", "cra", "ctm"]) {
      await button("Sign out").click();
      await heading("Clinical Trial Management").waitFor();
      await signIn(role);
      await button("Menu").click();
      await link("Studies").waitFor();
      assert.equal(await link("Users").count(), 0);
      assert.equal(await link("Audit trail").count(), role === "pi" ? 0 : 1);
      await page.keyboard.press("Escape");
      await button("Menu").waitFor();
      await page.setViewportSize(desktop);
      await link("Participants").waitFor();
      assert.equal(await link("Users").count(), 0);
      assert.equal(await link("Audit trail").count(), role === "pi" ? 0 : 1);
      await page.setViewportSize(mobile);
    }
    console.log(
      "Checked all five roles, phone and tablet navigation, and inline rescheduling.",
    );
    assert.deepEqual(errors, [], "The app emitted uncaught browser errors.");
    console.log(
      "Chromium verified study setup, enrollment, and generated visits.",
    );
  } finally {
    await browser.close();
  }
}

smoke().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
