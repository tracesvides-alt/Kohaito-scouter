import { guard, jsonWithin } from '../lib/resources.js'
import { createHash, timingSafeEqual, randomUUID } from 'node:crypto'
import { get, put, BlobPreconditionFailedError } from '@vercel/blob'
import { createRemoteJWKSet, jwtVerify } from 'jose'

const issuer = 'https://token.actions.githubusercontent.com'
const audience = 'https://kohaito-scouter.vercel.app/api/sync'
const keys = createRemoteJWKSet(new URL(issuer + '/.well-known/jwks'))
const repo = 'tracesvides-alt/Kohaito-scouter'
export function trustedRun(claims, op) {
  return (
    claims.repository === repo &&
    claims.repository_id === '1496405338' &&
    claims.ref === 'refs/heads/main' &&
    claims.workflow_ref === repo + '/.github/workflows/market.yml@refs/heads/main' &&
    (op === 'probe'
      ? claims.event_name === 'push'
      : ['schedule', 'workflow_dispatch'].includes(claims.event_name))
  )
}
async function verify(token, op) {
  const { payload } = await jwtVerify(token, keys, {
    issuer,
    audience,
    algorithms: ['RS256'],
    maxTokenAge: '6m',
    requiredClaims: ['exp', 'iat'],
  })
  return trustedRun(payload, op)
}

const blobStore = {
  async read(name) {
    const result = await get('kohaito/' + name + '.json', {
      access: 'private',
      useCache: false,
      abortSignal: AbortSignal.timeout(12000),
    })
    if (!result) return null
    if (result.statusCode !== 200) throw Error()
    const { value } = await jsonWithin(new Response(result.stream), 4100000)
    return { ...value, etag: result.blob.etag }
  },
  async write(name, entry, condition) {
    await put('kohaito/' + name + '.json', JSON.stringify(entry), {
      access: 'private',
      addRandomSuffix: false,
      abortSignal: AbortSignal.timeout(12000),
      allowOverwrite: condition === undefined || !!condition,
      ...(condition && { ifMatch: condition }),
      contentType: 'application/json',
    })
  },
}
const matches = (saved, digest) =>
  typeof saved === 'string' && saved.length === 64 && timingSafeEqual(Buffer.from(saved), Buffer.from(digest))

// Only the verified main workflow may initialize or replace the encrypted market.
// Store one encrypted watch list per device. The worker alone joins the lists.
export function createHandler(store, auth = verify) {
  return async function sync(req, res) {
    res.setHeader('Cache-Control', 'private, no-store')
    const fail = (code) => res.status(code).json({ ok: false })
    if (req.method !== 'POST') return fail(405)
    if (!/^application\/json(?:;|$)/i.test(req.headers['content-type'] || '')) return fail(415)
    if (req.headers.origin && req.headers.origin !== 'https://' + req.headers.host) return fail(403)
    const proof = req.headers['x-sync-proof']
    if (typeof proof !== 'string' || !/^[0-9a-f]{64}$/.test(proof)) return fail(401)
    const hash = createHash('sha256').update(proof).digest('hex')
    const { op, data, revision, device, watchRevision, remove, legacy } = req.body || {}
    const identity =
      typeof device === 'string' && /^[a-f0-9-]{36}$/.test(device)
        ? createHash('sha256').update(device).digest('hex')
        : null
    if (!['publish', 'load', 'read', 'watch', 'probe'].includes(op)) return fail(400)
    const worker = op === 'publish' || op === 'load' || op === 'probe'
    if (worker) {
      const token = req.headers.authorization?.match(/^Bearer (\S+)$/)?.[1]
      if (!token || !(await auth(token, op).catch(() => false))) return fail(403)
    }
    if (op === 'publish' || op === 'watch') {
      if (
        typeof data !== 'string' ||
        data.length < 40 ||
        data.length > (worker ? 4000000 : 48000) ||
        data.length % 4 ||
        !/^[a-zA-Z0-9+/]+={0,2}$/.test(data)
      )
        return fail(400)
    }
    try {
      if (op === 'probe') {
        // A push may check OIDC and Blob connectivity, never access investor data.
        await store.read('health')
        return res.status(200).json({ ok: true })
      }
      if (op === 'publish') {
        await store.write('state', { hash, data })
        return res.status(200).json({ ok: true })
      }
      const saved = await store.read('state')
      const authorized = matches(saved?.hash, hash)
      if (op === 'load') {
        const stored = authorized && (await store.read('watch'))
        const watch = matches(stored?.hash, hash) ? stored : null
        return res
          .status(200)
          .json({
            state: authorized ? saved.data : null,
            watch: watch?.data ?? null,
            watches: Object.values(watch?.devices ?? {}).map((item) => item.data),
          })
      }
      if (!saved) return fail(404)
      if (!authorized) return fail(403)
      if (op === 'watch' && !identity) return fail(409)
      const prior = identity ? await store.read('watch') : null
      const watch = matches(prior?.hash, hash) ? prior : null
      const devices = { ...watch?.devices }
      const current = devices[identity]?.revision ?? null
      if (op === 'watch') {
        if (watchRevision !== current) return fail(409)
        if (!remove && !current && Object.keys(devices).length >= 16) return fail(409)
        if (remove === true) delete devices[identity]
        else devices[identity] = { data, revision: randomUUID() }
        const keep = watch?.data && legacy !== watch.data.slice(0, 16)
        await store.write('watch', { hash, devices, ...(keep && { data: watch.data }) }, prior?.etag ?? null)
        return res.status(200).json({ ok: true, watchRevision: devices[identity]?.revision ?? null })
      }
      return res
        .status(200)
        .json({
          state: revision === saved.data.slice(0, 16) ? null : saved.data,
          watchRevision: current,
          ...(watch?.data && { legacy: watch.data }),
        })
    } catch (e) {
      if (e instanceof BlobPreconditionFailedError || /already exists/i.test(e.message ?? ''))
        return fail(409)
      return fail(503)
    }
  }
}
const endpoint = createHandler(blobStore)
const web = guard('sync', endpoint)
const worker = guard('worker', endpoint)
export default function handle(req, res) {
  const job = ['publish', 'load', 'probe'].includes(req.body?.op)
  return (job ? worker : web)(req, res)
}
