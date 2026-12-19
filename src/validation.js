import { dateOk } from './dates.js'
export const record = (v) => !!v && typeof v === 'object' && !Array.isArray(v)
const code = (c) => typeof c === 'string' && /^\d[A-Z0-9]{3,4}$/.test(c)
const numberOrNull = (v) => v == null || Number.isFinite(v)
const text = (v) => typeof v === 'string' && v.trim().length > 0
const numeric =
  'price dps eps profit prevEPS prevProfit year high refYield refPe rank revision roe equity special streak eps3 profit3 vol monthChange reportedEpsGrowth reportedProfitGrowth fcfPayout'.split(
    ' ',
  )
export function validStock(s) {
  return (
    record(s) &&
    code(s.code) &&
    text(s.name) &&
    text(s.sector) &&
    ['manual', 'csv', 'jquants', 'market-jq', 'market-zenith', 'snapshot'].includes(s.source) &&
    dateOk(s.date) &&
    (s.price > 0 || (s.source === 'manual' && s.price == null)) &&
    (s.dps == null || s.dps >= 0) &&
    numeric.every((k) => numberOrNull(s[k])) &&
    (s.riskCash == null ||
      (record(s.riskCash) &&
        dateOk(s.riskCash.end) &&
        s.riskCash.end <= s.date &&
        (s.riskCash.deficit === true
          ? s.riskCash.payout === null
          : s.riskCash.deficit === false && Number.isFinite(s.riskCash.payout) && s.riskCash.payout > 0))) &&
    (s.policy == null || typeof s.policy === 'string') &&
    (s.history == null ||
      (Array.isArray(s.history) &&
        s.history.length <= 100 &&
        s.history.every((v) => v === null || (Number.isFinite(v) && v >= 0)))) &&
    (s.dates == null || (Array.isArray(s.dates) && s.dates.every(dateOk))) &&
    ['forecastEnd', 'dividendDate', 'closeDate'].every((k) => s[k] == null || dateOk(s[k])) &&
    (s.splits == null ||
      (Array.isArray(s.splits) &&
        s.splits.every((v) => Array.isArray(v) && dateOk(v[0]) && Number.isFinite(v[1]) && v[1] > 0)))
  )
}
export const validJob = (j) =>
  record(j) &&
  text(j.id) &&
  ['zenith', 'jquants'].includes(j.provider) &&
  dateOk(j.day) &&
  typeof j.free === 'boolean'
export const validMetric = (m) => record(m) && dateOk(m.date) && Number.isFinite(m.value) && m.value >= 0
export function validCache(v, quick = false) {
  if (!validJob(v) || !dateOk(v.asOf) || (v.retained != null && !Number.isSafeInteger(v.retained)))
    return false
  if (quick)
    return (
      record(v.rows) &&
      Object.keys(v.rows).length > 0 &&
      v.count === Object.keys(v.rows).length &&
      Object.entries(v.rows).every(([c, m]) => code(c) && validMetric(m) && m.date <= v.asOf)
    )
  return (
    typeof v.on === 'boolean' &&
    Number.isSafeInteger(v.total) &&
    v.total > 0 &&
    Array.isArray(v.rows) &&
    v.rows.length > 0 &&
    v.rows.every((s) => validStock(s) && s.date <= v.asOf) &&
    new Set(v.rows.map((s) => s.code)).size === v.rows.length
  )
}
export const financialColumns = 'end,consolidated,eps,epsGrowth,profitGrowth,roe,equity,per,dps,payout'
export const validAnnual = (r) =>
  Array.isArray(r) &&
  r.length === 10 &&
  dateOk(r[0]) &&
  [0, 1].includes(r[1]) &&
  r.slice(2).every(numberOrNull) &&
  !(r[8] < 0)
export const validInputs = (r) =>
  Array.isArray(r) && r.length === 3 && r.slice(0, 2).every(numberOrNull) && [0, 1].includes(r[2])
export const validHistory = (h) =>
  record(h) &&
  Object.entries(h).every(([k, v]) => /^\d{4}-(0[1-9]|1[0-2])$/.test(k) && Number.isFinite(v) && v >= 0)
export function readBundle(data, financial = false) {
  if (
    !dateOk(data?.asOf) ||
    !record(data?.rows) ||
    (financial &&
      (!Array.isArray(data.columns) || data.columns.join() !== financialColumns || !record(data.yieldInputs)))
  )
    throw Error('決算ファイルの形式を確認できません。')
  const rows = {},
    yieldInputs = {}
  let rejected = 0
  for (const [c, r] of Object.entries(data.rows)) {
    if (!code(c) || !(financial ? validAnnual(r) : validHistory(r))) {
      rejected++
      continue
    }
    if (financial && Object.hasOwn(data.yieldInputs, c)) {
      const values = data.yieldInputs[c]
      if (!validInputs(values)) {
        rejected++
        continue
      }
      yieldInputs[c] = values
    }
    rows[c] = r
  }
  const count = Object.keys(rows).length
  if (!count || rejected > count / 9) throw Error('正常な決算データが不足しています。')
  return { asOf: data.asOf, rows, ...(financial && { yieldInputs }), rejected }
}
