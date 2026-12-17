import { createHmac, randomBytes } from 'node:crypto'

// A backstop per warm function. No credentials, raw addresses or symbol lists in logs.
// The edge is a separate boundary; counters are not a project-wide billing limit.
const salt = randomBytes(32)
const limits = {
  company: [60, 10, 8000, 0],
  dividend: [60, 10, 8000, 0],
  market: [100, 8, 20000, 8192],
  sync: [60, 8, 4000, 65536],
  worker: [30, 3, 1000, 4100000],
}
export function guard(route, handler, now = Date.now) {
  const [rate, parallel, daily, maxBody] = limits[route]
  const buckets = new Map()
  let day = -1,
    total = 0,
    running = 0
  return async (req, res) => {
    const fail = (status, retry) => {
      res.setHeader('Cache-Control', 'private, no-store')
      if (retry) res.setHeader('Retry-After', String(retry))
      return res
        .status(status)
        .json({
          ok: false,
          message:
            status === 413
              ? '送信データが大きすぎます。'
              : '取得を一時停止しています。時間をおいて再度お試しください。',
        })
    }
    const t = now(),
      today = Math.floor((t + 9 * 3600000) / 86400000)
    if (day !== today) {
      day = today
      total = 0
      buckets.clear()
    }
    if (process.env.MARKET_API_PAUSED === 'true' && route !== 'worker') return fail(503, 300)
    if (total >= daily || running >= parallel) return fail(429, 60)
    const ip = req.headers?.['x-vercel-forwarded-for'] ?? req.socket?.remoteAddress ?? 'local'
    const id = createHmac('sha256', salt).update(String(ip).slice(0, 96)).digest('hex')
    const previous = buckets.get(id)
    const bucket = previous && t - previous.start < 60000 ? previous : { start: t, count: 0 }
    if (bucket.count >= rate) return fail(429, Math.max(1, Math.ceil((bucket.start + 60000 - t) / 1000)))
    if (!previous && buckets.size >= 2048) buckets.delete(buckets.keys().next().value)
    bucket.count++
    buckets.set(id, bucket)
    total++
    if (total === Math.floor(0.8 * daily)) console.warn('Daily request threshold reached', route)
    if (
      Number(req.headers?.['content-length']) > maxBody ||
      (maxBody && req.body && Buffer.byteLength(JSON.stringify(req.body)) > maxBody)
    )
      return fail(413)
    running++
    try {
      return await handler(req, res)
    } finally {
      running--
    }
  }
}
export async function jsonWithin(response, bytes) {
  const reader = response.body?.getReader()
  if (!reader) throw Error('empty')
  let count = 0
  const chunks = []
  try {
    if (Number(response.headers.get('content-length')) > bytes) throw Error('size')
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      count += value.byteLength
      if (count > bytes) throw Error('size')
      chunks.push(value)
    }
    return { value: JSON.parse(Buffer.concat(chunks).toString('utf8')), bytes: count }
  } catch (error) {
    await reader.cancel().catch(() => {})
    throw error
  } finally {
    reader.releaseLock()
  }
}
