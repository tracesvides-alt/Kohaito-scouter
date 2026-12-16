import React, { useState, useMemo, useEffect } from 'react'
import { createRoot } from 'react-dom/client'
import { Bell, Search, Wallet, Star, Radar, Settings, Database, Info } from 'lucide-react'
import snapshot from './snapshot.json'
import { useDividends } from './useDividends.js'
import { useRanking } from './useRanking.js'
import { withCloses } from './closePrices.js'
import { useCloses } from './useCloses.js'
import { useUniverse } from './useUniverse.js'
import { useSchedule } from './useSchedule.js'
import { ScheduleDialog } from './Schedule.jsx'
import { UniverseDialog } from './Universe.jsx'
import { catalog } from './directory.js'
import { load, save, storage } from './store.js'
import { enrich, alerts, portfolio } from './finance.js'
import { Explore, Detail } from './Explore.jsx'
import { Holding, Portfolio, Suggest } from './Portfolio.jsx'
import { ForecastDialog } from './ForecastDialog.jsx'
import { Settings as DataPanel, Alerts, Method } from './Settings.jsx'
import { AppContext } from './ui.jsx'
import './style.css'

const nav = [
  ['home', '銘柄を探す', Search],
  ['portfolio', '保有銘柄', Wallet],
  ['suggest', '買い候補', Radar],
  ['favorites', 'お気に入り', Star],
]
const current = () => nav.find(([id]) => id === location.hash.slice(1))?.[0] || 'home'
function App() {
  const [page, setPage] = useState(current),
    [modal, setModal] = useState(null)
  const [prefs, setPrefs] = useState(load),
    [market, setMarket] = useState({}),
    [ready, setReady] = useState(false)
  const [toast, notify] = useState(''),
    [error, fail] = useState(''),
    [session, setSession] = useState(0)
  const close = () => setModal(null)
  const open = (type, code, query) => setModal({ type, code, query })
  function update(fields) {
    setPrefs((existing) => ({ ...existing, ...fields }))
  }
  function go(next) {
    if (current() === next) {
      setSession((x) => x + 1)
      close()
      window.scrollTo(0, 0)
    } else location.hash = next
  }
  const merge = (rows) => setMarket((x) => ({ ...x, ...Object.fromEntries(rows.map((r) => [r.code, r])) }))
  async function put(rows) {
    await storage(rows)
    merge(rows)
  }
  useEffect(() => {
    storage()
      .then(merge)
      .catch((e) => fail(e.message))
      .finally(() => setReady(true))
    const hash = () => {
      setPage(current())
      setSession((x) => x + 1)
      close()
      window.scrollTo(0, 0)
    }
    window.addEventListener('hashchange', hash)
    return () => window.removeEventListener('hashchange', hash)
  }, [])
  useEffect(() => {
    try {
      save(prefs)
    } catch {
      fail('端末に保存できません。バックアップをお取りください。')
    }
  }, [prefs])
  useEffect(() => {
    if (toast) {
      const id = setTimeout(() => notify(''), 2800)
      return () => clearTimeout(id)
    }
  }, [toast])
  const universe = useUniverse()
  const schedule = useSchedule(universe, prefs)
  const original = useMemo(
    () => [...new Map([...snapshot, ...Object.values(market)].map((s) => [s.code, s])).values()].map(enrich),
    [market],
  )
  const closing = useCloses()
  const baseStocks = useMemo(
    () => (universe.active ? universe.active.rows.map(enrich) : original),
    [original, universe.active],
  )
  const stocks = useMemo(() => withCloses(baseStocks, closing.data), [baseStocks, closing.data])
  const all = useMemo(() => {
    const result = catalog(stocks, prefs.hold)
    // Keep custom holdings accessible if they do not trade in the selected universe.
    for (const s of original) if (prefs.hold[s.code] && !result.has(s.code)) result.set(s.code, s)
    return result
  }, [stocks, original, prefs.hold])
  const ranking = useRanking(stocks, universe.metrics?.rows)
  const dividends = useDividends(all, prefs.hold, ready)
  const p = portfolio(dividends.positions, prefs.hold)
  const marker = alerts(stocks, prefs.targets)
    .map((s) => s.code + '-' + s.date + '-' + s.price)
    .join(',')
  const ctx = {
    ranking,
    closing,
    baseStocks,
    universe,
    schedule,
    original,
    dividends,
    prefs,
    update,
    replace: setPrefs,
    p,
    stocks,
    all,
    go,
    open,
    notify,
    put,
  }
  return (
    <AppContext.Provider value={ctx}>
      <header className="top">
        <div className="shell headwrap">
          <a className="brand" href="#home">
            <img src="/logo.svg" alt="" />
            高配当スカウター
          </a>
          <nav>
            {nav.map(([id, text, Icon]) => (
              <a key={id} aria-current={id === page ? 'page' : undefined} href={'#' + id}>
                <Icon />
                {text}
              </a>
            ))}
          </nav>
          <div className="righttools">
            <button
              className="icon"
              aria-label="利回りアラート"
              onClick={() => {
                update({ seen: marker })
                open('alerts')
              }}
            >
              <Bell />
              {marker && prefs.seen !== marker && <i />}
            </button>
            <button className="icon" aria-label="データ設定" onClick={() => open('settings')}>
              <Settings />
            </button>
          </div>
        </div>
      </header>
      <main className="shell">
        {error && <div className="warning">{error}</div>}
        {ready && Object.keys(prefs.hold).some((c) => !all.has(c)) && (
          <p className="warning">
            データが見つからない保有銘柄があります。データ設定から再登録してください。
          </p>
        )}
        <div key={session}>
          {page === 'portfolio' ? (
            <Portfolio />
          ) : page === 'suggest' ? (
            <Suggest />
          ) : (
            <Explore favorites={page === 'favorites'} />
          )}
        </div>
        <footer>
          <button className="link" onClick={() => open('settings')}>
            <Database size={14} />
            {universe.active ? '全銘柄' : Object.keys(market).length ? '端末データを含む' : '初期データ'}
            ・採点 {ranking.scored.toLocaleString('ja-JP')}銘柄
          </button>
          <span>投資判断の参考情報です。最新の開示をご確認ください。</span>
          <button className="link" onClick={() => open('method')}>
            <Info size={14} />
            評価基準
          </button>
        </footer>
      </main>
      {modal?.type === 'detail' && ranking.byCode.has(modal.code) && (
        <Detail close={close} s={ranking.byCode.get(modal.code)} />
      )}
      {modal?.type === 'schedule' && <ScheduleDialog close={close} />}
      {modal?.type === 'yields' && <UniverseDialog close={close} quick />}
      {modal?.type === 'universe' && <UniverseDialog close={close} />}
      {modal?.type === 'holding' && <Holding close={close} code={modal.code} initialQuery={modal.query} />}
      {modal?.type === 'settings' && <DataPanel close={close} />}
      {modal?.type === 'forecasts' && <ForecastDialog close={close} />}
      {modal?.type === 'alerts' && <Alerts close={close} />}
      {modal?.type === 'method' && <Method close={close} />}
      {toast && (
        <div role="status" className="toast">
          {toast}
        </div>
      )}
    </AppContext.Provider>
  )
}
createRoot(document.getElementById('root')).render(<App />)
