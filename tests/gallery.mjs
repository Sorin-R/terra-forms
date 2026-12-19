import { chromium } from '@playwright/test'
import assert from 'node:assert/strict'
import { readFile, mkdir } from 'node:fs/promises'
const browser = await chromium.launch({ channel: 'chrome' })
try {
  await mkdir('test-results', { recursive: true })
  const page = await browser.newPage({ viewport: { width: 1350, height: 990 } })
  const errors = []
  page.on('dialog', (d) => d.accept())
  page.on('pageerror', (e) => errors.push(e.message))
  page.setDefaultTimeout(7500)
  const click = (name) => page.getByRole('button', { name, exact: true }).click()
  await page.goto(process.env.TERRA_TEST_STUDIO || 'http://127.0.0.1:4325/')
  await click('Browse templates')
  await page.evaluate(() => document.fonts.ready)
  await page.screenshot({ path: 'test-results/gallery.png' })
  assert.equal(await page.locator('.gallery .libraryCard').count(), 12)
  await click('Quotes')
  assert.equal(await page.locator('.gallery .libraryCard').count(), 4)
  await page.getByLabel('Search templates').fill('catering')
  assert.equal(await page.locator('.gallery .libraryCard').count(), 1)
  await page.setViewportSize({ width: 360, height: 800 })
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  await page.screenshot({ path: 'test-results/gallery-mobile.png' })
  await click('Preview')
  const frame = page.frameLocator('[title="Template preview"]')
  await frame.locator('[name=guests]').fill('10')
  await frame.getByText('Estimated total · GBP 325.00').waitFor()
  await click('Back to gallery')
  await click('All')
  await page.getByLabel('Search templates').fill('')
  await page.setViewportSize({ width: 1360, height: 870 })
  const names = await page.locator('.gallery .cardOpen strong').allTextContents()
  const ids = new Set()
  for (const name of names) {
    await click('Use template ' + name)
    const waiting = page.waitForEvent('download')
    await click('Export JSON')
    const project = JSON.parse(await readFile(await (await waiting).path(), 'utf8'))
    assert.equal(project.form.title, name)
    assert.equal(project.form.delivery, 'email')
    ids.add(project.formId)
    await click('← Forms')
    await click('Browse templates')
  }
  assert.equal(ids.size, 12)
  assert.deepEqual(errors, [])
  console.log(
    '12 gallery templates passed. Search, filters, interactive mobile preview, unique editable projects and JSON downloads.',
  )
} finally {
  await browser.close()
}
