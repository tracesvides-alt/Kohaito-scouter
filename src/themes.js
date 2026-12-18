import catalog from './themeCatalog.json' with { type: 'json' }
import filings from './themeMentions.json' with { type: 'json' }
import { directory } from './directory.js'
import { themes, roles, validMention } from './themeMatcher.js'
import { dateOk } from './dates.js'
export { themes, roles }

const names = Object.keys(themes)
const aliases = {
  人工知能: 'ai',
  生成ai: 'ai',
  ロボティクス: 'robot',
  ロボ: 'robot',
  ロボット工学: 'robot',
  半導体製造装置: 'chip',
  データセンタ: 'dc',
  光ファイバー: 'optic',
  光ファイバ: 'optic',
  自動運転: 'auto',
  自動運航: 'auto',
  量子: 'quantum',
  量子コンピュータ: 'quantum',
  量子コンピューター: 'quantum',
  サイバー: 'security',
  ペロブスカイト: 'solar',
  宇宙開発: 'space',
}
const normalize = (q) => q.normalize('NFKC').toLowerCase().trim().replace(/^#/, '')
const queryMap = new Map([...names.map((key) => [normalize(themes[key]), key]), ...Object.entries(aliases)])
export const themeQuery = (q) => queryMap.get(normalize(q))

export function fromReport(data, day) {
  if (
    !data ||
    !dateOk(data.filed) ||
    data.filed > day ||
    Date.parse(day) - Date.parse(data.filed) > 550 * 86400000 ||
    typeof data.doc !== 'string' ||
    !/^S[0-9A-Z]{7}$/.test(data.doc) ||
    !data.terms ||
    typeof data.terms !== 'object'
  )
    return null
  const terms = Object.fromEntries(
    Object.entries(data.terms).filter(([key, value]) => validMention(key, value)),
  )
  if (!Object.keys(terms).length) return null
  return { terms, doc: data.doc, filed: data.filed }
}
export function buildThemes(day, updates = {}, source = catalog, auto = filings) {
  const byCode = new Map()
  const counts = Object.fromEntries(names.map((id) => [id, 0]))
  const checked = source.asOf <= day && Date.parse(day) - Date.parse(source.asOf) <= 365 * 86400000
  const keys = new Set([...Object.keys(source.rows), ...Object.keys(auto), ...Object.keys(updates)])
  for (const code of keys) {
    const issuer = directory.get(code)?.name
    if (!issuer) continue
    const manual = source.rows[code]
    const evidence = checked && manual?.issuer === issuer ? [...manual.evidence] : []
    const direct = new Set(evidence.flatMap((item) => item.tags))
    const base = auto[code]?.issuer === issuer ? fromReport(auto[code], day) : null
    const incoming = fromReport(updates[code], day)
    const doc = incoming && (!base || base.filed < incoming.filed) ? incoming : base
    const extra = doc ? names.filter((key) => !direct.has(key) && doc.terms[key]) : []
    if (extra.length)
      evidence.push({
        tags: extra,
        role: 'mention',
        url: 'https://disclosure2dl.edinet-fsa.go.jp/searchdocument/pdf/' + doc.doc + '.pdf',
        note:
          '有報「事業の内容」に' +
          extra.map((id) => '「' + doc.terms[id] + '」').join('、') +
          'の記載があります。',
        filed: doc.filed,
      })
    if (!evidence.length) continue
    const tags = [...direct, ...extra]
    for (const id of tags) counts[id]++
    byCode.set(code, { tags, evidence, direct, checked: source.asOf })
  }
  return { byCode, counts }
}
export function matchesThemes(entry, filter) {
  const { tags = [], allTags = false, themeRole = '' } = filter
  if (!tags.length && !themeRole) return true
  if (!entry) return false
  const eligible =
    themeRole === 'reviewed'
      ? [...entry.direct]
      : themeRole
        ? entry.evidence.filter((e) => e.role === themeRole).flatMap((e) => e.tags)
        : entry.tags
  if (!eligible.length) return false
  if (!tags.length) return true
  return allTags ? tags.every((id) => eligible.includes(id)) : tags.some((id) => eligible.includes(id))
}
export function toggleTag(f, id) {
  const tags = f.tags.includes(id) ? f.tags.filter((t) => t !== id) : [...f.tags, id]
  return { ...f, tags, allTags: tags.length > 1 && f.allTags }
}
export function describeThemeFilter(f) {
  return [
    f.tags.map((id) => themes[id]).join(f.allTags ? ' ＋ ' : ' または '),
    f.themeRole === 'reviewed' ? '個別確認のみ' : roles[f.themeRole],
  ]
    .filter(Boolean)
    .join(' ・ ')
}
