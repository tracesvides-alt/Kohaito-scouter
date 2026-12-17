import { useEffect, useRef, useState } from 'react'
import { annualEligible } from './dividends.js'
import { sources, mergeQuote, queryData } from './forecast.js'
import { access, storedSource, deleteAccess, saveAccess } from './localAccess.js'

import { dateOk } from './dates.js'
import { record } from './validation.js'
const cacheKey = 'kohaito_forecasts_v1'
function readQuotes() {
  try {
    const data = JSON.parse(localStorage.getItem(cacheKey))
    if (!record(data)) return {}
    return Object.fromEntries(
      Object.entries(data).filter(
        ([, q]) =>
          record(q) &&
          ((dateOk(q.checked) && Object.hasOwn(sources, q.via)) ||
            (!q.forecast && !!q.close && Object.hasOwn(sources, q.close.provider))) &&
          (!q.forecast ||
            (record(q.forecast) &&
              typeof q.forecast.provider === 'string' &&
              dateOk(q.forecast.period) &&
              dateOk(q.forecast.published))) &&
          (!q.close || (record(q.close) && dateOk(q.close.date) && Number.isFinite(q.close.price))),
      ),
    )
  } catch {
    return {}
  }
}
function waitFor(ms, signal) {
  return new Promise((resolve, reject) => {
    function cancel() {
      clearTimeout(timer)
      reject(signal.reason)
    }
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', cancel)
      resolve()
    }, ms)
    signal.addEventListener('abort', cancel, { once: true })
  })
}
// Count J-Quants quotes and statements separately. Stop on a provider's own 429.
async function throttle(history, provider, signal, onWait) {
  const cost = provider === 'jquants' ? 2 : 1
  const limit = sources[provider].perMinute
  while (true) {
    signal.throwIfAborted()
    const now = Date.now()
    while (history.length && history[0] <= now - 61000) history.shift()
    if (history.length + cost <= limit) {
      for (let i = 0; i < cost; i++) history.push(now)
      return
    }
    const ms = history[0] + 61000 - now
    onWait(Math.ceil(ms / 1000))
    await waitFor(Math.min(ms, 1000), signal)
  }
}
export function useForecastSync(all, hold, ready, day) {
  const codes = Object.keys(hold)
    .filter((c) => annualEligible(all.get(c)))
    .sort()
  const [quotes, setQuotes] = useState(readQuotes)
  const [auto, setAuto] = useState(null)
  const [progress, setProgress] = useState('')
  const [summary, setSummary] = useState('')
  const [results, setResults] = useState([])
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [activeProvider, setActiveProvider] = useState('')
  const task = useRef(null)
  const attempts = useRef(new Set())
  const limits = useRef({ zenith: [], jquants: [] })
  const stop = () => task.current?.abort()
  useEffect(() => {
    storedSource()
      .then((s) => setAuto(Object.hasOwn(sources, s) ? s : ''))
      .catch(() => setAuto(''))
    return stop
  }, [])
  async function forget() {
    if (task.current) return
    try {
      await deleteAccess()
      setAuto('')
      setError('')
      setSummary('自動更新を停止し、保存したキーを削除しました。')
    } catch {
      setError('保存したキーを削除できませんでした。ブラウザの保存設定を確認してください。')
    }
  }

  async function run({ provider, secret = '', remember = false, target = '', automatic = false }) {
    if (task.current || !Object.hasOwn(sources, provider)) return
    const queue = codes.filter(
      (c) =>
        (!target || c === target) &&
        (!automatic ||
          (!attempts.current.has(provider + day + c) &&
            (quotes[c]?.checked !== day || quotes[c]?.via !== provider))),
    )
    if (!queue.length) return
    const ctrl = new AbortController()
    const signal = ctrl.signal
    task.current = ctrl
    for (const c of queue) attempts.current.add(provider + day + c)
    setActiveProvider(provider)
    setBusy(true)
    setResults([])
    setError('')
    setSummary('')
    setProgress('接続中…')
    let finished = 0,
      found = 0,
      failed = 0,
      prices = 0,
      storageError = false
    const cache = { ...quotes }
    const rows = []
    function commit(code, data) {
      cache[code] = mergeQuote(cache[code], data)
      if (!data.pricesOnly) {
        cache[code].checked = day
        cache[code].via = provider
      }
      setQuotes({ ...cache })
      try {
        localStorage.setItem(cacheKey, JSON.stringify(cache))
      } catch {
        storageError = true
      }
    }
    async function fetchRows(batch, label, priceOnly = false) {
      await throttle(limits.current[provider], provider, signal, (seconds) =>
        setProgress('回数制限に合わせて ' + seconds + '秒待機中…'),
      )
      signal.throwIfAborted()
      setProgress(label)
      const value = await queryData(provider, secret, batch, day, signal, priceOnly)
      signal.throwIfAborted()
      return value
    }
    try {
      if (!secret) {
        try {
          secret = await access(provider)
        } catch {
          setError('保存したキーを読み込めません。自動更新を停止し、再設定してください。')
          return
        }
      }
      for (const code of queue) {
        const title = all.get(code).name
        let note = ''
        try {
          const data = await fetchRows([code], finished + 1 + ' / ' + queue.length + '　' + title)
          commit(code, data)
          if (data.close) prices++
          if (data.forecast?.dps != null) found++
          note =
            data.note ||
            (data.forecast?.dps != null
              ? data.forecast.dps + '円/株'
              : data.forecast
                ? '年間予想未定'
                : '年間予想なし')
          if (data.forecast && cache[code].forecast !== data.forecast) note = '新しい開示を優先'
        } catch (e) {
          if (signal.aborted || [401, 403, 429].includes(e.status)) throw e
          failed++
          note = [404, 422].includes(e.status) ? '対象データなし' : '取得失敗'
        }
        rows.push({ code, title, note })
        setResults([...rows])
        finished++
        if (remember && finished > failed) {
          remember = false
          try {
            await saveAccess(provider, secret)
            setAuto(provider)
          } catch {
            setError('キーを保存できません。今回は手動で取得します。')
          }
        }
      }
      if (provider === 'zenith' && finished > failed) {
        for (let i = 0; i < queue.length; i += 50) {
          const batch = queue.slice(i, i + 50)
          const closes = await fetchRows(batch, '保有株の終値を確認中…', true)
          for (const [code, close] of Object.entries(closes)) {
            commit(code, { close, pricesOnly: true })
            prices++
          }
        }
      }
    } catch (e) {
      if (signal.aborted) setError('更新を中止しました。取得済みのデータは保持します。')
      else
        setError(
          [401, 403, 429].includes(e.status)
            ? e.message
            : '通信できませんでした。取得済みのデータは保持します。',
        )
    } finally {
      secret = ''
      if (storageError) setError('取得結果を保存できません。ブラウザの空き容量をご確認ください。')
      if (finished)
        setSummary(
          '予想 ' + found + '件 ・ 終値 ' + prices + '件を取得' + (failed ? ' ・ 失敗 ' + failed + '件' : ''),
        )
      else setSummary('')
      setProgress('')
      task.current = null
      setActiveProvider('')
      setBusy(false)
    }
  }
  const members = codes.join(',')
  useEffect(() => {
    if (ready && auto && !busy && members) run({ provider: auto, automatic: true })
  }, [ready, auto, busy, day, members])
  const last = codes
    .map((c) => quotes[c]?.checked)
    .filter(Boolean)
    .sort()
    .at(-1)
  return {
    codes,
    quotes,
    auto,
    activeProvider,
    run,
    stop,
    forget,
    progress,
    busy,
    summary,
    error,
    results,
    last,
  }
}
