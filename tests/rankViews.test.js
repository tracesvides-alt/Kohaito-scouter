import test from 'node:test'
import assert from 'node:assert/strict'
import { rankingRows, annualRecord } from '../src/ranking.js'
import { enrich } from '../src/finance.js'
import { parseYields, parsePrices } from '../src/forecast.js'
import { domestic, zenithYields } from '../src/universe.js'
import { dividendYield, compareRows, meetsThreshold, tabSort } from '../src/rankViews.js'
import financials from '../public/fundamentals.json' with { type: 'json' }
import history from '../public/annual-history.json' with { type: 'json' }
import snapshot from '../src/snapshot.json' with { type: 'json' }

// These fixtures describe the December 2026 market, including forecasts with an expiry.
test.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-12-17T00:00:00Z') })
const day = '2026-12-15',
  bundle = { financials, history }
const data = rankingRows(snapshot.map(enrich), bundle, 2)
test('all tabs include every eligible listing, screen criteria are optional', () => {
  for (const [i, key] of tabSort.entries()) {
    const sorted = [...data.rows].sort((a, b) => compareRows(a, b, key))
    assert.equal(sorted.length, domestic.length)
    assert.equal(new Set(sorted.map((x) => x.code)).size, sorted.length)
    if (i === 0) continue
    assert.ok(meetsThreshold(sorted[0], i))
    assert.ok(sorted.some((s) => !meetsThreshold(s, i)))
    if (key === 'yld') assert.ok(!sorted.at(-1).displayYield)
    if (key === 'dip') assert.ok(sorted[0].candidate || sorted[0].opportunity)
  }
  if (financials.asOf === '2026-12-15') {
    assert.ok(data.rows.filter((s) => meetsThreshold(s, 2)).length > 200)
    for (const [c, pct] of [
      ['6036', '3.71'],
      ['6750', '3.57'],
      ['8737', '4.71'],
      ['1828', '4.08'],
    ]) {
      const row = data.byCode.get(c)
      assert.equal(row.displayYield.basis, '期末参考')
      assert.equal(row.displayYield.value.toFixed(2), pct)
      assert.equal(row.yld, null)
      assert.equal(row.eligible, false)
    }
  }
})
test('forecast, actual and period reference yields cannot be interchanged', () => {
  const stock = { date: day, price: 1000 }
  const annual = { end: '2026-03-31', last: 50, periodYield: 4.2 }
  assert.deepEqual(dividendYield(stock, annual), { value: 5, date: day, basis: '実績' })
  assert.equal(dividendYield({ ...stock, yld: 0 }, annual).value, 0)
  assert.equal(dividendYield(stock, { ...annual, last: 0 }).value, 0)
  assert.equal(dividendYield(stock, { ...annual, checkUnits: true }).value, 4.2)
  assert.equal(dividendYield(stock, { ...annual, end: '2027-03-31' }), null)
  assert.equal(dividendYield({}, annual).basis, '期末参考')
  assert.equal(dividendYield({}, {}), null)
  assert.equal(dividendYield(stock, annual, { date: '2025-01-01', value: 7 }).value, 5)
  assert.equal(dividendYield(stock, annual, { date: day, value: 7 }).basis, '最新期')
  assert.equal(dividendYield({ ...stock, yld: 1 }, annual, { date: day, value: 7 }).value, 1)
})
test('yield only uses validated JPY metrics, sorts gaps last both ways and preserves zero', () => {
  const entry = { symbol: '6036', dividendCurrency: 'JPY', priceDate: day, dividendYield: 0.035 }
  assert.equal(parseYields([entry], ['6036'], day)['6036'].value.toFixed(2), '3.50')
  for (const e of [
    { symbol: '1111' },
    { priceDate: '2026-12-16' },
    { dividendCurrency: 'USD' },
    { dividendYield: null },
    { dividendYield: -0.4 },
    { found: false },
  ]) {
    assert.deepEqual(parseYields([{ ...entry, ...e }], ['6036'], day), {})
  }
  const one = { displayYield: { value: 1 } },
    zero = { displayYield: { value: 0 } },
    missing = {}
  for (const reverse of [true, false]) {
    const rows = [missing, one, zero].sort((a, b) => compareRows(a, b, 'yld', reverse))
    assert.equal(rows.at(-1), missing)
    assert.equal(rows[0], reverse ? zero : one)
  }
})
test('full yield refresh uses 50-symbol batches, stops on missing coverage', async () => {
  const paths = []
  const result = await zenithYields({
    day,
    request: async (id, path) => {
      paths.push(path)
      const codes = path.split('=')[1].split(',')
      assert.ok(codes.length <= 50)
      assert.ok(path.startsWith('batch-key-metrics-latest?symbols='))
      return {
        rows: codes.map((symbol) => ({ symbol, dividendCurrency: 'JPY', priceDate: day, dividendYield: 0 })),
      }
    },
  })
  assert.equal(result.count, domestic.length)
  assert.equal(paths.length, Math.ceil(domestic.length / 50))
  await assert.rejects(zenithYields({ day, request: async () => ({ rows: [] }) }), /前回/)
})
test('a one-month decline informs the order without becoming a high or a confirmed pullback', () => {
  const price = parsePrices(
    [{ symbol: '6036', priceDate: day, price: 1200, changePct1m: -0.3 }],
    ['6036'],
    day,
  )['6036']
  const item = enrich({ ...price, eps3: 21, profit3: 18, dps: 40, eps: 100 })
  assert.equal(item.monthChange, -30)
  assert.equal(item.draw, null)
  assert.equal(meetsThreshold(item, 3), false)
  assert.ok(compareRows(item, { ...item, monthChange: null }, 'dip') < 0)
})
test('an older possible split cannot erase a five-period window or extend a streak across a gap', () => {
  const rows = {
    '2026-03': 15,
    '2025-03': 14,
    '2024-03': 13,
    '2023-03': 12,
    '2022-03': 11,
    '2021-03': 3,
    '2020-03': 2,
  }
  const a = annualRecord('1234', { history: { rows: { 1234: rows } } })
  assert.equal(a.streak, 4)
  assert.equal(a.review, false)
})
