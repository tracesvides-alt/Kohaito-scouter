import test from 'node:test'
import assert from 'node:assert/strict'
import {
  domestic,
  japanMarket,
  japanRows,
  zenithMarket,
  withEarnings,
  withReportedHistory,
  shiftDay,
} from '../src/universe.js'
import { enrich, portfolio, recommend } from '../src/finance.js'
import { holdingDividend } from '../src/dividends.js'
import handler from '../api/market.js'

const list = [
  { code: '3402', name: 'テスト繊維', sector: '繊維製品' },
  { code: '285A', name: 'テスト半導体', sector: '電気機器' },
]
const day = '2026-12-15'
function filing(code, date = '2026-11-11', dps = '40') {
  return {
    Code: code + '0',
    DiscDate: date,
    CurFYEn: '2027-03-31',
    CurPerType: '2Q',
    DocType: '2QFinancialStatements_Consolidated_JP',
    FDivAnn: dps,
    FEPS: '100',
    FNP: '500',
  }
}
const prices = list.map((s) => ({ Code: s.code + '0', Date: day, C: 1000 }))
const years = { '2026-03': 38, '2025-03': 34, '2024-03': 32, '2023-03': 30 }
test('J-Quants queries market days instead of individual positions; complete before publishing a new ranking', async () => {
  const steps = []
  const request = async (key, params, label, reuse) => {
    steps.push({ key, params, reuse })
    if (key === 'master') return [...list, { code: '1000', sector: 'ETF' }]
    assert.ok(!params.code)
    if (params.series === 'prices') return prices
    if (params.series === 'values') return [{ Code: '34020', FwdEPS: 100, ROE: 0.12, Date: day }]
    return params.day === '2026-11-11' ? [filing('3402'), filing('285A', undefined, '')] : []
  }
  const result = await japanMarket({
    request,
    progress: () => {},
    history: { 3402: years },
    day,
    free: false,
  })
  assert.equal(result.total, 2)
  assert.equal(steps.length, 128)
  assert.ok(!steps[3].reuse && steps.at(-1).reuse)
  const stocks = result.rows.map(enrich)
  assert.equal(stocks[0].roe, 12)
  assert.equal(stocks[0].payout, 40)
  assert.equal(stocks[0].streak, 3)
  assert.equal(stocks[0].yld, 4)
  assert.equal(stocks[1].dps, null)
  const held = { '285A': { qty: 10 } }
  const picks = recommend(stocks, portfolio(stocks, held), { goal: 0, scope: 'new', unit: 1, budget: 100000 })
  assert.deepEqual(
    picks.map((s) => s.code),
    [], // High is unknown, so stability is not confirmed.
  )
  assert.equal(holdingDividend(stocks[0], { price: 1500, dps: 0 }, null, day).dps, 0)
  assert.equal(holdingDividend(stocks[0], { price: 1500, dps: 0 }, null, day).price, 1500)
})
test('Free market dates are delayed and non-trading days are skipped without changing the price cutoff', async () => {
  const asked = []
  const result = await japanMarket({
    day,
    free: true,
    lookback: 1,
    progress() {},
    request: async (id, p) => {
      if (id === 'master') return list
      if (p.series === 'prices') {
        asked.push(p.day)
        if (asked.length > 1) return prices.map((b) => ({ ...b, Date: p.day }))
      }
      return []
    },
  })
  assert.ok(result.asOf <= shiftDay(day, -84))
  assert.equal(result.rows[0].date, result.asOf)
  assert.equal(asked.length, 2)
})
test('no quarterly sums, no stale forecasts, no synthetic 52-week high and mismatched EPS is flagged', () => {
  const f = filing('285A', undefined, '0')
  const items = japanRows(list, prices, [{ Code: '34020', Date: day, FwdEPS: 250 }], [f, filing('3402')], day)
  assert.equal(items[0].review, true)
  assert.equal(items[1].dps, 0)
  assert.equal(items[0].high, undefined)
  const past = { ...filing('3402'), CurFYEn: '2026-11-30' }
  assert.equal(japanRows(list, prices, [], [past], day)[0].dps, null)
  const gapped = { ...years, '2025-03': undefined }
  assert.deepEqual(withReportedHistory(items[0], gapped).history, [38])
  assert.equal(withReportedHistory(items[1], { ...years, '2026-03': 125 }).review, true)
})
test('ZENITH pages through each interval, requests all equity quotes and checks earnings for every dividend payer', async () => {
  const stockList = domestic.slice(0, 101)
  const codes = [],
    epsCalls = [],
    paths = []
  const request = async (id, path) => {
    const url = new URL('https://example.test/' + path)
    if (path.startsWith('batch-quote')) {
      const batch = url.searchParams.get('symbols').split(',')
      assert.ok(batch.length <= 50)
      codes.push(...batch)
      return { rows: batch.map((symbol) => ({ symbol, price: 1000, priceDate: day, found: true })) }
    }
    if (path.startsWith('earnings-forecast')) {
      const symbol = url.searchParams.get('symbol')
      epsCalls.push(symbol)
      return {
        rows: [
          {
            symbol,
            forecastFiscalPeriod: '2027-03',
            period: 'FY',
            announcedAt: '2026-11-12T06:00:00Z',
            epsForecast: 90,
            epsGrowthVsActual: 0.2,
            netIncomeGrowthVsActual: 0.1,
          },
        ],
      }
    }
    paths.push(path)
    const params = url.searchParams
    assert.ok(params.get('to') <= shiftDay(params.get('from'), 92))
    if (paths.length === 1) return { rows: [], more: true, next: 500 }
    if (paths.length > 2) return { rows: [] }
    assert.equal(params.get('offset'), '500')
    return {
      rows: stockList.map((s, i) => ({
        symbol: s.code,
        periodType: 'FY',
        dividendType: 'annual',
        forecastOrActual: 'forecast',
        periodEndDate: '2027-03-31',
        currency: 'JPY',
        amount: i < 3 ? 35 : 0,
        announcementDate: '2026-11-14T06:00:00Z',
      })),
    }
  }
  const result = await zenithMarket({ request, day, list: stockList, progress() {} })
  assert.equal(result.rows.length, 101)
  assert.deepEqual(
    codes,
    stockList.map((s) => s.code),
  )
  assert.equal(epsCalls.length, 3)
  const s = enrich(result.rows[0])
  assert.equal(s.epsYoY, 20)
  assert.equal(s.profitYoY, 10)
  assert.equal(s.eps, 90)
  assert.equal(result.rows.at(-1).eps, undefined)
  assert.equal(
    withEarnings(
      { code: '1000', forecastEnd: '2027-03-31' },
      [{ symbol: '1000', forecastFiscalPeriod: '2026-03', epsForecast: 3 }],
      day,
    ).eps,
    undefined,
  )
  await assert.rejects(
    zenithMarket({
      day,
      progress() {},
      list: stockList,
      request: async (id, path) =>
        path.startsWith('batch-quote') ? request(id, path) : { rows: [], more: true, next: 0 },
    }),
    /続き/,
  )
})
test('daily API has a fixed route allowlist and strips unrelated records and fields', async (t) => {
  const call = (body) =>
    handler(
      {
        body: { ...body, key: 'test-only' },
        method: 'POST',
        headers: { 'content-type': 'application/json' },
      },
      {
        setHeader() {},
        status(n) {
          this.statusCode = n
          return this
        },
        json(data) {
          return { status: this.statusCode || 200, data }
        },
      },
    )
  let calls = 0
  const report = { Code: '34020', DiscDate: day, CFO: '2000', CFI: '-1000', DivTotalAnn: '500' }
  t.mock.method(globalThis, 'fetch', async (url, opts) => {
    calls++
    if (String(url) === 'https://api.jquants.com/v2/fins/summary?date=' + day)
      return Response.json({ data: [{ ...report, Other: 7 }, { ...report, Code: '34021' }] })
    assert.equal(String(url), 'https://api.jquants.com/v2/equities/bars/daily?date=' + day)
    assert.equal(opts.cache, 'no-store')
    return Response.json({
      data: [
        { ...prices[0], Other: 7 },
        { ...prices[0], Code: '34021' },
        { ...prices[0], Date: '2026-12-10' },
      ],
    })
  })
  for (const series of ['constructor', 'https://example.org', 'other']) {
    assert.equal((await call({ series, day })).status, 400)
  }
  assert.equal((await call({ series: 'prices', day: '2026-02-30' })).status, 400)
  assert.deepEqual((await call({ series: 'prices', day })).data, [prices[0]])
  assert.deepEqual((await call({ series: 'reports', day })).data, [report])
  assert.equal(calls, 2)
})
