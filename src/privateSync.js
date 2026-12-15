// A high-entropy provider key never crosses the sync endpoint. Use distinct
// purposes for the bearer proof and the non-exportable encryption key.
const encoder = new TextEncoder()
const digest = async (text) => new Uint8Array(await crypto.subtle.digest('SHA-256', encoder.encode(text)))
export async function credentials(secret) {
  if (!/^zenith_[!-~]{12,505}$/.test(secret)) throw Error('ZENITH CodeのAPIキーを確認してください。')
  const proof = Array.from(await digest('kohaito:proof:v1:' + secret), (b) =>
    b.toString(16).padStart(2, '0'),
  ).join('')
  const key = await crypto.subtle.importKey(
    'raw',
    await digest('kohaito:data:v1:' + secret),
    'AES-GCM',
    false,
    ['encrypt', 'decrypt'],
  )
  return { proof, key }
}

function algorithm(kind, iv) {
  return { name: 'AES-GCM', iv, additionalData: encoder.encode('kohaito:v1:' + kind) }
}

export async function seal(key, kind, data) {
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const cipher = new Uint8Array(
    await crypto.subtle.encrypt(algorithm(kind, iv), key, encoder.encode(JSON.stringify(data))),
  )
  let raw = String.fromCharCode(...iv)
  for (let n = 0; n < cipher.length; n += 16384) raw += String.fromCharCode(...cipher.subarray(n, n + 16384))
  return btoa(raw)
}
export async function unseal(key, kind, value) {
  const bytes = Uint8Array.from(atob(value), (c) => c.charCodeAt(0))
  const raw = await crypto.subtle.decrypt(algorithm(kind, bytes.slice(0, 12)), key, bytes.slice(12))
  return JSON.parse(new TextDecoder().decode(raw))
}
