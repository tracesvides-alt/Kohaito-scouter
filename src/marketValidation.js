import otherMarkets from './other-markets.json' with { type: 'json' }
import { dateOk } from './dates.js'
import { validStock, validMetric, validCache, record } from './validation.js'

// Includes long exchange holidays and the vendor's 12-day search window.
export function usableQuote(date, through, previous) {
  return (
    dateOk(date) &&
    date <= through &&
    Date.parse(through) - Date.parse(date) <= 11 * 86400000 &&
    (!previous || date >= previous)
  )
}
const reject = (reason) => {
  throw Error(reason + '。前回のデータを維持しました。')
}
export function checkCoverage(fresh, list, quick = false, previous = 0) {
  const minimum = quick ? 0.65 : 0.9
  const primary = list.filter((s) => !otherMarkets[s.code])
  const covered = primary.filter((s) => fresh.has(s.code)).length
  if (
    !list.length ||
    fresh.size < Math.max(list.length * minimum, previous * 0.9) ||
    covered < primary.length * minimum
  )
    reject(
      '新しいデータが不足しています（全体 ' +
        fresh.size +
        ' / ' +
        list.length +
        '、主要市場 ' +
        covered +
        ' / ' +
        primary.length +
        '）',
    )
  return { primary: covered, other: fresh.size - covered }
}

export function prepareMarket(input, previous, list, day, quick = false) {
  const total = list.length
  const through =
    input.provider === 'jquants' && input.free
      ? new Date(Date.parse(day) - 85 * 86400000).toISOString().slice(0, 10)
      : day
  if (!usableQuote(input.asOf, through, previous?.asOf)) reject('株価の基準日が古いか不正です')
  if (
    quick
      ? !record(input.rows)
      : !Array.isArray(input.rows) || !Number.isSafeInteger(input.total) || input.total < total * 0.9
  )
    reject('取得対象の件数または形式を確認できません')
  const known = new Set(list.map((s) => s.code))
  const asMap = (value) => (quick ? Object.entries(value) : value.map((row) => [row?.code, row]))
  const oldRows = previous ? asMap(previous.rows) : []
  const old = new Map(oldRows.filter(([c]) => known.has(c)))
  const current = new Map()
  const seen = new Set()
  let latest = ''
  for (const [code, row] of asMap(input.rows)) {
    if (!known.has(code)) continue
    if (seen.has(code)) reject('重複した銘柄があります')
    seen.add(code)
    if (
      !(quick ? validMetric(row) : validStock(row) && row.price > 0) ||
      !usableQuote(row.date, through, old.get(code)?.date)
    )
      continue
    if (row.date > input.asOf) reject('株価の日付と基準日が一致しません')
    current.set(code, row)
    if (row.date > latest) latest = row.date
  }
  const coverage = checkCoverage(current, list, quick, old.size)
  if (latest !== input.asOf) reject('基準日の株価を確認できません')
  const fresh = current.size
  if (!quick && !input.scheduled) {
    const complete = (rows) =>
      [...rows.values()].filter(
        (r) =>
          Number.isFinite(r.dps) &&
          Number.isFinite(r.eps) &&
          dateOk(r.forecastEnd) &&
          r.forecastEnd >= r.date,
      ).length
    if (complete(current) < Math.max(total * 0.1, complete(old) * 0.8))
      reject('株価・年間配当予想・EPSの揃った銘柄が不足しています')
  }
  for (const [code, row] of old) if (!current.has(code)) current.set(code, { ...row, retained: true })
  const result = {
    ...input,
    coverage,
    fresh,
    retained: current.size - fresh,
    ...(quick ? { rows: Object.fromEntries(current), count: current.size } : { rows: [...current.values()] }),
  }
  if (!validCache(result, quick)) reject('保存前の銘柄データに不整合があります')
  return result
}
