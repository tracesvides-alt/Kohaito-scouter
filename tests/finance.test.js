import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import {
  alerts,
  cagr,
  change,
  consecutive,
  enrich,
  portfolio,
  recommend,
  score,
  sectors,
  simulate,
  weights,
} from '../src/finance.js'
import { csvExample, parseCSV, restore } from '../src/store.js'

const rows = JSON.parse(readFileSync(new URL('../src/snapshot.json', import.meta.url)))
// These fixtures describe the December 2026 market, including forecasts with an expiry.
test.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-12-17T00:00:00Z') })
const stocks = rows.map(enrich)
const fuji = stocks.find((s) => s.code === '5803')
const empty = portfolio(stocks, {})
const options = { goal: 2, unit: 100, budget: 300000, scope: 'all', max: 10 }
test('reference data and score weights are internally consistent', () => {
  assert.equal(sectors.length, 33)
  assert.equal(new Set(rows.map((r) => r.code)).size, 24)
  for (const s of stocks) {
    assert.ok(sectors.includes(s.sector), s.code)
    assert.ok(s.price > 0 && s.price <= s.high, s.code)
    for (const goal of [0, 1, 2]) {
      const { total } = score(s, goal)
      assert.ok(total >= 0 && total <= 100)
      assert.equal(
        weights[goal].reduce((x, y) => x + y),
        100,
      )
    }
  }
})
test('growth rates distinguish missing data, losses and unchanged dividends', () => {
  assert.equal(change(2, -4), null)
  assert.equal(change(null, 4), null)
  assert.equal(change(-1, 2), -150)
  assert.equal(cagr([2, 3, 4, 16], 3), 100)
  assert.equal(cagr([2, null, 4, 16], 3), null)
  assert.equal(consecutive([2, 4, 4, 5]), 1)
  assert.equal(consecutive([2, 4, 4, 5], true), 3)
  assert.equal(consecutive([4, 5, 2, 3]), 1)
  assert.equal(consecutive([4, 5, null]), null)
  assert.equal(enrich({ dps: 31, price: 1000, eps: 100 }).payout, 31)
  assert.equal(enrich({ dps: 31, price: 1000, eps: -1 }).payout, null)
})
test('intent is required each time, a high relative yield can surface in growth mode', () => {
  assert.deepEqual(recommend(stocks, empty, { ...options, goal: null }), [])
  assert.equal(recommend(stocks, empty, options)[0].code, '5803')
  assert.ok(fuji.opportunity && fuji.mult > 1.5)
  assert.ok(!recommend(stocks, empty, { ...options, goal: 0 }).some((s) => s.code === '5803'))
  assert.equal(enrich({ ...fuji, refYield: null }).opportunity, false)
  assert.equal(enrich({ ...fuji, refPe: 8 }).opportunity, false)
  assert.equal(enrich({ ...fuji, rank: 25 }).opportunity, false)
  assert.equal(alerts([fuji], {}).length, 1)
})
test('exclude forecast cuts, losses, excessive payout and unverified events', () => {
  for (const changes of [
    { dps: null },
    { dps: 0 },
    { dps: 20 },
    { eps: -4 },
    { eps: 50 },
    { revision: -6 },
    { special: 10 },
    { review: true },
  ]) {
    const s = enrich({ ...fuji, ...changes })
    assert.ok(!s.eligible)
    assert.deepEqual(recommend([s], empty, options), [])
  }
})
test('position totals, lot size, buy more, new purchases and holding limits', () => {
  const p = portfolio(stocks, { 5803: { qty: 200, cost: 1800 }, 9433: { qty: 100 } })
  assert.equal(p.value, 733600)
  assert.equal(p.gain, 88600)
  assert.equal(p.groups['非鉄金属'].income, 16000)
  assert.equal(simulate(p, fuji, 300000, 1).qty, 133)
  assert.equal(simulate(p, fuji, 300000, 100).qty, 100)
  assert.deepEqual(recommend([fuji], p, { ...options, scope: 'new' }), [])
  assert.equal(recommend([fuji], p, { ...options, scope: 'held' })[0].sim.inc, 8000)
  assert.deepEqual(recommend(stocks, p, { ...options, scope: 'new', max: 2 }), [])
  assert.deepEqual(recommend([fuji], p, { ...options, budget: 224299 }), [])
})
test('reject concentration when even one of income or value exceeds the post-buy cap', () => {
  for (const sector of ['鉄鋼', '保険業']) {
    const other = enrich({ ...fuji, code: '1000', sector: '食料品', price: 8000, dps: 50 })
    const a = enrich({ ...fuji, sector })
    const p = portfolio([other], { 1000: { qty: 100 } })
    const t = simulate(p, a, 300000, 100)
    assert.ok(t.valueShare < 30 && t.incomeShare > 30)
    assert.equal(recommend([a], p, options).length, 1)
    assert.deepEqual(recommend([a], p, { ...options, cap: 30 }), [])
    assert.deepEqual(recommend([a], p, { ...options, exclude: [sector] }), [])
    assert.equal(recommend([a], p, { ...options, cap: 70 }).length, 1)
  }
})
test('CSV validates required columns, dates, sector and uniqueness, supports alphanumeric tickers', () => {
  const csv = csvExample().replace('0000,', '137a,')
  assert.equal(parseCSV(csv)[0].code, '137A')
  assert.throws(() => parseCSV(csvExample()))
  assert.throws(() => parseCSV(csv.replace('2026-12-14', '2026-02-31')))
  assert.throws(() => parseCSV(csv.replace('情報・通信業', '不明')))
  assert.throws(() => parseCSV(csv + '\n' + csv.split('\n')[1]))
})
test('private backup only restores positions in the active catalog', () => {
  const data = JSON.stringify({
    version: 1,
    settings: { hold: { 5803: { qty: 2, cost: null } }, targets: { 5803: 3 }, favs: ['5803'] },
  })
  assert.deepEqual(restore(data, new Set(['5803'])).hold['5803'], { qty: 2, cost: null })
  assert.throws(() => restore(data, new Set()))
})

test('existing sector concentration takes precedence over a temporary yield spike', () => {
  const p = portfolio(stocks, { 5803: { qty: 200 }, 9433: { qty: 100 } })
  const candidates = recommend(stocks, p, options)
  assert.equal(candidates[0].sim.concentrated, false)
  assert.ok(candidates.findIndex((s) => s.code === '5803') > 0)
  assert.ok(!recommend(stocks, p, { ...options, cap: 30 }).some((s) => s.sector === '非鉄金属'))
})
test('choose the largest lot that satisfies both caps, even when the full budget would not fit', () => {
  const other = enrich({ ...fuji, code: '1000', sector: '食料品', price: 8000, dps: 100 })
  const p = portfolio([other], { 1000: { qty: 100 } })
  const small = simulate(p, fuji, 300000, 1, 30)
  assert.equal(small.qty, 53)
  assert.ok(small.incomeShare <= 30 && small.valueShare <= 30 && small.limited)
  assert.equal(simulate(p, fuji, 300000, 100, 30).qty, 0)
  assert.equal(simulate(p, fuji, 1000000, 100, 50).qty, 100)
  assert.equal(simulate(p, fuji, 1000000, 1, 50).qty, 125)
  assert.equal(simulate(empty, fuji, 300000, 1, 50).qty, 0)
})
