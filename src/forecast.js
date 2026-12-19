import { zenithPayments } from './payments.js'
import { dateOk } from './dates.js'

// Only the requesting investor's own credentials are used. Never put keys in URLs.
export const sources = {
  zenith: { name: 'ZENITH Code', signup: 'https://zenithcode.net/', perMinute: 10 },
  jquants: { name: 'J-Quants', signup: 'https://jpx-jquants.com/ja/', perMinute: 5 },
}

const validPrice = (price, date, day) => Number.isFinite(price) && price > 0 && dateOk(date) && date <= day
export function validForecast(f, day) {
  return (
    f &&
    Object.hasOwn(sources, f.provider) &&
    dateOk(f.period) &&
    dateOk(f.published) &&
    f.published <= day &&
    f.period >= day &&
    Date.parse(f.period) - Date.parse(f.published) <= 550 * 86400000 &&
    (f.dps === null || (Number.isFinite(f.dps) && f.dps >= 0 && f.dps <= 100000))
  )
}
export function parseZenith(rows, code, day) {
  if (!Array.isArray(rows) || rows.some((r) => r?.symbol !== code)) throw Error('銘柄を照合できません')
  const forecasts = rows
    .filter(
      (r) =>
        r.dividendType === 'annual' &&
        r.forecastOrActual === 'forecast' &&
        r.periodType === 'FY' &&
        r.currency === 'JPY' &&
        dateOk(r.periodEndDate) &&
        r.periodEndDate >= day &&
        typeof r.announcementDate === 'string' &&
        Number.isFinite(Date.parse(r.announcementDate)),
    )
    .sort(
      (a, b) =>
        a.periodEndDate.localeCompare(b.periodEndDate) ||
        Date.parse(b.announcementDate) - Date.parse(a.announcementDate),
    )
  const r = forecasts[0]
  if (!r) return null
  // An explicit null from a newer filing can withdraw a previous estimate. Zero is a real forecast.
  const f = {
    provider: 'zenith',
    dps: r.amount,
    period: r.periodEndDate,
    published: new Date(r.announcementDate).toLocaleDateString('sv-SE', { timeZone: 'Asia/Tokyo' }),
  }
  if (!validForecast(f, day)) throw Error('予想額か決算期を確認できません')
  const payments = zenithPayments(rows, f, day)
  if (payments) f.payments = payments
  return f
}
export function parseJQuants(row, code, day) {
  if (row?.code !== code || !validPrice(row.price, row.date, day)) throw Error('株価か銘柄を確認できません')
  const close = { provider: 'jquants', price: row.price, date: row.date }
  const f = { provider: 'jquants', dps: row.dps, period: row.forecastEnd, published: row.dividendDate }
  return {
    close,
    forecast: !row.review && validForecast(f, day) && f.published <= row.date ? f : null,
    note: row.review ? '分割・決算期を要確認' : '',
  }
}
export function parsePrices(payload, codes, day) {
  const rows = Array.isArray(payload) ? payload : [payload]
  const result = {}
  for (const r of rows) {
    if (codes.includes(r?.symbol) && r.found !== false && validPrice(r.price, r.priceDate, day))
      result[r.symbol] = {
        price: r.price,
        date: r.priceDate,
        provider: 'zenith',
        ...(Number.isFinite(r.changePct1m) && r.changePct1m >= -1 && { monthChange: r.changePct1m * 100 }),
      }
  }
  return result
}
export function mergeQuote(old = {}, incoming) {
  const { close, forecast } = incoming
  const next = { ...old }
  if (close && (!old.close || close.date >= old.close.date)) next.close = close
  if (
    forecast &&
    (!old.forecast ||
      (forecast.period >= old.forecast.period && forecast.published >= old.forecast.published))
  )
    next.forecast = forecast
  return next
}
export function applyQuote(stock, quote, day) {
  if (!quote) return stock
  const { close, forecast: f } = quote
  const out = { ...stock }
  if (
    close &&
    !stock.manualPrice &&
    validPrice(close.price, close.date, day) &&
    (!stock.date || close.date >= stock.date) &&
    !(['listing', 'manual', 'csv'].includes(stock.source) && stock.price > 0)
  ) {
    out.price = close.price
    out.priceDate = close.date
  }
  const previous =
    stock.disclosure?.published ??
    (stock.source === 'jquants' || stock.source?.startsWith('market-')
      ? (stock.dividendDate ?? (stock.source === 'market-close' ? null : stock.date))
      : null)
  const staleSnapshot =
    stock.source === 'snapshot' &&
    stock.dps != null &&
    (f?.provider === 'jquants' ? close?.date : quote.checked) < (stock.dividendDate ?? stock.date)
  if (
    validForecast(f, day) &&
    (!previous || f.published >= previous) &&
    (!stock.forecastEnd || f.period >= stock.forecastEnd) &&
    !staleSnapshot &&
    (stock.dps == null || !['手入力', 'CSV'].includes(stock.dividendSource))
  ) {
    out.dps = f.dps
    out.dividendSource = sources[f.provider].name
    out.latestForecast = f
    out.disclosure = null
  }
  out.yld = out.price > 0 && out.dps != null ? (100 * out.dps) / out.price : null
  return out
}
function problem(status) {
  const message = [401, 403].includes(status)
    ? '認証できません。取得先とAPIキー、契約プランをご確認ください。'
    : status === 429
      ? '取得回数の上限です。時間をおいて再度お試しください。'
      : status === 422 || status === 404
        ? '対象データなし'
        : '通信エラー'
  return Object.assign(Error(message), { status })
}
export async function queryData(provider, key, codes, day, signal, priceOnly = false) {
  if (
    !Object.hasOwn(sources, provider) ||
    !codes.length ||
    codes.length > 50 ||
    codes.some((c) => !/^\d[A-Z0-9]{3}$/.test(c))
  )
    throw Error('対象銘柄を確認してください')
  const code = codes[0]
  const options = {
    signal: AbortSignal.any([signal, AbortSignal.timeout(48000)]),
    cache: 'no-store',
    redirect: 'error',
    credentials: 'omit',
    referrerPolicy: 'no-referrer',
  }
  if (provider === 'jquants') {
    const response = await fetch('/api/market', {
      ...options,
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code, key, holdings: true }),
    })
    if (!response.ok) throw problem(response.status)
    return parseJQuants(await response.json(), code, day)
  }
  const path = priceOnly
    ? codes.length === 1
      ? 'quote-short?symbol=' + code
      : 'batch-quote-short?symbols=' + codes.join(',')
    : 'dividends?symbol=' + code + '&limit=20'
  const response = await fetch('https://api.zenithcode.net/stable/' + path, {
    ...options,
    headers: { 'x-api-key': key },
  })
  if (!response.ok) throw problem(response.status)
  if (priceOnly) return parsePrices(await response.json(), codes, day)
  if (Number(response.headers.get('X-TDnet-Embargoed-Count')) > 0) return { note: '開示の反映待ち' }
  return { forecast: parseZenith(await response.json(), code, day) }
}

// https://zenithcode.net/docs/batch-key-metrics-latest
// This provider combines forward and trailing dividends. Keep the result separate from a forecast.
export function parseYields(rows, codes, day) {
  const entries = {}
  for (const row of rows) {
    if (!codes.includes(row?.symbol) || row.found === false || !dateOk(row.priceDate) || row.priceDate > day)
      continue
    if (!Number.isFinite(row.dividendYield) || row.dividendYield < 0 || row.dividendCurrency !== 'JPY')
      continue
    const value = row.dividendYield * 100
    if (Number.isFinite(value)) entries[row.symbol] = { date: row.priceDate, value }
  }
  return entries
}
