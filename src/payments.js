import { dateOk } from './dates.js'

export const monthNumber = (date) => Number(date.slice(0, 4)) * 12 + Number(date.slice(5, 7)) - 1
const offsets = { Q1: 9, Q2: 6, Q3: 3, FY: 0 }

export function validPayments(parts, period, dps) {
  if (
    !dateOk(period) ||
    !Number.isFinite(dps) ||
    dps <= 0 ||
    !Array.isArray(parts) ||
    !parts.length ||
    parts.length > 4
  )
    return false
  const seen = new Set()
  let total = 0
  for (const item of parts) {
    if (!dateOk(item?.end) || !Number.isFinite(item.amount) || item.amount <= 0) return false
    const lag = monthNumber(period) - monthNumber(item.end)
    if (![0, 3, 6, 9].includes(lag) || seen.has(lag)) return false
    seen.add(lag)
    if (
      item.date != null &&
      (!dateOk(item.date) ||
        item.date < item.end ||
        Date.parse(item.date) - Date.parse(item.end) > 185 * 86400000)
    )
      return false
    total += item.amount
  }
  return Math.abs(total - dps) < 0.00001
}

// The annual row is a control total, never another payment. Ignore partial,
// inconsistent and cross-period feeds instead of counting their amounts twice.
export function zenithPayments(rows, forecast, day) {
  if (!(forecast.dps > 0)) return null
  const latest = new Map()
  for (const r of rows) {
    if (
      r.dividendType === 'annual' ||
      !r.dividendType ||
      r.currency !== 'JPY' ||
      !['forecast', 'actual'].includes(r.forecastOrActual) ||
      !Object.hasOwn(offsets, r.periodType) ||
      !dateOk(r.periodEndDate) ||
      monthNumber(forecast.period) - monthNumber(r.periodEndDate) !== offsets[r.periodType] ||
      (r.periodType === 'FY' && r.periodEndDate !== forecast.period) ||
      typeof r.announcementDate !== 'string'
    )
      continue
    const time = Date.parse(r.announcementDate)
    if (!Number.isFinite(time) || time > Date.parse(day + 'T23:59:59.999+09:00')) continue
    const old = latest.get(r.periodType)
    if (!old || time > old.time || (time === old.time && r.forecastOrActual === 'actual'))
      latest.set(r.periodType, { r, time })
  }
  const parts = []
  for (const { r } of latest.values()) {
    if (r.amount === 0) continue
    if (!Number.isFinite(r.amount) || r.amount < 0) return null
    parts.push({
      end: r.periodEndDate,
      amount: r.amount,
      ...(dateOk(r.paymentDate) && { date: r.paymentDate }),
    })
  }
  return validPayments(parts, forecast.period, forecast.dps)
    ? parts.sort((a, b) => a.end.localeCompare(b.end))
    : null
}
