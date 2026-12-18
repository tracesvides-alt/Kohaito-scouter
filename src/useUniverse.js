import { useState, useEffect, useRef } from 'react'
import { tokyoDay } from './dividends.js'
import { prepareMarket } from './marketValidation.js'
import { validCache, validJob, readBundle } from './validation.js'
import { stagedEvictions } from './cacheLimits.js'
import { validFeed, collectPolicies, maxPages } from './policyFeed.js'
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
      if (!db.objectStoreNames.contains('data')) {
        db.close()
        reject(Error('市場データの保存領域を読み込めません。'))
        return
      }
      function entry(id, value) {
        return new Promise((yes, no) => {
          const t = db.transaction('data', value === undefined ? 'readonly' : 'readwrite')
          const store = t.objectStore('data')
          const request = value === undefined ? store.get(id) : store.put(value, id)
          t.oncomplete = () => yes(request.result)
          t.onabort = () => no(Error('端末に保存できません。空き容量を確認してください。'))
        })
      }
      // Validate against the latest committed value inside a single cross-tab transaction.
      function change(id, build, backup = true) {
        return new Promise((yes, no) => {
          const tx = db.transaction('data', 'readwrite')
          const store = tx.objectStore('data')
          const key = id + '-previous'
          const current = store.get(id),
            prior = store.get(key)
          let result, reason
          tx.oncomplete = () => yes(result)
          tx.onabort = () => no(reason ?? Error('端末に保存できません。前回の結果を維持しました。'))
          prior.onsuccess = () => {
            try {
              const valid = (v) => (id === 'policies' ? validFeed(v) : validCache(v, id === 'yields'))
              const base = valid(current.result) ? current.result : valid(prior.result) ? prior.result : null
              result = build(base)
              if (!result) return
              if (backup && base === current.result && base) store.put(base, key)
              store.put(result, id)
              if (id === 'policies') return
              const slot = id === 'yields' ? 'yield-resume' : 'resume'
              const marker = store.get(slot)
              marker.onsuccess = () => {
                if (result.id && marker.result?.id === result.id) store.delete(slot)
              }
            } catch (e) {
              reason = e
              tx.abort()
            }
          }
        })
      }
      // Read resume markers and remove only staged API pages in one transaction.
      function prunePages(today) {
        return new Promise((yes, no) => {
          const tx = db.transaction('data', 'readwrite')
          const store = tx.objectStore('data')
          const jobs = new Set(),
            pages = []
          for (const id of ['resume', 'yield-resume']) {
            const mark = store.get(id)
            mark.onsuccess = () => {
              if (validJob(mark.result)) jobs.add(mark.result.id)
            }
          }
          let remaining = 2
          for (const prefix of ['zenith:', 'jquants:']) {
            const req = store.openCursor(IDBKeyRange.bound(prefix, prefix + '\uffff'))
            req.onsuccess = () => {
              const cursor = req.result
              if (cursor) {
                pages.push({ key: cursor.key, job: cursor.value?.job, saved: cursor.value?.saved })
                cursor.continue()
              } else if (--remaining === 0) {
                for (const key of stagedEvictions(pages, jobs, today)) store.delete(key)
              }
            }
          }
          tx.oncomplete = yes
          tx.onabort = () => no(Error('一時データを整理できません。'))
        })
      }
      function clearMarket() {
        return new Promise((yes, no) => {
          const tx = db.transaction('data', 'readwrite')
          const req = tx.objectStore('data').openCursor()
          req.onsuccess = () => {
            const cursor = req.result
            if (!cursor) return
            if (cursor.key !== 'schedule-link') cursor.delete()
            cursor.continue()
          }
          tx.oncomplete = yes
          tx.onabort = () => no(Error('取得キャッシュを削除できませんでした。'))
        })
      }
      resolve({ entry, change, prunePages, clearMarket, close: () => db.close() })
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
    complete: response.headers.get('X-Truncated') === 'false',
    more: response.headers.get('X-Truncated') === 'true' || next > 0,
    next,
  }
}
export function useUniverse() {
  const [policyFeed, setPolicyFeed] = useState(null)
  const [policyMode, setPolicyMode] = useState(false)
  const [metrics, setMetrics] = useState(null)
  const [yieldJob, setYieldJob] = useState(null)
  const [saved, setSaved] = useState(null)
  const [pending, setPending] = useState(null)
  const [cacheWarning, warn] = useState('')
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
        const [last, job, yields, queued, policies] = await Promise.all([
          c.entry('active'),
          c.entry('resume'),
          c.entry('yields'),
          c.entry('yield-resume'),
          c.entry('policies'),
        ])
        if (!alive) return
        const recover = async (value, id, quick) => {
          const valid = (v) => (id === 'policies' ? validFeed(v) : validCache(v, quick))
          if (value == null || valid(value)) return value
          const previous = await c.entry(id + '-previous')
          const ok = valid(previous)
          warn(
            '端末の市場データに不整合があります。' +
              (ok ? '前回の正常なデータを使用しています。' : '不正なデータを除外しました。') +
              '保有情報は変更していません。',
          )
          return ok ? previous : null
        }
        const active = await recover(last, 'active', false)
        const restored = await recover(yields, 'yields', true)
        const feed = await recover(policies, 'policies')
        if (!alive) return
        if (feed) setPolicyFeed(feed)
        if (restored) setMetrics(restored)
        if (validJob(queued) && queued.provider === 'zenith' && queued.id !== restored?.id)
          setYieldJob(queued)
        if (active) setSaved(active)
        if (validJob(job) && job.id !== active?.id) setPending(job)
      } finally {
        c.close()
      }
    }
    load()
      .catch((e) => {
        fail(e.message)
        warn('市場データの読み込みに失敗しました。初期データを表示しています。')
      })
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
      const output = await cache.change('active', (last) => {
        if (ctrl.current) throw Error('手動更新の完了後にもう一度お試しください。')
        if (
          !manual &&
          last &&
          (!last.on ||
            last.id === record.id ||
            (!last.scheduled && last.asOf >= record.asOf) ||
            last.asOf > record.asOf)
        )
          return null
        return prepareMarket(record, last, domestic, tokyoDay())
      })
      if (!output) return false
      setSaved(output)
      warn('')
      return true
    } finally {
      cache.close()
    }
  }
  async function activate(on) {
    if (!saved || ctrl.current) return

    let c
    try {
      c = await openCache()
      const record = await c.change(
        'active',
        (last) => {
          if (!last || last.id !== saved.id)
            throw Error('市場データが変更されました。再読み込みしてください。')
          return { ...last, on }
        },
        false,
      )
      setSaved(record)
    } catch (e) {
      fail(e.message)
    } finally {
      c?.close()
    }
  }
  function run(args) {
    if (args.policy && navigator.locks?.request)
      return navigator.locks.request('kohaito-policy-refresh', () => execute(args))
    return execute(args)
  }
  async function execute({ provider, key, free = true, resume = false, quick = false, policy = false }) {
    if (((policy || quick) && provider !== 'zenith') || (policy && (quick || resume))) return
    if (ctrl.current || !started || !['zenith', 'jquants'].includes(provider)) return
    const job = resume
      ? quick
        ? yieldJob
        : pending
      : { provider, day: tokyoDay(), id: crypto.randomUUID(), free }
    if (!job || job.provider !== provider || job.free !== free) return
    const { signal } = (ctrl.current = new AbortController())
    setQuickMode(quick)
    setPolicyMode(policy)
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
      if (policy) {
        const current = await cache.entry('policies')
        if (validFeed(current) && current.asOf === job.day) {
          setPolicyFeed(current)
          status('本日取得済みの方針を反映しました。')
          return
        }
      } else await cache.prunePages(tokyoDay())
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
        if (policy && remaining - floor < maxPages * 10)
          throw Error('月内の確保分を除くと利用枠が不足しています。配当方針の取得は開始していません。')
        if (quick && !resume && remaining - floor < Math.ceil(domestic.length / 50) * 10)
          throw Error('月内の確保分を除くと利用枠が不足しています。利回りの取得は開始していません。')
      }
      async function request(id, params, label, reuse = false) {
        signal.throwIfAborted()
        const slot = provider + ':' + id
        const old = policy ? null : await cache.entry(slot)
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
        if (policy) return data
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
      if (policy) {
        const incoming = await collectPolicies((path, label) => request('', path, label), domestic, job.day)
        signal.throwIfAborted()
        const result = await cache.change('policies', (last) => {
          signal.throwIfAborted()
          if (
            !validFeed(incoming) ||
            (last && (last.asOf > incoming.asOf || incoming.count < last.count * 0.9))
          )
            throw Error('取得結果を確認できません。前回の方針を維持しました。')
          return incoming
        })
        setPolicyFeed(result)
        status('配当方針を' + result.count.toLocaleString('ja-JP') + '銘柄分取得しました。')
        return
      }
      if (quick) {
        // A resumed request can cross a trading day. Each metric keeps its own quote date.
        const result = await zenithYields({ day: tokyoDay(), request })
        signal.throwIfAborted()
        const output = await cache.change('yields', (last) => {
          signal.throwIfAborted()
          return prepareMarket({ ...job, ...result }, last, domestic, tokyoDay(), true)
        })
        setMetrics(output)
        setYieldJob(null)
        status(
          output.fresh.toLocaleString('ja-JP') +
            '銘柄の利回りを取得しました。前回値を維持 ' +
            output.retained +
            '件。',
        )
        return
      }
      const runMarket = provider === 'zenith' ? zenithMarket : japanMarket
      let history = {}
      if (provider === 'jquants') {
        const response = await fetch('/annual-history.json', {
          signal: AbortSignal.any([signal, AbortSignal.timeout(18000)]),
        })
        if (!response.ok) throw Error('配当履歴を読み込めません。もう一度お試しください。')
        history = readBundle(await response.json()).rows
      }
      const result = await runMarket({ ...job, progress: status, request, history, expected: domestic })
      signal.throwIfAborted()
      const output = await cache.change('active', (last) => {
        signal.throwIfAborted()
        return prepareMarket({ ...job, ...result, on: true }, last, domestic, tokyoDay())
      })
      warn('')
      setSaved(output)
      setPending(null)
      status('更新 ' + output.fresh + '件、前回値を維持 ' + output.retained + '件。')
    } catch (e) {
      fail(
        signal.aborted
          ? policy
            ? '取得を中断しました。前回の方針を維持しました。'
            : '中断しました。保存済みの取得結果から再開できます。'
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
    cacheWarning,
    adopt,
    active: saved?.on ? saved : null,
    activate,
    started,
    pending,
    yieldJob,
    policyMode,
    policyFeed,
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
