// ZENITH Code /stable/dividend-policies. Store only display fields, never raw provider responses.
import { dateOk } from './dates.js'
import { record } from './validation.js'

const size = 1000
export const maxPages = 6
const clean = (v, max = 340) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '')
const month = (v) => (typeof v === 'string' && dateOk(v + '-01') ? v : '')
const iso = (v) => (dateOk(v) ? v : '')
const localDay = (v) =>
  typeof v === 'string' && /^\d{4}-\d\d-\d\dT/.test(v) && Number.isFinite(Date.parse(v))
    ? new Date(Date.parse(v) + 9 * 3600000).toISOString().slice(0, 10)
    : iso(v)
const amount = (x) => Number.isFinite(x) && x >= 0 && x <= 10
const pct = (x) => parseFloat((100 * x).toFixed(4)) + '%'
const kind = { floor: '下限', ceiling: '上限', guide: '目安', target: '目標', range: '範囲' }
const relation = {
  higher_of: 'いずれか高い方',
  lower_of: 'いずれか低い方',
  and: '両方の条件を適用',
  or: 'いずれかの条件を適用',
}
const label = (map, k) => (Object.hasOwn(map, k) ? map[k] : '')
function ratio(v) {
  if (!record(v)) return ''
  const { value, rangeLow: low, rangeHigh: high, targetKind: key } = v
  let text = ''
  if (amount(low) && amount(high) && low <= high) text = pct(low) + '〜' + pct(high)
  else if (amount(value)) text = pct(value) + (v.qualifier === 'at_least' ? '以上' : '')
  else if (amount(low) && high == null) text = pct(low) + '以上'
  else if (amount(high) && low == null) text = pct(high) + '以下'
  if (!text) return ''
  return [text, label(kind, key), clean(v.definition, 130)].filter(Boolean).join(' ・ ')
}
function floor(v) {
  if (!record(v) || !Number.isFinite(v.amount) || v.amount < 0 || v.amount > 1e12) return ''
  const unit = v.currency === 'JPY' ? '円' : /^[A-Z]{3}$/.test(v.currency) ? v.currency : '（通貨未確認）'
  return [
    label({ annual: '年間', interim: '中間', year_end: '期末' }, v.basis),
    v.amount + unit + (v.perShareBasis === true ? '／株' : ''),
    clean(v.splitBasis, 120),
  ]
    .filter(Boolean)
    .join(' ')
}
function original(source) {
  const id = source?.docId
  if (typeof id === 'string' && /^S[A-Z0-9]{7}$/.test(id))
    return 'https://disclosure2dl.edinet-fsa.go.jp/searchdocument/pdf/' + id + '.pdf'
  if (typeof source?.url !== 'string') return ''
  try {
    const url = new URL(source.url)
    if (
      url.protocol === 'https:' &&
      !url.username &&
      !url.password &&
      !url.port &&
      !url.search &&
      ['www2.jpx.co.jp', 'www.release.tdnet.info', 'disclosure2dl.edinet-fsa.go.jp'].includes(url.hostname) &&
      /\.pdf$/i.test(url.pathname)
    )
      return url.href
  } catch {}
  return ''
}
export function parsePolicy(row, stock, day) {
  if (!record(row) || row.policyStatus !== 'current' || row.symbol !== stock.code) return null
  const from = iso(row.effectiveFrom?.date)
  const last = month(row.effectiveTo?.fiscalPeriod)
  const through =
    iso(row.effectiveTo?.date) ||
    (last ? new Date(Date.UTC(+last.slice(0, 4), +last.slice(5), 0)).toISOString().slice(0, 10) : '')
  const published = localDay(row.source?.publishedAt)
  if (
    (row.effectiveFrom?.date && !from) ||
    (from && day < from) ||
    (through && day > through) ||
    (row.source?.publishedAt && !published) ||
    published > day ||
    (row.effectiveTo?.date && !iso(row.effectiveTo.date)) ||
    (row.effectiveTo?.fiscalPeriod && !last)
  )
    return null
  const first = month(row.effectiveFrom?.fiscalPeriod)
  const period =
    [
      first ? first.replace('-', '/') + '期から' : clean(row.effectiveFrom?.text, 100),
      last ? last.replace('-', '/') + '期まで' : through ? through + 'まで' : '',
    ]
      .filter(Boolean)
      .join(' ') || '取得時点の方針'
  const data = {
    issuer: stock.name,
    checked: day,
    period,
    source: original(row.source),
    provider: 'zenith',
    through,
    published,
    doe: ratio(row.doe),
    payout: ratio(row.payoutRatio),
    total: ratio(row.totalReturnRatio),
    floor: floor(row.dividendFloor),
    progressive: row.progressivePolicy === 'explicit' ? '累進配当を明記' : '',
  }
  const words = Array.isArray(row.qualitativePolicies)
    ? row.qualitativePolicies
        .slice(0, 4)
        .map((q) => clean(q?.statementJa, 150))
        .filter(Boolean)
        .join(' ')
    : ''
  const condition = clean(row.conditions?.quote, 260) || label(relation, row.conditions?.relation)
  const note = clean(row.summaryJa, 500) || clean(words, 500)
  if (!data.doe && !data.payout && !data.total && !data.floor && !data.progressive && !note) return null
  data.note = [condition, note].filter(Boolean).join(' ')
  return data
}

export function validFeed(feed) {
  if (!record(feed) || !record(feed.rows) || !dateOk(feed.asOf) || !Number.isSafeInteger(feed.count))
    return false
  const rows = Object.entries(feed.rows)
  return (
    rows.length > 0 &&
    rows.length === feed.count &&
    rows.length <= 6000 &&
    rows.every(
      ([code, p]) =>
        /^\d[A-Z0-9]{3}$/.test(code) &&
        record(p) &&
        p.provider === 'zenith' &&
        p.checked === feed.asOf &&
        p.issuer &&
        p.period &&
        ['source', 'doe', 'payout', 'total', 'floor', 'progressive', 'note', 'through', 'published'].every(
          (k) => typeof p[k] === 'string',
        ) &&
        (p.note || p.payout || p.doe || p.total || p.progressive || p.floor) &&
        (!p.through || (dateOk(p.through) && p.through >= p.checked)) &&
        (!p.published || (dateOk(p.published) && p.published <= p.checked)) &&
        (!p.source || p.source === original({ url: p.source })) &&
        Object.values(p).every((v) => typeof v === 'string' && v.length <= 900),
    )
  )
}

export function activeFeed(feed, stock, day) {
  if (!stock || !feed) return null
  const p = feed.rows?.[stock.code]
  if (
    !p ||
    p.issuer !== stock.name ||
    p.checked > day ||
    (p.through && p.through < day) ||
    Date.parse(day) - Date.parse(p.checked) > 90 * 86400000
  )
    return null
  return p
}

export async function collectPolicies(request, stocks, day) {
  const listed = new Map(stocks.map((s) => [s.code, s]))
  const rows = {},
    seen = new Set()
  let offset = 0
  for (let page = 1; page <= maxPages; page++) {
    const path = 'dividend-policies?status=current&limit=' + size + '&offset=' + offset
    const result = await request(path, '配当方針を照合中　' + page + 'ページ目')
    if (!Array.isArray(result?.rows) || result.rows.length > size)
      throw Error('配当方針の取得形式が不正です。')
    for (const raw of result.rows) {
      if (typeof raw?.symbol !== 'string' || raw.policyStatus !== 'current')
        throw Error('配当方針の対象を確認できません。')
      const code = raw.symbol.replace(/\.T$/, '')
      const stock = listed.get(code)
      if (!stock) continue
      if (seen.has(code)) throw Error('配当方針に銘柄の重複があります。再取得してください。')
      seen.add(code)
      const p = parsePolicy({ ...raw, symbol: code }, stock, day)
      if (p) rows[code] = p
    }
    if (!result.more && (result.rows.length < size || result.complete)) {
      const count = Object.keys(rows).length
      if (count < Math.ceil(stocks.length * 0.75))
        throw Error('配当方針の取得件数が不足しています。前回の内容を維持しました。')
      return { rows, asOf: day, count }
    }
    const next = offset + result.rows.length
    if (!result.rows.length || (result.more && result.next !== next))
      throw Error('配当方針の続きを確認できません。')
    offset = next
  }
  throw Error('配当方針の取得ページ上限に達しました。前回の内容を維持しました。')
}
