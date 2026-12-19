import { chromium } from '@playwright/test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { unzipSync, strFromU8 } from 'fflate'
const browser = await chromium.launch({ channel: 'chrome' })
try {
  const errors = []
  for (const mode of ['payment', 'payquote']) {
    const quote = mode === 'payquote'
    const page = await browser.newPage({ viewport: { width: 1380, height: 1010 } })
    page.setDefaultTimeout(8500)
    page.on('pageerror', (e) => errors.push(e.message))
    page.on('dialog', (d) => d.accept())
    const click = (name) =>
      page.getByRole('button', { name, exact: typeof name === 'string' }).click()
    const label = (name) =>
      name.startsWith('Payment ')
        ? page.getByRole('combobox', { name })
        : page.getByLabel(name, { exact: true })
    await page.goto(process.env.TERRA_TEST_STUDIO || 'http://127.0.0.1:4325/')
    await click(quote ? /^Instant quote/ : /^Contact/)
    await click('Delivery')
    await page.getByRole('radio', { name: 'Terra Desk and email' }).check()
    const toggle = label('Collect a one-time payment')
    assert(!(await toggle.isChecked()))
    await toggle.check()
    if (!quote) {
      await label('Fixed price').fill('0')
      await page
        .getByText(/Set a price of at least/)
        .first()
        .waitFor()
      await label('Fixed price').fill('25.50')
    }
    assert.equal(await label('Payment environment').inputValue(), 'test')
    await label('Payment provider').selectOption('paypal')
    assert.equal(await page.frameLocator('iframe').locator('[data-terra-provider]').count(), 0)
    await label('Payment provider').selectOption('both')
    await page.frameLocator('iframe').locator('[data-terra-provider]').waitFor()
    await label('Payment environment').scrollIntoViewIfNeeded()
    await page.screenshot({ path: 'test-results/' + mode + '.png' })
    await click('Install')
    await label('Installation folder').fill('test-' + mode)
    for (const php of [true, false]) {
      await label('Server platform').selectOption(php ? 'php' : 'node')
      const wait = page.waitForEvent('download')
      await click('Download ZIP')
      const path = 'test-results/' + (php ? 'php-' : '') + mode + '.zip'
      await (await wait).saveAs(path)
      const files = unzipSync(await readFile(path))
      const pub = php ? 'public_html/test-' + mode + '/' : 'public/'
      assert(files['PAYMENTS.md'])
      const cfg = strFromU8(
        files[php ? 'terra-forms-private/test-' + mode + '/config.example.php' : '.env.example'],
      )
      assert.match(cfg, /STRIPE_SECRET_KEY/)
      assert.match(cfg, /PAYPAL_CLIENT_SECRET/)
      const tab = await browser.newPage({ viewport: { width: 370, height: 815 } })
      tab.on('pageerror', (e) => errors.push(e.message))
      tab.setDefaultTimeout(5000)
      const base = 'https://example.org/'
      let payload
      const secret = 'a'.repeat(64)
      const returns = []
      await tab.route('**/*', (r) => {
        const url = new URL(r.request().url())
        assert.equal(url.origin, 'https://example.org')
        if (url.search === '?start') return r.fulfill({ json: { proof: 'test', delay: 0 } })
        if (url.search === '?payment=return') {
          returns.push(r.request().postDataJSON())
          return r.fulfill({
            json: { paid: true, success: 'Paid and delivered', total: 'GBP 25.50' },
          })
        }
        if (r.request().method() === 'POST') {
          payload = r.request().postDataJSON()
          return r.fulfill({
            json: {
              checkout: 'https://www.sandbox.paypal.com/checkoutnow',
              total: quote ? 'GBP 500.00' : 'GBP 25.50',
              live: false,
            },
          })
        }
        const key =
          url.pathname === '/'
            ? php
              ? 'terra-forms-private/test-' + mode + '/page.html'
              : 'public/index.html'
            : pub + url.pathname.slice(1)
        return files[key]
          ? r.fulfill({
              contentType: key.endsWith('js') ? 'text/javascript' : 'text/html',
              body: strFromU8(files[key]),
            })
          : r.abort()
      })
      await tab.goto(base)
      await tab.locator('[name=name]').fill('Test visitor')
      await tab.locator('[name=email]').fill('visitor@example.org')
      if (quote) await tab.locator('[name=package]').selectOption('Landing page')
      else await tab.locator('[name=details]').fill('Test checkout')
      await tab.locator('[data-terra-provider]').selectOption('paypal')
      await tab.locator('[data-terra-submit]').click()
      await tab.getByRole('link', { name: /Test payment .*PayPal/ }).waitFor()
      assert.equal(payload.provider, 'paypal')
      assert(!('amount' in payload))
      assert(await tab.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
      const ref = '#' + payload.submissionId + '.' + secret
      const params = '?token=TESTORDER&PayerID=BUYER'
      for (const suffix of [ref, params + ref, ref + params, ref + '&token=TESTORDER']) {
        await tab.goto('about:blank')
        await tab.goto(base + 'checkout.html' + suffix)
        await tab.getByText('Paid and delivered').waitFor()
        assert.deepEqual(returns.at(-1), { id: payload.submissionId, secret })
      }
      await tab.goto('about:blank')
      await tab.goto(base + 'checkout.html#cancel' + params)
      await tab.getByText('Checkout cancelled').waitFor()
      await tab.goto('about:blank')
      await tab.goto(base + 'checkout.html#' + payload.submissionId + '.bad' + params)
      await tab.getByText('Check your payment', { exact: true }).waitFor()
      assert.equal(returns.length, 4)
      await tab.close()
    }
    await page.close()
  }
  assert.deepEqual(errors, [])
  console.log('Payment builder, mobile checkout, return and PHP/Node packages passed.')
} finally {
  await browser.close()
}
