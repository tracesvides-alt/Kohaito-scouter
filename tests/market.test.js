import { test } from 'node:test'
import assert from 'node:assert/strict'
import { master, prepare } from '../src/jquants.js'
import handler from '../api/market.js'

const record = { code: '1111', name: 'テスト', sector: '鉄鋼' }
const security = { Code: '11110', CoName: record.name, ProdCat: '011', S33Nm: '鉄鋼', S33: '3450' }
const fy = {
  DiscDate: '2025-05-12',
  DiscTime: '15:30:00',
  DocType: 'FYFinancialStatements_Consolidated_JP',
  CurPerType: 'FY',
  CurFYSt: '2024-04-01',
  CurFYEn: '2025-03-31',
  NxtFYEn: '2026-03-31',
  NP: '2500',
  EPS: '200',
  EqAR: '0.4',
  DivAnn: '50',
  NxFDivAnn: '60',
  NxFEPS: '240',
  NxFNp: '3000',
  CFO: '2000',
  CFI: '-1000',
  DivTotalAnn: '500',
}
const q = {
  DiscDate: '2025-11-12',
  DiscTime: '15:30:00',
  DocType: '2QFinancialStatements_Consolidated_JP',
  CurPerType: '2Q',
  CurFYSt: '2025-04-01',
  CurFYEn: '2026-03-31',
  FDivAnn: '30',
  FEPS: '144',
  FNP: '3500',
}
const bars = [
  { Date: '2025-05-15', C: 3000, H: 4000 },
  { Date: '2025-10-01', C: 1100, AdjFactor: 0.5 },
  { Date: '2025-11-14', C: 1000 },
]
test('ordinary shares only, handle halfwidth punctuation', () => {
  assert.deepEqual(
    master([
      security,
      { ...security, ProdCat: '101' },
      { ...security, Code: '11111' },
      { ...security, S33: '9999' },
    ]),
    [record],
  )
  assert.equal(master([{ ...security, S33Nm: '情報･通信業' }])[0].sector, '情報・通信業')
})
test('only include disclosures known on the date, correctly handle financial years and a stock split', () => {
  const initial = prepare(record, bars.slice(0, 1), [fy, q])
  assert.equal(initial.dps, 60)
  assert.equal(initial.profit, 3000)
  const updated = prepare(record, bars, [q, fy])
  assert.equal(updated.dps, 30)
  assert.equal(updated.high, 2000)
  assert.equal(updated.prevEPS, 100)
  assert.equal(updated.prevProfit, 2500)
  assert.equal(updated.profit, 3500)
  assert.deepEqual(updated.history, [25])
  assert.equal(updated.fcfPayout, 50)
  assert.equal(updated.equity, 40)
  assert.ok(Math.abs(updated.revision - 20) < 1e-6)
  assert.equal(updated.refYield, null)
  const stale = prepare(record, [{ Date: '2027-05-04', C: 900 }], [fy, q])
  assert.equal(stale.dps, null)
})
test('a dividend revision retains the known earnings forecast, a withdrawal clears it', () => {
  const revision = {
    ...q,
    DiscDate: '2025-11-13',
    DocType: 'DividendRevision',
    FDivAnn: '40',
    FEPS: '',
    FNP: '',
  }
  const updated = prepare(record, bars, [fy, q, revision])
  assert.equal(updated.dps, 40)
  assert.equal(updated.eps, 144)
  const withdrawn = prepare(record, bars, [
    fy,
    q,
    { ...revision, DocType: 'EarnForecastRevision', FDivAnn: '' },
  ])
  assert.equal(withdrawn.dps, 30)
  assert.equal(withdrawn.eps, null)
})
test('more than 550 observations yield a historical benchmark using contemporaneous forecasts', () => {
  const prices = Array.from({ length: 620 }, (_, i) => ({
    Date: new Date(Date.UTC(2025, 4, 13 + i)).toISOString().slice(0, 10),
    C: i === 619 ? 1000 : 2000,
  }))
  const later = {
    ...fy,
    DiscDate: '2026-05-12',
    CurFYSt: '2025-04-01',
    CurFYEn: '2026-03-31',
    NxtFYEn: '2027-03-31',
    NxFDivAnn: '80',
  }
  const s = prepare(record, prices, [fy, later])
  assert.equal(s.refYield, 3)
  assert.ok(s.rank < 1)
})
function call(body, site = 'same-origin') {
  const res = {
    statusCode: 200,
    setHeader() {},
    status(n) {
      this.statusCode = n
      return this
    },
    json(data) {
      return { status: this.statusCode, data }
    },
  }
  return handler(
    { method: 'POST', headers: { 'content-type': 'application/json', 'sec-fetch-site': site }, body },
    res,
  )
}
test('API bridge validates input, only calls J-Quants, and traverses pagination', async (t) => {
  const key = 'test-only'
  assert.equal((await call({})).status, 400)
  assert.equal((await call({ key }, 'cross-site')).status, 403)
  assert.equal((await call({ key, code: 'invalid' })).status, 400)
  let calls = 0
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    calls++
    assert.equal(url.origin, 'https://api.jquants.com')
    assert.equal(options.headers['x-api-key'], key)
    assert.ok(!url.search.includes(key))
    if (url.pathname.endsWith('/master'))
      return Response.json(
        url.searchParams.has('pagination_key') ? { data: [security] } : { data: [], pagination_key: 'test' },
      )
    assert.equal(url.searchParams.get('code'), record.code)
    return Response.json({ data: url.pathname.endsWith('/daily') ? bars : [fy, q] })
  })
  assert.deepEqual((await call({ key })).data, [record])
  const response = await call({ key, ...record })
  assert.equal(response.data.eps, 144)
  assert.ok(!JSON.stringify(response).includes(key))
  assert.equal(calls, 4)
})

test('holdings mode skips master and only returns the requested ordinary share close and forecast', async (t) => {
  const key = 'test-only'
  const code = record.code
  const request = { key, holdings: true, code }
  let calls = 0,
    ticker = code + '0'
  t.mock.method(globalThis, 'fetch', async (url) => {
    calls++
    assert.equal(url.searchParams.get('code'), code)
    const data = url.pathname.endsWith('/daily') ? bars : [fy, q]
    return Response.json({ data: data.map((row) => ({ ...row, Code: ticker })) })
  })
  assert.equal((await call({ holdings: true, key })).status, 400)
  const r = await call(request)
  assert.deepEqual(r.data, {
    code,
    price: 1000,
    date: '2025-11-14',
    dps: 30,
    forecastEnd: '2026-03-31',
    dividendDate: q.DiscDate,
    review: false,
  })
  assert.equal(calls, 2)
  ticker = code + '1'
  assert.equal((await call(request)).status, 422)
})
