import policies from './dividendPolicies.json' with { type: 'json' }
import { directory } from './directory.js'
import { dateOk } from './dates.js'

export const policyFilters = {
  verified: '要約あり（未定の記載を含む）',
  doe: 'DOEを採用',
  progressive: '累進配当を明記',
  both: 'DOEと累進配当の両方',
  maintain: '維持・増配（累進配当を含む）',
  floor: '配当下限を設定',
  payout: '配当性向の目標・基準',
  total: '総還元の目標・基準',
}

export function publishedPolicy(code) {
  const p = policies[code]
  return p && directory.get(code)?.name === p.issuer ? p : null
}

// Use the issuer's period when specified. Require another review after a year.
export function currentPolicy(code, day) {
  const p = publishedPolicy(code)
  if (!p || !dateOk(day) || p.checked > day || (p.through && day > p.through)) return null
  return Date.parse(day) - Date.parse(p.checked) <= 365 * 86400000 ? p : null
}

export function matchesPolicy(p, key) {
  if (!key) return true
  if (!p || !Object.hasOwn(policyFilters, key)) return false
  if (key === 'verified') return true
  if (key === 'both') return !!(p.doe && p.progressive)
  if (key === 'maintain') return !!(p.progressive || p.maintain)
  return !!p[key]
}

export function policyBadge(p) {
  if (!p) return ''
  return (
    [p.doe && 'DOE', p.progressive ? '累進配当' : p.maintain && '維持・増配', p.floor && '下限あり']
      .filter(Boolean)
      .join(' · ') || (p.payout ? '配当性向の基準あり' : p.total ? '総還元の基準あり' : '方針要約あり')
  )
}
