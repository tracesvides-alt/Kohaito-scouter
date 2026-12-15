import { createHash, timingSafeEqual } from 'node:crypto'
import { get, put } from '@vercel/blob'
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
    const result = await get('kohaito/' + name + '.json', { access: 'private', useCache: false })
    if (!result) return null
    if (result.statusCode !== 200) throw Error()
    return new Response(result.stream).json()
  },
  async write(name, entry) {
    await put('kohaito/' + name + '.json', JSON.stringify(entry), {
      access: 'private',
      addRandomSuffix: false,
      allowOverwrite: true,
      contentType: 'application/json',
    })
  },
}
const matches = (saved, digest) =>
  typeof saved === 'string' && saved.length === 64 && timingSafeEqual(Buffer.from(saved), Buffer.from(digest))

// Only the verified main workflow may initialize or replace the encrypted market.
// The browser can replace the encrypted code list after proving possession of the key.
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
    const { op, data, revision } = req.body || {}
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
        const watch = authorized && (await store.read('watch'))
        return res.status(200).json({
          state: authorized ? saved.data : null,
          watch: matches(watch?.hash, hash) ? watch.data : null,
        })
      }
      if (!saved) return fail(404)
      if (!authorized) return fail(403)
      if (op === 'watch') {
        await store.write('watch', { hash, data })
        return res.status(200).json({ ok: true })
      }
      return res.status(200).json({ state: revision === saved.data.slice(0, 16) ? null : saved.data })
    } catch {
      return fail(503)
    }
  }
}
export default createHandler(blobStore)
