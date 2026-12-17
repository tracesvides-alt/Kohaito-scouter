import test from 'node:test'
import assert from 'node:assert/strict'
import handler from '../api/dividend.js'
import { catalog, directory } from '../src/directory.js'
import { holdingDividend, readAnnual, validActual, annualEligible } from '../src/dividends.js'
import { portfolio } from '../src/finance.js'
import bundle from '../public/annual-dividends.json' with { type: 'json' }

const day = '2026-12-15'
const jt = directory.get('2914')
test('saved holdings pick up annual forecasts and do not add historical payouts to future income', () => {
  const hold = {
    2914: { qty: 100, entry: { price: 5100, dps: null } },
    3402: { qty: 200, entry: { price: 1000, dps: null } },
  }
  const all = catalog([], hold)
  const positions = Object.keys(hold).map((code) =>
    holdingDividend(all.get(code), hold[code].entry, code === '3402' ? ['2026-03-31', 20] : null, day),
  )
  const p = portfolio(positions, hold)
  assert.equal(positions[0].yld, 4)
  assert.equal(positions[0].dividendSource, '会社予想')
  assert.deepEqual(positions[1].actual, ['2026-03-31', 20])
  assert.equal(positions[1].yld, null)
  assert.equal(p.income, 20400)
  assert.equal(p.missing, 1)
  assert.equal(p.rate, null)
})
test('manual amounts including zero take priority and clearing restores automation', () => {
  for (const dps of [0, 42.5]) {
    const s = holdingDividend(jt, { dps }, null, day)
    assert.equal(s.dps, dps)
    assert.equal(s.dividendSource, '手入力')
    assert.equal(s.disclosure, null)
    assert.equal(
      holdingDividend({ ...jt, source: 'jquants', date: day, dps: 210 }, { dps }, null, day).dps,
      dps,
    )
  }
  assert.equal(holdingDividend(jt, { dps: null }, null, day).dps, 204)
})
test('forecasts have a validity window and interim-only filings never count as annual', () => {
  for (const d of ['2026-11-18', '2027-01-01']) assert.equal(holdingDividend(jt, null, null, d).dps, null)
  const s = holdingDividend(directory.get('7552'), null, ['2026-03-31', 185], day)
  assert.deepEqual(s.actual, ['2026-03-31', 92.5])
  assert.equal(s.disclosure.interim, 15)
  assert.equal(s.dps, null)
})
test('compare disclosure dates, not quote dates, and respect a revised or withdrawn forecast', () => {
  const base = { ...directory.get('6701'), source: 'jquants', date: day, forecastEnd: '2027-03-31', dps: 44 }
  const get = (changes) => holdingDividend({ ...base, ...changes }, null, null, day).dps
  assert.equal(get({ dividendDate: '2026-09-30' }), 40)
  assert.equal(get({ dividendDate: '2026-11-30' }), 44)
  assert.equal(get({ dps: null }), null)
  assert.equal(get({ review: true }), null)
  assert.equal(get({ forecastEnd: '2026-03-31' }), null)
})
const sample = (asOfDate, raw, extra = {}) => ({
  asOfDate,
  reportedValue: { raw },
  currencyCode: 'JPY',
  periodType: '12M',
  ...extra,
})
const packet = (rows) => ({
  timeseries: {
    result: [
      { meta: { symbol: ['3402.T'], type: ['annualDividendPerShare'] }, annualDividendPerShare: rows },
    ],
  },
})
test('require recent, correct-symbol, full-year JPY amounts and preserve reported zero', () => {
  const rows = [
    sample('2026-03-31', 0),
    sample('2025-12-31', 10),
    sample('2026-08-31', 42, { periodType: '6M' }),
    sample('2026-04-30', 3, { currencyCode: 'USD' }),
    sample('2026-12-31', 41),
    sample('2026-06-30', -1),
    sample('2026-11-31', 15),
    sample('2026-10-31', null),
  ]
  assert.deepEqual(readAnnual(packet(rows), '3402', day), ['2026-03-31', 0])
  assert.equal(readAnnual(packet(rows), '7203', day), null)
  assert.equal(readAnnual(packet([sample('2025-03-31', 10)]), '3402', day), null)
  assert.equal(readAnnual({}, '3402', day), null)
})
test('bundled data contains only recent annual records for listed stocks', () => {
  assert.ok(Object.keys(bundle.rows).length >= 2400)
  for (const [code, row] of Object.entries(bundle.rows)) {
    assert.ok(annualEligible(directory.get(code)), code)
    assert.ok(validActual(row, bundle.asOf), code)
  }
})
test('dividend API validates the code, limits transmitted fields and propagates throttling', async (t) => {
  const call = (code, method = 'GET') =>
    handler(
      { method, query: { code, qty: 12345, cost: 76543 } },
      {
        statusCode: 200,
        setHeader() {},
        status(n) {
          this.statusCode = n
          return this
        },
        json(data) {
          return { status: this.statusCode, data }
        },
      },
    )
  let calls = 0
  t.mock.method(globalThis, 'fetch', async (url) => {
    calls++
    assert.equal(
      String(url),
      'https://query1.jfnc.org/ws/fundamentals-timeseries/v1/finance/timeseries/3402.T?type=annualDividendPerShare',
    )
    return calls === 1
      ? Response.json(packet([sample(new Date().toISOString().slice(0, 10), 20)]))
      : new Response(null, { status: 429 })
  })
  assert.equal((await call('3402', 'POST')).status, 405)
  assert.equal((await call('../x')).status, 400)
  assert.equal((await call(['3402'])).status, 400)
  assert.equal(calls, 0)
  const { data } = await call('3402')
  assert.equal(data.code, '3402')
  assert.equal(data.actual[1], 20)
  assert.ok(data.credit.includes('EDINET'))
  assert.equal((await call('3402')).status, 429)
})
