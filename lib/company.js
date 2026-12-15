// Only pass a short business excerpt and aggregate disclosures to the browser.
const documentId = (v) => (typeof v === 'string' && /^S[0-9A-Z]{7}$/.test(v) ? v : null)
const business =
  /製造|開発|販売|提供|サービス|運営|供給|取引(?!所|委員会|規制)|受託|施工|工事|生産|取扱|賃貸|主な事業|主な製品|報告セグメントとして|事業活動|事業を|事業、|業務を|営んで|を行って|を中心/
const reference =
  /ご参照|参照ください|ご覧ください|埋蔵量|キャッシュ・インフロー|算定|非継続事業|以下の事業を行|取引所|取引委員会|軽微基準|経営管理|ビジネスフィールド別に記載|事業における位置|インサイダー|特定上場会社|次のとおり|以下のとおり|事業系統図|同一で|下記の|下記製品|記載を省略|添付|連結財務諸表(等)?を作成/

export function readOverview(payload) {
  const result = payload?.quoteSummary?.result?.[0]?.assetProfile
  const raw = result?.longBusinessSummary
  const doc = documentId(result?.businessSummaryDocumentId)
  if (typeof raw !== 'string') return { doc, excerpt: null }
  // Skip references to omitted diagrams and boilerplate. Never join fragments into a new sentence.
  const sentences = raw
    .replace(/[\t 　]+/g, ' ')
    .split(/\n+|(?<=。)/)
    .map((s) => s.trim())
  const useful = sentences.filter(
    (s) =>
      s.length >= 12 &&
      business.test(s) &&
      (!reference.test(s) || /事業を展開して|製造・販売を|事業を営んで/.test(s)),
  )
  const excerpt = []
  for (const sentence of useful) {
    if (excerpt.length && (excerpt.join('').length + sentence.length > 380 || excerpt.length >= 3)) break
    excerpt.push(sentence.length > 380 ? sentence.slice(0, 380) + '…' : sentence)
  }
  return { doc, excerpt: excerpt.join('\n') || null }
}

const sales = 'seg_revenue_external'
const profits = {
  seg_operating_income: 'セグメント利益',
  seg_ordinary_income: '経常利益',
  seg_profit_before_tax: '税引前利益',
  seg_gross_profit: '売上総利益',
}
function uniqueValue(rows, metric) {
  const values = new Set(
    rows
      .filter((r) => r.metric === metric && r.unit === 'JPY' && Number.isFinite(r.value))
      .map((r) => r.value),
  )
  return values.size === 1 ? [...values][0] : null
}

export function readSegments(payload, code, preferredDoc, now = Date.now()) {
  const data = payload?.result
  if (data?.symbol !== code + '.T' || !Array.isArray(data.rows)) return null
  const dated = data.rows.filter(
    (r) =>
      Number.isInteger(r?.periodEnd) &&
      r.periodEnd > 0 &&
      r.periodEnd <= now / 1000 &&
      documentId(r.documentId) &&
      ['consolidated', 'standalone'].includes(r.consolidated),
  )
  if (!dated.length) return null
  const latest = Math.max(...dated.map((r) => r.periodEnd))
  // Some feeds stop reporting segments after a reorganization. Do not present an obsolete mix.
  if (now - latest * 1000 > 550 * 86400000) return null
  const period = dated.filter((r) => r.periodEnd === latest)
  const scope = period.some((r) => r.consolidated === 'consolidated') ? 'consolidated' : 'standalone'
  const rows = period.filter((r) => r.consolidated === scope)
  const docs = new Set(rows.map((r) => r.documentId))
  const doc = docs.has(preferredDoc) ? preferredDoc : docs.size === 1 ? rows[0].documentId : null
  if (!doc) return null
  const current = rows.filter((r) => r.documentId === doc)
  const financial = current.some(
    (row) =>
      ['segment', 'other'].includes(row.role) && (row.metric === sales || Object.hasOwn(profits, row.metric)),
  )
  const groups = new Map()
  for (const row of current) {
    // Employee and R&D tables sometimes use different keys for the same segment.
    if (financial && row.metric !== sales && !Object.hasOwn(profits, row.metric)) continue
    const name = row.segmentLabel
    if (
      row.isAdjustment ||
      !['segment', 'other'].includes(row.role) ||
      typeof name !== 'string' ||
      !name.trim() ||
      !row.segment ||
      /^計$|小計$|合計$|調整額$|セグメント計$/.test(name)
    )
      continue
    if (!groups.has(row.segment)) groups.set(row.segment, [])
    groups.get(row.segment).push(row)
  }
  if (!groups.size) return null
  const metric = Object.keys(profits).find((k) =>
    [...groups.values()].some((group) => uniqueValue(group, k) != null),
  )
  const items = [...groups.values()].map((group) => {
    const revenue = uniqueValue(group, sales)
    return {
      name: group[0].segmentLabel,
      revenue: revenue != null && revenue >= 0 ? revenue : null,
      profit: metric ? uniqueValue(group, metric) : null,
    }
  })
  // Never normalize an incomplete breakdown to 100%. Cross-check the filed total if present.
  const sum = items.reduce((n, x) => n + (x.revenue ?? 0), 0)
  const hasOther = current.some((r) => r.role === 'other')
  const total = uniqueValue(
    current.filter((r) => r.role === 'total' || (!hasOther && r.role === 'subtotal')),
    sales,
  )
  const complete =
    sum > 0 &&
    items.every((x) => x.revenue != null) &&
    (total == null || Math.abs(sum - total) <= sum * 0.001)
  items.sort((a, b) => (b.revenue ?? -1) - (a.revenue ?? -1))
  const ranked = items.filter((x) => x.profit != null).sort((a, b) => b.profit - a.profit)
  const leader =
    ranked.length === items.length && ranked[0].profit > 0 && ranked[0].profit !== ranked[1]?.profit
      ? ranked[0].name
      : null
  return {
    doc,
    end: new Date(latest * 1000 + 9 * 3600000).toISOString().slice(0, 10),
    scope,
    items,
    total: complete ? sum : null,
    profitLabel: profits[metric] ?? null,
    leader,
  }
}
