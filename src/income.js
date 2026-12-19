import { longestGrowth, projectedHolding } from './incomeGrowth.js'
import { validActual } from './dividends.js'
import { monthNumber, validPayments } from './payments.js'

export const taxRate = 0.20315
const between = (v, low, high) => Number.isFinite(v) && v >= low && v <= high
const integer = (v, low, high) => Number.isInteger(v) && between(v, low, high)
const safe = (v) => between(v, 0, Number.MAX_SAFE_INTEGER)
const month = (index) => (index % 12) + 1
export function monthKey(index) {
  return Math.floor(index / 12) + '-' + String(month(index)).padStart(2, '0')
}

export function validReceipt(config, qty) {
  if (!integer(config?.exempt, 0, qty)) return false
  const parts = config.months
  return (
    parts === null ||
    (Array.isArray(parts) &&
      parts.length > 0 &&
      parts.length <= 12 &&
      parts.every((p) => integer(p?.month, 1, 12) && between(p.weight, 0.0001, 100000)) &&
      new Set(parts.map((p) => p.month)).size === parts.length)
  )
}

// Only explicitly requested, recent, comparable actuals may fill a missing forecast.
function fallback(s, row, day) {
  if (
    !validActual(s.actual, day) ||
    s.withdrawn ||
    s.disclosure ||
    s.latestForecast ||
    s.review ||
    row?.annual?.review ||
    row?.annual?.checkUnits
  )
    return null
  const [end, amount] = s.actual
  const y = row?.displayYield
  if (y?.basis === '実績' && row.annual?.end === end && row.annual.last === amount && safe(y.adjusted))
    return y.adjusted
  if (s.splits?.some(([date]) => date > end && date <= day)) return null
  return amount
}
function schedule(s, fiscal, dps, custom) {
  if (custom) return custom.map((p) => ({ ...p, basis: '手動' }))
  const parts = s.latestForecast ? s.latestForecast.payments : s.payments
  if (
    !['手入力', 'CSV'].includes(s.dividendSource) &&
    !s.disclosure &&
    !s.review &&
    s.dps > 0 &&
    validPayments(parts, fiscal, dps)
  ) {
    return parts.map((p) => ({
      month: month(monthNumber(p.date ?? p.end) + (p.date ? 0 : 3)),
      weight: p.amount,
      date: p.date,
      basis: p.date ? '支払日' : '月推定',
    }))
  }
  if (!fiscal || !/^\d{4}-(0[1-9]|1[0-2])/.test(fiscal)) return []
  return [3, 9].map((lag) => ({ month: month(monthNumber(fiscal) + lag), weight: 1, basis: '年2回推定' }))
}

export function planIncome(positions, hold, ranking, day, supplement = false) {
  const months = Array.from({ length: 12 }, (_, i) => ({
    key: monthKey(monthNumber(day) + i),
    month: month(monthNumber(day) + i),
    gross: 0,
    net: 0,
    items: [],
  }))
  const plan = {
    months,
    rows: [],
    gross: 0,
    net: 0,
    missing: 0,
    added: 0,
    available: 0,
    unscheduled: { gross: 0, net: 0, count: 0 },
  }
  for (const s of positions) {
    const row = ranking.get(s.code)
    const config = hold[s.code]?.receipt
    const exempt = config?.exempt ?? 0
    const actual = s.dps == null ? fallback(s, row, day) : null
    if (actual != null) plan.available++
    const dps = s.dps ?? (supplement ? actual : null)
    const fiscal =
      actual != null && supplement
        ? s.actual[0]
        : (s.latestForecast?.period ??
          s.disclosure?.period ??
          s.forecastEnd ??
          s.actual?.[0] ??
          row?.annual?.end)
    const settings = schedule(s, fiscal, dps, config?.months)
    const pos = {
      s,
      exempt,
      settings,
      fiscal,
      fallback: s.dps == null && dps != null,
      comparison: null,
      gross: null,
      net: null,
    }
    plan.rows.push(pos)
    if (!safe(dps) || !safe(dps * s.qty)) {
      plan.missing++
      continue
    }
    if (pos.fallback) plan.added++
    if (dps > 0) pos.comparison = longestGrowth(row)
    pos.gross = dps * s.qty
    pos.net = pos.gross - dps * (s.qty - exempt) * taxRate
    const dest = settings.length ? plan : plan.unscheduled
    dest.gross += pos.gross
    dest.net += pos.net
    if (!settings.length && pos.gross > 0) dest.count++
    if (!settings.length || !pos.gross) continue
    const total = settings.reduce((sum, p) => sum + p.weight, 0)
    for (const part of settings) {
      const m = months[(part.month - months[0].month + 12) % 12]
      const weight = part.weight / total
      const gross = pos.gross * weight,
        net = pos.net * weight
      m.gross += gross
      m.net += net
      const date = part.date?.slice(0, 7) === m.key ? part.date : null
      m.items.push({ pos, gross, net, date, basis: part.date && !date ? '同月推定' : part.basis })
    }
  }
  for (const m of months)
    m.items.sort((a, b) => (a.date ?? 'z').localeCompare(b.date ?? 'z') || b.gross - a.gross)
  plan.gross += plan.unscheduled.gross
  plan.net += plan.unscheduled.net
  return plan
}

export const defaults = {
  principal: 1000000,
  monthly: 0,
  rate: 3.5,
  growth: 0,
  years: 10,
  goal: 50000,
  reinvest: false,
  free: false,
}
export const limits = {
  principal: [0, 1e12],
  monthly: [0, 1e8],
  rate: [0, 100],
  growth: [-100, 100],
  years: [1, 40],
  goal: [0, 1e9],
}
export function validScenario(opts) {
  return (
    typeof opts?.free === 'boolean' &&
    (opts.custom == null || typeof opts.custom === 'boolean') &&
    typeof opts.reinvest === 'boolean' &&
    (opts.growthMode == null || ['longest', 'manual', 'latest', 'three'].includes(opts.growthMode)) &&
    (opts.growthYears == null || integer(opts.growthYears, 1, opts.years)) &&
    (opts.supplement == null || typeof opts.supplement === 'boolean') &&
    Object.entries(limits).every(([key, [a, b]]) =>
      (key === 'rate' || key === 'growth' ? between : integer)(opts[key], a, b),
    )
  )
}

// Previously saved auto modes now use the longest rate for the full horizon.
// Retain explicitly chosen uniform rates, including pre-mode backups.
export function simulationGrowthMode(opts) {
  return opts?.growthMode === 'manual' || (opts?.growthMode == null && opts?.growth && !opts?.custom)
    ? 'manual'
    : 'longest'
}

// Annual run rates, in yen. Each year receives the opening run rate. Only
// after receipt do growth and year-end purchases affect the next run rate.
export function simulateIncome(base, opts) {
  if (!validScenario(opts)) return null
  const after = opts.free ? 1 : 1 - taxRate
  const individual = base && simulationGrowthMode(opts) === 'longest'
  if (individual && !Array.isArray(base.rows)) return null
  // In individual mode the original holdings retain their tax mix and rates.
  // Only the separate stream of new purchases follows the uniform growth input.
  let poolGross = individual ? 0 : base ? base.gross : (opts.principal * opts.rate) / 100
  let poolNet = individual ? 0 : base ? base.net : poolGross * after
  if (!safe(poolGross) || !between(poolNet, 0, poolGross)) return null
  const rows = []
  let totalGross = 0,
    totalNet = 0,
    reinvested = 0
  for (let year = 0; year <= opts.years; year++) {
    let gross = poolGross,
      net = poolNet
    const breakdown = individual && year === opts.years ? [] : null
    if (individual) {
      for (const pos of base.rows) {
        const holding = projectedHolding(pos, year)
        if (holding.gross != null) {
          gross += holding.gross
          net += holding.net
        }
        if (breakdown) breakdown.push(holding)
      }
    }
    if (![gross, net, totalGross, totalNet, reinvested].every(safe)) return null
    rows.push({
      year,
      gross,
      net,
      totalGross,
      totalNet,
      reinvested,
      contributed: year * opts.monthly * 12,
      ...(breakdown && { breakdown, purchases: { gross: poolGross, net: poolNet } }),
    })
    totalGross += gross
    totalNet += net
    const additional = opts.reinvest ? net : 0
    reinvested += additional
    const dividend = ((opts.monthly * 12 + additional) * opts.rate) / 100
    poolGross = poolGross * (1 + opts.growth / 100) + dividend
    poolNet = poolNet * (1 + opts.growth / 100) + dividend * after
  }
  return rows
}
