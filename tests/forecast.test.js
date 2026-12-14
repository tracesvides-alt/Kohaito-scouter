import { test } from 'node:test'
import assert from 'node:assert/strict'
import { applyQuote, mergeQuote, parseZenith, parsePrices, parseJQuants, queryData } from '../src/forecast.js'
import { holdingDividend } from '../src/dividends.js'
import { portfolio } from '../src/finance.js'

const day = '2026-12-15'
const row = {
  symbol: '3402',
  periodType: 'FY',
  periodEndDate: '2027-03-31',
  announcementDate: '2026-12-01T15:01:00Z',
  dividendType: 'annual',
  forecastOrActual: 'forecast',
  currency: 'JPY',
  amount: 25.5,
}
const base = { code: '3402', source: 'listing', sector: '繊維製品' }
const close = { price: 1020, date: '2026-12-14', provider: 'zenith' }
const forecast = { provider: 'zenith', period: '2027-03-31', published: '2026-12-02', dps: 25.5 }
test('annual JPY only, excluding past results and interim amounts, order by period and latest filing in Tokyo', () => {
  const ignored = [
    { periodType: 'Q2' },
    { dividendType: 'quarterly' },
    { forecastOrActual: 'actual' },
    { currency: 'USD' },
    { periodEndDate: '2026-03-31' },
    { periodEndDate: '2027-02-31' },
  ].map((s) => ({ ...row, amount: 50, ...s }))
  assert.equal(parseZenith(ignored, '3402', day), null)
  const rows = [...ignored, { ...row, announcementDate: '2026-10-01T05:00:00Z', amount: 42 }, row]
  assert.deepEqual(parseZenith(rows, '3402', day), forecast)
  assert.throws(() => parseZenith(rows, '7203', day))
  assert.throws(() => parseZenith([{ ...row, amount: -1 }], '3402', day))
  assert.equal(parseZenith([{ ...row, amount: 0 }], '3402', day).dps, 0)
  assert.equal(parseZenith([{ ...row, amount: null }], '3402', day).dps, null)
})
test('prices only match requested symbols and quotes do not move back in time', () => {
  const rows = [
    { price: 1020, priceDate: close.date, symbol: '3402' },
    { price: 200, priceDate: day, symbol: '7203' },
  ]
  assert.deepEqual(parsePrices(rows, ['3402'], day), { 3402: close })
  assert.deepEqual(parsePrices({ ...rows[0], found: false }, ['3402'], day), {})
  assert.deepEqual(parsePrices({ ...rows[0], priceDate: '2026-12-16' }, ['3402'], day), {})
  const old = { close, forecast }
  assert.deepEqual(
    mergeQuote(old, {
      close: { ...close, date: '2026-12-11', price: 10 },
      forecast: { ...forecast, published: '2026-10-03', dps: 42 },
    }),
    old,
  )
  assert.deepEqual(mergeQuote(old, { forecast: null }), old)
  const withdrawal = { ...forecast, published: day, dps: null }
  assert.deepEqual(mergeQuote(old, { forecast: withdrawal }).forecast, withdrawal)
})
test('sync updates holding totals, preserves manual inputs, does not mix historical payouts and forecast amounts', () => {
  const resolve = (entry = {}, d = day) =>
    applyQuote(holdingDividend({ ...base, ...entry }, entry, ['2026-03-31', 20], d), { close, forecast }, d)
  const stock = resolve()
  assert.equal(stock.yld, 2.5)
  const p = portfolio([stock], { 3402: { qty: 100 } })
  assert.equal(p.income, 2550)
  assert.equal(p.value, 102000)
  assert.equal(p.groups[base.sector].income, 2550)
  assert.equal(resolve({ dps: 0 }).dps, 0)
  assert.equal(resolve({ price: 1200 }).price, 1200)
  assert.equal(resolve({}, '2027-04-01').dps, null)
  assert.equal(resolve({ dps: 42 }).dps, 42)
})
test('J-Quants protects newer company revisions and blocks speculative split adjustments', () => {
  const j = {
    code: '2914',
    date: '2026-12-14',
    price: 5000,
    dps: 180,
    forecastEnd: '2026-12-31',
    dividendDate: '2026-11-02',
  }
  const jt = holdingDividend({ ...base, code: j.code }, null, null, day)
  const older = parseJQuants(j, '2914', day)
  assert.equal(applyQuote(jt, older, day).dps, 204)
  const newer = parseJQuants({ ...j, dividendDate: '2026-12-01' }, '2914', day)
  assert.equal(applyQuote(jt, newer, day).dps, 180)
  assert.equal(parseJQuants({ ...j, review: true }, '2914', day).forecast, null)
  assert.throws(() => parseJQuants(j, '6701', day))
})
test('ZENITH requests use only codes and a header, skip embargoes and stop on rate limits', async (t) => {
  const controller = new AbortController()
  let n = 0
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    assert.equal(options.headers['x-api-key'], 'test-only')
    assert.equal(options.credentials, 'omit')
    assert.ok(!url.includes('test-only') && !options.body)
    assert.equal(new URL(url).origin, 'https://api.zenithcode.net')
    n++
    if (n === 1) return Response.json([row])
    if (n === 2) return Response.json([row], { headers: { 'X-TDnet-Embargoed-Count': '1' } })
    return new Response(null, { status: 429 })
  })
  const get = () => queryData('zenith', 'test-only', ['3402'], day, controller.signal)
  assert.deepEqual((await get()).forecast, forecast)
  assert.equal((await get()).forecast, undefined)
  await assert.rejects(get(), { status: 429 })
  await assert.rejects(queryData('other', 'test-only', ['../x'], day, controller.signal))
  assert.equal(n, 3)
})
