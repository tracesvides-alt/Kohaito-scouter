import { setTimeout as sleep } from 'node:timers/promises'
import { quotaError } from '../src/schedule.js'

export function zenithClient(secret, fetcher = fetch, wait = sleep) {
  const start = Date.now()
  let next = 0
  async function call(path) {
    if (Date.now() - start > 160 * 60 * 1000) throw Error('timeout')
    if (next > Date.now()) await wait(next - Date.now())
    next = Date.now() + 6200
    const response = await fetcher('https://api.zenithcode.net/stable/' + path, {
      headers: { 'x-api-key': secret },
      redirect: 'error',
      signal: AbortSignal.timeout(45000),
    })
    if (response.status === 429) throw Error('rate')
    if (!response.ok) throw Error('provider')
    return response
  }
  return {
    floor: 100,
    async start() {
      const response = await call('usage')
      const data = await response.json()
      const left = data?.tokens?.remaining
      if (!Number.isSafeInteger(left) || left < 0) throw Error('usage')
      // Usage is recorded after the response.
      this.remaining = Math.max(0, left - 1)
    },
    async request(path, cost) {
      if (!Number.isSafeInteger(this.remaining) || this.remaining < this.floor + cost) throw quotaError()
      const response = await call(path)
      const remaining = response.headers.get('X-Monthly-Quota-Remaining')
      this.remaining -= cost
      if (remaining !== null && /^\d+$/.test(remaining))
        this.remaining = Math.min(this.remaining, Number(remaining))
      const rows = await response.json()
      if (!Array.isArray(rows)) throw Error('provider')
      const next = Number(response.headers.get('X-Next-Offset'))
      const more = response.headers.get('X-Truncated') === 'true' || next > 0
      return { rows, more, next }
    },
  }
}
