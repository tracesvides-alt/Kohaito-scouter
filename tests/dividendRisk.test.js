import test from 'node:test'
import assert from 'node:assert/strict'
import { dividendRisk, riskBand, matchesRisk, riskFactors } from '../src/dividendRisk.js'
import { enrich } from '../src/finance.js'
import { rankingRows } from '../src/ranking.js'
import { compareRows } from '../src/rankViews.js'
import { japanRows } from '../src/universe.js'
import { validStock } from '../src/validation.js'

const day = '2026-12-19'
const stock = (extra = {}) =>
  enrich(
    {
      code: '1234',
      name: 'テスト',
      sector: '電気機器',
      source: 'market-jq',
      date: '2026-12-15',
      price: 1500,
      dividendDate: '2026-11-11',
      forecastEnd: '2027-03-31',
      year: 2026,
      history: [30, 35, 40],
      dps: 40,
      eps: 100,
      prevEPS: 100,
      profit: 100,
      prevProfit: 100,
      equity: 50,
      ...extra,
    },
    day,
  )
const check = (extra) => dividendRisk(stock(extra), day)
const actual = {
  end: '2026-03-31',
  year: 2026,
  history: [28, 36, 32],
  last: 32,
  payout: 80,
  eps: 40,
  epsYoY: -10,
  profitYoY: -20,
  equity: 30,
}

test('only available factors contribute to the denominator, including observed zeroes', () => {
  assert.equal(
    riskFactors.reduce((n, [, w]) => n + w, 0),
    100,
  )
  const base = check()
  assert.deepEqual(
    base.factors.map((f) => f.points),
    [0, 0, 0, null, 0, null, null],
  )
  assert.equal(base.coverage, 70)
  assert.equal(base.score, 0)
  const stress = check({
    history: [55, 48, 40],
    dps: 42,
    eps: 40,
    profit: 35,
    equity: 8,
    revision: -35,
    riskCash: { end: actual.end, payout: null, deficit: true },
  })
  assert.deepEqual(
    stress.factors.map((f) => f.points),
    [25, 20, 15, 15, 10, 10, null],
  )
  assert.equal(stress.score, 100)
  assert.equal(stress.coverage, 95)
  assert.equal(stress.label, '高い')
  assert.ok(matchesRisk(stress, 'actual') && matchesRisk(stress, 'high'))
  assert.equal(stress.forecastCut, null)
  const mid = check({
    dps: 60,
    eps: 80,
    profit: 70,
    equity: 30,
    revision: -10,
    fcfPayout: 75,
    returnPolicy: { doe: true },
  })
  assert.deepEqual(
    mid.factors.map((f) => f.points),
    [13, 15, 0, 8, 5, 5, 2],
  )
  assert.equal(mid.score, 48)
  assert.equal(mid.coverage, 100)
})

test('no EPS is missing data, losses or zero earnings with a dividend are risk factors', () => {
  for (const eps of [-1, 0]) {
    const r = check({ eps, profit: null, prevEPS: null })
    assert.equal(r.sum, 45)
    assert.equal(r.score, 64)
  }
  for (const extra of [
    { eps: null },
    { eps: NaN },
    { profit: null, prevEPS: null },
    { history: [null, 30, 40] },
    { history: [40, null, 40] },
    { year: 2025 },
    { forecastEnd: null },
    { forecastEnd: '2028-03-31', year: 2027 },
    { date: '2026-12-20' },
    { dividendDate: '2024-12-14' },
  ]) {
    const r = check(extra)
    assert.equal(r.status, 'pending', JSON.stringify(extra))
    assert.ok(r.reasons.length)
    assert.equal(r.score, null)
    assert.equal(matchesRisk(r, 'below40'), false)
    assert.equal(matchesRisk(r, 'rated'), false)
  }
})

test('actuals have their own basis and expiry, including expired and withdrawn forecasts', () => {
  const r = check({ forecastEnd: '2026-12-18', dps: 25, annual: actual })
  assert.equal(r.forecastCut, null)
  assert.deepEqual(r.actualCut, { from: 36, to: 32, year: 2026 })
  assert.deepEqual(
    r.factors.map((f) => f.points),
    [15, 10, 10, null, 0, null, null],
  )
  assert.equal(r.score, 50)
  assert.match(r.factors[0].note, /実績/)
  assert.equal(check({ withdrawn: true, annual: actual }).status, 'pending')
  for (const extra of [
    { interim: true },
    { end: '2025-03-31' },
    { end: '2026-12-31' },
    { review: true },
    { checkUnits: true },
  ])
    assert.equal(dividendRisk({ annual: { ...actual, ...extra } }, day).status, 'pending')
  assert.equal(dividendRisk({ annual: { ...actual, last: 0, history: [30, 20, 0] } }, day).status, 'unpaid')
})

test('forecast cuts, including a new zero forecast, stay separate from scored risk and unpaid stocks', () => {
  for (const dps of [35, 0]) {
    const r = check({ dps })
    assert.equal(r.status, 'forecast')
    assert.equal(r.score, null)
    assert.ok(matchesRisk(r, 'forecast'))
    assert.ok(!matchesRisk(r, 'above60'))
    assert.equal(r.forecastCut.from, 40)
    assert.equal(r.forecastCut.to, dps)
    assert.equal(r.label, dps ? '減配予想' : '無配転落予想')
  }
  assert.equal(check({ history: [0, 0, 0], dps: 0 }).status, 'unpaid')
  assert.equal(check({ source: 'csv', dps: 35 }).forecastCut.input, true)
  assert.equal(check({ dps: 40 }).forecastCut, null)
})

test('suppress comparisons with split, unit, period or timing uncertainty', () => {
  for (const extra of [
    { review: true },
    { annual: { ...actual, checkUnits: true } },
    { annual: actual },
    { annual: { ...actual, end: '2026-06-30', last: 40 } },
    { dates: ['2024-03-31', '2025-03-31', '2026-06-30'] },
    { splits: [['2026-10-15', 1.25]] },
    { source: 'snapshot', splits: [['2026-12-01', 2]] },
    { dps: 20 },
    { dps: 80 },
    { withdrawn: true },
    { dividendDate: '2026-12-25' },
  ]) {
    const r = check({ dps: 35, ...extra })
    assert.equal(r.forecastCut, null, JSON.stringify(extra))
    assert.equal(r.score, null)
  }
  const gap = check({ dates: ['2023-03-31', '2025-03-31', '2026-03-31'] })
  assert.equal(gap.status, 'pending')
  assert.equal(check({ history: [60, 50, 40], splits: [['2025-07-01', 1.25]] }).actualCut, null)
  assert.equal(check({ history: [90, 85, 40] }).actualCut, null)
})

test('financials omit FCF and equity, policies use only current confirmed fields', () => {
  for (const sector of ['銀行業', '保険業', '証券・商品先物取引業', 'その他金融業']) {
    const r = check({ sector, equity: 2, fcfPayout: 400 })
    assert.equal(r.coverage, 60)
    assert.equal(r.score, 0)
  }
  for (const [returnPolicy, expected] of [
    [{ progressive: true, doe: true }, 0],
    [{ maintain: true }, 1],
    [{ floor: true }, 1],
    [{ doe: true }, 2],
    [{ total: true }, 3],
    [{}, null],
  ]) {
    assert.equal(check({ returnPolicy }).factors[6].points, expected)
  }
  assert.equal(
    check({ riskCash: { end: '2024-03-31', deficit: true, payout: null } }).factors[3].points,
    null,
  )
})

test('a release with verified prior DPS is not reused after a correction, expiry, withdrawal or split', () => {
  const s = { code: '2914', source: 'annual' }
  const r = dividendRisk(s, day)
  assert.equal(r.status, 'forecast')
  assert.ok(r.forecastCut.url.startsWith('https://'))
  for (const extra of [
    { withdrawn: true },
    { source: 'csv' },
    { dps: 260 },
    { dividendDate: '2026-12-01' },
    { splits: [['2026-12-01', 2]] },
  ]) {
    assert.equal(dividendRisk({ ...s, ...extra }, day).forecastCut, null)
  }
  for (const date of ['2027-01-01', '2026-11-18']) assert.equal(dividendRisk(s, date).forecastCut, null)
})

test('rank risk independent of investment goal, with forecasts separate and pending always last', () => {
  const list = [
    stock({ code: '1111', dps: 20 }),
    stock({ code: '1112', dps: 30 }),
    stock({ code: '1113' }),
    stock({ code: '1114', eps: -5 }),
  ]
  for (const goal of [0, 1, 2]) {
    const { rows } = rankingRows(list, { day }, goal, [])
    const order = (rev) =>
      rows
        .slice()
        .sort((a, b) => compareRows(a, b, 'risk', rev))
        .map((s) => s.code)
    assert.deepEqual(order(false), ['1112', '1114', '1113', '1111'])
    assert.deepEqual(order(true), ['1113', '1114', '1112', '1111'])
  }
  for (const [i, k] of ['low', 'mild', 'watch', 'alert', 'high'].entries()) {
    for (const score of [20 * i, i === 4 ? 100 : 20 * i + 19]) {
      assert.equal(riskBand(score), i)
      assert.ok(matchesRisk({ score }, k))
      assert.equal(matchesRisk({ score }, 'below40'), score < 40)
      assert.equal(matchesRisk({ score }, 'above60'), score >= 60)
    }
  }
})

test('market updates distinguish absent cash flows from a deficit without changing legacy payout fields', () => {
  const Code = '12340'
  const row = (CFI) =>
    japanRows(
      [stock()],
      [{ Code, Date: day, C: 1250 }],
      [],
      [
        {
          Code,
          DiscDate: '2026-05-01',
          CurFYSt: '2025-04-01',
          CurFYEn: actual.end,
          CurPerType: 'FY',
          DocType: 'FinancialStatements',
          DivTotalAnn: 30,
          CFO: 100,
          CFI,
          EPS: 100,
          DivAnn: 40,
          NxFDivAnn: 45,
          NxFEPS: 110,
        },
      ],
      day,
    )[0]
  for (const [cfi, expected] of [
    [null, null],
    [-60, 8],
    [-100, 15],
    [-120, 15],
  ]) {
    const s = row(cfi)
    assert.ok(validStock(s))
    assert.equal(s.fcfPayout, undefined)
    assert.equal(check({ riskCash: s.riskCash }).factors[3].points, expected)
  }
  const s = row(-60)
  for (const bad of [{ payout: -1 }, { end: '2027-03-31' }, { deficit: true }, { payout: Infinity }])
    assert.ok(!validStock({ ...s, riskCash: { ...s.riskCash, ...bad } }))
})
