// Exercise the production bundle with offline APIs and a disposable browser profile.
import financials from '../public/fundamentals.json' with { type: 'json' }
import { preview } from 'vite'
import { chromium } from 'playwright-core'
import assert from 'node:assert/strict'

const server = await preview({ preview: { host: '127.0.0.1', port: 4184, strictPort: true } })
const url = server.resolvedUrls.local[0]
let browser
try {
  browser = await chromium.launch(
    process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: 'chrome' },
  )
  const page = await browser.newPage({ viewport: { width: 390, height: 840 }, locale: 'ja-JP' })
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.setDefaultTimeout(12000)
  await page.clock.setFixedTime(new Date('2026-12-17T02:00:00Z'))
  const expected = {
    '505A': ['2026-05-31', 32],
    '559A': ['2026-06-30', 21.44],
    '598A': ['2026-06-30', 3],
    '604A': ['2026-07-31', 20],
  }
  const codes = Object.keys(expected)
  await page.addInitScript((codes) => {
    if (!location.protocol.startsWith('http') || localStorage.kohaito_v1) return
    localStorage.kohaito_v1 = JSON.stringify({
      hold: Object.fromEntries(codes.map((c) => [c, { qty: 10 }])),
      favs: [],
    })
  }, codes)
  let limitCalls = 0,
    reads = 0
  await page.route('**/*', async (r) => {
    const request = r.request(),
      target = new URL(request.url())
    if (target.hostname === 'api.zenithcode.net') {
      assert.equal(target.pathname, '/stable/usage')
      if (request.method() === 'GET') limitCalls++
      return r.fulfill({
        status: request.method() === 'OPTIONS' ? 200 : 429,
        headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'x-api-key' },
        json: {},
      })
    }
    if (target.origin !== new URL(url).origin) return r.abort()
    if (target.pathname.startsWith('/api/') || target.pathname === '/annual-dividends.json')
      return r.fulfill({ status: 503, json: {} })
    if (target.pathname === '/fundamentals.json') {
      if (++reads === 1) return r.fulfill({ status: 503, json: {} })
      // Keep this recovery test reproducible after a new fiscal year.
      const fixture = structuredClone(financials)
      for (const [code, [end, amount]] of Object.entries(expected)) {
        fixture.rows[code] = [end, 0, null, null, null, null, null, null, amount, null]
        delete fixture.yieldInputs[code]
      }
      return r.fulfill({ json: fixture })
    }
    return r.continue()
  })
  const click = (name) =>
    page.getByRole('button', { name, exact: true }).filter({ visible: true }).first().click()
  const fit = async () =>
    assert.ok(
      await page.evaluate(
        () =>
          document.body.scrollWidth <= innerWidth + 1 &&
          [...document.querySelectorAll('dialog')].every((d) => d.scrollWidth <= d.clientWidth + 1),
      ),
    )
  await page.goto(url + '#home', { waitUntil: 'networkidle', timeout: 40000 })
  await click('再読み込み')
  await page
    .getByText(/うち暫定/)
    .first()
    .waitFor({ state: 'attached' })
  assert.equal(reads, 2)
  assert.equal(await page.getByText('再読み込み').count(), 0)
  const count = () => page.locator('*').count()
  const before = await count()
  for (let i = 0; i < 10; i++) await click('次へ')
  const after = await count()
  assert.equal(await page.locator('.mobileitem').count(), 50)
  assert.equal(await page.locator('.stocktable').count(), 0)
  assert.equal(await page.getByLabel('表示する順位').inputValue(), '10')
  assert.ok(after < before + 800)
  console.log('mobile DOM before/after 10 pages', before, after)
  await fit()
  await page.setViewportSize({ width: 1280, height: 850 })
  await page.locator('.stocktable').waitFor()
  assert.equal(await page.locator('.mobilelist').count(), 0)
  assert.equal(await page.locator('.stocktable tbody tr').count(), 50)
  await click('前へ')
  assert.equal(await page.getByLabel('表示する順位').inputValue(), '9')
  await fit()
  await click('絞り込み')
  await page.locator('select[aria-label="株主還元方針"]').selectOption('both')
  await click('適用する')
  await page.locator('.stocktable .ident').filter({ hasText: '4204' }).first().click()
  const policy = page.locator('dialog .policy')
  await policy.getByText('3.5%以上', { exact: true }).waitFor()
  assert.match(await policy.textContent(), /累進配当/)
  assert.match(await policy.locator('a').getAttribute('href'), /^https:\/\/www\.sekisui\.co\.jp\//)
  await fit()
  await page.setViewportSize({ width: 360, height: 780 })
  await page.locator('.mobilelist').waitFor()
  await fit()
  assert.ok(
    (await page.locator('.mobileitem .policy-badge').allTextContents()).every((text) =>
      /DOE.*累進配当/.test(text),
    ),
  )
  await click('閉じる')
  await click('条件を解除')
  const search = page.locator('input[aria-label="銘柄を検索"]').filter({ visible: true }).first()
  await search.fill('6036')
  await page.locator('.mobileitem .ident').first().click()
  await policy.getByText(/未確認/).waitFor()
  await click('閉じる')
  await search.fill('')
  await click('利回りだけ更新')
  await page.locator('dialog input[type=password]').fill('zenith_mock_no_external_calls')
  const start = page.getByRole('button', { name: '利回りの取得を開始' })
  await start.evaluate((button) => {
    button.click()
    button.click()
  })
  await page
    .getByText(/APIの上限/)
    .first()
    .waitFor()
  assert.equal(limitCalls, 1)
  assert.doesNotMatch(await page.locator('dialog').innerText(), /キーを確認してください/)
  await click('閉じる')
  await page.locator('a[href="#portfolio"]').filter({ visible: true }).first().click()
  await page.locator('.holdingrow').first().waitFor()
  assert.equal(await page.locator('.holdingrow').count(), 4)
  for (const [code, [end, amount]] of Object.entries(expected)) {
    const text = await page.locator('.holdingrow').filter({ hasText: code }).locator('.divnum').innerText()
    assert.ok(
      text.includes('実績 ' + amount + '円/株') && text.includes(end.slice(0, 7).replace('-', '/') + '期'),
      code + text,
    )
  }
  await fit()
  assert.deepEqual(errors, [])
  console.log('Browser recovery, pagination, policy and update checks passed')
} finally {
  await browser?.close()
  await server.close()
}
