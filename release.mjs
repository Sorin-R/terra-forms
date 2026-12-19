// Run after npm run build, or pass the path to a copy of the verified Docker dist.
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { zipSync, unzipSync } from "fflate";
import assert from "node:assert/strict";

const dist = process.argv[2] || "dist";
function files(base, folder, pattern) {
  return readdirSync(join(base, folder))
    .filter((name) => pattern.test(name))
    .map((name) => folder + "/" + name);
}
function archive(name, root, paths) {
  const entries = Object.fromEntries(
    paths.map((file) => [file, readFileSync(join(root, file))]),
  );
  const bytes = zipSync(entries);
  const check = unzipSync(bytes);
  for (const [path, content] of Object.entries(entries)) {
    assert(Buffer.from(check[path]).equals(content));
    assert(!path.includes(".env") && !path.endsWith("/config.php"));
  }
  writeFileSync(name, bytes);
  console.log(name, paths.length, "files");
}
archive("terra-forms-site.zip", dist, [
  "index.html",
  ...files(dist, "assets", /^[a-z0-9_.-]+\.(woff2|css|js|txt)$/i),
]);
archive("terra-forms-source.zip", ".", [
  "index.html",
  "package.json",
  "package-lock.json",
  "tsconfig.json",
  "README.md",
  "LICENSE",
  "THIRD-PARTY-NOTICES.txt",
  "GUIDE.md",
  ...files(".", "examples/installation-request", /\.(html|css|js)$/),
  ...files(".", "docs/images", /\.png$/),
  ...files(".", "docs/installation", /\.(txt|html|mjs)$/),
  ...files(".", "docs/installation/shots", /^(?!pair\.webp$).*\.(webp|png)$/),
  "Dockerfile",
  "compose.yaml",
  ".gitignore",
  ".dockerignore",
  "serve.mjs",
  "release.mjs",
  ...files(".", "src", /\.(ts|tsx|css|mjs|mts)$/),
  ...files(".", "runtime", /\.m?js$/),
  "runtime/guide.md",
  "runtime/maintain.html",
  "runtime/checkout.html",
  ...files(".", "tests", /\.mjs$/),
  ...[
    "payments",
    "handler",
    "index",
    "access",
    "maintenance",
    "manager",
    "templates",
    "spam",
    "submit",
    "delivery",
    "validation",
    "setup",
    "wizard",
    "view",
  ].map((name) => "runtime/php/" + name + ".php"),
  ...["Exception.php", "PHPMailer.php", "SMTP.php", "LICENSE"].map(
    (name) => "runtime/php/phpmailer/" + name,
  ),
]);
