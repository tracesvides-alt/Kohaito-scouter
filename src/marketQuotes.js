import { directory } from './directory.js'
import { enrich } from './finance.js'
import { holdingDividend } from './dividends.js'
import { applyQuote, sources } from './forecast.js'

// Evaluate the feed once, before applying any private position overrides.
export function marketQuotes(stocks, quotes, day) {
  const rows = new Map(stocks.map((s) => [s.code, s]))
  let changed = false
  for (const [code, quote] of Object.entries(quotes)) {
    const s = rows.get(code) ?? directory.get(code)
    if (!s || !quote || s.source === 'manual' || s.source === 'csv') continue
    const canonical = holdingDividend(s, null, null, day)
    const applied = applyQuote(canonical, quote, day)
    const f = applied.latestForecast?.published < s.dividendDate ? null : applied.latestForecast
    const close = quote.close
    const price =
      close &&
      applied.priceDate === close.date &&
      applied.price === close.price &&
      Object.hasOwn(sources, close.provider)
        ? close
        : null
    if (!price && !f) continue
    const next = { ...s }
    if (s.source === 'listing')
      next.source = (f?.provider ?? price.provider) === 'jquants' ? 'market-jq' : 'market-zenith'
    if (price) {
      next.price = price.price
      next.date = price.date
      next.priceProvider = sources[price.provider].name
      if (price.date !== s.date || price.price !== s.price) {
        next.closeDate = undefined
        next.high = s.high > 0 ? Math.max(s.high, price.price) : null
        next.rank = null
        next.monthChange = price.monthChange ?? null
        next.retained = false
      }
      if (!s.dividendDate && s.dps != null) next.dividendDate = s.date
    }
    if (f) {
      // An EPS forecast for another reporting period must not be used to compute payout.
      if (s.forecastEnd !== f.period) {
        for (const field of [
          'eps',
          'profit',
          'revision',
          'reportedEpsGrowth',
          'reportedProfitGrowth',
          'special',
        ])
          next[field] = null
      }
      Object.assign(next, {
        latestForecast: f,
        dividendDate: f.published,
        forecastEnd: f.period,
        dps: f.dps,
        withdrawn: f.dps === null,
        dividendSource: sources[f.provider].name,
        filingUrl: undefined,
      })
    }
    rows.set(code, enrich(next, day))
    changed = true
  }
  return changed ? [...rows.values()] : stocks
}
