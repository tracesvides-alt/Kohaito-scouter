import { useEffect, useRef, useState } from 'react'
import { credentials, seal, unseal } from './privateSync.js'
import { domestic } from './universe.js'
import { tokyoDay } from './dividends.js'
import { scheduledRows } from './schedule.js'
import { openCache } from './useUniverse.js'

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
  if (res.status === 404)
    throw Error('初回の更新結果がまだありません。GitHubで monthly を実行し、完了後に接続してください。')
  if (res.status === 403) throw Error('接続できません。GitHubに登録したキーと同じか確認してください。')
  if (!res.ok) throw Error('自動更新の保存先に接続できません。しばらくしてから再度お試しください。')
  return res.json()
}

export function useSchedule(universe, prefs) {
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
  latest.current = { codes, universe }

  async function sync({ secret, manual = false, disconnect = false } = {}) {
    if (lock.current || latest.current.universe.busy) return
    lock.current = true
    setBusy(true)
    fail('')
    notify('')
    let cache
    try {
      cache = await openCache()
      let link = secret != null ? await credentials(secret.trim()) : await cache.entry('schedule-link')
      if (!link) {
        last.current = Date.now()
        return
      }
      if (disconnect) {
        let cleared = true
        try {
          await exchange(link, { op: 'watch', data: await seal(link.key, 'watch', []) })
        } catch {
          cleared = false
        }
        await cache.entry('schedule-link', null)
        setInfo(null)
        notify(
          cleared
            ? 'この端末の接続と営業日の対象リストを解除しました。'
            : '端末の接続を解除しました。サーバーのリストを消去できなかったため、GitHubで自動更新を停止してください。',
        )
        return
      }
      if (link.summary) setInfo(link.summary)
      const { state } = await exchange(link, { op: 'read', revision: manual ? null : link.revision })
      let applied = false
      if (state) {
        const { prices, finance, pending, ...meta } = await unseal(link.key, 'state', state)
        link.summary = { ...meta, pending: pending?.length || 0 }
        if (meta.week) {
          const res = await fetch('/annual-history.json', { signal: AbortSignal.timeout(18000) })
          if (!res.ok) throw Error('配当実績を読み込めません。再度お試しください。')
          const history = (await res.json()).rows
          const rows = scheduledRows({ prices, finance, pending }, history, tokyoDay())
          if (!rows.length) throw Error('株価データを確認できません。')
          applied = await latest.current.universe.adopt(
            {
              id: 'schedule-' + state.slice(0, 16),
              provider: 'zenith',
              scheduled: true,
              free: true,
              day: meta.week,
              asOf: meta.asOf,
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
      const current = latest.current.codes
      if (current !== link.codes || manual) {
        const data = await seal(link.key, 'watch', current ? current.split(',') : [])
        await exchange(link, { op: 'watch', data })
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
              ? '最新の保存結果を確認しました。'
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
    if (!universe.started) return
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
  }, [universe.started])
  useEffect(() => {
    if (!info || busy || error || universe.busy || synced.current === codes) return
    const timer = setTimeout(() => sync(), 500)
    return () => clearTimeout(timer)
  }, [codes, busy, info, error, universe.busy])
  return { info, busy, error, message, ready, sync, count: codes ? codes.split(',').length : 0 }
}
