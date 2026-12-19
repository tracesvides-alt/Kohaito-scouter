import { cagr, change } from './finance.js'
import { holdingDividend } from './dividends.js'
import { dividendEvidence } from './dividendRisk.js'

// The user's DPS sets their starting income. Derive the growth rate from
// company data only, never from the difference between an override and a filing.
function companyData(row, day) {
  const filing = holdingDividend(row, null, null, day).disclosure
  if (!filing) return row
  const [year, month] = filing.period.split('-').map(Number)
  return {
    ...row,
    forecastEnd: new Date(Date.UTC(year, month, 0)).toISOString().slice(0, 10),
    dividendDate: filing.published,
    dps: filing.dps,
    forecastIssue: undefined,
  }
}

function comparison(from, to, year, kind, rate = change(to, from), years = 1) {
  return Number.isFinite(rate) ? { rate, from, to, year, kind, years } : null
}

export function growthRates(row, day) {
  if (!row) return { latest: null, three: null, blocked: false }
  const data = companyData(row, day)
  const { history, year, comparable, dps, verifiedCut, blocked, current } = dividendEvidence(data, day)
  const fixedHistory =
    current &&
    data.source === 'snapshot' &&
    !data.reportedHistory &&
    data.year === Number(data.forecastEnd.slice(0, 4)) - 1 &&
    data.history?.length > 0
  const last = history.at(-1)
  const three = comparison(history.at(-4), last, year, '3年実績', cagr(history, 3), 3)
  let latest = null
  if (verifiedCut)
    latest = comparison(verifiedCut.from, verifiedCut.to, Number(verifiedCut.period.slice(0, 4)), '予想')
  else if (comparable && dps != null && last != null) {
    // A resumed dividend has no meaningful growth rate relative to a zero base.
    if (last > 0) latest = comparison(last, dps, year + 1, '予想')
  } else if (history.at(-2) > 0) latest = comparison(history.at(-2), last, year, '実績')
  if (fixedHistory) {
    if (latest && !verifiedCut) latest.fixed = true
    if (three) three.fixed = true
  }
  return { latest, three, blocked }
}

export function projectedHolding(pos, mode, years) {
  const comparison = pos.gross > 0 ? pos.rates?.[mode] : null
  const factor = comparison ? (1 + comparison.rate / 100) ** years : 1
  return {
    pos,
    comparison,
    gross: pos.gross === null ? null : pos.gross * factor,
    net: pos.net === null ? null : pos.net * factor,
  }
}
