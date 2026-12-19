import React, { useMemo, useState } from 'react'
import { ShieldAlert, ChevronRight, TriangleAlert } from 'lucide-react'
import { riskBand, riskFactors, riskFilters, matchesRisk } from './dividendRisk.js'
import { useApp, fmt, money } from './ui.jsx'

function riskClass(r) {
  return r?.forecastCut ? 'risk-4' : r?.score != null ? 'risk-' + riskBand(r.score) : 'risk-pending'
}

export function RiskBadge({ risk: r, compact = false }) {
  const { ranking } = useApp()
  const label = !r ? '対象外' : ranking.loading ? '確認中' : r.label
  return (
    <span className={'risk-badge ' + riskClass(r)}>
      {r?.score != null && !ranking.loading ? (
        <>
          {compact ? '減配リスク ' : ''}
          {r.score}点{!compact && '・' + label}
        </>
      ) : (
        label
      )}
    </span>
  )
}

export function RiskFilter({ value, onChange }) {
  const { ranking } = useApp()
  const options = useMemo(
    () =>
      Object.entries(riskFilters).map(([id, label]) => (
        <option key={id} value={id}>
          {label}（{fmt(ranking.rows.filter((s) => matchesRisk(s.risk, id)).length)}社）
        </option>
      )),
    [ranking.rows],
  )
  return (
    <label>
      減配危険度
      <select aria-label="減配危険度" value={value} onChange={(e) => onChange(e.target.value)}>
        <option value="">指定なし（判定保留を含む）</option>
        {options}
      </select>
      <small>件数はランキング全体です。高いほど要注意。減配予想・判定保留・無配には点数を付けません。</small>
    </label>
  )
}

export function RiskMethod() {
  return (
    <details className="risk-method">
      <summary>減配危険度の採点基準</summary>
      <p>
        高いほど減配に注意が必要な目安です。将来の減配確率を表すものではありません。安定性・バランス・値上がりの選択は影響しません。
      </p>
      <p>
        0〜19点は低い、20〜39点は比較的低い、40〜59点は要注意、60〜79点は警戒、80〜100点は高いと表示します。
      </p>
      {riskFactors.map(([name, max, description]) => (
        <p key={name}>
          <b>
            {name}（{max}点）
          </b>
          　{description}
        </p>
      ))}
      <p>
        各項目を四捨五入し、得点合計を評価できた配点で割って100倍します。配当性向・利益の悪化・連続3期以上の配当履歴がそろい、60点分以上を評価できることが条件です。取得できない項目は計算から除外します。
      </p>
      <p>
        有効な予想を優先し、足りない項目には期末から450日以内の年次決算を使います。過去の配当は特別配当を含む場合があります。株式分割や決算期の変更で金額を比較できない場合は判定を保留します。減配予想は別枠で表示し、無配や判定保留にも点数を付けません。
      </p>
    </details>
  )
}

function CutNotice({ risk: r }) {
  const f = r.forecastCut,
    a = r.actualCut
  if (!f && !a) return null
  return (
    <div className="cut-notice">
      {f && (
        <div>
          <strong>
            <TriangleAlert size={15} /> {r.label}
          </strong>
          <div>
            前期実績 {money(f.from)} → {f.period.slice(0, 7).replace('-', '/')}期予想 {money(f.to)}
          </div>
          <small>
            {f.input ? '入力データ' : f.published ? f.published.replaceAll('-', '/') + ' 公表' : '収録予想'}　
            {f.url && (
              <a href={f.url} target="_blank" rel="noreferrer">
                企業開示 ↗
              </a>
            )}
          </small>
        </div>
      )}
      {a && (
        <div>
          <strong>直近実績で減配</strong>
          <div>
            {a.year - 1}年 {money(a.from)} → {a.year}年 {money(a.to)}
          </div>
        </div>
      )}
    </div>
  )
}

export function RiskDetail({ s }) {
  const { ranking } = useApp()
  const r = s.risk
  if (!r || ranking.loading) return <p className="subtle">減配危険度を確認中…</p>
  const drivers = r.factors
    .map((f, i) => [f.points, riskFactors[i][0]])
    .filter(([n]) => n > 0)
    .sort((a, b) => b[0] - a[0])
  return (
    <section className="risk-detail" aria-label="減配危険度">
      <div className="split">
        <h3>
          <ShieldAlert size={17} />
          減配危険度
        </h3>
        <RiskBadge risk={r} />
      </div>
      <CutNotice risk={r} />
      {r.score != null && (
        <>
          <div className={'risk-meter ' + riskClass(r)}>
            <div style={{ width: r.score + '%' }} />
          </div>
          <p className="risk-note">
            {drivers.length
              ? '主な加点　' +
                drivers
                  .slice(0, 2)
                  .map(([n, name]) => name + ' +' + n + '点')
                  .join('、')
              : '評価できた項目では加点なし'}
          </p>
        </>
      )}
      {r.status === 'pending' && <p className="risk-note">{r.reasons.join('。')}。</p>}
      {r.status === 'unpaid' && <p className="risk-note">無配のため危険度の採点対象外です。</p>}
      <details className="risk-parts">
        <summary>判定の内訳　{r.coverage} / 100点分を評価</summary>
        {r.factors.map(({ points, note }, i) => (
          <div className="risk-part" key={riskFactors[i][0]}>
            <div>
              <b>{riskFactors[i][0]}</b>
              <small>{note}</small>
            </div>
            <b>{points == null ? '対象外' : points + ' / ' + riskFactors[i][1] + '点'}</b>
          </div>
        ))}
        {r.score != null && (
          <p>
            {r.sum} ÷ {r.coverage} × 100 ≈ {r.score}点
          </p>
        )}
        <RiskMethod />
      </details>
      <small>高いほど要注意。減配確率ではありません。未取得項目は除外します。</small>
    </section>
  )
}

export function PortfolioRisk() {
  const { p, ranking, open } = useApp()
  const [only, setOnly] = useState(false)
  const rows = p.positions.map((s) => ({ s, r: ranking.byCode.get(s.code)?.risk }))
  const priority = (r) => (r?.forecastCut ? 103 : r?.actualCut ? 102 : (r?.score ?? -1))
  rows.sort((x, y) => priority(y.r) - priority(x.r) || (y.r?.score ?? -1) - (x.r?.score ?? -1))
  const count = (fn) => rows.filter(({ r }) => fn(r)).length
  const needs = (r) => !!(r?.forecastCut || r?.actualCut || r?.score >= 40)
  const flagged = count(needs)
  return (
    <section className="panel padded risk-portfolio" aria-label="保有銘柄の減配リスク">
      <div className="split">
        <h2>
          <ShieldAlert size={19} />
          減配リスク
        </h2>
        <button type="button" className="link" onClick={() => open('method')}>
          採点基準
        </button>
      </div>
      {ranking.loading ? (
        <p>決算データを確認中…</p>
      ) : (
        <>
          <div className="risk-counts">
            <span>
              減配予想 <b>{count((r) => r?.forecastCut)}</b>
            </span>
            <span>
              直近減配 <b>{count((r) => r?.actualCut)}</b>
            </span>
            <span>
              40点以上 <b>{count((r) => r?.score >= 40)}</b>
            </span>
            <span>
              判定保留 <b>{count((r) => r?.status === 'pending')}</b>
            </span>
          </div>
          <div className="switch" role="group" aria-label="減配リスクの表示範囲">
            {[false, true].map((v) => (
              <button
                type="button"
                key={String(v)}
                aria-pressed={v === only}
                className={v === only ? 'on' : ''}
                onClick={() => setOnly(v)}
              >
                {v ? '減配・40点以上（' + flagged + '）' : '保有すべて（' + p.count + '）'}
              </button>
            ))}
          </div>
          {rows
            .filter(({ r }) => !only || needs(r))
            .map(({ s, r }) => {
              const content = (
                <>
                  <span>
                    <b>{s.name}</b>
                    <small>
                      {s.code} ・ {s.sector}
                    </small>
                    {r?.forecastCut && (
                      <small className="cut-text">
                        予想 {money(r.forecastCut.from)} → {money(r.forecastCut.to)}
                      </small>
                    )}
                    {r?.actualCut && (
                      <small className="cut-text">
                        実績 {money(r.actualCut.from)} → {money(r.actualCut.to)}
                      </small>
                    )}
                  </span>
                  <RiskBadge risk={r} />
                </>
              )
              return r ? (
                <button
                  type="button"
                  className="risk-position"
                  key={s.code}
                  onClick={() => open('detail', s.code)}
                >
                  {content}
                  <ChevronRight size={15} />
                </button>
              ) : (
                <div className="risk-position" key={s.code}>
                  {content}
                </div>
              )
            })}
          {only && !flagged && <p className="subtle">該当する銘柄はありません。</p>}
          <small>
            件数には重複があります。ランキングのデータで判定し、保有画面の手入力値は使いません。判定保留は低リスクを意味しません。
          </small>
        </>
      )}
    </section>
  )
}
