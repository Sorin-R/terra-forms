import { z } from "zod";
import { schema } from "./engine.ts";
import type { Project } from "./export.ts";
import { paymentKeys, checkoutFiles } from "./paymentFiles.ts";
import payments from "../runtime/php/payments.php?raw";
import submit from "../runtime/php/submit.php?raw";
import maintenance from "../runtime/php/maintenance.php?raw";
import landing from "../runtime/php/index.php?raw";
import setup from "../runtime/php/setup.php?raw";
import wizard from "../runtime/php/wizard.php?raw";
import spam from "../runtime/php/spam.php?raw";
import { rules } from "./model.ts";
import view from "../runtime/php/view.php?raw";
import access from "../runtime/php/access.php?raw";
import manager from "../runtime/php/manager.php?raw";
import handler from "../runtime/php/handler.php?raw";
import validation from "../runtime/php/validation.php?raw";
import delivery from "../runtime/php/delivery.php?raw";
import templates from "../runtime/php/templates.php?raw";
import mailer from "../runtime/php/phpmailer/PHPMailer.php?raw";
import smtp from "../runtime/php/phpmailer/SMTP.php?raw";
import exception from "../runtime/php/phpmailer/Exception.php?raw";
import license from "../runtime/php/phpmailer/LICENSE?raw";

export const folder = (p: Project) => p.folder ?? "terra-form";
export function phpSettings(p: Project) {
  const d = p.form;
  const values: Record<string, string> = {};
  for (const key of paymentKeys(d)) values[key] = "";
  if (d.access === "web")
    values.SITE_ORIGIN = p.host || "https://forms.example.com";
  else values.TERRA_FORM_KEY = "";
  if (d.access === "web") {
    values.SPAM_LIMIT = String(rules(d).limit);
    values.SPAM_DELAY = String(rules(d).delay);
  }
  if (d.access === "web" && rules(d).turnstile)
    Object.assign(values, { TURNSTILE_SITE_KEY: "", TURNSTILE_SECRET: "" });
  if (d.delivery === "email" || d.delivery === "both") {
    Object.assign(values, {
      SMTP_HOST: "smtp.hostinger.com",
      SMTP_PORT: "465",
      SMTP_USER: "",
      SMTP_PASS: "",
      SMTP_FROM: "",
      MAIL_TO: "",
    });
  }
  if (d.delivery === "desk" || d.delivery === "both")
    Object.assign(values, { DESK_URL: "", DESK_KEY: "" });
  if (d.delivery === "custom")
    Object.assign(values, { CUSTOM_URL: "", CUSTOM_KEY: "" });
  return [
    "<?php",
    "// Copy to config.php outside public_html. Keep the quotes around values.",
    "return [",
    ...Object.entries(values).map(
      ([k, v]) => "    '" + k + "' => '" + v + "',",
    ),
    "];",
    "",
  ].join("\n");
}

export function phpFiles(p: Project, html: string, client: string) {
  const d = p.form,
    web = d.access === "web",
    name = folder(p);
  const privateDir = "terra-forms-private/" + name;
  const publicDir = "public_html/" + name;
  const url = (p.host || "https://forms.example.com") + "/" + name + "/";
  const email = d.delivery === "email" || d.delivery === "both";
  const files: Record<string, string> = {
    ...checkoutFiles(d, publicDir, url, true),
    ...(d.payment ? { [privateDir + "/payments.php"]: payments } : {}),
    [publicDir + "/submit.php"]: submit,
    [publicDir + "/setup.php"]: setup,
    [publicDir + "/maintain.php"]: setup.replaceAll(
      "wizard.php",
      "maintenance.php",
    ),
    [privateDir + "/maintenance.php"]: maintenance,
    [privateDir + "/wizard.php"]: wizard,
    [privateDir + "/view.php"]: view,
    [privateDir + "/handler.php"]: handler,
    [privateDir + "/access.php"]: access,
    [privateDir + "/manager.php"]: manager,
    [privateDir + "/spam.php"]: spam,
    [privateDir + "/delivery.php"]: delivery,
    [privateDir + "/templates.php"]: templates,
    [privateDir + "/validation.php"]: validation,
    [privateDir + "/config.example.php"]: phpSettings(p),
    [privateDir + "/form.json"]: JSON.stringify(d, null, 2),
    [privateDir + "/.htaccess"]: "Require all denied\n",
    [privateDir + "/.gitignore"]:
      "config.php\n*.enc*\nstorage.*\nlinks.json*\nactivity.json*\nstate/\nsetup.*\nversions.json*\nmaintenance.*lock\n",
    ".gitignore": "INSTALL-CODE.txt\n",
    "project.json": JSON.stringify(p, null, 2),
  };
  if (web) {
    files[privateDir + "/page.html"] = html;
    files[publicDir + "/index.php"] = landing;
    files[publicDir + "/form.js"] = client;
  } else {
    files[publicDir + "/.htaccess"] =
      '<IfModule mod_setenvif.c>\n  SetEnvIf Authorization "(.+)" HTTP_AUTHORIZATION=$1\n</IfModule>\n';
    files[privateDir + "/schema.json"] = JSON.stringify(
      {
        name: d.title,
        parameters: z.toJSONSchema(schema(d), { unrepresentable: "any" }),
      },
      null,
      2,
    );
  }
  if (email) {
    for (const [file, source] of Object.entries({
      "PHPMailer.php": mailer,
      "SMTP.php": smtp,
      "Exception.php": exception,
      LICENSE: license,
    })) {
      files[privateDir + "/phpmailer/" + file] = source;
    }
  }
  files["README.md"] = [
    "# Terra Forms for PHP shared hosting",
    ...(d.payment
      ? [
          "Follow PAYMENTS.md before setup to register webhooks and configure checkout.",
        ]
      : []),
    "This release supports customer PDF quotations. Use Fields → Instant quote to configure downloads. Check prices, contact details, terms and the optional name field before launching. After a successful submission the visitor can download the estimate on the page. No PDF attachment or archive is created. Update files that enable PDF downloads require a PDF-capable installation.",
    "",
    "Use PHP 8.2 or later with OpenSSL and mbstring. HTTPS forwarding also needs cURL. No Node.js, Composer, rewrite rules or database setup is required.",
    "",
    "Keep MAINTENANCE-CODE.txt private on your computer. After setup, open " +
      url +
      "maintain.php within seven days with that separate one-use code to set up the administrator. See MANAGER.md. Sign in to back up project.json, test SMTP login, apply a JSON update from the same project or restore the previous version. Leave the private configuration and state in place.",
    "## Install using Hostinger File Manager",
    "1. Extract the ZIP on your computer. Use the file manager for your domain with access to the directory containing public_html. Keep README.md, install.txt and project.json on your computer.",
    "2. Upload " +
      privateDir +
      " BESIDE public_html, keeping the full folder structure. PHP must be able to read it and create a private state directory there. If your host prevents access outside the web root, ask them for a private PHP-readable location before proceeding.",
    "3. Keep the ZIP and INSTALL-CODE.txt private on your device. Upload only public_html/" +
      name +
      " into your existing public_html. Never overwrite another form or your website index.",
    "4. Open " +
      url +
      "setup.php on your HTTPS site within 7 days. Use your actual domain in place of forms.example.com. Paste the code, check the settings and finish. SMTP testing signs in without sending mail. API settings get a format check only.",
    "5. The wizard writes config.php in the private folder and locks. Remove setup.php. Test before embedding. Use install.txt for your website or agent.",
    ...(web
      ? [
          "Confirm the per-IP limit and minimum time during setup. Keep form.js and submit.php from the same download. When behind a trusted proxy that overwrites X-Real-IP you can add TRUSTED_PROXY to private config.php with the exact proxy IP. Otherwise clients sharing a proxy also share the limit.",
          ...(rules(d).turnstile
            ? [
                "Enable PHP cURL. Enter the Cloudflare Turnstile site and secret keys in setup. Add all form and existing-script hostnames to your widget. Allow https://challenges.cloudflare.com in script-src and frame-src. The installer checks key format only. Test the live widget before launch.",
              ]
            : []),
        ]
      : []),
    "",
    "For expired codes, download again and install in a fresh folder. For manual setup remove setup.php and setup.json, copy config.example.php to config.php in the private folder, fill in the values and restrict permissions to 0600. Keep this file private. Use it to change settings later.",
    "",
    "## Private settings",
    ...(web
      ? [
          "SITE_ORIGIN is the exact origin hosting these files, e.g. https://www.example.com without the folder or trailing slash. Open " +
            url +
            " to test the form. For an existing website use the mapped script after its form, remove old submit handlers and set the existing origin in Delivery before export.",
        ]
      : [
          "Set TERRA_FORM_KEY to a fresh random string of 32–256 letters, digits, dashes or underscores. Keep this incoming key only on the two servers. GET " +
            url +
            "submit.php returns the schema. POST to the same URL with submissionId and answers. Pass Authorization with Bearer and the private key for both. If your host strips this header, ask it to pass Authorization to PHP.",
        ]),
    ...(email
      ? [
          "For Hostinger Email, use smtp.hostinger.com with port 465 (implicit TLS) or 587 (STARTTLS). Enter the full mailbox address as SMTP_USER and its password as SMTP_PASS. Use the authorised sender in SMTP_FROM and one fixed inbox in MAIL_TO. The visitor’s email field supplies Reply-To. Change the host and credentials for other providers. PHPMailer 7.5.0 and its licence are included.",
          d.emails?.enabled
            ? "Automatic customer confirmations are ON. The " +
              d.emails.recipient +
              " field supplies the business Reply-To and confirmation recipient. An empty or hidden field skips confirmation. Replies to confirmations go to SMTP_FROM. Three attempts per recipient per ten minutes. A failed confirmation does not undo the original enquiry."
            : "Automatic customer confirmations are off.",
        ]
      : []),
    ...(d.delivery === "desk" || d.delivery === "both"
      ? [
          "Set DESK_URL to the HTTPS address of your matching private Desk " +
            (d.access === "chat" ? "chat" : "agent") +
            " form and DESK_KEY to its key. Use identical field keys, types and choices and select Terra Desk only at the receiver to avoid extra email.",
        ]
      : []),
    ...(d.delivery === "custom"
      ? [
          "Set CUSTOM_URL to an HTTPS endpoint accepting submissionId and answers as JSON. CUSTOM_KEY is an optional bearer token. Deduplicate by submissionId and return a 2xx response.",
        ]
      : []),
    "",
    "## Operation",
    "One form per folder. Preserve config.php and state when updating. Reuse a submission ID only for the same answers. Private retry records contain IDs, digests and delivery flags, expire after one hour and are pruned on later traffic. There is no permanent queue. Check uncertain SMTP outcomes before resending.",
    "Enable file fields only when appropriate. Uploads are limited to one 1 MiB PDF, JPEG or PNG and are not scanned for malware. Import project.json into the generator to edit the form.",
  ].join("\n");
  return files;
}
