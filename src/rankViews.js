import { forecastIssue, tokyoDay } from './dates.js'
import { valid } from './finance.js'

// Presentation only. Never give a historical value to alerts, scoring or recommendations as a forecast.
export function dividendYield(s, annual, metric, day = tokyoDay()) {
  const dated = s.date && s.price > 0
  const forecast = valid(s.yld) && s.yld >= 0 && !forecastIssue(s, day)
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
  // A discontinuity in older years blocks growth calculations. For this close,
  // a matching annual DPS, EPS and payout can still verify the latest unit.
  const hasLedger = Array.isArray(s.splits)
  const checked = hasLedger && annual.periodYield > 0 && !annual.checkUnits
  const needsLedger = !!s.code && !!s.source && s.date > end
  const unitsKnown = annual.adjustedThrough >= s.date || !needsLedger || hasLedger
  const cutoff = annual.adjustedThrough > end ? annual.adjustedThrough : end
  if (
    recent &&
    unitsKnown &&
    valid(amount) &&
    amount >= 0 &&
    !s.review &&
    (!annual.review || checked) &&
    !annual.checkUnits
  ) {
    const factor = (s.splits ?? []).reduce(
      (acc, [effective, ratio]) => (effective > cutoff && effective <= s.date ? acc * ratio : acc),
      1,
    )
    return {
      value: (amount / factor / s.price) * 100,
      basis: '実績',
      date: s.date,
      ...(factor !== 1 && { factor, adjusted: amount / factor }),
    }
  }
  if (valid(annual.periodYield) && annual.periodYield >= 0)
    return { value: annual.periodYield, basis: '期末参考', date: end }
  return null
}

export function rankValue(s, key) {
  if (key === 'risk') return s.risk?.score ?? null
  if (key === 'last') return s.displayYield?.adjusted ?? s.last ?? s.annual?.last
  if (key === 'yld') return s.displayYield?.value ?? null
  if (['payout', 'epsYoY', 'profitYoY', 'pe'].includes(key)) return s[key] ?? s.annual?.[key]
  return s[key]
}
export const tabSort = ['score', 'yld', 'streak', 'dip']
export function meetsThreshold(s, tab) {
  if (tab === 1) return s.displayYield?.basis !== '期末参考' && rankValue(s, 'yld') >= 3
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
  if (key === 'risk') {
    const bucket = (s) => (s.risk?.forecastCut ? (reverse ? 1 : -1) : s.risk?.score != null ? 0 : 2)
    const order = bucket(a) - bucket(b)
    if (order) return order
  }
  if (key === 'yld') {
    const bucket = (s) => (!valid(rankValue(s, 'yld')) ? 2 : s.displayYield?.basis === '期末参考' ? 1 : 0)
    const order = bucket(a) - bucket(b)
    if (order) return order
  }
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
