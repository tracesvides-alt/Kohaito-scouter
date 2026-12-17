import test from 'node:test'
import assert from 'node:assert/strict'
import holdings from '../public/annual-dividends.json' with { type: 'json' }
import financials from '../public/fundamentals.json' with { type: 'json' }
import { bestActual, validActual, holdingDividend } from '../src/dividends.js'
import { stagedEvictions, trimCompanies } from '../src/cacheLimits.js'

test('every recent JPY annual DPS in the ranking also ships in the portfolio file', () => {
  assert.equal(financials.asOf, holdings.asOf)
  const mismatch = []
  for (const [code, row] of Object.entries(financials.rows)) {
    const expected = [row[0], row[8]]
    if (!validActual(expected, financials.asOf)) continue
    const actual = holdings.rows[code]
    if (actual?.[0] !== expected[0] || actual?.[1] !== expected[1]) mismatch.push(code)
  }
  assert.deepEqual(mismatch, [])
})
test('offline portfolio fallback uses matching annual results only, never an income forecast', () => {
  const day = '2026-12-17'
  const examples = {
    '505A': ['2026-05-31', 32],
    '559A': ['2026-06-30', 21.44],
    '598A': ['2026-06-30', 3],
    '604A': ['2026-07-31', 20],
  }
  const fixture = { rows: {}, yieldInputs: {} }
  for (const [code, [end, amount]] of Object.entries(examples)) {
    fixture.rows[code] = [end, 0, null, null, null, null, null, null, amount, null]
    const actual = bestActual(code, day, null, null, fixture)
    assert.deepEqual(actual, examples[code])
    const result = holdingDividend({ code, source: 'listing' }, null, actual, day)
    assert.equal(result.dps, null)
    assert.equal(result.yld, null)
    assert.deepEqual(result.actual, actual)
  }
  const fresh = ['2026-07-31', 0]
  assert.deepEqual(bestActual('505A', day, ['2026-12-31', 5], fresh, fixture), fresh)
  assert.deepEqual(bestActual('505A', day, fresh, ['2026-07-31', 50], fixture), fresh)
  assert.equal(bestActual('505A', '2028-01-01', null, null, fixture), null)
  fixture.yieldInputs['505A'] = [30, 10, 1]
  assert.equal(bestActual('505A', day, null, null, fixture), null)
  assert.equal(bestActual('505A', day, null, null, undefined), null)
})
test('expiration and size limits leave resume pages and committed state intact', () => {
  const pages = Array.from({ length: 325 }, (_, i) => ({
    key: 'jquants:reports:' + i,
    job: 'finished',
    saved: '2026-12-10',
  }))
  const old = (key) => ({ key, saved: '2025-09-01', job: 'abandoned' })
  const drops = stagedEvictions(
    [
      ...pages,
      old('zenith:expired'),
      old('active'),
      old('schedule-link'),
      { ...old('zenith:one'), job: 'resume' },
      { ...old('zenith:two'), job: 'yield' },
    ],
    new Set(['resume', 'yield']),
    '2026-12-17',
  )
  assert.equal(drops.length, 6)
  assert.ok(drops.includes('zenith:expired') && drops.filter((x) => x.startsWith('jquants:')).length === 5)
  const cache = new Map(pages.map((p) => [p.key, { until: 123 }]))
  cache.set('expired', { until: 100 })
  trimCompanies(cache, 100)
  assert.equal(cache.size, 64)
  assert.ok(!cache.has('expired') && cache.has(pages.at(-1).key))
})
