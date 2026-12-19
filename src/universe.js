import { directory } from './directory.js'
import { annualEligible } from './dividends.js'
import { prepare } from './jquants.js'
import { parsePrices, parseZenith, parseYields } from './forecast.js'
import { checkCoverage, usableQuote } from './marketValidation.js'
import { change, consecutive } from './finance.js'

export const domestic = [...directory.values()].filter(annualEligible)
export const shiftDay = (day, n) => new Date(Date.parse(day) + n * 86400000).toISOString().slice(0, 10)
const finite = Number.isFinite
const numeric = (v) => (v != null && v !== '' && finite(+v) ? +v : null)
function group(rows, field) {
  const result = new Map()
  for (const r of rows) {
    const key = r[field]
    if (!result.has(key)) result.set(key, [])
    result.get(key).push(r)
  }
  return result
}

// Company filings, prices and forward EPS must share the same market cut-off.
export function japanRows(list, prices, values, reports, asOf) {
  const quotes = new Map(prices.filter((b) => b.Date === asOf && numeric(b.C) > 0).map((r) => [r.Code, r]))
  const eps = new Map(values.filter((v) => v.Date === asOf).map((v) => [v.Code, v]))
  const grouped = group(reports, 'Code')
  const rows = []
  for (const { code, name, sector } of list) {
    const id = code + '0',
      bar = quotes.get(id)
    if (!bar) continue
    const value = eps.get(id)
    const raw = prepare({ code, name, sector }, [bar], grouped.get(id) ?? [])
    const { forecastEnd, dividendDate } = raw
    const current = forecastEnd >= asOf
    const reported = numeric(value?.FwdEPS)
    const mismatch = current && raw.eps > 0 && reported > 0 && Math.abs(reported / raw.eps - 1) > 0.05
    const last = raw.dates.at(-1)
    const comparable =
      current &&
      last &&
      last.slice(5, 7) === forecastEnd.slice(5, 7) &&
      Number(forecastEnd.slice(0, 4)) - Number(last.slice(0, 4)) === 1
    const row = {
      code,
      name,
      sector,
      source: 'market-jq',
      date: asOf,
      price: raw.price,
      forecastEnd: current ? forecastEnd : null,
      dividendDate: current ? dividendDate : null,
      dps: current ? raw.dps : null,
      eps: current ? (reported ?? raw.eps) : null,
      profit: current ? raw.profit : null,
      revision: current ? raw.revision : null,
      equity: raw.equity,
      ...(raw.riskCash && { riskCash: raw.riskCash }),
      roe: finite(value?.ROE) ? value.ROE * 100 : null,
      review: !!(raw.review || mismatch || (Number(bar.AdjFactor) > 0 && Number(bar.AdjFactor) !== 1)),
      history: comparable ? raw.history : [],
      year: current ? Number(forecastEnd.slice(0, 4)) - 1 : raw.year,
    }
    if (comparable) {
      row.prevEPS = raw.prevEPS
      row.prevProfit = raw.prevProfit
    }
    rows.push(row)
  }
  return rows
}

// Match annual periods exactly. Do not join across a fiscal month change or a gap.
export function withReportedHistory(row, history) {
  if (!row.forecastEnd || !history) return row
  const prior = []
  for (let year = row.year; year > row.year - 4; year--) {
    const value = history[year + row.forecastEnd.slice(4, 7)]
    if (!Number.isFinite(value) || value < 0) break
    prior.unshift(value)
  }
  if (prior.length <= row.history.length) return row
  if (row.history.length && row.history.at(-1) !== prior.at(-1)) return row
  const streak = consecutive(prior)
  const largeChange = prior.some(
    (v, i) => i && v > 0 && prior[i - 1] > 0 && (v / prior[i - 1] >= 1.8 || v / prior[i - 1] <= 0.55),
  )
  return {
    ...row,
    history: prior,
    reportedHistory: true,
    minStreak: streak > 0 && streak === prior.length - 1,
    review: row.review || largeChange,
  }
}
export async function japanMarket({ day, free, request, progress, lookback = 125, history = {}, expected }) {
  const through = shiftDay(day, free ? -85 : 0)
  const list = await request('master', {}, '国内普通株の一覧を照合中')
  const allowed = list.filter(annualEligible)
  if (!allowed.length) throw Error('国内株の一覧を確認できません。')
  let prices = [],
    asOf
  for (let i = 0; i < 12 && !prices.length; i++) {
    asOf = shiftDay(through, -i)
    if ([0, 6].includes(new Date(asOf).getUTCDay())) continue
    prices = await request('prices:' + asOf, { series: 'prices', day: asOf }, '全銘柄の終値を確認中 ' + asOf)
  }
  if (!prices.length) throw Error('対象期間に終値がありません。')
  if (expected) {
    const pricesByCode = new Set(prices.filter((v) => v.Date === asOf && numeric(v.C) > 0).map((v) => v.Code))
    checkCoverage(
      new Set(expected.filter((s) => pricesByCode.has(s.code + '0')).map((s) => s.code)),
      expected,
    )
  }
  const values = await request('values:' + asOf, { series: 'values', day: asOf }, '全銘柄の予想EPSを照合中')
  const filings = []
  for (let i = 0; i < lookback; i++) {
    const date = shiftDay(asOf, -i)
    const label = '決算・配当修正 ' + (i + 1) + ' / ' + lookback + '日'
    progress(label)
    const rows = await request('reports:' + date, { series: 'reports', day: date }, label, i > 3)
    for (const r of rows) filings.push(r)
  }
  const rows = japanRows(allowed, prices, values, filings, asOf).map((r) =>
    withReportedHistory(r, history[r.code]),
  )
  return { rows, total: allowed.length, asOf }
}

function annualHistory(rows, period, day) {
  if (!period) return []
  const result = []
  for (let n = 1; n <= 4; n++) {
    const month = String(+period.slice(0, 4) - n) + period.slice(4, 7)
    const last = rows
      .filter(
        (r) =>
          r.dividendType === 'annual' &&
          r.forecastOrActual === 'actual' &&
          r.currency === 'JPY' &&
          r.periodType === 'FY' &&
          r.periodEndDate?.slice(0, 7) === month &&
          r.periodEndDate <= day &&
          finite(r.amount) &&
          r.amount >= 0,
      )
      .sort((a, b) => Date.parse(b.announcementDate) - Date.parse(a.announcementDate))[0]
    if (!last) break
    result.unshift(last.amount)
  }
  return result
}
export function zenithRows(list, prices, disclosures, day) {
  const grouped = group(disclosures, 'symbol')
  const rows = []
  for (const { code, name, sector } of list) {
    const price = prices[code]
    if (!price) continue
    const filings = grouped.get(code) ?? []
    const f = parseZenith(filings, code, day)
    const hist = annualHistory(filings, f?.period, day)
    const special = filings
      .filter(
        (r) =>
          r.periodEndDate === f?.period &&
          r.dividendType === 'annual' &&
          r.forecastOrActual === 'forecast' &&
          r.currency === 'JPY' &&
          r.periodType === 'FY',
      )
      .sort(
        (a, b) => Date.parse(b.announcementDate) - Date.parse(a.announcementDate),
      )[0]?.commemorativeSpecialAmount
    const streak = consecutive(hist)
    rows.push({
      code,
      name,
      sector,
      source: 'market-zenith',
      price: price.price,
      date: price.date,
      monthChange: price.monthChange,
      forecastEnd: f?.period ?? null,
      dividendDate: f?.published ?? null,
      ...(f?.payments && { payments: f.payments }),
      dps: f?.dps ?? null,
      history: hist,
      year: f ? Number(f.period.slice(0, 4)) - 1 : null,
      minStreak: streak > 0 && streak === hist.length - 1,
      special: finite(special) ? special : null,
    })
  }
  return rows
}
export function withEarnings(stock, items, day) {
  const reports = items
    .filter(
      (r) =>
        r.symbol === stock.code &&
        r.forecastFiscalPeriod === stock.forecastEnd?.slice(0, 7) &&
        typeof r.announcedAt === 'string' &&
        Date.parse(r.announcedAt) < Date.parse(day + 'T23:59:59.999+09:00'),
    )
    .sort((a, b) => Date.parse(b.announcedAt) - Date.parse(a.announcedAt))
  const last = reports[0]
  if (!last || !finite(last.epsForecast)) return stock
  const result = {
    ...stock,
    eps: last.epsForecast,
    profit: finite(last.netIncomeForecast) ? last.netIncomeForecast : null,
    revision: change(last.epsForecast, reports[1]?.epsForecast),
  }
  if (last.period === 'FY') {
    if (finite(last.epsGrowthVsActual)) result.reportedEpsGrowth = last.epsGrowthVsActual * 100
    if (finite(last.netIncomeGrowthVsActual)) result.reportedProfitGrowth = last.netIncomeGrowthVsActual * 100
  }
  if (
    finite(last.payoutRatioForecast) &&
    result.eps > 0 &&
    Math.abs(last.payoutRatioForecast - result.dps / result.eps) > 0.1
  )
    result.review = true
  return result
}

export async function zenithMarket({ day, request, progress, list = domestic, preview }) {
  const prices = {},
    disclosures = []
  for (let i = 0; i < list.length; i += 50) {
    const codes = list.slice(i, i + 50).map((s) => s.code)
    const label = '終値 ' + Math.min(i + 50, list.length) + ' / ' + list.length + '銘柄'
    const data = await request('prices:' + codes.join(','), 'batch-quote?symbols=' + codes.join(','), label)
    Object.assign(prices, parsePrices(data.rows, codes, day))
  }
  checkCoverage(new Set(Object.keys(prices).filter((c) => usableQuote(prices[c].date, day))), list)
  // Ex-dividend dates precede fiscal year end. Include four completed years and the next annual forecast.
  const end = shiftDay(day, -1500)
  const paymentStart = shiftDay(day, -300)
  for (let to = shiftDay(day, 420); to >= end; to = shiftDay(to, -90)) {
    const from = shiftDay(to, -89)
    let offset = 0
    while (true) {
      const path = 'dividends-calendar?from=' + from + '&to=' + to + '&limit=500&offset=' + offset
      const page = await request(
        path,
        path,
        '年間配当・増配履歴 ' + from.slice(0, 7) + ' 〜 ' + to.slice(0, 7),
      )
      for (const r of page.rows)
        if (r.dividendType === 'annual' || r.periodEndDate >= paymentStart) disclosures.push(r)
      if (!page.more) break
      if (!Number.isSafeInteger(page.next) || page.next <= offset || page.next > 50000)
        throw Error('配当データの続きを取得できません。')
      offset = page.next
    }
  }
  const rows = zenithRows(list, prices, disclosures, day)
  const targets = rows.filter((s) => s.dps > 0).sort((a, b) => b.dps / b.price - a.dps / a.price)
  if (!targets.length) throw Error('年間予想を確認できません。前回データを維持しました。')
  preview?.(rows.length, targets.length)
  for (const [i, s] of targets.entries()) {
    const label = '配当ありの銘柄の業績予想 ' + (i + 1) + ' / ' + targets.length
    progress(label)
    const path = 'earnings-forecast?symbol=' + s.code + '&limit=6'
    const result = await request(path, path, label)
    Object.assign(s, withEarnings(s, result.rows, day))
  }
  return {
    total: list.length,
    asOf: rows
      .map((r) => r.date)
      .sort()
      .at(-1),
    rows,
  }
}

export async function zenithYields({ day, request, list = domestic }) {
  const rows = {}
  for (let n = 0; n < list.length; n += 50) {
    const codes = list.slice(n, n + 50).map((s) => s.code)
    const path = 'batch-key-metrics-latest?symbols=' + codes.join(',')
    const page = await request(path, path, '利回り ' + (n + codes.length) + ' / ' + list.length + '銘柄')
    Object.assign(rows, parseYields(page.rows, codes, day))
  }
  const dates = Object.values(rows)
    .map((s) => s.date)
    .sort()
  checkCoverage(new Set(Object.keys(rows).filter((c) => usableQuote(rows[c].date, day))), list, true)
  return { rows, count: dates.length, asOf: dates.at(-1) }
}
