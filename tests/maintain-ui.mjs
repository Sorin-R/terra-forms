import { totp } from './otp.mjs'
// Additional end-to-end exercise against a disposable installation. Run after npm run verify.
import assert from 'node:assert/strict'
import { chromium } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { resolve } from 'node:path'
import { setTimeout as pause } from 'node:timers/promises'
import { unzipSync, strFromU8 } from 'fflate'
import { randomUUID } from 'node:crypto'
const name = 'tf-maintenance-' + randomUUID()
const origin = 'http://127.0.0.1:14389'
const docker = (...args) =>
  execFileSync('docker', args, { encoding: 'utf8', timeout: 30000 }).trim()
const fixture = unzipSync(readFileSync('test-results/manage.zip'))
const code = strFromU8(fixture['MAINTENANCE-CODE.txt']).trim()
const start = `
const fs=require("node:fs"),z=require("fflate");
const dir="/tmp/desk-form";
fs.mkdirSync(dir);
fs.symlinkSync("/app/node_modules",dir+"/node_modules");
for(const [p,b] of Object.entries(z.unzipSync(fs.readFileSync("/app/exports/manage.zip")))){
 if(p.endsWith(".txt")||p.includes("..")||p.startsWith("/"))continue;
 fs.mkdirSync(require("path").dirname(dir+"/"+p),{recursive:true});
 fs.writeFileSync(dir+"/"+p,b)
}
import(dir+"/server.mjs")`
const id = docker(
  'run',
  '--rm',
  '--pull',
  'never',
  '-d',
  '--name',
  name,
  '--read-only',
  '--tmpfs',
  '/tmp',
  '-v',
  resolve('test-results') + ':/app/exports:ro',
  '-p',
  '127.0.0.1:14389:3100',
  ...[
    'BIND=0.0.0.0',
    'PORT=3100',
    'SITE_ORIGIN=' + origin,
    'SMTP_HOST=127.0.0.1',
    'SMTP_PORT=2525',
    'SMTP_USER=test',
    'SMTP_PASS=synthetic',
    'MAIL_TO=office@example.org',
    'SMTP_FROM=sender@example.org',
  ].flatMap((e) => ['-e', e]),
  'terra-forms-generator-checks:latest',
  'node',
  '-e',
  start,
)
let browser
try {
  for (let i = 0; i < 40; i++) {
    if (
      await fetch(origin)
        .then((r) => r.ok)
        .catch(() => false)
    )
      break
    await pause(250)
  }
  browser = await chromium.launch({ channel: 'chrome' })
  const p = await browser.newPage({ viewport: { width: 390, height: 850 } })
  p.on('dialog', (d) => d.accept())
  p.setDefaultTimeout(8000)
  const click = (name) => p.getByRole('button', { name, exact: true }).click()
  await p.goto(origin + '/maintain')
  await p.getByLabel('Administrator setup code').fill(code)
  await p.locator('#email').fill('admin@example.org')
  await p.locator('#pass').fill('fixture-only-passphrase')
  await click('Create administrator')
  await click('Done')
  await p.getByText('Signed in.').waitFor()
  const pending = p.waitForEvent('download')
  await click('Back up project')
  assert.deepEqual(
    JSON.parse(readFileSync(await (await pending).path())),
    JSON.parse(strFromU8(fixture['project.json'])),
  )
  await p.getByLabel('Choose update').setInputFiles('test-results/manage.json')
  await p.getByText(/Review the update below/).waitFor()
  assert(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  await p.screenshot({ path: 'test-results/maintenance-mobile.png', fullPage: true })
  await click('Apply update')
  await p.getByText(/Update applied/).waitFor()
  assert.match(await (await fetch(origin)).text(), /Updated enquiry/)
  await click('Restore previous version')
  await p.getByText(/Previous version restored/).waitFor()
  assert.match(await (await fetch(origin)).text(), /Website enquiries/)
  await click('Lock')
  await p.getByLabel('Administrator email').waitFor()
  await p.locator('#email').fill('admin@example.org')
  await p.locator('#pass').fill('fixture-only-passphrase')
  await click('Sign in')
  await click('Security')
  await p.locator('#currentPass').fill('fixture-only-passphrase')
  await click('Set up two-factor authentication')
  await p.locator('#qr').waitFor()
  assert.equal((await p.locator('#secretText').textContent()).length, 32)
  const seed = await p.locator('#secretText').textContent()
  await p.locator('#verify').fill(totp(seed))
  await click('Confirm two-factor authentication')
  await p.getByText(/Two-factor authentication on/).waitFor()
  assert(await p.locator('#qr').isHidden())
  assert.equal(await p.locator('#secretText').textContent(), '')
  assert(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  await p.screenshot({ path: 'test-results/security-mobile.png', fullPage: true })
  await click('Sign out all devices')
  await p.getByLabel('Administrator email').waitFor()
  console.log(
    'Disposable Docker install passed browser unlock, backup, update review, apply, restore, mobile layout and lock.',
  )
} finally {
  await browser?.close()
  if (/^[a-f0-9]{64}$/.test(id)) docker('stop', '-t', '1', id)
}
