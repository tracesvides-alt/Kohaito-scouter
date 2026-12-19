import { domestic, shiftDay, zenithRows, withEarnings, withReportedHistory } from './universe.js'
import { usableQuote, checkCoverage } from './marketValidation.js'
import { parsePrices } from './forecast.js'

// https://www.jpx.co.jp/corporate/about-jpx/calendar/index.html
const holidays = new Set(
  '2026-01-01 2026-01-02 2026-01-03 2026-01-12 2026-02-11 2026-02-23 2026-03-20 2026-04-29 2026-05-03 2026-05-04 2026-05-05 2026-05-06 2026-07-20 2026-08-11 2026-09-21 2026-09-22 2026-09-23 2026-10-12 2026-11-03 2026-11-23 2026-12-31 2027-01-01 2027-01-02 2027-01-03 2027-01-11 2027-02-11 2027-02-23 2027-03-21 2027-03-22 2027-04-29 2027-05-03 2027-05-04 2027-05-05 2027-07-19 2027-08-11 2027-09-20 2027-09-23 2027-10-11 2027-11-03 2027-11-23 2027-12-31'.split(
    ' ',
  ),
)
export const tradingDay = (day) =>
  ![0, 6].includes(new Date(day).getUTCDay()) && !/-(12-31|01-0[123])$/.test(day) && !holidays.has(day)
const cost = (count) => Math.ceil(count / 50) * 10
export function reserve(day, count, watched) {
  let floor = 100
  // Both scheduled times are in the same UTC and Tokyo calendar month.
  for (let d = shiftDay(day, 1); d.slice(0, 7) === day.slice(0, 7); d = shiftDay(d, 1)) {
    if (new Date(d).getUTCDay() === 6) floor += 1 + cost(count)
    else if (tradingDay(d) && watched) floor += 1 + cost(watched)
  }
  return floor
}

export const quotaError = () => Error('budget')
function requireBudget(api, n) {
  if (!Number.isSafeInteger(api.remaining) || api.remaining < api.floor + n) throw quotaError()
}

async function quotes(api, codes, day, prev, all) {
  requireBudget(api, cost(codes.length))
  const prices = {}
  for (let i = 0; i < codes.length; i += 50) {
    const batch = codes.slice(i, i + 50)
    const { rows } = await api.request('batch-quote?symbols=' + batch.join(','), 10)
    Object.assign(prices, parsePrices(rows, batch, day))
  }
  const valid = Object.keys(prices).filter((c) => usableQuote(prices[c].date, day, prev[c]?.date))
  if (!valid.length) throw Error('coverage')
  if (all) {
    try {
      checkCoverage(
        new Set(valid),
        codes.map((code) => ({ code })),
      )
    } catch {
      throw Error('coverage')
    }
  }
  const merged = { ...prev }
  for (const code of valid) merged[code] = prices[code]
  return {
    prices: merged,
    count: valid.length,
    asOf: valid
      .map((c) => prices[c].date)
      .sort()
      .at(-1),
  }
}

async function pages(api, path, start, end) {
  const rows = []
  for (let from = start; from <= end; from = shiftDay(from, 90)) {
    const to = shiftDay(from, 89) < end ? shiftDay(from, 89) : end
    let offset = 0
    do {
      const page = await api.request(path + '?from=' + from + '&to=' + to + '&limit=500&offset=' + offset, 10)
      for (const row of page.rows) rows.push(row)
      if (!page.more) break
      if (!Number.isSafeInteger(page.next) || page.next <= offset || page.next > 100000) throw Error('page')
      offset = page.next
    } while (true)
  }
  return rows
}

function financialFields({ code, name, sector, price, source, date, ...fields }) {
  return fields
}
async function finance(state, api, list, watched, day) {
  if (state.scan !== day) {
    // A bulk calendar catches revisions, withdrawals and changes of fiscal period.
    const calendar = await pages(api, 'dividends-calendar', shiftDay(day, -8), shiftDay(day, 420))
    const rows = zenithRows(list, state.prices, calendar, day)
    const covered = rows.filter((r) => r.dps != null).length
    const prev = state.finance || {}
    const previousCoverage = Object.values(prev).filter((r) => r.dps != null && r.forecastEnd >= day).length
    if (!covered || covered < previousCoverage * 0.8 || covered < rows.length * 0.3) throw Error('coverage')
    const changes = new Set()
    if (state.scan) {
      // Overlap the embargo window so filings released late are included.
      const releases = await pages(api, 'disclosures', shiftDay(state.scan, -2), day)
      for (const item of releases) {
        if (/決算短信|業績予想|配当予想|剰余金の配当|株式分割|株式併合/.test(item.title))
          changes.add(item.symbol)
      }
    }
    const oldQueue = new Set(state.pending || [])
    const next = {},
      queue = []
    for (const row of rows) {
      const c = row.code
      const old = prev[c]
      let fresh = financialFields(row)
      // Sparse calendar or embargo: keep an unexpired, newer forecast.
      if (
        old?.forecastEnd >= day &&
        (!row.forecastEnd || (old.forecastEnd === row.forecastEnd && old.dividendDate > row.dividendDate))
      )
        fresh = old
      const changed =
        !old ||
        old.forecastEnd !== fresh.forecastEnd ||
        old.dividendDate !== fresh.dividendDate ||
        old.dps !== fresh.dps ||
        old.special !== fresh.special ||
        changes.has(c)
      // A change to payment dates alone does not require another earnings request.
      next[c] = changed ? fresh : fresh.payments ? { ...old, payments: fresh.payments } : old
      if ((changed || oldQueue.has(c)) && fresh.forecastEnd && fresh.dps != null) queue.push(c)
    }
    const priority = (c) =>
      (watched.includes(c) ? 8 : 0) + (oldQueue.has(c) ? 4 : 0) + (next[c].dps > 0 ? 2 : 0)
    queue.sort(
      (a, b) =>
        priority(b) - priority(a) ||
        next[b].dps / state.prices[b].price - next[a].dps / state.prices[a].price,
    )
    const oldDates = state.pendingDates ?? {}
    state.pendingDates = Object.fromEntries(
      queue.map((c) => [c, oldQueue.has(c) ? oldDates[c] || state.pendingSince || state.scan || day : day]),
    )
    state.finance = next
    state.pending = queue
    state.scan = day
  }
  await resumeFinance(state, api, day)
}

async function resumeFinance(state, api, day) {
  state.pendingDates ??= Object.fromEntries(
    state.pending.map((c) => [c, state.pendingSince || state.scan || day]),
  )
  state.pendingSince = Object.values(state.pendingDates).sort()[0] ?? null
  while (state.pending.length) {
    const code = state.pending[0]
    const { rows } = await api.request('earnings-forecast?symbol=' + code + '&limit=6', 1)
    if (rows.some((r) => r.symbol !== code)) throw Error('coverage')
    const item = state.finance[code]
    const stock = withEarnings({ code, ...item }, rows, day)
    state.finance[code] = financialFields(stock)
    delete state.pendingDates[code]
    state.pending.shift()
  }
  state.pendingSince = null
  state.financeCompleted = day
}

// Publish only complete quote batches. Finance uses a resumable per-symbol queue.
export async function updateMarket({
  old = {},
  watch = [],
  mode = 'auto',
  day,
  api,
  list = domestic,
  checkpoint = async () => {},
}) {
  const codes = list.map((r) => r.code)
  const known = new Set(codes)
  const watched = [...new Set(watch.filter((c) => known.has(c)))]
  const auto = mode === 'auto'
  const saturday = new Date(day).getUTCDay() === 6
  const daily = mode === 'watch' || (auto && !saturday)
  if (daily && (!watched.length || !old.week || (auto && (!tradingDay(day) || old.watchDay === day))))
    return null
  if (
    auto &&
    saturday &&
    old.week === day &&
    !old.pending?.length &&
    (old.scan?.slice(0, 7) === day.slice(0, 7) || +day.slice(-2) > 7)
  )
    return null
  if (!['auto', 'watch', 'weekly', 'monthly'].includes(mode)) throw Error('mode')
  const state = structuredClone(old)
  const monthly =
    mode === 'monthly' ||
    (auto && saturday && (!old.scan || (+day.slice(-2) <= 7 && old.scan.slice(0, 7) !== day.slice(0, 7))))
  const all = !daily && (mode !== 'monthly' || !old.week) && !(auto && old.week === day)
  // Before the first connection reserve a daily batch for up to 50 future holdings.
  api.floor = reserve(day, codes.length, Math.max(watched.length, old.week ? 0 : 1))
  const snapshot = (status) => ({
    ...state,
    status,
    pendingSince: state.pending?.length
      ? Object.values(state.pendingDates ?? {}).sort()[0] || state.pendingSince || state.scan || day
      : null,
    financeStatus: state.pending?.length ? 'pending' : state.scan ? 'complete' : 'unavailable',
    remaining: api.remaining ?? null,
    reserved: api.floor,
    checkedAt: new Date().toISOString(),
  })
  try {
    await api.start()
    if (all || daily) {
      const result = await quotes(api, daily ? watched : codes, day, state.prices || {}, all)
      state.prices = result.prices
      if (daily) Object.assign(state, { watchDay: day, watchAsOf: result.asOf, watchCount: result.count })
      else Object.assign(state, { week: day, asOf: result.asOf, count: result.count, total: list.length })
    }
    if (monthly) {
      if (all) await checkpoint(snapshot('running'))
      await finance(state, api, list, watched, day)
    } else if (!daily && state.pending?.length) {
      // Preserve weekly quotes even if the remaining earnings run is interrupted.
      if (all) await checkpoint(snapshot('running'))
      await resumeFinance(state, api, day)
    }
    return snapshot('ok')
  } catch (error) {
    if (!old.week && !state.week && api.remaining == null) throw error
    return snapshot(
      ['budget', 'rate', 'coverage', 'timeout'].includes(error.message) ? error.message : 'error',
    )
  }
}

export function scheduledRows(state, history, day, list = domestic) {
  const pending = new Set(state.pending)
  const rows = []
  for (const { code, name, sector } of list) {
    const price = state.prices?.[code]
    if (!price) continue
    const data = state.finance?.[code]
    const fields = data?.forecastEnd >= day ? data : {}
    const row = {
      code,
      name,
      sector,
      price: price.price,
      date: price.date,
      monthChange: price.monthChange,
      source: 'market-zenith',
      history: [],
      dps: null,
      ...fields,
    }
    if (pending.has(code)) {
      row.eps = null
      row.profit = null
      row.reportedEpsGrowth = null
      row.reportedProfitGrowth = null
      row.revision = null
    }
    rows.push(withReportedHistory(row, history?.[code]))
  }
  return rows
}
