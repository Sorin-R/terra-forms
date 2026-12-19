import { chromium } from '@playwright/test'
import { readFile, mkdir } from 'node:fs/promises'
import { unzipSync, strFromU8 } from 'fflate'
import assert from 'node:assert/strict'
const dir = 'test-results/'
await mkdir(dir, { recursive: true })
const browser = await chromium.launch({ channel: 'chrome' })
try {
  const page = await browser.newPage({ viewport: { width: 1350, height: 1020 } })
  page.setDefaultTimeout(9000)
  const errors = []
  page.on('dialog', (d) => d.accept())
  page.on('pageerror', (e) => errors.push(e.message))
  const click = (name) => page.getByRole('button', { name, exact: true }).click()
  const label = (name) => page.getByLabel(name, { exact: true })
  const save = async (tab, button, target) => {
    const event = tab.waitForEvent('download')
    await tab.getByRole('button', { name: button, exact: true }).click()
    const f = await event
    await f.saveAs(dir + target)
    return readFile(dir + target)
  }
  await page.goto(process.env.TERRA_TEST_STUDIO || 'http://127.0.0.1:4325/')
  await click('Browse templates')
  await click('Use template Website project')
  await page.getByRole('button', { name: /^Instant quote/ }).click()
  assert(await label('Downloadable PDF quotation').isChecked())
  await label('Business name').fill('Terra Connect')
  await label('Public contact details').fill('hello@terraconnect.co.uk')
  await label('Discount (%)').fill('10')
  await label('Tax (%)').fill('20')
  await label('Business name').scrollIntoViewIfNeeded()
  await page.screenshot({ path: dir + 'pdf-settings.png' })
  const sample = await save(page, 'Download sample PDF', 'example-quotation.pdf')
  assert(sample.toString().startsWith('%PDF-1.4'))
  const project = JSON.parse(await save(page, 'Export JSON', 'document.json'))
  await page.locator('input[type=file]').setInputFiles(dir + 'document.json')
  await click('Install')
  await label('Installation folder').fill('test-document')
  for (const php of [true, false]) {
    await label('Server platform').selectOption(php ? 'php' : 'node')
    const file = (php ? 'php-' : '') + 'document'
    const pack = unzipSync(await save(page, 'Download ZIP', file + '.zip'))
    const config = JSON.parse(
      strFromU8(pack[php ? 'terra-forms-private/test-document/form.json' : 'form.json']),
    )
    assert.deepEqual(config.quote.pdf, project.form.quote.pdf)
    const tab = await browser.newPage({ viewport: { width: 375, height: 830 } })
    tab.setDefaultTimeout(6500)
    tab.on('pageerror', (e) => errors.push(e.message))
    let count = 0
    const base = 'https://forms.example.com/'
    await tab.route('**/*', (r) => {
      const req = r.request(),
        url = req.url()
      if (url === base)
        return r.fulfill({
          contentType: 'text/html',
          body: strFromU8(
            pack[php ? 'terra-forms-private/test-document/page.html' : 'public/index.html'],
          ),
        })
      if (url === base + 'form.js')
        return r.fulfill({
          contentType: 'text/javascript',
          body: strFromU8(pack[php ? 'public_html/test-document/form.js' : 'public/form.js']),
        })
      if (url.includes('?start')) return r.fulfill({ json: { delay: 0, proof: 'test' } })
      count++
      if (count === 1) return r.fulfill({ status: 502, json: { error: 'Please retry' } })
      assert.equal(req.postDataJSON().answers.site, 'Landing page')
      return r.fulfill({
        json: {
          received: true,
          estimate: 'GBP 702.00',
          document: {
            ...config.quote.pdf,
            title: config.title,
            reference: '9F27DAA2',
            issued: '2026-12-18',
            customer: 'Zoë & Ștefan',
            discountRate: '10',
            taxRate: '20',
            items: [
              ['Landing page', 'GBP 500.00'],
              ['Extra pages × 2', 'GBP 150.00'],
            ],
            subtotal: 'GBP 650.00',
            discount: '−GBP 65.00',
            tax: 'GBP 117.00',
            total: 'GBP 702.00',
          },
        },
      })
    })
    await tab.goto(base)
    await tab.locator('[name=site]').selectOption('Landing page')
    await tab.locator('[name=pages]').fill('2')
    await tab.locator('[name=name]').fill('Zoë & Ștefan')
    await tab.locator('[name=email]').fill('visitor@example.org')
    const submit = tab.getByRole('button', { name: config.submit, exact: true })
    await submit.click()
    await tab.getByText('Please retry', { exact: true }).waitFor()
    assert.equal(await tab.locator('.terra-download').count(), 0)
    await submit.click()
    await tab.locator('.terra-download').waitFor()
    await tab.locator('[name=pages]').fill('7')
    const pdf = await save(tab, 'Download quotation PDF', file + '.pdf')
    assert(pdf.toString().includes(Buffer.from('GBP 702.00').toString('hex')))
    assert.equal(count, 2)
    assert(await tab.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
    await tab.close()
  }
  const many = structuredClone(project)
  many.form.title = 'Detailed project estimate'
  const field = many.form.fields[0]
  field.type = 'checks'
  field.options = Array.from(
    { length: 48 },
    (_, i) => 'Item ' + (i + 1) + ' · Design, implementation and review of the client website',
  )
  many.form.quote.rates = field.options.map((option, i) => ({
    key: field.key,
    option,
    price: String(i + 1),
  }))
  await page
    .locator('input[type=file]')
    .setInputFiles({
      name: 'many.json',
      mimeType: 'application/json',
      buffer: Buffer.from(JSON.stringify(many)),
    })
  await page.getByRole('button', { name: /^Instant quote/ }).click()
  const big = await save(page, 'Download sample PDF', 'long-quotation.pdf')
  assert.match(big.toString(), /\/Count [3-9]/)
  assert.deepEqual(errors, [])
  console.log(
    'PDF checks passed. Custom settings, sample, project import, both runtimes, mobile download, retry and pagination.',
  )
} finally {
  await browser.close()
}
