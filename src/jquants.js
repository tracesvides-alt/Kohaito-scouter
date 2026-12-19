import { cagr, change, consecutive } from './finance.js'
const num = (x) => (x == null || String(x).trim() === '' || !Number.isFinite(Number(x)) ? null : Number(x))
const median = (series) => {
  const a = series.slice().sort((x, y) => x - y),
    n = a.length
  return n ? (a[Math.floor(n / 2)] + a[Math.floor((n - 1) / 2)]) / 2 : null
}
const format = (x, m = 1) => (num(x) == null ? null : Math.round(num(x) * m * 10000) / 10000)
const ms = 86400000
export function master(list) {
  return list
    .filter(
      (r) =>
        /^[0-9][A-Z0-9]{3}0$/.test(r.Code) &&
        (!r.ProdCat || r.ProdCat === '011') &&
        r.S33Nm &&
        r.S33 !== '9999',
    )
    .map((r) => ({ code: r.Code.slice(0, 4), name: r.CoName, sector: r.S33Nm.replace(/[･、]/g, '・') }))
}
export function prepare(record, prices, reports) {
  const bars = prices.filter((b) => b.Date && num(b.C) > 0).sort((a, b) => a.Date.localeCompare(b.Date))
  if (!bars.length) throw Error('終値がありません')
  const last = bars.at(-1),
    end = Date.parse(last.Date)
  const splits = prices.filter((b) => b.Date <= last.Date && num(b.AdjFactor) > 0 && num(b.AdjFactor) !== 1)
  const factor = (date) => splits.reduce((m, b) => (date < b.Date ? m * b.AdjFactor : m), 1)
  const fs = reports
    .filter((r) => r.CurFYEn && r.DiscDate <= last.Date)
    .sort((a, b) => (a.DiscDate + a.DiscTime + a.DiscNo).localeCompare(b.DiscDate + b.DiscTime + b.DiscNo))
  const years = new Map(),
    events = []
  for (const r of fs) {
    const fy = r.CurPerType === 'FY' && /FinancialStatements/.test(r.DocType)
    if (fy && (num(r.NP) != null || num(r.EPS) != null)) {
      const a = factor(r.DiscDate),
        mismatch = splits.some((s) => s.Date > r.CurFYSt && s.Date <= r.DiscDate)
      const len = (Date.parse(r.CurFYEn) - Date.parse(r.CurFYSt)) / ms
      const dps = format(r.DivAnn, a)
      years.set(r.CurFYEn, {
        div:
          mismatch &&
          dps != null &&
          num(r.PayoutRatioAnn) != null &&
          num(r.EPS) > 0 &&
          Math.abs(num(r.DivAnn) / num(r.EPS) - num(r.PayoutRatioAnn)) > 0.08
            ? null
            : dps,
        np: num(r.NP),
        eps: format(r.EPS, a),
        len,
        end: r.CurFYEn,
        eq: num(r.Eq),
        cfo: num(r.CFO),
        cfi: num(r.CFI),
        divtotal: num(r.DivTotalAnn),
      })
    }
    const nx = fy || (r.NxtFYEn && (num(r.NxFDivAnn) != null || num(r.NxFEPS) != null))
    const prefix = nx ? 'NxF' : 'F',
      f = factor(r.DiscDate)
    const year = nx ? r.NxtFYEn || String(+r.CurFYEn.slice(0, 4) + 1) + r.CurFYEn.slice(4) : r.CurFYEn
    const eps = format(r[prefix + 'EPS'], f),
      dps = format(r[prefix + 'DivAnn'], f),
      net = num(nx ? (r.NxFNp ?? r.NxFNP) : r.FNP)
    if (
      eps == null &&
      dps == null &&
      net == null &&
      !fy &&
      !/FinancialStatements|DividendRevision|EarnForecastRevision/.test(r.DocType)
    )
      continue
    const prior = events.at(-1)
    if (prior && year < prior.year) continue
    const same = prior?.year === year ? prior : null
    const dividendOnly = /DividendRevision/.test(r.DocType)
    const forecastOnly = /EarnForecastRevision/.test(r.DocType)
    events.push({
      year,
      date: r.DiscDate,
      time: r.DiscTime || '16:00',
      eps: eps ?? (dividendOnly ? same?.eps : null),
      dps: dps ?? (forecastOnly ? same?.dps : null),
      dividendDate: dps == null && forecastOnly ? same?.dividendDate : r.DiscDate,
      net: net ?? (dividendOnly ? same?.net : null),
    })
  }
  const actuals = [...years.values()].sort((a, b) => a.end.localeCompare(b.end))
  const latest = events.at(-1)
  const curr = latest && end - Date.parse(latest.date) <= 370 * ms ? latest : {}
  const prev = events
    .slice(0, -1)
    .reverse()
    .find((e) => e.year === curr.year && e.eps > 0)
  const fi = actuals.at(-1),
    earlier = actuals.at(-2)
  const dates = actuals.map((a) => a.end),
    history = actuals.map((a, i) =>
      a.len < 350 || a.len > 380 || (i > 0 && (Date.parse(a.end) - Date.parse(dates[i - 1])) / ms > 385)
        ? null
        : a.div,
    )
  const close = (b) => Number(b.C) * factor(b.Date)
  const recent = bars.filter((b) => Date.parse(b.Date) > end - 365 * ms)
  const moves = recent.slice(1).map((b, i) => Math.log(close(b) / close(recent[i])))
  const avg = moves.reduce((s, v) => s + v, 0) / moves.length
  const vol =
    moves.length > 60
      ? Math.sqrt((moves.reduce((s, v) => s + (v - avg) ** 2, 0) / (moves.length - 1)) * 245) * 100
      : null
  let j = -1
  const yields = [],
    pes = []
  for (const b of bars) {
    if (Date.parse(b.Date) < end - 1096 * ms) continue
    while (
      j + 1 < events.length &&
      (events[j + 1].date < b.Date || (events[j + 1].date === b.Date && events[j + 1].time < '15:00'))
    )
      j++
    const f = events[j]
    if (!f || Date.parse(b.Date) - Date.parse(f.date) > 370 * ms) continue
    if (f.dps != null) yields.push((f.dps / close(b)) * 100)
    if (f.eps > 0) pes.push(close(b) / f.eps)
  }
  const price = Number(last.C),
    recentReport = fs.filter((r) => num(r.EqAR) != null).at(-1)
  const fcf = fi && fi.cfo != null && fi.cfi != null ? fi.cfo + fi.cfi : null
  const streak = consecutive(history)
  const comparable = history.slice(-4).every((x) => x != null)
  return {
    ...record,
    source: 'jquants',
    date: last.Date,
    year: fi ? +fi.end.slice(0, 4) : null,
    dates,
    price,
    forecastEnd: curr.year ?? null,
    dividendDate: curr.dividendDate ?? null,
    dps: curr.dps ?? null,
    history,
    streak,
    minStreak: streak > 0 && streak === history.length - 1,
    prevEPS: fi?.eps,
    eps: curr.eps,
    prevProfit: fi?.np,
    profit: curr.net,
    eps3: comparable
      ? cagr(
          actuals.map((a) => a.eps),
          3,
        )
      : null,
    profit3: comparable
      ? cagr(
          actuals.map((a) => a.np),
          3,
        )
      : null,
    revision: change(curr.eps, prev?.eps),
    equity: format(recentReport?.EqAR, 100),
    roe: fi?.np != null && fi.eq > 0 && earlier?.eq > 0 ? (200 * fi.np) / (fi.eq + earlier.eq) : null,
    ...(fi?.divtotal > 0 &&
      Number.isFinite(fcf) &&
      fi.len >= 350 &&
      fi.len <= 380 && {
        riskCash: { end: fi.end, payout: fcf > 0 ? (100 * fi.divtotal) / fcf : null, deficit: fcf <= 0 },
      }),
    fcfPayout:
      fcf > 0 && fi.divtotal > 0 && !/金融|銀行|保険|証券/.test(record.sector)
        ? (100 * fi.divtotal) / fcf
        : null,
    vol,
    high: Math.max(...recent.map((b) => (num(b.H) > 0 ? b.H * factor(b.Date) : close(b)))),
    refYield: yields.length >= 550 ? median(yields) : null,
    refPe: pes.length >= 550 ? median(pes) : null,
    rank:
      yields.length >= 550 && curr.dps > 0
        ? (100 * yields.filter((v) => v >= (curr.dps / price) * 100).length) / yields.length
        : null,
    review: !!(
      fi &&
      (fi.len < 350 ||
        fi.len > 380 ||
        history.at(-1) == null ||
        splits.some((b) => b.Date > curr.date && Math.abs(b.AdjFactor - 1) > 0.04))
    ),
  }
}
