import test from 'node:test'
import assert from 'node:assert/strict'
import { comparisonMetric, comparisonRoster, selectCode, compareLimit } from '../src/comparison.js'
import { dividendYield } from '../src/rankViews.js'

test('comparison selections stay ordered and immutable, deduplicate and enforce the four-stock limit', () => {
  const original = Object.freeze(['5803', '505A'])
  assert.deepEqual(selectCode(original, '505A', true), original)
  const full = selectCode(selectCode(original, '5801', true), '5802', true)
  assert.equal(full.length, compareLimit)
  assert.deepEqual(selectCode(full, '9432', true), ['5803', '505A', '5801', '5802'])
  assert.deepEqual(selectCode(selectCode(full, '505A', false), '9432', true), [
    '5803',
    '5801',
    '5802',
    '9432',
  ])
  assert.deepEqual(selectCode(original, '5801', false), original)
})

test('manual holding overrides do not silently replace the ranking or turn an actual dividend into a forecast', () => {
  const row = Object.freeze({ code: '5803', price: 3000, dps: null, annual: { end: '2026-03-31', last: 25 } })
  const ranking = new Map([[row.code, row]])
  const positions = [
    { code: '5803', price: 500, dps: 30 },
    {
      code: '999X',
      name: '手入力',
      price: 200,
      dps: 0,
      dividendSource: '手入力',
      yld: 0,
      qty: 10,
      income: 0,
      actual: ['2026-03-31', 12],
    },
  ]
  const roster = comparisonRoster(ranking, positions)
  assert.equal(roster.get('5803'), row)
  assert.equal(ranking.size, 1)
  assert.equal(comparisonMetric(row, 'dps'), null)
  const custom = roster.get('999X')
  assert.equal(custom.holdingOnly, true)
  assert.equal(custom.qty, undefined)
  assert.equal(custom.score, undefined)
  assert.equal(comparisonMetric(custom, 'dps').basis, '手入力')
  assert.equal(comparisonMetric(custom, 'yld').value, 0)
  assert.equal(comparisonMetric(custom, 'last').value, 12)
})

test('yield labels and dates are kept independent of the price date and the forecast period', () => {
  const stock = { date: '2026-12-15', price: 2500, forecastEnd: '2027-03-31', yld: 2, dps: 50 }
  const annual = { end: '2026-03-31', periodYield: 1.98, last: 40 }
  const newer = { value: 1.7, date: '2026-12-16' }
  for (const [s, metric, basis, date] of [
    [stock, null, '予想', stock.date],
    [stock, newer, '最新期', newer.date],
    [{ ...stock, yld: null }, null, '実績', stock.date],
    [{ price: null }, null, '期末参考', annual.end],
  ]) {
    const displayYield = dividendYield(s, annual, metric, '2026-12-19')
    const result = comparisonMetric({ ...s, displayYield }, 'yld')
    assert.equal(result.basis, basis)
    assert.equal(result.date, date)
    assert.equal(result.value, displayYield.value)
  }
  assert.equal(comparisonMetric({ annual }, 'yld'), null)
  assert.equal(comparisonMetric(stock, 'dps').date, stock.forecastEnd)
})

test('actual and estimated metrics carry their own dates, including zero and negative values', () => {
  const s = {
    payout: 0,
    estimated: true,
    epsYoY: -14.2,
    forecastEnd: '2027-03-31',
    annual: { end: '2026-03-31', profitYoY: 0, epsYoY: 12.2, payout: 54.5, pe: null },
  }
  assert.deepEqual(comparisonMetric(s, 'payout'), { value: 0, basis: '予想', date: s.forecastEnd })
  assert.deepEqual(comparisonMetric(s, 'epsYoY'), { value: -14.2, basis: '予想・概算', date: s.forecastEnd })
  assert.deepEqual(comparisonMetric(s, 'profitYoY'), { value: 0, basis: '実績', date: s.annual.end })
  assert.equal(comparisonMetric(s, 'pe'), null)
  assert.equal(comparisonMetric({ score: NaN }, 'score'), null)
})

test('per-share dividends align with the split-adjusted result shown by the ranking', () => {
  const annual = { end: '2026-03-31', last: 100 }
  const stock = {
    price: 2000,
    date: '2026-12-16',
    splits: [['2026-09-01', 2]],
    annual,
    history: [100],
    last: 100,
  }
  const displayYield = dividendYield(stock, annual, null, '2026-12-19')
  assert.equal(displayYield.value, 2.5)
  assert.deepEqual(comparisonMetric({ ...stock, displayYield }, 'last'), {
    value: 50,
    basis: '分割調整後',
    date: annual.end,
  })
  assert.equal(comparisonMetric(stock, 'dps'), null)
  assert.equal(comparisonMetric({ ...stock, year: 2026 }, 'last').date, '2026')
})
