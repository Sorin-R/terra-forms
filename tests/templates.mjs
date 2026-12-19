import { chromium } from '@playwright/test'
import { readFile, mkdir } from 'node:fs/promises'
import assert from 'node:assert/strict'
import { unzipSync, strFromU8 } from 'fflate'

const dir = 'test-results'
await mkdir(dir, { recursive: true })
const browser = await chromium.launch({ channel: 'chrome' })
const errors = []
try {
  const page = await browser.newPage({ viewport: { width: 1400, height: 940 } })
  page.setDefaultTimeout(9500)
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('request', (r) => {
    if (r.method() !== 'GET' && !new URL(r.url()).hostname.endsWith('.kaspersky-labs.com'))
      errors.push('Unexpected request')
  })
  page.on('dialog', (d) => d.accept())
  const click = (name) =>
    page.getByRole('button', { name, exact: typeof name === 'string' }).click()
  const label = (name) =>
    name === 'Message'
      ? page.getByRole('textbox', { name: 'Message', exact: true })
      : page.getByLabel(name, { exact: true })
  const preview = page.frameLocator('[title="Email preview"]')
  const download = async (name, key) => {
    const p = page.waitForEvent('download')
    await click(name)
    const dl = await p
    await dl.saveAs(dir + '/' + key)
    return readFile(dir + '/' + key)
  }
  await page.goto(process.env.TERRA_TEST_STUDIO || 'http://127.0.0.1:4325/')
  await click(/^Quote request/)
  await label('New input').selectOption('file')
  await click('Add')
  await click('Done')
  await click('Delivery')
  await page.getByRole('radio', { name: 'Terra Desk and email' }).check()
  await click(/^Email templates/)
  await label('Business name').fill('Studio & Company')
  await label('Email format').selectOption('branded')
  await label('Subject').fill('Lead {{field.service}}')
  await label('Message').fill('Internal inbox only\n')
  await label('Insert placeholder').selectOption('answers')
  assert((await label('Message').inputValue()).includes('{{answers}}'))
  await preview.getByText(/Internal inbox only/).waitFor()
  await click('Customer')
  const enable = page.getByLabel('Send a confirmation email')
  assert(!(await enable.isChecked()))
  await enable.check()
  await label('Subject').fill('Quote received')
  await label('Message').fill(
    'Hello {{first_name}},\n\nThanks for your interest in {{field.service}}.\nReference {{reference}}\n\n{{brand}}',
  )
  await preview.getByText(/Hello Alex/).waitFor()
  assert.equal(await preview.locator('script').count(), 0)
  assert(!(await preview.locator('body').innerText()).includes('Internal inbox only'))
  await page.screenshot({ path: dir + '/mail-editor.png' })
  await page.setViewportSize({ width: 360, height: 820 })
  await page.locator('aside').screenshot({ path: dir + '/mail-mobile.png' })
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  await page.setViewportSize({ width: 1400, height: 940 })
  const good = await label('Message').inputValue()
  await label('Message').fill('{{answers}}')
  await page
    .getByText(/Check the placeholders/)
    .first()
    .waitFor()
  await label('Message').fill('{{field.details}}')
  assert(
    await page
      .getByText(/Check the placeholders/)
      .first()
      .isVisible(),
  )
  await label('Message').fill(good)
  await download('Export JSON', 'mail-project.json')
  await page.locator('input[type=file]').setInputFiles(dir + '/mail-project.json')
  await click('Delivery')
  await click(/^Email templates/)
  await click('Customer')
  assert(await enable.isChecked())
  assert.equal(await label('Message').inputValue(), good)
  await click('Install')
  await label('Installation folder').fill('test-templates')
  for (const php of [true, false]) {
    await label('Server platform').selectOption(php ? 'php' : 'node')
    const pack = unzipSync(await download('Download ZIP', (php ? 'php-' : '') + 'templates.zip'))
    const key = php ? 'terra-forms-private/test-templates/form.json' : 'form.json'
    assert.equal(JSON.parse(strFromU8(pack[key])).emails.customer.body, good)
    for (const [file, bytes] of Object.entries(pack))
      if (/^public(_html)?\//.test(file)) {
        assert(!strFromU8(bytes).includes('Internal inbox only'))
        assert(!strFromU8(bytes).includes('Quote received'))
      }
  }
  await click('Delivery')
  await page.getByRole('radio', { name: 'Terra Desk only' }).check()
  assert.equal(await page.getByRole('button', { name: /Email templates/ }).count(), 0)
  await page.getByRole('radio', { name: 'Email only' }).check()
  await click(/^Email templates/)
  await click('Customer')
  assert(!(await enable.isChecked()))
  assert.deepEqual(errors, [])
  console.log(
    'Template editor, preview, mobile layout, placeholders, JSON import, destination changes and private PHP/Node exports passed.',
  )
} finally {
  await browser.close()
}
