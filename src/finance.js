import { forecastIssue, tokyoDay, unconfirmed } from './dates.js'
export const sectors =
  '水産・農林業 鉱業 建設業 食料品 繊維製品 パルプ・紙 化学 医薬品 石油・石炭製品 ゴム製品 ガラス・土石製品 鉄鋼 非鉄金属 金属製品 機械 電気機器 輸送用機器 精密機器 その他製品 電気・ガス業 陸運業 海運業 空運業 倉庫・運輸関連業 情報・通信業 卸売業 小売業 銀行業 証券・商品先物取引業 保険業 その他金融業 不動産業 サービス業'.split(
    ' ',
  )
export const objectives = ['安定性', 'バランス', '値上がり']
export const weights = [
  [15, 20, 10, 5, 15, 10, 5, 0, 5, 5, 10],
  [10, 10, 10, 15, 10, 10, 10, 5, 5, 5, 10],
  [5, 5, 5, 20, 5, 5, 15, 10, 10, 0, 20],
]
export const categories = [
  '予想利回り',
  '配当の継続',
  '増配ペース',
  '利益成長',
  '配当余力',
  '財務',
  '割安度',
  '利回り上昇',
  'EPS予想修正',
  '下落耐性',
  '保有株との相性',
]
export const valid = Number.isFinite
export const ratio = (a, b) => (valid(a) && valid(b) && b > 0 ? a / b : null)
export const change = (a, b) => (ratio(a, b) == null ? null : (a / b - 1) * 100)
export function cagr(values, n) {
  const s = values?.slice(-n - 1)
  return s?.length === n + 1 && s.every((x) => valid(x) && x > 0)
    ? 100 * ((s[n] / s[0]) ** (1 / n) - 1)
    : null
}
export function consecutive(h, equal = false) {
  if (!h || h.length < 2 || h.at(-1) == null) return null
  let i = 0
  for (let j = h.length - 1; j > 0; j--) {
    if (!valid(h[j - 1]) || h[j] <= 0 || h[j] < h[j - 1] || (!equal && h[j] === h[j - 1])) break
    i++
  }
  return i
}
const limit = (x) => Math.min(1, Math.max(0, x))
const scale = (x, lo, hi) => (valid(x) ? limit((x - lo) / (hi - lo)) : null)
const mean = (...xs) => {
  const v = xs.filter(valid)
  return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null
}
export function enrich(row, asOf) {
  const today = typeof asOf === 'string' ? asOf : tokyoDay()
  const issue = forecastIssue(row, today)
  if (issue)
    row = {
      ...row,
      dps: null,
      eps: null,
      profit: null,
      reportedEpsGrowth: null,
      reportedProfitGrowth: null,
      revision: null,
      special: null,
      forecastIssue: issue,
    }

  const h = row.history || []
  const last = h.at(-1)
  const dy = ratio(row.dps, row.price)
  const yld = dy == null ? null : dy * 100
  const payout = ratio(row.dps, row.eps) == null ? null : (100 * row.dps) / row.eps
  const pe = ratio(row.price, row.eps),
    epsYoY = row.reportedEpsGrowth ?? change(row.eps, row.prevEPS),
    profitYoY = row.reportedProfitGrowth ?? change(row.profit, row.prevProfit)
  const streak = row.streak ?? consecutive(h)
  const noCut =
    mean(streak, consecutive(h, true)) == null ? null : Math.max(streak ?? 0, consecutive(h, true) ?? 0)
  const growth = cagr(h, 3),
    hike = change(row.dps, last)
  const draw = change(row.price, row.high),
    mult = ratio(yld, row.refYield)
  const warnings = []
  if (unconfirmed(row) && row.dps != null) warnings.push('CSVの予想対象期が未確認です')
  if (issue) warnings.push(issue)
  else if (!row.dps)
    warnings.push(
      row.dps === 0
        ? '無配'
        : row.source === 'market-close' && !row.filingUrl
          ? '年間配当の会社予想は未取得です。'
          : '配当未定',
    )
  if (hike < 0) warnings.push('減配予想')
  if (row.revision < -5) warnings.push('EPS予想を5%超下方修正')
  if (row.eps != null && row.eps <= 0) warnings.push('赤字・利益ゼロ予想')
  if (payout > 100) warnings.push('配当性向100%超')
  if (row.special > 0) warnings.push('特別・記念配当を含む')
  if (row.review) warnings.push('分割・決算期変更を要確認')
  const eligible = !warnings.length && row.price > 0 && row.eps > 0
  const growthPass = (row.eps3 ?? epsYoY) >= 10 && (row.profit3 ?? profitYoY) > 0
  const rare = row.rank != null ? row.rank <= 10 && mult > 1 : mult >= 1.5
  const opportunity =
    eligible && growthPass && draw <= -25 && yld >= 2.5 && rare && row.refYield < 2 && pe < row.refPe
  const candidate = eligible && draw <= -25 && growthPass && yld >= 1.5
  const s = {
    ...row,
    history: h,
    last,
    streak,
    noCut,
    dy,
    yld,
    payout,
    pe,
    epsYoY,
    profitYoY,
    growth,
    hike,
    draw,
    mult,
    warnings,
    eligible,
    opportunity,
    candidate,
  }
  s.score = rankingScore(s, 1).total
  return s
}
function indicators(s, fit = null) {
  const financial = /銀行|保険|証券|その他金融/.test(s.sector)
  return [
    scale(s.yld, 0, 5),
    mean(scale(s.streak, 0, 10), scale(s.noCut, 0, 10)),
    mean(scale(s.growth, 0, 12), scale(s.hike, -5, 15)),
    mean(
      scale(s.eps3 ?? s.epsYoY, -10, 25),
      scale(s.profit3 ?? s.profitYoY, -10, 25),
      scale(s.epsYoY, -15, 25),
    ),
    mean(scale(s.payout, 100, 35), scale(s.fcfPayout, 100, 40)),
    mean(financial ? null : scale(s.equity, 10, 60), scale(s.roe, 0, 18)),
    mean(scale(s.pe, 30, 8), scale(change(s.pe, s.refPe), 20, -35)),
    mean(scale(s.mult, 1, 2), scale(s.rank, 50, 1)),
    scale(s.revision, -10, 5),
    scale(s.vol, 45, 15) ?? scale(s.draw, -50, 0),
    fit,
  ]
}
// A recommendation uses only the verified inputs, plus the individual portfolio fit.
export function score(s, goal, fit = null) {
  const features = indicators(s, fit)
  let sum = 0,
    available = 0
  const parts = weights[goal].map((w, i) => {
    if (features[i] == null) return null
    sum += features[i] * w
    available += w
    return Math.round(features[i] * w * 10) / 10
  })
  return { total: available ? Math.round((sum * 100) / available) : null, parts, available }
}
// Apply one scale to the whole ranking. Missing weights pull the result towards
// the midpoint, so a stock with just one good indicator cannot score 100.
export function rankingScore(stock, goal, annual = null) {
  const factors = indicators(stock)
  const fallback = annual ? indicators(annual) : []
  if (stock.dps === 0 || (stock.eps <= 0 && valid(stock.eps))) factors[4] = 0
  if (annual?.last === 0 || (valid(annual?.eps) && annual.eps <= 0)) fallback[4] = 0
  const maximum = 100 - weights[goal].at(-1)
  let available = 0,
    sum = 0
  const usedAnnual = []
  const parts = weights[goal].slice(0, -1).map((w, i) => {
    if (!w) return null
    const x = factors[i] ?? fallback[i]
    if (!valid(x)) return null
    if (!valid(factors[i])) usedAnnual.push(i)
    available += w
    sum += w * x
    return Math.round(w * x * 10) / 10
  })
  const total = available ? Math.round((100 * (sum + (maximum - available) / 2)) / maximum) : null
  return { total, parts, available, maximum, usedAnnual }
}
export function portfolio(stocks, hold) {
  const positions = stocks
    .filter((s) => hold[s.code]?.qty > 0)
    .map((s) => {
      const { qty, cost } = hold[s.code]
      return {
        ...s,
        qty,
        cost,
        value: s.price > 0 ? s.price * qty : null,
        income: s.dps == null ? null : s.dps * qty,
      }
    })
  const groups = {}
  let value = 0,
    income = 0,
    missing = 0,
    missingPrice = 0,
    gain = 0,
    costSum = 0
  for (const p of positions) {
    const g = (groups[p.sector] ??= { sector: p.sector, value: 0, income: 0, count: 0 })
    g.value += p.value ?? 0
    g.income += p.income || 0
    g.count++
    value += p.value ?? 0
    income += p.income || 0
    if (p.income == null) missing++
    if (p.value == null) missingPrice++
    if (p.cost > 0 && p.value != null) {
      gain += p.value - p.qty * p.cost
      costSum += p.qty * p.cost
    }
  }
  return {
    value,
    income,
    missing,
    missingPrice,
    count: positions.length,
    groups,
    positions,
    gain,
    costSum,
    rate: value && !missing && !missingPrice ? (income / value) * 100 : null,
  }
}
export function simulate(p, s, budget, unit, cap = 0) {
  const group = p.groups[s.sector]
  const affordable = Math.floor(budget / (unit * s.price)) * unit
  let qty = affordable
  if (cap > 0 && cap < 100) {
    // (current sector amount + added) / (portfolio + added) <= cap / 100
    const room = (key) => (cap * p[key] - 100 * (group?.[key] || 0)) / (100 - cap)
    const byValue = room('value') / s.price
    const byIncome = s.dps > 0 ? room('income') / s.dps : Infinity
    const lots = Math.floor(Math.min(byValue, byIncome) / unit + 1e-10)
    qty = Math.max(0, Math.min(affordable, lots * unit))
  }
  const cost = qty * s.price,
    inc = qty * (s.dps || 0)
  const now = (key) => (p[key] ? ((group?.[key] || 0) / p[key]) * 100 : 0)
  const after = (key, add) => (((group?.[key] || 0) + add) / (p[key] + add || 1)) * 100
  const valueShare = after('value', cost),
    incomeShare = after('income', inc)
  const sectorCount = Object.keys(p.groups).length
  const held = p.positions.some((i) => i.code === s.code)
  const ideal = 100 / Math.max(1, sectorCount + (group ? 0 : 1))
  // Use the number of companies as a proxy only for a missing dimension.
  const countNow = now('count'),
    countAfter = after('count', held ? 0 : 1)
  const nowValue = p.missingPrice ? countNow : now('value'),
    nowIncome = p.missing ? countNow : now('income')
  const futureValue = p.missingPrice ? countAfter : valueShare,
    futureIncome = p.missing ? countAfter : incomeShare
  const fit = p.count
    ? limit(
        1 -
          (0.45 * (nowValue + nowIncome)) / 100 -
          (0.6 * Math.max(0, (futureValue + futureIncome) / 2 - ideal)) / 100 -
          (group ? 0.15 : 0),
      )
    : null
  return {
    qty,
    limited: qty < affordable,
    concentrated: Math.max(nowValue, nowIncome) > 30,
    countNow,
    countAfter,
    cost,
    inc,
    held,
    fit,
    group,
    nowValue: p.missingPrice ? null : nowValue,
    nowIncome: p.missing ? null : nowIncome,
    valueShare: p.missingPrice ? null : valueShare,
    incomeShare: p.missing ? null : incomeShare,
    afterYield: p.missingPrice || p.missing ? null : ((p.income + inc) / (p.value + cost || 1)) * 100,
  }
}
export function stabilityCheck(s) {
  const checks = [
    ['非減配年数', s.noCut, (v) => v >= 3],
    ['配当性向', s.payout, (v) => v >= 0 && v <= 80],
    ['高値比', s.draw, (v) => v >= -40 && v <= 0],
  ]
  if (s.vol != null) checks.push(['年率変動率', s.vol, (v) => v >= 0 && v <= 40])
  const missing = checks.filter(([, v]) => !valid(v)).map(([k]) => k)
  const failed = checks.some(([, v, test]) => valid(v) && !test(v))
  return { status: failed ? 'fail' : missing.length ? 'unknown' : 'pass', missing }
}
export function recommend(stocks, p, options, day = tokyoDay(), unverified) {
  const { goal, budget, unit, scope, cap, max, exclude = [] } = options
  if (![0, 1, 2].includes(goal) || !valid(budget) || budget <= 0 || ![1, 100].includes(unit)) return []
  if (cap && (p.missingPrice || p.missing)) return []
  const result = []
  for (const s of stocks) {
    if (!s.eligible || unconfirmed(s) || forecastIssue(s, day) || exclude.includes(s.sector)) continue
    const sim = simulate(p, s, budget, unit, cap)
    if (!sim.qty || (scope === 'new' && sim.held) || (scope === 'held' && !sim.held)) continue
    if (!sim.held && max && p.positions.length >= max) continue
    if (cap && Math.max(sim.valueShare, sim.incomeShare) > cap + 1e-8) continue
    const check = goal === 0 ? stabilityCheck(s) : null
    if (check?.status === 'fail') continue
    if (goal === 2 && (!(s.epsYoY > 0 || s.eps3 > 0) || s.profitYoY < -15)) continue
    const detail = score(s, goal, sim.fit)
    if (detail.total < 40 || detail.available < 50) continue
    if (check?.status === 'unknown') {
      unverified?.push({ code: s.code, name: s.name, missing: check.missing })
      continue
    }
    result.push({ ...s, sim, detail })
  }
  return result.sort(
    (a, b) =>
      Number(a.sim.concentrated) - Number(b.sim.concentrated) ||
      (goal === 2 ? Number(b.opportunity) - Number(a.opportunity) : 0) ||
      b.detail.total - a.detail.total ||
      b.yld - a.yld,
  )
}
export function yieldOnCost(y, rate, years) {
  return y != null ? y * (1 + rate / 100) ** years : null
}
export function alerts(stocks, targets, day = tokyoDay()) {
  return stocks.filter(
    (s) =>
      !unconfirmed(s) &&
      !forecastIssue(s, day) &&
      ((targets[s.code] > 0 && s.yld >= targets[s.code]) || s.opportunity),
  )
}
