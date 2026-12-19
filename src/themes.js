import catalog from './themeCatalog.json' with { type: 'json' }
import filings from './themeMentions.json' with { type: 'json' }
import survey from './themeSurvey.json' with { type: 'json' }
import { annualEligible } from './dividends.js'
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

const bundled = { ...survey.rows, ...filings }
const targetCount = [...directory.values()].filter(annualEligible).length
const current = (date, day, days) =>
  dateOk(date) && date <= day && Date.parse(day) - Date.parse(date) <= days * 86400000
const reportUrl = (doc) => 'https://disclosure2dl.edinet-fsa.go.jp/searchdocument/pdf/' + doc + '.pdf'
function validReport(data, day) {
  return (
    data && current(data.filed, day, 550) && typeof data.doc === 'string' && /^S[0-9A-Z]{7}$/.test(data.doc)
  )
}
function onlyTerms(terms) {
  if (!terms || typeof terms !== 'object') return {}
  return Object.fromEntries(Object.entries(terms).filter(([key, word]) => validMention(key, word)))
}
export function fromReport(data, day) {
  if (!validReport(data, day)) return null
  const terms = onlyTerms(data.terms)
  return Object.keys(terms).length ? { terms, doc: data.doc, filed: data.filed } : null
}
function surveySource(record, day) {
  if (!record || !current(survey.asOf, day, 365)) return null
  if (validReport(record, day)) return { url: reportUrl(record.doc), label: '有報PDF', filed: record.filed }
  if (
    !['上場時資料', '発行者情報', '企業公表資料'].includes(record.label) ||
    typeof record.url !== 'string' ||
    !/^https:\/\/[a-z0-9.-]+\//i.test(record.url)
  )
    return null
  return { url: record.url, label: record.label }
}

export function buildThemes(day, updates = {}, source = catalog, auto = bundled) {
  const byCode = new Map()
  const counts = Object.fromEntries(names.map((id) => [id, 0]))
  const surveyed = new Map()
  const keys = new Set([...Object.keys(source.rows), ...Object.keys(auto), ...Object.keys(updates)])
  for (const code of keys) {
    const stock = directory.get(code)
    if (!annualEligible(stock)) continue
    const manual = source.rows[code]
    const checked = manual?.checked ?? source.asOf
    const evidence = manual?.issuer === stock.name && current(checked, day, 365) ? [...manual.evidence] : []
    const direct = new Set(evidence.flatMap((item) => item.tags))
    const tags = new Set(direct)
    const record = auto[code]?.issuer === stock.name ? auto[code] : null
    const ref = surveySource(record, day)
    if (ref) surveyed.set(code, ref)
    function addTerms(link, terms, section) {
      if (!terms) return
      const clean = onlyTerms(terms)
      const extra = names.filter((key) => !tags.has(key) && clean[key])
      if (!extra.length) return
      extra.forEach((key) => tags.add(key))
      evidence.push({
        ...link,
        tags: extra,
        role: 'mention',
        note: section + 'に' + extra.map((id) => '「' + clean[id] + '」').join('、') + 'の記載があります。',
      })
    }
    const incoming = fromReport(updates[code], day)
    if (incoming && (!ref?.filed || ref.filed < incoming.filed)) {
      addTerms(
        { url: reportUrl(incoming.doc), label: '有報PDF', filed: incoming.filed },
        incoming.terms,
        '有報「事業の内容」',
      )
    } else if (ref) {
      addTerms(ref, record.terms, ref.filed ? '有報「事業の内容」' : ref.label)
      if (ref.filed) addTerms(ref, record.research, '有報「研究開発活動」')
      if (incoming && record.doc === incoming.doc && incoming.filed === record.filed) {
        addTerms(ref, incoming.terms, '有報「事業の内容」')
      }
    }
    if (!tags.size) continue
    for (const id of tags) counts[id]++
    byCode.set(code, { tags: [...tags], evidence, direct, checked })
  }
  return { byCode, counts, surveyed, targetCount, surveyDate: survey.asOf }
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
