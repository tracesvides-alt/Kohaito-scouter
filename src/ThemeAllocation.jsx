import React, { useState } from 'react'
import { ChevronDown, ChevronRight } from 'lucide-react'
import { themeAllocation } from './themeAllocation.js'
import { themes, roles } from './themeMatcher.js'
import { useApp, pct, yenInt, fmt } from './ui.jsx'

const metrics = { value: '評価額', income: '配当金', count: '銘柄数' }
const amountText = (n, metric) => (metric === 'count' ? fmt(n) + '銘柄' : yenInt(n))

function Members({ members, metric }) {
  const { open, ranking } = useApp()
  return (
    <ul className="exposure-members">
      {members.map(({ stock, amount, roles: ids, reason }) => {
        const code = stock.code
        const content = (
          <>
            <span className="exposure-name">
              <b>{stock.name}</b>
              <small>
                {code} ・ {stock.sector}
              </small>
              <small className={ids?.includes('mention') ? '' : 'exposure-role'}>
                {reason || ids.map((id) => roles[id]).join(' / ')}
              </small>
            </span>
            <span className="exposure-amount">
              {metric === 'count' ? fmt(stock.qty) + '株' : yenInt(amount)}
            </span>
          </>
        )
        return (
          <li key={code}>
            {ranking.byCode.has(code) ? (
              <button type="button" className="exposure-member" onClick={() => open('detail', code)}>
                {content}
                <ChevronRight size={16} />
              </button>
            ) : (
              <div className="exposure-member">{content}</div>
            )}
          </li>
        )
      })}
    </ul>
  )
}

function OtherHoldings({ members, metric }) {
  const [expanded, setExpanded] = useState(false)
  return (
    <details className="exposure-others" onToggle={(e) => setExpanded(e.currentTarget.open)}>
      <summary>該当しない銘柄の内訳（{members.length}銘柄）</summary>
      {expanded && <Members members={members} metric={metric} />}
    </details>
  )
}

function ThemeRow({ row, metric, total }) {
  const [expanded, setExpanded] = useState(false)
  const { id, amount, members, share, reviewed, automatic, sectors, missing } = row
  return (
    <div className="exposure-row">
      <button
        type="button"
        className="exposure-toggle"
        aria-expanded={expanded}
        onClick={() => setExpanded((x) => !x)}
      >
        <span className="exposure-label">
          <b>{themes[id]}</b>
          <small>
            {members.length}銘柄 ・ {sectors}業種{missing > 0 && ' ・ ' + missing + '銘柄未取得'}
          </small>
        </span>
        <span className="exposure-track" aria-hidden="true">
          {share != null && (
            <>
              <span className="exposure-known" style={{ width: (100 * reviewed) / total + '%' }} />
              <span className="exposure-auto" style={{ width: (100 * automatic) / total + '%' }} />
            </>
          )}
        </span>
        <span className="exposure-figures">
          <b>{pct(share, 1)}</b>
          {metric !== 'count' && <small>{amount == null ? '未取得' : yenInt(amount)}</small>}
        </span>
        <ChevronDown size={17} />
      </button>
      {expanded && (
        <>
          <div className="exposure-breakdown">
            {['reviewed', 'automatic'].map((k) => {
              const subset = members.filter((m) => m.roles.includes('mention') === (k === 'automatic'))
              if (!subset.length) return null
              const sum = subset.some((m) => m.amount != null) ? row[k] : null
              return (
                <span key={k}>
                  {k === 'reviewed' ? '個別確認' : '自動抽出'}　{amountText(sum, metric)}（
                  {pct(total > 0 && sum != null ? (100 * sum) / total : null, 1)}）
                </span>
              )
            })}
          </div>
          <Members members={members} metric={metric} />
        </>
      )}
    </div>
  )
}

export function ThemeAllocation() {
  const { p, themeIndex } = useApp()
  const [choice, choose] = useState(null)
  const [filter, setFilter] = useState('')
  const metric = choice ?? (p.missingPrice ? 'count' : 'value')
  const { rows, total, missing, others } = themeAllocation(p, themeIndex, metric, filter)
  return (
    <section
      className="panel padded exposure"
      id="theme-allocation"
      aria-label="テーマ別の構成"
      tabIndex={-1}
    >
      <div className="split alloc-head">
        <h2>テーマ別の構成</h2>
        <div className="switch" role="group" aria-label="テーマの集計基準">
          {Object.entries(metrics).map(([key, label]) => (
            <button
              type="button"
              key={key}
              aria-pressed={metric === key}
              className={metric === key ? 'on' : ''}
              onClick={() => choose(key)}
            >
              {label}
            </button>
          ))}
        </div>
      </div>
      <div className="exposure-settings">
        <select
          aria-label="保有銘柄のテーマとの関わり方"
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
        >
          <option value="">すべての関わり方</option>
          <option value="reviewed">個別確認のみ</option>
          <option value="provider">製品・サービスと部材・インフラ</option>
          {Object.entries(roles).map(([id, label]) => (
            <option key={id} value={id}>
              {label}のみ
            </option>
          ))}
        </select>
        <div className="exposure-legend">
          <span>
            <i className="exposure-known" />
            個別確認
          </span>
          <span>
            <i className="exposure-auto" />
            自動抽出
          </span>
        </div>
      </div>
      <div className="exposure-base" role="status">
        <strong>{rows.length}テーマ</strong>
        <span>
          該当 {p.count - others.length} / {p.count}銘柄
        </span>
        {metric !== 'count' && (
          <span>
            {metric === 'income' ? '年間予想配当' : '評価額'}
            {missing > 0 ? '（判明分）' : '合計'} {yenInt(total)}
          </span>
        )}
      </div>
      {choice == null && p.missingPrice > 0 && (
        <p className="hint">株価が不明な銘柄があるため、銘柄数で表示しています。</p>
      )}
      {missing > 0 && (
        <p className="hint">
          {metric === 'value' ? '株価' : '年間予想配当'}が不明な{missing}
          銘柄を金額と比率の計算から除外しています。
        </p>
      )}
      {!(total > 0) && (
        <p className="hint">
          合計が{total === 0 ? '0円' : '不明'}のため比率を表示できません。「銘柄数」で確認できます。
        </p>
      )}
      {rows.length > 0 ? (
        <>
          <p className="exposure-help">
            保有全体に占める割合です。テーマ間で銘柄が重複するため、合計が100%を超えることがあります。
          </p>
          {rows.map((row) => (
            <ThemeRow key={row.id} row={row} metric={metric} total={total} />
          ))}
          <p className="exposure-help">
            {metric === 'count'
              ? '同じテーマ内では、複数の関わり方があっても1銘柄と数えます。'
              : '事業別の売上比率にかかわらず、各テーマに該当銘柄の全額を計上します。'}
            自動抽出には業界動向や取引先に関する記載も含まれます。
          </p>
        </>
      ) : (
        <p className="exposure-help">
          {filter
            ? '選んだ関わり方に該当する保有銘柄はありません。'
            : '保有銘柄に先進テーマの登録はありません。'}
        </p>
      )}
      {others.length > 0 && <OtherHoldings members={others} metric={metric} />}
    </section>
  )
}
