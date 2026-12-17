const jst = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Tokyo' })
export const tokyoDay = () => jst.format(new Date())
export const dateOk = (s) =>
  typeof s === 'string' &&
  /^\d{4}-\d{2}-\d{2}$/.test(s) &&
  Number.isFinite(Date.parse(s)) &&
  new Date(s).toISOString().slice(0, 10) === s

// Date-only fields are inclusive. A quote from a later day cannot revive an expired filing.
export const unconfirmed = (s) => s.source === 'csv' && !s.forecastEnd
export function forecastIssue(s, today) {
  const end = s.forecastEnd
  if (
    end == null &&
    (s.dps > 0 || s.eps != null || s.profit != null) &&
    ['market-jq', 'market-zenith', 'jquants', 'disclosure', 'market-close'].includes(s.source)
  )
    return '予想対象期が未確認です'
  if (end != null && (!dateOk(end) || end < today || end < s.date)) return '予想対象期が終了または不明です'
  if (s.dividendDate && (!dateOk(s.dividendDate) || s.dividendDate > today)) return '開示日を確認できません'
  if (s.withdrawn) return '会社予想が撤回されています'
  return null
}
