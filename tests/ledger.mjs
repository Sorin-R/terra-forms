// Exercise the exact private panel bundled in each download without connecting to a merchant.
import { chromium } from '@playwright/test'
import { unzipSync, strFromU8 } from 'fflate'
import { readFileSync } from 'node:fs'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
const browser = await chromium.launch({ channel: 'chrome' })
try {
  for (const php of [true, false]) {
    const p = await browser.newPage({ viewport: { width: php ? 390 : 980, height: 920 } })
    const pack = unzipSync(readFileSync('test-results/' + (php ? 'php-' : '') + 'payment.zip'))
    const html = strFromU8(pack[(php ? 'terra-forms-private/test-payment/' : '') + 'maintain.html'])
    const endpoint = 'https://forms.example.org/' + (php ? 'test-payment/maintain.php' : 'maintain')
    const rows = Array.from({ length: 9 }, (_, i) => ({
      id: i ? randomUUID() : 'aded8872-3a1f-43fd-a560-010aad22ee05',
      created: Date.now() - i * 1800000,
      provider: i % 2 ? 'stripe' : 'paypal',
      total: i ? 'GBP 25.50' : 'GBP 50.00',
      status: i ? 'delivered' : 'pending',
      delivery: 'both',
      forwarded: true,
      sent: !!i,
      live: false,
    }))
    let retries = 0
    const errors = []
    p.on('pageerror', (e) => errors.push(e.message))
    await p.route('**/*', async (route) => {
      const req = route.request()
      if (req.url() !== endpoint) return route.abort()
      if (req.method() === 'GET') return route.fulfill({ contentType: 'text/html', body: html })
      const { action, id } = req.postDataJSON()
      if (action === 'status') return route.fulfill({ json: { registered: true } })
      if (action === 'login')
        return route.fulfill({ json: { session: 'test-only', vaultKey: 'test-vault' } })
      if (action === 'logout') return route.fulfill({ json: { ok: true } })
      if (action === 'open')
        return route.fulfill({
          json: {
            manager: 1,
            title: 'Consultation booking',
            delivery: 'both',
            revision: '0123456789',
            summary: 'Consultation booking',
            payments: true,
          },
        })
      if (action === 'links') return route.fulfill({ json: { vault: '' } })
      if (action === 'activity') return route.fulfill({ json: { rows: [], keep: false } })
      if (action === 'payments') return route.fulfill({ json: { rows } })
      if (id !== rows[0].id) return route.abort()
      if (action === 'verifyPayment') rows[0].status = 'held'
      else if (action === 'retryDelivery') {
        rows[0].sent = true
        retries++
        rows[0].status = 'delivered'
      } else return route.abort()
      return route.fulfill({ json: { row: rows[0] } })
    })
    p.setDefaultTimeout(6500)
    const click = (name) => p.getByRole('button', { name, exact: true }).click()
    await p.goto(endpoint)
    assert(!(await p.locator('#ledger').isVisible()))
    await p.getByLabel('Administrator email').fill('admin@example.org')
    await p.locator('#pass').fill('fixture-only-passphrase')
    await click('Sign in')
    await click('View payments')
    await click('Next')
    await p.getByText('Page 2 of 2').waitFor()
    await click('Previous')
    await click('Pending · 1')
    const search = p.getByLabel('Search payment references')
    await search.fill('ADED8872')
    await click('All · 1')
    await p.getByText('Payment unconfirmed', { exact: true }).waitFor()
    assert.equal(await p.locator('article').count(), 1)
    const states = []
    const snapshot = async () =>
      states.push(await p.locator('article').evaluate((el) => el.outerHTML))
    await snapshot()
    await click('Check payment')
    await p.getByText('Paid · Awaiting delivery', { exact: true }).waitFor()
    assert(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
    await p.getByText('Terra Desk received · Email unconfirmed').waitFor()
    await snapshot()
    await p
      .locator('#ledger')
      .screenshot({ path: 'test-results/ledger-' + (php ? 'mobile' : 'desktop') + '.png' })
    p.once('dialog', (d) => d.dismiss())
    await click('Retry delivery')
    assert.equal(retries, 0)
    p.once('dialog', (d) => d.accept())
    await click('Retry delivery')
    await p.getByText('Paid · Delivered', { exact: true }).waitFor()
    await p.getByText('Terra Desk received · Email accepted').waitFor()
    await snapshot()
    assert.equal(retries, 1)
    if (!php) {
      // Document the synthetic example using the actual rendered transaction cards.
      const guide = await browser.newPage({ viewport: { width: 680, height: 700 } })
      const css = await p.locator('style').first().textContent()
      const steps = [
        [
          'Check payment',
          'The customer closed PayPal. Look up the reference and check the status.',
        ],
        [
          'Retry the missing email',
          'Terra Desk has the booking. Check your mailbox before retrying delivery.',
        ],
        [
          'Confirm delivery',
          'The mail server accepted the email. The existing Desk entry is unchanged.',
        ],
      ]
      await guide.setContent(
        '<meta charset="utf-8"><style>' +
          css +
          'body{padding:18px}main{padding:24px 28px}h1{font-size:24px}h2{margin-top:18px}#ledger p{margin-bottom:6px}#orders article{padding:12px 16px} .orderBottom{min-height:36px}</style><main id="ledger"><small>TERRA FORMS / TEST EXAMPLE</small><h1>One booking, one £50 payment</h1><div id="orders">' +
          steps
            .map(
              ([title, copy], i) =>
                '<h2>' + (i + 1) + '. ' + title + '</h2><p>' + copy + '</p>' + states[i],
            )
            .join('') +
          '</div></main>',
      )
      await guide.screenshot({ path: 'test-results/payment-example.png', fullPage: true })
      await guide.close()
    }
    await click('Refresh')
    await p.getByText('Paid · Delivered', { exact: true }).waitFor()
    await search.fill('stripe')
    assert.equal(await p.locator('article').count(), 4)
    await click('Lock')
    await p.getByLabel('Administrator email').waitFor()
    assert(!(await p.locator('#ledger').isVisible()))
    assert.deepEqual(errors, [])
    await p.close()
  }
  console.log('Payment history mobile and desktop checks passed.')
} finally {
  await browser.close()
}
