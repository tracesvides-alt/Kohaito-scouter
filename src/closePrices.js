import { dateOk, tokyoDay } from './dates.js'
import { unseal } from './privateSync.js'
import { domestic } from './universe.js'
import { enrich } from './finance.js'
import filings from './forecasts.json' with { type: 'json' }
import disclosures from './disclosures.json' with { type: 'json' }

export const closeDay = '2026-12-16'
export const closeSource = 'https://technical-analysis-research.com/list001/'
export const closeFile = '/close-' + closeDay + '.txt'

export function checkedCloses(data) {
  if (data?.date !== closeDay || !Array.isArray(data.noTrade) || !data.prices) return null
  if (
    !data.splits ||
    !Object.entries(data.splits).every(
      ([code, events]) =>
        data.prices[code] > 0 &&
        Array.isArray(events) &&
        new Set(events.map((e) => e?.[0])).size === events.length &&
        events.every(
          (e) => Array.isArray(e) && dateOk(e[0]) && e[0] <= data.date && Number.isFinite(e[1]) && e[1] > 1,
        ),
    )
  )
    return null
  const prices = Object.entries(data.prices)
  const codes = [...Object.keys(data.prices), ...data.noTrade]
  if (
    prices.length !== 3666 ||
    data.noTrade.length !== 223 ||
    new Set(codes).size !== codes.length ||
    !codes.every((c) => typeof c === 'string' && /^\d[0-9A-Z]{3}$/.test(c)) ||
    !prices.every(([, p]) => Number.isFinite(p) && p > 0 && p < 1e8)
  )
    return null
  return data
}

export async function readCloses(token, text) {
  if (!/^[a-zA-Z0-9_-]{43}$/.test(token)) throw Error()
  const bytes = Uint8Array.from(atob(token.replaceAll('-', '+').replaceAll('_', '/') + '='), (c) =>
    c.charCodeAt(0),
  )
  const key = await crypto.subtle.importKey('raw', bytes, 'AES-GCM', false, ['decrypt'])
  const checked = checkedCloses(await unseal(key, 'close:' + closeDay, text))
  if (!checked) throw Error()
  return checked
}

// Price dates are not filing dates. Never promote annual results into forward dividends.
function reported(code, date) {
  const filing = filings[code]
  if (filing && filing.published <= date && filing.period >= date.slice(0, 7)) {
    const [year, month] = filing.period.split('-').map(Number)
    return {
      dps: filing.dps,
      dividendDate: filing.published,
      filingUrl: filing.url,
      forecastEnd: new Date(Date.UTC(year, month, 0)).toISOString().slice(0, 10),
    }
  }
  const release = disclosures[code]?.forecast
  if (release?.date <= date && release.forecastEnd >= date)
    return { ...release, dividendDate: release.date, filingUrl: disclosures[code].url }
  return {}
}

export function withCloses(stocks, data, listings = domestic, day = tokyoDay()) {
  if (!data) return stocks
  const { prices, date } = data
  const rows = new Map(stocks.map((s) => [s.code, s]))
  for (const listing of listings) {
    const { code } = listing
    const price = prices[code]
    if (!(price > 0)) continue
    const prev = rows.get(code)
    const splits = data.splits?.[code] ?? []
    // The corporate-action record belongs to the symbol, regardless of which quote won.
    const units = { splits, splitAsOf: date }
    if (
      prev &&
      (['csv', 'manual'].includes(prev.source) || prev.manualPrice || (prev.price > 0 && prev.date >= date))
    ) {
      if (splits.length || prev.source?.startsWith('market-') || prev.source === 'jquants')
        rows.set(code, { ...prev, ...units })
      continue
    }
    // A pre-split forecast or high may be on a different share basis.
    const crossedSplit = prev && splits.some(([effective]) => effective > prev.date)
    const base =
      prev && !crossedSplit
        ? {
            ...prev,
            dividendDate: prev.dividendDate ?? prev.date,
            high: prev.high > 0 ? Math.max(prev.high, price) : null,
            monthChange: null,
            rank: null,
            ...(prev.forecastEnd && prev.forecastEnd < date && { dps: null, eps: null, profit: null }),
          }
        : { ...listing, source: 'market-close', ...reported(code, date) }
    rows.set(code, enrich({ ...base, price, date, closeDate: date, ...units }, day))
  }
  return [...rows.values()]
}
