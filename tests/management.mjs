import { chromium } from '@playwright/test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { unzipSync, strFromU8 } from 'fflate'
const browser = await chromium.launch({ channel: 'chrome' })
try {
  const p = await browser.newPage({ viewport: { width: 1280, height: 900 } })
  p.setDefaultTimeout(7000)
  const issues = []
  p.on('pageerror', (e) => issues.push(e.message))
  p.on('dialog', (d) => d.accept())
  const click = (name) => p.getByRole('button', { name, exact: typeof name === 'string' }).click()
  const grab = async (name, file) => {
    const wait = p.waitForEvent('download')
    await click(name)
    const item = await wait
    await item.saveAs('test-results/' + file)
    return readFile('test-results/' + file)
  }
  const label = (name) => p.getByLabel(name, { exact: true })
  await p.goto(process.env.TERRA_TEST_STUDIO || 'http://127.0.0.1:4325/')
  await click(/^Contact/)
  await label('Form title').fill('Website enquiries')
  await click('Save draft')
  await label('Form title').fill('Website contact')
  await click('Save draft')
  await click('← Forms')
  await click('Duplicate')
  await click('Save draft')
  await click('← Forms')
  assert.equal(await p.locator('.libraryCard').count(), 2)
  await p.screenshot({ path: 'test-results/library.png' })
  await p.setViewportSize({ width: 360, height: 790 })
  assert(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  await p.setViewportSize({ width: 1280, height: 900 })
  await click('History (1)')
  await click('Restore')
  assert.equal(await label('Form title').inputValue(), 'Website enquiries')
  await click('Install')
  await label('Installation folder').fill('test-manage')
  for (const php of [true, false]) {
    await label('Server platform').selectOption(php ? 'php' : 'node')
    const name = (php ? 'php-' : '') + 'manage'
    const files = unzipSync(await grab('Download ZIP', name + '.zip'))
    const code = strFromU8(files['MAINTENANCE-CODE.txt']).trim()
    assert.match(code, /^[a-f0-9]{64}$/)
    for (const [k, v] of Object.entries(files))
      if (k !== 'MAINTENANCE-CODE.txt') assert(!strFromU8(v).includes(code))
    await click('Fields')
    await label('Form title').fill('Updated enquiry')
    await click('Install')
    await p.getByText('Update an installed form', { exact: true }).click()
    const raw = await grab('Generate update', name + '.json')
    assert(!raw.toString().includes(code))
    const q = JSON.parse(JSON.parse(raw).payload).project
    assert.equal(q.formId, JSON.parse(strFromU8(files['project.json'])).formId)
    await click('Fields')
    await label('Form title').fill('Website enquiries')
    await click('Install')
  }
  assert.deepEqual(issues, [])
  console.log(
    'Management checks passed. Draft history, duplicate, restore, phone layout, private maintenance codes and update downloads.',
  )
} finally {
  await browser.close()
}
await import('./price.mjs')
await import('./gallery.mjs')
await import('./pdf.mjs')
await import('./payments.mjs')
await import('./ledger.mjs')
