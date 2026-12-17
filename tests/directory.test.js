import { test } from 'node:test'
import assert from 'node:assert/strict'
import data from '../src/snapshot.json' with { type: 'json' }
import { catalog, directory, lookup, match } from '../src/directory.js'
import { portfolio, recommend, enrich, simulate, sectors } from '../src/finance.js'
import { restore } from '../src/store.js'
// These fixtures describe the December 2026 market, including forecasts with an expiry.
test.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-12-17T00:00:00Z') })
const stocks = data.map(enrich)
const all = catalog(stocks, {})
const opts = { goal: 2, budget: 300000, unit: 100, scope: 'all' }
test('the search directory includes every sector and is independent of the analysis universe', () => {
  assert.ok(directory.size >= 4000)
  assert.ok(sectors.every((sector) => [...directory.values()].some((x) => x.sector === sector)))
  assert.ok([...directory.values()].every((x) => x.name && x.sector && /^[0-9][A-Z0-9]{3,4}$/.test(x.code)))
  assert.equal(all.size, directory.size)
  assert.equal(all.get('5803').source, 'snapshot')
  assert.equal(lookup(all, '5803').filter((r) => r.code === '5803').length, 1)
  assert.equal(all.get('2914').source, 'listing')
  assert.equal(all.get('1489').sector, 'ETF・ETN')
})
test('search by actual name, abbreviation, half-width, hiragana, code suffix and alphanumeric codes', () => {
  for (const [name, code] of Object.entries({
    ＪＴ: '2914',
    ' NEC ': '6701',
    日清紡HD: '3105',
    三菱ＨＣキャピタル: '8593',
    '２８５ａ.Ｔ': '285A',
    イオン: '8267',
    せっく: '3741',
    ﾌｼﾞｸﾗ: '5803',
    三井住友フィナンシャルグループ: '8316',
    94345: '94345',
    '(株)任天堂': '7974',
    JT: '2914',
  }))
    assert.equal(lookup(all, name)[0]?.code, code, name)
  assert.ok(match(all.get('8306'), '三菱UFJフィナンシャル・グループ'))
  assert.equal(lookup(all, '0000').length, 0)
})
const hold = {
  2914: { qty: 37, cost: 2300, entry: { name: '日本たばこ産業', sector: '食料品', price: null, dps: null } },
}
test('quantity alone is sufficient, ratios fall back to counts and missing values never imply a loss', () => {
  const p = portfolio([...catalog(stocks, hold).values()], hold)
  assert.equal(p.count, 1)
  assert.equal(p.positions[0].value, null)
  assert.equal(p.missingPrice, 1)
  assert.equal(p.missing, 1)
  assert.equal(p.gain, 0)
  assert.equal(p.costSum, 0)
  assert.equal(p.rate, null)
  assert.equal(p.groups['食料品'].count, 1)
  assert.ok(recommend(stocks, p, opts).length > 0)
  assert.equal(recommend(stocks, p, { ...opts, cap: 30 }).length, 0)
  const s = simulate(p, all.get('5803'), 300000, 100)
  assert.equal(s.countAfter, 50)
  assert.equal(s.afterYield, null)
  assert.equal(s.incomeShare, null)
})
test('manual entries round trip and real data is used when available', () => {
  const backup = JSON.stringify({ version: 1, settings: { hold, favs: [] } })
  assert.deepEqual(restore(backup, new Set()).hold, hold)
  const updated = structuredClone(hold)
  Object.assign(updated[2914].entry, { price: 3000, dps: 150 })
  const p = portfolio([...catalog(stocks, updated).values()], updated)
  assert.equal(p.value, 111000)
  assert.equal(p.income, 5550)
  assert.equal(p.rate, 5)
  const next = catalog([{ code: '2914', price: 3100, dps: 140, source: 'csv' }], updated)
  assert.equal(next.get('2914').price, 3100)
  assert.throws(() => restore(backup.replace('"price":null', '"price":-10'), new Set()))
})
