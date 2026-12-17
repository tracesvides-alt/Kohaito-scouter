import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readPreferences, commitPreferences, backupText } from '../src/preferences.js'
import { empty, namespace, restore, csvExample, parseCSV } from '../src/store.js'
import { validCache, validStock, readBundle } from '../src/validation.js'
import { prepareMarket } from '../src/marketValidation.js'
import { withCloses } from '../src/closePrices.js'
import { dividendYield, meetsThreshold, compareRows } from '../src/rankViews.js'
import { alerts, enrich, portfolio, recommend } from '../src/finance.js'
import { holdingDividend } from '../src/dividends.js'
import { rankingRows } from '../src/ranking.js'
import { zenithYields, domestic } from '../src/universe.js'
import { updateMarket } from '../src/schedule.js'
import financials from '../public/fundamentals.json' with { type: 'json' }
import history from '../public/annual-history.json' with { type: 'json' }
import snapshot from '../src/snapshot.json' with { type: 'json' }

const day = '2026-12-17',
  yesterday = '2026-12-16'
const initial = { ...empty, hold: { 5803: { qty: 5, cost: 1400 } }, budget: 450000, cap: 35 }
function memory(raw = JSON.stringify(initial)) {
  const map = new Map([[namespace, raw]])
  return { getItem: (k) => map.get(k) ?? null, setItem: (k, v) => map.set(k, v) }
}
test('concurrent changes merge per symbol, including removes, but a conflicting edit is refused', () => {
  const db = memory()
  const a = readPreferences(db),
    b = readPreferences(db)
  const write = (state, fields) => commitPreferences(state, fields, false, db)
  const save = write(a, { hold: { 5803: { qty: 14, cost: 1400 } }, targets: { 5803: 4 }, favs: ['5803'] })
  const merged = write(b, {
    hold: { ...initial.hold, 7203: { qty: 8 } },
    targets: { 7203: 3 },
    favs: ['7203'],
  })
  assert.equal(merged.prefs.hold['5803'].qty, 14)
  assert.deepEqual(merged.prefs.favs, ['5803', '7203'])
  assert.deepEqual(merged.prefs.targets, { 5803: 4, 7203: 3 })
  assert.throws(() => write(b, { hold: { 5803: { qty: 13 } } }), /別のタブ/)
  assert.throws(() => write(b, { targets: { 5803: 2 } }), /別のタブ/)
  assert.throws(() => commitPreferences(b, initial, true, db), /復元/)
  assert.deepEqual(write(save, { hold: {} }).prefs.hold, { 7203: { qty: 8 } })
  assert.throws(() => write(save, { hold: { 5803: { qty: 7 } } }), /別のタブ/)
  assert.equal(readPreferences(db).prefs.hold['5803'], undefined)
})
test('damaged preferences cannot be overwritten automatically and explicit recovery retains the original', () => {
  for (const raw of [
    '{',
    'null',
    '[]',
    '{"hold":null}',
    '{"hold":{},"favs":{}}',
    '{"hold":{"5803":{}}}',
    '{"hold":{},"targets":[]}',
    '{"hold":{},"exclude":"a"}',
  ]) {
    const db = memory(raw)
    db.setItem(namespace + '_previous', JSON.stringify(initial))
    const state = readPreferences(db)
    assert.ok(state.blocked)
    assert.deepEqual(state.previous, initial)
    assert.throws(() => commitPreferences(state, { favs: [] }, false, db))
    assert.equal(db.getItem(namespace), raw)
    commitPreferences(state, state.previous, true, db)
    assert.equal(db.getItem(namespace + '_damaged'), raw)
    assert.equal(readPreferences(db).blocked, false)
  }
  assert.equal(readPreferences(memory(null)).blocked, false)
})
test('quota failures never commit a new holding or a false success', () => {
  for (const fail of [namespace, namespace + '_previous']) {
    const db = memory()
    const set = db.setItem
    db.setItem = (k, v) => {
      if (k === fail) throw new DOMException('Quota', 'QuotaExceededError')
      set(k, v)
    }
    assert.throws(
      () => commitPreferences(readPreferences(db), { hold: { 5803: { qty: 20 } } }, false, db),
      /Quota/,
    )
    assert.equal(readPreferences(db).prefs.hold['5803'].qty, 5)
  }
})
test('restore round-trips diagnosis settings and preserves them for an older backup', () => {
  const catalog = new Set(['5803'])
  assert.deepEqual(restore(backupText(initial), catalog), initial)
  const legacy = { hold: initial.hold, favs: [], targets: {} }
  assert.deepEqual(restore(backupText(legacy), catalog, initial), initial)
})
test('one malformed row never tears down rankings or silently poisons peers', () => {
  const clean = readBundle(financials, true)
  assert.equal(clean.rejected, 0)
  assert.equal(readBundle(history).rejected, 0)
  const f = { ...financials, rows: { ...financials.rows, 5803: {} } }
  const safe = readBundle(f, true)
  assert.equal(safe.rejected, 1)
  assert.equal(safe.rows['5803'], undefined)
  assert.deepEqual(safe.rows['6036'], financials.rows['6036'])
  assert.throws(() => readBundle({ ...f, columns: 'wrong' }, true))
  assert.throws(() => readBundle({ ...f, rows: { 5803: [] } }, true))
  const invalid = { ...financials, yieldInputs: { ...financials.yieldInputs, 6036: {} } }
  assert.equal(readBundle(invalid, true).rejected, 1)
  const list = domestic.filter((r) => ['5803', '6036'].includes(r.code))
  assert.equal(rankingRows([], { financials: f, history, day }, 1, list).byCode.get('6036').annual.last, 100)
  assert.equal(rankingRows([], { financials: invalid, history, day }, 1, list).rows.length, 2)
})
test('split adjustment follows the security across all price sources and never adjusts a forecast twice', () => {
  const s = domestic.find((r) => r.code === '6036')
  const data = { date: yesterday, prices: { 6036: 1800 }, splits: { 6036: [['2026-11-01', 2]] } }
  const a = { last: 100, end: '2026-06-30', periodYield: 3.71 }
  for (const source of ['market-jq', 'market-zenith', 'jquants', 'csv', 'manual']) {
    const stock = enrich({ ...s, date: day, source, price: 1800 }, day)
    const [row] = withCloses([stock], data, [s], day)
    assert.equal(row.source, source)
    assert.equal(row.date, day)
    const y = dividendYield(row, a, null, day)
    assert.equal(y.value.toFixed(2), '2.78')
    assert.equal(y.adjusted, 50)
    assert.equal(dividendYield({ ...row, yld: 3 }, a, null, day).value, 3)
    assert.equal(dividendYield(row, { ...a, last: 50, adjustedThrough: day }, null, day).value, y.value)
    assert.equal(dividendYield(stock, a, null, day).basis, '期末参考')
    assert.equal(meetsThreshold({ displayYield: y }, 1), false)
  }
  assert.equal(a.last, 100)
})
test('a historical period yield is separated from a yield threshold and ranked after priced shares', () => {
  const old = { displayYield: { basis: '期末参考', value: 9 } }
  const priced = { displayYield: { basis: '実績', value: 3 } }
  assert.equal(meetsThreshold(old, 1), false)
  assert.equal(meetsThreshold(priced, 1), true)
  for (const reverse of [true, false]) assert.ok(compareRows(priced, old, 'yld', reverse) < 0)
})
const list = domestic.slice(0, 20)
const row = (s, date) => ({
  ...s,
  source: 'market-jq',
  price: 1000,
  date,
  forecastEnd: '2027-03-31',
  eps: 100,
  dps: 40,
  history: [10, 15, 20, 25],
})
const batch = (date = day) => ({
  id: 'j',
  provider: 'jquants',
  free: false,
  day,
  asOf: date,
  total: list.length,
  on: true,
  rows: list.map((s) => row(s, date)),
})
test('market validation rejects invalid caches, thin, old, duplicate and unpriced results', () => {
  const valid = batch()
  assert.ok(validCache(valid))
  assert.ok(!validCache({ ...valid, rows: null }))
  assert.ok(!validStock({ ...valid.rows[0], history: {} }))
  assert.ok(!validStock({ ...valid.rows[0], date: '2026-02-30' }))
  assert.ok(!validCache({ ...valid, provider: 'other' }))
  for (const market of [
    { ...valid, rows: [valid.rows[0]] },
    { ...valid, rows: [...valid.rows, valid.rows[0]] },
    batch('2026-10-02'),
    batch('2026-12-18'),
    { ...valid, rows: valid.rows.map((r) => ({ ...r, eps: null })) },
    { ...valid, rows: valid.rows.map((r) => ({ ...r, price: 0 })) },
  ])
    assert.throws(() => prepareMarket(market, null, list, day), /前回/)
  assert.throws(() => prepareMarket(batch(yesterday), valid, list, day), /基準日/)
  assert.throws(() => prepareMarket({ ...valid, rows: [valid.rows[0]] }, null, domestic, day), /前回/)
  const free = { ...batch('2026-09-23'), free: true }
  assert.equal(prepareMarket(free, null, list, day).fresh, 20)
})
test('a small gap and a single stale quote retain the last good values with their own dates', () => {
  const old = batch(yesterday)
  const input = batch()
  input.rows.pop()
  input.rows[0] = { ...input.rows[0], price: 800, date: '2026-12-15' }
  const result = prepareMarket(input, old, list, day)
  assert.equal(result.fresh, 18)
  assert.equal(result.retained, 2)
  assert.equal(result.rows.length, 20)
  for (const kept of result.rows.filter((r) => r.retained)) {
    assert.equal(kept.price, 1000)
    assert.equal(kept.date, yesterday)
  }
  assert.equal(old.rows[0].retained, undefined)
})
test('yield-only batches reject stale dates, and retain missing metrics including zero', async () => {
  const request = async () => ({
    rows: list
      .slice(0, 2)
      .map(({ code }, i) => ({
        symbol: code,
        dividendCurrency: 'JPY',
        priceDate: i ? '2025-10-12' : day,
        dividendYield: 0.03,
      })),
  })
  await assert.rejects(zenithYields({ list: list.slice(0, 4), day, request }), /前回/)
  const quick = (date) => ({
    ...batch(date),
    provider: 'zenith',
    count: list.length,
    rows: Object.fromEntries(list.map((s) => [s.code, { date, value: 0 }])),
  })
  const old = quick(yesterday),
    fresh = quick(day)
  const key = list[0].code
  fresh.rows[key] = { date: '2025-11-11', value: 12 }
  const result = prepareMarket(fresh, old, list, day, true)
  assert.deepEqual(result.rows[key], { date: yesterday, value: 0, retained: true })
  assert.equal(result.retained, 1)
})
test('a stale weekly update cannot replace the last usable dataset', async () => {
  const old = { week: '2026-12-12', prices: { [list[0].code]: { date: yesterday, price: 1000 } } }
  const api = {
    remaining: 10000,
    async start() {},
    async request() {
      return { rows: list.map((s) => ({ symbol: s.code, price: 500, priceDate: '2026-10-01' })) }
    },
  }
  const result = await updateMarket({ old, list, api, day: '2026-12-19', mode: 'weekly' })
  assert.equal(result.status, 'coverage')
  assert.deepEqual(result.prices, old.prices)
  assert.equal(result.week, old.week)
})
test('forecast end is inclusive, then all screens remove the stale estimate even before a new quote', () => {
  const s = {
    ...row(list[0], '2026-11-29'),
    forecastEnd: '2026-11-30',
    reportedEpsGrowth: 22,
    reportedProfitGrowth: 25,
  }
  const valid = enrich(s, s.forecastEnd)
  const held = portfolio([], {})
  const opts = { goal: 0, unit: 1, budget: 5000, scope: 'all' }
  const target = { [s.code]: 3 }
  assert.equal(valid.yld, 4)
  assert.equal(alerts([valid], target, s.forecastEnd).length, 1)
  assert.equal(recommend([valid], held, opts, s.forecastEnd).length, 1)
  for (const priceDay of [s.date, day]) {
    const raw = { ...s, date: priceDay }
    const expired = enrich(raw, day)
    for (const k of ['yld', 'eps', 'dps', 'epsYoY', 'profitYoY', 'payout']) assert.equal(expired[k], null, k)
    assert.equal(expired.eligible, false)
    assert.equal(holdingDividend(raw, null, null, day).dps, null)
    assert.equal(holdingDividend(raw, { dps: 0 }, null, day).dps, 0)
    assert.equal(dividendYield(valid, null, null, day), null)
    assert.equal(recommend([valid], held, opts, day).length, 0)
    assert.equal(alerts([valid], target, day).length, 0)
    assert.equal(rankingRows([valid], { day }, 1, []).byCode.get(s.code).yld, null)
  }
})
test('all 24 sample forecasts expire even if prices have not changed, manual price overrides survive', () => {
  for (const raw of snapshot) {
    const stale = enrich(raw, '2027-05-01')
    assert.equal(stale.dps, null)
    assert.equal(holdingDividend(raw, null, null, '2027-05-01').dps, null)
    assert.equal(holdingDividend(raw, { price: 1200 }, null, day).price, 1200)
  }
})
test('unconfirmed and withdrawn estimates cannot trigger a new recommendation or alert', () => {
  const today = '2026-12-17'
  const raw = row(list[0], today)
  const open = portfolio([], {})
  for (const update of [
    { withdrawn: true },
    { forecastEnd: null },
    { source: 'csv', forecastEnd: null },
    { dividendDate: '2026-12-18' },
  ]) {
    const item = enrich({ ...raw, ...update }, today)
    assert.equal(item.eligible, false)
    assert.equal(alerts([item], { [item.code]: 3 }, today).length, 0)
    assert.equal(recommend([item], open, { goal: 1, budget: 3000, unit: 1 }, today).length, 0)
  }
  const input = csvExample().replace('0000,', '5803,')
  assert.equal(parseCSV(input, today)[0].forecastEnd, '2027-03-31')
  assert.throws(() => parseCSV(input.replace('2026-12-14', '2026-12-18'), today), /date/)
  assert.throws(() => parseCSV(input.replace('2027-03-31', '2027-02-29'), today), /forecastEnd/)
})
