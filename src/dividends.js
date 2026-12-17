import forecasts from './forecasts.json' with { type: 'json' }
import { sectors } from './finance.js'

export const forecastCount = Object.values(forecasts).filter((x) => x.dps != null).length
import { tokyoDay, forecastIssue, dateOk } from './dates.js'
export { tokyoDay }
export const periodName = (date) => date?.slice(0, 7).replace('-', '/') + '期'
export const annualEligible = (s) => s && /^[0-9][0-9A-Z]{3}$/.test(s.code) && sectors.includes(s.sector)
const amount = (x) => Number.isFinite(x) && x >= 0 && x <= 100000
export const validActual = (a, day) =>
  Array.isArray(a) &&
  dateOk(a[0]) &&
  a[0] <= day &&
  Date.parse(day) - Date.parse(a[0]) <= 450 * 86400000 &&
  amount(a[1])
// Both public files use the same issuer check and standalone JPY per share.
// Do not infer a DPS from ratios, interim data or an older history series.
export function bestActual(code, today, refreshed, bundled, financials) {
  const report = financials?.rows[code]
  const fallback = report && !financials.yieldInputs[code]?.[2] && [report[0], report[8]]
  return [refreshed, bundled, fallback].reduce(
    (last, candidate) =>
      validActual(candidate, today) && (!last || candidate[0] > last[0]) ? candidate : last,
    null,
  )
}

export function readAnnual(payload, code, day) {
  const series = payload?.timeseries?.result?.find(
    (s) => s.meta?.symbol?.[0] === code + '.T' && s.meta.type?.[0] === 'annualDividendPerShare',
  )
  const rows = series?.annualDividendPerShare
  if (!Array.isArray(rows)) return null
  return (
    rows
      .filter((r) => r.periodType === '12M' && r.currencyCode === 'JPY')
      .map((r) => [r.asOfDate, r.reportedValue?.raw])
      .filter((r) => validActual(r, day))
      .sort((a, b) => b[0].localeCompare(a[0]))[0] ?? null
  )
}

// Never turn a past dividend or an interim amount into an annual forecast.
export function holdingDividend(stock, entry, reported, today = tokyoDay()) {
  const filing = forecasts[stock.code]
  const disclosure = filing && filing.published <= today && filing.period >= today.slice(0, 7) ? filing : null
  let actual = validActual(reported, today) ? reported : null
  if (stock.code === '7552' && actual?.[0] === '2026-03-31') actual = [actual[0], filing.adjustedActual]
  const custom = entry?.dps ?? (['listing', 'manual'].includes(stock.source) ? stock.dps : null)
  const market = stock.source?.startsWith('market-')
  const closing = stock.source === 'market-close'
  const fromApi = stock.source === 'jquants' || (market && !closing)
  const newer = disclosure && fromApi && (stock.dividendDate ?? stock.date) >= disclosure.published
  let dps = stock.dps ?? null
  let source = {
    jquants: 'J-Quants',
    csv: 'CSV',
    snapshot: '固定例',
    manual: '手入力',
    'market-zenith': 'ZENITH Code',
    'market-jq': 'J-Quants',
    'market-close': stock.filingUrl ? '会社予想' : undefined,
  }[stock.source]
  if ((fromApi && stock.review) || forecastIssue(stock, today)) dps = null
  if (stock.latestForecast) source = stock.dividendSource
  if (disclosure && !newer && stock.source !== 'csv' && !stock.withdrawn && !stock.latestForecast) {
    dps = disclosure.dps
    source = '会社予想'
  }
  if (custom != null) {
    dps = custom
    source = '手入力'
  }
  const manualPrice = Number.isFinite(entry?.price) && entry.price > 0
  const price = manualPrice ? entry.price : stock.price
  const yld = price > 0 && dps != null ? (100 * dps) / price : null
  return {
    ...stock,
    price,
    manualPrice,
    priceDate:
      (market || stock.closeDate || stock.priceProvider || stock.source === 'jquants') && !manualPrice
        ? stock.date
        : undefined,
    priceSource: manualPrice
      ? '手入力'
      : (stock.priceProvider ??
        (stock.closeDate
          ? '終値'
          : {
              snapshot: '固定例',
              csv: 'CSV',
              manual: '手入力',
              jquants: 'J-Quants',
              'market-zenith': 'ZENITH Code',
              'market-jq': 'J-Quants',
            }[stock.source])),
    latestForecast: custom != null ? undefined : stock.latestForecast,
    dps,
    yld,
    actual,
    disclosure: source === '会社予想' ? disclosure : null,
    dividendSource: source,
  }
}
