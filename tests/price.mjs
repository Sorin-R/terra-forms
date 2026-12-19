import { chromium } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { unzipSync, strFromU8 } from 'fflate'
import assert from 'node:assert/strict'
const browser = await chromium.launch({ channel: 'chrome' })
try {
  const page = await browser.newPage({ viewport: { width: 1400, height: 940 } })
  page.setDefaultTimeout(7500)
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('dialog', (d) => d.accept())
  const click = (name) =>
    page.getByRole('button', { name, exact: typeof name === 'string' }).click()
  const label = (name) => page.getByLabel(name, { exact: true })
  await page.goto(process.env.TERRA_TEST_STUDIO || 'http://127.0.0.1:4325/')
  await click(/^Instant quote/)
  await click(/^Instant quote/)
  const preview = page.frameLocator('[title="Form preview"]')
  await label('Base price').fill('10.25')
  await label('Discount (%)').fill('10')
  await label('Tax (%)').fill('20')
  await label('Landing page').fill('500.01')
  const verify = async (view) => {
    await view.locator('[name=package]').selectOption('Landing page')
    await view.locator('[name=pages]').fill('2')
    await view.locator('[name=seo]').check()
    await view.getByText('Estimated total · GBP 875.08').waitFor()
    await view.locator('[name=pages]').fill('-1')
    await view.getByText(/Use a whole quantity/).waitFor()
    await view.locator('[name=pages]').fill('2')
  }
  await verify(preview)
  await page.screenshot({ path: 'test-results/price.png' })
  await page.setViewportSize({ width: 360, height: 840 })
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  await page.locator('aside').screenshot({ path: 'test-results/price-mobile.png' })
  await page.setViewportSize({ width: 1400, height: 940 })
  await click('Delivery')
  await page.getByRole('radio', { name: 'Terra Desk and email' }).check()
  await click('Fields')
  await click(/^Instant quote/)
  await label('Forward the calculated total').check()
  await click('Delivery')
  await click(/^Email templates/)
  await click('Customer')
  await label('Send a confirmation email').check()
  await page
    .getByRole('textbox', { name: 'Message', exact: true })
    .fill('Your estimate is {{estimate}}')
  const draft = page.waitForEvent('download')
  await click('Export JSON')
  const file = await draft
  const project = JSON.parse(await readFile(await file.path(), 'utf8'))
  project.form.fields.find((f) => f.key === 'seo').when = {
    match: 'all',
    rules: [{ source: 'package', op: 'is', value: 'Landing page' }],
  }
  await page
    .locator('input[type=file]')
    .setInputFiles({
      name: 'conditional.json',
      mimeType: 'application/json',
      buffer: Buffer.from(JSON.stringify(project)),
    })
  await verify(preview)
  await preview.locator('[name=package]').selectOption('Business website')
  await preview.getByText('Estimated total · GBP 1,523.06').waitFor()
  assert(!(await preview.locator('[name=seo]').isVisible()))
  await click('Install')
  await label('Installation folder').fill('test-price')
  for (const php of [true, false]) {
    await label('Server platform').selectOption(php ? 'php' : 'node')
    const target = 'test-results/' + (php ? 'php-' : '') + 'price.zip'
    const wait = page.waitForEvent('download')
    await click('Download ZIP')
    await (await wait).saveAs(target)
    const files = unzipSync(await readFile(target))
    const tab = await browser.newPage({ viewport: { width: 360, height: 800 } })
    tab.setDefaultTimeout(6000)
    const base = 'https://forms.example.com/'
    const sent = []
    await tab.route('**/*', (route) => {
      const r = route.request(),
        url = r.url()
      if (url === base)
        return route.fulfill({
          contentType: 'text/html',
          body: strFromU8(
            files[php ? 'terra-forms-private/test-price/page.html' : 'public/index.html'],
          ),
        })
      if (url === base + 'form.js')
        return route.fulfill({
          contentType: 'text/javascript',
          body: strFromU8(files[php ? 'public_html/test-price/form.js' : 'public/form.js']),
        })
      if (url.includes('?start')) return route.fulfill({ json: { proof: 'demo', delay: 0 } })
      sent.push(r.postDataJSON())
      return route.fulfill({ json: { received: true, estimate: 'GBP 875.08' } })
    })
    await tab.goto(base)
    await verify(tab)
    await tab.locator('[name=name]').fill('Test Visitor')
    await tab.locator('[name=email]').fill('test@example.org')
    await tab.getByRole('button', { name: 'Send enquiry' }).click()
    await tab.getByText(/Estimated total: GBP 875.08/).waitFor()
    assert.equal(sent.length, 1)
    assert(!Object.hasOwn(sent[0].answers, 'estimate'))
    await tab.close()
  }
  assert.deepEqual(errors, [])
  console.log(
    'Instant quote passed. Mobile and desktop preview, PHP and Node downloads, live calculations and estimated totals.',
  )
} finally {
  await browser.close()
}
