import { useState, useEffect } from 'react'
import { readPreferences, commitPreferences, withPreferenceLock } from './preferences.js'
import { namespace } from './store.js'

export function usePreferences() {
  const [state, set] = useState(readPreferences)
  const [saveError, show] = useState('')
  useEffect(() => {
    function refresh(e) {
      if (e.key && e.key !== namespace) return
      const fresh = readPreferences()
      set((old) => (old.raw === fresh.raw && old.blocked === fresh.blocked ? old : fresh))
    }
    window.addEventListener('storage', refresh)
    window.addEventListener('pageshow', refresh)
    window.addEventListener('focus', refresh)
    return () => {
      window.removeEventListener('storage', refresh)
      window.removeEventListener('pageshow', refresh)
      window.removeEventListener('focus', refresh)
    }
  }, [])
  async function update(fields, base = state, replace = false) {
    try {
      await withPreferenceLock(() => {
        const result = commitPreferences(base, fields, replace)
        set(result)
      })
      if (!Object.hasOwn(fields, 'seen')) show('')
      return true
    } catch (e) {
      set(readPreferences())
      show(
        e?.name === 'Error'
          ? e.message
          : '端末に保存できません。変更は未保存です。空き容量や保存設定を確認し、もう一度お試しください。',
      )
      return false
    }
  }
  return {
    state,
    update,
    replace: (fields) => update(fields, state, true),
    saveError,
    clearSaveError: () => show(''),
  }
}
