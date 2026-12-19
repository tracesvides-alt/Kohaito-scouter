import filings from './forecasts.json' with { type: 'json' }
import { dateOk, forecastIssue } from './dates.js'

export const riskLevels = ['低い', '比較的低い', '要注意', '警戒', '高い']
export const riskFactors = [
  ['配当性向', 25, '50%から100%まで比例。赤字・利益ゼロでの配当は満点。'],
  [
    '利益の悪化',
    20,
    'EPS・純利益の前年比のうち弱い方を使用。横ばいから40%減まで比例。赤字・利益ゼロは満点。',
  ],
  ['過去の減配', 15, '直近最大5期のうち、減配1回につき5点。直近の減配はさらに5点。'],
  ['FCF配当性向', 15, '営業CF＋投資CFに対する配当総額。50%から100%まで比例し、FCFがゼロ以下なら満点。'],
  ['自己資本比率', 10, '50%から10%まで、低いほど加点。金融業はこの項目とFCFを除外。'],
  ['EPS予想の修正', 10, '同じ決算期の前回予想から20%下方修正まで比例。上方修正は0点。'],
  [
    '株主還元方針',
    5,
    '累進配当は0点、維持・増配や配当下限は1点、DOEは2点、配当性向・総還元の基準のみなら3点。未確認は除外。',
  ],
]
export const riskFilters = {
  rated: '判定済み',
  low: '低い（0〜19点）',
  mild: '比較的低い（20〜39点）',
  watch: '要注意（40〜59点）',
  alert: '警戒（60〜79点）',
  high: '高い（80〜100点）',
  below40: '40点未満',
  above60: '60点以上',
  forecast: '減配予想（無配転落を含む）',
  actual: '直近の実績で減配',
  pending: '判定保留',
  unpaid: '無配・無配予想',
}
const bands = ['low', 'mild', 'watch', 'alert', 'high']
export const riskBand = (n) => Math.min(4, Math.floor(n / 20))
export function matchesRisk(r, key) {
  if (!key) return true
  if (!r) return false
  if (key === 'actual') return !!r.actualCut
  if (key === 'forecast') return !!r.forecastCut
  if (key === 'unpaid' || key === 'pending') return r.status === key
  if (r.score == null) return false
  if (key === 'rated') return true
  if (key === 'below40') return r.score < 40
  if (key === 'above60') return r.score >= 60
  return bands[riskBand(r.score)] === key
}
const finite = Number.isFinite
const pct = (n) => n.toFixed(1) + '%'
const scale = (n, start, end, max) => Math.round(Math.max(0, Math.min(1, (n - start) / (end - start))) * max)
const recent = (date, day) =>
  dateOk(date) && date <= day && Date.parse(day) - Date.parse(date) <= 450 * 86400000
const period = (d) => d.slice(0, 7).replace('-', '/') + '期'
const amount = (n) => finite(n) && n >= 0
const majorChange = (a, b) => a > 0 && b > 0 && (b / a >= 1.8 || b / a <= 0.55)
const metric = (points, note) => ({ points, note })
const missing = (note) => metric(null, note || '未取得')

function policyFactor(p) {
  if (p?.progressive) return metric(0, '累進配当')
  if (p?.maintain || p?.floor) return metric(1, p.maintain ? '維持・増配' : '配当下限あり')
  if (p?.doe) return metric(2, 'DOEを採用')
  if (p?.payout || p?.total) return metric(3, p.payout ? '配当性向の基準あり' : '総還元の基準あり')
  return missing('対象の方針を未確認')
}

// Never infer cuts across missing years, a fiscal month change, or a suspected split.
// A snapshot or a J-Quants series may already be adjusted, unlike raw annual filings.
function dividendSeries(s, a, current, day) {
  const native =
    current && !s.reportedHistory && s.history?.length && s.year === Number(s.forecastEnd.slice(0, 4)) - 1
  const ownAdjusted = native && ['snapshot', 'jquants'].includes(s.source)
  const reported = a && !a.checkUnits && !a.review
  const source = native ? s.history : reported ? a.history : []
  const year = native ? s.year : a?.year
  const prior = native ? year + s.forecastEnd.slice(4, 7) : a?.end?.slice(0, 7)
  const aligned =
    current &&
    prior &&
    Number(prior.slice(0, 4)) + 1 === Number(s.forecastEnd.slice(0, 4)) &&
    prior.slice(4, 7) === s.forecastEnd.slice(4, 7)
  const split = s.splits?.some(([date]) => date.slice(0, 7) > prior && date <= day)
  const changedUnits = s.splits?.some(([date]) => date > (s.dividendDate ?? s.date) && date <= day)
  const dates = native && s.dates?.length ? s.dates : null
  const blocked =
    s.review ||
    changedUnits ||
    (native &&
      (prior > day.slice(0, 7) || (dates && (dates.at(-1) > day || dates.at(-1).slice(0, 7) !== prior)))) ||
    (!ownAdjusted && (a?.checkUnits || a?.review)) ||
    (native && a && a.year === year && !ownAdjusted && amount(a.last) && a.last !== s.history.at(-1)) ||
    (native && a && a.year === year && a.end.slice(0, 7) !== prior)
  const history = []
  if (!blocked) {
    for (const v of (source ?? []).slice(-5).reverse()) {
      const expected = year - history.length + prior.slice(4)
      if (dates && dates.at(-history.length - 1)?.slice(0, 7) !== expected) break
      // Do not compare raw annual amounts across a recorded change of units.
      if (
        !ownAdjusted &&
        history.length &&
        s.splits?.some(([d]) => d.slice(0, 7) > expected && d.slice(0, 7) <= prior)
      )
        break
      if (!amount(v) || (!ownAdjusted && majorChange(v, history[0]))) break
      history.unshift(v)
    }
  }
  const comparable =
    aligned && !blocked && (!split || ownAdjusted) && (ownAdjusted || !majorChange(history.at(-1), s.dps))
  return { history, comparable, blocked: !!blocked, year }
}

// Use a prior-year figure explicitly checked in the same release, even when
// the longer series is not comparable. Never override a later forecast or withdrawal.
function publishedCut(s, day) {
  const f = filings[s.code]
  if (
    !f ||
    !amount(f.dps) ||
    !(f.priorActual > f.dps) ||
    f.period < day.slice(0, 7) ||
    !recent(f.published, day) ||
    f.priorPeriod !== String(+f.period.slice(0, 4) - 1) + f.period.slice(4) ||
    s.withdrawn ||
    s.forecastIssue ||
    ['csv', 'manual'].includes(s.source)
  )
    return null
  const published =
    s.latestForecast?.published ?? s.dividendDate ?? (s.source === 'disclosure' ? s.date : null)
  if (
    published > f.published ||
    s.forecastEnd?.slice(0, 7) > f.period ||
    (s.dps != null && s.dps !== f.dps) ||
    (s.splits ?? []).some(([d]) => d > f.published && d <= day)
  )
    return null
  return { from: f.priorActual, to: f.dps, period: f.period, published: f.published, url: f.url }
}

// Shared basis for risk warnings and per-holding dividend projections.
export function dividendEvidence(s, day) {
  const a = !s.annual?.interim && recent(s.annual?.end, day) ? s.annual : null
  const current = !!(
    dateOk(s.forecastEnd) &&
    !(s.date > day) &&
    !forecastIssue(s, day) &&
    !s.forecastIssue &&
    recent(s.dividendDate ?? s.date, day) &&
    s.forecastEnd >= day &&
    Date.parse(s.forecastEnd) - Date.parse(day) <= 550 * 86400000
  )
  const dps = current && amount(s.dps) ? s.dps : null
  return { a, current, dps, verifiedCut: publishedCut(s, day), ...dividendSeries(s, a, current, day) }
}

export function dividendRisk(s, day) {
  const { a, current, dps, verifiedCut, history: h, comparable, blocked, year } = dividendEvidence(s, day)
  const last = h.at(-1)
  const prev = h.at(-2)
  const actualCut = prev > 0 && last < prev ? { from: prev, to: last, year } : null
  const forecastCut =
    verifiedCut ??
    (comparable && last > 0 && dps != null && dps < last
      ? {
          from: last,
          to: dps,
          period: s.forecastEnd,
          published:
            s.dividendDate ?? s.latestForecast?.published ?? (s.source === 'disclosure' ? s.date : null),
          input: ['csv', 'manual'].includes(s.source),
        }
      : null)
  const loss = current && finite(s.eps) ? s.eps <= 0 : finite(a?.eps) && a.eps <= 0
  const forward = current && finite(s.eps) && dps > 0
  const actualPayout = a && !a.checkUnits && !a.review && a.last > 0 ? a.payout : null
  const payout = forward ? s.payout : actualPayout
  const basis = forward ? period(s.forecastEnd) + '予想' : a ? period(a.end) + '実績' : ''
  const estimates = current && (finite(s.epsYoY) || finite(s.profitYoY))
  const earnings = estimates ? s : a
  const growth = [earnings?.epsYoY, earnings?.profitYoY].filter(finite)
  const worst = Math.min(...growth)
  const drops = h.filter((v, i) => i > 0 && v < h[i - 1]).length
  const financial = /銀行|保険|証券|その他金融/.test(s.sector)
  const equity = recent(s.date, day) && finite(s.equity) ? s.equity : a?.equity
  const cash = s.riskCash
  const cashValid = cash && recent(cash.end, day)
  const fcf = cash ? (cashValid ? cash.payout : null) : recent(s.date, day) ? s.fcfPayout : null
  const lossBasis = current && finite(s.eps) ? period(s.forecastEnd) + '予想' : a && period(a.end) + '実績'
  const factors = [
    loss
      ? metric(25, lossBasis + '・EPSがゼロ以下')
      : finite(payout) && payout >= 0
        ? metric(scale(payout, 50, 100, 25), basis + ' ' + pct(payout))
        : missing(),
    loss
      ? metric(20, lossBasis + '・EPSがゼロ以下')
      : finite(worst)
        ? metric(
            scale(worst, 0, -40, 20),
            (estimates ? period(s.forecastEnd) + '予想' : period(a.end) + '実績') +
              ' ・ ' +
              (worst === earnings.epsYoY ? 'EPS' : '純利益') +
              ' ' +
              pct(worst),
          )
        : missing(),
    h.length >= 3
      ? metric(
          Math.min(15, 5 * drops + (actualCut ? 5 : 0)),
          year + '年までの' + h.length + '期で' + drops + '回',
        )
      : missing(blocked ? '株式分割・決算期を要確認' : '連続3期の配当が必要'),
    financial
      ? missing('金融業は対象外')
      : cashValid && cash.deficit === true
        ? metric(15, 'FCFがゼロ以下')
        : finite(fcf) && fcf > 0
          ? metric(scale(fcf, 50, 100, 15), pct(fcf))
          : missing(),
    financial
      ? missing('金融業は対象外')
      : finite(equity)
        ? metric(scale(equity, 50, 10, 10), pct(equity))
        : missing(),
    current && finite(s.revision) ? metric(scale(s.revision, 0, -20, 10), pct(s.revision)) : missing(),
    policyFactor(s.returnPolicy),
  ]
  let coverage = 0,
    sum = 0
  factors.forEach(({ points }, i) => {
    if (points != null) {
      coverage += riskFactors[i][1]
      sum += points
    }
  })
  const reasons = []
  if (blocked) reasons.push('分割・併合や決算期の確認が必要です')
  else if (h.length < 3) reasons.push('直近3期の連続した配当実績が不足しています')
  if (!blocked && dps != null && last > 0 && !comparable)
    reasons.push('予想と前期の配当を同じ条件で比較できません')
  if (s.withdrawn) reasons.push('会社予想が撤回されています')
  if (!a && !current) reasons.push('直近の年次決算または有効な予想が必要です')
  if (factors[0].points == null) reasons.push('配当性向を確認できません')
  if (factors[1].points == null) reasons.push('利益の変化を確認できません')
  if (coverage < 60) reasons.push('評価できる配点が60点分未満です')
  const unpaid = dps === 0 || (dps == null && last === 0)
  const status = forecastCut ? 'forecast' : unpaid ? 'unpaid' : reasons.length ? 'pending' : 'rated'
  const score = status === 'rated' ? Math.round((100 * sum) / coverage) : null
  const label =
    score != null
      ? riskLevels[riskBand(score)]
      : status === 'forecast'
        ? forecastCut.to === 0
          ? '無配転落予想'
          : '減配予想'
        : status === 'unpaid'
          ? dps === 0
            ? '無配予想'
            : '無配実績'
          : '判定保留'
  return { score, label, status, coverage, sum, factors, reasons, actualCut, forecastCut }
}
