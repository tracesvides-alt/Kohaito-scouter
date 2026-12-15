import { valid } from './finance.js'

// Presentation only. Never give a historical value to alerts, scoring or recommendations as a forecast.
export function dividendYield(s, annual, metric) {
  const dated = s.date && s.price > 0
  const forecast = valid(s.yld) && s.yld >= 0 && (!s.forecastEnd || !dated || s.forecastEnd >= s.date)
  if (
    metric &&
    valid(metric.value) &&
    metric.value >= 0 &&
    (!dated || metric.date > s.date || (metric.date === s.date && !forecast))
  )
    return { value: metric.value, basis: '最新期', date: metric.date }
  if (forecast) return { value: s.yld, basis: '予想', date: s.date }
  const end = annual?.end
  if (!end || annual.interim || (dated && s.date < end)) return null
  const amount = annual.last
  const recent = dated && Date.parse(s.date) - Date.parse(end) <= 450 * 86400000
  if (recent && valid(amount) && amount >= 0 && !s.review && !annual.review && !annual.checkUnits) {
    return { value: (amount / s.price) * 100, basis: '実績', date: s.date }
  }
  if (valid(annual.periodYield) && annual.periodYield >= 0)
    return { value: annual.periodYield, basis: '期末参考', date: end }
  return null
}

export function rankValue(s, key) {
  if (key === 'last') return s.last ?? s.annual?.last
  if (key === 'yld') return s.displayYield?.value ?? null
  if (['payout', 'epsYoY', 'profitYoY', 'pe'].includes(key)) return s[key] ?? s.annual?.[key]
  return s[key]
}
export const tabSort = ['score', 'yld', 'streak', 'dip']
export function meetsThreshold(s, tab) {
  if (tab === 1) return rankValue(s, 'yld') >= 3
  if (tab === 2) return s.streak >= 5
  if (tab === 3) return !!(s.candidate || s.opportunity)
  return true
}

export function pullback(s) {
  const growth = (s.eps3 ?? rankValue(s, 'epsYoY')) >= 10 && (s.profit3 ?? rankValue(s, 'profitYoY')) > 0
  const movement = s.draw ?? s.monthChange
  if (s.candidate || s.opportunity) return 4
  if (growth && movement < 0) return 3
  if (growth && valid(movement)) return 2
  if (growth) return 1
  return valid(movement) ? 0 : null
}

function compareNumber(x, y, reverse) {
  if (!valid(x) || !valid(y)) return valid(x) ? -1 : valid(y) ? 1 : 0
  return reverse ? x - y : y - x
}
export function compareRows(a, b, key, reverse = false) {
  let diff
  if (key === 'dip') {
    diff =
      compareNumber(pullback(a), pullback(b), reverse) ||
      compareNumber(a.draw ?? a.monthChange, b.draw ?? b.monthChange, !reverse)
  } else diff = compareNumber(rankValue(a, key), rankValue(b, key), reverse)
  return (
    diff ||
    compareNumber(a.score, b.score, false) ||
    b.evaluation.available - a.evaluation.available ||
    a.code.localeCompare(b.code)
  )
}
