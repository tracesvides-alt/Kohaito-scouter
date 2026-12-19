import { test } from 'node:test'
import assert from 'node:assert/strict'
import { defaults, planIncome, simulateIncome, validReceipt } from '../src/income.js'
import { dividendGrowth, longestGrowth } from '../src/incomeGrowth.js'
import { validPayments } from '../src/payments.js'
import { restore, empty } from '../src/store.js'
import { backupText, mergePreferences } from '../src/preferences.js'
import { parseZenith } from '../src/forecast.js'
import { zenithRows } from '../src/universe.js'

const day = '2026-12-19'
const stock = { code: '1234', qty: 100, dps: 50, forecastEnd: '2027-03-31' }
const run = (s, receipt = null, add = false, annual = null) =>
  planIncome([{ ...stock, ...s }], { 1234: { qty: 100, receipt } }, new Map([['1234', { annual }]]), day, add)
const near = (a, b) => assert.ok(Math.abs(a - b) < 0.00001, a + ' != ' + b)
const sum = (p, key) => p.months.reduce((a, m) => a + m[key], p.unscheduled[key])

test('a rolling year starts in Tokyo this month and does not count an annual row as a third event', () => {
  const p = run({})
  assert.equal(p.months.length, 12)
  assert.equal(p.months[0].key, '2026-12')
  assert.equal(p.months[11].key, '2027-11')
  assert.deepEqual(
    p.months.filter((m) => m.gross).map((m) => [m.key, m.gross]),
    [
      ['2026-12', 2500],
      ['2027-06', 2500],
    ],
  )
  assert.equal(p.gross, 5000)
  near(p.net, 3984.25)
  assert.equal(p.months[0].items[0].date, null)
  assert.equal(p.months[0].items[0].basis, '年2回推定')
  const dec = run({ disclosure: { period: '2026-12' } })
  assert.deepEqual(
    dec.months.filter((m) => m.gross).map((m) => m.month),
    [3, 9],
  )
})

test('manual weights conserve annual DPS for 1-12 months and mixed accounts', () => {
  for (let size = 1; size <= 12; size++) {
    const months = Array.from({ length: size }, (_, i) => ({ month: i + 1, weight: i + 1 }))
    const p = run({}, { exempt: 40, months })
    near(sum(p, 'gross'), 5000)
    near(sum(p, 'net'), 5000 - 3000 * 0.20315)
    near(p.months[1].gross, (5000 * 2) / (size * (size + 1)))
  }
  const p = run({}, { exempt: 100, months: [{ month: 7, weight: 1 }] })
  assert.equal(p.months[7].net, 5000)
  assert.equal(p.months[7].items[0].basis, '手動')
})

test('do not replace genuine zeroes or withdrawn forecasts and keep undated cash unallocated', () => {
  const actual = ['2026-03-31', 25]
  assert.equal(run({ dps: null, actual }).missing, 1)
  const p = run({ dps: null, actual }, null, true)
  assert.equal(p.gross, 2500)
  assert.equal(p.added, 1)
  assert.equal(run({ dps: 0, actual }, null, true).gross, 0)
  for (const patch of [
    { withdrawn: true },
    { review: true },
    { splits: [['2026-06-01', 2]] },
    { actual: ['2024-03-31', 25] },
  ]) {
    assert.equal(run({ dps: null, actual, ...patch }, null, true).missing, 1)
  }
  const unknown = run({ forecastEnd: null })
  assert.equal(unknown.unscheduled.gross, 5000)
  assert.equal(unknown.gross, 5000)
  assert.equal(unknown.months.filter((m) => m.items.length).length, 0)
  assert.equal(run({ forecastEnd: null }, null, false, { end: '2026-02-28' }).months[5].gross, 2500)
})

const annual = {
  symbol: '1234',
  periodType: 'FY',
  periodEndDate: stock.forecastEnd,
  announcementDate: '2026-11-01T05:00:00Z',
  dividendType: 'annual',
  forecastOrActual: 'forecast',
  currency: 'JPY',
  amount: 50,
}
const interim = {
  ...annual,
  periodType: 'Q2',
  periodEndDate: '2026-09-30',
  paymentDate: '2026-12-03',
  dividendType: 'quarterly',
  forecastOrActual: 'actual',
  amount: 20,
}
const final = { ...annual, dividendType: 'quarterly', amount: 30, paymentDate: '2027-05-20' }
test('use verified per-payment dates, retain them after a bulk refresh and ignore older revisions', () => {
  const input = [
    annual,
    interim,
    final,
    { ...final, announcementDate: '2026-07-01T00:00:00Z', amount: 24 },
    { ...interim, announcementDate: '2026-12-21T00:00:00Z', amount: 26 },
  ]
  const f = parseZenith(input, '1234', day)
  assert.equal(f.payments.length, 2)
  const p = run({ latestForecast: f })
  assert.equal(p.months[0].gross, 2000)
  assert.equal(p.months[0].items[0].date, '2026-12-03')
  assert.equal(p.months[5].gross, 3000)
  assert.equal(p.gross, 5000)
  const [bulk] = zenithRows([stock], { 1234: { price: 100, date: day } }, input, day)
  assert.deepEqual(bulk.payments, f.payments)
  assert.equal(run(bulk).months[5].gross, 3000)
  assert.equal(run({ ...bulk, dividendSource: '手入力' }).months[5].gross, 0)
  const prior = parseZenith([annual, { ...interim, paymentDate: '2026-11-28' }, final], '1234', day)
  const item = run({ latestForecast: prior }).months.at(-1).items[0]
  assert.equal(item.basis, '同月推定')
  assert.equal(item.date, null)
})

test('reject duplicate or mismatched installments, invalid dates and absent payment amounts', () => {
  for (const change of [
    { amount: 29 },
    { amount: null },
    { currency: 'USD' },
    { paymentDate: '2027-01-01' },
    { periodEndDate: '2028-03-31' },
  ]) {
    const f = parseZenith([annual, interim, { ...final, ...change }], '1234', day)
    assert.equal(f.payments, undefined)
  }
  const payment = { amount: 25, end: '2027-03-31' }
  assert.equal(validPayments([payment, payment], stock.forecastEnd, 50), false)
  assert.equal(validPayments([null], stock.forecastEnd, 50), false)
  const f = parseZenith([annual, { ...final, amount: 50, paymentDate: null }], '1234', day)
  assert.equal(run({ latestForecast: f }).months[6].gross, 5000)
})

test('an existing portfolio retains its own tax mix, while year-end purchases use the new rate', () => {
  const base = { gross: 12000, net: 11000 }
  const rows = simulateIncome(base, {
    ...defaults,
    monthly: 10000,
    rate: 5,
    growth: 10,
    years: 2,
    free: true,
  })
  assert.equal(rows.length, 3)
  near(rows[1].gross, 19200)
  near(rows[1].net, 18100)
  near(rows[2].gross, 27120)
  near(rows[2].totalGross, 31200)
  near(rows[2].totalNet, 29100)
  assert.equal(rows[2].contributed, 240000)
  assert.equal(rows[2].reinvested, 0)
  assert.equal(rows[0].totalNet, 0)
})

test('only net dividends are reinvested, even in gross view; a full cut can reduce income to zero', () => {
  const opts = { ...defaults, rate: 4, reinvest: true, years: 2 }
  const p = simulateIncome(null, opts)
  near(p[0].gross, 40000)
  near(p[0].net, 31874)
  near(p[1].gross, 40000 + 31874 * 0.04)
  near(p[2].reinvested, p[2].totalNet)
  const free = simulateIncome(null, { ...opts, free: true })
  near(free[2].gross, 40000 * 1.04 ** 2)
  near(free[2].net, free[2].gross)
  assert.equal(simulateIncome(null, { ...opts, reinvest: false, growth: -100 })[1].gross, 0)
})

test('backup restore validates new settings and rejects impossible inputs and numeric overflow', () => {
  const receipt = { exempt: 30, months: [{ month: 3, weight: 1 }] }
  const settings = { ...empty, hold: { 1234: { qty: 50, receipt } }, simulation: defaults }
  assert.deepEqual(restore(backupText(settings)), settings)
  const legacy = restore(backupText({ hold: {}, favs: [] }))
  assert.equal(legacy.simulation, null)
  for (const months of [
    [],
    [{ month: 13, weight: 1 }],
    [...receipt.months, ...receipt.months],
    [{ month: 2, weight: -1 }],
    [null],
  ]) {
    assert.equal(validReceipt({ exempt: 0, months }, 100), false)
  }
  assert.throws(() => restore(backupText({ ...settings, hold: { 1234: { qty: 20, receipt } } })))
  for (const patch of [
    { monthly: Infinity },
    { rate: NaN },
    { years: 0 },
    { years: 41 },
    { years: 2.1 },
    { growth: -101 },
    { free: 1 },
    { custom: 'yes' },
  ]) {
    const simulation = { ...defaults, ...patch }
    assert.equal(simulateIncome(null, simulation), null)
    assert.throws(() => restore(backupText({ ...settings, simulation })))
  }
  assert.equal(
    simulateIncome(null, { ...defaults, years: 40, rate: 100, growth: 100, principal: 1e12 }),
    null,
  )
  const stale = { ...settings, hold: { 1234: { qty: 70, receipt } } }
  assert.throws(() => mergePreferences(settings, stale, { hold: { 1234: { qty: 50 } } }))
})

const company = {
  code: '1234',
  source: 'snapshot',
  date: day,
  forecastEnd: '2027-03-31',
  year: 2026,
  dps: 110,
  history: [100, 110, 121, 133.1],
}
const mix = () =>
  planIncome(
    [
      { code: '1234', qty: 10, dps: 100, dividendSource: '手入力' },
      { code: '1235', qty: 20, dps: 100 },
      { code: '1236', qty: 10, dps: 50 },
      { code: '1237', qty: 10, dps: null },
    ],
    { 1234: { receipt: { exempt: 10, months: null } } },
    new Map([
      ['1234', company],
      ['1235', { ...company, code: '1235', dps: 200, history: [100, 80, 64, 51.2] }],
    ]),
    day,
  )
const opts = { ...defaults, growthMode: 'longest', years: 4 }
test('each holding compounds at its own historical rate through the last year, including cuts', () => {
  const base = mix()
  const rows = simulateIncome(base, opts)
  near(rows[0].gross, 3500)
  near(rows[1].gross, 3200)
  near(rows[2].gross, 2990)
  near(rows[3].gross, 2855)
  const last = rows.at(-1)
  near(last.gross, 1464.1 + 819.2 + 500)
  near(last.net, 1464.1 + (819.2 + 500) * 0.79685)
  near(last.totalGross, 3500 + 3200 + 2990 + 2855)
  const [up, down, flat, missing] = last.breakdown
  near(up.comparison.rate, 10)
  assert.equal(up.comparison.fixed, true)
  near(down.comparison.rate, -20)
  near(up.gross, 1464.1)
  near(down.gross, 819.2)
  assert.equal(flat.comparison, null)
  assert.equal(flat.gross, 500)
  assert.equal(missing.gross, null)
  assert.equal(base.gross, 3500)
  near(simulateIncome(base, { ...opts, growthMode: 'manual', growth: 5 }).at(-1).gross, 3500 * 1.05 ** 4)
  near(simulateIncome(null, { ...opts, growth: 5 }).at(-1).gross, 35000 * 1.05 ** 4)
})

test('select 10, then 5, then 3 years by availability, not by the biggest rate or the horizon', () => {
  const history = [200, 180, 160, 120, 100, 80, 75, 50, 65, 75, 100]
  const select = (h) => longestGrowth({ ...company, history: h })
  const ten = select(history)
  assert.equal(ten.years, 10)
  near(ten.rate, 100 * (0.5 ** 0.1 - 1))
  assert.equal(ten.year, 2026)
  const flat = select([100, ...history.slice(1)])
  assert.equal(flat.years, 10)
  assert.equal(flat.rate, 0)
  for (const older of [0, null, NaN, -1]) {
    const five = select([older, ...history.slice(1)])
    assert.equal(five.years, 5)
    near(five.rate, 100 * (1.25 ** 0.2 - 1))
    const three = select([...history.slice(0, 5), older, ...history.slice(6)])
    assert.equal(three.years, 3)
    near(three.rate, 100 * (2 ** (1 / 3) - 1))
    assert.equal(select([...history.slice(0, 9), older, 100]), null)
  }
  for (const [n, period] of [
    [11, 10],
    [10, 5],
    [6, 5],
    [5, 3],
    [4, 3],
    [3, undefined],
  ]) {
    assert.equal(select(history.slice(-n))?.years, period)
  }
  const p = planIncome([stock], {}, new Map([['1234', { ...company, history }]]), day)
  near(simulateIncome(p, { ...defaults, years: 1 })[1].gross, 5000 * 0.5 ** 0.1)
  near(simulateIncome(p, { ...opts, years: 20 }).at(-1).gross, 1250)
})

test('stock details and projections only extend short histories for matching periods and amounts', () => {
  const annual = { year: 2026, end: '2026-03-31', history: [60, 65, 70, 75, 80, 85, 90, ...company.history] }
  const row = { ...company, annual }
  assert.deepEqual(longestGrowth(row), dividendGrowth(row, 10))
  for (const patch of [
    { review: true },
    { checkUnits: true },
    { interim: true },
    { end: '2026-12-31' },
    { year: 2025 },
    { history: [...annual.history.slice(0, -1), 180] },
  ]) {
    const changed = { ...row, annual: { ...annual, ...patch } }
    assert.equal(dividendGrowth(changed, 10), null)
    assert.deepEqual(longestGrowth(changed), dividendGrowth(changed, 3))
  }
  assert.equal(longestGrowth({ ...row, reportedHistory: true, annual: { ...annual, review: true } }), null)
})

test('zero growth when all periods are unavailable, even with recent increases and a forecast', () => {
  for (const history of [[], [80, 90, 100], [0, 80, 90, 100], [50, null, 90, 100], [50, 70, 90, 0]]) {
    const p = planIncome([stock], {}, new Map([['1234', { ...company, history }]]), day)
    const last = simulateIncome(p, { ...opts, growth: 7, years: 40 }).at(-1)
    assert.equal(last.gross, 5000)
    assert.equal(last.breakdown[0].comparison, null)
  }
})

test('old automatic settings and duration limits migrate without mutating a restored backup', () => {
  const base = mix()
  const expected = simulateIncome(base, opts)
  for (const growthMode of ['latest', 'three']) {
    const simulation = { ...opts, growthMode, growthYears: 1, supplement: true }
    const old = restore(backupText({ ...empty, simulation }))
    assert.deepEqual(simulateIncome(base, old.simulation), expected)
    assert.deepEqual(old.simulation, simulation)
  }
  near(simulateIncome(base, { ...defaults, growth: 5, years: 2 }).at(-1).gross, 3500 * 1.05 ** 2)
})

test('reinvestment and purchases use separate rates, compounding current positions independently', () => {
  const base = mix()
  const rows = simulateIncome(
    { rows: base.rows.slice(0, 1) },
    {
      ...opts,
      rate: 5,
      monthly: 100,
      growth: 4,
      years: 2,
      reinvest: true,
    },
  )
  near(rows[1].gross, 1210)
  const net = 1100 + 110 * 0.79685
  near(rows[1].net, net)
  const purchases = 110 * 1.04 + 0.05 * (1200 + net)
  near(rows[2].purchases.gross, purchases)
  near(rows[2].gross, 1210 + purchases)
  near(rows[2].net, 1210 + purchases * 0.79685)
  near(rows[2].reinvested, 1000 + net)
})

test('supplemented actuals use unrounded annual growth without a forecast', () => {
  const annual = { year: 2026, end: '2026-03-31', history: [50, 60, 75, 90], last: 90 }
  const p = run({ dps: null, actual: [annual.end, 90] }, null, true, annual)
  assert.equal(p.added, 1)
  near(simulateIncome(p, opts).at(-1).gross, 9000 * 1.8 ** (4 / 3))
  assert.equal(run({}, null, false, { ...annual, interim: true }).rows[0].comparison, null)
})

test('large historical rates are uncapped, while overflow and invalid preferences are rejected', () => {
  const p = planIncome([stock], {}, new Map([['1234', { ...company, history: [10, 22, 48.4, 106.48] }]]), day)
  near(simulateIncome(p, opts).at(-1).gross, 5000 * 2.2 ** 4)
  assert.equal(simulateIncome(p, { ...opts, years: 40 }), null)
  const settings = { ...empty, simulation: { ...opts, supplement: true } }
  assert.deepEqual(restore(backupText(settings)), settings)
  for (const patch of [
    { growthMode: 'bad' },
    { growthYears: 0 },
    { growthYears: 5 },
    { growthYears: 1.2 },
    { supplement: 1 },
  ]) {
    const simulation = { ...opts, ...patch }
    assert.equal(simulateIncome(p, simulation), null)
    assert.throws(() => restore(backupText({ ...empty, simulation })))
  }
})
