import { cagr } from './finance.js'

export const growthPeriods = [10, 5, 3]

// Share one set of historical rates between stock details and the simulator.
// Never compare a forecast or a user-entered amount with an annual result.
export function dividendGrowth(row, years) {
  if (!row) return null
  const a = row.annual
  let history = row.history
  let year = row.year
  let reported = row.reportedHistory
  // A short feed can have a longer annual series for the same period. Require
  // every overlapping amount to match, and never splice differing share units.
  if (!history?.length || history.length <= years) {
    if (!a || a.interim || a.review || a.checkUnits || !(a.history?.length > years)) return null
    if (history?.length) {
      const end = row.dates?.at(-1) ?? row.forecastEnd
      if (
        year !== a.year ||
        !end ||
        end.slice(4, 7) !== a.end?.slice(4, 7) ||
        !history.every((v, i) => v === a.history.at(i - history.length))
      )
        return null
    }
    history = a.history
    year = a.year
    reported = true
  }
  if (reported && (a?.review || a?.interim)) return null
  const rate = cagr(history, years)
  if (!Number.isFinite(rate)) return null
  return {
    rate,
    years,
    year,
    from: history.at(-years - 1),
    to: history.at(-1),
    fixed: !reported && row.source === 'snapshot',
    checkUnits: !!(reported && a?.checkUnits),
  }
}

export function longestGrowth(row) {
  for (const years of growthPeriods) {
    const comparison = dividendGrowth(row, years)
    if (comparison) return comparison
  }
  return null
}

export function projectedHolding(pos, years) {
  const comparison = pos.comparison
  const factor = comparison ? (1 + comparison.rate / 100) ** years : 1
  return {
    pos,
    comparison,
    gross: pos.gross === null ? null : pos.gross * factor,
    net: pos.net === null ? null : pos.net * factor,
  }
}
