// Opt-in only. Keep the credential out of preferences, backups, URLs and plaintext storage.
// A non-exportable local key does not protect against someone who can run code in this origin.
function record(operation, value) {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('kohaito-private-sync', 1)
    request.onupgradeneeded = () => request.result.createObjectStore('access')
    request.onerror = () => reject(request.error)
    request.onsuccess = () => {
      const db = request.result
      const tx = db.transaction('access', operation === 'get' ? 'readonly' : 'readwrite')
      const store = tx.objectStore('access')
      const result =
        operation === 'get'
          ? store.get('auto')
          : operation === 'delete'
            ? store.delete('auto')
            : store.put(value, 'auto')
      tx.oncomplete = () => {
        db.close()
        resolve(result.result)
      }
      tx.onabort = () => {
        db.close()
        reject(tx.error)
      }
    }
  })
}
export async function saveAccess(provider, secret) {
  const key = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt'])
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const bytes = new TextEncoder()
  const data = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv, additionalData: bytes.encode(provider) },
    key,
    bytes.encode(secret),
  )
  await record('put', { provider, iv, key, data })
}
export const storedSource = async () => (await record('get'))?.provider || ''
export const deleteAccess = () => record('delete')
export async function access(provider) {
  const saved = await record('get')
  if (saved?.provider !== provider) throw Error()
  const decrypted = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: saved.iv, additionalData: new TextEncoder().encode(provider) },
    saved.key,
    saved.data,
  )
  return new TextDecoder().decode(decrypted)
}
