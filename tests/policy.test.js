import test from 'node:test'
import assert from 'node:assert/strict'
import { currentPolicy, publishedPolicy, matchesPolicy, policyBadge } from '../src/dividendPolicy.js'
import policies from '../src/dividendPolicies.json' with { type: 'json' }
import examples from '../src/snapshot.json' with { type: 'json' }
import { dateOk } from '../src/dates.js'
import { rankingRows } from '../src/ranking.js'

const day = '2026-12-18'

test('each reviewed policy maps to a listed issuer and a dated, secure disclosure', () => {
  for (const [code, p] of Object.entries(policies)) {
    assert.ok(dateOk(p.checked), code)
    if (p.through) assert.ok(dateOk(p.through) && p.through >= p.checked, code)
    const link = new URL(p.source)
    assert.equal(link.protocol, 'https:')
    assert.equal(link.username + link.password, '')
    if (link.hostname === 'www2.jpx.co.jp') assert.ok(link.pathname.startsWith('/disc/' + code + '0/'))
    assert.ok(
      p.issuer && p.period && (p.note || p.doe || p.progressive || p.payout || p.floor || p.total),
      code,
    )
    assert.equal(publishedPolicy(code), p, code)
    assert.equal(currentPolicy(code, p.checked), p)
  }
  for (const { code } of examples) assert.ok(publishedPolicy(code), code)
})

test('exclude unverified, future and expired targets while preserving disclosure links', () => {
  assert.equal(currentPolicy('0000', day), null)
  assert.equal(currentPolicy('4204', '2026-12-16'), null)
  assert.equal(currentPolicy('4204', '2027-12-18'), null)
  assert.ok(currentPolicy('3105', '2026-12-31'))
  assert.equal(currentPolicy('3105', '2027-01-01'), null)
  assert.ok(publishedPolicy('3105').source)
  assert.ok(!matchesPolicy(null, 'verified') && matchesPolicy(null, ''))
  assert.ok(!matchesPolicy(policies['4204'], 'source'))
  assert.equal(policyBadge(null), '')
})

test('progressive wording, maintain-or-increase, consecutive raises and targets are distinct', () => {
  const sekisui = currentPolicy('4204', day)
  assert.ok(matchesPolicy(sekisui, 'both'))
  assert.match(sekisui.doe, /3\.5%/)
  assert.match(sekisui.total, /0\.5/)
  assert.ok(matchesPolicy(currentPolicy('8267', day), 'maintain'))
  assert.ok(!matchesPolicy(currentPolicy('8267', day), 'progressive'))
  assert.ok(!matchesPolicy(currentPolicy('9432', day), 'progressive'))
  assert.ok(matchesPolicy(currentPolicy('5401', day), 'floor'))
  assert.ok(!matchesPolicy(currentPolicy('5401', day), 'doe'))
  assert.match(currentPolicy('5803', day).payout, /40%/)
  assert.match(currentPolicy('4202', day).doe, /5%/)
})

test('filtering is independent of scores, CSV text and forecast coverage', () => {
  const { byCode } = rankingRows([], { day }, 1)
  for (const code of Object.keys(policies))
    assert.deepEqual(byCode.get(code)?.returnPolicy, policies[code], code)
  const s = byCode.get('4204')
  const old = rankingRows([], { day: '2026-12-16' }, 1).byCode.get('4204')
  assert.equal(old.returnPolicy, null)
  assert.equal(s.score, old.score)
  assert.equal(s.dps, old.dps)
  assert.equal(s.displayYield, old.displayYield)
})
