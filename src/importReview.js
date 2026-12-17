import { directory, matchesListedName } from './directory.js'
import { consecutive } from './finance.js'
import { dateOk } from './dates.js'

export function csvProblem(s, day) {
  const rows = s.history ?? []
  if (!dateOk(s.date) || s.date > day) return 'date'
  if (
    s.forecastEnd &&
    (!dateOk(s.forecastEnd) ||
      s.forecastEnd < s.date ||
      Date.parse(s.forecastEnd) - Date.parse(s.date) > 550 * 86400000)
  )
    return 'forecastEnd'
  if (!(s.price > 0 && s.price <= 1e8)) return 'price'
  if (s.high != null && (s.high < s.price || s.high > 1e8)) return 'high'
  if (s.dps != null && (s.dps < 0 || s.dps > 1e6 || s.dps > s.price)) return 'dps'
  if (s.special != null && (s.special < 0 || s.special > (s.dps ?? 0))) return 'special'
  if (rows.some((x) => x != null && x > 1e6)) return 'history'
  if (s.year != null && (!Number.isInteger(s.year) || s.year < 1900 || s.year > +s.date.slice(0, 4)))
    return 'year'
  if (s.streak != null && s.streak !== (consecutive(rows) ?? 0)) return 'streak（実績履歴と一致する年数）'
  for (const key of ['rank', 'refYield', 'equity'])
    if (s[key] != null && (s[key] > 100 || s[key] < (key === 'equity' ? -1000 : 0))) return key
  if (s.vol != null && (s.vol < 0 || s.vol > 1000)) return 'vol'
  if (s.refPe != null && (s.refPe <= 0 || s.refPe > 100000)) return 'refPe'
  for (const key of ['roe', 'revision', 'eps3', 'profit3']) if (Math.abs(s[key]) > 10000) return key
  for (const key of ['price', 'dps', 'eps', 'prevEPS', 'profit', 'prevProfit', 'special'])
    if (Math.abs(s[key]) > Number.MAX_SAFE_INTEGER) return key
  if (Math.abs(s.eps) > 1e8 || Math.abs(s.prevEPS) > 1e8) return 'eps'
  return null
}
export function csvIdentity(s) {
  const listing = directory.get(s.code)
  if (!listing) return '銘柄一覧に未収録'
  if (listing.sector !== s.sector) return '業種が銘柄一覧と不一致'
  if (!matchesListedName(s.code, s.name)) return '銘柄名が一覧と不一致'
  return null
}
export function previewCsv(rows, known) {
  const accepted = [],
    skips = [],
    changes = []
  let added = 0
  for (const s of rows) {
    const existing = known.get(s.code)
    const reason = csvIdentity(s) || (existing?.date > s.date ? '保存済みの株価より古い' : null)
    if (reason) {
      skips.push(s.code + ' ' + reason)
      continue
    }
    if (!existing?.date) added++
    else
      changes.push(
        s.code +
          ' 株価 ' +
          existing.price +
          '→' +
          s.price +
          '円、配当 ' +
          (existing.dps ?? '未定') +
          '→' +
          (s.dps ?? '未定'),
      )
    accepted.push(s)
  }
  const details = [...skips, ...changes]
  const message = [
    'CSVの確認　追加 ' + added + '件、上書き ' + changes.length + '件、除外 ' + skips.length + '件',
    ...details.slice(0, 8),
    ...(details.length > 8 ? ['ほか ' + (details.length - 8) + '件'] : []),
    '未収録・不一致の行は確認のみ行い、保存しません。',
  ].join('\n')
  return { accepted, message, skips }
}
export function backupPreview(before, after, codes, duplicates = 0) {
  const summary = []
  for (const [label, key] of [
    ['保有株', 'hold'],
    ['お気に入り', 'favs'],
    ['目標利回り', 'targets'],
  ]) {
    const map = (s) => (key === 'favs' ? Object.fromEntries(s.favs.map((c) => [c, true])) : s[key])
    const old = map(before),
      next = map(after)
    const added = Object.keys(next).filter((c) => !Object.hasOwn(old, c)).length
    const changed = Object.keys(next).filter(
      (c) => Object.hasOwn(old, c) && JSON.stringify(old[c]) !== JSON.stringify(next[c]),
    ).length
    const removed = Object.keys(old).filter((c) => !Object.hasOwn(next, c)).length
    summary.push(label + '　追加 ' + added + '／変更 ' + changed + '／削除 ' + removed)
  }
  const unknown = new Set([...after.favs, ...Object.keys(after.targets)].filter((c) => !codes.has(c)))
  const modified = ['budget', 'cap', 'unit', 'max', 'exclude'].filter(
    (k) => JSON.stringify(before[k]) !== JSON.stringify(after[k]),
  ).length
  summary.push('診断条件の変更 ' + modified + '項目、重複お気に入りの除外 ' + duplicates + '件')
  if (unknown.size)
    summary.push('一覧にない ' + unknown.size + '銘柄は設定を保持します。銘柄データが必要です。')
  return summary.join('\n')
}
