import { test } from 'node:test'
import assert from 'node:assert/strict'
import { defaults, planIncome, simulateIncome, validReceipt } from '../src/income.js'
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
