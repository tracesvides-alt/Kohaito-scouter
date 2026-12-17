import { useState, useEffect, useMemo } from 'react'
import { rankingRows } from './ranking.js'

import { readBundle } from './validation.js'
async function readFile(path, financial) {
  const response = await fetch(path, { signal: AbortSignal.timeout(18000) })
  if (!response.ok) throw Error()
  return readBundle(await response.json(), financial)
}
export function useRanking(stocks, metrics, day) {
  const [goal, choose] = useState(1)
  const [bundle, set] = useState({})
  const [attempt, retry] = useState(0)
  useEffect(() => {
    let active = true
    Promise.allSettled([readFile('/fundamentals.json', true), readFile('/annual-history.json')]).then(
      ([f, h]) => {
        if (active)
          set((old) => ({
            financials: f.value ?? old.financials,
            history: h.value ?? old.history,
            incomplete: !f.value || !h.value || !!f.value.rejected || !!h.value.rejected,
            done: true,
          }))
      },
    )
    return () => {
      active = false
    }
  }, [attempt])
  const result = useMemo(
    () => rankingRows(stocks, { ...bundle, metrics, day }, goal),
    [stocks, bundle, metrics, goal, day],
  )
  return {
    ...result,
    goal,
    choose,
    financials: bundle.financials,
    date: bundle.financials?.asOf,
    loading: !bundle.done,
    incomplete: bundle.incomplete,
    reload: () => {
      set((old) => ({ ...old, done: false }))
      retry((n) => n + 1)
    },
  }
}
