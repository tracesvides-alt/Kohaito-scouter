import { dateOk } from './dates.js'

// Keep resumable jobs outside the disposable cache budget.
export function stagedEvictions(pages, protectedJobs, today) {
  const cutoff = Date.parse(today) - 35 * 86400000
  const expired = []
  const recent = []
  for (const page of pages) {
    if (!/^(jquants|zenith):/.test(page.key) || protectedJobs.has(page.job)) continue
    if (!dateOk(page.saved) || page.saved > today || Date.parse(page.saved) < cutoff) expired.push(page.key)
    else recent.push(page)
  }
  recent.sort((a, b) => b.saved.localeCompare(a.saved))
  return expired.concat(recent.slice(320).map((p) => p.key))
}

export function trimCompanies(cache, now) {
  for (const [code, entry] of cache) if (entry.until <= now) cache.delete(code)
  while (cache.size > 64) cache.delete(cache.keys().next().value)
}
