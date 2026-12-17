import { useEffect, useRef, useState } from 'react'
import { credentials, seal, unseal } from './privateSync.js'
import { domestic } from './universe.js'
import { tokyoDay } from './dividends.js'
import { scheduledRows } from './schedule.js'
import { openCache } from './useUniverse.js'

import { dateOk } from './dates.js'
import { record, readBundle } from './validation.js'
function checkedSummary(meta) {
  if (
    !record(meta) ||
    !['week', 'watchDay', 'scan', 'asOf', 'watchAsOf', 'pendingSince', 'financeCompleted'].every(
      (k) => meta[k] == null || dateOk(meta[k]),
    ) ||
    (meta.checkedAt != null &&
      (typeof meta.checkedAt !== 'string' || !Number.isFinite(Date.parse(meta.checkedAt)))) ||
    (meta.status != null && typeof meta.status !== 'string') ||
    !['count', 'pending', 'total', 'reserved', 'remaining'].every(
      (k) => meta[k] == null || (Number.isSafeInteger(meta[k]) && meta[k] >= 0),
    )
  )
    throw Error('自動更新の記録を読み込めません。接続設定を確認してください。')
  return meta
}
const known = new Set(domestic.map((s) => s.code))
async function exchange(link, body) {
  const res = await fetch('/api/sync', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-sync-proof': link.proof },
    body: JSON.stringify(body),
    redirect: 'error',
    cache: 'no-store',
    credentials: 'omit',
    signal: AbortSignal.timeout(30000),
  })
  if (res.status === 409)
    throw Error('監視リストの更新が競合しました。再読み込み後に最新の保存結果を反映してください。')
  if (res.status === 429) throw Error('同期の回数制限に達しました。しばらく待って再度お試しください。')
  if (res.status === 404)
    throw Error('初回の更新結果がまだありません。GitHubで monthly を実行し、完了後に接続してください。')
  if (res.status === 403) throw Error('接続できません。GitHubに登録したキーと同じか確認してください。')
  if (!res.ok) throw Error('自動更新の保存先に接続できません。しばらくしてから再度お試しください。')
  return res.json()
}

export function useSchedule(universe, prefs, paused = false) {
  const codes = [...new Set([...Object.keys(prefs.hold), ...prefs.favs])]
    .filter((c) => known.has(c))
    .sort()
    .join(',')
  const [ready, enable] = useState(false)
  const [info, setInfo] = useState(null)
  const [busy, setBusy] = useState(false)
  const [error, fail] = useState('')
  const [message, notify] = useState('')
  const lock = useRef(false)
  const last = useRef(0)
  const synced = useRef(null)
  const latest = useRef()
  latest.current = { codes, universe, paused }

  async function sync(options = {}) {
    if (lock.current) return
    const run = () => syncLocked(options)
    if (navigator.locks?.request) return navigator.locks.request('kohaito-schedule-sync', run)
    return run()
  }
  async function syncLocked({ secret, manual = false, disconnect = false } = {}) {
    if (latest.current.paused || lock.current || latest.current.universe.busy) return
    lock.current = true
    setBusy(true)
    fail('')
    notify('')
    let cache
    try {
      cache = await openCache()
      const existing = await cache.entry('schedule-link')
      const requested = secret != null ? await credentials(secret.trim()) : null
      const link = requested && requested.proof !== existing?.proof ? requested : existing
      if (!link) {
        setInfo(null)
        last.current = Date.now()
        return
      }
      if (disconnect) {
        if (link.device)
          await exchange(link, {
            op: 'watch',
            device: link.device,
            watchRevision: link.watchRevision ?? null,
            remove: true,
            data: await seal(link.key, 'watch', []),
          })
        await cache.entry('schedule-link', null)
        setInfo(null)
        synced.current = null
        notify('この端末の接続を解除しました。他の端末の対象リストは維持されます。')
        return
      }
      if (link.summary) setInfo(checkedSummary(link.summary))
      const migrate = !link.device
      link.device ??= crypto.randomUUID()
      const { state, watchRevision, legacy } = await exchange(link, {
        op: 'read',
        device: link.device,
        revision: manual || migrate ? null : link.revision,
      })
      if (watchRevision !== undefined && (link.watchRevision ?? null) !== watchRevision) {
        if (!manual)
          throw Error('この端末の監視リストに変更があります。「最新の保存結果を反映」で再同期してください。')
        link.watchRevision = watchRevision
      }
      if (legacy && link.codes != null) {
        const codes = await unseal(link.key, 'watch', legacy)
        if (Array.isArray(codes) && codes.join(',') === link.codes) link.legacy = legacy.slice(0, 16)
      }
      let applied = false
      if (state) {
        const { prices, finance, pending, pendingDates, ...meta } = await unseal(link.key, 'state', state)
        link.summary = checkedSummary({ ...meta, pending: pending?.length || 0 })
        setInfo(link.summary)
        if (meta.week && Date.parse(tokyoDay()) - Date.parse(meta.asOf) <= 11 * 86400000) {
          const res = await fetch('/annual-history.json', { signal: AbortSignal.timeout(18000) })
          if (!res.ok) throw Error('配当実績を読み込めません。再度お試しください。')
          const history = readBundle(await res.json()).rows
          const rows = scheduledRows({ prices, finance, pending }, history, tokyoDay())
          if (!rows.length) throw Error('株価データを確認できません。')
          applied = await latest.current.universe.adopt(
            {
              id: 'schedule-' + state.slice(0, 16),
              provider: 'zenith',
              scheduled: true,
              free: true,
              day: meta.week,
              asOf: meta.watchAsOf > meta.asOf ? meta.watchAsOf : meta.asOf,
              total: meta.total,
              rows,
              on: true,
            },
            manual,
          )
        }
        link.revision = state.slice(0, 16)
        await cache.entry('schedule-link', link)
        setInfo(link.summary)
      }
      if (latest.current.paused) return
      const current = latest.current.codes
      if (current !== link.codes || manual || migrate || !link.watchRevision) {
        const data = await seal(link.key, 'watch', current ? current.split(',') : [])
        const ack = await exchange(link, {
          op: 'watch',
          data,
          device: link.device,
          watchRevision: link.watchRevision ?? null,
          legacy: link.legacy,
        })
        if (!ack.watchRevision) throw Error('監視リストの保存を確認できません。再度お試しください。')
        link.watchRevision = ack.watchRevision
        delete link.legacy
        link.codes = current
        await cache.entry('schedule-link', link)
      }
      synced.current = link.codes
      last.current = Date.now()
      if (manual)
        notify(
          applied
            ? '自動更新の結果を反映しました。'
            : link.summary.week
              ? '保存結果を確認しました。株価の取得日と基準日をご確認ください。'
              : '接続しました。全銘柄の更新結果を待っています。',
        )
    } catch (e) {
      fail(e.name === 'Error' ? e.message : '更新結果を取得できません。前回のデータを維持しています。')
    } finally {
      cache?.close()
      lock.current = false
      setBusy(false)
      enable(true)
    }
  }
  useEffect(() => {
    if (paused || !universe.started) return
    sync()
    function check() {
      if (document.visibilityState === 'visible' && Date.now() - last.current > 15 * 60 * 1000) sync()
    }
    window.addEventListener('focus', check)
    document.addEventListener('visibilitychange', check)
    const timer = setInterval(check, 15 * 60 * 1000)
    return () => {
      window.removeEventListener('focus', check)
      document.removeEventListener('visibilitychange', check)
      clearInterval(timer)
    }
  }, [universe.started, paused])
  useEffect(() => {
    if (paused || !info || busy || error || universe.busy || synced.current === codes) return
    const timer = setTimeout(() => sync(), 500)
    return () => clearTimeout(timer)
  }, [codes, busy, info, error, universe.busy, paused])
  return { info, busy, error, message, ready, sync, count: codes ? codes.split(',').length : 0 }
}
