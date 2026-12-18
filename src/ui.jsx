import React, { createContext, useContext, useEffect, useRef } from 'react'
import { X, Star, ChevronRight, ArrowRight, Radar, Sparkles } from 'lucide-react'
import { themes } from './themes.js'
import { valid } from './finance.js'
export const AppContext = createContext(null)
export const useApp = () => useContext(AppContext)
export const fmt = (n, d = 2) => (valid(n) ? n.toLocaleString('ja-JP', { maximumFractionDigits: d }) : '—')
export const money = (n) => (valid(n) ? fmt(n) + '円' : '—')
export const pct = (n, d = 2) => (valid(n) ? n.toFixed(d) + '%' : '—')
export const signed = (n, d = 1) => (valid(n) ? (n > 0 ? '+' : '') + pct(n, d) : '—')
export const tone = (n) => (n > 0 ? 'up' : n < 0 ? 'down' : '')
export { match } from './directory.js'
export function Dialog({ title, close, children, wide }) {
  const { saveError, clearSaveError } = useApp()
  const ref = useRef()
  useEffect(() => {
    const d = ref.current
    d.showModal()
    return () => d.close()
  }, [])
  return (
    <dialog
      ref={ref}
      aria-label={title}
      className={wide ? 'wide' : ''}
      onCancel={(e) => {
        e.preventDefault()
        close()
      }}
      onClick={(e) => {
        if (e.target === ref.current) close()
      }}
    >
      <section>
        <div className="modalhead">
          <h2>{title}</h2>
          <button className="icon" aria-label="閉じる" onClick={close}>
            <X />
          </button>
        </div>
        {saveError && (
          <div role="alert" className="warning save-error">
            {saveError}
            <button className="link" onClick={clearSaveError}>
              閉じる
            </button>
          </div>
        )}
        <div className="modalbody">{children}</div>
      </section>
    </dialog>
  )
}
export function Favorite({ code }) {
  const { prefs, update, notify } = useApp(),
    active = prefs.favs.includes(code)
  return (
    <button
      className={'icon fav ' + (active ? 'selected' : '')}
      aria-pressed={active}
      aria-label={code + ' お気に入り'}
      onClick={async (e) => {
        e.stopPropagation()
        if (!(await update({ favs: active ? prefs.favs.filter((c) => c !== code) : [...prefs.favs, code] })))
          return
        notify(active ? 'お気に入りから削除しました' : 'お気に入りに追加しました')
      }}
    >
      <Star size={18} fill={active ? 'currentColor' : 'none'} />
    </button>
  )
}
export function DonutScore({ value }) {
  const stroke = value >= 75 ? '#5d50df' : value >= 60 ? '#527ec6' : '#8492ae'
  return (
    <span className="score" aria-label={'スコア ' + fmt(value)}>
      <svg viewBox="0 0 40 40">
        <circle cx="20" cy="20" r="17" stroke="#e8eaf4" />
        <circle cx="20" cy="20" r="17" stroke={stroke} strokeDasharray={(value || 0) * 1.068 + ' 107'} />
      </svg>
      {fmt(value, 0)}
    </span>
  )
}
export function Identity({ s, hideSector = false, badge, highlight = [] }) {
  const { open, ranking, themeIndex } = useApp()
  const entry = themeIndex.byCode.get(s.code)
  const tags = entry
    ? [...entry.tags].sort((x, y) => Number(highlight.includes(y)) - Number(highlight.includes(x)))
    : []
  return (
    <button className="ident" onClick={() => open(ranking.byCode.has(s.code) ? 'detail' : 'holding', s.code)}>
      <strong>{s.name}</strong>
      <span>
        <span className="ticker-code">{s.code}</span>
        {!hideSector && (
          <>
            {' '}
            <i /> {s.sector}
          </>
        )}
      </span>
      {tags.length > 0 && (
        <span className="theme-badges">
          {tags.slice(0, 2).map((k) => (
            <b key={k} className={entry.direct.has(k) ? '' : 'mention'}>
              {themes[k]}
              {!entry.direct.has(k) && '※'}
            </b>
          ))}
          {tags.length > 2 && <em>+{tags.length - 2}</em>}
        </span>
      )}
      {badge && <span className="policy-badge">{badge}</span>}
    </button>
  )
}
export function DivChart({ s, compact = false }) {
  const hasForecast = s.dps != null
  const values = hasForecast ? [...s.history.slice(-5), s.dps] : s.history.slice(-5),
    max = Math.max(...values.map((x) => x || 0), 1)
  if (!values.length) return null
  const year = s.year || (s.forecastEnd ? Number(s.forecastEnd.slice(0, 4)) - 1 : Number(s.date?.slice(0, 4)))
  return (
    <div className={'chart ' + (compact ? 'compact' : '')} aria-label="年間1株配当金の推移">
      <div className="chartlabel">
        1株配当の推移 <span>（円）</span>
      </div>
      <div className="plot">
        {values.map((n, i) => {
          const isF = hasForecast && i === values.length - 1
          return (
            <div key={i} className={'bar ' + (isF ? 'forecast' : '')}>
              <div className="column" style={{ height: ((n || 0) / max) * 80 + '%' }}>
                <b>{fmt(n)}</b>
              </div>
              <span>
                {year - values.length + 1 + Number(hasForecast) + i}
                {isF ? '予' : ''}
              </span>
            </div>
          )
        })}
      </div>
    </div>
  )
}
function RadarArt() {
  return (
    <svg className="radar-art" viewBox="0 0 200 200" aria-hidden="true">
      <defs>
        <linearGradient id="scan" x1="0" y1=".9" x2="1" y2=".25">
          <stop stopColor="#e4ddff" stopOpacity=".08" />
          <stop offset="1" stopColor="#8979ff" stopOpacity=".67" />
        </linearGradient>
      </defs>
      <g stroke="#d7d3fc" fill="none">
        {[92, 72, 53, 34, 15].map((r) => (
          <circle key={r} cx="100" cy="100" r={r} />
        ))}
        <path d="M0 100H200 M100 0V200 M35 35L165 165 M35 165L165 35" strokeDasharray="3 4" />
      </g>
      <path d="M100 100L55 20A92 92 0 0 1 181 56Z" fill="url(#scan)" />
      <path d="M100 100L181 56" stroke="#7661f2" strokeWidth="2" />
      {[
        [100, 100, 4],
        [144, 76, 5],
        [127, 144, 4],
        [63, 67, 3],
        [33, 115, 4],
      ].map(([x, y, r], i) => (
        <g key={x} fill={i === 2 ? '#1db8a0' : '#7865f7'}>
          <circle cx={x} cy={y} r={r * 2.5} opacity=".14" />
          <circle cx={x} cy={y} r={r} />
        </g>
      ))}
    </svg>
  )
}
export function Feature({ s }) {
  const { open, go } = useApp()
  if (!s) return null
  return (
    <div className="features">
      <article className="spot">
        <svg className="wave" viewBox="0 0 700 230" preserveAspectRatio="none" aria-hidden="true">
          {Array.from({ length: 21 }, (_, i) => (
            <path
              key={i}
              d={
                'M -20 ' +
                (140 + i * 6) +
                ' C 170 ' +
                (350 - i * 4) +
                ' 280 ' +
                (20 + i * 9) +
                ' 464 ' +
                (126 + i * 6) +
                ' S 656 ' +
                (30 + i * 9) +
                ' 740 ' +
                (6 + i * 6)
              }
            />
          ))}
        </svg>
        <div className="lead">
          <div className="kicker">
            <Sparkles size={16} />
            {s.opportunity ? '利回り上昇に注目' : '注目の銘柄'}
          </div>
          <div className="company">
            <b>{s.name}</b> <span>{s.code}</span>
          </div>
          <div className="numbers">
            <div>
              予想配当利回り
              <b>
                {s.yld.toFixed(2)}
                <small>%</small>
              </b>
            </div>
            <div>
              株価
              <b>
                {fmt(s.price)}
                <small>円</small>
              </b>
            </div>
          </div>
          <button className="light-link" onClick={() => open('detail', s.code)}>
            銘柄詳細を見る <ChevronRight size={16} />
          </button>
        </div>
        <DivChart s={s} compact />
      </article>
      <article className="plan">
        <RadarArt />
        <div className="lead">
          <div className="kicker">
            <Radar size={17} /> かんたん診断
          </div>
          <h2>次の買い候補は？</h2>
          <p>
            保有株と投資目的から、
            <br />
            相性の良い銘柄を探します。
          </p>
          <button className="primary" onClick={() => go('suggest')}>
            買い候補を診断 <ArrowRight size={17} />
          </button>
        </div>
      </article>
    </div>
  )
}
export function Empty({ children, action, label }) {
  return (
    <div className="empty">
      <Radar size={32} />
      <p>{children}</p>
      {action && (
        <button className="secondary" onClick={action}>
          {label}
        </button>
      )}
    </div>
  )
}
export function Metric({ title, value, info, color = '' }) {
  return (
    <div className="metric">
      <span>{title}</span>
      <b className={color}>{value}</b>
      {info && <small>{info}</small>}
    </div>
  )
}
export const yenInt = (n) => (valid(n) ? fmt(Math.round(n)) + '円' : '—')
