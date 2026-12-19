import { chromium } from "@playwright/test";
import { createHash } from "node:crypto";
import assert from "node:assert/strict";
import { mkdir, writeFile, readFile } from "node:fs/promises";
import { unzipSync, strFromU8 } from "fflate";
const origin = "http://127.0.0.1:4325";
const dir = "test-results";
await mkdir(dir, { recursive: true });
const browser = await chromium.launch({ channel: "chrome" });
try {
  const page = await browser.newPage({
    viewport: { width: 1350, height: 920 },
  });
  page.setDefaultTimeout(12000);
  const errors = [],
    requests = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (e) => {
    if (e.type() === "error") errors.push(e.text().slice(0, 200));
  });
  page.on("request", (req) => {
    if (req.method() !== "GET" || !req.url().startsWith(origin + "/"))
      requests.push(new URL(req.url()).hostname);
  });
  const btn = (name) =>
    page.getByRole("button", { name, exact: typeof name === "string" });
  const click = (name) => btn(name).click();
  const label = (s) => page.getByLabel(s, { exact: !s.startsWith("Existing") });
  async function grab(name, save) {
    const waiting = page.waitForEvent("download");
    await click(name);
    const dl = await waiting;
    await dl.saveAs(dir + "/" + save);
    return readFile(dir + "/" + save);
  }
  const platform = page.getByLabel("Server platform", { exact: true });
  const packages = {};
  async function zip(name) {
    await platform.selectOption("php");
    const folder = page.getByLabel("Installation folder", { exact: true });
    await folder.fill("../bad");
    assert(await btn("Download ZIP").isDisabled());
    await folder.fill("test-" + name);
    await platform.selectOption("node");
    await platform.selectOption("php");
    assert.equal(await folder.inputValue(), "test-" + name);
    const php = unzipSync(await grab("Download ZIP", "php-" + name + ".zip"));
    packages[name] = php;
    const folderPath = "public_html/test-" + name + "/";
    assert(php[folderPath + "submit.php"]);
    assert(php[folderPath + "setup.php"]);
    const code = strFromU8(php["INSTALL-CODE.txt"]).trim();
    const ticket = JSON.parse(
      strFromU8(php["terra-forms-private/test-" + name + "/setup.json"]),
    );
    assert.equal(
      ticket.digest,
      createHash("sha256").update(code).digest("hex"),
    );
    assert(ticket.expires > Date.now() / 1000);
    for (const [file, bytes] of Object.entries(php))
      if (file !== "INSTALL-CODE.txt") assert(!strFromU8(bytes).includes(code));
    assert(strFromU8(php["install.txt"]).includes("/test-" + name + "/"));
    assert(!php["package.json"] && !php["server.mjs"]);
    assert(!Object.keys(php).some((f) => f.endsWith("/config.php")));
    for (const [path, contents] of Object.entries(php)) {
      if (path.startsWith("public_html/") || path === "project.json")
        assert(!/SMTP_PASS|DESK_KEY|TERRA_FORM_KEY/.test(strFromU8(contents)));
    }
    await platform.selectOption("node");
    const buf = await grab("Download ZIP", name + ".zip");
    const zip = unzipSync(buf);
    const project = JSON.parse(strFromU8(zip["project.json"]));
    assert.equal(project.form.delivery, name === "chat" ? "email" : name);
    assert(!zip[".env"]);
    for (const [path, file] of Object.entries(zip))
      if (path.startsWith("public/") || path === "project.json") {
        assert(
          !/SMTP_PASS|DESK_KEY|TERRA_FORM_KEY|desk\.terraconnect|\/v1\/agent/.test(
            strFromU8(file),
          ),
        );
      }
    return zip;
  }
  await page.goto(origin);
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({ path: dir + "/home.png" });
  await click(/^Contact/);
  assert.equal(
    await page.frameLocator("iframe").locator("input[type=email]").count(),
    1,
  );
  await click("Style");
  await label("Background").fill("oklch(95% 0.02 230)");
  await label("Field colour").fill("bad-colour");
  await page.getByText(/Enter a colour such as/).waitFor();
  await label("Field colour").fill("rgb(240 250 255)");
  await click("Mobile");
  assert(
    (await page.locator("iframe").evaluate((el) => el.offsetWidth)) <= 375,
  );
  await click("Desktop");
  await click("Fields");
  await label("Form title").fill("Contact & more <test>");
  await click("Save draft");
  const project = JSON.parse(await grab("Export JSON", "contact.json"));
  assert.equal(project.form.title, "Contact & more <test>");
  await page.reload();
  await click(/^Contact & more/);
  await click("Delivery");
  assert(await page.getByRole("radio", { name: "Email only" }).isChecked());
  await page.screenshot({ path: dir + "/delivery.png" });
  await click("Get code");
  assert.equal(await platform.inputValue(), "php");
  await page.screenshot({ path: dir + "/install.png" });
  const format = page.getByRole("combobox", { name: "Code format" });
  for (const opt of await format.locator("option").allTextContents()) {
    await format.selectOption({ label: opt });
    if (opt === "Use my existing form")
      assert(await btn("Download ZIP").isDisabled());
    else
      assert(
        (await label("Generated code").inputValue()).includes(
          "https://forms.example.com/",
        ),
      );
  }
  await click("Security");
  assert.equal(await btn(/^Recommended/).getAttribute("aria-pressed"), "true");
  await click(/^Basic/);
  assert.equal(await btn(/^Basic/).getAttribute("aria-pressed"), "true");
  await click(/^Advanced/);
  await label("Blocked email domains").fill("blocked.example");
  await label("Blocked words or phrases").fill("free followers");
  await label("Block common disposable email domains").check();
  await page.getByLabel("Submissions per IP").selectOption("2");
  await click("Delivery");
  await label("Existing website origin").fill("https://www.example.com");
  await click("Install");
  await format.selectOption({ label: "Use my existing form" });
  await page
    .locator("label")
    .filter({ hasText: /^Full name/ })
    .locator("input")
    .fill("full_name");
  const email = await zip("email");
  assert.equal(JSON.parse(strFromU8(email["form.json"])).security.limit, 2);
  await click("Security");
  await click(/^Recommended/);
  assert(strFromU8(email["install.txt"]).includes("full_name"));
  assert(strFromU8(email["public/index.html"]).includes("&lt;test&gt;"));
  for (const [mode, name] of [
    ["desk", "Terra Desk only"],
    ["both", "Terra Desk and email"],
    ["custom", "Custom API"],
  ]) {
    await click("Delivery");
    await page.getByRole("radio", { name, exact: true }).check();
    if (mode === "custom") {
      await click("Security");
      await click(/^Advanced/);
      await label("Use Cloudflare Turnstile").check();
    }
    await click("Install");
    await zip(mode);
  }
  page.on("dialog", (d) => d.accept());
  await click("← Forms");
  await click(/^Website chat/);
  await click("Get code");
  for (const opt of await format.locator("option").allTextContents()) {
    await format.selectOption({ label: opt });
    assert((await label("Generated code").inputValue()).includes("/submit"));
  }
  assert(!(await zip("chat"))["public/index.html"]);
  await page.locator("input[type=file]").setInputFiles(dir + "/contact.json");
  assert.equal(await label("Form title").inputValue(), project.form.title);
  await click("Install");
  assert.equal(await platform.inputValue(), "php");
  const legacy = { ...project };
  delete legacy.backend;
  await page.locator("input[type=file]").setInputFiles({
    name: "legacy.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(legacy)),
  });
  await click("Install");
  assert.equal(await platform.inputValue(), "node");
  await page.locator("input[type=file]").setInputFiles({
    name: "bad.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify({ ...project, SMTP_PASS: "dummy" })),
  });
  await page.getByRole("alert").waitFor();
  await click("← Forms");
  await page.setViewportSize({ width: 360, height: 800 });
  for (const tpl of [/^Blank/, /^Quote request/]) {
    await click(tpl);
    if (tpl.source.includes("Blank")) {
      await label("New input").selectOption("email");
      await click("Add");
      await click("Done");
    }
    for (const tab of ["Fields", "Delivery", "Style", "Security", "Install"]) {
      await click(tab);
      if (tab === "Security") await click(/^Advanced/);
      assert(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
        tab + " overflow",
      );
    }
    await click("← Forms");
  }
  assert.deepEqual(
    requests.filter((host) => !host.endsWith(".kaspersky-labs.com")),
    [],
  );
  assert.deepEqual(errors, []);
  for (const php of [false, true])
    for (const existing of [false, true]) {
      const files = php ? packages.email : email;
      const publicPath = php ? "public_html/test-email/" : "public/";
      const tab = await browser.newPage();
      tab.setDefaultTimeout(9000);
      const sent = [];
      const base = "https://forms.example.com" + (php ? "/test-email" : "");
      const testSite = "https://www.example.com/";
      await tab.route("**/*", async (route) => {
        const req = route.request();
        const address = req.url();
        if (address === base + "/form.js")
          return route.fulfill({
            contentType: "text/javascript",
            body: strFromU8(files[publicPath + "form.js"]),
          });
        if (address === base + "/")
          return route.fulfill({
            contentType: "text/html; charset=utf-8",
            body: strFromU8(
              files[
                php
                  ? "terra-forms-private/test-email/page.html"
                  : publicPath + "index.html"
              ],
            ),
          });
        if (address === testSite)
          return route.fulfill({
            contentType: "text/html; charset=utf-8",
            body:
              '<form id="contact-form"><input name="full_name"><input name="email"><textarea name="details"></textarea><button>Submit</button></form>' +
              strFromU8(files["install.txt"]),
          });
        if (address === base + (php ? "/submit.php" : "/submit") + "?start")
          return route.fulfill({
            json: { proof: "sample", delay: 0 },
            headers: {
              "Access-Control-Allow-Origin": "*",
              "Access-Control-Allow-Headers": "Content-Type",
              "Access-Control-Allow-Methods": "POST",
            },
          });
        if (address === base + (php ? "/submit.php" : "/submit")) {
          if (req.method() === "POST") sent.push(req.postDataJSON());
          return route.fulfill({
            json: { received: true },
            headers: {
              "Access-Control-Allow-Origin": "*",
              "Access-Control-Allow-Headers": "Content-Type",
              "Access-Control-Allow-Methods": "POST",
            },
          });
        }
        return route.abort();
      });
      await tab.goto(existing ? testSite : base + "/");
      await tab
        .locator(existing ? "[name=full_name]" : "[name=name]")
        .fill("Taylor");
      await tab.locator("[name=email]").fill("test@example.org");
      await tab.locator("[name=details]").fill("Test enquiry");
      await tab.locator("button").click();
      await tab
        .getByText(project.form.success)
        .waitFor()
        .catch(async (err) => {
          console.log(
            "Existing:",
            existing,
            "sent:",
            sent.length,
            "status:",
            await tab.locator("output").allTextContents(),
          );
          throw err;
        });
      assert.equal(sent.length, 1);
      assert.equal(sent[0].proof, "sample");
      assert.deepEqual(sent[0].answers, {
        name: "Taylor",
        email: "test@example.org",
        details: "Test enquiry",
      });
      await tab.close();
    }
  for (const width of [360, 1280]) {
    const tab = await browser.newPage({ viewport: { width, height: 850 } });
    tab.setDefaultTimeout(5000);
    const url = "https://forms.example.org/test-email/setup.php";
    const html = strFromU8(
      packages.email["terra-forms-private/test-email/view.php"],
    ).replaceAll("<?= $nonce ?>", "testnonce");
    const calls = [];
    await tab.route("**/*", async (route) => {
      const req = route.request();
      if (req.url() !== url) return route.abort();
      if (req.method() === "GET")
        return route.fulfill({ contentType: "text/html", body: html });
      const { action, settings } = req.postDataJSON();
      calls.push(action);
      if (action === "unlock")
        return route.fulfill({
          json: {
            title: "Test <form>",
            fields: [
              "SITE_ORIGIN",
              "SMTP_HOST",
              "SMTP_PORT",
              "SPAM_LIMIT",
              "SPAM_DELAY",
              "SMTP_USER",
              "SMTP_PASS",
              "SMTP_FROM",
              "MAIL_TO",
            ],
            limits: { SPAM_LIMIT: "5", SPAM_DELAY: "3" },
          },
        });
      assert.equal(settings.SMTP_PASS, "test-only");
      assert.equal(settings.SPAM_LIMIT, "4");
      assert.equal(settings.MAIL_TO, "test@example.org");
      return route.fulfill({ json: { ok: true } });
    });
    await tab.goto(url);
    await tab.getByLabel("Installation code").fill("synthetic");
    await tab.getByText("Unlock setup").click();
    await tab.getByLabel("Submissions per IP").fill("4");
    await tab.getByLabel("Mailbox login").fill("test@example.org");
    await tab.getByLabel("Mailbox password").fill("test-only");
    assert(
      await tab.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    );
    await tab.getByText("Test connection", { exact: true }).click();
    await tab.getByText("Edit", { exact: true }).click();
    await tab.getByText("Test connection", { exact: true }).click();
    await tab.getByText("Finish installation", { exact: true }).click();
    await tab.getByText("Your form is ready").waitFor();
    assert.deepEqual(calls, ["unlock", "check", "check", "finish"]);
    assert.equal(await tab.locator("input[type=password]").count(), 1);
    assert.equal(await tab.locator("#code").inputValue(), "");
    await tab.close();
  }
  console.log(
    "Browser checks passed. Four original templates, desktop and phone layouts, JSON round trip, legacy import, delivery choices, 15 code options, ten ZIP downloads, PHP and Node embeds, installation wizard.",
  );
} finally {
  await browser.close();
}
