import test from 'node:test'
import assert from 'node:assert/strict'
import company from '../api/company.js'
import { readOverview, readSegments } from '../lib/company.js'
import { notes } from '../src/companyNotes.js'
import initial from '../src/companySeed.json' with { type: 'json' }

const date = Date.parse('2026-12-16')
const doc = 'S100TEST'
const sales = 'seg_revenue_external'
const income = 'seg_operating_income'
function row(name, value, metric = sales, extra = {}) {
  return {
    segment: name,
    segmentLabel: name,
    role: 'segment',
    periodEnd: Date.parse('2026-03-31') / 1000,
    consolidated: 'consolidated',
    documentId: doc,
    unit: 'JPY',
    metric,
    value,
    ...extra,
  }
}
const packet = (rows) => ({ result: { symbol: '5803.T', rows } })
const read = (rows) => readSegments(packet(rows), '5803', doc, date)
const profile = (longBusinessSummary) => ({
  quoteSummary: {
    result: [
      {
        assetProfile: {
          longBusinessSummary,
          businessSummaryDocumentId: doc,
          companyOfficers: [{ name: '非表示情報' }],
        },
      },
    ],
  },
})

test('説明文は抜粋と資料IDだけ。図表案内、役員情報、不正な資料IDを出力しない', () => {
  const fact = '当社はデータ通信用のケーブルを製造しています。'
  assert.deepEqual(
    readOverview(
      profile('事業系統図は次のとおりです。\n' + fact + '業務を行っている会社の関係は下記のとおりです。'),
    ),
    { doc, excerpt: fact },
  )
  const missing = profile(null)
  missing.quoteSummary.result[0].assetProfile.businessSummaryDocumentId = '../wrong'
  assert.deepEqual(readOverview(missing), { doc: null, excerpt: null })
  assert.ok(readOverview(profile('当社の製品を製造し' + '販売'.repeat(500))).excerpt.length <= 381)
})

test('最新期・同一書類の連結分だけで計算し、売上と利益の首位を区別', () => {
  const result = read([
    row('過年度', 200, sales, { periodEnd: Date.parse('2025-03-31') / 1000 }),
    row('単体', 200, sales, { consolidated: 'standalone' }),
    row('別の書類', 200, sales, { documentId: 'S100ORIG' }),
    row('調整', 100, sales, { isAdjustment: true }),
    row('合計', 100, sales, { role: 'total' }),
    row('小計', 90, sales, { role: 'subtotal' }),
    row('製品', 30),
    row('施工', 60),
    row('施工', 60),
    row('その他', 10, sales, { role: 'other' }),
    row('その他', 1, 'seg_employees', { segment: 'staff' }),
    row('施工', 150, 'seg_intersegment_revenue'),
    row('製品', 15, income),
    row('施工', 10, income),
    row('その他', -2, income, { role: 'other' }),
  ])
  assert.equal(result.end, '2026-03-31')
  assert.deepEqual(
    result.items.map((i) => i.name),
    ['施工', '製品', 'その他'],
  )
  assert.equal(result.total, 100)
  assert.equal(result.leader, '製品')
  assert.equal(result.items[2].profit, -2)
})

test('欠損・二重計上・通貨違い・不整合から構成比を推測しない', () => {
  for (const other of [
    [row('乙', 5, income)],
    [row('乙', 4), row('乙', 7)],
    [row('乙', 5, sales, { unit: 'USD' })],
    [row('計', 30, sales, { role: 'total' })],
    [row('乙', -1)],
  ]) {
    const s = read([row('甲', 20), ...other])
    assert.equal(s.total, null)
    assert.equal(s.leader, null)
  }
  assert.equal(read([row('甲', 0)]).total, null)
  assert.equal(read([row('甲', 2, income), row('乙', 2, income)]).leader, null)
  assert.equal(read([row('甲', -2, income)]).leader, null)
})

test('単体と異なる利益の種類に対応し、売上を利益で代用しない', () => {
  const s = read([row('事業', 23, 'seg_profit_before_tax', { consolidated: 'standalone' })])
  assert.equal(s.scope, 'standalone')
  assert.equal(s.profitLabel, '税引前利益')
  assert.equal(s.items[0].revenue, null)
  assert.equal(s.total, null)
  assert.equal(read([row('事業', 23, 'seg_ordinary_income')]).profitLabel, '経常利益')
  assert.equal(read([row('事業', 23, 'seg_gross_profit')]).profitLabel, '売上総利益')
})

test('古い情報や別銘柄の値、存在しない内訳を表示しない', () => {
  assert.equal(readSegments(packet([row('別銘柄', 2)]), '9999', doc, date), null)
  assert.equal(read([row('廃止', 2, sales, { periodEnd: Date.parse('2023-03-31') / 1000 })]), null)
  assert.equal(read([row('未来', 3, sales, { periodEnd: date / 1000 + 86400 })]), null)
  assert.equal(read([]), null)
})

test('収録済み概要に対応する内訳は同じ銘柄のデータのみで再計算可能', () => {
  assert.deepEqual(Object.keys(initial), Object.keys(notes))
  for (const { segments: s } of Object.values(initial)) {
    if (!s) continue
    if (s.total != null)
      assert.equal(
        s.items.reduce((n, r) => n + r.revenue, 0),
        s.total,
      )
    assert.ok(s.items.every((x, i) => !i || (x.revenue ?? -1) <= (s.items[i - 1].revenue ?? -1)))
  }
  assert.equal(initial[5803].segments.items[0].name, '情報通信事業部門')
  assert.equal(initial[6036].segments.leader, 'キーパー製品等関連事業')
  assert.equal(initial[6750].segments, null)
})

async function api(code, method = 'GET') {
  const headers = {}
  const res = {
    statusCode: 200,
    setHeader(k, v) {
      headers[k] = v
    },
    status(n) {
      this.statusCode = n
      return this
    },
    json(data) {
      return { status: this.statusCode, headers, data }
    },
  }
  return company({ query: { code }, method }, res)
}
test('対象外や不正なリクエストを外部取得前に拒否する', async () => {
  for (const c of ['5803.T', '1305', '888X', null, ['5803']]) assert.equal((await api(c)).status, 400)
  assert.equal((await api('5803', 'POST')).status, 405)
})

test('同時アクセスは銘柄単位で統合し、企業情報・内訳だけを返す', async (t) => {
  const urls = []
  t.mock.method(globalThis, 'fetch', async (url) => {
    urls.push(url)
    return Response.json(
      url.includes('segments')
        ? packet([row('サービス', 1)])
        : profile('当社は製品を製造しております。\n産業用ロボットに組み込むＡＩ技術を開発しています。'),
    )
  })
  const [a, b] = await Promise.all([api('5803'), api('5803')])
  assert.deepEqual(a, b)
  assert.equal(urls.length, 2)
  assert.ok(
    urls.every(
      (u) => u.startsWith('https://query1.jfnc.org/') && u.includes('5803.T') && u.endsWith('lang=ja'),
    ),
  )
  assert.match(a.headers['Cache-Control'], /s-maxage=604800/)
  assert.ok(!JSON.stringify(a).includes('非表示情報'))
  assert.equal(a.data.segments.total, 1)
  assert.deepEqual(a.data.themeTerms, { ai: 'AI', robot: '産業用ロボット' })
})
test('部分障害でも取得できた情報を返し、失敗した応答を共有キャッシュしない', async (t) => {
  t.mock.method(globalThis, 'fetch', async (url) =>
    url.includes('segments')
      ? new Response('', { status: 502 })
      : Response.json(profile('自動化設備の製造、販売を行っています。')),
  )
  const a = await api('5803')
  assert.ok(a.data.excerpt)
  assert.equal(a.data.partial, true)
  assert.equal(a.headers['Cache-Control'], 'no-store')
})
test('利用制限時は指定された時間まで再取得を停止する', async (t) => {
  const mock = t.mock.method(
    globalThis,
    'fetch',
    async () => new Response('', { status: 429, headers: { 'Retry-After': '30' } }),
  )
  assert.equal((await api('5803')).status, 503)
  assert.ok(Number((await api('6750')).headers['Retry-After']) > 0)
  assert.equal(mock.mock.callCount(), 2)
})
