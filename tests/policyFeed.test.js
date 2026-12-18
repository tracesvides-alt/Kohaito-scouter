import test from 'node:test'
import assert from 'node:assert/strict'
import { collectPolicies, parsePolicy, activeFeed, validFeed, maxPages } from '../src/policyFeed.js'
import { matchesPolicy, currentPolicy } from '../src/dividendPolicy.js'
import { reportLinks, issuerLinks } from '../src/policySources.js'
import reports from '../public/policy-reports.json' with { type: 'json' }
import issuers from '../src/issuerSources.json' with { type: 'json' }
import { domestic } from '../src/universe.js'
import { directory, listingDate } from '../src/directory.js'
import { rankingRows } from '../src/ranking.js'

const day = '2026-12-18'
const stock = directory.get('6758')
const row = {
  symbol: stock.code,
  policyStatus: 'current',
  doe: { value: 0.035, qualifier: 'at_least' },
  payoutRatio: { rangeLow: 0.3, rangeHigh: 0.45 },
  totalReturnRatio: { value: 0.6 },
  progressivePolicy: 'explicit',
  dividendFloor: { amount: 42, currency: 'JPY', basis: 'annual', perShareBasis: true },
  conditions: { relation: 'higher_of' },
  summaryJa: 'テスト用方針',
  source: { docId: 'S123ABCD', publishedAt: '2026-10-01' },
}
const sample = () => collectPolicies(async () => ({ rows: [row] }), [stock], day)
test('all ranked codes have issuer-specific JPX links and annual references are consistent with the directory', () => {
  assert.equal(reports.directory, listingDate)
  assert.ok(Object.keys(reports.rows).length > domestic.length * 0.88)
  for (const { code } of domestic) {
    const links = issuerLinks(code)
    assert.equal(new URL(links.exchange).searchParams.get('topSearchStr'), code)
    if (issuers[code] && issuers[code][0] === directory.get(code).name) assert.ok(links.other)
    if (reports.rows[code]) {
      const r = reportLinks(reports, code, reports.asOf)
      assert.ok(r, code)
      assert.ok(decodeURIComponent(r.text).includes('【配当政策】'))
      assert.ok(r.pdf.endsWith(reports.rows[code][1] + '.pdf'))
    }
  }
  assert.equal(issuerLinks('bad!'), null)
  for (const rows of [
    { 6758: ['E00001', '/badpath', '2025-01-01', '2025-03-01'] },
    { 6758: ['E00001', 'S123ABCD', '2026-01-01', '2025-03-01'] },
  ]) {
    assert.equal(reportLinks({ ...reports, rows }, '6758', day), null)
  }
  assert.equal(reportLinks({ ...reports, directory: '2020-01-01' }, '6758', day), null)
})
test('current policy attributes keep conditions, units and evidence. Nothing inferred from vague statements', async () => {
  const feed = await sample()
  assert.ok(validFeed(feed))
  const p = activeFeed(feed, stock, day)
  assert.equal(p.doe, '3.5%以上')
  assert.equal(p.payout, '30%〜45%')
  assert.equal(p.total, '60%')
  assert.equal(p.floor, '年間 42円／株')
  assert.ok(matchesPolicy(p, 'both'))
  assert.match(p.note, /いずれか高い方/)
  assert.match(p.source, /S123ABCD.pdf$/)
  assert.equal(activeFeed(feed, { ...stock, name: 'another' }, day), null)
  assert.equal(activeFeed(feed, stock, '2027-03-19'), null)
  assert.equal(activeFeed(feed, stock, '2026-12-17'), null)
  assert.equal(activeFeed(feed, undefined, day), null)
  const simple = parsePolicy(
    {
      symbol: stock.code,
      policyStatus: 'current',
      progressivePolicy: 'not_stated',
      qualitativePolicies: [{ statementJa: '安定配当' }],
    },
    stock,
    day,
  )
  assert.equal(simple.note, '安定配当')
  assert.ok(!matchesPolicy(simple, 'progressive') && !matchesPolicy(simple, 'doe'))
  assert.equal(
    parsePolicy({ ...row, source: { url: 'https://example.org/test.pdf' } }, stock, day).source,
    '',
  )
  feed.rows[stock.code].source = 'javascript:void(0)'
  assert.equal(validFeed(feed), false)
})
test('exclude scheduled, mismatched, expired or malformed policies and honour effective period end', () => {
  for (const patch of [
    { policyStatus: 'scheduled' },
    { symbol: '1234' },
    { effectiveFrom: { date: '2026-12-19' } },
    { effectiveFrom: { date: '2026-11-31' } },
    { effectiveTo: { date: '2026-12-17' } },
    { effectiveTo: { fiscalPeriod: '2026-11' } },
    { effectiveTo: { date: '2026-02-31' } },
    { source: { publishedAt: '2026-12-18T17:00:00Z' } },
  ]) {
    assert.equal(parsePolicy({ ...row, ...patch }, stock, day), null)
  }
  const p = parsePolicy({ ...row, effectiveTo: { fiscalPeriod: '2026-12' } }, stock, day)
  assert.equal(p.through, '2026-12-31')
  assert.equal(activeFeed({ rows: { [stock.code]: p } }, stock, '2027-01-01'), null)
})
test('full policy import works without exposed pagination headers and never changes scores or dividend yield', async () => {
  let pages = 0
  const feed = await collectPolicies(
    async (path) => {
      const offset = 1000 * pages++
      assert.equal(path, 'dividend-policies?status=current&limit=1000&offset=' + offset)
      return { rows: domestic.slice(offset, offset + 1000).map((s) => ({ ...row, symbol: s.code + '.T' })) }
    },
    domestic,
    day,
  )
  assert.equal(feed.count, domestic.length)
  assert.equal(pages, Math.ceil(domestic.length / 1000))
  assert.ok(validFeed(feed))
  const enriched = rankingRows([], { day, policyFeed: feed }, 1)
  const plain = rankingRows([], { day }, 1)
  for (const code of [stock.code, '4204']) {
    const after = enriched.byCode.get(code),
      before = plain.byCode.get(code)
    assert.equal(after.score, before.score)
    assert.deepEqual(after.displayYield, before.displayYield)
    assert.deepEqual(after.returnPolicy, currentPolicy(code, day) || feed.rows[code])
  }
})
test('partial pages, interruptions and ill-formed data never become a successful refresh', async () => {
  for (const response of [
    { rows: [row, row] },
    { rows: [] },
    { rows: [row], more: true, next: 55 },
    { rows: [{ ...row, policyStatus: 'superseded' }] },
    { rows: 123 },
  ]) {
    await assert.rejects(collectPolicies(async () => response, [stock], day))
  }
  let n = 0
  await assert.rejects(
    collectPolicies(
      async () => {
        if (n++) throw Error('interrupted')
        return { rows: [row], more: true, next: 1 }
      },
      [stock],
      day,
    ),
    /interrupted/,
  )
  let i = 0
  await assert.rejects(
    collectPolicies(
      async () => ({ rows: [{ ...row, symbol: '9999' }], more: true, next: ++i }),
      [stock],
      day,
    ),
    /上限/,
  )
  assert.equal(i, maxPages)
})
