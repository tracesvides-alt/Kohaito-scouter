import { RiskBadge, RiskDetail, RiskFilter } from './DividendRisk.jsx'
import { matchesRisk, riskFilters } from './dividendRisk.js'
import { CompareToggle } from './Compare.jsx'
import { ThemeFilter, ThemePanel } from './ThemePanel.jsx'
import { themes, matchesThemes, toggleTag, describeThemeFilter, themeQuery } from './themes.js'
import { DividendPolicy } from './DividendPolicy.jsx'
import { policyFilters, matchesPolicy, policyBadge } from './dividendPolicy.js'
import { CompanyProfile } from './CompanyProfile.jsx'
import { rankValue as valueOf, compareRows, tabSort, meetsThreshold } from './rankViews.js'
import { lookup } from './directory.js'
import { closeSource } from './closePrices.js'
import { UniverseBar } from './Universe.jsx'
import React, { useState, useMemo, useRef, useSyncExternalStore } from 'react'
import {
  Search,
  SlidersHorizontal,
  ArrowUpDown,
  ArrowDown,
  ArrowUp,
  Plus,
  ExternalLink,
  Info,
  Bell,
  CalendarDays,
  ChevronDown,
} from 'lucide-react'
import {
  Feature,
  Identity,
  Favorite,
  DonutScore,
  DivChart,
  Empty,
  Dialog,
  Metric,
  match,
  useApp,
  fmt,
  money,
  pct,
  signed,
  tone,
} from './ui.jsx'
import { dividendGrowth, growthPeriods } from './incomeGrowth.js'
import { sectors, objectives, categories, weights, yieldOnCost } from './finance.js'

const tabs = ['総合', '高配当', '連続増配', '成長株の押し目']
const cols = {
  score: 'スコア',
  risk: '減配危険度',
  price: '株価',
  yld: '配当利回り',
  last: '実績配当',
  streak: '連続増配',
  growth: '3年増配率',
  payout: '配当性向',
  epsYoY: 'EPS成長率',
  profitYoY: '純利益成長率',
  hike: '予想増配率',
  draw: '高値比',
  monthChange: '1か月騰落率',
  pe: 'PER',
}
function Yield({ s }) {
  const y = s.displayYield
  if (!y) return <b className="yield-missing">—</b>
  return (
    <b className={'yield-value' + (y.basis === '期末参考' ? ' historical' : '')}>
      <span>{y.basis}</span>
      {pct(y.value)}
    </b>
  )
}
function subtitle(s, sort) {
  if (sort === 'dip') {
    if (s.candidate || s.opportunity) return '該当 ・ ' + signed(s.draw)
    if (s.draw != null) return '高値比 ' + signed(s.draw)
    if (s.monthChange != null) return '1か月 ' + signed(s.monthChange)
    return '高値未取得'
  }
  if (sort !== 'score' && sort !== 'yld') return cols[sort] + ' ' + shown(s, sort)
  const y = s.displayYield
  if (s.closeDate && y?.basis !== '最新期') return money(s.price)
  if (y?.basis === '期末参考') return y.date.slice(0, 7).replace('-', '/') + '期'
  if (y?.basis === '最新期') return y.date.replaceAll('-', '/')
  if (!y)
    return s.price > 0 ? '配当要確認' : s.annual?.last != null || s.dps != null ? '株価未取得' : 'データ不足'
  return money(s.price)
}
function shown(s, key) {
  const v = valueOf(s, key)
  if (v == null) return '—'
  const tag = s[key] == null ? '実 ' : key === 'epsYoY' && s.estimated ? '≈' : ''
  if (key === 'price' || key === 'last') return money(v)
  if (key === 'streak') return v + '年' + (s.minStreak ? '+' : '')
  if (key === 'pe') return tag + fmt(v) + '倍'
  if (key === 'payout' || key === 'yld') return tag + pct(v, key === 'payout' ? 1 : 2)
  return tag + signed(v)
}
function ScoreBadge({ s }) {
  if (s.score == null) return <span className="score-badge pending">未採点</span>
  return (
    <span className={'score-badge' + (s.label === '暫定' ? ' partial' : '')}>
      <DonutScore value={s.score} />
      <small>{s.label}</small>
    </span>
  )
}
const pageSize = 50
const smallScreen = window.matchMedia('(max-width: 760px)')
function subscribeScreen(change) {
  smallScreen.addEventListener('change', change)
  return () => smallScreen.removeEventListener('change', change)
}

const blank = {
  tags: [],
  allTags: false,
  themeRole: '',
  policy: '',
  risk: '',
  score: '',
  complete: false,
  domestic: false,
  sector: '',
  min: '',
  max: '',
  years: '',
  profitable: false,
  current: false,
  forward: false,
  safe: false,
  perSector: false,
}
function Filter({ filter, set, close }) {
  const { ranking } = useApp()
  const counts = useMemo(
    () =>
      Object.fromEntries(
        Object.keys(policyFilters).map((key) => [
          key,
          ranking.rows.filter((s) => matchesPolicy(s.returnPolicy, key)).length,
        ]),
      ),
    [ranking.rows],
  )
  const [f, edit] = useState(filter)
  return (
    <Dialog title="絞り込み条件" close={close}>
      <form
        className="stack"
        onSubmit={(e) => {
          e.preventDefault()
          set(f)
          close()
        }}
      >
        <label>
          東証33業種
          <select value={f.sector} onChange={(e) => edit({ ...f, sector: e.target.value })}>
            <option value="">すべての業種</option>
            {sectors.map((s) => (
              <option key={s}>{s}</option>
            ))}
          </select>
        </label>
        <ThemeFilter value={f} edit={edit} />
        <label>
          株主還元方針
          <select
            aria-label="株主還元方針"
            value={f.policy}
            onChange={(e) => edit({ ...f, policy: e.target.value })}
          >
            <option value="">指定なし（未確認を含む）</option>
            {Object.entries(policyFilters).map(([key, title]) => (
              <option key={key} value={key}>
                {title}（{counts[key]}社）
              </option>
            ))}
          </select>
          <small>件数はランキング全体のうち、企業開示を確認した銘柄です。</small>
        </label>
        <RiskFilter value={f.risk} onChange={(risk) => edit({ ...f, risk })} />
        <div className="fields">
          {[
            ['score', '最低スコア（点）'],
            ['min', '最低利回り（%）'],
            ['max', '配当性向の上限（%）'],
            ['years', '連続増配（年以上）'],
          ].map(([key, text]) => (
            <label key={key}>
              {text}
              <input
                type="number"
                placeholder="指定なし"
                min="0"
                max={key === 'score' ? 100 : undefined}
                step={key === 'years' || key === 'score' ? 1 : 0.01}
                value={f[key]}
                onChange={(e) => edit({ ...f, [key]: e.target.value })}
              />
            </label>
          ))}
        </div>
        {[
          ['current', '終値ベースの利回りのみ（期末参考を除く）'],
          ['forward', '予想利回りのみ'],
          ['domestic', '東証3市場の国内普通株のみ'],
          ['complete', '暫定・未採点を除く'],
          ['profitable', 'EPS・純利益がともに成長（実績含む）'],
          ['safe', '減配・配当性向100%超などを除く'],
          ['perSector', '各業種の上位1銘柄のみ'],
        ].map(([key, text]) => (
          <label className="check" key={key}>
            <input
              type="checkbox"
              checked={f[key]}
              onChange={(e) => edit({ ...f, [key]: e.target.checked })}
            />
            {text}
          </label>
        ))}
        <div className="actions">
          <button className="secondary" type="button" onClick={() => edit(blank)}>
            リセット
          </button>
          <button className="primary">適用する</button>
        </div>
      </form>
    </Dialog>
  )
}
export function Explore({ favorites = false }) {
  const { stocks, ranking, all, prefs, go, open, universe, themeIndex } = useApp(),
    [tab, setTab] = useState(0),
    [strict, restrict] = useState(false),
    [q, query] = useState(''),
    [filter, setFilter] = useState(blank),
    [show, filters] = useState(false),
    [sort, order] = useState('score'),
    [reverse, rev] = useState(false),
    [page, setPage] = useState(0)
  const mobile = useSyncExternalStore(subscribeScreen, () => smallScreen.matches)
  const list = useRef(null)
  const searching = !favorites && !!q.trim()
  const found = useMemo(() => (searching ? lookup(all, q) : []), [all, q, searching])
  function setOrder(k) {
    order(k)
    rev(sort === k ? !reverse : false)
    setPage(0)
  }
  const keyword = themeQuery(q)
  const LookupBox = keyword ? 'details' : 'div'
  const count = Object.keys(filter).filter((k) =>
    k === 'tags' ? filter.tags.length : k !== 'allTags' && filter[k],
  ).length
  const highlight = keyword ? [keyword, ...filter.tags] : filter.tags
  const { data, hitCount } = useMemo(() => {
    let data = ranking.rows.filter(
      (s) =>
        (!favorites || prefs.favs.includes(s.code)) &&
        (keyword
          ? matchesThemes(themeIndex.byCode.get(s.code), { tags: [keyword], themeRole: filter.themeRole })
          : match(s, q)) &&
        matchesThemes(themeIndex.byCode.get(s.code), filter) &&
        matchesPolicy(s.returnPolicy, filter.policy) &&
        matchesRisk(s.risk, filter.risk) &&
        (!filter.sector || s.sector === filter.sector) &&
        (!filter.min ||
          (s.displayYield && s.displayYield.basis !== '期末参考' && s.displayYield.value >= +filter.min)) &&
        (!filter.current || (s.displayYield && s.displayYield.basis !== '期末参考')) &&
        (!filter.forward || s.displayYield?.basis === '予想') &&
        (!filter.score || (s.score != null && s.score >= +filter.score)) &&
        (!filter.domestic || !s.otherMarket) &&
        (!filter.complete || s.evaluation.available >= 40) &&
        (!filter.max || (valueOf(s, 'payout') != null && valueOf(s, 'payout') <= +filter.max)) &&
        (!filter.years || (s.streak != null && s.streak >= +filter.years)) &&
        (!filter.profitable || (valueOf(s, 'epsYoY') > 0 && valueOf(s, 'profitYoY') > 0)) &&
        (!filter.safe || s.eligible),
    )
    const hits = tab ? data.filter((s) => meetsThreshold(s, tab)) : data
    const hitCount = filter.perSector ? new Set(hits.map((s) => s.sector)).size : hits.length
    if (strict) data = hits
    data.sort((a, b) => compareRows(a, b, sort, reverse))
    if (filter.perSector) {
      const seen = new Set()
      data = data.filter((s) => !seen.has(s.sector) && seen.add(s.sector))
    }
    return { data, hitCount }
  }, [ranking.rows, favorites, prefs.favs, q, filter, tab, strict, sort, reverse, themeIndex, keyword])
  const pages = Math.ceil(data.length / pageSize)
  const current = Math.max(0, Math.min(page, pages - 1))
  const visible = data.slice(current * pageSize, (current + 1) * pageSize)
  function jump(next) {
    setPage(next)
    list.current?.scrollIntoView({ block: 'start' })
    list.current?.focus({ preventScroll: true })
  }
  const featured =
    ranking.rows.find((s) => s.opportunity) ??
    ranking.rows.filter((s) => s.eligible).sort((a, b) => b.score - a.score)[0]
  const dates = stocks.map((s) => s.date).sort()
  const clear = () => {
    query('')
    setFilter(blank)
    setTab(0)
    restrict(false)
    order('score')
    rev(false)
    setPage(0)
  }
  return (
    <>
      <div className="pagehead">
        <h1>{favorites ? 'お気に入り' : '銘柄を探す'}</h1>
        <button className="date" onClick={() => open('settings')}>
          <CalendarDays size={16} />
          {stocks.every((s) => s.source === 'snapshot') && ranking.date
            ? ranking.date.replaceAll('-', '/') + ' 収録'
            : dates[0] !== dates.at(-1)
              ? '複数の基準日'
              : dates[0]?.replaceAll('-', '/') +
                (stocks.every((s) => s.source === 'snapshot') ? ' 固定' : ' 時点')}
          <ChevronDown size={15} />
        </button>
      </div>
      {!favorites && <UniverseBar />}
      {!favorites && <Feature s={featured} />}
      <section className="panel listing">
        <div className="listtop">
          <h2>
            {favorites ? '登録銘柄' : keyword ? 'テーマ検索' : searching ? '銘柄検索' : '銘柄ランキング'}
            <span className="count">
              {(searching && !keyword ? found.length : data.length).toLocaleString('ja-JP')}銘柄
            </span>
          </h2>
          <div className="tools">
            <label className="search">
              <Search />
              <input
                aria-label="銘柄を検索"
                placeholder={favorites ? 'お気に入りを検索' : '銘柄・コード・テーマ'}
                type="search"
                value={q}
                onChange={(e) => {
                  query(e.target.value)
                  setPage(0)
                }}
              />
            </label>
            <button className={'secondary filter ' + (count ? 'accent' : '')} onClick={() => filters(true)}>
              <SlidersHorizontal size={17} />
              絞り込み{count > 0 && ' ' + count}
            </button>
          </div>
        </div>
        <div className="theme-shortcuts" role="group" aria-label="先進テーマで絞り込み">
          <strong>先進テーマ</strong>
          {['ai', 'robot', 'chip', 'space'].map((id) => (
            <button
              key={id}
              aria-pressed={keyword === id || filter.tags.includes(id)}
              onClick={() => {
                if (keyword === id) {
                  query('')
                  if (filter.tags.includes(id)) setFilter(toggleTag(filter, id))
                } else setFilter(toggleTag(filter, id))
                setPage(0)
              }}
            >
              {themes[id]}
            </button>
          ))}
          <button className="more-themes" onClick={() => filters(true)}>
            全テーマ
          </button>
        </div>
        {searching && (!keyword || found.length > 0) && (
          <LookupBox key={keyword || 'ordinary'} className="quicksearch">
            {keyword && <summary>銘柄名で一致した{fmt(found.length)}件から保有登録</summary>}
            <div className="split">
              <b>保有銘柄に登録</b>
            </div>
            {found.slice(0, 4).map((x) => (
              <button key={x.code} className="split lookuprow" onClick={() => open('holding', x.code)}>
                <span>
                  <b>{x.name}</b>
                  <small>
                    {x.code}　{x.sector}
                  </small>
                </span>
                <span className="register">
                  {prefs.hold[x.code] ? (
                    '保有を編集'
                  ) : (
                    <>
                      <Plus size={15} />
                      保有に追加
                    </>
                  )}
                </span>
              </button>
            ))}
            {!found.length && <p>銘柄コードでも検索できます。一覧にない銘柄は手入力してください。</p>}
            {(found.length > 4 || !found.length) && (
              <button className="link" onClick={() => open('holding', null, q)}>
                {found.length ? '検索結果をすべて見る' : '手入力で登録する'}
              </button>
            )}
          </LookupBox>
        )}
        {searching && (
          <div className="analysis-result">
            {keyword ? '「' + themes[keyword] + '」の関連銘柄' : 'ランキングの検索結果'}　{data.length}件
          </div>
        )}
        <div className="rank-controls">
          <div className="rank-goals" role="group" aria-label="スコアの評価軸">
            {objectives.map((label, i) => (
              <button
                key={label}
                aria-pressed={ranking.goal === i}
                onClick={() => {
                  ranking.choose(i)
                  order(tabSort[tab])
                  rev(false)
                  setPage(0)
                }}
              >
                {label}
              </button>
            ))}
          </div>
          <div className="yield-tools">
            <button className="rank-note" onClick={() => open('method')}>
              「期末参考」は決算期末の概算利回り <Info size={14} />
            </button>
            <button className="link" onClick={() => open('yields')}>
              {universe.busy && universe.quickMode
                ? '利回りの進捗'
                : universe.yieldJob
                  ? '利回り取得を再開'
                  : '利回りだけ更新'}
            </button>
          </div>
          <div className="yield-tools policy-tools">
            <small>
              株主還元方針　要約 {fmt(ranking.policyCount)} / {fmt(ranking.rows.length)}銘柄
            </small>
            <button className="link" onClick={() => open('policies')}>
              {universe.busy && universe.policyMode ? '方針の進捗' : '方針を一括取得'}
            </button>
          </div>
        </div>
        <div className="tabbar">
          {tabs.map((t, i) => (
            <button
              key={t}
              className={tab === i ? 'active' : ''}
              aria-pressed={tab === i}
              onClick={() => {
                setTab(i)
                restrict(false)
                rev(false)
                order(tabSort[i])
                setPage(0)
              }}
            >
              {t}
            </button>
          ))}
          <button className="about" onClick={() => open('method')}>
            <Info size={15} />
            スコアの見方
          </button>
        </div>
        {tab > 0 && (
          <div className="rank-scope">
            <div className="scope-switch" role="group" aria-label="ランキングの対象">
              <button
                aria-pressed={!strict}
                onClick={() => {
                  restrict(false)
                  setPage(0)
                }}
              >
                全銘柄
              </button>
              <button
                aria-pressed={strict}
                onClick={() => {
                  restrict(true)
                  setPage(0)
                }}
              >
                {['', '3%以上のみ', '5年以上のみ', '押し目条件のみ'][tab]} ・ {fmt(hitCount)}件
              </button>
            </div>
            <small>
              {
                [
                  null,
                  '利回りあり ' +
                    fmt(data.filter((s) => s.displayYield).length) +
                    '件（期末参考 ' +
                    fmt(data.filter((s) => s.displayYield?.basis === '期末参考').length) +
                    '件）。期末参考は後ろにまとめ、利回りの下限判定から除外します。',
                  '「+」は確認できた年数以上の連続増配を示します。',
                  '高値から25%以上下落し、利益成長・予想利回り1.5%以上などの条件を満たす銘柄を優先。高値がない場合は1か月の騰落率を参考表示します。',
                ][tab]
              }
            </small>
          </div>
        )}
        {!!count && (
          <div className="desc">
            {[
              describeThemeFilter(filter),
              filter.sector,
              policyFilters[filter.policy],
              filter.risk && '減配危険度　' + riskFilters[filter.risk],
            ]
              .filter(Boolean)
              .join(' ・ ') || '条件を適用中'}
            <button onClick={clear}>条件を解除</button>
          </div>
        )}
        {(sort === 'risk' || filter.risk) && (
          <div className="risk-caption">
            {!ranking.loading && (
              <strong>
                全体で{fmt(ranking.riskCount)} / {fmt(ranking.rows.length)}銘柄を採点　
              </strong>
            )}
            減配危険度は高いほど要注意。減配予想は別枠です。判定保留には点数を付けません。
          </div>
        )}
        <div className="sortmobile">
          <select aria-label="並び順" value={sort} onChange={(e) => setOrder(e.target.value)}>
            {tab === 3 && <option value="dip">押し目順</option>}
            {Object.entries(cols).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
          <button
            onClick={() => {
              rev(!reverse)
              setPage(0)
            }}
          >
            <ArrowUpDown size={14} />
            {reverse ? '昇順' : '降順'}
          </button>
          <button className="link" onClick={() => open('method')}>
            評価基準
          </button>
        </div>
        {data.length > 0 ? (
          <div className="scroll" ref={list} tabIndex={-1}>
            {!mobile ? (
              <table className="stocktable">
                <thead>
                  <tr>
                    <th>銘柄名 / 業種</th>
                    {Object.entries(cols).map(([key, title]) => (
                      <th key={key}>
                        <button className={sort === key ? 'active' : ''} onClick={() => setOrder(key)}>
                          {title}
                          {sort === key ? reverse ? <ArrowUp /> : <ArrowDown /> : <ArrowUpDown />}
                        </button>
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {visible.map((s) => (
                    <tr key={s.code} onClick={() => open('detail', s.code)}>
                      <td>
                        <div className="inline">
                          <div className="stock-actions">
                            <Favorite code={s.code} />
                            <CompareToggle code={s.code} />
                          </div>
                          <Identity s={s} highlight={highlight} badge={policyBadge(s.returnPolicy)} />
                        </div>
                      </td>
                      <td>
                        <ScoreBadge s={s} />
                      </td>
                      <td className="risk-column">
                        <RiskBadge risk={s.risk} />
                        {s.risk.actualCut && <small className="cut-text">直近減配</small>}
                      </td>
                      <td>{money(s.price)}</td>
                      <td className="yield">
                        <Yield s={s} />
                        {s.displayYield?.basis === '最新期' && (
                          <small>{s.displayYield.date.replaceAll('-', '/')}</small>
                        )}
                        {s.displayYield?.basis === '期末参考' && (
                          <small>{s.displayYield.date.slice(0, 7).replace('-', '/')}期</small>
                        )}
                      </td>
                      <td>
                        {money(s.displayYield?.adjusted ?? s.last ?? s.annual?.last)}
                        {s.displayYield?.factor && <small>分割調整後</small>}
                      </td>
                      <td>{s.streak == null ? '—' : s.streak + '年' + (s.minStreak ? '+' : '')}</td>
                      <td className={tone(s.growth)}>{signed(s.growth)}</td>
                      <td>{shown(s, 'payout')}</td>
                      <td className={tone(valueOf(s, 'epsYoY'))}>{shown(s, 'epsYoY')}</td>
                      <td className={tone(valueOf(s, 'profitYoY'))}>{shown(s, 'profitYoY')}</td>
                      <td className={tone(s.hike)}>{signed(s.hike)}</td>
                      <td>{signed(s.draw)}</td>
                      <td>{signed(s.monthChange)}</td>
                      <td>{shown(s, 'pe')}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : (
              <div className="mobilelist">
                {visible.map((s) => (
                  <div className="mobileitem" key={s.code} onClick={() => open('detail', s.code)}>
                    <div className="inline">
                      <div className="stock-actions">
                        <Favorite code={s.code} />
                        <CompareToggle code={s.code} />
                      </div>
                      <Identity s={s} highlight={highlight} badge={policyBadge(s.returnPolicy)} />
                    </div>
                    <div className="num">
                      <Yield s={s} />
                      {sort !== 'risk' && <small>{subtitle(s, sort)}</small>}
                      <RiskBadge risk={s.risk} compact={sort !== 'risk'} />
                      {s.risk.actualCut && <small className="cut-text">直近減配</small>}
                    </div>
                    <ScoreBadge s={s} />
                  </div>
                ))}
              </div>
            )}
          </div>
        ) : searching && found.length ? (
          <p className="unranked">
            {found.some((s) => ranking.byCode.has(s.code))
              ? '今の絞り込み条件に合う分析銘柄はありません。'
              : '採点の対象は国内普通株です。保有登録は上の検索結果からできます。'}{' '}
            <button className="link" onClick={() => open('settings')}>
              データ設定
            </button>
          </p>
        ) : (
          <Empty
            action={favorites && !prefs.favs.length ? () => go('home') : clear}
            label={favorites && !prefs.favs.length ? '銘柄を探す' : '条件をリセット'}
          >
            {favorites && !prefs.favs.length
              ? '星をタップすると、ここに銘柄を保存できます。'
              : '該当する銘柄はありません。'}
          </Empty>
        )}
        {pages > 1 && (
          <div className="ranking-pages">
            <button disabled={!current} onClick={() => jump(current - 1)}>
              前へ
            </button>
            <select value={current} aria-label="表示する順位" onChange={(e) => jump(+e.target.value)}>
              {Array.from({ length: pages }, (_, i) => (
                <option key={i} value={i}>
                  {fmt(i * pageSize + 1)}〜{fmt(Math.min(data.length, (i + 1) * pageSize))}件目
                </option>
              ))}
            </select>
            <button disabled={current >= pages - 1} onClick={() => jump(current + 1)}>
              次へ
            </button>
          </div>
        )}
      </section>
      <div className="footnote">
        ※は公表資料の関連語から自動抽出したテーマです。タグがない銘柄の調査状況は詳細で確認できます。利回りは税引前。期末参考は当時の単体配当性向とPERから計算した概算です。「実」は決算実績、≈
        は前期EPSを逆算した概算値。
        <button className="link" onClick={() => open('settings')}>
          データの出典・更新
        </button>
      </div>
      {show && (
        <Filter
          filter={filter}
          set={(value) => {
            setPage(0)
            setFilter(value)
          }}
          close={() => filters(false)}
        />
      )}
    </>
  )
}
export function Detail({ s, close }) {
  const { prefs, open, notify, update, ranking, prefState } = useApp()
  const [base, setBase] = useState(prefState)
  async function saveTarget(value) {
    const targets = { ...base.prefs.targets }
    if (value == null) delete targets[s.code]
    else targets[s.code] = value
    if (!(await update({ targets }, base))) return false
    setBase({ ...base, prefs: { ...base.prefs, targets } })
    return true
  }
  const [growth, setGrowth] = useState(5),
    [target, setTarget] = useState(String(prefs.targets[s.code] || 4))
  const { evaluation: d, annual: a } = s
  const goal = ranking.goal
  const actualOnly = s.source === 'annual'
  const priceOnly = s.source === 'market-close' && !s.filingUrl
  const ref = s.refDate ? '比較日 ' + s.refDate : s.source === 'csv' ? 'CSVの基準値' : '過去3年中央値'
  const goalPrice = +target > 0 && s.dps > 0 ? (s.dps * 100) / +target : null
  return (
    <Dialog title="銘柄詳細" close={close} wide>
      <div className="split">
        <div>
          <h2>
            {s.name} <Favorite code={s.code} />
          </h2>
          <small>
            {s.code}　{s.otherMarket && s.otherMarket + ' ・ '}
            {s.sector}
            {s.sectorRank && ' 内 ' + s.sectorRank + '位 / ' + s.sectorSize + '銘柄'}
            {s.date && (
              <span style={{ whiteSpace: 'nowrap' }}>
                {' '}
                ・ {s.date}
                {s.retained ? '（前回値）' : ''}
              </span>
            )}
          </small>
        </div>
        <ScoreBadge s={s} />
      </div>
      <div className="compare-detail">
        <CompareToggle code={s.code} detail />
      </div>
      <RiskDetail s={s} />
      {sectors.includes(s.sector) && <DividendPolicy s={s} />}
      <ThemePanel code={s.code} />
      {sectors.includes(s.sector) && <CompanyProfile key={s.code} code={s.code} />}
      {s.score == null ? (
        <div className="hint">
          個別の採点に使えるデータがありません。
          {s.peerMedian != null && (
            <p>
              参考　{s.sector}の中央値 {s.peerMedian}点（{s.sectorSize}銘柄）
            </p>
          )}
        </div>
      ) : (
        <>
          <div className="score-summary">
            <b>
              {objectives[goal]}　{s.score}点
            </b>
            <span>
              評価できた配点　{d.available} / {d.maximum}
            </span>
          </div>
          <details className="score-parts">
            <summary>スコアの内訳</summary>
            {categories.slice(0, -1).map((c, i) => (
              <div className="split line" key={c}>
                <span>
                  {c}
                  {d.usedAnnual.includes(i) && <small>　決算実績</small>}
                </span>
                <b>
                  {!weights[goal][i]
                    ? '対象外'
                    : d.parts[i] == null
                      ? '中間点 ' + weights[goal][i] / 2 + ' / ' + weights[goal][i]
                      : d.parts[i] + ' / ' + weights[goal][i]}
                </b>
              </div>
            ))}
            <p className="subtle">
              保有株との相性は買い候補で評価します。未取得の項目に配点の半分を入れ、合計を100点満点に換算します。評価できた配点が40点分未満の場合は暫定です。
            </p>
          </details>
        </>
      )}
      {s.displayYield?.basis === '期末参考' && (
        <div className="hint">
          <b>
            {a.end.slice(0, 7).replace('-', '/')}期末の参考利回り　{pct(s.displayYield.value)}
          </b>
          <br />
          単体配当性向 {pct(a.reportedPayout, 2)} ÷ 同期の単体PER {fmt(a.reportedPe, 3)}
          倍で概算。現在の株価での利回りは未確認です。
        </div>
      )}
      {s.displayYield?.basis === '実績' && (
        <div className="hint">
          {a.end.slice(0, 7).replace('-', '/')}期の年間配当 {money(a.last)}
          {s.displayYield.factor && (
            <>
              {' '}
              ÷{' '}
              <a href="https://www.traders.co.jp/stock_data/split" target="_blank" rel="noreferrer">
                株式分割 {fmt(s.displayYield.factor)}倍
              </a>{' '}
              ＝ {money(s.displayYield.adjusted)}
            </>
          )}
          <br />
          実績利回りはこの配当と{s.date}の終値で計算しています。
        </div>
      )}
      {s.displayYield?.basis === '最新期' && (
        <div className="hint">
          最新期の配当利回り　{pct(s.displayYield.value)}（{s.displayYield.date}終値）
          <br />
          ZENITH Codeの年配当ベース。会社予想があれば予想を含み、なければ実績を使用します。
        </div>
      )}
      {actualOnly ? (
        <div className="hint">
          株価が未取得のため、買い候補の対象外です。
          <button className="link" onClick={() => open('universe')}>
            全銘柄を更新
          </button>
        </div>
      ) : (
        <div className="stats">
          <Metric title="株価" value={money(s.price)} />
          <Metric
            title={s.displayYield?.basis === '実績' ? '実績利回り' : '予想利回り'}
            value={pct(s.displayYield?.basis === '実績' ? s.displayYield.value : s.yld)}
            color="accent"
          />
          <Metric title="予想年間配当" value={money(s.dps)} />
        </div>
      )}
      {s.reference && (
        <p className="hint">
          取得した項目では計算できないため、{s.reference.date}開示の会社予想（年間配当{' '}
          {money(s.reference.dps)}、EPS {money(s.reference.eps)}）を採点に使用しました。
        </p>
      )}
      {s.source === 'disclosure' && (
        <div className="hint">
          株価は未取得です。買い候補の対象外です。
          <button className="link" onClick={() => open('universe')}>
            全銘柄を更新
          </button>
        </div>
      )}
      {!actualOnly &&
        s.warnings.map((x) => (
          <p key={x} className="warning">
            {x === '減配予想' && !s.risk?.forecastCut
              ? '前期比で配当額が低下。決算期・分割などの比較条件を要確認'
              : x}
          </p>
        ))}
      {a &&
        (actualOnly ||
          s.source === 'market-close' ||
          d.usedAnnual.length > 0 ||
          s.reportedHistory ||
          s.source === 'disclosure') && (
          <>
            <h3>
              決算実績　{a.end.slice(0, 7).replace('-', '/')}
              {a.interim ? '時点' : '期'} {a.consolidated == null ? '' : a.consolidated ? '連結' : '単体'}
            </h3>
            <div className="gridinfo">
              {[
                ['年間配当', money(a.last)],
                ['配当性向', pct(a.payout, 1)],
                ['EPS', money(a.eps)],
                ['EPS成長率', signed(a.epsYoY)],
                ['純利益成長率', signed(a.profitYoY)],
                ['ROE', pct(a.roe, 1)],
                ['自己資本比率', pct(a.equity, 1)],
                ['実績PER', a.pe ? fmt(a.pe) + '倍' : '—'],
              ]
                .filter(([, v]) => v !== '—')
                .map(([k, v]) => (
                  <div key={k}>
                    <span>{k}</span>
                    <b>{v}</b>
                  </div>
                ))}
            </div>
            {a.review && (
              <p className="warning">
                配当実績に大きな変動があります。分割・併合等を確認できるまで、実績に基づく増配と配当性向の採点を控えます。
              </p>
            )}
          </>
        )}
      <DivChart s={s} />
      {s.reportedHistory && (
        <p className="subtle">
          実績はEDINETの開示時点の1株配当です。株式分割や併合を遡って調整していないため、増配率や連続年数に影響する場合があります。
        </p>
      )}
      <div className="gridinfo">
        {[
          ['連続増配', s.streak == null ? '—' : s.streak + '年' + (s.minStreak ? '以上' : '')],
          [
            '連続非減配',
            s.noCut == null ? '—' : s.noCut + '年' + (s.noCut >= s.history.length - 1 ? '以上' : ''),
          ],
          ['予想増配率', signed(s.hike)],
          ['予想配当性向', pct(s.payout, 1)],
          ...[...growthPeriods]
            .reverse()
            .map((y) => [y + '年増配率（年率）', signed(dividendGrowth(s, y)?.rate)]),
          ['予想PER', s.pe ? fmt(s.pe) + '倍' : '—'],
          ['予想EPS', money(s.eps)],
          ['予想EPS成長率', (s.estimated ? '概算 ' : '') + signed(s.epsYoY)],
          ['予想純利益成長率', signed(s.profitYoY)],
          ['ROE', pct(s.roe, 1)],
          ['自己資本比率', pct(s.equity, 1)],
          [s.source === 'snapshot' ? '年初来高値比' : '52週高値比', signed(s.draw)],
          ['1か月騰落率', signed(s.monthChange)],
          ['EPS成長率（3年）', signed(s.eps3)],
          ['純利益成長率（3年）', signed(s.profit3)],
          ['EPS予想の修正率', signed(s.revision)],
          ['FCF配当性向', pct(s.fcfPayout, 1)],
        ]
          .filter(
            ([k, v]) =>
              (!actualOnly && !priceOnly) || (v !== '—' && (k.startsWith('連続') || k.includes('年増配率'))),
          )
          .map(([k, v]) => (
            <div key={k}>
              <span>{k}</span>
              <b>{v}</b>
            </div>
          ))}
      </div>
      {s.refYield > 0 && (
        <div className="hint">
          <b>{ref}との比較</b>
          <p>
            予想利回り {pct(s.refYield)} → {pct(s.yld)}　{fmt(s.mult)}倍
          </p>
          <p>
            予想PER {fmt(s.refPe)}倍 → {fmt(s.pe)}倍
          </p>
          {s.rank != null && <p>過去3年の利回り上位 {pct(s.rank, 1)}</p>}
          {s.refPrice && (
            <p>
              株価 {money(s.refPrice)} → {money(s.price)}、年間配当予想 {money(s.refDps)} → {money(s.dps)}
              。増配と株価下落の両方が影響しています。
            </p>
          )}
        </div>
      )}
      {s.dps > 0 && s.price > 0 && (
        <>
          <h3>取得利回りシミュレーション</h3>
          <label className="split">
            年間増配率を仮定<b className="accent">{growth}%</b>
          </label>
          <input
            aria-label="年間増配率"
            type="range"
            min="-5"
            max="15"
            step="0.5"
            value={growth}
            onChange={(e) => setGrowth(+e.target.value)}
          />
          <div className="stats">
            {[5, 10, 20].map((y) => (
              <Metric key={y} title={y + '年後'} value={pct(yieldOnCost(s.yld, growth, y))} />
            ))}
          </div>
          <p className="subtle">現在の株価で購入し、増配率が一定と仮定。税金・再投資は含みません。</p>
          <form
            className="stack"
            onSubmit={async (e) => {
              e.preventDefault()
              if (!(await saveTarget(+target))) return
              notify('利回りアラートを保存しました')
            }}
          >
            <div className="fields">
              <label>
                目標利回り（%）
                <input
                  type="number"
                  required
                  min=".01"
                  max="100"
                  step=".01"
                  value={target}
                  onChange={(e) => setTarget(e.target.value)}
                />
              </label>
              <Metric title="目標株価" value={money(goalPrice)} />
            </div>
            <div className="actions">
              <button className="secondary">
                <Bell size={16} />
                アラートを保存
              </button>
              {!!prefs.targets[s.code] && (
                <button
                  type="button"
                  className="link"
                  onClick={async () => {
                    if (!(await saveTarget(null))) return
                    notify('解除しました')
                  }}
                >
                  解除
                </button>
              )}
            </div>
            {prefs.targets[s.code] > 0 && (
              <small role="status">目標利回り {pct(prefs.targets[s.code])} を設定済み</small>
            )}
          </form>
        </>
      )}
      <p className="subtle">
        {s.priceProvider && (
          <>
            個別更新の終値　{s.priceProvider}（{s.date}）<br />
          </>
        )}
        {s.latestForecast && (
          <>
            個別更新の配当　{s.dividendSource}（{s.latestForecast.published} 開示）
            <br />
          </>
        )}
        {s.disclosure && (
          <>
            {s.disclosure.note}{' '}
            <a href={s.disclosure.url} target="_blank" rel="noreferrer">
              {s.disclosure.type}を確認 <ExternalLink size={13} />
            </a>
            <br />
          </>
        )}
        {s.closeDate && (
          <>
            <a href={closeSource} target="_blank" rel="noreferrer">
              {s.closeDate} 終値 ・ テクニカル投資研究会 <ExternalLink size={13} />
            </a>
            <br />
          </>
        )}
        {s.filingUrl && (
          <>
            <a href={s.filingUrl} target="_blank" rel="noreferrer">
              {s.dividendDate} 会社開示を確認 <ExternalLink size={13} />
            </a>
            <br />
          </>
        )}
        データ　
        {
          {
            annual: s.disclosure
              ? s.disclosure.type
              : a
                ? 'EDINETの年次実績（jfinance経由）'
                : '東証上場銘柄一覧',
            disclosure: '会社開示の固定例（予想 ' + s.forecastEnd?.slice(0, 7) + '期）',
            snapshot: '公開情報の固定例（2027年3月期予想）',
            jquants: 'J-Quants',
            'market-close': s.filingUrl ? '会社開示' : '東証上場銘柄一覧',
            'market-jq': 'J-Quants 全銘柄・開示直近125日分',
            'market-zenith': 'ZENITH Code 全銘柄',
            csv: 'CSV',
            manual: '手入力',
          }[s.source]
        }
        。
        {!actualOnly && !s.disclosure && d.usedAnnual.length > 0 ? '決算実績はEDINET（jfinance経由）。' : ''}
        {s.estimated ? '前期EPSは実績配当と丸め後の配当性向から逆算。' : ''}
        「—」は未公表または計算対象外です。
        <br />
        <a href={'https://finance.yahoo.co.jp/quote/' + s.code + '.T'} target="_blank" rel="noreferrer">
          現在の株価と開示を確認 <ExternalLink size={13} />
        </a>
      </p>
      <button className="primary full" onClick={() => open('holding', s.code)}>
        <Plus size={18} />
        {prefs.hold[s.code] ? '保有情報を編集' : '保有銘柄に追加'}
      </button>
    </Dialog>
  )
}
