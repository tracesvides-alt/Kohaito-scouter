import { rankValue } from './rankViews.js'
import { valid } from './finance.js'

export const compareLimit = 4

// The selection is independent of favourites, portfolio quantities and ranking filters.
export function selectCode(codes, code, add) {
  if (!add) return codes.filter((c) => c !== code)
  if (codes.includes(code) || codes.length >= compareLimit) return codes
  return [...codes, code]
}

// Prefer the ranking's dated company data. Outside its universe, a holding can
// contribute per-share information, but never a portfolio score or a peer estimate.
export function comparisonRoster(byCode, positions) {
  if (positions.every((s) => byCode.has(s.code))) return byCode
  const result = new Map(byCode)
  for (const s of positions) {
    if (result.has(s.code)) continue
    const { code, name, sector, price, priceDate, dps, yld, dividendSource, priceSource, actual } = s
    result.set(code, {
      code,
      name,
      sector,
      price,
      date: priceDate,
      dps,
      holdingOnly: true,
      priceSource,
      dividendSource,
      displayYield: valid(yld) ? { value: yld, basis: '保有データ', date: priceDate } : null,
      annual: actual ? { end: actual[0], last: actual[1] } : null,
    })
  }
  return result
}

// Keep the origin next to each figure. The same company can have a forecast
// payout and a reported EPS growth rate, and a yield dated on a different day.
export function comparisonMetric(s, key) {
  const value = rankValue(s, key)
  if (!valid(value)) return null
  if (key === 'yld') return s.displayYield
  if (key === 'last') {
    const adjusted = s.displayYield?.adjusted != null
    const annual = adjusted || s.reportedHistory || s.last == null
    return {
      value,
      basis: adjusted ? '分割調整後' : '実績',
      date: annual ? s.annual?.end : s.year?.toString(),
    }
  }
  if (s[key] == null) return { value, basis: '実績', date: s.annual?.end }
  if (s.holdingOnly) return { value, basis: s.dividendSource || '保有データ' }
  return { value, basis: key === 'epsYoY' && s.estimated ? '予想・概算' : '予想', date: s.forecastEnd }
}
