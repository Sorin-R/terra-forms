# Terra Forms

**Design your form in a browser. Run it on your own server.**

Create a contact form, calculate a project quote or take a one-time payment. Download a PHP or Node.js package and install it on your website. Terra Forms is free and open source, with no account or subscription required.

[**Terra Forms overview**](https://terraconnect.co.uk/terra-forms/) · [Open the builder](https://forms.terraconnect.co.uk/) · [Installation guide](https://forms.terraconnect.co.uk/docs/) · [Request professional installation](https://terraconnect.co.uk/terra-forms/#installation) · [MIT licence](LICENSE)

![Terra Forms builder showing the starter templates and local workspace](docs/images/builder.png)

## Build your first form

1. Open the [builder](https://forms.terraconnect.co.uk/) and choose **Contact**.
2. Edit the fields, style the form and check the desktop and mobile previews.
3. Choose **Delivery**. Start with email, or connect Terra Desk or your own API.
4. In **Install**, choose your server platform and download the ZIP. Save the project JSON separately so you can edit it later.
5. Follow the [installation guide](https://forms.terraconnect.co.uk/docs/#download). Configure credentials on your server, submit a test and check the destination.
6. In Manager, choose **Forms → Embed form** to copy the embed code. You can also keep an existing website form and map its fields to your new handler.

**Prefer someone else to set it up?** Terra Connect offers optional, paid installation, email setup and delivery testing. [Request a quote](https://terraconnect.co.uk/terra-forms/#installation). You keep the code and hosting. Please leave passwords and API keys out of the request.

## What you can build

| Use case | Features |
| --- | --- |
| Contact and application forms | Conditional fields, multiple steps, uploads, spam checks and email confirmations |
| Project estimates | Instant pricing, optional extras and downloadable PDF quotations |
| Payment forms | One-time Stripe Checkout or PayPal payments, webhook verification and payment history |
| Website chat | Private server-to-server submission API for chat assistants |
| Multiple websites | Self-hosted Manager, optional answer storage, linked forms and optional two-factor authentication |

![Editing a contact form with a live preview](docs/installation/shots/fields.webp)

## Choose your hosting

| | PHP | Node.js |
| --- | --- | --- |
| Best fit | Shared hosting with PHP 8.2+ | A VPS or Node.js application host |
| Setup | Upload the public and private folders separately, then open the installation wizard | Install production dependencies and configure the server environment behind HTTPS |
| Instructions | [PHP setup](https://forms.terraconnect.co.uk/docs/#upload) | [Node.js setup](https://forms.terraconnect.co.uk/docs/#node) |

The generator runs in your browser. Drafts are saved in that browser, so export JSON before changing devices. The installed form receives submissions on your server and forwards them to the destinations you configure. Terra Desk is optional. Hosting, mail, payment and other providers may charge their own fees.

Keep private files outside the web root. Never upload an entire project ZIP, setup codes or credentials to a public folder. See the [Manager guide](runtime/guide.md) for recovery codes, access controls and backups.

## Run the builder locally

With Git and Docker Compose installed, run

```sh
git clone https://github.com/Sorin-R/terra-forms.git
cd terra-forms
docker compose up -d --build --wait studio
```

Open [localhost on port 4325](http://127.0.0.1:4325/). Stop the builder with `docker compose stop studio`.

For development without Docker, use Node.js 24 and run

```sh
npm ci
npm run dev
```

To host the builder yourself, run `npm run build` and publish the contents of `dist/` over HTTPS. Installing a generated form is a separate step.

## Contribute

The editor and package generator are in [src](src). The exported [PHP](runtime/php) and [Node.js](runtime) handlers run independently of the builder. See [the developer guide](GUIDE.md) for delivery, payments, updates and limitations. The [installation request example](examples/installation-request) expects a same-origin quote handler at `/website-quote/submit.php`. Adapt it to your own installation before use.

To test changes, install Node.js 24, Docker Compose and Google Chrome. Run these commands from the repository root.

```sh
npm ci
npm run verify
node tests/manager-ui.mjs
node tests/maintain-ui.mjs
node tests/installation-request.mjs
```

The tests generate packages locally and use disposable services and synthetic data. [Open an issue](https://github.com/Sorin-R/terra-forms/issues) for a bug or feature idea. Include steps to reproduce it and remove personal data, tokens and setup codes. For security reports, contact [Terra Connect privately](mailto:hello@terraconnect.co.uk).

## Licence

Copyright © 2026 Terra Connect Ltd. Terra Forms is released under the [MIT licence](LICENSE). You may use, modify and redistribute it, including commercially, with the licence notice. Bundled third-party components retain [their own licences](THIRD-PARTY-NOTICES.txt), including [PHPMailer](runtime/php/phpmailer/LICENSE).
