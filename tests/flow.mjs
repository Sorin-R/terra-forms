import assert from 'node:assert/strict'
import { chromium } from '@playwright/test'
import { mkdir, readFile } from 'node:fs/promises'
import { unzipSync, strFromU8 } from 'fflate'

const origin = process.env.TERRA_TEST_STUDIO || 'http://127.0.0.1:4325'
const dir = 'test-results'
await mkdir(dir, { recursive: true })
const browser = await chromium.launch({ channel: 'chrome' })
const errors = []
const check = async (page, preview, requests = []) => {
  const button = (name) => page.getByRole('button', { name, exact: true })
  const field = (name) => page.locator('[name="' + name + '"]')
  await button('Next').waitFor()
  await button('Next').click()
  assert(await field('name').isVisible())
  await field('name').fill('Taylor')
  assert.equal(await page.locator('output[role="status"]').textContent(), '')
  await field('email').fill('visitor@example.org')
  await field('service').selectOption('Website development')
  if (preview) await page.locator('form').screenshot({ path: dir + '/steps-preview.png' })
  await button('Next').click()
  await field('budget').waitFor()
  assert(await page.getByText(/Step 2 of 3/).isVisible())
  await button('Next').click()
  assert(await field('budget').isVisible())
  await field('budget').fill('Private budget')
  await button('Next').click()
  assert(await field('timeline').isVisible())
  await field('timeline').fill('Private timeline')
  await button('Back').click()
  assert.equal(await field('budget').inputValue(), 'Private budget')
  await button('Back').click()
  await field('service').selectOption('Consultation')
  await button('Next').click()
  assert(await field('budget').isHidden())
  assert(await field('timeline').isHidden())
  assert(await page.getByText(/Step 2 of 2/).isVisible())
  await field('details').fill('New project')
  assert.equal(requests.length, 0)
  await button('Send enquiry').click()
  if (preview) await page.getByText(/Preview complete/).waitFor()
  else {
    await page.getByText(/Thank you/).waitFor()
    assert.equal(requests.length, 1)
    assert.deepEqual(requests[0].answers, {
      name: 'Taylor',
      email: 'visitor@example.org',
      service: 'Consultation',
      details: 'New project',
    })
    assert(await field('name').isVisible())
  }
}
try {
  const page = await browser.newPage({ viewport: { width: 1350, height: 930 } })
  page.setDefaultTimeout(8000)
  page.on('pageerror', (e) => errors.push(e.message))
  const click = (name) =>
    page.getByRole('button', { name, exact: typeof name === 'string' }).click()
  await page.goto(origin)
  await click(/^Quote request/)
  await click(/^Budget/)
  await page.getByLabel('Required', { exact: true }).check()
  await click('Done')
  await click(/Steps & logic/)
  await click('Start step before Budget')
  await click('Start step before Timeline')
  for (const [n, label] of ['Contact', 'Pricing', 'Project'].entries())
    await page.getByLabel('Step ' + (n + 1) + ' name').fill(label)
  await page.locator('.flowLine button').filter({ hasText: 'Budget' }).click()
  await click('Add rule')
  assert.equal(await page.getByLabel('Source field 1').inputValue(), 'service')
  await page.getByLabel('Rule value 1').selectOption('Website development')
  await page.locator('aside').screenshot({ path: dir + '/logic.png' })
  await page.locator('.flowLine button').filter({ hasText: 'Timeline' }).click()
  await click('Add rule')
  await page.getByLabel('Comparison 1').selectOption('filled')
  await page.setViewportSize({ width: 360, height: 820 })
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  await page.locator('aside').screenshot({ path: dir + '/logic-mobile.png' })
  await page.setViewportSize({ width: 1350, height: 930 })
  await check(page.frameLocator('iframe'), true)
  await click('Delivery')
  await page.getByLabel('Existing website origin').fill('https://www.example.com')
  await click('Install')
  await page.getByLabel('Installation folder', { exact: true }).fill('test-flow')
  await page
    .getByRole('combobox', { name: 'Code format' })
    .selectOption({ label: 'Use my existing form' })
  for (const php of [true, false]) {
    await page.getByLabel('Server platform', { exact: true }).selectOption(php ? 'php' : 'node')
    const pending = page.waitForEvent('download')
    await click('Download ZIP')
    const path = dir + '/' + (php ? 'php-' : '') + 'flow.zip'
    await (await pending).saveAs(path)
    const files = unzipSync(await readFile(path))
    const root = php ? 'public_html/test-flow/' : 'public/'
    const base = 'https://forms.example.com' + (php ? '/test-flow/' : '/')
    const submit = base + (php ? 'submit.php' : 'submit')
    for (const mapped of [false, true]) {
      const tab = await browser.newPage({ viewport: { width: mapped ? 360 : 1024, height: 800 } })
      tab.setDefaultTimeout(6000)
      tab.on('pageerror', (e) => errors.push(e.message))
      const sent = []
      const headers = {
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Headers': 'content-type',
        'Access-Control-Allow-Methods': 'POST',
      }
      await tab.route('**/*', (route) => {
        const req = route.request(),
          url = req.url()
        if (url === base)
          return route.fulfill({
            contentType: 'text/html',
            body: strFromU8(
              files[php ? 'terra-forms-private/test-flow/page.html' : root + 'index.html'],
            ),
          })
        if (url === base + 'form.js')
          return route.fulfill({
            contentType: 'text/javascript',
            body: strFromU8(files[root + 'form.js']),
          })
        if (url === 'https://www.example.com/')
          return route.fulfill({
            contentType: 'text/html',
            body:
              '<form id="contact-form"><input name="name"><input type="email" name="email"><input name="phone"><input name="company"><select name="service"><option></option><option>Website development</option><option>Consultation</option></select><input name="budget"><input name="timeline"><textarea name="details"></textarea><button>Send enquiry</button></form>' +
              strFromU8(files['install.txt']),
          })
        if (url === submit + '?start')
          return route.fulfill({ headers, json: { delay: 0, proof: 'testing' } })
        if (url === submit) {
          if (req.method() === 'POST') sent.push(req.postDataJSON())
          return route.fulfill({ headers, json: { received: true } })
        }
        return route.abort()
      })
      await tab.goto(mapped ? 'https://www.example.com/' : base)
      await check(tab, false, sent)
      await tab.close()
    }
  }
  assert.deepEqual(errors, [])
  console.log(
    'Flow checks passed for preview, PHP, Node, mapped forms, validation, Back, skipped steps and hidden answers.',
  )
} catch (e) {
  console.error(errors)
  throw e
} finally {
  await browser.close()
}
