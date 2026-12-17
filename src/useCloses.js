import { useState, useEffect } from 'react'
import { checkedCloses, closeDay, closeFile, readCloses } from './closePrices.js'

export const storageKey = 'kohaito_close_' + closeDay
function previous() {
  try {
    return checkedCloses(JSON.parse(localStorage.getItem(storageKey)))
  } catch {
    return null
  }
}

export function useCloses() {
  const [data, set] = useState(previous)
  const [status, message] = useState('')
  const [busy, loading] = useState(false)
  useEffect(() => {
    let active
    async function apply() {
      if (!location.hash.startsWith('#close=')) return
      const token = location.hash.slice(7)
      history.replaceState(history.state, '', location.pathname + location.search + '#home')
      active?.abort()
      const job = (active = new AbortController())
      loading(true)
      message('')
      try {
        const response = await fetch(closeFile, {
          signal: AbortSignal.any([job.signal, AbortSignal.timeout(20000)]),
        })
        if (!response.ok) throw Error()
        const data = await readCloses(token, await response.text())
        if (job.signal.aborted) return
        set(data)
        try {
          localStorage.setItem(storageKey, JSON.stringify(data))
        } catch {
          message('終値を端末に保存できないため、この画面でのみ反映します。')
        }
      } catch {
        if (!job.signal.aborted) message('終値を読み込めませんでした。専用リンクをもう一度開いてください。')
      } finally {
        if (!job.signal.aborted) loading(false)
      }
    }
    apply()
    window.addEventListener('hashchange', apply)
    return () => {
      active?.abort()
      window.removeEventListener('hashchange', apply)
    }
  }, [])
  function clear() {
    try {
      localStorage.removeItem(storageKey)
      message('')
    } catch {
      message('端末の保存データを削除できませんでした。')
    }
    set(null)
  }
  return { data, status, busy, clear }
}
