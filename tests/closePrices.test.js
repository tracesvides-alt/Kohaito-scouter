import { test } from 'node:test'
import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { checkedCloses, closeDay, readCloses, withCloses } from '../src/closePrices.js'
import { seal } from '../src/privateSync.js'
import { enrich } from '../src/finance.js'
import { dividendYield, rankValue } from '../src/rankViews.js'
import { holdingDividend } from '../src/dividends.js'
import { applyQuote } from '../src/forecast.js'

const listing = (code) => ({ code, name: 'テスト', sector: '化学', source: 'listing' })
const listed = [listing('101A'), listing('101B')]
const batch = { date: closeDay, prices: { '101A': 500 }, noTrade: ['101B'], splits: {} }
const row = enrich({
  ...listed[0],
  source: 'snapshot',
  price: 400,
  dps: 20,
  eps: 60,
  date: '2026-12-14',
  high: 450,
  monthChange: -4,
})

test('a one-off close recomputes price metrics and keeps the source and the original untouched', () => {
  const unchanged = { ...row, code: '101B' }
  const stocks = [row, unchanged]
  assert.equal(withCloses(stocks, null, listed), stocks)
  const [a, b] = withCloses(stocks, batch, listed)
  assert.equal(a.price, 500)
  assert.equal(a.yld, 4)
  assert.equal(a.pe, 500 / 60)
  assert.equal(a.draw, 0)
  assert.equal(a.monthChange, null)
  assert.equal(a.dividendDate, row.date)
  assert.equal(a.date, closeDay)
  assert.equal(row.price, 400)
  assert.equal(b, unchanged)
  assert.equal(withCloses([], batch, listed).length, 1)
})

test('manual, CSV, same-day and more recent prices are not overwritten', () => {
  for (const extra of [{ source: 'csv' }, { source: 'manual' }, { date: closeDay }, { date: '2026-12-17' }]) {
    const s = { ...row, ...extra }
    assert.equal(withCloses([s], batch, listed)[0], s)
  }
  const [stock] = withCloses([row], batch, listed)
  const holding = holdingDividend(stock, { price: 450, dps: 27 }, null, closeDay)
  assert.equal(holding.yld, 6)
  assert.equal(holding.manualPrice, true)
  assert.equal(holding.priceDate, undefined)
  assert.equal(applyQuote(holding, { close: { date: closeDay, price: 600 } }, closeDay).price, 450)
})

test('a close cannot become a forecast or supersede the last real disclosure', () => {
  const [stock] = withCloses([], batch, listed)
  assert.equal(stock.eligible, false)
  assert.equal(stock.yld, null)
  const actual = ['2026-03-31', 20]
  const holding = holdingDividend(stock, {}, actual, closeDay)
  assert.equal(holding.dps, null)
  assert.equal(holding.priceDate, closeDay)
  assert.equal(holding.dividendSource, undefined)
  const forecast = { provider: 'zenith', period: '2027-03-31', published: '2026-12-01', dps: 25 }
  const result = applyQuote(holding, { forecast, close: { date: '2026-12-15', price: 400 } }, closeDay)
  assert.equal(result.dps, 25)
  assert.equal(result.price, 500)
  assert.equal(result.yld, 5)
})

test('only splits since the fiscal year end adjust actual yield, never the stored dividend or new forecasts', () => {
  const splits = {
    '101A': [
      ['2026-01-01', 5],
      ['2026-07-01', 2],
      ['2026-10-01', 3],
    ],
  }
  const [s] = withCloses([], { ...batch, splits }, listed)
  const annual = { end: '2026-03-31', last: 120, review: true, periodYield: 2.1, checkUnits: false }
  const y = dividendYield(s, annual)
  assert.deepEqual(y, { basis: '実績', value: 4, date: closeDay, factor: 6, adjusted: 20 })
  assert.equal(annual.last, 120)
  assert.equal(rankValue({ annual, displayYield: y }, 'last'), 20)
  assert.equal(dividendYield(s, { ...annual, checkUnits: true }).basis, '期末参考')
  assert.equal(dividendYield(s, { ...annual, periodYield: null }), null)
  assert.equal(dividendYield({ ...s, yld: 3 }, annual).value, 3)
  const [preSplit] = withCloses([{ ...row, date: '2026-06-01' }], { ...batch, splits }, listed)
  assert.equal(preSplit.yld, null)
  assert.equal(preSplit.draw, null)
  assert.equal(preSplit.eligible, false)
})

test('reject corrupted snapshots, bad prices, repeated codes, or the wrong link', async () => {
  const codes = Array.from({ length: 3889 }, (_, i) => String(1000 + i))
  const data = {
    date: closeDay,
    prices: Object.fromEntries(codes.slice(223).map((c) => [c, 100])),
    noTrade: codes.slice(0, 223),
    splits: {},
  }
  assert.equal(checkedCloses(data), data)
  assert.equal(checkedCloses({ ...data, date: '2026-01-01' }), null)
  assert.equal(checkedCloses({ ...data, prices: { ...data.prices, 1223: 0 } }), null)
  assert.equal(checkedCloses({ ...data, noTrade: [...data.noTrade.slice(1), '1223'] }), null)
  assert.equal(checkedCloses({ ...data, splits: { 1223: [['2026-06-01', 0]] } }), null)
  const secret = randomBytes(32)
  const key = await crypto.subtle.importKey('raw', secret, 'AES-GCM', false, ['encrypt'])
  const encoded = await seal(key, 'close:' + closeDay, data)
  const token = secret.toString('base64url')
  assert.deepEqual(await readCloses(token, encoded), data)
  await assert.rejects(readCloses(randomBytes(32).toString('base64url'), encoded))
  await assert.rejects(readCloses(token, encoded.slice(0, -4)))
})
