import React, { useState, useEffect, useRef } from "react";
import { createRoot } from "react-dom/client";
import {
  Layers,
  LayoutGrid,
  Calculator,
  Monitor,
  Smartphone,
  FileText,
  Code2,
  Plus,
  Settings2,
  Send,
  Palette,
  Download,
  Upload,
  ChevronRight,
  HardDrive,
  Check,
  FolderOpen,
  ShieldCheck,
  ArrowUpRight,
} from "lucide-react";
import "@fontsource-variable/inter/index.css";
import notices from "../THIRD-PARTY-NOTICES.txt?url";
import { preset, layout, type Design } from "./model.ts";
import { render } from "./engine.ts";
import { attachFlow } from "./flow.mjs";
import { Fields, Style, Code } from "./editor.tsx";
import { Security } from "./security.tsx";
import { MailEditor, mailPreview } from "./mail-editor.tsx";
import { Payments, PaymentSetup } from "./payments.tsx";
import type { Audience } from "./templates.ts";
import { browserLanguages, serverLanguages } from "./snippets.ts";
import {
  projectSchema,
  folderName,
  exampleHost,
  installCode,
  modes,
  validate,
  download,
  packageBytes,
  updateFile,
  settings,
  sendsDesk,
  sendsEmail,
  type Project,
} from "./export.ts";
import { Gallery } from "./gallery.tsx";
import "./style.css";
import { folder, phpSettings } from "./php.ts";

const storage = "terra.forms.local.v1";
const templates = [
  ["Contact", "Name, email and message", FileText],
  ["Quote request", "Service, budget and timeline", Send],
  ["Website chat", "Private API for a chat assistant", Code2],
  ["Instant quote", "Live prices and optional extras", Calculator],
  ["Blank", "Choose your own fields", Plus],
] as const;
import { Card, snapshot, type Draft } from "./library.tsx";
function drafts(): Draft[] {
  try {
    const list = JSON.parse(localStorage.getItem(storage) || "[]");
    return Array.isArray(list)
      ? list.filter(
          (x) =>
            typeof x?.id === "string" &&
            projectSchema.safeParse(x.project).success &&
            (!x.history ||
              (Array.isArray(x.history) &&
                x.history.every(
                  (v: Draft) => projectSchema.safeParse(v?.project).success,
                ))),
        )
      : [];
  } catch {
    return [];
  }
}
function Delivery({
  d,
  update,
  editMail,
}: {
  d: Design;
  update: (x: Partial<Design>) => void;
  editMail: () => void;
}) {
  return (
    <div className="stack">
      <h2>Delivery</h2>
      <div className="destinations" role="radiogroup" aria-label="Destination">
        {(Object.keys(modes) as Design["delivery"][]).map((key) => (
          <label key={key}>
            <input
              type="radio"
              name="destination"
              checked={d.delivery === key}
              aria-label={modes[key]}
              onChange={() =>
                update({
                  delivery: key,
                  ...((key === "custom" || key === "desk") && d.emails
                    ? { emails: { ...d.emails, enabled: false } }
                    : {}),
                })
              }
            />
            <span>
              {modes[key]}
              <small>
                {
                  {
                    email: "Send to your inbox using your email provider.",
                    desk: "Forward to your private Desk form.",
                    both: "Create a Desk enquiry and send an email via SMTP.",
                    custom: "Forward answers as JSON to an HTTPS endpoint.",
                  }[key]
                }
              </small>
            </span>
          </label>
        ))}
      </div>
      <Payments d={d} update={update} />
      {sendsEmail(d) && (
        <button className="mailLauncher" onClick={editMail}>
          <Send />
          <span>
            Email templates
            <small>
              Customer confirmation · {d.emails?.enabled ? "On" : "Off"}
            </small>
          </span>
          <ChevronRight />
        </button>
      )}
      <label>
        Submission method
        <select
          value={d.access}
          onChange={(e) =>
            update({ access: e.target.value as Design["access"] })
          }
        >
          <option value="web">Website form</option>
          <option value="agent">Private AI Agent API</option>
          <option value="chat">Private website chat API</option>
        </select>
      </label>
      {d.access === "web" ? (
        <label>
          Existing website origin · optional
          <input
            placeholder="https://www.example.com"
            value={d.origin}
            onChange={(e) => update({ origin: e.target.value })}
          />
          <small>
            Only needed for a form already on your site. Enter the exact website
            origin without a path or trailing slash.
          </small>
        </label>
      ) : (
        <p>
          Only your agent server can send requests with the private key you set
          on your host.
        </p>
      )}
      <div className="guide">
        <b>
          <ShieldCheck /> Where do credentials go?
        </b>
        <p>
          On your own server after export. The PHP setup wizard writes a private{" "}
          <code>config.php</code>. Use <code>.env</code> for Node.js. Keep both
          outside the public website folder.
        </p>
        {sendsEmail(d) && (
          <p>
            Set <code>SMTP_USER</code> and <code>SMTP_PASS</code> using your
            email provider’s details. Set <code>SMTP_FROM</code> to your
            authorised sender and <code>MAIL_TO</code> to the inbox receiving
            enquiries.
          </p>
        )}
        {sendsDesk(d) && (
          <p>
            Create a private {d.access === "chat" ? "chat" : "agent"} form with
            matching fields in Desk. Select Terra Desk only there to avoid
            duplicate notifications. Set its <code>DESK_URL</code> and{" "}
            <code>DESK_KEY</code> on your server.
          </p>
        )}
        {d.delivery === "custom" && (
          <p>
            Set <code>CUSTOM_URL</code> and an optional <code>CUSTOM_KEY</code>{" "}
            on the server.
          </p>
        )}
        {d.access !== "web" && (
          <p>
            Set a separate random <code>TERRA_FORM_KEY</code> for incoming
            requests.
          </p>
        )}
      </div>
      {sendsEmail(d) && d.emails?.enabled ? (
        <p>
          Customer confirmations and business replies use the{" "}
          <b>{d.emails.recipient}</b> field. If it’s empty, no confirmation is
          sent.
        </p>
      ) : d.fields.some((f) => f.key === "email" && f.type === "email") ? (
        <p>
          The visitor’s <b>email</b> field supplies the reply address.
        </p>
      ) : (
        <p className="warning">
          Add an Email field with the key email for customer replies.
        </p>
      )}
    </div>
  );
}
function InstallationLink() {
  return (
    <div className="installHelp">
      <a href="https://terraconnect.co.uk/terra-forms-installation/" target="_blank" rel="noopener noreferrer">
        Request professional installation <ArrowUpRight aria-hidden="true" />
      </a>
      <span>Terra Connect · Quote on request</span>
    </div>
  );
}

function Install({
  p,
  change,
  issue,
  selected,
  select,
}: {
  p: Project;
  change: (v: Partial<Project>) => void;
  issue?: string | undefined;
  selected: string;
  select: (v: string) => void;
}) {
  const d = p.form,
    web = d.access === "web";
  const php = p.backend === "php";
  const langs = web
    ? [...browserLanguages, "Use my existing form"]
    : serverLanguages;
  const lang = langs.includes(selected) ? selected : langs[0]!;
  const existing = lang === "Use my existing form";
  const fields = d.fields.filter((f) => !layout(f.type));
  const [error, setError] = useState("");
  let warning = issue;
  if (existing && !warning) {
    if (fields.some((f) => (p.names[f.key] || f.key) === "website_check"))
      warning = "The name website_check is reserved for spam protection.";
    if (!d.origin) warning = "Add the existing website origin in Delivery.";
    else if (!p.selector.trim()) warning = "Enter your form selector.";
    else {
      try {
        document.createDocumentFragment().querySelector(p.selector);
      } catch {
        warning = "Check the form selector.";
      }
    }
  }
  return (
    <div className="stack">
      <h2>Install on your server</h2>
      <a href={"https://forms.terraconnect.co.uk/docs/#" + (php ? "download" : "node")} target="_blank" rel="noopener noreferrer">Step-by-step installation guide ↗</a>
      <InstallationLink />
      <p>{modes[d.delivery]}</p>
      <PaymentSetup p={p} />
      <label>
        Server platform
        <select
          aria-label="Server platform"
          value={p.backend ?? "node"}
          onChange={(e) =>
            change(
              e.target.value === "php"
                ? { backend: "php" }
                : {
                    backend: "node",
                    folder: folderName.safeParse(p.folder).success
                      ? p.folder!
                      : "terra-form",
                  },
            )
          }
        >
          <option value="php">PHP · Hostinger shared hosting</option>
          <option value="node">Node.js 24</option>
        </select>
      </label>
      {php ? (
        <label>
          Installation folder
          <input
            aria-label="Installation folder"
            value={folder(p)}
            maxLength={48}
            onChange={(e) => change({ folder: e.target.value })}
          />
          <small>
            Use a new folder per form. Requires PHP 8.2+ with OpenSSL and
            mbstring. Enable cURL for Desk or custom APIs.
          </small>
        </label>
      ) : (
        <p>Run the package on your own Node.js server.</p>
      )}
      <label>
        Form server origin · optional
        <input
          value={p.host}
          onChange={(e) => change({ host: e.target.value })}
          placeholder={exampleHost}
        />
        <small>
          {php
            ? "Enter your HTTPS domain without a folder or trailing slash."
            : "Use a dedicated HTTPS subdomain."}{" "}
          Leave empty to get a placeholder you can replace later.
        </small>
      </label>
      <label>
        Code format
        <select value={lang} onChange={(e) => select(e.target.value)}>
          {langs.map((l) => (
            <option key={l}>{l}</option>
          ))}
        </select>
      </label>
      {existing && (
        <>
          <label>
            CSS selector
            <input
              value={p.selector}
              onChange={(e) => change({ selector: e.target.value })}
            />
          </label>
          <p>
            Match each field to the name on your website. Keep option values
            identical. Remove old submit handlers before adding this script.
          </p>
          {fields.map((f) => (
            <label key={f.key}>
              {f.label}
              <input
                value={p.names[f.key] ?? f.key}
                placeholder={f.key}
                onChange={(e) =>
                  change({ names: { ...p.names, [f.key]: e.target.value } })
                }
              />
            </label>
          ))}
        </>
      )}
      {warning ? <div className="warning">{warning}</div> : null}
      <button
        className="primary"
        disabled={!!warning}
        onClick={async () => {
          try {
            download(
              d.title + (php ? "-php" : ""),
              await packageBytes(p, lang),
              "zip",
            );
            setError("");
          } catch {
            setError("Check the form settings and try again.");
          }
        }}
      >
        <Download />
        Download ZIP
      </button>
      <details className="guide">
        <summary>Terra Forms Manager · included</summary>
        {web && (
          <p>
            Open <b>Forms → Embed form</b> after setup.
            Preview the form on desktop and mobile, then copy a link or paste
            the embed code into your site. <a href="https://forms.terraconnect.co.uk/docs/#embed" target="_blank" rel="noreferrer">Embedding guide ↗</a>
          </p>
        )}
        <p>
          Manage multiple forms on your server with one private dashboard. After
          installation, open this address within seven days. Use the one-time
          code in MAINTENANCE-CODE.txt from the ZIP to create the administrator.
          Save the recovery codes privately. Two-factor authentication is
          optional in Security.
        </p>
        <pre>
          {(p.host || exampleHost) +
            (php ? "/" + folder(p) + "/maintain.php" : "/maintain")}
        </pre>
        <p>
          Bookmark your first dashboard. Click <b>Link form</b> there and enter
          each additional form’s address and five-minute pairing code from its
          Security panel. With Manager 3.6 on both forms, links stay active until
          disconnected or revoked. Use a separate folder per PHP form or a separate
          origin per Node.js app.
        </p>
        <p>
          Answer storage is off by default. See MANAGER.md for optional storage
          and connecting different origins.
        </p>
      </details>
      <details className="guide">
        <summary>Update an installed form</summary>
        {d.payment && (
          <p className="warning">
            Payment updates require a matching checkout installation. Use a new
            folder or origin to change the provider, mode, fixed price or
            currency.
          </p>
        )}
        {d.quote?.pdf && (
          <p className="warning">
            This update requires a form installed with PDF support. For older
            forms, install a fresh ZIP in a separate folder or origin and test
            it before switching.
          </p>
        )}
        <p>
          Open its project.json or saved draft. Keep the same platform, folder,
          access, delivery, origin and Turnstile settings.
        </p>
        <button
          disabled={!!warning}
          onClick={async () => {
            try {
              download(d.title + "-update", await updateFile(p), "json");
              setError("");
            } catch {
              setError("Check your form before generating an update.");
            }
          }}
        >
          <Download />
          Generate update
        </button>
        <p>
          On your site open{" "}
          <code>{php ? "/" + folder(p) + "/maintain.php" : "/maintain"}</code>{" "}
          and sign in as administrator. Earlier installations still use their
          original maintenance code. Back up the project, then upload and review
          your update. Existing website integrations may need the new embed
          code.
        </p>
        <small>
          For installations with a maintenance page. For older forms, install
          separately in a new folder and test before switching.
        </small>
      </details>
      {error && <p role="alert">{error}</p>}
      <details className="guide" open>
        <summary>Setup instructions</summary>
        <p>
          Keep project.json and MAINTENANCE-CODE.txt on your computer. Store the
          code privately and remove the text file before uploading. Use it once
          to set up your administrator account within seven days. Save the
          recovery codes and enable optional two-factor authentication in
          Security.
        </p>
        {sendsEmail(d) && d.emails?.enabled && (
          <p>
            Automatic confirmation emails are on. Check that{" "}
            <b>{d.emails.recipient}</b> is the customer’s email field before
            installing.
          </p>
        )}
        {php ? (
          <ol>
            <li>
              Extract locally. Keep <code>INSTALL-CODE.txt</code> on your
              computer. Upload <code>terra-forms-private/{folder(p)}</code>{" "}
              beside <code>public_html</code>.
            </li>
            <li>
              Upload the public <code>{folder(p)}</code> folder inside{" "}
              <code>public_html</code>. Use a new folder to protect existing
              forms.
            </li>
            <li>
              Open <code>/{folder(p)}/setup.php</code> on your HTTPS site within
              7 days. Paste the code,{" "}
              {sendsEmail(d) ? "test your SMTP login" : "check your settings"}{" "}
              and finish installation. The wizard then locks.
            </li>
          </ol>
        ) : (
          <ol>
            <li>
              Unzip outside the public web folder. Run{" "}
              <code>npm install --omit=dev</code>.
            </li>
            <li>
              On your server, copy <code>.env.example</code> to{" "}
              <code>.env</code> and fill in your settings. Keep secrets off the
              website.
            </li>
            <li>
              Run <code>npm start</code> behind HTTPS. See README.md for
              details.
            </li>
          </ol>
        )}
        <details>
          <summary>
            Preview {php ? "config.example.php" : ".env.example"}
          </summary>
          <pre>{php ? phpSettings(p) : settings(p)}</pre>
        </details>
      </details>
      {!warning && (
        <>
          <h2>{web ? "Website code" : "Agent code"}</h2>
          <p>
            {web
              ? "After installation, use this code or choose Embed form in Manager for step-by-step instructions."
              : "Run on your agent server only. Replace sample answers with confirmed customer data."}
          </p>
          <Code text={installCode(p, lang)} />
        </>
      )}
    </div>
  );
}
function Studio() {
  const [gallery, browse] = useState(false);
  const [mailTarget, editMail] = useState<Audience | null>(null);
  const [selected, select] = useState("");
  const [list, setList] = useState(drafts),
    [current, setCurrent] = useState<Draft>(),
    [dirty, mark] = useState(false);
  const [tab, show] = useState("Fields"),
    [phone, size] = useState(false),
    [error, warn] = useState(""),
    [message, notify] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const p = current?.project,
    d = p?.form;
  const issue = p ? validate(p) : undefined;
  const previous = useRef("");
  const inMail = tab === "Delivery" && mailTarget && d && sendsEmail(d);
  const html =
    inMail && mailTarget && d
      ? mailPreview(d, mailTarget)
      : p && !issue
        ? render(projectSchema.parse(p).form)
        : "";
  useEffect(() => {
    if (html && !inMail) previous.current = html;
  }, [html]);
  useEffect(() => {
    function before(e: BeforeUnloadEvent) {
      if (dirty) {
        e.preventDefault();
        e.returnValue = true;
      }
    }
    window.addEventListener("beforeunload", before);
    return () => window.removeEventListener("beforeunload", before);
  }, [dirty]);
  function clear() {
    warn("");
    notify("");
  }
  function open(next?: Draft, changed = false) {
    if (dirty && !confirm("Leave without saving these changes?")) return;
    clear();
    browse(false);
    previous.current = "";
    editMail(null);
    setCurrent(
      next && !next.project.formId
        ? { ...next, project: { ...next.project, formId: crypto.randomUUID() } }
        : next,
    );
    mark(changed);
    show("Fields");
    size(false);
    select("");
    window.scrollTo(0, 0);
  }
  function create(title: string, design?: Design) {
    open(
      {
        id: crypto.randomUUID(),
        project: {
          format: "terra-forms-v1",
          backend: "php",
          form: design ?? preset(title),
          host: "",
          selector: "#contact-form",
          names: {},
        },
      },
      true,
    );
  }
  function change(v: Partial<Project>) {
    if (!current) return;
    clear();
    mark(true);
    setCurrent({ ...current, project: { ...current.project, ...v } });
  }
  function update(v: Partial<Design>) {
    if (d) change({ form: { ...d, ...v } });
  }
  function save(next: Draft[], removed = false) {
    try {
      localStorage.setItem(storage, JSON.stringify(next));
      setList(next);
      mark(false);
      warn("");
      notify(removed ? "Draft deleted." : "Saved in this browser.");
    } catch {
      warn("Browser storage is unavailable. Export a JSON project instead.");
    }
  }
  async function load(file: File) {
    try {
      if (file.size > 3000000) throw Error();
      const project = projectSchema.parse(JSON.parse(await file.text()));
      if (validate(project)) throw Error();
      open({ id: crypto.randomUUID(), project }, true);
    } catch {
      warn("Choose a valid Terra Forms project JSON file under 3 MB.");
    }
  }
  return (
    <>
      <header>
        <button className="brand" onClick={() => open()}>
          <span className="logo">
            <Layers />
          </span>
          Terra Forms
        </button>
        <span className="local">
          <HardDrive /> Local workspace
        </span>
        <input
          ref={input}
          hidden
          aria-label="Project file"
          type="file"
          accept=".json"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) void load(f);
            e.target.value = "";
          }}
        />
        <button onClick={() => input.current?.click()}>
          <Upload /> Import JSON
        </button>
      </header>
      <main>
        {error && (
          <div role="alert" className="warning">
            {error}
          </div>
        )}
        {message && (
          <div role="status" className="notice">
            <Check />
            {message}
          </div>
        )}
        {gallery ? (
          <Gallery
            close={() => browse(false)}
            choose={(d) => create(d.title, structuredClone(d))}
          />
        ) : !current || !p || !d ? (
          <>
            <div className="intro">
              <div>
                <small>FORM GENERATOR</small>
                <h1>My forms</h1>
              </div>
              <button className="primary" onClick={() => create("Blank")}>
                <Plus />
                New form
              </button>
            </div>
            <div className="connection">
              <div className="logo">
                <Download />
              </div>
              <div>
                <strong>Free to build. Yours to host.</strong>
                <p>
                  Download the code and install it yourself, or ask Terra Connect to set it up.
                </p>
                <div className="resourceLinks">
                  <a href="https://forms.terraconnect.co.uk/docs/" target="_blank" rel="noopener noreferrer">Installation guide ↗</a>
                  <a href="https://github.com/Sorin-R/terra-forms" target="_blank" rel="noopener noreferrer"><Code2 aria-hidden="true" /> GitHub</a>
                  <a href={notices} target="_blank" rel="noopener noreferrer">Licences</a>
                </div>
              </div>
              <InstallationLink />
            </div>
            <div className="intro galleryHeading">
              <h2>Start from a template</h2>
              <button
                onClick={() => {
                  browse(true);
                  window.scrollTo(0, 0);
                }}
              >
                <LayoutGrid />
                Browse templates
              </button>
            </div>
            <section className="templates">
              {templates.map(([title, desc, Icon]) => (
                <button key={title} onClick={() => create(title)}>
                  <Icon />
                  <strong>{title}</strong>
                  <p>{desc}</p>
                </button>
              ))}
            </section>
            <div className="intro">
              <h2>Saved forms · {list.length}</h2>
              <small>THIS BROWSER</small>
            </div>
            {!list.length && (
              <div className="empty">
                <FolderOpen />
                <p>
                  Saved drafts will appear here. Import a JSON project to
                  continue on another device.
                </p>
              </div>
            )}
            <section className="library">
              {list.map((f) => (
                <Card
                  draft={f}
                  key={f.id}
                  open={open}
                  remove={() => {
                    if (confirm("Delete this local draft and its history?"))
                      save(
                        drafts().filter((x) => x.id !== f.id),
                        true,
                      );
                  }}
                />
              ))}
            </section>
          </>
        ) : (
          <>
            <div className="actions">
              <button onClick={() => open()}>← Forms</button>
              <strong>
                {d.title || "Untitled"}
                {dirty ? " · Edited" : ""}
              </strong>
              <button
                disabled={!!issue}
                onClick={() => save(snapshot(current, drafts()))}
              >
                Save draft
              </button>
              <button
                disabled={!!issue}
                onClick={() =>
                  download(
                    d.title,
                    JSON.stringify(projectSchema.parse(p), null, 2),
                    "json",
                  )
                }
              >
                <Download />
                Export JSON
              </button>
              <button className="primary" onClick={() => show("Install")}>
                <Code2 />
                Get code
              </button>
            </div>
            <section className="editor">
              <aside>
                <nav>
                  {["Fields", "Style", "Delivery", "Security", "Install"].map(
                    (t, i) => {
                      const Icon = [
                        Settings2,
                        Palette,
                        Send,
                        ShieldCheck,
                        Code2,
                      ][i]!;
                      return (
                        <button
                          key={t}
                          aria-pressed={tab === t}
                          onClick={() => {
                            editMail(null);
                            show(t);
                          }}
                        >
                          <Icon />
                          {t}
                        </button>
                      );
                    },
                  )}
                </nav>
                <fieldset>
                  {tab === "Fields" && <Fields d={d} update={update} />}
                  {tab === "Style" && <Style d={d} update={update} />}
                  {tab === "Delivery" &&
                    (inMail && mailTarget ? (
                      <MailEditor
                        key={mailTarget}
                        d={d}
                        target={mailTarget}
                        choose={editMail}
                        update={update}
                      />
                    ) : (
                      <Delivery
                        d={d}
                        update={update}
                        editMail={() => editMail("owner")}
                      />
                    ))}
                  {tab === "Security" && <Security d={d} update={update} />}
                  {tab === "Install" && (
                    <Install
                      p={p}
                      change={change}
                      issue={issue}
                      selected={selected}
                      select={select}
                    />
                  )}
                </fieldset>
              </aside>
              <section className="canvas">
                <div className="bar">
                  <b>
                    {inMail
                      ? "Email preview"
                      : d.access === "web"
                        ? "Live preview"
                        : "Field preview"}
                  </b>
                  <button
                    aria-pressed={!phone}
                    aria-label="Desktop"
                    onClick={() => size(false)}
                  >
                    <Monitor />
                  </button>
                  <button
                    aria-pressed={phone}
                    aria-label="Mobile"
                    onClick={() => size(true)}
                  >
                    <Smartphone />
                  </button>
                </div>
                {issue && <p className="warning">{issue}</p>}
                {(html || previous.current) && (
                  <iframe
                    sandbox="allow-same-origin"
                    onLoad={(event) => {
                      const form =
                        event.currentTarget.contentDocument?.querySelector(
                          "form",
                        );
                      if (form?.dataset.flow)
                        attachFlow(form, JSON.parse(form.dataset.flow), true);
                    }}
                    title={inMail ? "Email preview" : "Form preview"}
                    className={phone ? "phone" : ""}
                    srcDoc={html || previous.current}
                  />
                )}
              </section>
            </section>
          </>
        )}
      </main>
    </>
  );
}
createRoot(document.getElementById("root")!).render(<Studio />);
