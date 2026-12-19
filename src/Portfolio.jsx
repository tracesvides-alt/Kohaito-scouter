import { IncomeButtons } from './IncomePlanner.jsx'
import { PortfolioRisk } from './DividendRisk.jsx'
import { CompareToggle } from './Compare.jsx'
import { ThemeAllocation } from './ThemeAllocation.jsx'
import { notes } from './companyNotes.js'
import React, { useState, useMemo } from 'react'
import {
  Plus,
  Layers,
  PieChart,
  ArrowDown,
  Pencil,
  ShieldCheck,
  Scale,
  TrendingUp,
  ChevronRight,
  ArrowRight,
  Search,
  Radar,
  RotateCcw,
  RefreshCw,
} from 'lucide-react'
import { recommend, objectives, sectors } from './finance.js'
import {
  useApp,
  Metric,
  Dialog,
  Empty,
  Identity,
  Favorite,
  DonutScore,
  money,
  fmt,
  pct,
  signed,
  tone,
  yenInt,
} from './ui.jsx'
import { periodName, annualEligible } from './dividends.js'
import { UniverseBar } from './Universe.jsx'
import { lookup, normalizeCode } from './directory.js'
export function Holding({ code, close, initialQuery = '' }) {
  const { dividends, all, prefs, update, notify, prefState } = useApp()
  const [custom, manual] = useState(() => !!initialQuery && lookup(all, initialQuery).length === 0),
    [q, query] = useState(initialQuery),
    [limit, setLimit] = useState(30)
  const [selected, select] = useState(code),
    [error, setError] = useState('')
  const [base] = useState(prefState)
  const old = base.prefs.hold[selected]
  const s = all.get(selected)
  const estimate = s ? dividends.resolve(s) : null
  const forecast = estimate?.latestForecast ?? estimate?.disclosure
  const listed = s?.source === 'listing'
  const market =
    s?.source === 'manual' ||
    s?.source?.startsWith('market-') ||
    !!s?.closeDate ||
    ['snapshot', 'csv', 'jquants'].includes(s?.source)
  const manualValue = (key) =>
    old?.entry?.[key] ?? (!market || s?.source === 'manual' ? s?.[key] : null) ?? ''
  const hits = useMemo(() => lookup(all, q), [all, q])
  const proposed = normalizeCode(q)
  const isCode = /^[0-9][A-Z0-9]{3,4}$/.test(proposed)
  async function save(c, position) {
    const hold = { ...base.prefs.hold }
    if (!position) delete hold[c]
    else hold[c] = position
    if (!(await update({ hold }, base))) return
    close()
    notify(
      position
        ? (all.get(c)?.name || position.entry?.name || c) + 'を保存しました'
        : '保有株から削除しました',
    )
  }
  async function submit(e) {
    e.preventDefault()
    const r = Object.fromEntries(new FormData(e.target))
    const c = custom ? normalizeCode(r.code) : selected
    if (!c) return
    const position = { qty: Number(r.qty), cost: r.cost ? Number(r.cost) : null }
    if (market && !custom)
      position.entry = {
        name: s.name,
        sector: s.sector,
        price: r.price ? Number(r.price) : null,
        dps: r.dps ? Number(r.dps) : null,
      }
    else if (!custom && !listed && old?.entry) {
      position.entry = { ...old.entry, dps: r.dps ? Number(r.dps) : null }
    }
    if (custom || listed) {
      if (custom && all.has(c) && s?.source !== 'manual') {
        setError('')
        select(c)
        manual(false)
        return
      }
      const entry = {
        name: custom ? r.name.trim() : s.name,
        sector: custom ? r.sector : s.sector,
        price: r.price ? Number(r.price) : null,
        dps: r.dps ? Number(r.dps) : null,
      }
      if (!entry.name) return setError('銘柄名を入力してください')
      position.entry = entry
    }
    if (old?.receipt && selected === c)
      position.receipt = { ...old.receipt, exempt: Math.min(old.receipt.exempt, position.qty) }
    save(c, position)
  }
  const back = () => {
    setError('')
    manual(false)
    select(null)
  }
  return (
    <Dialog title={old ? '保有情報の編集' : '保有銘柄を追加'} close={close}>
      {!custom && !s ? (
        <>
          <label className="search widefield">
            <Search />
            <input
              autoFocus
              type="search"
              aria-label="保有銘柄を検索"
              placeholder="例　2914、JT、イオン"
              value={q}
              onChange={(e) => {
                query(e.target.value)
                setLimit(30)
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.nativeEvent.isComposing && hits[0]) {
                  e.preventDefault()
                  select(hits[0].code)
                }
              }}
            />
          </label>
          <p className="subtle" role="status">
            {q.trim()
              ? hits.length.toLocaleString('ja-JP') + '件の検索結果'
              : all.size.toLocaleString('ja-JP') + '銘柄から検索できます。'}{' '}
            株数だけで登録できます。
          </p>
          {hits.length ? (
            <div className="options" key={q}>
              {hits.slice(0, limit).map((x) => (
                <button key={x.code} className="split lookuprow" onClick={() => select(x.code)}>
                  <span>
                    <b>{x.name}</b>
                    <small>
                      {x.code}　{x.sector}
                    </small>
                  </span>
                  {prefs.hold[x.code] && <span className="owned">保有中</span>}
                  <ChevronRight size={17} />
                </button>
              ))}
              {hits.length > limit && (
                <button className="link" onClick={() => setLimit(limit + 50)}>
                  さらに表示
                </button>
              )}
            </div>
          ) : (
            <p className="hint">一致する銘柄がありません。銘柄コードで検索するか、手入力で追加できます。</p>
          )}
          <button className="secondary full" onClick={() => manual(true)}>
            <Plus size={16} />
            一覧にない銘柄を手入力
          </button>
        </>
      ) : (
        <form onSubmit={submit} className="stack" key={selected || 'custom'}>
          {custom ? (
            <>
              <div className="fields">
                <label>
                  コード
                  <input
                    name="code"
                    required
                    pattern="[0-9][0-9A-Za-z]{3,4}"
                    onInput={(e) => {
                      if (!e.nativeEvent.isComposing) e.target.value = normalizeCode(e.target.value)
                    }}
                    onBlur={(e) => (e.target.value = normalizeCode(e.target.value))}
                    defaultValue={s?.code || (isCode ? proposed : '')}
                    readOnly={!!s}
                  />
                </label>
                <label>
                  銘柄名
                  <input
                    name="name"
                    maxLength={100}
                    required
                    defaultValue={s?.name || (!isCode ? q.trim() : '')}
                  />
                </label>
              </div>
              <label>
                業種
                <select name="sector" required defaultValue={s?.sector || ''}>
                  <option value="">選択</option>
                  {sectors.map((x) => (
                    <option key={x}>{x}</option>
                  ))}
                </select>
              </label>
            </>
          ) : (
            <div className="split picked">
              <div>
                <b>{s.name}</b>
                <small>
                  {s.code}　{s.sector}
                </small>
              </div>
              {s.source === 'manual' ? (
                <button type="button" className="link" onClick={() => manual(true)}>
                  株価を更新
                </button>
              ) : !listed ? (
                <small>{money(estimate.price)}</small>
              ) : null}
            </div>
          )}
          {estimate && (estimate.latestForecast || estimate.priceDate) && (
            <div className="divinfo quote-info">
              {estimate.latestForecast && (
                <div>
                  {estimate.dividendSource}　{estimate.latestForecast.published} 開示
                  <br />
                  {periodName(estimate.latestForecast.period)}　
                  {estimate.dps == null ? '年間予想未定' : '年 ' + money(estimate.dps) + '/株'}
                </div>
              )}
              {estimate.priceDate && (
                <div>
                  {estimate.priceDate} 終値　{money(estimate.price)}
                </div>
              )}
            </div>
          )}
          <label>
            保有株数（株）
            <input
              type="number"
              name="qty"
              min="1"
              max="100000000"
              inputMode="numeric"
              defaultValue={old?.qty || 100}
              required
            />
          </label>
          <label>
            平均取得単価（円・任意）
            <input
              type="number"
              name="cost"
              step=".0001"
              min=".0001"
              max="1000000000"
              inputMode="decimal"
              defaultValue={old?.cost ?? ''}
              placeholder="未入力でも登録できます"
            />
          </label>
          {!custom && !listed && !market && old?.entry && (
            <label>
              予想配当の手入力（円／株・任意）
              <input
                name="dps"
                type="number"
                inputMode="decimal"
                min="0"
                max="1000000"
                step=".0001"
                defaultValue={old.entry.dps ?? ''}
                placeholder="空欄で取得データを使用"
              />
            </label>
          )}
          {(custom || listed || market) && (
            <div>
              <div className="fields">
                <label>
                  株価（円・任意）
                  <input
                    name="price"
                    type="number"
                    inputMode="decimal"
                    min="0.0001"
                    max="100000000"
                    step=".0001"
                    defaultValue={manualValue('price')}
                    placeholder={estimate?.priceDate ? '自動 ' + money(estimate.price) : '現在の株価'}
                  />
                </label>
                <label>
                  予想配当（円・任意）
                  <input
                    name="dps"
                    type="number"
                    inputMode="decimal"
                    min="0"
                    max="1000000"
                    step=".0001"
                    defaultValue={manualValue('dps')}
                    placeholder={
                      forecast?.dps != null
                        ? '自動 ' + money(forecast.dps)
                        : market && s.dps != null
                          ? '自動 ' + money(s.dps)
                          : '1株あたり年額'
                    }
                  />
                </label>
              </div>
              {listed && (
                <div className="divinfo">
                  {forecast?.url && (
                    <div>
                      <b>
                        {periodName(forecast.period)} 会社予想　
                        {forecast.dps == null ? '年間未定' : money(forecast.dps) + '/株'}
                      </b>
                      <a href={forecast.url} target="_blank" rel="noreferrer">
                        開示資料 ↗
                      </a>
                    </div>
                  )}
                  {forecast?.interim != null && (
                    <div>中間配当は{money(forecast.interim)}/株。期末は未定です。</div>
                  )}
                  {estimate.actual && (
                    <div>
                      {periodName(estimate.actual[0])} 実績　{money(estimate.actual[1])}/株
                    </div>
                  )}
                  {forecast?.dps != null ? (
                    <small>配当欄が空なら会社予想を使います。入力すると、その金額を優先します。</small>
                  ) : estimate.actual ? (
                    <small>実績は当時の1株あたりの額です。年間予想配当には含みません。</small>
                  ) : (
                    <small>
                      {!dividends.loaded
                        ? '配当を確認中…'
                        : annualEligible(s)
                          ? '収録データに年間配当がありません。登録後に配当実績を確認します。'
                          : '実績の自動取得対象外です。'}
                    </small>
                  )}
                </div>
              )}
              <p className="subtle">
                {listed &&
                  annualEligible(s) &&
                  '会社予想がないときは証券コードだけを送信し、配当実績を取得します。'}
                {s && (
                  <>
                    {' '}
                    <a
                      target="_blank"
                      rel="noreferrer"
                      href={'https://finance.yahoo.co.jp/quote/' + s.code + '.T'}
                    >
                      株価・配当を確認 ↗
                    </a>
                  </>
                )}
              </p>
            </div>
          )}
          {error && (
            <div role="alert" className="warning">
              {error}
            </div>
          )}
          <button className="primary full">{old ? '変更を保存' : '保有銘柄に追加'}</button>
          {old ? (
            <button
              className="danger"
              type="button"
              onClick={() => {
                if (confirm(s.name + 'を保有銘柄から削除しますか？')) save(selected, null)
              }}
            >
              保有銘柄から削除
            </button>
          ) : (
            <button type="button" className="link" onClick={back}>
              銘柄を選び直す
            </button>
          )}
          <small>保有株数は合計を入力してください。このブラウザに保存します。</small>
        </form>
      )}
    </Dialog>
  )
}
const colors = ['#6255e8', '#1ab5a5', '#649cf7', '#ecad45', '#dd799e', '#8892b6', '#b980e8', '#398c99']
function HoldingScore({ code }) {
  const { ranking, open } = useApp()
  const row = ranking.byCode.get(code)
  if (!row || row.score == null) return null
  return (
    <button className="held-score" onClick={() => open('detail', code)}>
      {objectives[ranking.goal]} {row.score}点 ・ {row.label}
    </button>
  )
}

function ActualDividend({ s }) {
  const { ranking } = useApp()
  const row = ranking.byCode.get(s.code)
  const y = row?.displayYield
  const matched =
    y?.basis === '実績' &&
    s.priceDate === y.date &&
    row.price === s.price &&
    row.annual?.end === s.actual[0] &&
    row.annual.last === s.actual[1]
  return matched ? (
    <>
      <b>実績利回り {pct(y.value)}</b>
      <small>
        {money(y.adjusted ?? s.actual[1])}/株{y.factor && '（調整後）'}
      </small>
      <small>{periodName(s.actual[0])}</small>
    </>
  ) : (
    <>
      <b>実績 {money(s.actual[1])}/株</b>
      <small>{periodName(s.actual[0])}</small>
    </>
  )
}

function jumpToAllocation(id) {
  const section = document.getElementById(id)
  section.focus({ preventScroll: true })
  section.scrollIntoView({ block: 'start' })
}

export function Portfolio() {
  const { dividends, p, open, go, prefs } = useApp()
  const { sync } = dividends
  const [metric, toggle] = useState(null)
  const key = metric ?? (p.missingPrice || p.missing ? 'count' : 'value')
  const groups = Object.values(p.groups).sort((a, b) => b[key] - a[key])
  let sum = 0
  const stops = groups.map((g, i) => {
    const start = sum
    sum += (g[key] / (p[key] || 1)) * 100
    return colors[i % colors.length] + ' ' + start + '% ' + sum + '%'
  })
  return (
    <>
      <div className="pagehead">
        <h1>保有銘柄</h1>
        <button className="primary" onClick={() => open('holding')}>
          <Plus />
          保有株を追加
        </button>
      </div>
      {!p.count ? (
        <div className="panel">
          <Empty label="最初の銘柄を登録" action={() => open('holding')}>
            保有株を登録すると、年間の予想配当や業種・先進テーマの偏りを確認できます。
          </Empty>
          <div className="empty-income">
            <IncomeButtons />
          </div>
        </div>
      ) : (
        <>
          <div className="panel padded">
            <div className="stats four">
              <Metric title="時価評価額" value={p.count === p.missingPrice ? '—' : yenInt(p.value)} />
              <Metric
                title={p.missing ? '年間予想配当（判明分）' : '年間予想配当'}
                value={p.count === p.missing ? '—' : yenInt(p.income)}
                info={p.missing ? p.count - p.missing + ' / ' + p.count + '銘柄を集計' : undefined}
                color="accent"
              />
              <Metric title="時価配当利回り" value={pct(p.rate)} />
              <Metric
                title="評価損益"
                value={p.costSum ? (p.gain >= 0 ? '+' : '') + yenInt(p.gain) : '—'}
                info="株価・取得単価の登録分"
                color={tone(p.gain)}
              />
            </div>
            {(p.missing > 0 || p.missingPrice > 0) && (
              <div className="hint contribution">
                {p.missing > 0 && (
                  <div>
                    年間予想配当が不明な{p.missing}
                    銘柄は合計から除外しています。実績配当は「調整後」の表示がある場合に株式分割を反映しています。
                  </div>
                )}
                {p.missingPrice > 0 && <div>株価がない{p.missingPrice}銘柄は評価額に含めていません。</div>}
              </div>
            )}
            <IncomeButtons />
            {sync.codes.length > 0 && (
              <div className="forecast-strip">
                <div aria-live="polite">
                  <b>{sync.auto ? '自動更新オン' : '予想配当・終値'}</b>
                  <small>
                    {sync.progress ||
                      sync.error ||
                      sync.summary ||
                      (sync.last ? '最終取得 ' + sync.last : '一括・個別に取得できます')}
                  </small>
                </div>
                <button className="secondary" onClick={() => open('forecasts')}>
                  <RefreshCw />
                  {sync.busy ? '進捗を確認' : '予想配当を更新'}
                </button>
              </div>
            )}
            <div className="allocation-links">
              <button type="button" onClick={() => jumpToAllocation('theme-allocation')}>
                <Layers size={17} />
                テーマ別の構成
                <ArrowDown size={14} />
              </button>
              <button type="button" onClick={() => jumpToAllocation('sector-allocation')}>
                <PieChart size={17} />
                業種別の構成
                <ArrowDown size={14} />
              </button>
            </div>
          </div>
          <div className="panel padded">
            <div className="split">
              <h2>保有中の{p.positions.length}銘柄</h2>
              <button className="link" onClick={() => go('suggest')}>
                買い候補を診断 <ArrowRight size={16} />
              </button>
            </div>
            {p.positions.map((s) => (
              <div className="holdingrow" key={s.code}>
                <div className="held-stock">
                  <Identity s={s} />
                  <HoldingScore code={s.code} />
                </div>
                <div className="num">
                  <b>{fmt(s.qty)}株</b>
                  <small>{s.value == null ? '株価未入力' : yenInt(s.value)}</small>
                  {s.priceSource && <small>株価　{s.priceSource}</small>}
                  {s.priceDate && <small>{s.priceDate.slice(5).replace('-', '/')} 終値</small>}
                </div>
                <div className="num divnum">
                  {s.income != null ? (
                    <>
                      <b>年 {yenInt(s.income)}</b>
                      <small>
                        {s.dividendSource === '手入力'
                          ? '手入力'
                          : s.dividendSource === 'CSV'
                            ? 'CSV'
                            : '予想'}{' '}
                        {money(s.dps)}/株
                      </small>
                      {s.yld != null && <small>{pct(s.yld)}</small>}
                    </>
                  ) : s.actual ? (
                    <>
                      <ActualDividend s={s} />
                      {(s.disclosure || s.latestForecast) && <small>年間予想未定</small>}
                    </>
                  ) : (
                    <>
                      <b>
                        {s.disclosure || s.latestForecast
                          ? '年間予想未定'
                          : !annualEligible(s)
                            ? '対象外'
                            : !dividends.loaded || dividends.running
                              ? '確認中…'
                              : 'データなし'}
                      </b>
                      <small>{annualEligible(s) ? '年間配当' : '自動取得'}</small>
                    </>
                  )}
                  {s.latestForecast && (
                    <small className="quote-source" title={s.latestForecast.published + ' 開示'}>
                      {s.dividendSource === 'ZENITH Code' ? 'ZENITH' : s.dividendSource}{' '}
                      {periodName(s.latestForecast.period)}
                    </small>
                  )}
                  {s.disclosure && (
                    <a href={s.disclosure.url} target="_blank" rel="noreferrer">
                      {periodName(s.disclosure.period)} ↗
                    </a>
                  )}
                </div>
                <div className="stock-actions">
                  <button
                    className="icon"
                    aria-label={s.code + ' を編集'}
                    onClick={() => open('holding', s.code)}
                  >
                    <Pencil size={17} />
                  </button>
                  <CompareToggle code={s.code} />
                </div>
              </div>
            ))}
            {dividends.canCheck && (
              <div className="divsync">
                <small role="status">
                  {dividends.status ||
                    '年間配当実績はEDINETの開示を参照。株式分割等で現在の1株あたりの額と異なる場合があります。'}
                </small>
                <div className="split">
                  <button className="link" disabled={dividends.running} onClick={dividends.refresh}>
                    配当実績を更新
                  </button>
                  <button className="link" onClick={() => open('settings')}>
                    出典・データ設定
                  </button>
                </div>
              </div>
            )}
          </div>
          <PortfolioRisk />
          <ThemeAllocation />
          <div className="panel padded" id="sector-allocation" tabIndex={-1}>
            <div className="split alloc-head">
              <h2>業種別の構成</h2>
              <div className="switch">
                {['value', 'income', 'count'].map((k, i) => (
                  <button key={k} className={key === k ? 'on' : ''} onClick={() => toggle(k)}>
                    {['評価額', '配当金', '銘柄数'][i]}
                  </button>
                ))}
              </div>
            </div>
            <div className="alloc">
              <div
                className="ring"
                style={{ background: p[key] ? 'conic-gradient(' + stops.join(',') + ')' : '#e9eaf4' }}
              >
                <div>
                  <strong>{groups.length}</strong>業種
                </div>
              </div>
              <div className="legend">
                {groups.map((g, i) => {
                  const share = p[key] ? (g[key] / p[key]) * 100 : null
                  return (
                    <div className="line" key={g.sector}>
                      <i style={{ background: colors[i % colors.length] }} />
                      <span>
                        {g.sector} {key !== 'count' && <small>{g.count}銘柄</small>}
                      </span>
                      <span>{key === 'count' ? g.count + '銘柄' : yenInt(g[key])}</span>
                      <b className={key !== 'count' && prefs.cap && share > prefs.cap ? 'warm' : ''}>
                        {pct(share, 1)}
                      </b>
                    </div>
                  )
                })}
              </div>
            </div>
            {p[key] > 0 && groups[0][key] / p[key] > (key === 'count' ? 30 : prefs.cap || 30) / 100 && (
              <div className="warning">
                {groups[0].sector}が{{ income: '配当金', value: '評価額', count: '銘柄数' }[key]}の
                {pct((groups[0][key] / p[key]) * 100, 1)}を占めています。
              </div>
            )}
          </div>
          <p className="footnote">
            期中購入の場合も1年分に換算した税引前の配当。株式分割後は保有株数の確認が必要です。
          </p>
        </>
      )}
    </>
  )
}
const icons = [ShieldCheck, Scale, TrendingUp]
export function Suggest() {
  const { p, prefs, update, open, stocks, go, prefState } = useApp()
  const [base, setBase] = useState(prefState)
  const [form, edit] = useState({ ...prefs, goal: null, scope: 'all' }),
    [result, setResult] = useState(null)
  function field(k, v) {
    edit({ ...form, [k]: v })
  }
  const args = (t) => ({ value: form[t], onChange: (e) => field(t, e.target.value) })
  const unverified = []
  const rows = result ? recommend(stocks, p, result, undefined, unverified) : []
  async function submit(e) {
    e.preventDefault()
    if (form.goal == null) return
    const options = {
      budget: +form.budget,
      unit: +form.unit,
      max: +form.max,
      cap: +form.cap,
      exclude: form.exclude,
    }
    if (!(await update(options, base))) return
    setBase({ ...base, prefs: { ...base.prefs, ...options } })
    setResult({ ...options, scope: form.scope, goal: form.goal })
    window.scrollTo(0, 0)
  }
  const restart = () => {
    field('goal', null)
    setResult(null)
    window.scrollTo(0, 0)
  }
  return (
    <div className="narrow">
      <div className="pagehead">
        <h1>次の買い候補</h1>
        {result && (
          <button className="secondary" onClick={restart}>
            <RotateCcw size={15} />
            条件を変更
          </button>
        )}
      </div>
      <UniverseBar />
      {(p.missing > 0 || p.missingPrice > 0) && (
        <p className="hint">
          未入力の株価・配当がある項目は、業種別の銘柄数の比率で分散を評価します。金額の上限判定には全銘柄の株価・配当が必要です。{' '}
          <button type="button" className="link" onClick={() => go('portfolio')}>
            保有銘柄を編集
          </button>
        </p>
      )}
      {!result ? (
        <form onSubmit={submit} className="panel padded stack">
          <div className="split">
            <b>
              保有 {p.positions.length}銘柄　{Object.keys(p.groups).length}業種
            </b>
            <button type="button" className="link" onClick={() => open('holding')}>
              <Plus size={16} />
              保有株を追加
            </button>
          </div>
          {!p.count && (
            <div className="hint">
              保有株を登録すると、購入後の評価額と配当収入の分散も考慮します。未登録でも診断できます。
            </div>
          )}
          <h2>今回は何を重視しますか？</h2>
          <div className="goals">
            {objectives.map((text, i) => {
              const Icon = icons[i]
              return (
                <button
                  key={text}
                  type="button"
                  aria-pressed={form.goal === i}
                  className={form.goal === i ? 'on' : ''}
                  onClick={() => field('goal', i)}
                >
                  <Icon />
                  <b>{text}</b>
                  <span>
                    {
                      [
                        '減配が少なく、下落幅を抑えた銘柄',
                        '配当収入と利益の伸びを両立',
                        '利回りが上がった成長株の押し目',
                      ][i]
                    }
                  </span>
                </button>
              )
            })}
          </div>
          <div className="fields">
            <label>
              追加予算（円）
              <input
                type="number"
                required
                min="1"
                max="10000000000"
                step="1"
                inputMode="numeric"
                {...args('budget')}
              />
            </label>
            <label>
              購入単位
              <select {...args('unit')}>
                <option value="100">100株ずつ</option>
                <option value="1">1株ずつ（単元未満株）</option>
              </select>
            </label>
          </div>
          <div className="fields">
            <label>
              候補の範囲
              <select {...args('scope')}>
                <option value="all">新規購入と買い増し</option>
                <option value="new">新規購入のみ</option>
                <option value="held">買い増しのみ</option>
              </select>
            </label>
            <label>
              最大保有銘柄数
              <input type="number" min="0" max="9999" placeholder="0で無制限" {...args('max')} />
            </label>
          </div>
          <details>
            <summary>
              業種の分散条件 {form.cap > 0 ? '・上限' + form.cap + '%' : ''}{' '}
              {form.exclude.length ? '・' + form.exclude.length + '業種除外' : ''}
            </summary>
            <label>
              購入する業種の上限（評価額・配当収入）
              <select {...args('cap')}>
                {[0, 10, 15, 20, 25, 30, 40, 50, 70].map((n) => (
                  <option key={n} value={n}>
                    {n ? n + '%' : '上限なし'}
                  </option>
                ))}
              </select>
            </label>
            <p className="subtle">
              予算と業種の上限を両方満たす株数を計算します。候補から外す業種も選べます。
            </p>
            <div className="chips">
              {sectors.map((s) => (
                <button
                  key={s}
                  type="button"
                  className={form.exclude.includes(s) ? 'on' : ''}
                  onClick={() =>
                    field(
                      'exclude',
                      form.exclude.includes(s) ? form.exclude.filter((x) => x !== s) : [...form.exclude, s],
                    )
                  }
                >
                  {s}
                </button>
              ))}
            </div>
          </details>
          <button className="primary full" disabled={form.goal == null}>
            <Radar size={19} />
            {form.goal == null ? '投資目的を選択してください' : '買い候補を見る'}
          </button>
        </form>
      ) : (
        <>
          <div className="split resulttitle">
            <b>
              {objectives[result.goal]}重視　{money(result.budget)}・{result.unit}株単位
            </b>
            <button className="link" onClick={() => open('method')}>
              評価基準
            </button>
          </div>
          {unverified.length > 0 && (
            <details className="panel padded">
              <summary>安定性の必須データが不足　{fmt(unverified.length)}銘柄</summary>
              <p>下記の項目を確認できないため、候補から外しています。先頭10銘柄を表示します。</p>
              {unverified.slice(0, 10).map((item) => (
                <p key={item.code}>
                  <button className="link" onClick={() => open('detail', item.code)}>
                    {item.name}
                  </button>
                  　{item.missing.join('・')}
                </p>
              ))}
            </details>
          )}
          {p.positions.some((s) => s.manualPrice || s.dividendSource === '手入力') && (
            <p className="subtle">
              保有評価は手入力を優先します。新規購入分の試算には銘柄一覧の株価・配当を使います。
            </p>
          )}
          {rows.some((s) => s.sim.concentrated) && (
            <p className="subtle">現在の構成比が30%を超える業種は、ほかの業種の後に表示します。</p>
          )}
          {!rows.length ? (
            <div className="panel">
              <Empty action={restart} label="条件を見直す">
                {result.cap && (p.missingPrice || p.missing)
                  ? '業種上限を判定できません。未入力の株価・配当を登録するか、条件を「上限なし」にしてください。'
                  : '今回は見送り。予算・保有上限・業種・業績条件を満たす候補がありません。'}
              </Empty>
            </div>
          ) : (
            rows.slice(0, 10).map((s, i) => {
              const t = s.sim
              return (
                <div key={s.code} className="panel padded result">
                  <div className="split">
                    <span className="kicker">
                      <span className="badge">{i + 1}位</span>
                      {t.held ? '買い増し' : t.group ? '新規・保有業種' : '新規・未保有業種'}
                    </span>
                    <small>評価対象 {s.detail.available}点分を換算</small>
                  </div>
                  <div className="split">
                    <div className="inline">
                      <Identity s={s} />
                      <div className="stock-actions">
                        <Favorite code={s.code} />
                        <CompareToggle code={s.code} />
                      </div>
                    </div>
                    <DonutScore value={s.detail.total} />
                  </div>
                  {notes[s.code] && <p className="candidate-business">{notes[s.code]}</p>}
                  <p className="good">
                    {s.opportunity
                      ? '利回りが比較時点の' + fmt(s.mult) + '倍。予想PERも低下。'
                      : result.goal === 0
                        ? '非減配 ' + s.noCut + '年以上、予想配当性向 ' + pct(s.payout, 1) + '。'
                        : '予想利回り ' +
                          pct(s.yld) +
                          '、予想EPS成長率 ' +
                          (s.estimated ? '概算 ' : '') +
                          signed(s.epsYoY) +
                          '。'}
                    {p.count > 0 && !t.group && ' 新しい業種に分散できます。'}
                  </p>
                  <div className="stats">
                    <Metric title="購入株数" value={fmt(t.qty) + '株'} info={money(t.cost)} />
                    <Metric title="年間配当の増加" value={'+' + yenInt(t.inc)} color="up" />
                    <Metric
                      title="全体の利回り"
                      value={pct(t.afterYield)}
                      info={p.count ? '現在 ' + pct(p.rate) : '購入後'}
                    />
                  </div>
                  {(p.missingPrice > 0 || p.missing > 0) && (
                    <div className="line split">
                      {s.sector}の銘柄数比率
                      <b>
                        {pct(t.countNow, 1)} → {pct(t.countAfter, 1)}
                      </b>
                    </div>
                  )}
                  {p.missingPrice === 0 && (
                    <div className="line split">
                      {s.sector}の評価額比率{' '}
                      <b>
                        {pct(t.nowValue, 1)} → {pct(t.valueShare, 1)}
                      </b>
                    </div>
                  )}
                  {p.missing === 0 && (
                    <div className="line split">
                      {s.sector}の配当収入比率{' '}
                      <b>
                        {pct(t.nowIncome, 1)} → {pct(t.incomeShare, 1)}
                      </b>
                    </div>
                  )}
                  {t.limited && (
                    <p className="subtle">業種の上限 {result.cap}% に合わせて購入株数を調整しました。</p>
                  )}
                  {s.draw <= -30 && (
                    <p className="warning">
                      高値比 {signed(s.draw)}。下落要因と直近の業績見通しを確認してください。
                    </p>
                  )}
                  {p.value > 0 && Math.max(t.incomeShare, t.valueShare) > 30 && (
                    <p className="warning">購入後はこの業種への集中に注意してください。</p>
                  )}
                  <button className="link" onClick={() => open('detail', s.code)}>
                    詳細とリスクを確認 <ChevronRight size={15} />
                  </button>
                </div>
              )
            })
          )}
          <p className="footnote">
            対象 {stocks.length}銘柄のうち条件に合う{rows.length}
            件から最大10件を表示。各候補を単独購入した試算です。未定配当・税・手数料を除きます。株価上昇や収益を保証するものではありません。
          </p>
        </>
      )}
    </div>
  )
}
