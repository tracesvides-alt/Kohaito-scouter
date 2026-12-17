import { seal, unseal } from './privateSync.js'
async function backupKey(password, salt) {
  const material = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, [
    'deriveKey',
  ])
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt, hash: 'SHA-256', iterations: 600000 },
    material,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  )
}
export async function encodeBackup(settings, password) {
  const backup = { version: 1, settings }
  if (!password) return JSON.stringify(backup)
  if (password.length < 12) throw Error('暗号化用パスワードは12文字以上で入力してください。')
  const salt = crypto.getRandomValues(new Uint8Array(16))
  const data = await seal(await backupKey(password, salt), 'backup', backup)
  return JSON.stringify({ encrypted: 1, salt: [...salt], data })
}
export async function decodeBackup(text, password) {
  const file = JSON.parse(text)
  if (!file?.encrypted) return text
  if (!password) throw Error('暗号化ファイルです。パスワードを入力してファイルを選び直してください。')
  try {
    if (
      file.encrypted !== 1 ||
      !Array.isArray(file.salt) ||
      file.salt.length !== 16 ||
      !file.salt.every((b) => Number.isInteger(b) && b >= 0 && b <= 255) ||
      typeof file.data !== 'string'
    )
      throw Error()
    const key = await backupKey(password, new Uint8Array(file.salt))
    return JSON.stringify(await unseal(key, 'backup', file.data))
  } catch {
    throw Error('復号できません。パスワードとファイルを確認してください。')
  }
}
