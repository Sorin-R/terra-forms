import { zipSync, strToU8 } from "fflate";
import { design, layout, problem, type Design } from "./model.ts";
import { render, flowInfo } from "./engine.ts";
import { hasFlow } from "./model.ts";
import pdfSource from "./pdf.mjs?raw";
import flowSource from "./flow.mjs?raw";
import access from "../runtime/access.mjs?raw";
import login from "../runtime/login.js?raw";
import qr from "../node_modules/qrcode-generator/dist/qrcode.js?raw";
import guide from "../runtime/guide.md?raw";
import licenseText from "../LICENSE?raw";
import maintenance from "../runtime/maintenance.mjs?raw";
import manager from "../runtime/manager.mjs?raw";
import hub from "../runtime/hub.js?raw";
import embed from "../runtime/embed.js?raw";
import fit from "../runtime/fit.js?raw";
import panel from "../runtime/maintain.html?raw";
import { paymentKeys, checkoutFiles } from "./paymentFiles.ts";
import payments from "../runtime/payments.mjs?raw";
import server from "../runtime/server.mjs?raw";
import delivery from "../runtime/delivery.mjs?raw";
import clientSource from "../runtime/form.js?raw";
import spam from "../runtime/spam.mjs?raw";
import { rules } from "./model.ts";
import model from "./model.ts?raw";
import engine from "./engine.ts?raw";
import templates from "./templates.ts?raw";
import colour from "./colour.ts?raw";
import { snippet } from "./snippets.ts";
import { z } from "zod";
import { colourKeys, parseColour, palette } from "./colour.ts";
import { folder, phpFiles } from "./php.ts";

export const modes = {
  email: "Email only",
  desk: "Terra Desk only",
  both: "Terra Desk and email",
  custom: "Custom API",
};
export const sendsEmail = (d: Design) =>
  d.delivery === "email" || d.delivery === "both";
export const sendsDesk = (d: Design) =>
  d.delivery === "desk" || d.delivery === "both";
export const safeOrigin = (s: string) => {
  try {
    return /^https:\/\/[a-z0-9.-]+(:\d+)?$/.test(s) && new URL(s).origin === s;
  } catch {
    return false;
  }
};
export const folderName = z.string().regex(/^[a-z][a-z0-9-]{0,47}$/);
export const projectSchema = z.strictObject({
  format: z.literal("terra-forms-v1"),
  formId: z.uuid().optional(),
  backend: z.enum(["php", "node"]).optional(),
  folder: folderName.optional(),
  form: design,
  host: z
    .string()
    .max(250)
    .refine((v) => !v || safeOrigin(v)),
  selector: z.string().max(160),
  names: z.record(
    z.string().regex(/^[a-z][a-z0-9_]{0,39}$/),
    z.string().max(120),
  ),
});
export type Project = z.infer<typeof projectSchema>;
export const exampleHost = "https://forms.example.com";
export function validate(input: Project) {
  const colour = colourKeys.find((k) => !parseColour(input.form[k]));
  if (colour)
    return "Check the " + palette[colour].toLowerCase() + " colour in Style.";
  const result = projectSchema.safeParse(input);
  if (!result.success) {
    const issue = result.error.issues[0]!;
    const path = issue.path;
    if (path[1] === "payment")
      return "Check Payments under Delivery. Use up to six digits and two decimal places.";
    if (path[1] === "emails")
      return (
        "Check the " +
        String(path[2] || "email") +
        " " +
        String(path[3] || "settings") +
        " in Delivery → Email templates."
      );
    if (path[1] === "quote" && path[2] === "pdf")
      return "Check your PDF details in Fields → Instant quote.";
    if (path[1] === "quote")
      return "Check Instant quote. Use prices below 1,000,000 and percentages from 0 to 100, with up to two decimals.";
    if (path[0] === "folder")
      return "Use a folder name starting with a lowercase letter. Use up to 48 lowercase letters, numbers or hyphens.";
    if (path[0] === "host")
      return "Use a full HTTPS origin without a path or trailing slash in Install.";
    if (path[1] === "origin")
      return "Enter the existing site’s origin without a path or trailing slash.";
    if (path[1] === "firstStep" || path[3] === "step")
      return "Enter a step name in Fields → Steps & logic.";
    if (path[1] === "fields") {
      if (!input.form.fields.length)
        return "Add your first field to see the preview.";
      if (input.form.fields.length > 60) return "Use up to 60 fields.";
      const label =
        input.form.fields[Number(path[2])]?.label ||
        "Field " + (Number(path[2]) + 1);
      return (
        label +
        " · " +
        (path[3] === "key"
          ? "Use a key starting with a lowercase letter, then lowercase letters, numbers or underscores (up to 40)."
          : "Check " + String(path[3] || "this field") + ".")
      );
    }
    return "Check " + String(path[1] || path[0]) + " before exporting.";
  }
  return problem(result.data.form);
}
const attr = (v: string) =>
  v
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
export function binding(p: Project, existing = false) {
  const php = p.backend === "php";
  const path = php ? (existing ? "/" + folder(p) + "/" : "./") : "/";
  const entries = p.form.fields
    .filter((f) => !layout(f.type))
    .map((f) => [f.key, existing ? p.names[f.key] || f.key : f.key, f.type]);
  return (
    '<script src="' +
    (existing ? p.host || exampleHost : "") +
    path +
    'form.js" data-endpoint="' +
    (php ? "submit.php" : "/submit") +
    '" data-selector="' +
    attr(existing ? p.selector : "form") +
    (existing ? "" : '" data-terra-hosted="yes') +
    (hasFlow(p.form)
      ? '" data-flow="' +
        attr(JSON.stringify(flowInfo(p.form, existing ? p.names : {})))
      : "") +
    (p.form.payment ? '" data-provider="' + p.form.payment.provider : "") +
    '" data-fields="' +
    attr(JSON.stringify(entries)) +
    '" data-success="' +
    attr(p.form.success) +
    '" defer></script>'
  );
}
export function installCode(p: Project, lang: string) {
  if (lang === "Use my existing form") return binding(p, true);
  const web = p.form.access === "web";
  const url =
    (p.host || exampleHost) +
    (p.backend === "php"
      ? "/" + folder(p) + "/" + (web ? "" : "submit.php")
      : web
        ? "/"
        : "/submit");
  return snippet(p.form, url, lang);
}
export function settings(p: Project) {
  const d = p.form;
  return [
    "# Only on the website server. Use the origin serving this package.",
    "SITE_ORIGIN=" + (p.host || exampleHost),
    "PORT=3000",
    "BIND=127.0.0.1",
    "# Optional exact HTTPS origin of your private Terra Forms Manager",
    "MANAGER_ORIGIN=",
    ...paymentKeys(d).map((k) => k + "="),
    ...(d.access === "web"
      ? [
          "# Optional exact IP of a proxy that overwrites X-Real-IP",
          "TRUSTED_PROXY=",
        ]
      : []),
    ...(d.access === "web" && rules(d).turnstile
      ? ["TURNSTILE_SITE_KEY=", "TURNSTILE_SECRET="]
      : []),
    ...(sendsEmail(d)
      ? [
          "",
          "# Email provider settings. Port 465 uses TLS. 587 uses STARTTLS.",
          "SMTP_HOST=",
          "SMTP_PORT=587",
          "SMTP_USER=",
          'SMTP_PASS=""',
          "SMTP_FROM=",
          "MAIL_TO=",
        ]
      : []),
    ...(sendsDesk(d)
      ? [
          "",
          "# Your published private Terra Desk form",
          "DESK_URL=",
          "DESK_KEY=",
        ]
      : []),
    ...(d.delivery === "custom"
      ? [
          "",
          "# JSON receiver. Optional bearer token",
          "CUSTOM_URL=",
          "CUSTOM_KEY=",
        ]
      : []),
    ...(d.access !== "web"
      ? [
          "",
          "# Incoming private API. Use a fresh random secret.",
          "TERRA_FORM_KEY=",
        ]
      : []),
    "",
  ].join("\n");
}
export function buildFiles(input: Project) {
  const p = projectSchema.parse(input);
  const d = p.form;
  if (d.access === "web") d.security = rules(d);
  const client = clientSource.replace("/* FORM_FLOW */", () =>
    (flowSource + "\n" + pdfSource).replace(/^export function /gm, "function "),
  );
  const issue = problem(d);
  if (issue) throw Error(issue);
  const web = d.access === "web";
  if (p.backend === "php")
    return phpFiles(p, web ? render(d, binding(p)) : "", client);
  const instructions = [
    "# Terra Forms installation",
    ...(d.payment
      ? [
          "Follow PAYMENTS.md before setup to register webhooks and configure checkout.",
        ]
      : []),
    "This release supports customer PDF quotations. Use Fields → Instant quote to configure downloads. Check prices, contact details, terms and the optional name field before launching. After a successful submission the visitor can download the estimate on the page. No PDF attachment or archive is created. Update files that enable PDF downloads require a PDF-capable installation.",
    "",
    "Run this package at the root of a dedicated HTTPS origin on your own Node.js 24 server. Keep the package outside public_html and other public document roots. Serve through server.mjs only. No Terra Forms service is needed.",
    "",
    "Store MAINTENANCE-CODE.txt separately and remove it before deploying. Open /maintain over HTTPS on SITE_ORIGIN within seven days to create the administrator. Keep manager/ private and persistent. See MANAGER.md for configuration backups, diagnostics, updates and rollback. Give the service write access to the private versions directory. Use a single instance.",
    "1. Run npm install --omit=dev in this folder.",
    "2. Put the variables listed in .env.example in your hosting control panel or copy that file to .env on the server with owner-only permissions. Never put secrets in a form, repository, project JSON or public folder.",
    "3. Set SITE_ORIGIN to the HTTPS address serving the package without a trailing slash. Match the port to the hosting environment. For local testing use http://127.0.0.1:3000.",
    ...(sendsEmail(d)
      ? [
          "Set SMTP_HOST, SMTP_PORT, SMTP_USER and SMTP_PASS from your provider. Use an app password where available. Quote values containing spaces or # in .env. Use an authorised sender in SMTP_FROM and one fixed recipient in MAIL_TO. The submitted email field supplies Reply-To.",
          d.emails?.enabled
            ? "Automatic customer confirmations are ON. The " +
              d.emails.recipient +
              " field supplies the business Reply-To and confirmation recipient. An empty or hidden field skips confirmation. Replies to confirmations go to SMTP_FROM. Three attempts per recipient per ten minutes, per process. A failed confirmation does not undo the original enquiry."
            : "Automatic customer confirmations are off.",
        ]
      : []),
    ...(sendsDesk(d)
      ? [
          "In your own Terra Desk publish a matching private " +
            (d.access === "chat" ? "website chat" : "agent") +
            " form with the same keys, types and choices. Select Terra Desk only there to avoid extra email. Enter its /f/... address in DESK_URL and private key in DESK_KEY on this server.",
        ]
      : []),
    ...(d.delivery === "custom"
      ? [
          "Set CUSTOM_URL to an HTTPS endpoint accepting JSON with submissionId and answers. Set CUSTOM_KEY for bearer authentication if needed. The receiver must deduplicate by submissionId and return a 2xx status.",
        ]
      : []),
    ...(!web
      ? [
          "Generate a fresh random TERRA_FORM_KEY on your server (e.g. openssl rand -hex 32). Share only with your trusted agent server. It is separate from any destination key.",
        ]
      : []),
    "4. Run npm start as an unprivileged user and proxy HTTPS to the configured port. Add rate limits at your reverse proxy. Restart after changing environment settings.",
    ...(web
      ? [
          "Spam protection is applied by server.mjs. If using a reverse proxy, set TRUSTED_PROXY to its exact socket IP only if it overwrites X-Real-IP with the visitor address. Otherwise visitors behind it share the same submission limit. One process holds the timers and counters. Use the included form.js with this handler.",
          ...(rules(d).turnstile
            ? [
                "Set TURNSTILE_SITE_KEY and TURNSTILE_SECRET on your server. In Cloudflare allow the form hostname and any website using the existing-form script. Allow https://challenges.cloudflare.com in the site's script-src and frame-src. Check a real submission before going live.",
              ]
            : []),
        ]
      : []),
    web
      ? "5. Open / and send a synthetic test before embedding. For an existing form set its exact origin in Delivery, match names in Install, remove previous submit handlers and include the generated script after your form."
      : "5. Use GET /submit for the JSON schema and POST /submit for confirmed answers. Both require Authorization with Bearer and the private TERRA_FORM_KEY. Reuse the same submissionId for retries.",
    "",
    "Only public assets are browser files. install.txt is an example for your chosen platform. Replace forms.example.com if used. Import project.json into Terra Forms to edit the design.",
    "The handler keeps submission digests in memory for one hour per process. A restart, multiple replicas or an uncertain SMTP result can cause duplicates. Check delivery before retrying. See MANAGER.md for recent submission history and optional private answer storage. Limit uploads to trusted users or add malware scanning before enabling them.",
  ].join("\n");
  return {
    "package.json": JSON.stringify(
      {
        name: "my-terra-form",
        private: true,
        type: "module",
        engines: { node: "24.x" },
        scripts: { start: "node --env-file-if-exists=.env server.mjs" },
        dependencies: {
          zod: "4.6.7",
          "colorjs.io": "0.7.1",
          nodemailer: "10.6.7",
        },
      },
      null,
      2,
    ),
    ...checkoutFiles(d, "public", (p.host || exampleHost) + "/", false),
    "payments.mjs": payments,
    "server.mjs": server,
    "maintenance.mjs": maintenance,
    "access.mjs": access,
    "manager.mjs": manager,
    "spam.mjs": spam,
    "delivery.mjs": delivery,
    "model.ts": model,
    "colour.ts": colour,
    "engine.ts": engine,
    "templates.ts": templates,
    "flow.mjs": flowSource,
    "form.json": JSON.stringify(d, null, 2),
    "project.json": JSON.stringify(p, null, 2),
    ".env.example": settings(p),
    ".gitignore": ".env\n.env.*\n!.env.example\npayments/\nnode_modules/\n",
    "README.md": instructions,
    ...(web
      ? { "public/index.html": render(d, binding(p)), "public/form.js": client }
      : {}),
  };
}
function payload(p: Project, files: Record<string, string>) {
  const dir =
    p.backend === "php" ? "terra-forms-private/" + folder(p) + "/" : "";
  const project = projectSchema.parse(p);
  project.form = JSON.parse(files[dir + "form.json"]!);
  return JSON.stringify({
    project,
    html: files[dir + (dir ? "page.html" : "public/index.html")] ?? "",
    schema:
      dir && files[dir + "schema.json"]
        ? JSON.parse(files[dir + "schema.json"]!)
        : null,
  });
}
const hex = (bytes: Uint8Array) =>
  Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
async function digestText(text: string) {
  return hex(
    new Uint8Array(await crypto.subtle.digest("SHA-256", strToU8(text))),
  );
}
export async function updateFile(p: Project) {
  if (!p.formId) throw Error("Missing project ID");
  const data = payload(p, buildFiles(p));
  return JSON.stringify({
    format: p.form.payment
      ? "terra-update-pay-v1"
      : p.form.quote?.pdf
        ? "terra-update-pdf-v1"
        : "terra-update-v1",
    payload: data,
    checksum: await digestText(data),
  });
}
export async function packageBytes(p: Project, lang: string) {
  const files: Record<string, string> = {
    ...buildFiles(p),
    "MANAGER.md": guide,
    "install.txt": installCode(projectSchema.parse(p), lang),
  };
  const dir =
    p.backend === "php" ? "terra-forms-private/" + folder(p) + "/" : "";
  const maintenanceCode = hex(crypto.getRandomValues(new Uint8Array(32)));
  files[dir + "maintenance.hash"] = JSON.stringify({
    hash: await digestText(maintenanceCode),
    expires: Math.floor(Date.now() / 1000) + 7 * 86400,
  });
  files[dir + "maintain.html"] = panel.replace("/* MANAGER */", () =>
    [qr, hub, embed.replace("'TF_FIT_SOURCE'", () => JSON.stringify(fit)), login].join("\n;\n"),
  );
  files[dir + "base.json"] = payload(p, files);
  files["MAINTENANCE-CODE.txt"] = maintenanceCode + "\n";
  files["LICENSE"] = licenseText;
  files["QR-CODE-LICENSE.txt"] = licenseText.replace("2026 Terra Connect Ltd", "2009 Kazuhiko Arase");
  files[".gitignore"] += "MAINTENANCE-CODE.txt\nversions/\nmanager/\n";
  if (p.backend === "php") {
    const code = hex(crypto.getRandomValues(new Uint8Array(32)));
    const digest = hex(
      new Uint8Array(await crypto.subtle.digest("SHA-256", strToU8(code))),
    );
    files["INSTALL-CODE.txt"] = code + "\n";
    files["terra-forms-private/" + folder(p) + "/setup.json"] = JSON.stringify({
      digest,
      expires: Math.floor(Date.now() / 1000) + 7 * 86400,
    });
  }
  return zipSync(
    Object.fromEntries(
      Object.entries(files).map(([name, value]) => [name, strToU8(value)]),
    ),
  );
}
export function download(
  title: string,
  content: string | Uint8Array,
  ext: "json" | "zip",
) {
  const url = URL.createObjectURL(
    new Blob(
      [typeof content === "string" ? content : new Uint8Array(content)],
      {
        type: "application/" + ext,
      },
    ),
  );
  const a = document.createElement("a");
  a.href = url;
  a.download =
    (title
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "") || "terra-form") +
    "." +
    ext;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}
