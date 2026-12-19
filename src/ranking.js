import { dividendRisk } from './dividendRisk.js'
import { forecastIssue, tokyoDay } from './dates.js'
import { enrich, rankingScore, valid, consecutive, cagr } from './finance.js'
import disclosures from './disclosures.json' with { type: 'json' }
import otherMarkets from './other-markets.json' with { type: 'json' }
import { dividendYield } from './rankViews.js'
import { validAnnual, validInputs, validHistory } from './validation.js'
import { directory } from './directory.js'
import { activeFeed } from './policyFeed.js'
import { currentPolicy } from './dividendPolicy.js'
import { domestic } from './universe.js'

// All financial results stay in a separate record. A reported DPS is never a forecast.
export function annualRecord(code, bundle) {
  const row = bundle.financials?.rows?.[code]
  if (row != null && !validAnnual(row)) return null
  const supplement = disclosures[code]
  if (!row && supplement?.end) return { ...supplement, history: [] }
  const periods = bundle.history?.rows?.[code] ?? {}
  if (!validHistory(periods)) return null
  const [end, consolidated, eps, epsYoY, profitYoY, roe, equity, pe, dps, payout] = row ?? []
  const latest = end?.slice(0, 7) ?? Object.keys(periods).sort().at(-1)
  if (!latest) return null
  const year = Number(latest.slice(0, 4))
  const inputs = bundle.financials?.yieldInputs?.[code]
  if (inputs != null && !validInputs(inputs)) return null
  const [reportedPayout, reportedPe, checkUnits] = inputs ?? []
  const periodYield =
    valid(reportedPayout) && reportedPayout > 0 && valid(reportedPe) && reportedPe > 0
      ? reportedPayout / reportedPe
      : null
  // Older filings can extend a known streak. Stop at a possible split so a
  // distant share-count change cannot invalidate the recent five-year window.
  const discontinuity = (after, before) =>
    after > 0 && before > 0 && (after / before >= 1.8 || after / before <= 0.55)
  const history = []
  for (let n = year; n > year - 12; n--) {
    const amount = (n === year ? dps : null) ?? periods[n + latest.slice(4)]
    if (!valid(amount) || amount < 0) break
    if (history.length >= 5 && discontinuity(history[0], amount)) break
    history.unshift(amount)
  }
  const review = history.some((v, i) => {
    const before = history[i - 1]
    return discontinuity(v, before)
  })
  return {
    end: end ?? latest,
    year,
    history,
    periodYield,
    reportedPayout,
    reportedPe,
    checkUnits: !!checkUnits,
    last: history.at(-1),
    review,
    consolidated,
    eps,
    epsYoY,
    profitYoY,
    roe,
    equity,
    pe,
    payout: review ? null : payout,
    streak: review ? null : consecutive(history),
    noCut: review ? null : consecutive(history, true),
    growth: review ? null : cagr(history, 3),
  }
}

export function rankingRows(stocks, bundle, goal, listings = domestic) {
  const today = bundle.day ?? tokyoDay()
  const sources = new Map(listings.map((s) => [s.code, s]))
  for (const s of stocks) sources.set(s.code, s)
  const byCode = new Map(),
    groups = new Map()
  let scored = 0,
    provisional = 0
  for (const raw of sources.values()) {
    const listed = raw.source === 'listing'
    const annual = annualRecord(raw.code, bundle)
    const disclosure = disclosures[raw.code]
    const release =
      disclosure?.forecast && disclosure.forecast.date <= today && !forecastIssue(disclosure.forecast, today)
        ? disclosure.forecast
        : null
    const stock = listed
      ? enrich(release ? { ...raw, ...release, source: 'disclosure' } : { ...raw, source: 'annual' }, today)
      : forecastIssue(raw, today)
        ? enrich(raw, today)
        : raw
    const a = annual && { ...annual, sector: stock.sector }
    let evaluation = rankingScore(stock, goal, a)
    const useReference = !listed && evaluation.total == null && !!release
    if (useReference) evaluation = rankingScore(enrich({ ...raw, ...release, price: null }, today), goal, a)
    const { total, available } = evaluation
    const extend =
      a?.history.length > stock.history.length &&
      a.year === stock.year &&
      !a.review &&
      stock.history.every((v, i) => v === a.history.at(i - stock.history.length)) &&
      (a.streak ?? -1) > (stock.streak ?? -1)
    const fromHistory = (!stock.history.length && a?.history.length > 0 && stock.streak == null) || extend
    const reviewed = currentPolicy(stock.code, today)
    const imported = activeFeed(bundle.policyFeed, directory.get(stock.code), today)
    const item = {
      ...stock,
      annual: a,
      returnPolicy:
        reviewed && (!imported || !imported.published || reviewed.checked >= imported.published)
          ? reviewed
          : imported,
      displayYield: dividendYield(stock, a, bundle.metrics?.[stock.code], today),
      evaluation,
      score: total,
      otherMarket: otherMarkets[stock.code],
      disclosure: stock.source === 'disclosure' || a?.url || useReference ? disclosure : null,
      reference: useReference ? release : null,
      label:
        total == null
          ? '未採点'
          : available < 40
            ? '暫定'
            : listed || (stock.source === 'market-close' && !stock.filingUrl)
              ? '実績'
              : evaluation.usedAnnual.length
                ? '併用'
                : '総合',
      ...(fromHistory && {
        year: a.year,
        history: a.history,
        last: a.last,
        streak: a.streak,
        noCut: a.noCut,
        growth: a.growth,
        minStreak: a.streak > 0 && a.streak === a.history.length - 1,
        reportedHistory: true,
      }),
    }
    item.risk = dividendRisk(item, today)
    byCode.set(item.code, item)
    if (total == null) continue
    scored++
    if (available < 40) provisional++
    if (!groups.has(item.sector)) groups.set(item.sector, [])
    groups.get(item.sector).push(item)
  }
  // No company evidence means no company score or rank. Show a distinct peer reference.
  for (const group of groups.values()) {
    group.sort((a, b) => b.score - a.score)
    let rank
    group.forEach((s, i) => {
      if (!i || s.score !== group[i - 1].score) rank = i + 1
      s.sectorRank = rank
      s.sectorSize = group.length
    })
  }
  for (const s of byCode.values()) {
    if (s.score != null) continue
    const peers = groups.get(s.sector) ?? []
    if (peers.length >= 3) {
      const mid = (peers.length - 1) / 2
      s.peerMedian = Math.round((peers[Math.floor(mid)].score + peers[Math.ceil(mid)].score) / 2)
      s.sectorSize = peers.length
    }
  }
  const rows = [...byCode.values()]
  const primary = rows.filter((s) => !s.otherMarket)
  return {
    byCode,
    rows,
    scored,
    provisional,
    riskCount: rows.filter((s) => s.risk.score != null).length,
    primary: primary.length,
    ratedPrimary: primary.filter((s) => s.score != null).length,
    provisionalPrimary: primary.filter((s) => s.label === '暫定').length,
  }
}
