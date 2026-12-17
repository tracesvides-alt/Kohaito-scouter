import { empty, namespace, restore } from './store.js'

const fallback = namespace + '_previous'
const damaged = namespace + '_damaged'
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b)
export const backupText = (settings) => JSON.stringify({ version: 1, settings })
export function previousSettings() {
  const raw = localStorage.getItem(fallback)
  if (raw == null) throw Error('前回の保存内容がありません。')
  return decode(raw)
}
export async function clearPositions(base) {
  await withPreferenceLock(() => {
    if (localStorage.getItem(namespace) !== base.raw)
      throw Error('別のタブで変更されました。再読み込みしてください。')
    for (const k of [damaged, fallback, namespace]) localStorage.removeItem(k)
  })
}
function decode(raw) {
  const value = JSON.parse(raw)
  if (!value || typeof value !== 'object' || Array.isArray(value) || !Object.hasOwn(value, 'hold'))
    throw Error()
  return restore(backupText({ ...empty, ...value }))
}
export function readPreferences(store) {
  let raw
  try {
    store ??= globalThis.localStorage
    raw = store.getItem(namespace)
    return { prefs: raw === null ? empty : decode(raw), raw, blocked: false }
  } catch {
    let previous
    try {
      previous = decode(store.getItem(fallback))
    } catch {}
    return { prefs: previous ?? empty, raw, blocked: true, previous }
  }
}

// Merge only what the editor changed. Never replay its entire stale snapshot.
export function mergePreferences(base, current, fields) {
  const result = { ...current }
  const conflict = () => {
    throw Error(
      '別のタブで同じ項目が変更されました。編集内容は保存されていません。最新の値を確認してから、開き直してください。',
    )
  }
  for (const [key, value] of Object.entries(fields)) {
    if (key === 'hold' || key === 'targets') {
      const out = { ...current[key] }
      for (const code of new Set([...Object.keys(base[key]), ...Object.keys(value)])) {
        if (same(base[key][code], value[code])) continue
        if (!same(base[key][code], out[code]) && !same(value[code], out[code])) conflict()
        if (Object.hasOwn(value, code)) out[code] = value[code]
        else delete out[code]
      }
      result[key] = out
    } else if (key === 'favs') {
      const set = new Set(current.favs)
      for (const c of base.favs) if (!value.includes(c)) set.delete(c)
      for (const c of value) if (!base.favs.includes(c)) set.add(c)
      result.favs = [...set]
    } else if (!same(value, base[key])) {
      if (key !== 'seen' && !same(current[key], base[key]) && !same(value, current[key])) conflict()
      result[key] = value
    }
  }
  return result
}

export function commitPreferences(state, fields, replace = false, store = globalThis.localStorage) {
  const current = readPreferences(store)
  if (replace && current.raw !== state.raw)
    throw Error('保存内容が変更されました。最新のデータを確認して復元し直してください。')
  if (!replace && (current.blocked || state.blocked))
    throw Error('保有情報の読み込みに失敗しました。データ設定から復元してください。')
  if (!replace && current.raw === null && state.raw != null)
    throw Error('保存データが消去されました。再読み込みしてください。')
  const next = replace ? fields : mergePreferences(state.prefs, current.prefs, fields)
  const prefs = restore(backupText(next))
  if (!replace && same(prefs, current.prefs)) return current
  const raw = JSON.stringify(prefs)
  if (current.raw != null) store.setItem(current.blocked ? damaged : fallback, current.raw)
  store.setItem(namespace, raw)
  return { prefs, raw, blocked: false }
}

// Web Locks serializes the read / merge / write across tabs. Older clients
// can use an exclusive IDB transaction on a separate store as a mutex.
export function withPreferenceLock(action) {
  if (globalThis.navigator?.locks?.request) return navigator.locks.request(namespace, action)
  return new Promise((resolve, reject) => {
    const req = indexedDB.open('kohaito-edit-lock', 1)
    req.onupgradeneeded = () => req.result.createObjectStore('edit')
    req.onerror = () => reject(req.error)
    req.onsuccess = () => {
      const db = req.result
      if (!db.objectStoreNames.contains('edit')) {
        db.close()
        reject(Error('保存領域を確認できません。変更は未保存です。'))
        return
      }
      const tx = db.transaction('edit', 'readwrite')
      tx.onabort = () => {
        db.close()
        reject(tx.error)
      }
      tx.oncomplete = () => db.close()
      tx.objectStore('edit').get('lock').onsuccess = () => {
        try {
          resolve(action())
        } catch (err) {
          reject(err)
        }
      }
    }
  })
}
