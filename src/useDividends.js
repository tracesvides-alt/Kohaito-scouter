import { useEffect, useRef, useState } from 'react'
import { annualEligible, holdingDividend, tokyoDay, validActual } from './dividends.js'
import { applyQuote } from './forecast.js'
import { useForecastSync } from './useForecastSync.js'

import { record } from './validation.js'
import { dateOk } from './dates.js'
const cacheKey = 'kohaito_annual_v1'
function readCache() {
  try {
    const data = JSON.parse(localStorage.getItem(cacheKey))
    if (!record(data)) return {}
    return Object.fromEntries(
      Object.entries(data).filter(
        ([, v]) => record(v) && dateOk(v.day) && (!v.actual || validActual(v.actual, v.day)),
      ),
    )
  } catch {
    return {}
  }
}
export function useTokyoDay() {
  const [day, today] = useState(tokyoDay)
  useEffect(() => {
    const onFocus = () => today(tokyoDay())
    window.addEventListener('focus', onFocus)
    document.addEventListener('visibilitychange', onFocus)
    const timer = setInterval(onFocus, 60000)
    return () => {
      window.removeEventListener('focus', onFocus)
      document.removeEventListener('visibilitychange', onFocus)
      clearInterval(timer)
    }
  }, [])
  return day
}
export function useDividends(all, hold, ready, day) {
  const [bundle, setBundle] = useState(null)
  const [live, setLive] = useState(readCache)
  const [status, setStatus] = useState('')
  const [running, start] = useState(false)
  const [request, force] = useState(0)
  const consumed = useRef(0)
  const sync = useForecastSync(all, hold, ready, day)
  useEffect(() => {
    let done = false
    fetch('/annual-dividends.json', { signal: AbortSignal.timeout(10000) })
      .then((res) => res.json())
      .then((data) => {
        if (!done) setBundle(record(data?.rows) && dateOk(data.asOf) ? data : { rows: {} })
      })
      .catch(() => {
        if (!done) setBundle({ rows: {} })
      })
    return () => {
      done = true
    }
  }, [])
  function resolve(s) {
    const row = bundle?.rows[s.code],
      refreshed = live[s.code]?.actual
    const latest =
      validActual(refreshed, day) && (!validActual(row, day) || refreshed[0] >= row[0]) ? refreshed : row
    return applyQuote(holdingDividend(s, hold[s.code]?.entry, latest, day), sync.quotes[s.code], day)
  }
  const positions = Object.keys(hold)
    .map((c) => all.get(c))
    .filter(Boolean)
    .map(resolve)
  const queue = positions
    .filter((s) => s.dps == null && annualEligible(s))
    .map((s) => s.code)
    .sort()
    .join(',')
  useEffect(() => {
    if (!ready || !bundle || !queue) {
      setStatus('')
      start(false)
      return
    }
    const abort = new AbortController()
    const manual = request !== consumed.current
    consumed.current = request
    const codes = queue.split(',')
    async function run() {
      const cache = readCache()
      let errors = 0,
        changed = 0,
        checked = 0
      start(true)
      for (const code of codes) {
        if (abort.signal.aborted) return
        if (cache[code]?.day === day && !manual) continue
        if (checked) await new Promise((r) => setTimeout(r, 2100))
        if (abort.signal.aborted) return
        checked++
        setStatus(code + ' の配当実績を確認中…')
        try {
          const response = await fetch('/api/dividend?code=' + code, {
            signal: AbortSignal.any([abort.signal, AbortSignal.timeout(18000)]),
          })
          if (response.status === 429) {
            errors++
            break
          }
          if (!response.ok) throw Error()
          const { actual, code: resultCode } = await response.json()
          if (resultCode !== code || (actual != null && !validActual(actual, day))) throw Error()
          if (abort.signal.aborted) return
          const before = cache[code]?.actual
          cache[code] = {
            actual: actual && (!before || actual[0] >= before[0]) ? actual : (before ?? null),
            day,
          }
          if (actual) changed++
          setLive({ ...cache })
          try {
            localStorage.setItem(cacheKey, JSON.stringify(cache))
          } catch {}
        } catch {
          if (abort.signal.aborted) return
          errors++
        }
      }
      if (abort.signal.aborted) return
      start(false)
      setStatus(
        errors
          ? '一部の配当実績を更新できませんでした。保存済みの実績があれば表示します。'
          : manual
            ? '配当実績を確認しました（取得 ' + changed + '件）。'
            : '',
      )
    }
    run()
    return () => abort.abort()
  }, [ready, bundle, queue, day, request])
  return {
    sync,
    positions,
    resolve,
    running,
    status,
    canCheck: !!queue,
    refresh: () => force((n) => n + 1),
    asOf: bundle?.asOf,
    loaded: !!bundle,
  }
}
