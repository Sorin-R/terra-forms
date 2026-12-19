# Terra Forms generator

The generator runs in the browser. You can use it without an account, database or Terra Desk installation.

## Run the generator

From this directory with Docker Desktop running, use `docker compose up -d --build --wait studio`. Visit [Terra Forms](http://127.0.0.1:4325). Only the local loopback port is published. Stop it with `docker compose stop studio`.

To serve the generator as a static website, use Node.js 24, run `npm ci` and `npm run build`, then serve the contents of **dist** over HTTPS. Serve only the built static files. No delivery credentials belong on the generator host.

## Phase 3.6 · Permanent Manager connections

Back up the private installation before upgrading. For the previous Manager, replace only `access.php` (PHP) or `access.mjs` (Node.js) and `maintain.html` with files from the corresponding new package on each installation. Restart the Node process. Preserve the encrypted access records, link vault, keys and configuration. Never upload an entire new installation over a working form.

Open each Manager before its old deadline. The first Manager request upgrades active incoming links in place. Open the main dashboard and confirm **Connected since** and **No expiry** on each linked form. An older linked installation still enforces its own deadline. For an expired link, disconnect the stale entry and pair again. To revoke every incoming link on one form, choose **Security → Revoke managers** there. Recovering its administrator account also clears those links.

## Phase 3.4 · Embed a website form

New PHP and Node downloads include **Forms → Embed form**. Choose a platform, preview the installed design and copy the public HTML or direct link. The Manager preview is sandboxed and skips form startup and checkout. The normal embed sizes itself with ResizeObserver and a source- and origin-checked message exchange. Use the iframe-only option for script-restricted editors. A site builder may impose its own outer height.

Use `npm run verify` followed by `node tests/manager-ui.mjs` and `node tests/maintain-ui.mjs` to exercise the generated packages in Docker. Existing installations keep their original Manager. Design updates do not upgrade the runtime.

## Phase 3.3 · Terra Forms Manager administrator security

See [the administrator guide](runtime/guide.md) for password recovery, pairing, optional two-factor authentication and key storage. New installations use a per-installation owner account, PBKDF2-HMAC-SHA256 with 600,000 iterations, server-managed sessions and AES-256-GCM encrypted activity, payment and authentication records. This protects copied record files. A server administrator who can read the keys can read the data. Server credentials and configuration still require private storage.

1. Install each new form in its own PHP folder or Node.js application. Keep MAINTENANCE-CODE.txt offline. Never put the entire ZIP, codes, server configuration or private data in the web root.
2. Open the first form's private dashboard at /your-folder/maintain.php (PHP) or /maintain (Node.js). Use the setup code within seven days, choose your email and password, and store the recovery codes securely. Bookmark this exact address as your main dashboard.
3. Choose + Link form. Enter another installation's dashboard URL and five-minute pairing code generated in Security on that installation. Both forms must have Manager 3.3. Only link trusted installations on origins you control.
4. For multiple PHP folders at the same origin, no additional configuration is needed. To connect a different origin such as a Node subdomain, first set MANAGER_ORIGIN=https://forms.example.com in the linked Node app's private .env and restart it. For PHP add 'MANAGER_ORIGIN' => 'https://forms.example.com', inside the linked private config.php array. Substitute the exact HTTPS origin of the main dashboard without a path or trailing slash. Never use a wildcard.
5. Select Manage form to work with that installation's diagnostics, payments, backups and updates. Refresh all reloads current records. All payments includes test and live orders, labelled separately. Review unconfirmed destinations in Delivery log before retrying anything. A mail server's acceptance does not guarantee an inbox placement.
6. Settings controls answer history per installation. The default records references, times and delivery outcomes only. Saving future answers stores validated text (including personal data) in private storage on that form's server. Upload contents are excluded. Turning it off erases retained answer text from Manager. Up to 200 records per form are kept, with records over 30 days removed on the next access or write. This history is for recent activity, not a permanent archive. Payment state, backups and external deliveries have their own retention rules.
7. Select Disconnect in Settings to remove a connection without deleting the form. The browser encrypts addresses and grants with a key from the primary installation. With Manager 3.6 on both forms, active links upgrade automatically and stay connected until disconnected or revoked. Account recovery revokes incoming links. Expired links require a new pairing code. Each administrator can revoke managers in Security. Lock when finished. The server enforces a 15-minute idle timeout and an eight-hour maximum session.

Use HTTPS. Protect each form's private folder against public access and make it writable by its own server process. For Node run one process per installation with persistent private manager/ storage. For PHP leave terra-forms-private outside public_html. Each dashboard remains usable independently. No central account or hosted database is required. Existing installations are unchanged and a design-only update cannot install a new runtime.

## Phase 3.1 · Payment tracking and recovery

New payment packages include **View payments** in the installed maintenance dashboard. Use your administrator login at `maintain.php` inside the PHP form folder or `/maintain` on Node. Search by checkout reference or provider, filter by status and refresh to see the latest local records. A test label indicates sandbox mode. The generator never receives payment records. Existing installations keep their original runtime.

**Check payment** checks a pending order with its provider without capturing funds. A verified payment can be delivered with **Retry delivery**. Check the destinations first because a lost acknowledgement may hide a successful delivery. A confirmed destination is skipped. An approved but uncaptured PayPal order needs the approval webhook. Refunds and disputes are managed in the provider dashboard. The list follows the seven-day cleanup policy below.

## Phase 3.0 · One-time payments

In **Delivery → Payments**, enable checkout on a website form without file uploads. Choose Stripe, PayPal or both. Enter a fixed price or enable **Fields → Instant quote** to charge the final calculated total. The server enforces the price. GBP, EUR, USD, CAD, AUD, NZD and CHF are available. The final total must be between 1.00 and 999,999.99, and provider and account limits still apply. Collect payment details only on the provider's checkout page.

Start with test keys and test delivery destinations. **Install → Connect payments** shows callback addresses. Each payment ZIP includes PAYMENTS.md and the return page. Put merchant credentials in the PHP installer on your own HTTPS server or in the Node server's private configuration. The static generator has no merchant account or payment backend. The wizard checks local settings only. Use a new installation to change checkout settings or switch to live payments.

Register [Stripe Checkout](https://docs.stripe.com/checkout/fulfillment) session completion and [PayPal webhooks](https://developer.paypal.com/api/rest/webhooks/) for order approval and completed capture as applicable. Both the return page and verified webhooks trigger server-side order checks. The receiver verifies the stored provider ID, submission reference, currency, amount and paid status, including completed PayPal capture. Email, API forwarding and optional quotation downloads wait for verified payment. API destinations receive the original form keys. Check the provider's own transaction history before fulfilling goods, issuing refunds or investigating missing deliveries.

Keep the PHP private state folder or Node payments directory on durable storage. Use one Node handler process. Unpaid orders contain the submitted information. Completed orders keep the optional quote and payment metadata. Records are pruned on subsequent checkout traffic after seven days, except paid orders awaiting delivery. Back up private state, restrict access and allow payment notifications to finish before retiring an installation. Retry failed delivery via the provider's webhook history after checking the destinations for any ambiguous outcome.

The Docker suite routes test copies to local HTTPS fixtures, verifies webhook rejection, totals, test/live mismatches, captures, repeats and delivery recovery, and never initiates a real payment. Before going live, test each enabled provider on an isolated HTTPS installation with its own sandbox credentials.

## Build a form

1. Choose Contact, Quote request, Website chat or Blank. Add fields and style them. Keep a required Email input with the key `email` to collect a customer reply address.
2. Choose **Delivery**. Email only is the default. For an existing website form enter the exact website origin, such as `https://www.example.org`. For a chat or agent, use a private submission method.
3. Select **Install → Server platform**. New forms start on **PHP · Hostinger shared hosting**. Projects saved before PHP support keep Node.js. The separate **Code format** choice controls the integration snippet. Provide the HTTPS origin where the exported package will run, or replace the placeholder later. For an existing form, map its input names, set its CSS selector and remove older submit handlers.
4. Select **Download ZIP**. The ZIP includes an editable project, a PHP or Node.js handler, code for the selected platform, a settings template and installation instructions. Public website packages include HTML and JavaScript. Private agent packages expose an authenticated JSON API instead.
5. **Save draft** stores a local browser copy. **Export JSON** creates a portable project. Clearing site data removes local drafts. Keep secrets and real submissions out of field defaults, custom CSS and other project content.

## Template gallery

Choose Browse templates on My forms. Filter by Quotes, Bookings, Enquiries or Feedback. Preview uses a local form without delivery. Use template creates an independent project. The four quote examples include sample GBP rates, a 14-day validity period, the full name field and PDF downloads. Check the prices, tax, validity, branding and terms before installing. Booking forms collect requests for review. They do not reserve availability in a calendar.

## My forms and maintenance

My forms stores drafts in this browser. Each changed save keeps up to ten previous versions. History opens an earlier version for review. Save it to restore it. Duplicate creates a new form ID for a separate installation. Use the download icon or Export JSON to keep an offline copy. Import JSON opens the project as an editable draft with its original form ID.

New installations include a maintenance page. Keep `MAINTENANCE-CODE.txt` private, separate from your project backup. Never upload the text file. PHP uses a separate single-use installation code. On Node.js, serve only through the supplied server and allow the service user to write the private versions directory. Use one process per installation.

1. Open your HTTPS form folder followed by `maintain.php` on PHP, or `/maintain` at the Node.js origin. Sign in with your administrator account. Run diagnostics to test configured SMTP login without sending mail. Forwarding checks only cover configuration. They do not submit anything to the destination.
2. Choose Back up project and import that JSON in the generator. Backups contain the design, templates, pricing and mappings. Keep private server settings and service credentials backed up separately.
3. Edit the project, save a draft and select Install → Update an installed form → Generate update. Keep the original platform, project ID, PHP folder, delivery, allowed origin, access and Turnstile setting. For PHP the installed rate and delay overrides stay in effect.
4. Upload only an update you generated yourself on the maintenance page. Review it and choose Apply update. The checksum detects changes to the file but cannot establish who created it. Changes apply to the form definition, including its appearance, emails and fields. Changes to mapped websites may also require a fresh embed and corresponding fields on that site. Check matching Desk keys and choices.
5. Test the result. Restore previous version swaps the last two installed definitions. Lock the maintenance page when finished.

Updates leave server code, credentials and existing submission records in place. For older installations without a maintenance page, lost codes, runtime upgrades or connection changes, import the original project, install into a separate folder or origin, configure and test there, then switch the website embed when ready. Never overwrite a live install with an entire ZIP.

## Instant quotes

Choose Instant quote for a sample website estimate, or enable Fields → Instant quote on a website form. Replace sample prices before publishing. Set the currency, base amount, fixed prices for selected options and extras, and unit prices for number or slider fields. Leave unpriced inputs blank. Visitors can see pricing rules. The currency selector changes the label without converting prices.

The server recalculates each estimate from accepted answers. Inactive inputs do not contribute. Priced quantities are whole numbers from 0 to 9999. Calculations use integer minor units. First apply the discount to the subtotal, then tax to the discounted amount, rounding each adjustment to the nearest minor unit with halves rounded up. Estimates do not take payments.

Business notifications include the breakdown in All answers. Use the Estimated total placeholder (`{{estimate}}`) for either email. To forward the result, first add an `estimated_total` text field to the receiving Desk form or API, then enable Forward the calculated total. No destination schema changes are made by the generator.

## Downloadable quotations

Under Fields → Instant quote, enable Downloadable PDF quotation. Choose the business name, public contact details, accent, terms and days of validity. Set days to 0 to omit expiry. Dates use UTC. Choose a short text field for the customer name or leave it out. Download sample PDF uses example selections without submitting a request.

The server returns an itemised breakdown only when delivery succeeds. The supplied form script builds an A4 PDF in the visitor's browser when they click Download quotation PDF. The link is available on that page until another submission or a reload. The file is a customer copy of the estimate. For verification use the original business submission and reference. No attachment, external PDF service or server archive is used. Only price lines, totals, document settings, reference, dates and an optional name are used. Font coverage for names outside the standard Latin character set depends on the visitor's device.

These downloads require the PDF-capable PHP or Node.js runtime and its matching form.js. Older installations reject PDF-enabled updates. Deploy a new ZIP in a separate folder or origin and test it before switching your embed. For mapped forms, keep the submission status visible after sending so the download button remains available.

## Email templates and customer confirmations

Choose Email only or Terra Desk and email, then open Delivery → Email templates. The Business tab controls the notification sent to MAIL_TO. Choose plain text or branded HTML with a plain-text alternative. The preview uses sample data. Use the placeholder menu to insert fields, the form title, business name or reference. Keep `{{answers}}` in the business message to receive every submitted answer. Website chat notifications retain the [Chat] prefix.

Under Customer, enable Send a confirmation email and select an Email field. This is off by default. Use a required field to confirm every valid enquiry. An empty or hidden field skips the confirmation and leaves the business email without a customer Reply-To. Replies to the confirmation go to SMTP_FROM. Customer templates can use configured choices, a short first name and a reference. Attachments and unrestricted answers stay out of these emails. Keep sensitive choices out of your template. Save your project and download a new package to install changes.

The server attempts confirmation only after the configured business destinations accept the enquiry. The optional confirmation status is `sent` for SMTP acceptance, `skipped` for no address, or `unavailable` for a failed or limited attempt. SMTP acceptance does not guarantee inbox delivery. Confirmation failures do not trigger automatic retries. Keep the same submission ID when retrying a request. Each installation limits attempts to three per recipient in ten minutes. PHP stores limits privately and Node.js tracks them in memory per process. Enable spam protection on public forms.

## Steps and conditional logic

For a website form with at least two fields, open **Fields → Steps & logic**. Choose **Split** beside the first field of a new step. Name the steps, or use the × beside a step name to merge it with the previous one. Reorder fields with the arrows in the field editor. Step breaks stay in position.

Select a field and choose **Add rule**. Choose an earlier input, comparison and value. For example, split before Budget, split again before Timeline, then show Budget only if Service is Website development. A visitor choosing Consultation skips the budget step. Use **All rules match** or **Any rule matches** for up to eight conditions per field. Rules can also show or hide headings and notes.

Comparisons are case-sensitive. A selection list matches any selected value. For unchecked checkboxes or an unanswered question use **Is empty**. If a source field is hidden, none of its comparisons match. Numbers, ratings and sliders support greater and less than. Use earlier questions to avoid circular conditions.

Try the route in the preview. Back preserves answers while browsing. Only applicable questions are submitted. The browser checks each step and the installed PHP or Node handler checks required fields and rejects answers for skipped branches. The preview never delivers answers. Put confidential questions and business rules on a private server since browser visibility is for presentation only.

On existing websites map every input name, use one submit button and group each label, control and hint inside a wrapper with `data-terra-field="field_key"` for precise visibility. Use distinct names except within a single radio or checkbox group. Keep the new script and matching handler together. Website steps and visibility rules are unavailable for private agent and chat APIs. Existing installed forms do not change when you edit a draft.

## Spam protection for website forms

Open **Security** before downloading. The selected rules travel with each new package. Keep the downloaded handler and form.js together. Existing installations stay on their installed version. Private chat and agent APIs retain bearer authentication and submission ID checks without browser challenges.

| Level | Per IP in 10 minutes | Minimum time | Repeat answers |
| --- | --- | --- | --- |
| Basic | 20 | None | Allowed |
| Recommended (default) | 5 | 3 seconds | Blocked for 10 minutes |
| Advanced | 1–60 | 0–15 seconds | Configurable |

Every web form uses a hidden field, a server limit of 60 submission requests per minute and a separate limit of 240 initialisations per minute. A signed start time prevents submitting before the minimum time. The browser waits for fast typists. These checks reduce nuisance traffic but cannot establish whether a visitor is human.

Advanced offers an optional small, built-in list of common disposable mail domains. Add up to 50 domains and 50 phrases, separated by commas or newlines. Email domains include subdomains. Phrase matching looks for case-insensitive substrings in short text, long text and URL inputs. Avoid broad terms. Select PDF only, images only or both when using a file field. Signature and size checks still apply.

Under **Advanced**, Turnstile is opt-in. Create a Cloudflare widget for the form domain and any host using the existing-form script. Allow https://challenges.cloudflare.com in script-src and frame-src. Enter both keys during PHP installation or in the Node.js server environment. Only the site key is sent to the browser. Verification checks success, the browser origin's hostname and the terra_form action. When enabled, a verification outage stops delivery. Test with your own Cloudflare widget before launch.

The PHP installer can adjust the delay and visitor limit. Use the exact reverse proxy peer IP in TRUSTED_PROXY only if it overwrites X-Real-IP. Without this, a proxy or shared network may make multiple visitors share a limit. Node holds counters in memory per process. PHP keeps private, locked files with keyed IP and answer digests, identifiers and expiries, pruning expired reservations on subsequent requests. A retry with the same ID and answers can resume a partial delivery. Submit a new ID only for a new enquiry.

## Hostinger shared hosting with PHP

Use PHP 8.2 or later with OpenSSL and mbstring, plus cURL for HTTPS forwarding. PHP exports include the mail library when needed. Customers need no terminal, Node.js, Composer, database or Terra Desk account for email delivery.

1. Choose an unused **Installation folder**, for example `quote`. Set **Form server origin** to your actual domain such as `https://www.example.org`. The installed page will be at `https://www.example.org/quote/`.
2. Unzip locally and open the domain folder containing `public_html` in File Manager. Upload `terra-forms-private/quote` beside `public_html`. PHP must be able to read this private directory and write retry state in it. If your hosting restricts access to that folder, ask for a PHP-readable private location before installing. Never put the private files in the public directory.
3. Keep the ZIP and INSTALL-CODE.txt private on your computer. Only the digest and expiry go into the private setup.json file. Each export generates a new code.
4. Upload only the exported `public_html/quote` folder inside your existing `public_html`. Keep the rest of the site intact. Do not upload the whole archive into a public directory.
5. Open https://www.example.org/quote/setup.php on your own domain within 7 days. Paste your code. Test connection signs in to SMTP without sending a message. For Hostinger use smtp.hostinger.com, port 465, your full mailbox address and password. For APIs the wizard checks format only. Finish installation verifies again, saves config.php outside the web root with mode 0600 and closes setup. Remove setup.php. Edit config.php privately for later changes. For manual setup remove setup.php and setup.json, copy config.example.php to config.php privately and fill it in with mode 0600.
6. Test the new link, then use install.txt for your website. Private agent packages serve authenticated GET and POST at `/quote/submit.php`. Use a separate incoming key. For another form, select another folder and preserve both matching folder names.

See Hostinger's [File Manager](https://www.hostinger.com/support/4548688-basic-actions-in-the-file-manager-in-hostinger/), [PHP configuration](https://www.hostinger.com/support/1575755-how-to-change-the-php-version-of-your-hostinger-hosting-plan/) and [SMTP settings](https://www.hostinger.com/support/how-to-fix-smtp-email-sending-errors-on-hostinger/). The shared hosting package needs PHP file access. A website builder that accepts only HTML embeds needs a separate PHP host.

## Node.js installation and shared settings

On the **customer’s form server**, use the host’s private environment settings. Alternatively, copy `.env.example` to `.env` alongside `server.mjs` outside any public document root. On Linux restrict the file to the service user with `chmod 600 .env`. Never upload the package root to public_html or put a password in the embed.

| Setting | Purpose |
| --- | --- |
| SITE_ORIGIN | Public HTTPS origin serving the downloaded package |
| SMTP_HOST, SMTP_PORT | Email provider host and port. Use 465 for implicit TLS or 587 for STARTTLS |
| SMTP_USER, SMTP_PASS | Provider login and app password where supported |
| SMTP_FROM | Authorised sending address |
| MAIL_TO | Fixed receiving inbox. The visitor's email supplies Reply-To |
| DESK_URL, DESK_KEY | Optional private Terra Desk form endpoint and its server key |
| CUSTOM_URL, CUSTOM_KEY | Optional HTTPS endpoint and bearer token |
| TERRA_FORM_KEY | Separate incoming key for private agent and chat packages |

For Desk delivery, publish a matching **private** form in the customer's Desk instance. Keep its keys and choices aligned. Choose **Terra Desk only** on that receiving form so the generator's email handler controls the email copy. No Desk administrator login or website form key is needed by visitors.

For Node.js packages run `npm install --omit=dev` then `npm start`. Use one process per form behind an HTTPS reverse proxy at the root of its own origin. The default bind address is 127.0.0.1. Serve only via server.mjs. Static websites can embed either platform or use the existing-form script when the handler is hosted separately.

## Checks and limits

Run `npm ci` then `npm run verify` with Docker and Chrome installed. PowerShell users can use `npm.cmd`. Browser tests export sample ZIPs to test-results. The Docker checks unpack those exports in temporary storage and exercise them against synthetic SMTP and HTTPS services with external networking disabled. They do not use the live website, VPS or a real mailbox.

Both handlers validate fields and allowed web origins. Origins alone do not authenticate clients. Node.js keeps one-hour retry digests in memory. PHP keeps IDs, hashes and delivery flags in locked private files and prunes expired entries on later requests to the same bucket. Neither handler has a durable queue. Check delivery before retrying uncertain results. Uploaded files are limited to one 1 MiB PNG, JPEG or PDF with a signature check. Use malware scanning if accepting public files.

The PHP exporter bundles unmodified PHPMailer source files from [PHPMailer v7.5.0](https://github.com/PHPMailer/PHPMailer/releases/tag/v7.5.0), commit `1e4667f4341d9c084a5ab1f1cb8399f99f5a6741`. The LGPL licence is included in runtime/php/phpmailer and each PHP email package. Rebuild the static site and redistribute updated mail files to deployed forms when upgrading this dependency.
