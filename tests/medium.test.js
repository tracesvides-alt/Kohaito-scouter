import test from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { spawnSync } from 'node:child_process'
import snapshot from '../src/snapshot.json' with { type: 'json' }
import { marketQuotes } from '../src/marketQuotes.js'
import { alerts, portfolio, recommend, stabilityCheck, enrich } from '../src/finance.js'
import { holdingDividend } from '../src/dividends.js'
import { rankingRows } from '../src/ranking.js'
import { meetsThreshold } from '../src/rankViews.js'
import { empty, restore, csvExample, parseCSV } from '../src/store.js'
import { backupPreview, previewCsv, csvProblem } from '../src/importReview.js'
import { encodeBackup, decodeBackup } from '../src/privateBackup.js'
import { createHandler } from '../api/sync.js'
import { credentials, seal, unseal } from '../src/privateSync.js'
import { guard, jsonWithin } from '../lib/resources.js'
import { updateMarket } from '../src/schedule.js'
import { BlobPreconditionFailedError } from '@vercel/blob'
const day = '2026-12-17'
const sample = snapshot.find((s) => s.code === '5803')
const current = {
  ...sample,
  date: '2026-12-16',
  price: 2273,
  closeDate: '2026-12-16',
  dividendDate: '2026-12-14',
}
const f = { provider: 'zenith', period: '2027-03-31', published: day, dps: 95 }
const checked = {
  close: { price: 2100, date: day, provider: 'zenith' },
  forecast: f,
  checked: day,
  via: 'zenith',
}
const options = { scope: 'all', budget: 300000, unit: 100, goal: 2 }
test('M01 manual prices, including a restored position, remain private and win on the portfolio screen', () => {
  for (const source of [
    'listing',
    'snapshot',
    'csv',
    'market-jq',
    'market-close',
    'jquants',
    'market-zenith',
  ]) {
    const row = holdingDividend({ ...sample, source }, { price: 1400, dps: 0 }, null, day)
    assert.equal(row.priceSource, '手入力')
    assert.equal(row.priceDate, undefined)
    assert.equal(row.dps, 0)
    assert.equal(portfolio([row], { 5803: { qty: 10 } }).value, 14000)
  }
})
test('M02 confirmed per-stock data feed ranking, valuation, buy simulation and alerts together', () => {
  const old = enrich(current, day)
  const [fresh] = marketQuotes([old], { 5803: checked }, day)
  assert.equal(old.dps, 80)
  assert.equal(old.price, 2273)
  assert.equal(fresh.dps, 95)
  assert.equal(fresh.price, 2100)
  assert.equal(fresh.yld.toFixed(2), '4.52')
  assert.equal(fresh.date, day)
  assert.equal(fresh.closeDate, undefined)
  assert.equal(fresh.priceProvider, 'ZENITH Code')
  assert.equal(holdingDividend(fresh, null, null, day).dps, 95)
  const ranking = rankingRows([fresh], { day }, 2, []).byCode.get('5803')
  assert.equal(ranking.displayYield.value.toFixed(2), '4.52')
  assert.equal(alerts([fresh], { 5803: 4 }, day).length, 1)
  const pick = recommend([fresh], portfolio([], {}), options, day)[0]
  assert.equal(pick.sim.cost, 210000)
  assert.equal(pick.sim.inc, 9500)
})
test('M02 new listings join rankings, previous quotes and mismatched reporting periods stay out', () => {
  const [added] = marketQuotes([], { 3402: checked }, day)
  assert.equal(added.code, '3402')
  assert.equal(added.eligible, false)
  const row = enrich(current, day)
  assert.equal(
    marketQuotes(
      [row],
      { 5803: { ...checked, close: { ...checked.close, date: '2026-09-01' }, forecast: null } },
      day,
    )[0],
    row,
  )
  const [withdrawn] = marketQuotes([row], { 5803: { ...checked, forecast: { ...f, dps: null } } }, day)
  assert.equal(withdrawn.eligible, false)
  assert.equal(holdingDividend(withdrawn, null, null, day).dps, null)
  const [next] = marketQuotes([row], { 5803: { ...checked, forecast: { ...f, period: '2028-03-31' } } }, day)
  assert.equal(next.payout, null)
  assert.equal(next.eligible, false)
})
test('M03–M04 historical yields and unknown downside do not meet current screening conditions', () => {
  assert.equal(meetsThreshold({ displayYield: { basis: '期末参考', value: 8 } }, 1), false)
  const stats = { noCut: 3, payout: 80, draw: -40 }
  assert.equal(stabilityCheck(stats).status, 'pass')
  for (const field of Object.keys(stats)) {
    assert.equal(stabilityCheck({ ...stats, [field]: null }).status, 'unknown')
    assert.equal(stabilityCheck({ ...stats, [field]: NaN }).status, 'unknown')
  }
  assert.equal(stabilityCheck({ ...stats, draw: -40.01 }).status, 'fail')
  assert.equal(stabilityCheck({ ...stats, vol: 40.01 }).status, 'fail')
  const unknown = []
  const stock = enrich({ ...current, high: null }, day)
  assert.equal(recommend([stock], portfolio([], {}), { ...options, goal: 0 }, day, unknown).length, 0)
  assert.ok(unknown.some((x) => x.missing.includes('高値比')))
})
test('M05–M11 legacy settings, missing stock codes and duplicate favorites are explained before restore', async () => {
  const before = {
    ...empty,
    hold: { 5803: { qty: 10 } },
    budget: 900000,
    max: 5,
    cap: 20,
    exclude: ['銀行業'],
  }
  const raw = JSON.stringify({
    version: 1,
    settings: { hold: {}, favs: ['100X', '100X'], targets: { '100X': 3 } },
  })
  const next = restore(raw, new Set(), before)
  assert.equal(next.cap, 20)
  assert.deepEqual(next.favs, ['100X'])
  const preview = backupPreview(before, next, new Set(), 1)
  for (const msg of ['削除 1', '重複お気に入りの除外 1', '一覧にない 1', '診断条件の変更 0'])
    assert.ok(preview.includes(msg))
  const password = 'synthetic-password'
  const file = await encodeBackup(before, password)
  assert.ok(!file.includes('"qty"'))
  assert.deepEqual(restore(await decodeBackup(file, password)), before)
  await assert.rejects(decodeBackup(file, 'wrong-password'), /復号/)
  const tampered = JSON.parse(file)
  tampered.data = (tampered.data[0] === 'A' ? 'B' : 'A') + tampered.data.slice(1)
  await assert.rejects(decodeBackup(JSON.stringify(tampered), password), /復号/)
  assert.deepEqual(restore(await decodeBackup(await encodeBackup(before, ''), '')), before)
})
test('M06 impossible fields are rejected, stale data and test rows cannot replace a current stock', () => {
  const csv = csvExample().replace('0000,', '137A,').replace('記入例（削除してください）', 'Cocolive')
  const [real] = parseCSV(csv, day)
  for (const change of [
    { year: 2036 },
    { high: 12 },
    { dps: 1e9 },
    { rank: -5 },
    { vol: -1 },
    { price: 1e16 },
    { streak: 50 },
    { history: [] },
  ])
    assert.ok(csvProblem({ ...real, ...change }, day))
  const known = new Map([['137A', { ...real, date: day }]])
  assert.equal(previewCsv([real], known).accepted.length, 0)
  for (const change of [{ name: 'テスト' }, { sector: '鉄鋼' }, { code: '999X' }])
    assert.equal(previewCsv([{ ...real, ...change }], new Map()).accepted.length, 0)
  assert.equal(previewCsv([real], new Map()).accepted.length, 1)
  assert.throws(() => parseCSV(csv.replace('2026-12-14', '2036-12-14'), day))
})
test('M07 manual and enabled updates cannot silently skip a missing key', () => {
  const run = (env) => spawnSync(process.execPath, ['scripts/market-sync.mjs'], { encoding: 'utf8', env })
  assert.equal(run({}).status, 0)
  assert.equal(run({ MARKET_UPDATES_ENABLED: 'true' }).status, 1)
  assert.equal(run({ GITHUB_EVENT_NAME: 'workflow_dispatch' }).status, 1)
})
test('M08 weekly recovery drains deferred EPS without another monthly scan and preserves price success', async () => {
  const list = [{ code: '5803' }, { code: '3402' }]
  const old = {
    week: '2026-12-05',
    scan: '2026-12-05',
    pending: ['5803', '3402'],
    finance: Object.fromEntries(list.map(({ code }) => [code, { dps: 20, forecastEnd: '2027-03-31' }])),
  }
  let stop = true
  const paths = []
  const api = {
    remaining: 50000,
    start: async () => {},
    request: async (path) => {
      paths.push(path)
      if (path.startsWith('batch-quote'))
        return { rows: list.map((s) => ({ symbol: s.code, priceDate: '2026-12-11', price: 900 })) }
      if (stop) throw Error('budget')
      return {
        rows: [
          {
            symbol: new URL('https://example.org/' + path).searchParams.get('symbol'),
            forecastFiscalPeriod: '2027-03',
            announcedAt: '2026-12-10T00:00:00Z',
            epsForecast: 100,
          },
        ],
      }
    },
  }
  const run = (state) => updateMarket({ list, old: state, api, day: '2026-12-12' })
  const partial = await run(old)
  assert.equal(partial.week, '2026-12-12')
  assert.equal(partial.pendingSince, '2026-12-05')
  assert.equal(partial.financeStatus, 'pending')
  stop = false
  const completed = await run(partial)
  assert.equal(completed.status, 'ok')
  assert.equal(completed.financeStatus, 'complete')
  assert.equal(completed.pending.length, 0)
  assert.equal(completed.finance['5803'].eps, 100)
  assert.equal(paths.filter((p) => p.startsWith('batch-quote')).length, 1)
  assert.equal(await run(completed), null)
})
test('M09 two encrypted lists are independently versioned, with conditional writes and device-scoped deletion', async () => {
  const { proof, key } = await credentials('zenith_unit_test_only_key')
  const db = {}
  const handler = createHandler(
    {
      read: async (k) => db[k],
      write: async (k, v, etag) => {
        if (k === 'watch' && (db[k]?.etag ?? null) !== etag) throw new BlobPreconditionFailedError()
        db[k] = { ...v, etag: randomUUID() }
      },
    },
    async () => true,
  )
  async function call(body) {
    const res = {
      setHeader() {},
      status(n) {
        this.n = n
        return this
      },
      json(value) {
        return { ...value, http: this.n }
      },
    }
    return handler(
      {
        method: 'POST',
        headers: { authorization: 'Bearer test', 'content-type': 'application/json', 'x-sync-proof': proof },
        body,
      },
      res,
    )
  }
  const a = randomUUID(),
    b = randomUUID()
  await call({ op: 'publish', data: await seal(key, 'state', {}) })
  const write = async (device, codes, watchRevision = null) =>
    call({ op: 'watch', watchRevision, device, remove: !codes.length, data: await seal(key, 'watch', codes) })
  const first = await write(a, ['5803'])
  assert.equal(first.http, 200)
  assert.equal((await write(b, ['3402'])).http, 200)
  assert.equal((await write(a, ['9999'])).http, 409)
  assert.equal((await call({ op: 'load' })).watches.length, 2)
  assert.equal((await write(a, [], first.watchRevision)).http, 200)
  const lists = (await call({ op: 'load' })).watches
  assert.equal(lists.length, 1)
  assert.deepEqual(await unseal(key, 'watch', lists[0]), ['3402'])
  const race = await Promise.all(
    ['5803', '3402'].map(async (c) => ({
      op: 'watch',
      watchRevision: null,
      device: randomUUID(),
      data: await seal(key, 'watch', [c]),
    })),
  )
  const [x, y] = await Promise.all(race.map(call))
  assert.deepEqual([x.http, y.http].sort(), [200, 409])
})
test('M10 bounded streams, request quota and concurrency protect upstream capacity', async () => {
  await assert.rejects(jsonWithin(new Response('{"a":1}'), 5), /size/)
  assert.equal((await jsonWithin(Response.json({ a: 1 }), 20)).value.a, 1)
  let t = 100,
    calls = 0
  const request = { headers: {} }
  const res = {
    setHeader() {},
    status(n) {
      this.n = n
      return this
    },
    json() {
      return this.n
    },
  }
  const wrapped = guard(
    'market',
    async () => {
      calls++
      return 200
    },
    () => t,
  )
  assert.equal(
    await wrapped({ headers: { 'content-length': '20000', 'x-vercel-forwarded-for': 'different' } }, res),
    413,
  )
  for (let i = 0; i < 100; i++) assert.equal(await wrapped(request, res), 200)
  assert.equal(await wrapped(request, res), 429)
  t += 60001
  assert.equal(await wrapped(request, res), 200)
  assert.equal(calls, 101)
  let finish
  const hold = new Promise((resolve) => (finish = resolve))
  const slow = guard('market', () => hold)
  const active = Array.from({ length: 8 }, () => slow(request, res))
  assert.equal(await slow(request, res), 429)
  finish(200)
  await Promise.all(active)
})
