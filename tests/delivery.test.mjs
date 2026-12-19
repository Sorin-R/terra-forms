import { totp } from "./otp.mjs";
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import {
  readFile,
  mkdir,
  symlink,
  writeFile,
  mkdtemp,
  chown,
  stat,
} from "node:fs/promises";
import { execFileSync } from "node:child_process";
import { setTimeout as delay } from "node:timers/promises";
import { join, dirname, resolve } from "node:path";
import { createServer } from "node:https";
import { unzipSync } from "fflate";
import { SMTPServer } from "smtp-server";
import forge from "node-forge";
import { createHmac, randomUUID } from "node:crypto";
import { visible } from "../src/flow.mjs";
import { normalise } from "../src/engine.ts";
import { defaultsFor, renderEmail, templateProblem } from "../src/templates.ts";

test("plain chat defaults, custom subjects and customer placeholder restrictions", () => {
  const design = {
    title: "Quote request",
    access: "chat",
    delivery: "email",
    fields: [
      { type: "email", key: "email" },
      { type: "text", key: "name" },
      { type: "textarea", key: "details" },
    ],
  };
  const item = {
    answers: { name: "Ann Smith", details: "Budget\r\nPrivate notes" },
    details: "All answers",
    submissionId: randomUUID(),
  };
  assert.deepEqual(renderEmail(design, "owner", item), {
    subject: "[Chat] Quote request",
    text: "All answers",
  });
  const cfg = (design.emails = defaultsFor(design));
  assert.equal(cfg.enabled, false);
  cfg.owner.subject = "{{field.details}}";
  assert.equal(
    renderEmail(design, "owner", item).subject,
    "[Chat] Budget Private notes",
  );
  cfg.enabled = true;
  assert.equal(templateProblem(design), undefined);
  assert.match(renderEmail(design, "customer", item).text, /Hello Ann,/);
  for (const invalid of [
    "{{field.details}}",
    "{{answers}}",
    "{{field.name}}",
    "{{field.email}}",
    "{{typo}}",
  ]) {
    cfg.customer.body = invalid;
    assert.match(templateProblem(design), /placeholders/);
    assert.equal(
      renderEmail(design, "customer", item).text,
      "Thank you for your enquiry.",
    );
  }
});
import { preset, problem } from "../src/model.ts";

const work = await mkdtemp("/tmp/forms-");
await symlink(resolve("node_modules"), join(work, "node_modules"));
const { pki } = forge;
const pair = pki.rsa.generateKeyPair(2048);
const x = pki.createCertificate();
x.publicKey = pair.publicKey;
x.serialNumber = "02";
x.validity.notBefore = new Date(Date.now() - 60000);
x.validity.notAfter = new Date(Date.now() + 3600000);
x.setSubject([{ name: "commonName", value: "localhost" }]);
x.setIssuer(x.subject.attributes);
x.setExtensions([
  { name: "basicConstraints", cA: true },
  {
    name: "subjectAltName",
    altNames: [
      { type: 2, value: "localhost" },
      { type: 7, ip: "127.0.0.1" },
    ],
  },
]);
x.sign(pair.privateKey, forge.md.sha256.create());
const cert = pki.certificateToPem(x),
  key = pki.privateKeyToPem(pair.privateKey);
const php = process.env.PHP_EXPORT === "1";
const ca = php ? "/tmp/local-ca.pem" : join(work, "ca.pem");
await writeFile(ca, cert);
const messages = [],
  calls = [];
let rejectMail = false,
  rejectApi = false;
let rejectCustomer = false;
const mailOptions = {
  cert,
  key,
  disabledCommands: ["XOAUTH2"],
  allowInsecureAuth: false,
  disableReverseLookup: true,
  onAuth(auth, session, done) {
    if (
      !session.secure ||
      auth.username !== "local-user" ||
      auth.password !== "synthetic-pass"
    )
      return done(Error("Invalid test login"));
    done(null, { user: "test" });
  },
  onData(stream, session, done) {
    let data = "";
    stream.on("data", (c) => (data += c));
    stream.on("end", () => {
      if (
        rejectMail ||
        (rejectCustomer &&
          session.envelope.rcptTo[0].address === "visitor@example.org")
      )
        return done(Error("Unavailable"));
      messages.push({
        data,
        to: session.envelope.rcptTo.map((r) => r.address),
      });
      done();
    });
  },
};
const smtp = new SMTPServer(mailOptions);
const implicit = php ? new SMTPServer({ ...mailOptions, secure: true }) : null;

const providerStub = {};
function paymentAPI(req, res, raw) {
  const url = req.url,
    p = providerStub;
  const json = (data) => {
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify(data));
  };
  const stripe = url.startsWith("/v1/checkout/sessions");
  if (stripe) {
    assert.equal(req.headers["stripe-version"], "2026-12-16.endive");
  } else {
    assert.equal(req.headers["stripe-version"], undefined);
  }
  if (url === "/v1/checkout/sessions") {
    const v = new URLSearchParams(raw);
    // Reject the legacy parameter as Stripe does, even if the new one is present.
    const methodKeys = [...v.keys()].filter((key) =>
      key.includes("payment_method_types"),
    );
    assert.deepEqual(methodKeys, ["allowed_payment_method_types[0]"]);
    assert.equal(v.get(methodKeys[0]), "card");
    p.stripe = {
      id: "cs_test_mock",
      mode: v.get("mode"),
      currency: v.get("line_items[0][price_data][currency]"),
      amount_total: Number(v.get("line_items[0][price_data][unit_amount]")),
      client_reference_id: v.get("client_reference_id"),
      livemode: false,
      status: "open",
      payment_status: "unpaid",
    };
    p.stripeURL = v.get("success_url");
    p.stripeKey = req.headers["idempotency-key"];
    p.stripeCount++;
    return json({
      id: p.stripe.id,
      url: "https://checkout.stripe.com/c/pay/mock",
    });
  }
  if (url === "/v1/checkout/sessions/cs_test_mock") return json(p.stripe);
  if (url === "/v1/oauth2/token")
    return json({ access_token: "synthetic-token" });
  if (url === "/v1/notifications/verify-webhook-signature") {
    const b = JSON.parse(raw);
    return json({
      verification_status:
        b.webhook_id === "test-hook" && b.transmission_sig === "valid"
          ? "SUCCESS"
          : "FAILURE",
    });
  }
  if (url === "/v2/checkout/orders") {
    const order = JSON.parse(raw);
    p.paypal = {
      id: "ORDER123",
      intent: order.intent,
      purchase_units: order.purchase_units,
      status: "CREATED",
    };
    p.paypalURL = order.payment_source.paypal.experience_context.return_url;
    return json({
      id: "ORDER123",
      links: [
        {
          rel: "payer-action",
          href: "https://www.sandbox.paypal.com/checkoutnow?token=ORDER123",
        },
      ],
    });
  }
  if (url === "/v2/checkout/orders/ORDER123/capture") {
    p.captures++;
    const u = p.paypal.purchase_units[0];
    p.paypal.status = "COMPLETED";
    u.payments = {
      captures: [{ amount: { ...u.amount }, status: "COMPLETED" }],
    };
    return json(p.paypal);
  }
  if (url === "/v2/checkout/orders/ORDER123") return json(p.paypal);
  res.writeHead(400);
  res.end();
}

const api = createServer({ cert, key }, async (req, res) => {
  let s = "";
  for await (const chunk of req) s += chunk;
  if (/^\/v[12]\//.test(req.url)) return paymentAPI(req, res, s);
  if (req.url === "/verify") {
    const params = new URLSearchParams(s);
    const token = params.get("response");
    res.setHeader("Content-Type", "application/json");
    return res.end(
      JSON.stringify({
        success:
          params.get("secret") === "synthetic-secret" && token !== "invalid",
        hostname: token === "wrong-site" ? "wrong.example" : "127.0.0.1",
        action: token === "wrong-action" ? "other" : "terra_form",
      }),
    );
  }
  calls.push({
    url: req.url,
    key: req.headers.authorization,
    body: JSON.parse(s),
  });
  res.writeHead(rejectApi ? 502 : 200, { "content-type": "application/json" });
  res.end(JSON.stringify({ received: true }));
});
await Promise.all([
  ...(implicit
    ? [new Promise((r) => implicit.listen(465, "127.0.0.1", r))]
    : []),
  new Promise((r) => smtp.listen(php ? 587 : 2525, "127.0.0.1", r)),
  new Promise((r) => api.listen(3443, "127.0.0.1", r)),
]);
after(() => {
  smtp.close();
  implicit?.close();
  api.close();
});
const site = "http://127.0.0.1:3100";
let submit = site + "/submit";
let directory = "";
if (php) {
  await mkdir("/var/www/html", { recursive: true });
  const apache = spawn("apache2-foreground", ["-C", "ServerName localhost"], {
    stdio: "inherit",
    detached: true,
  });
  after(async () => {
    if (apache.kill()) await once(apache, "exit");
  });
  for (let i = 0; i < 80; i++) {
    if (await fetch(site).catch(() => null)) break;
    await delay(100);
  }
}
const secret = "S".repeat(64);
const formAddress = "/f/" + randomUUID();
const headers = { "Content-Type": "application/json", Origin: site };
const body = () => ({
  submissionId: randomUUID(),
  answers: {
    name: "Test visitor",
    email: "visitor@example.org",
    details: "Synthetic request",
  },
});
const post = (v, h = headers) =>
  fetch(submit, { method: "POST", headers: h, body: JSON.stringify(v) });
async function start(h = headers) {
  const res = await fetch(submit + "?start", {
    method: "POST",
    headers: h,
    body: "{}",
  });
  assert.equal(res.status, 200);
  const { proof, delay: seconds } = await res.json();
  assert(proof);
  return { proof, ms: seconds * 1000 };
}
async function ready(v, h = headers) {
  const { proof, ms } = await start(h);
  await delay(ms + 50);
  return { ...v, proof };
}
async function run(t, mode) {
  const path = php ? "/var/www" : join(work, mode);
  const files = unzipSync(
    await readFile(join("test-results", (php ? "php-" : "") + mode + ".zip")),
  );
  for (const [k, v] of Object.entries(files)) {
    const dest = join(path, php ? k.replace(/^public_html\//, "html/") : k);
    assert(dest.startsWith(path + "/"));
    await mkdir(dirname(dest), { recursive: true });
    // Point only the temporary test copy at the loopback HTTPS verification fixture.
    if (/payments\.(php|mjs)$/.test(k)) {
      await writeFile(
        dest,
        Buffer.from(v)
          .toString()
          .replaceAll("https://api.stripe.com", "https://127.0.0.1:3443")
          .replaceAll(
            "https://api-m.sandbox.paypal.com",
            "https://127.0.0.1:3443",
          ),
      );
    } else if (mode === "custom" && /spam\.(php|mjs)$/.test(k)) {
      const source = Buffer.from(v).toString();
      assert(
        source.includes(
          "https://challenges.cloudflare.com/turnstile/v0/siteverify",
        ),
      );
      await writeFile(
        dest,
        source.replace(
          "https://challenges.cloudflare.com/turnstile/v0/siteverify",
          "https://127.0.0.1:3443/verify",
        ),
      );
    } else await writeFile(dest, v);
    if (php && dest.endsWith(".php")) execFileSync("php", ["-l", dest]);
  }
  const settings = { SITE_ORIGIN: site, PORT: "3100", NODE_EXTRA_CA_CERTS: ca };
  if (
    [
      "email",
      "both",
      "chat",
      "flow",
      "templates",
      "manage",
      "price",
      "document",
      "payment",
      "payquote",
    ].includes(mode)
  )
    Object.assign(settings, {
      SMTP_HOST: "127.0.0.1",
      SMTP_PORT: php ? (mode === "email" ? "465" : "587") : "2525",
      SMTP_USER: "local-user",
      SMTP_PASS: "synthetic-pass",
      SMTP_FROM: "sender@example.org",
      MAIL_TO: "office@example.org",
    });
  if (mode.startsWith("pay"))
    Object.assign(settings, {
      STRIPE_SECRET_KEY: "sk_test_example",
      STRIPE_WEBHOOK_SECRET: "whsec_fixture",
      PAYPAL_CLIENT_ID: "client",
      PAYPAL_CLIENT_SECRET: "secret",
      PAYPAL_WEBHOOK_ID: "test-hook",
    });
  if (
    ["desk", "both", "templates", "price", "payment", "payquote"].includes(mode)
  )
    Object.assign(settings, {
      DESK_URL: "https://127.0.0.1:3443" + formAddress,
      DESK_KEY: "desk-key",
    });
  if (mode === "custom")
    Object.assign(settings, {
      CUSTOM_URL: "https://127.0.0.1:3443/api",
      TURNSTILE_SITE_KEY: "synthetic-public",
      TURNSTILE_SECRET: "synthetic-secret",
      CUSTOM_KEY: "custom-key",
    });
  if (mode === "chat") settings.TERRA_FORM_KEY = secret;
  if (php) {
    directory = "/test-" + mode;
    submit = site + directory + "/submit.php";
    const privateDir = join(path, "terra-forms-private", "test-" + mode);
    const sample = await readFile(
      join(privateDir, "config.example.php"),
      "utf8",
    );
    assert.equal((await post(body())).status, 503);
    messages.length = calls.length = 0;
    await chown(privateDir, 33, 33);
    const setup = site + directory + "/setup.php";
    const code = Buffer.from(files["INSTALL-CODE.txt"]).toString().trim();
    assert.match(code, /^[a-f0-9]{64}$/);
    const api = (action, options = {}, h = headers) =>
      fetch(setup, {
        method: "POST",
        headers: h,
        body: JSON.stringify({ code, action, ...options }),
      });
    const ticket = join(privateDir, "setup.json");
    const original = await readFile(ticket);
    await writeFile(
      ticket,
      JSON.stringify({ ...JSON.parse(original), expires: 1 }),
    );
    assert.equal((await api("unlock")).status, 410);
    await writeFile(ticket, original);
    const page = await fetch(setup);
    assert.equal(page.status, 200);
    assert.match(page.headers.get("cache-control"), /no-store/);
    assert(!(await page.text()).includes(code));
    assert.equal((await api("unlock", { code: "wrong" })).status, 403);
    assert.equal(
      (await api("finish", {}, { ...headers, Origin: "https://other.example" }))
        .status,
      403,
    );
    const { fields, limits } = await (await api("unlock")).json();
    if (mode !== "chat") {
      assert.equal(
        limits.SPAM_LIMIT,
        ["email", "custom"].includes(mode) ? "2" : "5",
      );
      Object.assign(settings, limits);
    }
    assert.deepEqual(
      fields,
      Array.from(sample.matchAll(/'(\w+)' =>/g), (m) => m[1]),
    );
    const cfg = Object.fromEntries(fields.map((k) => [k, settings[k]]));
    const invalid = { ...cfg, UNEXPECTED: "wrong" };
    assert.equal((await api("finish", { settings: invalid })).status, 422);
    if (mode === "email") {
      assert.equal(
        (await api("check", { settings: { ...cfg, SPAM_LIMIT: "0" } })).status,
        422,
      );
      const bad = await api("finish", {
        settings: { ...cfg, SMTP_PASS: "wrong-pass" },
      });
      assert.equal(bad.status, 422);
      assert(!(await bad.text()).includes("wrong-pass"));
    }
    assert.deepEqual(await (await api("check", { settings: cfg })).json(), {
      ok: true,
    });
    const dest = join(privateDir, "config.php");
    await assert.rejects(stat(dest), { code: "ENOENT" });
    const statuses = await Promise.all(
      [1, 2, 3, 4].map(
        async () => (await api("finish", { settings: cfg })).status,
      ),
    );
    assert.deepEqual(statuses.sort(), [200, 410, 410, 410]);
    assert.equal((await stat(dest)).mode & 0o777, 0o600);
    await assert.rejects(stat(ticket), { code: "ENOENT" });
    assert.equal((await fetch(setup)).status, 410);
    assert.equal(messages.length + calls.length, 0);
    t.after(() => {
      rejectApi = rejectMail = false;
    });
    return;
  }
  const proc = spawn(process.execPath, ["server.mjs"], {
    cwd: path,
    env: settings,
    stdio: ["ignore", "pipe", "inherit"],
  });
  const exit = once(proc, "exit");
  t.after(async () => {
    proc.kill();
    await exit;
    rejectApi = rejectMail = false;
  });
  await Promise.race([
    once(proc.stdout, "data"),
    exit.then(() => {
      throw Error("Handler stopped");
    }),
  ]);
  messages.length = calls.length = 0;
}

const owner = {
  email: "owner@example.org",
  password: "synthetic-test-password",
};
async function access(action, values = {}, expected = 200) {
  const response = await fetch(
    site + (php ? directory + "/maintain.php" : "/maintain"),
    { method: "POST", headers, body: JSON.stringify({ action, ...values }) },
  );
  assert.equal(
    response.status,
    expected,
    action + " returned " + response.status,
  );
  return response.json();
}
async function registerManager(pack) {
  const setup = Buffer.from(pack["MAINTENANCE-CODE.txt"]).toString().trim();
  assert.equal((await access("status")).registered, false);
  await access("register", { ...owner, setup, password: "short" }, 422);
  const auth = await access("register", { ...owner, setup });
  assert.equal(auth.codes.length, 8);
  assert.equal((await access("status")).registered, true);
  await access("register", { ...owner, setup }, 410);
  await access("open", { code: setup }, 401);
  return auth.session;
}
async function securityTests(code) {
  const auth = await access("login", owner);
  assert.equal((await access("security", { code })).mfa, false);
  const { pair } = await access("pairToken", { ...owner, code });
  const linked = await access("redeem", { pair });
  assert(!linked.vaultKey);
  await access("redeem", { pair }, 403);
  await access("security", { code: linked.session }, 403);
  await access("open", { code: linked.session });
  assert(Number.isSafeInteger(linked.connectedAt) && linked.connectedAt > 0);
  const reconnect = await access("connect", { grant: linked.grant });
  assert.equal(reconnect.connectedAt, linked.connectedAt);
  await access("revokeManagers", { code, ...owner });
  await access("connect", { grant: linked.grant }, 403);
  await access("open", { code: reconnect.session }, 401);
  await access("open", { code: linked.session }, 401);
  await access("open", { code: auth.session }, 401);
  const { codes } = await access("newCodes", { code, ...owner });
  const { seed } = await access("beginMfa", { code, ...owner });
  const pin = totp(seed);
  await access("finishMfa", { code, pin });
  await access("login", owner, 403);
  await access("login", { ...owner, pin }, 403);
  const backup = await access("login", { ...owner, pin: codes[0] });
  await access("login", { ...owner, pin: codes[0] }, 403);
  const details = await access("security", { code: backup.session });
  assert(details.mfa && details.count === 7);
  for (const secret of [seed, owner.password, codes[0], linked.grant, code])
    assert(!JSON.stringify(details).includes(secret));
  await access("disableMfa", { ...owner, code: backup.session, pin: codes[1] });
  await access("open", { code }, 401);
  const updated = { ...owner, password: "replacement fixture password" };
  const reset = await access("recover", { ...updated, recovery: codes[2] });
  await access("recover", { ...updated, recovery: codes[2] }, 403);
  await access("login", owner, 403);
  // Advance the stored deadlines in disposable test installations only.
  const dir = php
    ? "/var/www/terra-forms-private/test-manage"
    : join(work, "manage");
  const file = join(dir, php ? "access.enc" : "manager/access.enc");
  const raw = await readFile(file, "utf8");
  for (const secret of [owner.email, seed, reset.session, updated.password])
    assert(!raw.includes(secret));
  for (const limit of ["idle", "expires"]) {
    const temp = await access("login", updated);
    if (php) {
      execFileSync(
        "php",
        [
          "-r",
          'require "handler.php"; $f="access.enc";$a=openRecord(file_get_contents($f),$f);foreach($a["sessions"] as &$s)$s[$argv[1]]=time()-1;unset($s);savePrivate($f,$a);',
          limit,
        ],
        { cwd: dir },
      );
      await chown(file, 33, 33);
    } else {
      const { decrypt, encrypt } = await import(join(dir, "access.mjs"));
      const data = decrypt(await readFile(file, "utf8"), "access");
      for (const s of Object.values(data.sessions)) s[limit] = 1;
      await writeFile(file, encrypt(data, "access"));
    }
    await access("checkSession", { code: temp.session }, 401);
  }
  const login = await access("login", updated);
  await access("checkSession", { code: login.session });
  await access("logoutAll", { code: login.session });
  await access("open", { code: login.session }, 401);
  await access("open", { code: reset.session }, 401);
  for (let i = 0; i < 6; i++)
    await access("login", { email: "invalid@example.org" }, 403);
  await access("login", updated, 429);
}

for (const mode of ["payment", "payquote"]) {
  test(
    "payment checkout " +
      mode +
      " verifies totals, signatures, retries and capture before delivery",
    async (t) => {
      await run(t, mode);
      const pack = unzipSync(
        await readFile("test-results/" + (php ? "php-" : "") + mode + ".zip"),
      );
      const code = await registerManager(pack);
      const manage = site + (php ? directory + "/maintain.php" : "/maintain");
      let revision = "";
      const admin = (action, values = {}) =>
        fetch(manage, {
          method: "POST",
          headers: { "Content-Type": "application/json", Origin: site },
          body: JSON.stringify({ action, code, revision, ...values }),
        });
      const opened = await (await admin("open")).json();
      assert.equal(opened.payments, true);
      revision = opened.revision;
      assert.equal((await admin("retention", { keep: true })).status, 200);
      assert.equal((await admin("payments", { code: "wrong" })).status, 401);
      assert.equal(
        (await admin("payments", { revision: "stale" })).status,
        409,
      );
      const report = async () => {
        const res = await admin("payments");
        assert.equal(res.status, 200);
        const { rows } = await res.json();
        for (const row of rows)
          assert.deepEqual(Object.keys(row).sort(), [
            "confirmation",
            "created",
            "delivery",
            "forwarded",
            "id",
            "live",
            "provider",
            "sent",
            "status",
            "total",
          ]);
        return rows;
      };
      assert.deepEqual(await report(), []);
      const p = providerStub;
      p.captures = p.stripeCount = 0;
      const quote = mode === "payquote";
      const cents = quote ? 140000 : 2550;
      const expected = (cents / 100).toFixed(2);
      const original = body();
      if (quote)
        original.answers = {
          name: "Visitor",
          email: "visitor@example.org",
          package: "Business website",
          pages: "2",
        };
      const first = await ready({ ...original, provider: "stripe" });
      assert.equal((await post({ ...first, amount: 1 })).status, 422);
      assert.equal((await post({ ...first, provider: "unknown" })).status, 422);
      const r = await post(first);
      assert.equal(r.status, 200);
      const result = await r.json();
      assert.equal(result.checkout, "https://checkout.stripe.com/c/pay/mock");
      assert.equal(result.total, "GBP " + expected);
      assert.equal(result.live, false);
      assert.equal(p.stripeKey, original.submissionId);
      assert.equal((await post(first)).status, 200);
      assert.equal(p.stripeCount, 1);
      assert.equal(p.stripe.amount_total, cents);
      assert.equal(p.stripe.currency, "gbp");
      const callback = (action, v, h = {}) =>
        fetch(submit + "?payment=" + action, {
          method: "POST",
          headers: { "Content-Type": "application/json", ...h },
          body: JSON.stringify(v),
        });
      const receipt = (url) => {
        const [id, secret] = new URL(url).hash.slice(1).split(".");
        return { id, secret };
      };
      const token = receipt(p.stripeURL);
      assert.equal(token.id, original.submissionId);
      const ref = { id: token.id };
      assert.equal((await report())[0].status, "pending");
      assert.equal((await admin("retryDelivery", ref)).status, 409);
      assert.equal(
        (await admin("verifyPayment", { id: randomUUID() })).status,
        404,
      );
      assert.equal((await admin("verifyPayment", { id: "../" })).status, 400);
      assert.equal(
        (await callback("return", { ...token, secret: "invalid" })).status,
        404,
      );
      assert.equal((await callback("return", token)).status, 202);
      const stripeEvent = {
        type: "checkout.session.completed",
        data: { object: { ...p.stripe } },
      };
      const ts = Math.floor(Date.now() / 1000);
      const sig = createHmac("sha256", "whsec_fixture")
        .update(ts + "." + JSON.stringify(stripeEvent))
        .digest("hex");
      const webhook = () =>
        callback("stripe", stripeEvent, {
          "stripe-signature": "t=" + ts + ",v1=" + sig,
        });
      assert.equal((await callback("stripe", stripeEvent)).status, 403);
      p.stripe.status = "complete";
      p.stripe.payment_status = "paid";
      p.stripe.amount_total--;
      assert.equal((await webhook()).status, 503);
      assert.equal(
        (await (await admin("verifyPayment", ref)).json()).check,
        "unconfirmed",
      );
      p.stripe.amount_total++;
      p.stripe.livemode = true;
      assert.equal((await callback("return", token)).status, 202);
      p.stripe.livemode = false;
      assert.equal(calls.length + messages.length, 0);
      if (quote) {
        const verified = await (await admin("verifyPayment", ref)).json();
        assert.equal(verified.row.status, "held");
        assert.equal(calls.length + messages.length, 0);
      }
      rejectMail = true;
      assert.equal((await webhook()).status, 503);
      const partial = (await report())[0];
      assert.equal(partial.status, "held");
      assert.equal(partial.delivery, "both");
      assert.equal(partial.forwarded, true);
      assert.equal(partial.sent, false);
      rejectMail = false;
      assert.equal(calls.length, 1);
      assert.equal(messages.length, 0);
      assert.equal(
        (await (await admin("retryDelivery", ref)).json()).row.status,
        "delivered",
      );
      await Promise.all([
        webhook(),
        webhook(),
        callback("return", token),
        admin("retryDelivery", ref),
      ]);
      const delivered = (await report())[0];
      assert.equal(delivered.status, "delivered");
      assert(delivered.forwarded && delivered.sent);
      const paid = await (await callback("return", token)).json();
      assert.equal(paid.paid, true);
      assert.equal(paid.total, "GBP " + expected);
      assert.equal(calls.length, 1);
      assert.equal(messages.length, 1);
      assert.deepEqual(calls[0].body, original);
      assert.equal((await post(first)).status, 409);
      const v = {
        ...first,
        provider: "paypal",
        submissionId: randomUUID(),
        answers: { ...original.answers, name: "Another visitor" },
      };
      const pp = await post(v);
      assert.equal(pp.status, 200);
      assert.match((await pp.json()).checkout, /sandbox\.paypal\.com/);
      const u = p.paypal.purchase_units[0];
      assert.equal(u.amount.value, expected);
      assert.equal(u.custom_id, v.submissionId);
      const approved = {
        event_type: "CHECKOUT.ORDER.APPROVED",
        resource: { id: p.paypal.id },
      };
      const headers = {
        "paypal-transmission-id": "fixture",
        "paypal-transmission-time": "now",
        "paypal-cert-url": "https://example.org/",
        "paypal-auth-algo": "fixture",
        "paypal-transmission-sig": "valid",
      };
      p.paypal.status = "APPROVED";
      assert.equal(
        (
          await callback("paypal", approved, {
            ...headers,
            "paypal-transmission-sig": "invalid",
          })
        ).status,
        403,
      );
      const ownerCheck = await (
        await admin("verifyPayment", { id: v.submissionId })
      ).json();
      assert.equal(ownerCheck.check, "approved");
      assert.equal(p.captures, 0);
      assert.equal(
        (await admin("retryDelivery", { id: v.submissionId })).status,
        409,
      );
      u.amount.currency_code = "USD";
      assert.equal((await callback("paypal", approved, headers)).status, 503);
      assert.equal(p.captures, 0);
      u.amount.currency_code = "GBP";
      assert.equal((await callback("paypal", approved, headers)).status, 200);
      assert.equal(p.captures, 1);
      const capture = {
        event_type: "PAYMENT.CAPTURE.COMPLETED",
        resource: {
          supplementary_data: { related_ids: { order_id: p.paypal.id } },
        },
      };
      assert.equal((await callback("paypal", capture, headers)).status, 200);
      assert.equal(
        (await (await callback("return", receipt(p.paypalURL))).json()).paid,
        true,
      );
      assert.equal(p.captures, 1);
      const finalReport = await report();
      assert.equal(finalReport.length, 2);
      const activity = await (await admin("activity")).json();
      assert.equal(activity.rows.length, 2);
      assert(activity.rows.every((r) => r.sent && r.forwarded && r.available));
      assert(!JSON.stringify(activity).includes("visitor@example.org"));
      const answer = await (
        await admin("entry", { id: original.submissionId })
      ).json();
      assert.match(answer.details, /visitor@example.org/);
      assert.equal((await admin("retention", { keep: false })).status, 200);
      assert.equal(
        (await (await admin("entry", { id: original.submissionId })).json())
          .details,
        null,
      );
      assert(
        finalReport.every(
          (row) =>
            row.status === "delivered" &&
            row.total === "GBP " + expected &&
            !row.live,
        ),
      );
      assert.equal(messages.length, 2);
      assert.equal(calls.length, 2);
      assert.equal(
        (await fetch(site + directory + "/checkout.html")).status,
        200,
      );
    },
  );
}

test("email package runs without Desk, validates fields and sets Reply-To", async (t) => {
  await run(t, "email");
  const pack = unzipSync(
    await readFile("test-results/" + (php ? "php-" : "") + "email.zip"),
  );
  const code = await registerManager(pack);
  const url = site + (php ? directory + "/maintain.php" : "/maintain");
  let revision = "";
  const admin = (action, values = {}, h = headers) =>
    fetch(url, {
      method: "POST",
      headers: h,
      body: JSON.stringify({ action, code, revision, ...values }),
    });
  const root = await (await admin("open")).json();
  assert.equal(root.manager, 1);
  revision = root.revision;
  assert.equal((await admin("links", { code: "wrong" })).status, 401);
  assert.equal(
    (
      await admin(
        "retention",
        { keep: true },
        { ...headers, Origin: "https://other.example" },
      )
    ).status,
    403,
  );
  assert.equal(
    (await admin("saveLinks", { previous: "", vault: "invalid" })).status,
    422,
  );
  const vault = "A".repeat(120);
  assert.equal((await admin("saveLinks", { previous: "", vault })).status, 200);
  assert.equal((await admin("saveLinks", { previous: "", vault })).status, 409);
  assert.deepEqual(await (await admin("links")).json(), { vault });
  const init = await start();
  assert.equal(init.ms, 3000);
  assert.equal((await post({ ...body(), proof: init.proof })).status, 429);
  assert.equal((await post({ ...body(), proof: "invalid" })).status, 422);
  assert.equal((await post(body())).status, 422);
  const other = { ...headers, Origin: "https://www.example.com" };
  const second = await start(other);
  await delay(init.ms + 50);
  for (const path of [
    "/.env",
    "/.env.example",
    "/form.json",
    "/server.mjs",
    "/project.json",
    "/delivery.mjs",
  ])
    assert.equal((await fetch(site + path)).status, 404);
  if (php) {
    for (const file of [
      "/test-email/config.php",
      "/terra-forms-private/test-email/config.php",
      "/test-email/form.json",
      "/test-email/state/rate.json",
    ])
      assert.equal((await fetch(site + file)).status, 404);
    const preflight = await fetch(submit, { method: "OPTIONS", headers });
    assert.equal(preflight.status, 204);
    assert.equal(preflight.headers.get("access-control-allow-origin"), site);
  }
  const html = await (await fetch(site + directory + "/")).text();
  assert.match(html, /src="\.?\/form.js"/);
  assert.equal((await fetch(site + directory + "/form.js")).status, 200);
  const v = { ...body(), proof: init.proof };
  for (const blocked of [
    { email: "a@sub.blocked.example" },
    { email: "a@MAILINATOR.COM" },
    { details: "Buy FREE FOLLOWERS now" },
  ]) {
    assert.equal(
      (await post({ ...v, answers: { ...v.answers, ...blocked } })).status,
      422,
    );
  }
  assert.equal((await post(v, other)).status, 422);
  assert.equal(
    (await post(v, { ...headers, Origin: "https://unexpected.example" }))
      .status,
    403,
  );
  assert.equal((await post({ ...v, website_check: "spam" })).status, 422);
  assert.equal(
    (await post({ ...v, answers: { ...v.answers, email: "bad" } })).status,
    422,
  );
  assert.equal(
    (await post({ ...v, answers: { ...v.answers, to: "other@example.com" } }))
      .status,
    422,
  );
  assert.equal(messages.length, 0);
  const responses = await Promise.all([post(v), post(v)]);
  for (const r of responses) assert.equal(r.status, 200);
  const log = await (await admin("activity")).json();
  assert.equal(log.keep, false);
  assert.equal(log.rows.length, 1);
  assert.equal(log.rows[0].sent, true);
  assert.equal(log.rows[0].available, false);
  assert(!JSON.stringify(log).includes("visitor@example.org"));
  assert.equal((await admin("retention", { keep: true })).status, 200);
  assert.equal(
    (await (await admin("entry", { id: v.submissionId })).json()).details,
    null,
  );
  assert.equal(messages.length, 1);
  assert.deepEqual(messages[0].to, ["office@example.org"]);
  assert.match(messages[0].data, /Reply-To: visitor@example.org/i);
  assert.match(messages[0].data, /From: sender@example.org/i);
  assert(!messages[0].data.includes("synthetic-pass"));
  assert.equal(
    (await post({ ...v, answers: { ...v.answers, details: "changed" } }))
      .status,
    409,
  );
  assert.equal((await post({ ...body(), proof: init.proof })).status, 409);
  const extra = body();
  extra.answers.details = "Different enquiry";
  assert.equal(
    (await post({ ...extra, proof: second.proof }, other)).status,
    200,
  );
  const over = body();
  over.answers.details = "One more enquiry";
  assert.equal(
    (
      await post(
        { ...over, proof: init.proof },
        { ...headers, "X-Real-IP": "192.0.2.23" },
      )
    ).status,
    429,
  );
  assert.equal((await post(v)).status, 200);
  assert.equal(messages.length, 2);
  assert.equal(calls.length, 0);
});
test("Desk only, HTTPS private API contract, rejection and retry", async (t) => {
  await run(t, "desk");
  const v = body();
  const attempt = await ready(v);
  rejectApi = true;
  assert.equal((await post(attempt)).status, 502);
  rejectApi = false;
  assert.equal((await post(attempt)).status, 200);
  assert.deepEqual(calls.at(-1), {
    url: formAddress,
    key: "Bearer desk-key",
    body: v,
  });
  assert.equal(messages.length, 0);
});
test("both destinations, retrying failed SMTP does not duplicate successful Desk delivery", async (t) => {
  await run(t, "both");
  const v = await ready(body());
  rejectMail = true;
  assert.equal((await post(v)).status, 502);
  rejectMail = false;
  assert.equal((await post(v)).status, 200);
  assert.equal(calls.length, 1);
  assert.equal(messages.length, 1);
});
test("optional Turnstile verifies hostname and action before custom API delivery", async (t) => {
  await run(t, "custom");
  const v = body();
  const init = await (
    await fetch(submit + "?start", { method: "POST", headers, body: "{}" })
  ).json();
  assert.equal(init.siteKey, "synthetic-public");
  assert(!JSON.stringify(init).includes("synthetic-secret"));
  await delay(init.delay * 1000 + 50);
  const sendToken = (turnstile) => post({ ...v, proof: init.proof, turnstile });
  for (const token of ["", "invalid", "wrong-site", "wrong-action"])
    assert.equal((await sendToken(token)).status, 422);
  assert.equal(calls.length, 0);
  assert.equal((await sendToken("valid")).status, 200);
  assert.deepEqual(calls, [{ url: "/api", key: "Bearer custom-key", body: v }]);
  assert.equal(messages.length, 0);
});
test("conditional quote validates the active branch on the server before delivery", async (t) => {
  await run(t, "flow");
  const base = await ready(body());
  const request = (answers) =>
    post({
      ...base,
      submissionId: randomUUID(),
      answers: { ...base.answers, ...answers },
    });
  assert.equal((await request({ service: "Website development" })).status, 422);
  assert.equal(
    (await request({ service: "Consultation", budget: "stale" })).status,
    422,
  );
  assert.equal(
    (await request({ service: "Consultation", timeline: "stale" })).status,
    422,
  );
  assert.equal(messages.length, 0);
  assert.equal((await request({ service: "Consultation" })).status, 200);
  assert.equal(
    (
      await request({
        service: "Website development",
        budget: "5000",
        timeline: "May",
      })
    ).status,
    200,
  );
  assert.equal(messages.length, 2);
  assert.doesNotMatch(messages[0].data, /Budget:|Timeline:/);
  assert.match(messages[1].data, /Budget: 5000/);
  assert.match(messages[1].data, /Timeline: May/);
});
test("branch comparisons, grouped conditions and inactive sources", () => {
  const cases = [
    ["is", "red", ["blue", "red"], true],
    ["not", "red", ["red"], false],
    ["filled", "", "0", true],
    ["empty", "", null, true],
    ["is", "yes", "yes", true],
    ["gt", "4", "4.5", true],
    ["lt", "-1", "-1", false],
    ["contains", "Web", "Website", true],
    ["not", "blue", null, false],
    ["empty", "", null, false, false],
  ].map(([op, value, answer, result, active = true]) => ({
    rule: { op, value, source: "a" },
    answer,
    result,
    active,
  }));
  for (const { rule, answer, result, active } of cases) {
    assert.equal(
      visible(
        { when: { match: "all", rules: [rule] } },
        new Set(active ? ["a"] : []),
        { a: answer },
      ),
      result,
    );
  }
  const rules = [cases[0].rule, cases[1].rule];
  for (const match of ["any", "all"]) {
    assert.equal(
      visible({ when: { rules, match } }, new Set(["a"]), { a: "red" }),
      match === "any",
    );
  }
  const d = preset("Contact");
  d.fields[0].when = {
    match: "all",
    rules: [{ source: "email", op: "filled", value: "" }],
  };
  assert.match(problem(d), /earlier/);
  if (php)
    execFileSync(
      "php",
      [
        "-r",
        `
    require '/var/www/terra-forms-private/test-flow/validation.php';
    foreach(json_decode(stream_get_contents(STDIN),true) as $c) {
      if(matchesRule($c['rule'],$c['active']?['a'=>true]:[],(object)['a'=>$c['answer']])!==$c['result'])exit(1);
    }
  `,
      ],
      { input: JSON.stringify(cases) },
    );
});
test("maintenance protects configuration, checks SMTP, atomically updates, backs up and restores", async (t) => {
  await run(t, "manage");
  const key = (php ? "php-" : "") + "manage";
  const pack = unzipSync(await readFile("test-results/" + key + ".zip"));
  const code = await registerManager(pack);
  const update = JSON.parse(
    await readFile("test-results/" + key + ".json", "utf8"),
  );
  const url = site + (php ? directory + "/maintain.php" : "/maintain");
  const entry = site + (php ? directory + "/index.php" : "/");
  const first = await (await fetch(entry)).text();
  assert.match(first, /Website enquiries/);
  const page = await fetch(url);
  assert.equal(page.status, 200);
  assert(!(await page.text()).includes(code));
  let revision = "";
  const api = (action, v = {}, h = headers) =>
    fetch(url, {
      method: "POST",
      headers: h,
      body: JSON.stringify({ code, action, revision, update, ...v }),
    });
  assert.equal((await api("open", { code: "bad" })).status, 401);
  assert.equal(
    (await api("open", {}, { ...headers, Origin: "https://other.example" }))
      .status,
    403,
  );
  revision = (await (await api("open")).json()).revision;
  assert(revision);
  assert.equal((await api("payments")).status, 422);
  const info = await (await api("diagnose")).json();
  assert.match(info.report, /SMTP login verified/);
  assert.equal(messages.length + calls.length, 0);
  const backup = await (await api("backup")).json();
  assert.equal(backup.project.form.title, "Website enquiries");
  assert.deepEqual(
    backup.project,
    JSON.parse(Buffer.from(pack["project.json"])),
  );
  assert.equal(
    (await api("apply", { update: { ...update, checksum: "bad" } })).status,
    422,
  );
  const wrong = JSON.parse(update.payload);
  wrong.project.formId = randomUUID();
  const payload = JSON.stringify(wrong);
  const checksum = (await import("node:crypto"))
    .createHash("sha256")
    .update(payload)
    .digest("hex");
  assert.equal(
    (await api("apply", { update: { ...update, payload, checksum } })).status,
    422,
  );
  assert.equal((await api("review")).status, 200);
  assert.equal(await (await fetch(entry)).text(), first);
  const res = await api("apply");
  assert.equal(res.status, 200);
  assert.equal((await api("apply")).status, 409);
  revision = (await res.json()).revision;
  assert.match(await (await fetch(entry)).text(), /Updated enquiry/);
  assert.equal(
    (await (await api("backup")).json()).project.form.title,
    "Updated enquiry",
  );
  const v = await ready(body());
  assert.equal((await post(v)).status, 200);
  assert.match(messages[0].data, /Subject: Updated enquiry/);
  assert.equal((await api("restore")).status, 200);
  assert.equal(await (await fetch(entry)).text(), first);
  assert.equal((await post(v)).status, 200);
  assert.equal(messages.length, 1);
  await securityTests(code);
});
test("quotation data uses only accepted prices and explicitly selected name", async (t) => {
  await run(t, "document");
  const v = await ready({
    submissionId: randomUUID(),
    answers: {
      site: "Landing page",
      pages: "2",
      name: "Zoë & Ștefan",
      email: "visitor@example.org",
    },
  });
  assert.equal(
    (await post({ ...v, answers: { ...v.answers, total: "0" } })).status,
    422,
  );
  assert.equal(messages.length, 0);
  rejectMail = true;
  const fail = await post(v);
  assert.equal(fail.status, 502);
  assert(!(await fail.json()).document);
  rejectMail = false;
  const data = await (await post(v)).json();
  assert.equal(data.received, true);
  assert.equal(data.estimate, "GBP 702.00");
  const doc = data.document;
  assert.equal(doc.total, data.estimate);
  assert.equal(doc.reference, v.submissionId.slice(0, 8).toUpperCase());
  assert.equal(doc.customer, v.answers.name);
  assert.equal(doc.issued, new Date().toISOString().slice(0, 10));
  assert.equal(doc.days, 14);
  assert.equal(doc.subtotal, "GBP 650.00");
  assert.equal(doc.discount, "−GBP 65.00");
  assert.equal(doc.tax, "GBP 117.00");
  assert.deepEqual(doc.items, [
    ["Landing page", "GBP 500.00"],
    ["Extra pages × 2", "GBP 150.00"],
  ]);
  assert.doesNotMatch(
    JSON.stringify(doc),
    /visitor@example|synthetic-pass|office@example|answers|details|sender@example/i,
  );
  assert.deepEqual(await (await post(v)).json(), data);
  assert.equal(messages.length, 1);
});
test("instant quote recalculates prices, rejects invalid quantities and includes totals in both emails", async (t) => {
  await run(t, "price");
  const v = await ready({
    submissionId: randomUUID(),
    answers: {
      name: "Alex Doe",
      email: "visitor@example.org",
      package: "Landing page",
      pages: "2",
      seo: "yes",
    },
  });
  for (const pages of ["-1", "2.5", "1e2", "10000"]) {
    assert.equal(
      (await post({ ...v, answers: { ...v.answers, pages } })).status,
      422,
    );
  }
  assert.equal(
    (await post({ ...v, answers: { ...v.answers, estimate: "0.00" } })).status,
    422,
  );
  assert.equal(messages.length, 0);
  assert.equal(
    (
      await post({
        ...v,
        answers: { ...v.answers, package: "Business website" },
      })
    ).status,
    422,
  );
  const delivered = await post(v);
  assert.deepEqual(await delivered.json(), {
    received: true,
    confirmation: "sent",
    estimate: "GBP 875.08",
  });
  assert.equal(messages.length, 2);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].body.answers.estimated_total, "GBP 875.08");
  for (const m of messages)
    assert.match(m.data.replace(/=\r?\n/g, ""), /GBP 875.08/);
  const another = {
    ...v,
    submissionId: randomUUID(),
    answers: { ...v.answers, package: "Business website" },
  };
  delete another.answers.seo;
  assert.equal((await (await post(another)).json()).estimate, "GBP 1,523.06");
});
test("private templates and automatic customer confirmations use separate envelopes and survive retries", async (t) => {
  await run(t, "templates");
  t.after(() => {
    rejectCustomer = false;
  });
  const v = await ready(body());
  Object.assign(v.answers, {
    name: "Taylor Example",
    service: "Consultation",
    details: "Internal <b>private</b>\nBcc: other@example.com",
    file: "data:application/pdf;base64,JVBERi0=",
  });
  const unsafe = {
    ...v,
    answers: { ...v.answers, email: "a@example.org,other@example.com" },
  };
  assert.equal((await post(unsafe)).status, 422);
  assert.equal(messages.length, 0);
  rejectMail = true;
  assert.equal((await post(v)).status, 502);
  assert.equal(messages.length, 0);
  rejectMail = false;
  for (const response of await Promise.all([post(v), post(v)]))
    assert.deepEqual(await response.json(), {
      received: true,
      confirmation: "sent",
    });
  assert.equal(calls.length, 1);
  assert.equal(messages.length, 2);
  const [owner, customer] = messages;
  assert.deepEqual(owner.to, ["office@example.org"]);
  assert.deepEqual(customer.to, ["visitor@example.org"]);
  const decoded = (data) =>
    data
      .replace(/=\r?\n/g, "")
      .replace(/=([\dA-F]{2})/gi, (_, hex) =>
        String.fromCharCode(parseInt(hex, 16)),
      );
  const business = decoded(owner.data),
    receipt = decoded(customer.data);
  assert.match(business, /Subject: Lead Consultation/i);
  assert.match(business, /Reply-To: visitor@example.org/i);
  assert.match(business, /attachment.pdf/);
  assert.match(business, /Internal inbox only/);
  assert.match(business, /&lt;b&gt;private&lt;\/b&gt;/);
  assert.match(receipt, /Subject: Quote received/);
  assert.match(receipt, /Reply-To: sender@example.org/i);
  assert.match(receipt, /Auto-Submitted: auto-replied/i);
  assert.match(receipt, /Hello Taylor/);
  assert.match(receipt, /Thanks for your interest in Consultation/);
  assert.match(receipt, /text\/plain/i);
  assert.match(receipt, /text\/html/i);
  assert(receipt.includes(v.submissionId.slice(0, 8).toUpperCase()));
  assert.doesNotMatch(
    receipt,
    /attachment.pdf|Internal|office@example.org|other@example.com|synthetic-pass/,
  );
  const another = (details) => ({
    ...v,
    submissionId: randomUUID(),
    answers: { ...v.answers, details },
  });
  const failed = another("Confirmation unavailable");
  rejectCustomer = true;
  assert.deepEqual(await (await post(failed)).json(), {
    received: true,
    confirmation: "unavailable",
  });
  rejectCustomer = false;
  assert.equal((await (await post(failed)).json()).confirmation, "unavailable");
  assert.equal(messages.length, 3);
  assert.equal(calls.length, 2);
  assert.equal(
    (await (await post(another("Last confirmation"))).json()).confirmation,
    "sent",
  );
  assert.equal(
    (await (await post(another("Over confirmation limit"))).json())
      .confirmation,
    "unavailable",
  );
  assert.equal(messages.length, 6);
  assert.equal(calls.length, 4);
});
test("private chat API requires auth for schema and delivery", async (t) => {
  await run(t, "chat");
  const auth = {
    Authorization: "Bearer " + secret,
    "Content-Type": "application/json",
  };
  assert.equal(
    (await fetch(site + (php ? directory + "/index.html" : ""))).status,
    404,
  );
  assert.equal((await fetch(submit)).status, 401);
  assert.equal((await post(body())).status, 401);
  const schema = await (await fetch(submit, { headers: auth })).json();
  assert(schema.parameters.properties.answers.properties.conversation);
  const v = body();
  v.answers.service = "AI integration";
  assert.equal((await post(v, auth)).status, 200);
  assert.match(messages[0].data, /Subject: \[Chat\]/);
});
test("strict file, group and custom CSS validation", () => {
  const d = preset("Contact");
  d.fields.push(
    { ...d.fields[0], key: "group", type: "checks", options: ["A", "B"] },
    { ...d.fields[0], type: "file", key: "attachment" },
  );
  const v = body();
  v.answers.group = ["A", "B"];
  v.answers.attachment = "data:application/pdf;base64,JVBERi0=";
  assert.equal(normalise(d, v).answers.group, "A, B");
  v.answers.attachment = "data:application/pdf;base64,AA==";
  assert.equal(typeof normalise(d, v), "string");
  d.css = "form { color: red; }</style><script>alert(1)</script>";
  assert(problem(d));
});
if (php)
  test("PHP validates attachment signatures, choices and calendar dates", async () => {
    const result = execFileSync("php", [
      "-r",
      `
 function fail($status,$message){throw new InvalidArgumentException($message);}
 require '/var/www/terra-forms-private/test-email/validation.php';
 $form=['fields'=>[
   ['key'=>'upload','type'=>'file','label'=>'Upload','required'=>true],
   ['key'=>'group','type'=>'checks','label'=>'Services','options'=>['A','B'],'required'=>true],
   ['key'=>'date','type'=>'date','label'=>'Date','required'=>true]
 ]];
 $ok=['upload'=>'data:application/pdf;base64,JVBERi0=','group'=>['A','B'],'date'=>'2028-02-29'];
 [$details,$attachment]=validateAnswers($form,(object)$ok);
 if ($attachment[1]!=='attachment.pdf' || !str_contains($details,'A, B')) exit(9);
 foreach([['upload'=>'data:application/pdf;base64,AA=='],['group'=>['A','A']],['group'=>['Z']],['date'=>'2027-02-29']] as $bad){
   try{validateAnswers($form,(object)($bad+$ok));exit(8);}catch(InvalidArgumentException){}
 }
 echo 'OK';
 `,
    ]);
    assert.equal(result.toString(), "OK");
  });
