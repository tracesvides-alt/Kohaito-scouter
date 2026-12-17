import test from 'node:test'
import assert from 'node:assert/strict'
import { domestic } from '../src/universe.js'
import { reserve, tradingDay, updateMarket, scheduledRows } from '../src/schedule.js'
import { credentials, seal, unseal } from '../src/privateSync.js'
import { createHandler, trustedRun } from '../api/sync.js'
import { zenithClient } from '../scripts/zenith-client.mjs'

const list = [{ code: '7203' }, { code: '3402' }]
const day = '2027-01-02'
const first = { list, day, watch: ['3402', '3402', '999X'] }
function scenario({
  priceDate = '2026-12-30',
  budget = 5000,
  fail,
  change,
  partial = false,
  invalid = false,
} = {}) {
  const paths = []
  const api = zenithClient(
    'test',
    async (link, options) => {
      const url = new URL(link)
      const path = url.pathname.split('/').at(-1)
      const arg = (k) => url.searchParams.get(k)
      assert.equal(options.headers['x-api-key'], 'test')
      paths.push(path)
      if (fail === path) return Response.json({}, { status: 429 })
      if (path === 'usage') return Response.json({ tokens: { remaining: budget } })
      if (path === 'batch-quote')
        return Response.json(
          partial
            ? []
            : arg('symbols')
                .split(',')
                .map((symbol) => ({ symbol, price: 1000, priceDate })),
        )
      if (path === 'dividends-calendar') {
        assert.ok(Date.parse(arg('to')) - Date.parse(arg('from')) <= 89 * 86400000)
        const rows = list.map(({ code: symbol }) => ({
          symbol,
          dividendType: 'annual',
          currency: 'JPY',
          forecastOrActual: 'forecast',
          periodType: 'FY',
          periodEndDate: '2027-03-31',
          announcementDate: '2026-12-01T00:00:00Z',
          amount: 40,
        }))
        if (invalid) return Response.json([], { headers: { 'X-Truncated': 'true' } })
        if (arg('from') > '2027-03-28' || arg('to') < '2027-03-28') return Response.json([])
        if (arg('offset') === '0') return Response.json([rows[0]], { headers: { 'X-Next-Offset': '1' } })
        return Response.json([rows[1]])
      }
      if (path === 'disclosures')
        return Response.json(change ? [{ title: '業績予想の修正', symbol: change }] : [])
      if (path === 'earnings-forecast')
        return Response.json([
          {
            symbol: arg('symbol'),
            forecastFiscalPeriod: '2027-03',
            announcedAt: '2026-12-01T00:00:00Z',
            netIncomeForecast: 9000,
            epsForecast: change ? 120 : 100,
          },
        ])
      throw Error('unexpected')
    },
    async () => {},
  )
  return { api, paths }
}
const initial = () => updateMarket({ ...first, api: scenario().api })
test('JPX weekends, exchange holidays and five Saturdays are budgeted', () => {
  assert.ok(!tradingDay('2027-03-22'))
  assert.ok(!tradingDay('2026-12-31'))
  assert.ok(!tradingDay('2027-01-02'))
  assert.ok(tradingDay('2027-01-04'))
  assert.equal(reserve('2027-01-01', 3889, 0), 100 + 5 * 781)
  assert.equal(reserve('2027-01-01', 3889, 1), 100 + 5 * 781 + 19 * 11)
})
test('weekly covers every symbol, only first Saturday takes monthly data, prices use batches of 50', async () => {
  const { api, paths } = scenario()
  const old = await initial()
  const result = await updateMarket({ api, day: '2027-01-09', old })
  assert.equal(result.count, domestic.length)
  assert.equal(paths.filter((x) => x === 'batch-quote').length, Math.ceil(domestic.length / 50))
  assert.equal(paths.length, 1 + Math.ceil(domestic.length / 50))
  assert.equal(old.finance['3402'].eps, 100)
  assert.equal(scheduledRows(old, {}, day, list)[0].dps, 40)
  assert.equal(scheduledRows(old, {}, '2027-04-01', list)[0].dps, null)
  assert.equal(await updateMarket({ old: result, day: result.week, api }), null)
})
test('monthly detects updates without a dividend change and skips unchanged symbols', async () => {
  const { api, paths } = scenario({ change: '3402', priceDate: '2027-02-05' })
  const old = await initial()
  const result = await updateMarket({ ...first, api, old, day: '2027-02-06' })
  assert.equal(result.status, 'ok')
  assert.equal(result.finance['3402'].eps, 120)
  assert.equal(result.finance['7203'].eps, 100)
  assert.equal(paths.filter((x) => x === 'earnings-forecast').length, 1)
  assert.equal(old.finance['3402'].eps, 100)
})
test('watch is filtered, deduplicated and skipped on holidays and repeat runs', async () => {
  const { api, paths } = scenario()
  const old = await initial()
  for (const date of ['2027-01-03', '2027-01-11'])
    assert.equal(await updateMarket({ ...first, api, old, day: date }), null)
  assert.equal(paths.length, 0)
  const result = await updateMarket({ ...first, api, old, day: '2027-01-04' })
  assert.equal(result.watchCount, 1)
  assert.equal(result.week, old.week)
  assert.equal(paths.length, 2)
  assert.equal(await updateMarket({ ...first, api, old: result, day: result.watchDay }), null)
})
test('rejects incomplete or quota-limited batches and keeps previous good state', async () => {
  const old = await initial()
  for (const [params, status] of [
    [{ partial: true }, 'coverage'],
    [{ fail: 'batch-quote' }, 'rate'],
    [{ budget: 110 }, 'budget'],
  ]) {
    const { api, paths } = scenario(params)
    const result = await updateMarket({ ...first, api, old, day: '2027-01-09' })
    assert.equal(result.status, status)
    assert.equal(result.week, old.week)
    assert.deepEqual(result.prices, old.prices)
    assert.deepEqual(result.finance, old.finance)
    if (status === 'budget') assert.deepEqual(paths, ['usage'])
  }
})
test('malformed pagination cannot replace financial data or spin', async () => {
  const old = await initial()
  const { api, paths } = scenario({ invalid: true, priceDate: '2027-02-05' })
  const result = await updateMarket({ ...first, api, old, day: '2027-02-06' })
  assert.equal(result.status, 'error')
  assert.deepEqual(result.finance, old.finance)
  assert.equal(result.scan, day)
  assert.equal(paths.length, 3)
})
test('quota protects upcoming schedules, prioritizes watch, carries pending earnings', async () => {
  const budget = reserve(day, list.length, 1) + 1 + 10 + 60 + 1
  const { api } = scenario({ budget })
  const old = await updateMarket({ ...first, api })
  assert.equal(old.status, 'budget')
  assert.equal(old.remaining, old.reserved)
  assert.deepEqual(old.pending, ['7203'])
  assert.equal(old.finance['3402'].eps, 100)
  const run = scenario()
  const result = await updateMarket({ ...first, old, api: run.api, mode: 'monthly' })
  assert.deepEqual(run.paths, ['usage', 'earnings-forecast'])
  assert.equal(result.pending.length, 0)
})
test('usage must be available, and a smaller header immediately stops new requests', async () => {
  const api = zenithClient('', async () => Response.json({ tokens: {} }))
  await assert.rejects(api.start(), /usage/)
  const client = zenithClient(
    '',
    async (link) =>
      link.endsWith('usage')
        ? Response.json({ tokens: { remaining: 1000 } })
        : Response.json([], { headers: { 'X-Monthly-Quota-Remaining': '99' } }),
    async () => {},
  )
  await client.start()
  await client.request('test', 10)
  await assert.rejects(client.request('test', 1), /budget/)
})
test('OIDC permits only the scheduled or manually dispatched main workflow', () => {
  const repository = 'tracesvides-alt/Kohaito-scouter'
  const claims = {
    repository,
    repository_id: '1496405338',
    ref: 'refs/heads/main',
    event_name: 'schedule',
    workflow_ref: repository + '/.github/workflows/market.yml@refs/heads/main',
  }
  assert.ok(trustedRun(claims))
  assert.ok(trustedRun({ ...claims, event_name: 'push' }, 'probe'))
  assert.ok(!trustedRun({ ...claims, event_name: 'push' }, 'publish'))
  assert.ok(!trustedRun({ ...claims, event_name: 'push' }, 'load'))
  assert.ok(trustedRun({ ...claims, event_name: 'workflow_dispatch' }))
  for (const field of Object.keys(claims)) assert.ok(!trustedRun({ ...claims, [field]: 'fork' }))
})
test('encrypted storage authenticates each operation, isolates keys and rejects tampering', async () => {
  const { proof, key } = await credentials('zenith_sample_key_only_testing')
  const alt = await credentials('zenith_different_key_only_testing')
  assert.equal(key.extractable, false)
  const encrypted = await seal(key, 'state', { secret: 'private' })
  assert.ok(!encrypted.includes('private'))
  await assert.rejects(unseal(key, 'watch', encrypted))
  await assert.rejects(unseal(alt.key, 'state', encrypted))
  await assert.rejects(unseal(key, 'state', (encrypted.startsWith('A') ? 'B' : 'A') + encrypted.slice(1)))
  const db = {}
  const handler = createHandler(
    { read: async (k) => db[k], write: async (k, v) => (db[k] = v) },
    async (token) => token === 'test',
  )
  async function call(op, data, p = proof, token = '') {
    const res = {
      setHeader() {},
      status(code) {
        this.code = code
        return this
      },
      json(json) {
        return [this.code, json]
      },
    }
    return handler(
      {
        headers: { 'content-type': 'application/json', 'x-sync-proof': p, authorization: 'Bearer ' + token },
        method: 'POST',
        body: {
          op,
          data,
          ...(op === 'watch' && { device: 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', watchRevision: null }),
        },
      },
      res,
    )
  }
  assert.equal((await call('read'))[0], 404)
  assert.equal((await call('publish', encrypted))[0], 403)
  assert.equal((await call('publish', encrypted, proof, 'test'))[0], 200)
  assert.equal((await call('load', undefined, proof, 'bad'))[0], 403)
  assert.equal((await call('read', undefined, alt.proof))[0], 403)
  assert.equal((await call('watch', encrypted, alt.proof))[0], 403)
  assert.equal((await call('watch', 'plain'))[0], 400)
  assert.equal((await call('watch', await seal(key, 'watch', ['3402'])))[0], 200)
  assert.ok(!JSON.stringify(db).includes(proof))
  const [, result] = await call('load', undefined, proof, 'test')
  assert.deepEqual(await unseal(key, 'watch', result.watches[0]), ['3402'])
  assert.deepEqual(await unseal(key, 'state', result.state), { secret: 'private' })
  assert.equal((await call('read'))[1].state, encrypted)
})

test('the initial monthly run reserves watch capacity before the browser is linked', async () => {
  const result = await updateMarket({ list, day, api: scenario().api })
  assert.equal(result.reserved, reserve(day, list.length, 50))
  assert.ok(result.reserved > reserve(day, list.length, 0))
})
