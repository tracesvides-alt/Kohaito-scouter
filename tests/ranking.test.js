import test from 'node:test'
import assert from 'node:assert/strict'
import { enrich, rankingScore, portfolio, recommend } from '../src/finance.js'
import { rankingRows, annualRecord } from '../src/ranking.js'
import { domestic } from '../src/universe.js'
import snapshot from '../src/snapshot.json' with { type: 'json' }
import financials from '../public/fundamentals.json' with { type: 'json' }
import history from '../public/annual-history.json' with { type: 'json' }

const bundle = { financials, history }
// These fixtures describe the December 2026 market, including forecasts with an expiry.
test.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-12-17T00:00:00Z') })
const stocks = snapshot.map(enrich)
// New listings may not have filed their first accounts. Keep the exact baseline
// assertion for the original bundle, then check evidence and coverage on future rolls.
const baseline = financials.asOf === '2026-12-15'
test('domestic ranking covers the directory without inventing scores for recent IPOs', () => {
  for (const goal of [0, 1, 2]) {
    const r = rankingRows(stocks, bundle, goal)
    assert.equal(r.byCode.size, domestic.length)
    assert.equal(r.rows.length, new Set(r.rows.map((s) => s.code)).size)
    assert.ok(r.primary > 3400)
    assert.ok(r.ratedPrimary / r.primary >= 0.98)
    if (baseline) assert.equal(r.ratedPrimary, 3689)
    for (const s of r.rows) {
      if (s.score == null) {
        assert.equal(s.evaluation.available, 0)
        assert.equal(s.sectorRank, undefined)
        continue
      }
      assert.ok(s.evaluation.available > 0 && s.evaluation.available <= s.evaluation.maximum, s.code)
      assert.ok(Number.isInteger(s.score) && s.score >= 0 && s.score <= 100, s.code)
      assert.ok(s.sectorRank >= 1 && s.sectorRank <= s.sectorSize)
    }
  }
})
test('a quote without financials does not erase a documented score or introduce a forecast into a quote', () => {
  const all = domestic.map((s) => enrich({ ...s, source: 'market-jq', date: '2026-12-11', price: 500 }))
  const result = rankingRows(all, bundle, 1)
  assert.ok(result.ratedPrimary >= result.primary * 0.98)
  if (baseline) assert.ok(result.byCode.get('642A').reference)
  assert.equal(result.byCode.get('642A').yld, null)
  assert.ok(result.rows.every((s) => !s.eligible))
})
test('a single component is scored near the midpoint and can be zero without being missing', () => {
  const high = enrich({ price: 1000, dps: 100 })
  const zero = enrich({ price: 1000, dps: 0 })
  assert.equal(high.score, 56)
  assert.ok(zero.score < 50)
  assert.equal(zero.eligible, false)
  assert.equal(rankingScore(zero, 1).parts[4], 0)
  assert.equal(rankingScore(enrich({ price: 1000 }), 1).total, null)
  assert.equal(rankingScore(enrich({ price: 1000, eps: -1 }), 1).parts[4], 0)
})
test('annual actuals never become forward dividends, prices, or recommendations', () => {
  const r = rankingRows(stocks, bundle, 1)
  const toray = r.byCode.get('3402')
  assert.equal(toray.source, 'annual')
  assert.ok(toray.annual.last > 0 && toray.score > 0)
  assert.equal(toray.yld, null)
  assert.equal(toray.eligible, false)
  assert.equal(toray.dps, undefined)
  const p = portfolio(stocks, {})
  const options = { goal: 1, unit: 1, budget: 300000, scope: 'all', max: 10 }
  const codes = (list) => recommend(list, p, options).map((s) => s.code)
  assert.deepEqual(codes(r.rows), codes(stocks))
  const updated = enrich({
    ...toray,
    source: 'market-jq',
    price: 1000,
    forecastEnd: '2027-03-31',
    dps: 0,
    eps: 50,
  })
  const current = rankingRows([updated], bundle, 1, [toray]).byCode.get('3402')
  assert.equal(current.yld, 0)
  assert.equal(current.evaluation.parts[4], 0)
  assert.equal(current.eligible, false)
})
test('gaps and possible share splits are not counted as a dividend growth streak', () => {
  const hist = (rows) => annualRecord('1000', { history: { rows: { 1000: rows } } })
  assert.deepEqual(hist({ '2024-03': 10, '2026-03': 14 }).history, [14])
  const split = hist({ '2024-03': 10, '2025-03': 30, '2026-03': 40 })
  assert.equal(split.review, true)
  assert.equal(split.streak, null)
  assert.equal(split.growth, null)
})
test('unscored entries do not receive their sector median as a score or a ranking', () => {
  const group = [1, 2, 3].map((v, i) =>
    enrich({ code: String(1001 + i), sector: '食品', dps: v, price: 100 }),
  )
  const r = rankingRows(group, {}, 1, [{ code: '1000', name: '未取得', source: 'listing', sector: '食品' }])
  assert.equal(r.scored, 3)
  const row = r.byCode.get('1000')
  assert.equal(row.score, null)
  assert.equal(row.sectorRank, undefined)
  assert.equal(row.peerMedian, group[1].score)
})
