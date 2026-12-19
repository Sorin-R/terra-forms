// Only local HTML and mocked responses. No customer requests or mail.
import { chromium } from '@playwright/test'
import assert from 'node:assert/strict'

const browser = await chromium.launch({ channel: 'chrome' })
try {
  const page = await browser.newPage()
  const target = 'https://terraconnect.co.uk/terra-forms-installation/'
  const posts = []
  await page.route('**/*', async route => {
    const req = route.request()
    const url = new URL(req.url())
    if (url.pathname === '/website-quote/submit.php' && req.method() === 'POST') {
      if (url.search === '?start=1') return route.fulfill({ json: { delay: 0, proof: 'fixture' } })
      posts.push(req.postDataJSON())
      return route.fulfill({ json: { received: posts.length > 1 } })
    }
    if (!req.url().startsWith(target)) return route.abort()
    const file = url.pathname.split('/').pop() || 'index.html'
    assert(['style.css', 'request.js', 'index.html'].includes(file))
    return route.fulfill({path:'examples/installation-request/' + file})
  })
  await page.goto(target)
  for (const width of [1366, 375, 320]) {
    await page.setViewportSize({width, height:900})
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
    if (width === 1366) await page.screenshot({path:'test-results/install-quote.png', fullPage:true})
  }
  await page.getByLabel('First name').fill('Test')
  await page.getByLabel('Last name').fill('Visitor')
  await page.getByLabel('Email address').fill('visitor@example.org')
  await page.getByLabel('Website').fill('example.org')
  const send = page.getByRole('button', {name:/Request a quote/})
  await send.click()
  await page.getByText(/couldn’t confirm/).waitFor()
  assert.equal(await page.getByLabel('First name').inputValue(), 'Test')
  await send.click()
  await page.getByText(/has been received/).waitFor()
  assert.equal(posts.length, 2)
  assert.equal(posts[0].submissionId, posts[1].submissionId)
  assert.equal(posts[0].answers.email, 'visitor@example.org')
  assert.equal(posts[0].answers.service, 'Other')
  assert.match(posts[0].answers.details, /Terra Forms .*installation quote/)
  assert.equal(posts[0].proof, 'fixture')
  assert.equal(posts[0].website_check, '')
  assert(await send.isHidden())
  console.log('Installation request checks passed on desktop and mobile, including retry and confirmation.')
} finally { await browser.close() }
