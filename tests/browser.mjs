// Exercise the production bundle with offline APIs and a disposable browser profile.
import financials from '../public/fundamentals.json' with { type: 'json' }
import { buildThemes } from '../src/themes.js'
import reports from '../public/policy-reports.json' with { type: 'json' }
import { domestic } from '../src/universe.js'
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
  await page.clock.setFixedTime(new Date('2026-12-19T02:00:00Z'))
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
  let mode = 'limit',
    policyPages = 0
  let limitCalls = 0,
    reads = 0
  await page.route('**/*', async (r) => {
    const request = r.request(),
      target = new URL(request.url())
    if (target.hostname === 'api.zenithcode.net') {
      const headers = {
        'access-control-allow-origin': '*',
        'access-control-allow-headers': 'x-api-key',
        'access-control-expose-headers': 'X-Truncated, X-Next-Offset',
      }
      if (mode !== 'limit') {
        if (request.method() === 'OPTIONS') return r.fulfill({ status: 200, headers, json: {} })
        if (target.pathname === '/stable/usage')
          return r.fulfill({ headers, json: { tokens: { remaining: mode === 'low' ? 110 : 10000 } } })
        assert.equal(target.pathname, '/stable/dividend-policies')
        assert.equal(target.searchParams.get('status'), 'current')
        assert.equal(request.headers()['x-api-key'], 'zenith_mock_no_external_calls')
        const offset = Number(target.searchParams.get('offset'))
        assert.equal(offset, policyPages++ * 1000)
        const more = offset + 1000 < domestic.length
        return r.fulfill({
          headers: {
            ...headers,
            'X-Truncated': String(more),
            ...(more && { 'X-Next-Offset': String(offset + 1000) }),
          },
          json: domestic.slice(offset, offset + 1000).map((s) => ({
            symbol: s.code,
            policyStatus: 'current',
            doe: { value: 0.045 },
            progressivePolicy: 'explicit',
            summaryJa: 'ブラウザテスト専用',
          })),
        })
      }
      assert.equal(target.pathname, '/stable/usage')
      if (request.method() === 'GET') limitCalls++
      return r.fulfill({
        status: request.method() === 'OPTIONS' ? 200 : 429,
        headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'x-api-key' },
        json: {},
      })
    }
    if (target.origin !== new URL(url).origin) return r.abort()
    if (target.pathname === '/api/company' && target.searchParams.get('code') === '6036')
      return r.fulfill({
        json: {
          code: '6036',
          doc: reports.rows['6036'][1],
          themeTerms: { quantum: '量子通信', ai: 'untrusted' },
        },
      })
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
  await page.locator('dialog').getByRole('button', { name: '次世代太陽電池', exact: true }).click()
  await page.locator('select[aria-label="株主還元方針"]').selectOption('both')
  await click('適用する')
  await page.locator('.stocktable .ident').filter({ hasText: '4204' }).first().click()
  const policy = page.locator('dialog .policy')
  await policy.getByText('3.5%以上', { exact: true }).waitFor()
  assert.match(await policy.textContent(), /累進配当/)
  assert.match(
    await policy.locator('.policy-heading a').getAttribute('href'),
    /^https:\/\/www\.sekisui\.co\.jp\//,
  )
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
  const summary = buildThemes('2026-12-19')
  await search.fill('ロボット')
  assert.equal(await page.locator('.listing h2 .count').textContent(), summary.counts.robot + '銘柄')
  assert.equal(await page.locator('details.quicksearch[open]').count(), 0)
  await fit()
  await search.fill('')
  await click('AI')
  const currentBuild = page.waitForResponse('**/app-build.json')
  await click('全テーマ')
  assert.equal((await currentBuild).status(), 200)
  assert.equal(
    await page
      .locator('dialog .theme-options')
      .getByRole('button', { name: 'AI', exact: true })
      .locator('span')
      .textContent(),
    summary.counts.ai.toLocaleString('ja-JP'),
  )
  assert.equal(await page.getByRole('button', { name: '最新版を読み込む' }).count(), 0)
  await page
    .locator('dialog .theme-filter')
    .getByText(/一括調査/)
    .waitFor()
  await page.locator('dialog').getByRole('button', { name: 'ロボット', exact: true }).click()
  await page.getByLabel('選んだすべてのテーマに該当').check()
  await page.getByLabel('テーマとの関わり方').selectOption('product')
  await fit()
  await click('適用する')
  assert.equal(await page.locator('.mobileitem .ident').filter({ hasText: '8267' }).count(), 0)
  await page.locator('.mobileitem .ident').filter({ hasText: '6954' }).first().click()
  await page
    .locator('.theme-panel')
    .getByText(/フィジカルAI/)
    .first()
    .waitFor()
  await click('閉じる')
  await click('条件を解除')
  for (const [code, pattern, urlPattern] of [
    ['1301', /今回調べた資料では/, /^https:\/\/disclosure2dl\.edinet-fsa\.go\.jp\//],
    ['627A', /上場時資料/, /^https:\/\/www\.jpx\.co\.jp\//],
    ['620A', /AI-OCR/, /^https:\/\/www\.ohken\.co\.jp\//],
  ]) {
    await search.fill(code)
    await page.locator('.mobileitem .ident').filter({ hasText: code }).first().click()
    const panel = page.locator('dialog .theme-panel')
    await panel.getByText(pattern).first().waitFor()
    assert.match(await panel.locator('a').first().getAttribute('href'), urlPattern)
    await fit()
    await click('閉じる')
  }
  await search.fill('6036')
  await page.locator('.mobileitem .ident').first().click()
  await policy.getByText('中期目標45%').waitFor()
  await page
    .locator('.theme-panel')
    .getByText(/量子通信/)
    .first()
    .waitFor()
  assert.doesNotMatch(await page.locator('.theme-panel').innerText(), /untrusted/)
  await policy.getByText(/有報の「配当政策」/).waitFor()
  await click('閉じる')
  await search.fill('6758')
  await page.locator('.mobileitem .ident').first().click()
  await policy.getByText(/要約は未収録/).waitFor()
  await policy.getByText(/有報の「配当政策」/).waitFor()
  assert.match(
    await policy.getByText('有報PDF').getAttribute('href'),
    /^https:\/\/disclosure2dl\.edinet-fsa\.go\.jp\//,
  )
  await fit()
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
  mode = 'low'
  await click('方針を一括取得')
  await fit()
  const field = page.locator('dialog input[type=password]')
  await field.fill('zenith_mock_no_external_calls')
  await click('方針の取得を開始')
  await page
    .locator('dialog')
    .getByText(/利用枠が不足/)
    .waitFor()
  assert.equal(policyPages, 0)
  mode = 'full'
  await field.fill('zenith_mock_no_external_calls')
  await page.getByRole('button', { name: '方針の取得を開始' }).evaluate((button) => {
    button.click()
    button.click()
  })
  await page
    .locator('dialog')
    .getByText(/銘柄分取得しました/)
    .waitFor()
  assert.equal(policyPages, Math.ceil(domestic.length / 1000))
  await click('ランキングに戻る')
  await page.reload({ waitUntil: 'networkidle' })
  await search.fill('6758')
  await page.locator('.mobileitem .ident').first().click()
  await policy.getByText(/ブラウザテスト専用/).waitFor()
  await policy.getByText('4.5%', { exact: true }).waitFor()
  await click('閉じる')
  await search.fill('')
  await click('方針を一括取得')
  assert.equal(await page.locator('dialog input[type=password]').count(), 0)
  await click('ランキングに戻る')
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
  // A page kept open across a deployment should offer a user-initiated reload, even after an offline check.
  await page.locator('a[href="#home"]').filter({ visible: true }).first().click()
  await page.locator('.mobileitem button.fav[aria-pressed="false"]').first().click()
  await page.waitForFunction(() => JSON.parse(localStorage.kohaito_v1).favs.length > 0)
  await page.route('**/app-build.json', (r) => r.fulfill({ status: 503, json: {} }), { times: 1 })
  const offline = page.waitForResponse('**/app-build.json')
  await click('全テーマ')
  assert.equal((await offline).status(), 503)
  const robot = page.getByRole('dialog').getByRole('button', { name: 'ロボット', exact: true })
  await robot.click()
  const refresh = page.getByRole('button', { name: '最新版を読み込む' })
  assert.equal(await refresh.count(), 0)
  await page.route(
    '**/app-build.json',
    (r) => r.fulfill({ json: { 'index.html': { isEntry: true, file: 'assets/index-newRelease.js' } } }),
    { times: 1 },
  )
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
  await refresh.waitFor()
  assert.equal(await robot.getAttribute('aria-pressed'), 'true')
  await fit()
  const positions = () =>
    page.evaluate(() => {
      const { hold, favs } = JSON.parse(localStorage.kohaito_v1)
      return { hold, favs }
    })
  const saved = await positions()
  assert.equal(Object.keys(saved.hold).length, codes.length)
  await Promise.all([page.waitForEvent('load'), refresh.click()])
  assert.deepEqual(await positions(), saved)
  await click('全テーマ')
  await page.waitForLoadState('networkidle')
  assert.equal(await refresh.count(), 0)
  await fit()
  // A separate storage profile keeps the portfolio fixture independent from the recovery tests.
  const holdingsPage = await browser.newPage({ viewport: { width: 340, height: 840 }, locale: 'ja-JP' })
  holdingsPage.on('pageerror', (e) => errors.push(e.message))
  holdingsPage.setDefaultTimeout(12000)
  await holdingsPage.clock.setFixedTime(new Date('2026-12-19T02:00:00Z'))
  await holdingsPage.route('**/*', (r) => {
    const target = new URL(r.request().url())
    if (target.origin !== new URL(url).origin) return r.abort()
    if (target.pathname.startsWith('/api/')) return r.fulfill({ status: 503, json: {} })
    return r.continue()
  })
  await holdingsPage.addInitScript(() => {
    if (!location.protocol.startsWith('http') || localStorage.kohaito_v1) return
    const hold = {}
    for (const [code, name, sector, price, dps] of [
      ['5803', 'フジクラ', '非鉄金属', 4000, 40],
      ['1720', '東急建設', '建設業', 2000, 10],
      ['8267', 'イオン', '小売業', 3000, 30],
      ['1301', '極洋', '水産・農林業', 1000, 20],
    ])
      hold[code] = { qty: 100, entry: { name, sector, price, dps } }
    localStorage.kohaito_v1 = JSON.stringify({ hold, favs: ['4204'] })
  })
  await holdingsPage.goto(url + '#portfolio', { waitUntil: 'networkidle', timeout: 40000 })
  const jump = async (name, id) => {
    await holdingsPage.getByRole('button', { name, exact: true }).click()
    assert.equal(await holdingsPage.evaluate(() => document.activeElement.id), id)
  }
  await jump('テーマ別の構成', 'theme-allocation')
  const panel = holdingsPage.getByRole('region', { name: 'テーマ別の構成' })
  const ai = panel.locator('.exposure-row').filter({ hasText: /^AI/ })
  const share = () => ai.locator('.exposure-figures b').innerText()
  const changeMetric = (label) => panel.getByRole('button', { name: label, exact: true }).click()
  const role = panel.getByLabel('保有銘柄のテーマとの関わり方')
  const fits = async () =>
    assert.ok(
      await panel.evaluate(
        (el) => el.scrollWidth <= el.clientWidth + 1 && document.body.scrollWidth <= innerWidth + 1,
      ),
    )
  assert.equal(await share(), '90.0%')
  await ai.locator('.exposure-toggle').click()
  assert.match(await ai.locator('.exposure-breakdown').textContent(), /個別確認.*70.0%.*自動抽出.*20.0%/)
  assert.equal(await ai.locator('.exposure-member').count(), 3)
  await fits()
  await ai.getByRole('button', { name: /フジクラ/ }).click()
  await holdingsPage.getByRole('dialog').locator('.theme-panel').waitFor()
  await holdingsPage.getByRole('button', { name: '閉じる', exact: true }).click()
  await changeMetric('配当金')
  assert.equal(await share(), '80.0%')
  await changeMetric('銘柄数')
  assert.equal(await share(), '75.0%')
  await role.selectOption('reviewed')
  assert.equal(await share(), '50.0%')
  await role.selectOption('provider')
  assert.equal(await share(), '25.0%')
  await changeMetric('評価額')
  assert.equal(await share(), '40.0%')
  assert.equal(await ai.locator('.exposure-member').count(), 1)
  await panel.locator('.exposure-others summary').click()
  const reasons = await panel.locator('.exposure-others .exposure-members').innerText()
  assert.ok(reasons.includes('関わり方の条件外') && reasons.includes('調査範囲で関連未確認'))
  await role.selectOption('invest')
  assert.equal(await panel.locator('.exposure-row').count(), 0)
  await fits()
  await holdingsPage.setViewportSize({ width: 1280, height: 900 })
  await role.selectOption('')
  assert.equal(await share(), '90.0%')
  await fits()
  await jump('業種別の構成', 'sector-allocation')
  await verifyComparison(holdingsPage)
  await verifyDividendRisk(holdingsPage)
  await verifyIncomePlanner(holdingsPage)
  await holdingsPage.close()
  assert.deepEqual(errors, [])
  console.log(
    'Browser recovery, pagination, policy, update, portfolio themes, comparison, dividend risk and income planner checks passed',
  )
} finally {
  await browser?.close()
  await server.close()
}

// The comparison is a temporary view. No favourites or holding edits should be written.
async function verifyComparison(page) {
  const dialog = page.getByRole('dialog')
  const click = (name, root = dialog) => root.getByRole('button', { name, exact: true }).click()
  const dock = page.locator('.compare-dock button').first()
  const sheet = dialog.locator('.comparison-sheet')
  const search = dialog.getByLabel('比較する銘柄を検索')
  const codes = () => sheet.locator('.compare-code span').allTextContents()
  const state = () => page.evaluate(() => localStorage.kohaito_v1)
  const before = await state()
  const go = async (hash) =>
    page
      .locator('a[href="#' + hash + '"]')
      .filter({ visible: true })
      .first()
      .click()
  const choose = async (q) => {
    await search.fill(q)
    await dialog.locator('.compare-match').first().click()
  }
  await page.setViewportSize({ width: 340, height: 840 })
  await click('5803 を比較に追加', page)
  await click('比較バーを隠す', page)
  await click('銘柄比較を開く', page)
  assert.ok(await dialog.getByRole('button', { name: '2銘柄から比較' }).isDisabled())
  await click('保有中')
  assert.equal(await dialog.locator('.compare-match').count(), 4)
  await click('お気に入り')
  assert.equal(await dialog.locator('.compare-match').count(), 1)
  await dialog.locator('.compare-match').first().click()
  await click('2銘柄を比較')
  assert.deepEqual(await codes(), ['5803', '4204'])
  assert.ok(await sheet.evaluate((el) => el.scrollWidth <= el.clientWidth + 1))
  assert.match(await sheet.locator('tbody tr').first().innerText(), /予想/)
  assert.equal(await sheet.locator('.risk-badge').count(), 2)
  await click('配当・還元')
  assert.equal(await sheet.locator('.risk-badge').count(), 2)
  assert.match(await sheet.innerText(), /判定材料/)
  assert.ok((await sheet.innerText()).includes('累進配当'))
  assert.ok((await sheet.innerText()).includes('DOE'))
  await sheet.locator('.compare-name').first().click()
  await dialog.locator('.compare-detail').waitFor()
  await click('閉じる')
  await dialog.getByRole('table', { name: '配当・還元の比較' }).waitFor()
  await click('銘柄を追加')
  await search.fill('該当しない架空銘柄')
  assert.equal(await dialog.locator('.compare-match').count(), 0)
  await choose('住友電工')
  await choose('９４３２')
  await click('4銘柄を比較')
  await click('成長・財務')
  assert.deepEqual(await codes(), ['5803', '4204', '5802', '9432'])
  assert.ok(await sheet.evaluate((el) => el.scrollWidth > el.clientWidth))
  await sheet.evaluate((el) => {
    el.scrollTop = 310
    el.scrollLeft = 180
  })
  assert.ok(
    await sheet.evaluate((el) => {
      const rect = el.getBoundingClientRect()
      return (
        Math.abs(el.querySelector('thead th').getBoundingClientRect().top - rect.top) < 2 &&
        Math.abs(el.querySelector('tbody th').getBoundingClientRect().left - rect.left) < 2
      )
    }),
  )
  await click('閉じる')
  await click('1301 比較銘柄を入れ替える', page)
  assert.equal(await search.inputValue(), '1301')
  assert.ok(await dialog.locator('.compare-match').first().isDisabled())
  await click('9432 の選択を解除')
  await dialog.locator('.compare-match').first().click()
  await click('4銘柄を比較')
  assert.deepEqual(await codes(), ['5803', '4204', '5802', '1301'])
  await click('銘柄を入れ替え')
  assert.equal(await search.inputValue(), '')
  await click('4銘柄を比較')
  await click('1301 を比較から外す')
  await click('閉じる')
  await go('home')
  await page.getByLabel('銘柄を検索', { exact: true }).fill('9432')
  await page.locator('.mobileitem .compare-toggle').first().click()
  assert.equal(await dialog.count(), 0)
  await page.setViewportSize({ width: 1280, height: 860 })
  await dock.click()
  assert.deepEqual(await codes(), ['5803', '4204', '5802', '9432'])
  assert.ok(await sheet.evaluate((el) => el.scrollWidth <= el.clientWidth + 1))
  await click('全解除')
  await click('閉じる')
  assert.equal(await page.locator('.compare-dock').count(), 0)
  assert.equal(await state(), before)
}

async function verifyDividendRisk(page) {
  const dialog = page.getByRole('dialog')
  const click = (name, root = page) => root.getByRole('button', { name, exact: true }).click()
  const items = page.locator('.mobileitem')
  const state = () => page.evaluate(() => localStorage.kohaito_v1)
  const before = await state()
  await page.setViewportSize({ width: 320, height: 740 })
  await page.getByLabel('銘柄を検索', { exact: true }).fill('')
  await page.locator('.sortmobile select').selectOption('risk')
  assert.match(await items.first().innerText(), /減配予想/)
  const filter = async (value) => {
    await click('絞り込み')
    await dialog.getByLabel('減配危険度', { exact: true }).selectOption(value)
    await click('適用する', dialog)
  }
  await filter('forecast')
  assert.equal(await items.count(), 2)
  await items.first().locator('.risk-badge').click()
  assert.match(await dialog.locator('.cut-notice').innerText(), /前期実績.*→.*期予想/)
  assert.match(await dialog.locator('.cut-notice a').getAttribute('href'), /^https:\/\//)
  await click('閉じる', dialog)
  await click('条件を解除')
  await filter('high')
  await page.locator('.sortmobile select').selectOption('risk')
  assert.match(await items.first().locator('.risk-badge').innerText(), /点・高い/)
  await items.first().locator('.risk-badge').click()
  await dialog.locator('.risk-parts > summary').click()
  assert.equal(await dialog.locator('.risk-part').count(), 7)
  assert.match(await dialog.locator('.risk-parts').innerText(), /÷.*× 100/)
  assert.ok(await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth + 1))
  await click('閉じる', dialog)
  await click('条件を解除')
  await page.locator('a[href="#portfolio"]').filter({ visible: true }).first().click()
  const panel = page.getByRole('region', { name: '保有銘柄の減配リスク' })
  await panel.locator('.risk-position').first().waitFor()
  assert.equal(await panel.locator('.risk-position').count(), 4)
  await panel.getByRole('button', { name: /8267/ }).click()
  assert.match(await dialog.locator('.risk-detail').innerText(), /判定保留/)
  await click('閉じる', dialog)
  await panel.getByRole('button', { name: /減配・40点以上/ }).click()
  assert.equal(await panel.locator('.risk-position').count(), 0)
  assert.match(await panel.innerText(), /該当する銘柄はありません/)
  assert.ok(await page.evaluate(() => document.body.scrollWidth <= innerWidth + 1))
  assert.equal(await state(), before)
}

async function verifyIncomePlanner(page) {
  const dlg = page.getByRole('dialog')
  const click = (name, root = dlg) => root.getByRole('button', { name, exact: true }).click()
  const input = (name) => dlg.getByLabel(name, { exact: true })
  const state = () => page.evaluate(() => JSON.parse(localStorage.kohaito_v1))
  const before = await state()
  const calendar = '配当金受け取りカレンダー',
    sim = '配当金シミュレーション'
  await click(calendar, page)
  assert.equal(await dlg.locator('.month-grid button').count(), 12)
  assert.match(await dlg.innerText(), /2026年12月 〜 2027年11月/)
  assert.ok(await dlg.evaluate((el) => el.scrollWidth <= el.clientWidth + 1))
  await click('銘柄別設定')
  await dlg.getByRole('button', { name: /5803/ }).click()
  await click('手動で指定')
  await input('6月の配分').fill('4')
  await input('12月の配分').fill('6')
  await input('非課税株数（株）').fill('101')
  assert.ok(await dlg.getByRole('button', { name: '受取設定を保存' }).isDisabled())
  await click('全株を非課税')
  await click('受取設定を保存')
  await click('カレンダーに戻る')
  await click('手取り（概算）')
  await dlg.locator('.month-grid button').nth(6).click()
  assert.match(await dlg.getByRole('button', { name: /5803/ }).innerText(), /1,600円/)
  await click('閉じる')
  const settings = await state()
  assert.equal(settings.hold['5803'].receipt.exempt, 100)
  assert.equal(settings.hold['5803'].qty, before.hold['5803'].qty)
  await click(sim, page)
  assert.equal(
    await dlg.getByRole('button', { name: '自動（長期優先）', exact: true }).getAttribute('aria-pressed'),
    'true',
  )
  await input('運用期間（年）').fill('5')
  assert.equal(await input('増配率の適用期間').count(), 0)
  const result = await dlg.locator('.pay-plot > b').innerText()
  await dlg.locator('.income-growth summary').click()
  const lines = dlg.locator('.growth-line')
  assert.equal(await lines.count(), 4)
  assert.match(await lines.filter({ hasText: '5803' }).innerText(), /3年増配率/)
  assert.match(await lines.filter({ hasText: '1301' }).innerText(), /5年増配率/)
  assert.match(await lines.filter({ hasText: '8267' }).innerText(), /0%で試算/)
  assert.ok(await dlg.evaluate((el) => el.scrollWidth <= el.clientWidth + 1))
  assert.match(await lines.filter({ hasText: '5803' }).innerText(), /1株配当.*実績/)
  await click('試算条件を保存')
  await dlg.getByText('試算条件をこの端末に保存しました。').waitFor()
  await click('閉じる')
  assert.equal((await state()).simulation.growthMode, 'longest')
  assert.equal((await state()).simulation.growthYears, undefined)
  await click(sim, page)
  assert.equal(await input('運用期間（年）').inputValue(), '5')
  assert.equal(await dlg.locator('.pay-plot > b').innerText(), result)
  await click('一律入力')
  assert.equal(await dlg.locator('.income-growth').count(), 0)
  assert.equal(await input('年間増配率（%）').inputValue(), '0')
  await click('元本を指定')
  await input('初期投資額（円）').fill('1000000')
  await input('購入利回り（%）').fill('4')
  await input('年間増配率（%）').fill('0')
  await input('運用期間（年）').fill('1')
  await input('手取り配当を全額再投資する').check()
  assert.equal(await dlg.locator('.pay-plot > b').innerText(), '41,275円')
  await dlg.locator('.pay-result summary').click()
  assert.equal(await dlg.locator('.pay-notes tbody tr').count(), 2)
  assert.ok(await dlg.evaluate((el) => el.scrollWidth <= el.clientWidth + 1))
  await input('運用期間（年）').fill('0')
  assert.ok(await dlg.getByRole('button', { name: '試算条件を保存' }).isDisabled())
  await input('運用期間（年）').fill('2')
  await click('試算条件を保存')
  await dlg.getByText('試算条件をこの端末に保存しました。').waitFor()
  await click('閉じる')
  assert.deepEqual((await state()).hold, settings.hold)
  await page.reload({ waitUntil: 'networkidle' })
  await click(sim, page)
  assert.equal(await input('運用期間（年）').inputValue(), '2')
  assert.equal(await input('初期投資額（円）').inputValue(), '1000000')
  await click('閉じる')
  await click('5803 を編集', page)
  await dlg.locator('input[name=qty]').fill('50')
  await click('変更を保存')
  await dlg.waitFor({ state: 'hidden' })
  const final = await state()
  assert.equal(final.hold['5803'].receipt.exempt, 50)
  assert.deepEqual(final.hold['5803'].receipt.months, settings.hold['5803'].receipt.months)
}
