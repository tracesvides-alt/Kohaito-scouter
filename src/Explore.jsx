import { lookup } from './directory.js'
import { UniverseBar } from './Universe.jsx'
import React, { useState, useMemo } from 'react'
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
import { sectors, score, categories, weights, cagr, yieldOnCost } from './finance.js'

const tabs = ['総合', '高配当', '連続増配', '成長株の押し目']
const cols = {
  score: 'スコア',
  price: '株価',
  yld: '配当利回り',
  streak: '連続増配',
  growth: '3年増配率',
  payout: '配当性向',
  epsYoY: 'EPS成長率',
  profitYoY: '純利益成長率',
  hike: '予想増配率',
  draw: '高値比',
  pe: '予想PER',
}
const blank = { sector: '', min: '', max: '', years: '', profitable: false, safe: false, perSector: false }
function numStyle(n) {
  return n == null ? '—' : fmt(n)
}
function Filter({ filter, set, close }) {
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
        <div className="fields">
          {[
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
                step={key === 'years' ? 1 : 0.01}
                value={f[key]}
                onChange={(e) => edit({ ...f, [key]: e.target.value })}
              />
            </label>
          ))}
        </div>
        {[
          ['profitable', '予想EPS・純利益がともに成長'],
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
  const { stocks, all, prefs, go, open } = useApp(),
    [tab, setTab] = useState(0),
    [q, query] = useState(''),
    [filter, setFilter] = useState(blank),
    [show, filters] = useState(false),
    [sort, order] = useState('score'),
    [reverse, rev] = useState(false),
    [limit, more] = useState(25)
  const searching = !favorites && !!q.trim()
  const found = useMemo(() => (searching ? lookup(all, q) : []), [all, q, searching])
  function setOrder(k) {
    order(k)
    rev(sort === k ? !reverse : false)
    more(25)
  }
  const count = Object.values(filter).filter(Boolean).length
  let data = stocks.filter(
    (s) =>
      (!favorites || prefs.favs.includes(s.code)) &&
      match(s, q) &&
      (!filter.sector || s.sector === filter.sector) &&
      (!filter.min || (s.yld != null && s.yld >= +filter.min)) &&
      (!filter.max || (s.payout != null && s.payout <= +filter.max)) &&
      (!filter.years || s.streak >= +filter.years) &&
      (!filter.profitable || (s.epsYoY > 0 && s.profitYoY > 0)) &&
      (!filter.safe || s.eligible) &&
      [true, s.yld >= 3, s.streak >= 5, s.candidate || s.opportunity][tab],
  )
  data.sort((a, b) =>
    a[sort] == null && b[sort] == null
      ? 0
      : a[sort] == null
        ? 1
        : b[sort] == null
          ? -1
          : (reverse ? 1 : -1) * (a[sort] - b[sort]) || a.code.localeCompare(b.code),
  )
  if (filter.perSector) {
    const seen = new Set()
    data = data.filter((s) => !seen.has(s.sector) && seen.add(s.sector))
  }
  const featured =
    stocks.find((s) => s.opportunity) ?? stocks.filter((s) => s.eligible).sort((a, b) => b.score - a.score)[0]
  const dates = stocks.map((s) => s.date).sort()
  const clear = () => {
    query('')
    setFilter(blank)
    setTab(0)
    order('score')
    rev(false)
  }
  return (
    <>
      <div className="pagehead">
        <h1>{favorites ? 'お気に入り' : '銘柄を探す'}</h1>
        <button className="date" onClick={() => open('settings')}>
          <CalendarDays size={16} />
          {dates[0] !== dates.at(-1)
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
            {favorites ? '登録銘柄' : searching ? '銘柄検索' : '銘柄ランキング'}
            <span className="count">
              {(searching ? found.length : data.length).toLocaleString('ja-JP')}銘柄
            </span>
          </h2>
          <div className="tools">
            <label className="search">
              <Search />
              <input
                aria-label="銘柄を検索"
                placeholder={
                  favorites ? 'お気に入りを検索' : all.size.toLocaleString('ja-JP') + '銘柄から検索'
                }
                type="search"
                value={q}
                onChange={(e) => {
                  query(e.target.value)
                  more(25)
                }}
              />
            </label>
            <button className={'secondary filter ' + (count ? 'accent' : '')} onClick={() => filters(true)}>
              <SlidersHorizontal size={17} />
              絞り込み{count > 0 && ' ' + count}
            </button>
          </div>
        </div>
        {searching && (
          <div className="quicksearch">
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
          </div>
        )}
        {searching && <div className="analysis-result">分析データのある銘柄　{data.length}件</div>}
        <div className="tabbar">
          {tabs.map((t, i) => (
            <button
              key={t}
              className={tab === i ? 'active' : ''}
              aria-pressed={tab === i}
              onClick={() => {
                setTab(i)
                rev(false)
                order(['score', 'yld', 'streak', 'score'][i])
                more(25)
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
        {(!!count || tab > 0) && (
          <div className="desc">
            {
              [
                filter.sector || '条件を適用中',
                '予想配当利回り3%以上',
                '5期以上の連続増配',
                '高値比−25%以下・利益成長・利回り1.5%以上',
              ][tab]
            }
            <button onClick={clear}>条件を解除</button>
          </div>
        )}
        <div className="sortmobile">
          <select aria-label="並び順" value={sort} onChange={(e) => setOrder(e.target.value)}>
            {Object.entries(cols).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
          <button onClick={() => rev(!reverse)}>
            <ArrowUpDown size={14} />
            {reverse ? '昇順' : '降順'}
          </button>
          <button className="link" onClick={() => open('method')}>
            評価基準
          </button>
        </div>
        {data.length > 0 ? (
          <div className="scroll">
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
                {data.slice(0, limit).map((s) => (
                  <tr key={s.code} onClick={() => open('detail', s.code)}>
                    <td>
                      <div className="inline">
                        <Favorite code={s.code} />
                        <Identity s={s} />
                      </div>
                    </td>
                    <td>
                      <DonutScore value={s.score} />
                    </td>
                    <td>{money(s.price)}</td>
                    <td className="yield">{pct(s.yld)}</td>
                    <td>{s.streak == null ? '—' : s.streak + '年' + (s.minStreak ? '+' : '')}</td>
                    <td className={tone(s.growth)}>{signed(s.growth)}</td>
                    <td>{pct(s.payout, 1)}</td>
                    <td className={tone(s.epsYoY)}>
                      {s.estimated ? '≈' : ''}
                      {signed(s.epsYoY)}
                    </td>
                    <td className={tone(s.profitYoY)}>{signed(s.profitYoY)}</td>
                    <td className={tone(s.hike)}>{signed(s.hike)}</td>
                    <td>{signed(s.draw)}</td>
                    <td>{numStyle(s.pe)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div className="mobilelist">
              {data.slice(0, limit).map((s) => (
                <div className="mobileitem" key={s.code} onClick={() => open('detail', s.code)}>
                  <div className="inline">
                    <Favorite code={s.code} />
                    <Identity s={s} />
                  </div>
                  <div className="num">
                    <b>{pct(s.yld)}</b>
                    <small>
                      {sort === 'score'
                        ? money(s.price)
                        : cols[sort] +
                          ' ' +
                          (s[sort] == null
                            ? '—'
                            : sort === 'price'
                              ? money(s.price)
                              : sort === 'streak'
                                ? s[sort] + '年'
                                : sort === 'pe'
                                  ? fmt(s.pe) + '倍'
                                  : pct(s[sort], 1))}
                    </small>
                  </div>
                  <DonutScore value={s.score} />
                </div>
              ))}
            </div>
          </div>
        ) : searching && found.length ? (
          <p className="unranked">
            {found.some((s) => s.source !== 'listing')
              ? '今の絞り込み条件に合う分析銘柄はありません。'
              : 'この銘柄の分析データは未収録です。保有登録は上の検索結果からできます。'}{' '}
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
        {limit < data.length && (
          <button className="load" onClick={() => more(limit + 50)}>
            さらに表示（残り{data.length - limit}件）
            <ChevronDown size={16} />
          </button>
        )}
      </section>
      <div className="footnote">
        年間予想配当は税引前。≈ は前期EPSを逆算した概算値。
        <button className="link" onClick={() => open('settings')}>
          データの出典・更新
        </button>
      </div>
      {show && <Filter filter={filter} set={setFilter} close={() => filters(false)} />}
    </>
  )
}
export function Detail({ s, close }) {
  const { prefs, open, notify, update, stocks } = useApp()
  const [growth, setGrowth] = useState(5),
    [target, setTarget] = useState(String(prefs.targets[s.code] || 4))
  const d = score(s, 1)
  const rank = stocks.filter((x) => x.sector === s.sector && x.score > s.score).length + 1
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
            {s.code}　{s.sector} 内 {rank}位 ・ {s.date}
          </small>
        </div>
        <DonutScore value={s.score} />
      </div>
      <div className="stats">
        <Metric title="株価" value={money(s.price)} />
        <Metric title="予想利回り" value={pct(s.yld)} color="accent" />
        <Metric title="予想年間配当" value={money(s.dps)} />
      </div>
      {s.warnings.map((x) => (
        <p key={x} className="warning">
          {x}
        </p>
      ))}
      {s.policy && <p className="good">{s.policy}</p>}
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
          ...[3, 5, 10].map((y) => [y + '年増配率（年率）', signed(cagr(s.history, y))]),
          ['予想PER', s.pe ? fmt(s.pe) + '倍' : '—'],
          ['予想EPS', money(s.eps)],
          ['予想EPS成長率', (s.estimated ? '概算 ' : '') + signed(s.epsYoY)],
          ['予想純利益成長率', signed(s.profitYoY)],
          ['ROE', pct(s.roe, 1)],
          ['自己資本比率', pct(s.equity, 1)],
          [s.source === 'snapshot' ? '年初来高値比' : '52週高値比', signed(s.draw)],
          ['EPS成長率（3年）', signed(s.eps3)],
          ['純利益成長率（3年）', signed(s.profit3)],
          ['EPS予想の修正率', signed(s.revision)],
          ['FCF配当性向', pct(s.fcfPayout, 1)],
        ].map(([k, v]) => (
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
      <details>
        <summary>総合スコアの内訳</summary>
        {categories.slice(0, -1).map((c, i) => (
          <div className="split line" key={c}>
            {c}
            <b>{d.parts[i] == null ? '対象外' : d.parts[i] + ' / ' + weights[1][i]}</b>
          </div>
        ))}
        <p className="subtle">算出できた項目の合計を100点換算しています。</p>
      </details>
      {s.dps > 0 && (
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
            onSubmit={(e) => {
              e.preventDefault()
              update({ targets: { ...prefs.targets, [s.code]: +target } })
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
                  onClick={() => {
                    const targets = { ...prefs.targets }
                    delete targets[s.code]
                    update({ targets })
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
        データ　
        {
          {
            snapshot: '公開情報の固定例（2027年3月期予想）',
            jquants: 'J-Quants',
            'market-jq': 'J-Quants 全銘柄・開示直近125日分',
            'market-zenith': 'ZENITH Code 全銘柄',
            csv: 'CSV',
            manual: '手入力',
          }[s.source]
        }
        。{s.estimated ? '前期EPSは実績配当と丸め後の配当性向から逆算。' : ''}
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
