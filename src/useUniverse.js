import { useState, useEffect, useRef } from 'react'
import { tokyoDay } from './dividends.js'
import { reserve } from './schedule.js'
import { access } from './localAccess.js'
import { domestic, japanMarket, zenithMarket, zenithYields } from './universe.js'

// The live ranking is a single atomic record. Staged pages never replace it on failure.
export function openCache() {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open('kohaito-all-stocks', 1)
    open.onupgradeneeded = () => open.result.createObjectStore('data')
    open.onerror = () => reject(Error('端末の保存領域を開けません。'))
    open.onsuccess = () => {
      const db = open.result
      function entry(id, value) {
        return new Promise((yes, no) => {
          const t = db.transaction('data', value === undefined ? 'readonly' : 'readwrite')
          const store = t.objectStore('data')
          const request = value === undefined ? store.get(id) : store.put(value, id)
          t.oncomplete = () => yes(request.result)
          t.onabort = () => no(Error('端末に保存できません。空き容量を確認してください。'))
        })
      }
      resolve({ entry, close: () => db.close() })
    }
  })
}
const sleep = (time, signal) =>
  new Promise((resolve, reject) => {
    const cancel = () => {
      clearTimeout(id)
      reject(signal.reason)
    }
    const id = setTimeout(() => {
      signal.removeEventListener('abort', cancel)
      resolve()
    }, time)
    signal.addEventListener('abort', cancel, { once: true })
  })
async function download(provider, key, params, signal) {
  const zen = provider === 'zenith'
  const opts = {
    signal: AbortSignal.any([signal, AbortSignal.timeout(50000)]),
    cache: 'no-store',
    redirect: 'error',
    credentials: 'omit',
    referrerPolicy: 'no-referrer',
  }
  const response = zen
    ? await fetch('https://api.zenithcode.net/stable/' + params, { ...opts, headers: { 'x-api-key': key } })
    : await fetch('/api/market', {
        ...opts,
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ key, ...params }),
      })
  if ([401, 403].includes(response.status))
    throw Error('認証できません。キー・契約プランと対象期間をご確認ください。')
  if (response.status === 429) throw Error('APIの上限に達しました。利用枠の回復後に再開できます。')
  if (!response.ok) throw Error('取得先から応答がありません。時間をおいて再開してください。')
  const data = await response.json()
  if (zen && params === 'usage') {
    const remaining = data?.tokens?.remaining
    if (!Number.isSafeInteger(remaining) || remaining < 0) throw Error('月間の利用枠を確認できません。')
    return Math.max(0, remaining - 1)
  }
  if (!Array.isArray(data)) throw Error('データ形式を確認できません。')
  if (!zen) return data
  const next = Number(response.headers.get('X-Next-Offset'))
  const header = response.headers.get('X-Monthly-Quota-Remaining')
  return {
    remaining: header !== null && /^\d+$/.test(header) ? Number(header) : null,
    rows: data,
    more: response.headers.get('X-Truncated') === 'true' || next > 0,
    next,
  }
}
export function useUniverse() {
  const [metrics, setMetrics] = useState(null)
  const [yieldJob, setYieldJob] = useState(null)
  const [saved, setSaved] = useState(null)
  const [pending, setPending] = useState(null)
  const [started, enable] = useState(false)
  const [busy, setBusy] = useState(false)
  const [quickMode, setQuickMode] = useState(false)
  const [quota, setQuota] = useState(null)
  const [progress, status] = useState('')
  const [error, fail] = useState('')
  const ctrl = useRef()
  const limits = useRef({ zenith: [], jquants: [] })
  useEffect(() => {
    let alive = true
    async function load() {
      const c = await openCache()
      try {
        const [last, job, yields, queued] = await Promise.all([
          c.entry('active'),
          c.entry('resume'),
          c.entry('yields'),
          c.entry('yield-resume'),
        ])
        if (!alive) return
        if (yields) setMetrics(yields)
        if (queued && queued.id !== yields?.id) setYieldJob(queued)
        if (last) setSaved(last)
        if (job && job.id !== last?.id) setPending(job)
      } finally {
        c.close()
      }
    }
    load()
      .catch((e) => fail(e.message))
      .finally(() => enable(true))
    return () => {
      alive = false
      ctrl.current?.abort()
    }
  }, [])
  async function adopt(record, manual) {
    if (ctrl.current) throw Error('手動更新の完了後にもう一度お試しください。')
    const cache = await openCache()
    try {
      const last = await cache.entry('active')
      if (
        !manual &&
        last &&
        (!last.on || last.id === record.id || (!last.scheduled && last.asOf >= record.asOf))
      )
        return false
      if (last?.asOf > record.asOf) {
        if (manual) throw Error('端末に新しい株価があります。表示はそのままにしました。')
        return false
      }
      if (ctrl.current) throw Error('手動更新の完了後にもう一度お試しください。')
      await cache.entry('active', record)
      setSaved(record)
      return true
    } finally {
      cache.close()
    }
  }
  async function activate(on) {
    if (!saved || ctrl.current) return
    const record = { ...saved, on }
    let c
    try {
      c = await openCache()
      await c.entry('active', record)
      setSaved(record)
    } catch (e) {
      fail(e.message)
    } finally {
      c?.close()
    }
  }
  async function run({ provider, key, free = true, resume = false, quick = false }) {
    if (quick && provider !== 'zenith') return
    if (ctrl.current || !started || !['zenith', 'jquants'].includes(provider)) return
    const job = resume
      ? quick
        ? yieldJob
        : pending
      : { provider, day: tokyoDay(), id: crypto.randomUUID(), free }
    if (!job || job.provider !== provider || job.free !== free) return
    const { signal } = (ctrl.current = new AbortController())
    setQuickMode(quick)
    setBusy(true)
    fail('')
    status('接続中…')
    let cache
    try {
      if (!key) {
        try {
          key = await access(provider)
        } catch {
          throw Error('保存したキーを利用できません。キーを入力してください。')
        }
      }
      cache = await openCache()
      const rate = free ? (provider === 'zenith' ? 10 : 5) : 60
      const times = limits.current[provider]
      let connected = false
      let remaining = null,
        floor = 100
      if (provider === 'zenith') {
        const link = await cache.entry('schedule-link')
        if (link)
          floor = reserve(tokyoDay(), domestic.length, link.codes?.split(',').filter(Boolean).length || 0)
        const wait = times.at(-rate)
        if (wait && wait + 61500 > Date.now()) await sleep(wait + 61500 - Date.now(), signal)
        times.push(Date.now())
        remaining = await download(provider, key, 'usage', signal)
        setQuota({ remaining, floor })
        if (quick && !resume && remaining - floor < Math.ceil(domestic.length / 50) * 10)
          throw Error('月内の確保分を除くと利用枠が不足しています。利回りの取得は開始していません。')
      }
      async function request(id, params, label, reuse = false) {
        signal.throwIfAborted()
        const slot = provider + ':' + id
        const old = await cache.entry(slot)
        if (old && (old.job === job.id || (reuse && old.saved <= job.day))) return old.data
        const cost = provider === 'zenith' && params.startsWith('earnings-forecast?') ? 1 : 10
        if (provider === 'zenith' && remaining < floor + cost)
          throw Error('月間の残量を確保するため停止しました。利用枠の回復後に再開できます。')
        while (true) {
          signal.throwIfAborted()
          const now = Date.now()
          while (times.length && times[0] <= now - 61500) times.shift()
          if (times.length < rate) break
          const left = times[0] + 61500 - now
          status(label + ' ・ ' + Math.ceil(left / 1000) + '秒待機')
          await sleep(Math.min(1000, left), signal)
        }
        times.push(Date.now())
        status(label)
        const data = await download(provider, key, params, signal)
        if (provider === 'zenith') {
          remaining = Math.min(remaining - cost, data.remaining ?? Infinity)
          setQuota({ remaining, floor })
        }
        if (!connected) {
          await cache.entry(quick ? 'yield-resume' : 'resume', job)
          if (quick) setYieldJob(job)
          else setPending(job)
          connected = true
        }
        await cache.entry(slot, { job: job.id, saved: job.day, data })
        signal.throwIfAborted()
        return data
      }
      if (quick) {
        // A resumed request can cross a trading day. Each metric keeps its own quote date.
        const result = await zenithYields({ day: tokyoDay(), request })
        signal.throwIfAborted()
        const output = { ...job, ...result }
        if (metrics?.asOf > result.asOf) throw Error('前回より株価基準日が古いため、更新を見送りました。')
        await cache.entry('yields', output)
        setMetrics(output)
        setYieldJob(null)
        status(result.count.toLocaleString('ja-JP') + '銘柄の利回りを取得しました。')
        return
      }
      const runMarket = provider === 'zenith' ? zenithMarket : japanMarket
      let history = {}
      if (provider === 'jquants') {
        const response = await fetch('/annual-history.json', {
          signal: AbortSignal.any([signal, AbortSignal.timeout(18000)]),
        })
        if (!response.ok) throw Error('配当履歴を読み込めません。もう一度お試しください。')
        history = (await response.json()).rows
      }
      const result = await runMarket({ ...job, progress: status, request, history })
      signal.throwIfAborted()
      if (!result.rows.length || !result.rows.some((r) => r.dps != null && r.eps != null))
        throw Error('株価・年間配当予想・EPSが揃う銘柄を確認できません。前回の結果を維持しました。')
      const output = { ...job, ...result, on: true }
      await cache.entry('active', output)
      setSaved(output)
      setPending(null)
      status('全銘柄の更新が完了しました。')
    } catch (e) {
      fail(
        signal.aborted
          ? '中断しました。保存済みの取得結果から再開できます。'
          : e instanceof TypeError || e.name === 'TimeoutError'
            ? '通信できませんでした。時間をおいて再度お試しください。'
            : e.message,
      )
      status('')
    } finally {
      cache?.close()
      key = ''
      ctrl.current = null
      setBusy(false)
    }
  }
  return {
    saved,
    adopt,
    active: saved?.on ? saved : null,
    activate,
    started,
    pending,
    yieldJob,
    quickMode,
    metrics,
    quota,
    run,
    busy,
    progress,
    error,
    stop: () => ctrl.current?.abort(),
  }
}
