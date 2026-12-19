import assert from 'node:assert/strict'
import { createServer } from 'node:http'
export async function checkEmbed(page, addresses) {
  const dialog = page.locator('#embedDialog')
  const open = (url) =>
    page
      .locator('#results .tile')
      .filter({ hasText: url })
      .getByRole('button', { name: 'Embed form' })
      .click()
  const button = (name) => dialog.getByRole('button', { name, exact: true })
  const preview = page.frameLocator('#embedPreview')
  const posts = []
  const track = (r) => {
    if (r.method() === 'POST' && /submit/.test(r.url())) posts.push(r.url())
  }
  page.on('request', track)
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write'])
  const codes = []
  for (const url of addresses) {
    console.log('Checking embed', url)
    await open(url)
    const link = new URL('./', url).href
    await preview.locator('form[data-terra-bound]').waitFor({ timeout: 22000 })
    await preview.locator('form h1').waitFor()
    assert.equal(await dialog.locator('#embedLink').inputValue(), link)
    const code = await dialog.locator('#embedCode').inputValue()
    codes.push(code)
    assert(code.includes('src="' + link + '"') && code.includes('terra-forms:height'))
    assert(!/maintain|tf-preview|SMTP|MAINTENANCE-CODE|nonce=/i.test(code))
    if (url === addresses[0]) {
      await page.waitForTimeout(750)
      await page.screenshot({ path: 'test-results/embed-desktop.png' })
      await button('Copy embed code').click()
      await page.getByText('Embed code copied.', { exact: true }).waitFor()
      assert.equal(
        (await page.evaluate(() => navigator.clipboard.readText())).replaceAll('\r', ''),
        code,
      )
      await button('Copy direct link').click()
      await page.getByText('Direct link copied.', { exact: true }).waitFor()
      assert.equal(await page.evaluate(() => navigator.clipboard.readText()), link)
      const select = dialog.locator('#embedPlatform')
      for (const opt of [
        'WordPress',
        'Elementor',
        'Hostinger Website Builder',
        'Wix',
        'Shopify',
        'Custom HTML',
      ]) {
        await select.selectOption(opt)
        assert.equal(await dialog.locator('#embedSteps li').count(), 2)
        assert.match(await dialog.locator('#embedHelp').getAttribute('href'), /^https:\/\//)
      }
      await dialog.locator('#fitHeight').uncheck()
      assert(!(await dialog.locator('#embedCode').inputValue()).includes('<script>'))
      await dialog.locator('#fitHeight').check()
      await button('Mobile').click()
      assert((await dialog.locator('#embedPreview').boundingBox()).width <= 375)
      await page.setViewportSize({ width: 360, height: 780 })
      assert(await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth))
      await page.screenshot({ path: 'test-results/embed-mobile.png' })
      await page.setViewportSize({ width: 1300, height: 940 })
      await button('Desktop').click()
      await preview
        .locator('form')
        .evaluate((el) => el.dispatchEvent(new Event('submit', { cancelable: true })))
      await preview.getByText('Preview only. No answers were sent.').waitFor()
    }
    await page.keyboard.press('Escape')
    await dialog.waitFor({ state: 'hidden' })
  }
  assert.deepEqual(posts, [])
  page.off('request', track)
  // A third origin hosts two embeds, including a linked form. No real submissions.
  const site = await page.context().browser().newPage()
  const server = createServer((req, res) => {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
    res.end('<!doctype html>' + codes[0] + codes[2])
  })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  try {
    site.setDefaultTimeout(20000)
    await site.route(/^https?:\/\/(?!127\.0\.0\.1:)/, (route) => route.abort())
    await site.route(/\/submit(\.php)?\?start$/, (route) =>
      route.fulfill({ json: { proof: 'test' } }),
    )
    await site.goto('http://127.0.0.1:' + server.address().port + '/')
    const frames = site.locator('iframe')
    assert.equal(await frames.count(), 2)
    await site.waitForFunction(() =>
      [...document.querySelectorAll('iframe')].every((f) => f.style.height),
    )
    const first = frames.first(),
      second = frames.last()
    const h = await first.evaluate((f) => f.style.height)
    const other = await second.evaluate((f) => f.style.height)
    const body = site.frameLocator('iframe').first().locator('body')
    await body.evaluate((el) => (el.style.paddingBottom = '800px'))
    await site.waitForFunction(() => parseInt(document.querySelector('iframe').style.height) > 800)
    assert.equal(await second.evaluate((f) => f.style.height), other)
    await body.evaluate((el) => (el.style.paddingBottom = ''))
    await site.waitForFunction((old) => document.querySelector('iframe').style.height === old, h)
    const textarea = site.frameLocator('iframe').first().locator('textarea').first()
    await textarea.evaluate((el) => (el.style.height = '650px'))
    await site.waitForFunction(() => parseInt(document.querySelector('iframe').style.height) > 650)
    await textarea.evaluate((el) => (el.style.height = ''))
    await site.waitForFunction((old) => document.querySelector('iframe').style.height === old, h)
    await first.evaluate((f) => {
      const data = { type: 'terra-forms:height', height: 1777 }
      for (const [source, origin] of [
        [window, new URL(f.src).origin],
        [f.contentWindow, 'https://invalid.example'],
      ])
        window.dispatchEvent(new MessageEvent('message', { data, source, origin }))
    })
    assert.equal(await first.evaluate((f) => f.style.height), h)
  } finally {
    server.close()
    await site.close()
  }
  console.log(
    'Embedding passed for PHP, Node, payment, responsive resize, origin filtering, copy and isolated previews.',
  )
}
