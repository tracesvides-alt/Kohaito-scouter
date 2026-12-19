import { RiskBadge } from './DividendRisk.jsx'
import React, { createContext, useContext, useMemo, useState } from 'react'
import { ArrowRight, Check, Columns2, Plus, Search, X } from 'lucide-react'
import { Dialog, useApp, fmt, pct, money, signed, tone } from './ui.jsx'
import { lookup } from './directory.js'
import { comparisonMetric, comparisonRoster, compareLimit, selectCode } from './comparison.js'
import { objectives, valid } from './finance.js'
import { themes } from './themeMatcher.js'
import { policyBadge } from './dividendPolicy.js'

const Comparison = createContext(null)

export function ComparisonProvider({ children, modal }) {
  const { ranking, p, open } = useApp()
  const [codes, setCodes] = useState([])
  const [hidden, hide] = useState(false)
  const roster = useMemo(() => comparisonRoster(ranking.byCode, p.positions), [ranking.byCode, p.positions])
  const selected = codes.map((c) => roster.get(c)).filter(Boolean)
  const active = selected.map((s) => s.code)
  const count = active.length
  function change(code, add) {
    if (!roster.has(code)) return
    if (add && count >= compareLimit) {
      open('compare', code)
      return
    }
    setCodes((old) =>
      selectCode(
        old.filter((c) => roster.has(c)),
        code,
        add,
      ),
    )
    hide(false)
  }
  const clear = () => setCodes([])
  return (
    <Comparison.Provider value={{ roster, selected, active, count, change, clear }}>
      {children}
      {count > 0 && !hidden && !modal && (
        <aside className="compare-dock" aria-label="比較中の銘柄">
          <button type="button" onClick={() => open('compare')}>
            <Columns2 size={17} />
            <span>{selected.map((s) => s.name).join(' ・ ')}</span>
            <b>{count === 1 ? '比較相手を選ぶ' : count + '銘柄を比較'}</b>
            <ArrowRight size={16} />
          </button>
          <button type="button" aria-label="比較バーを隠す" onClick={() => hide(true)}>
            <X size={16} />
          </button>
        </aside>
      )}
    </Comparison.Provider>
  )
}

export function ComparisonButton() {
  const { open } = useApp()
  const { count } = useContext(Comparison)
  return (
    <button
      type="button"
      className="compare-open"
      aria-label="銘柄比較を開く"
      onClick={() => open('compare')}
    >
      <Columns2 />
      <span>比較</span>
      {count > 0 && <b>{count}</b>}
    </button>
  )
}

export function CompareToggle({ code, detail = false }) {
  const { open } = useApp()
  const { active, change, count } = useContext(Comparison)
  const checked = active.includes(code)
  const full = !checked && count >= compareLimit
  return (
    <>
      <button
        type="button"
        className={'compare-toggle' + (detail ? ' large' : '')}
        aria-pressed={checked}
        aria-label={code + (checked ? ' を比較から外す' : full ? ' 比較銘柄を入れ替える' : ' を比較に追加')}
        onClick={(e) => {
          e.stopPropagation()
          change(code, !checked)
        }}
      >
        {checked ? <Check size={14} /> : detail ? <Plus size={15} /> : null}
        {detail ? (checked ? '比較中' : full ? '比較銘柄を入れ替える' : '比較に追加') : checked ? '' : '比較'}
      </button>
      {detail && count > 0 && (
        <button type="button" className="link" onClick={() => open('compare')}>
          {count === 1 ? '比較相手を選ぶ' : count + '銘柄を比較'} <ArrowRight size={15} />
        </button>
      )}
    </>
  )
}

function Picker({ done, initialCode }) {
  const { roster, selected, active, change, count } = useContext(Comparison)
  const { prefs } = useApp()
  const [scope, setScope] = useState(0)
  const [q, setQuery] = useState(initialCode ?? '')
  const [limit, setLimit] = useState(30)
  const results = useMemo(() => {
    const search = lookup(roster, q)
    const filtered = search.filter(
      (s) => !scope || (scope === 1 ? prefs.hold[s.code] : prefs.favs.includes(s.code)),
    )
    return q.trim()
      ? filtered
      : filtered.sort((a, b) => (b.score ?? -1) - (a.score ?? -1) || a.code.localeCompare(b.code))
  }, [roster, scope, q, prefs])
  const full = count === compareLimit
  return (
    <div className="compare-picker">
      <div className="compare-choices">
        <div className="split">
          <strong aria-live="polite">
            選択中　{count} / {compareLimit}銘柄
          </strong>
          <button type="button" className="primary" disabled={count < 2} onClick={done}>
            {count < 2 ? '2銘柄から比較' : count + '銘柄を比較'} <ArrowRight size={16} />
          </button>
        </div>
        {count > 0 && (
          <div className="compare-chips">
            {selected.map((s) => (
              <button
                type="button"
                key={s.code}
                aria-label={s.code + ' の選択を解除'}
                onClick={() => change(s.code, false)}
              >
                <span>{s.name}</span>
                <X size={13} />
              </button>
            ))}
          </div>
        )}
        <label className="search">
          <Search size={17} />
          <input
            type="search"
            aria-label="比較する銘柄を検索"
            value={q}
            placeholder="銘柄名・コード・業種で検索"
            onChange={(e) => {
              setQuery(e.target.value)
              setLimit(30)
            }}
          />
        </label>
        <div className="switch" role="group" aria-label="比較銘柄の検索範囲">
          {['全銘柄', '保有中', 'お気に入り'].map((label, i) => (
            <button
              type="button"
              key={label}
              aria-pressed={scope === i}
              className={scope === i ? 'on' : ''}
              onClick={() => {
                setScope(i)
                setLimit(30)
              }}
            >
              {label}
            </button>
          ))}
        </div>
      </div>
      <div className="compare-matches" key={q + ':' + scope}>
        <div className="split">
          <small>{fmt(results.length)}銘柄</small>
          <small>{full ? '上の×で1銘柄を外すと追加できます' : '配当利回り'}</small>
        </div>
        {results.slice(0, limit).map((s) => {
          const checked = active.includes(s.code)
          return (
            <button
              className="compare-match"
              key={s.code}
              type="button"
              aria-pressed={checked}
              disabled={full && !checked}
              onClick={() => change(s.code, !checked)}
            >
              <span>
                <b>{s.name}</b>
                <small>
                  {s.code} ・ {s.sector}
                </small>
              </span>
              <span>
                <b>{pct(s.displayYield?.value)}</b>
                <small>{s.displayYield?.basis}</small>
              </span>
              <i>{checked ? <Check size={16} /> : <Plus size={16} />}</i>
            </button>
          )
        })}
        {!results.length && (
          <p className="subtle">
            {q.trim()
              ? '該当する銘柄がありません。検索条件を変更してください。'
              : scope === 1
                ? '保有銘柄がありません。'
                : 'お気に入りの登録がありません。'}
          </p>
        )}
        {results.length > limit && (
          <button type="button" className="link compare-more" onClick={() => setLimit((n) => n + 30)}>
            さらに表示
          </button>
        )}
      </div>
    </div>
  )
}

const tabs = ['主要指標', '配当・還元', '成長・財務']
const dateText = (date) => date?.replaceAll('-', '/')
const period = (date) => date && dateText(date.slice(0, 7)) + (date.length === 4 ? '年' : '期')
const times = (n) => (valid(n) ? fmt(n) + '倍' : '—')
const years = (n, min) => (valid(n) ? n + '年' + (min ? '以上' : '') : '—')

function figure(text, note, style = '') {
  return (
    <>
      <b className={style}>{text}</b>
      {note && <small>{note}</small>}
    </>
  )
}
function dated(s, key, format) {
  const entry = comparisonMetric(s, key)
  if (!entry) return '—'
  const { value, basis, date } = entry
  const when = key === 'yld' && basis !== '期末参考' ? dateText(date) : period(date)
  const color = key === 'yld' ? 'accent' : format === signed ? tone(value) : ''
  return figure(
    format(value),
    <>
      {basis}
      {when && (
        <>
          {' '}
          <span className="compare-date">{when}</span>
        </>
      )}
    </>,
    color,
  )
}

function ThemeTags({ code }) {
  const { themeIndex } = useApp()
  const entry = themeIndex.byCode.get(code)
  if (!entry) return '未確認'
  return (
    <div className="comparison-tags">
      {entry.tags.map((id) => (
        <span className={entry.direct.has(id) ? '' : 'mention'} key={id}>
          {themes[id]}
          {!entry.direct.has(id) && '※'}
        </span>
      ))}
    </div>
  )
}

const price = ['株価', (s) => figure(money(s.price), s.price > 0 && (dateText(s.date) || s.priceSource))]
const yieldRow = ['配当利回り', (s) => dated(s, 'yld', pct)]
const streak = ['連続増配', (s) => years(s.streak, s.minStreak)]
const growth = ['3年増配率', (s) => figure(signed(s.growth), valid(s.growth) && '年率', tone(s.growth))]
const payout = ['配当性向', (s) => dated(s, 'payout', (n) => pct(n, 1))]
const epsGrowth = ['EPS成長率', (s) => dated(s, 'epsYoY', signed)]
const profitGrowth = ['純利益成長率', (s) => dated(s, 'profitYoY', signed)]
const pe = ['PER', (s) => dated(s, 'pe', times)]
const draw = [
  '高値比',
  (s) => figure(signed(s.draw), valid(s.draw) && (s.source === 'snapshot' ? '年初来' : '52週'), tone(s.draw)),
]
const policy = ['還元方針', (s) => policyBadge(s.returnPolicy) || '未確認']
const risk = [
  '減配危険度',
  (s) => (
    <>
      <RiskBadge risk={s.risk} />
      {s.risk?.actualCut && <small className="cut-text">直近実績で減配</small>}
    </>
  ),
]
const fields = [
  [
    yieldRow,
    [
      'スコア',
      (s) =>
        s.score == null
          ? '未採点'
          : figure(
              s.score + '点',
              s.label + ' ・ ' + s.evaluation.available + '/' + s.evaluation.maximum + '点分',
            ),
    ],
    risk,
    price,
    streak,
    growth,
    payout,
    epsGrowth,
    profitGrowth,
    pe,
    draw,
    ['業種', (s) => s.sector],
    policy,
    ['先進テーマ', (s) => <ThemeTags code={s.code} />],
  ],
  [
    yieldRow,
    risk,
    ['判定材料', (s) => (s.risk ? s.risk.coverage + ' / 100点分' : null)],
    [
      '減配予想',
      (s) =>
        s.risk?.forecastCut ? money(s.risk.forecastCut.from) + ' → ' + money(s.risk.forecastCut.to) : null,
    ],
    ['年間配当', (s) => dated(s, 'dps', money)],
    ['実績配当', (s) => dated(s, 'last', money)],
    ['予想増配率', (s) => signed(s.hike)],
    streak,
    ['連続非減配', (s) => years(s.noCut, s.noCut > 0 && s.noCut >= s.history?.length - 1)],
    growth,
    ['予想配当性向', (s) => pct(s.payout, 1)],
    [
      '実績配当性向',
      (s) => figure(pct(s.annual?.payout, 1), valid(s.annual?.payout) && period(s.annual.end)),
    ],
    policy,
    ...[
      ['doe', 'DOE'],
      ['progressive', '累進配当'],
      ['maintain', '維持・増配'],
      ['floor', '配当下限'],
      ['payout', '配当性向目標'],
      ['total', '総還元目標'],
      ['period', '適用期間'],
      ['note', '方針の補足'],
    ].map(([key, label]) => [label, (s) => s.returnPolicy?.[key] || null]),
    ['方針確認日', (s) => dateText(s.returnPolicy?.checked)],
  ],
  [
    price,
    ['予想PER', (s) => times(s.pe)],
    draw,
    ['1か月騰落率', (s) => signed(s.monthChange)],
    [
      '予想EPS成長率',
      (s) => figure(signed(s.epsYoY), valid(s.epsYoY) && s.estimated ? '概算' : '', tone(s.epsYoY)),
    ],
    ['予想純利益成長率', (s) => figure(signed(s.profitYoY), '', tone(s.profitYoY))],
    ['予想EPS', (s) => money(s.eps)],
    ['予想対象期', (s) => period(s.forecastEnd)],
    [
      '決算実績',
      (s) =>
        s.annual &&
        figure(
          period(s.annual.end),
          s.annual.interim
            ? '期中'
            : s.annual.consolidated == null
              ? ''
              : s.annual.consolidated
                ? '連結'
                : '単体',
        ),
    ],
    ['実績EPS', (s) => money(s.annual?.eps)],
    ['実績EPS成長率', (s) => signed(s.annual?.epsYoY)],
    ['実績純利益成長率', (s) => signed(s.annual?.profitYoY)],
    ['実績PER', (s) => times(s.annual?.pe)],
    ['ROE', (s) => pct(s.roe ?? s.annual?.roe, 1)],
    ['自己資本比率', (s) => pct(s.equity ?? s.annual?.equity, 1)],
  ],
]

function CompareTable({ tab, setTab, edit }) {
  const { ranking, open, prefs } = useApp()
  const { selected, count, change, clear } = useContext(Comparison)
  const notes = [
    'スコアはランキングの「' +
      objectives[ranking.goal] +
      '」と同じです。点数の下に評価できた配点を示します。※は資料から自動抽出したテーマです。',
    '配当は1株あたり。方針の未確認・空欄は、採用していないことを意味しません。銘柄名から詳細と出典を確認できます。',
    '成長率は前年同期比です。予想と実績の区分、対象期をご確認ください。',
  ]
  return (
    <>
      <div className="comparison-tools">
        <div className="split">
          <strong>{count}銘柄を比較</strong>
          <button
            type="button"
            className="link"
            onClick={() => {
              clear()
              edit()
            }}
          >
            全解除
          </button>
          <button type="button" className="secondary" onClick={edit}>
            <Plus size={15} />
            {count < compareLimit ? '銘柄を追加' : '銘柄を入れ替え'}
          </button>
        </div>
        <div className="switch" role="group" aria-label="比較する指標">
          {tabs.map((name, i) => (
            <button
              type="button"
              key={name}
              aria-pressed={tab === i}
              className={tab === i ? 'on' : ''}
              onClick={() => setTab(i)}
            >
              {name}
            </button>
          ))}
        </div>
        {count > 2 && <small className="compare-hint">横にスクロールして全{count}銘柄を確認できます →</small>}
      </div>
      <div className="comparison-sheet" key={tab} tabIndex={0} role="region" aria-label="比較表">
        <table aria-label={tabs[tab] + 'の比較'} style={{ '--stocks': count }}>
          <thead>
            <tr>
              <th scope="col">{tab === 0 ? objectives[ranking.goal] : tabs[tab]}</th>
              {selected.map((s) => (
                <th key={s.code} scope="col" title={s.name}>
                  <div className="compare-code">
                    <span>{s.code}</span>
                    <button
                      type="button"
                      onClick={() => {
                        change(s.code, false)
                        if (count === 2) edit()
                      }}
                      aria-label={s.code + ' を比較から外す'}
                    >
                      <X size={15} />
                    </button>
                  </div>
                  {s.holdingOnly ? (
                    <b className="compare-custom">{s.name}</b>
                  ) : (
                    <button
                      className="compare-name"
                      type="button"
                      onClick={() => open('detail', s.code, { compareTab: tab })}
                    >
                      {s.name}
                    </button>
                  )}
                  {prefs.hold[s.code] && <small>{s.holdingOnly ? '保有データ' : '保有中'}</small>}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {fields[tab].map(([label, render]) => {
              const values = selected.map(render)
              if (values.every((v) => v == null)) return null
              return (
                <tr key={label}>
                  <th scope="row">{label}</th>
                  {values.map((v, i) => (
                    <td key={selected[i].code}>{v ?? '—'}</td>
                  ))}
                </tr>
              )
            })}
          </tbody>
        </table>
        <div className="compare-notes">
          <p>{notes[tab]}</p>
          {tab !== 2 && <p>減配危険度は高いほど要注意。株価上昇や減配の確率を表すものではありません。</p>}
          <p>
            「—」はデータ不足などで比較できない項目です。利回りは基準日・区分が異なる場合があります。「最新期」は予想を含む場合があり、「期末参考」は決算期末の概算です。
          </p>
          {selected.some((s) => prefs.hold[s.code] && !s.holdingOnly) && (
            <p>ランキング対象の銘柄には保有画面での手入力値を使いません。</p>
          )}
          {selected.some((s) => s.displayYield?.factor) && (
            <p>「分割調整後」は実績配当を株式分割後の株数に合わせた金額です。</p>
          )}
          {selected.some((s) => s.review || s.annual?.review || s.annual?.checkUnits) && (
            <p>配当額が大きく変動した銘柄があります。分割・併合や決算期の変更をご確認ください。</p>
          )}
        </div>
      </div>
    </>
  )
}

export function CompareDialog({ close, initialTab = 0, initialCode }) {
  const { count } = useContext(Comparison)
  const { ranking } = useApp()
  // A fifth selection pre-fills the picker once. Reopening it starts a fresh search.
  const [pickerQuery, setPickerQuery] = useState(initialCode ?? (count < 2 ? '' : null))
  const [tab, setTab] = useState(initialTab)
  return (
    <Dialog title="銘柄比較" close={close} wide>
      <div className="compare-panel">
        {ranking.incomplete && (
          <div className="warning">
            決算データの一部を読み込めませんでした。
            <button type="button" className="link" onClick={ranking.reload} disabled={ranking.loading}>
              再読み込み
            </button>
          </div>
        )}
        {ranking.loading && <small role="status">決算データを読み込み中…</small>}
        {pickerQuery != null || count < 2 ? (
          <Picker initialCode={pickerQuery} done={() => setPickerQuery(null)} />
        ) : (
          <CompareTable tab={tab} setTab={setTab} edit={() => setPickerQuery('')} />
        )}
      </div>
    </Dialog>
  )
}
