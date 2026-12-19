import { buildThemes } from './themes.js'
import React, { useState, useMemo, useEffect, useCallback } from 'react'
import { createRoot } from 'react-dom/client'
import { Bell, Search, Wallet, Star, Radar, Settings, Database, Info } from 'lucide-react'
import snapshot from './snapshot.json'
import { useDividends, useTokyoDay } from './useDividends.js'
import { useRanking } from './useRanking.js'
import { withCloses } from './closePrices.js'
import { marketQuotes } from './marketQuotes.js'
import { csvProblem, csvIdentity } from './importReview.js'
import { useForecastSync } from './useForecastSync.js'
import { useCloses } from './useCloses.js'
import { useUniverse } from './useUniverse.js'
import { useSchedule } from './useSchedule.js'
import { ScheduleDialog } from './Schedule.jsx'
import { PolicyDialog } from './DividendPolicy.jsx'
import { UniverseDialog } from './Universe.jsx'
import { catalog } from './directory.js'
import { usePreferences } from './usePreferences.js'
import { validStock } from './validation.js'
import { storage, download, namespace } from './store.js'
import { enrich, alerts, portfolio } from './finance.js'
import { ComparisonProvider, ComparisonButton, CompareDialog } from './Compare.jsx'
import { Explore, Detail } from './Explore.jsx'
import { Holding, Portfolio, Suggest } from './Portfolio.jsx'
import { ForecastDialog } from './ForecastDialog.jsx'
import { Settings as DataPanel, Alerts, Method } from './Settings.jsx'
import { AppContext } from './ui.jsx'
import './style.css'
import './compare.css'
import './risk.css'
import { IncomeDialog } from './IncomePlanner.jsx'
import './income.css'

const nav = [
  ['home', '銘柄を探す', Search],
  ['portfolio', '保有銘柄', Wallet],
  ['suggest', '買い候補', Radar],
  ['favorites', 'お気に入り', Star],
]
const current = () => nav.find(([id]) => id === location.hash.slice(1))?.[0] || 'home'
function Providers({ value, modal, children }) {
  return (
    <AppContext.Provider value={value}>
      <ComparisonProvider modal={modal}>{children}</ComparisonProvider>
    </AppContext.Provider>
  )
}

function App() {
  const [page, setPage] = useState(current),
    [modal, setModal] = useState(null)
  const { state: prefState, update, replace, saveError, clearSaveError } = usePreferences()
  const { prefs } = prefState
  const [market, setMarket] = useState({}),
    [ready, setReady] = useState(false)
  const [toast, notify] = useState(''),
    [error, fail] = useState(''),
    [session, setSession] = useState(0)
  const close = () => {
    setModal(null)
    clearSaveError()
  }
  const open = (type, code, query) => setModal({ type, code, query })
  function go(next) {
    if (current() === next) {
      setSession((x) => x + 1)
      close()
      window.scrollTo(0, 0)
    } else location.hash = next
  }
  const merge = (rows) => setMarket((x) => ({ ...x, ...Object.fromEntries(rows.map((r) => [r.code, r])) }))
  async function put(rows) {
    if (!rows.every(validStock)) throw Error('銘柄データの形式に不整合があります。保存を見送りました。')
    await storage(rows)
    merge(rows)
  }
  useEffect(() => {
    storage()
      .then((rows) => {
        const safe = rows.filter(
          (s) => validStock(s) && (s.source !== 'csv' || (!csvProblem(s, day) && !csvIdentity(s))),
        )
        if (safe.length !== rows.length)
          fail('端末の銘柄データに読み込めない行があります。該当行を除いて表示しています。')
        merge(safe)
      })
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
    if (toast) {
      const id = setTimeout(() => notify(''), 2800)
      return () => clearTimeout(id)
    }
  }, [toast])
  const day = useTokyoDay()
  const [themeUpdates, setThemeUpdates] = useState({})
  const rememberThemes = useCallback(
    (code, report) =>
      setThemeUpdates((old) => (old[code]?.doc === report.doc ? old : { ...old, [code]: report })),
    [],
  )
  const themeIndex = useMemo(() => buildThemes(day, themeUpdates), [day, themeUpdates])
  const universe = useUniverse()
  const schedule = useSchedule(universe, prefs, prefState.blocked)
  const original = useMemo(
    () =>
      [...new Map([...snapshot, ...Object.values(market)].map((s) => [s.code, s])).values()].map((row) =>
        enrich(row, day),
      ),
    [market, day],
  )
  const closing = useCloses()
  const baseStocks = useMemo(
    () => (universe.active ? universe.active.rows.map((row) => enrich(row, day)) : original),
    [original, universe.active, day],
  )
  const prices = useMemo(
    () => withCloses(baseStocks, closing.data, undefined, day),
    [baseStocks, closing.data, day],
  )
  const members = useMemo(() => catalog(prices, prefs.hold), [prices, prefs.hold])
  const sync = useForecastSync(members, prefs.hold, ready && !prefState.blocked, day)
  const stocks = useMemo(() => marketQuotes(prices, sync.quotes, day), [prices, sync.quotes, day])
  const all = useMemo(() => {
    const result = catalog(stocks, prefs.hold)
    // Keep custom holdings accessible if they do not trade in the selected universe.
    for (const s of original) if (prefs.hold[s.code] && !result.has(s.code)) result.set(s.code, s)
    return result
  }, [stocks, original, prefs.hold])
  const ranking = useRanking(stocks, universe.metrics?.rows, day, universe.policyFeed)
  const dividends = useDividends(all, prefs.hold, ready && !prefState.blocked, day, sync, ranking.financials)
  const p = portfolio(dividends.positions, prefs.hold)
  const marker = alerts(stocks, prefs.targets, day)
    .map((s) => s.code + '-' + s.date + '-' + s.price + '-' + s.dps)
    .join(',')
  const ctx = {
    day,
    themeIndex,
    rememberThemes,
    ranking,
    closing,
    baseStocks,
    universe,
    schedule,
    original,
    dividends,
    prefs,
    update,
    prefState,
    replace,
    saveError,
    clearSaveError,
    p,
    stocks,
    all,
    go,
    open,
    notify,
    put,
  }
  return (
    <Providers value={ctx} modal={modal}>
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
            <ComparisonButton />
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
        {prefState.blocked && (
          <div role="alert" className="warning">
            保有情報を読み込めないため、保存と自動同期を停止しています。
            {prefState.previous ? '前回の保存内容を表示しています。' : '保有情報は未表示です。'}
            <div className="actions">
              {prefState.raw != null && (
                <>
                  <button className="link" onClick={() => download('scouter-recovery.txt', prefState.raw)}>
                    元データを保存
                  </button>
                  <button
                    className="link"
                    onClick={async () => {
                      if (
                        confirm(
                          '元データを端末内に退避し、' +
                            (prefState.previous
                              ? '前回の保存内容に戻しますか？'
                              : '保有情報と設定を初期化しますか？'),
                        )
                      )
                        await replace(prefs)
                    }}
                  >
                    {prefState.previous ? '前回の内容に戻す' : '初期化'}
                  </button>
                </>
              )}
              <button className="link" onClick={() => open('settings')}>
                バックアップから復元
              </button>
            </div>
          </div>
        )}
        {!modal && saveError && (
          <div className="warning" role="alert">
            {saveError}
            <button className="link" onClick={clearSaveError}>
              閉じる
            </button>
          </div>
        )}
        {universe.cacheWarning && (
          <div className="warning" role="alert">
            {universe.cacheWarning}
          </div>
        )}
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
      {modal?.type === 'compare' && (
        <CompareDialog close={close} initialCode={modal.code} initialTab={modal.query?.compareTab} />
      )}
      {modal?.type === 'detail' && ranking.byCode.has(modal.code) && (
        <Detail
          close={modal.query?.compareTab != null ? () => open('compare', null, modal.query) : close}
          s={ranking.byCode.get(modal.code)}
        />
      )}
      {(modal?.type === 'calendar' || modal?.type === 'simulation') && (
        <IncomeDialog simulation={modal.type === 'simulation'} close={close} />
      )}
      {modal?.type === 'schedule' && <ScheduleDialog close={close} />}
      {modal?.type === 'policies' && <PolicyDialog close={close} />}
      {modal?.type === 'yields' && <UniverseDialog close={close} quick />}
      {modal?.type === 'universe' && <UniverseDialog close={close} />}
      {modal?.type === 'holding' && <Holding close={close} code={modal.code} initialQuery={modal.query} />}
      {modal?.type === 'settings' && <DataPanel close={close} />}
      {modal?.type === 'forecasts' && <ForecastDialog close={close} />}
      {modal?.type === 'alerts' && <Alerts close={close} />}
      {modal?.type === 'method' && <Method close={close} />}
      {toast && !saveError && (
        <div role="status" className="toast">
          {toast}
        </div>
      )}
    </Providers>
  )
}
class Recovery extends React.Component {
  state = { failed: false }
  static getDerivedStateFromError() {
    return { failed: true }
  }
  render() {
    if (!this.state.failed) return this.props.children
    let raw
    try {
      raw = localStorage.getItem(namespace)
    } catch {}
    return (
      <main className="shell">
        <p className="warning" role="alert">
          表示中にエラーが発生しました。保存済みの保有情報を消さずに再読み込みできます。
        </p>
        {raw && (
          <button className="secondary" onClick={() => download('scouter-recovery.txt', raw)}>
            元データを保存
          </button>
        )}
        <button className="primary" onClick={() => location.reload()}>
          再読み込み
        </button>
      </main>
    )
  }
}
createRoot(document.getElementById('root')).render(
  <Recovery>
    <App />
  </Recovery>,
)
