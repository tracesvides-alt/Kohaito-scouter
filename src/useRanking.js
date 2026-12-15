import { useState, useEffect, useMemo } from 'react'
import { rankingRows } from './ranking.js'

async function readFile(path, check) {
  const response = await fetch(path, { signal: AbortSignal.timeout(18000) })
  if (!response.ok) throw Error()
  const data = await response.json()
  if (!data.rows || !Object.keys(data.rows).length || (check && data.columns?.join() !== check)) throw Error()
  return data
}
export function useRanking(stocks, metrics) {
  const [goal, choose] = useState(1)
  const [bundle, set] = useState({})
  const [attempt, retry] = useState(0)
  useEffect(() => {
    let active = true
    Promise.allSettled([
      readFile('/fundamentals.json', 'end,consolidated,eps,epsGrowth,profitGrowth,roe,equity,per,dps,payout'),
      readFile('/annual-history.json'),
    ]).then(([f, h]) => {
      if (active)
        set((old) => ({
          financials: f.value ?? old.financials,
          history: h.value ?? old.history,
          incomplete: !f.value || !h.value,
          done: true,
        }))
    })
    return () => {
      active = false
    }
  }, [attempt])
  const result = useMemo(
    () => rankingRows(stocks, { ...bundle, metrics }, goal),
    [stocks, bundle, metrics, goal],
  )
  return {
    ...result,
    goal,
    choose,
    date: bundle.financials?.asOf,
    loading: !bundle.done,
    incomplete: bundle.incomplete,
    reload: () => {
      set((old) => ({ ...old, done: false }))
      retry((n) => n + 1)
    },
  }
}
