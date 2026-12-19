import React, { useMemo, useRef, useState } from 'react'
import {
  ArrowLeft,
  CalendarDays,
  ChartNoAxesCombined,
  ChevronRight,
  SlidersHorizontal,
  Target,
} from 'lucide-react'
import { useApp, Dialog, fmt, signed, yenInt } from './ui.jsx'
import { defaults, limits, planIncome, simulateIncome, validReceipt, validScenario } from './income.js'

export function IncomeButtons() {
  const { open } = useApp()
  return (
    <div className="income-buttons">
      <button type="button" onClick={() => open('calendar')} aria-label="配当金受け取りカレンダー">
        <CalendarDays />
        <span>
          受取カレンダー<small>今月から12か月</small>
        </span>
        <ChevronRight size={15} />
      </button>
      <button type="button" onClick={() => open('simulation')} aria-label="配当金シミュレーション">
        <ChartNoAxesCombined />
        <span>
          配当金シミュレーション<small>積立・増配・再投資</small>
        </span>
        <ChevronRight size={15} />
      </button>
    </div>
  )
}

function Switch({ value, choose, options, label }) {
  return (
    <div className="switch pay-switch" role="group" aria-label={label}>
      {options.map(([id, name]) => (
        <button
          key={String(id)}
          type="button"
          aria-pressed={value === id}
          className={value === id ? 'on' : ''}
          onClick={() => choose(id)}
        >
          {name}
        </button>
      ))}
    </div>
  )
}
const yen = (n) => (Number.isFinite(n) && n > 0 && n < 0.5 ? '1円未満' : yenInt(n))
const compact = (n) => (n >= 1e8 ? fmt(n / 1e8, 1) + '億円' : n >= 1e5 ? fmt(n / 1e4, 1) + '万円' : yen(n))
const labelDate = (key) => key.slice(0, 4) + '年' + Number(key.slice(5, 7)) + '月'

function Coverage({ plan, supplement, setSupplement }) {
  return (
    <div className="pay-coverage">
      <span>
        保有 {plan.rows.length} 銘柄のうち {plan.rows.length - plan.missing} 銘柄を集計
        {plan.added > 0 && '（実績で補完 ' + plan.added + ' 銘柄）'}
      </span>
      {plan.missing > 0 && <span>　金額不明 {plan.missing} 銘柄は除外</span>}
      {!!plan.available && (
        <label className="pay-check">
          <input type="checkbox" checked={supplement} onChange={(e) => setSupplement(e.target.checked)} />
          予想不明分を直近実績で補う（{plan.available}銘柄）
        </label>
      )}
    </div>
  )
}

function TaxNote() {
  return (
    <p className="subtle">
      手取りは課税分の税率を20.315%とした概算です。NISAで株式数比例配分方式などの非課税条件を満たす分は、非課税株数に設定できます。端数処理や税制変更は考慮しません。
    </p>
  )
}

function Calendar({ plan, field, selected, select, settings, edit }) {
  const max = Math.max(...plan.months.map((m) => m[field]))
  const idx =
    selected ??
    Math.max(
      0,
      plan.months.findIndex((m) => m.items.length),
    )
  const current = plan.months[idx]
  const known = plan.rows.length > plan.missing
  const allocated = known && (max > 0 || !plan.unscheduled.count)
  return (
    <>
      <div className="pay-summary">
        <div>
          <small>年間配当 {field === 'net' ? '・手取り' : '・税引前'}</small>
          <b>{known ? yen(plan[field]) : '—'}</b>
        </div>
        <div>
          <small>月平均</small>
          <b>{known ? yen(plan[field] / 12) : '—'}</b>
        </div>
      </div>
      {plan.unscheduled.count > 0 && (
        <div className="warning">
          受取月が未設定の{plan.unscheduled.count}銘柄（{yen(plan.unscheduled[field])}
          ）は年額にのみ含めています。
        </div>
      )}
      <div className="pay-toolbar">
        <b>
          {labelDate(plan.months[0].key)} 〜 {labelDate(plan.months[11].key)}
        </b>
        <button className="link" onClick={settings}>
          <SlidersHorizontal size={14} />
          銘柄別設定
        </button>
      </div>
      <div className="pay-caption">受取月の目安です。月を選ぶと内訳が表示されます。</div>
      <div className="month-grid" role="group" aria-label="月別の配当金">
        {plan.months.map((m, i) => (
          <button key={m.key} aria-pressed={i === idx} onClick={() => select(i)}>
            <span>
              {m.month}月 {i === 0 && <small>今月</small>}
            </span>
            <b>{allocated ? compact(m[field]) : '—'}</b>
            <span className="month-scale">
              <i style={{ width: (max > 0 ? (100 * m[field]) / max : 0) + '%' }} />
            </span>
          </button>
        ))}
      </div>
      <div className="pay-toolbar month-title">
        <h3>{labelDate(current.key)}の内訳</h3>
        <b>{allocated ? yen(current[field]) : '—'}</b>
      </div>
      {!current.items.length && (
        <p className="subtle">
          {allocated ? 'この月に割り当てた配当はありません。' : '金額・受取月を確認できる銘柄がありません。'}
        </p>
      )}
      {current.items.map(({ pos, date, basis, ...amount }, i) => (
        <button className="pay-stock" key={pos.s.code + '-' + i} onClick={() => edit(pos.s.code)}>
          <span>
            <b>{pos.s.name}</b>
            <small>
              {pos.s.code} ・ {fmt(pos.s.qty)}株 ・{' '}
              {pos.fallback ? '実績で補完' : pos.s.dividendSource || '予想'}
            </small>
          </span>
          <span>
            <b>{yen(amount[field])}</b>
            <small>{date ? '支払日 ' + date.slice(5).replace('-', '/') : basis}</small>
          </span>
          <ChevronRight size={15} />
        </button>
      ))}
      <button className="secondary full pay-settings" onClick={settings}>
        受取月・配分・非課税株数を設定
      </button>
      <p className="subtle">
        今月を含む12か月の目安です。現在の株数を各権利確定日に保有していたと仮定し、入金済みかどうかは判定しません。金額は円単位で四捨五入しています。
      </p>
      <details className="pay-notes">
        <summary>受取月と手取りの計算方法</summary>
        <p>
          手動設定を優先し、未設定なら年間配当と合計が一致する各回の配当を使います。支払日の取得分は日付を表示し、対象期間外なら同月の目安、支払日が不明なら基準日の3か月後とします。
        </p>
        <p>
          内訳がない場合は決算月の3か月後と9か月後に半額ずつ割り当てます。決算期も不明なら月別集計から除外します。権利落ち日と入金日は異なります。実際の支払日は企業の開示でご確認ください。
        </p>
        <TaxNote />
      </details>
    </>
  )
}

function StockSettings({ plan, edit }) {
  return (
    <>
      <p className="subtle">
        銘柄を選んで、受取月や配分を変更できます。年間の配当額は保有銘柄の編集画面で指定できます。
      </p>
      {plan.rows.map(({ s, exempt, gross, settings }) => (
        <button className="pay-stock" key={s.code} onClick={() => edit(s.code)}>
          <span>
            <b>{s.name}</b>
            <small>
              {s.code} ・ 非課税 {fmt(exempt)} / {fmt(s.qty)} 株
            </small>
          </span>
          <span>
            <b>
              {gross == null
                ? '金額不明'
                : gross === 0
                  ? '無配'
                  : settings.length
                    ? settings
                        .map((p) => p.month)
                        .sort((a, b) => a - b)
                        .join('・') + '月'
                    : '月未設定'}
            </b>
            <small>{!settings.length ? '要設定' : settings[0].basis === '手動' ? '手動' : '自動'}</small>
          </span>
          <ChevronRight size={15} />
        </button>
      ))}
      <TaxNote />
    </>
  )
}

function ReceiptEditor({ pos, close }) {
  const { prefState, update, notify } = useApp()
  const [base] = useState(prefState)
  const { s } = pos
  const old = base.prefs.hold[s.code]
  const [manual, setManual] = useState(!!old.receipt?.months)
  const [weights, setWeights] = useState(() => {
    const out = {}
    for (const p of pos.settings) out[p.month] = (out[p.month] ?? 0) + p.weight
    return out
  })
  const [exempt, setExempt] = useState(String(pos.exempt))
  const [saving, setSaving] = useState(false)
  const months = manual
    ? Object.entries(weights).map(([month, weight]) => ({ month: Number(month), weight: Number(weight) }))
    : null
  const config = { months, exempt: exempt === '' ? NaN : Number(exempt) }
  const valid = validReceipt(config, old.qty)
  const sum = months?.reduce((a, p) => a + p.weight, 0)
  function toggle(m) {
    const next = { ...weights }
    if (Object.hasOwn(next, m)) delete next[m]
    else next[m] = 1
    setWeights(next)
  }
  async function save() {
    if (!valid || saving) return
    setSaving(true)
    const position = { ...old }
    if (!manual && !config.exempt) delete position.receipt
    else position.receipt = config
    const ok = await update({ hold: { ...base.prefs.hold, [s.code]: position } }, base)
    setSaving(false)
    if (ok) {
      notify('配当の受取設定を保存しました')
      close()
    }
  }
  return (
    <>
      <div className="pay-toolbar">
        <h3>{s.name}</h3>
        <small>
          {s.code} ・ {fmt(old.qty)}株
        </small>
      </div>
      <Switch
        value={manual}
        choose={setManual}
        label="受取月の設定方法"
        options={[
          [false, '自動'],
          [true, '手動で指定'],
        ]}
      />
      {!manual ? (
        <p className="subtle">
          {pos.fiscal
            ? '決算期 ' +
              pos.fiscal.slice(0, 7).replace('-', '/') +
              ' を基準に、取得できた支払日または推定月を使用します。'
            : '決算期不明です。手動で受取月を指定できます。'}
        </p>
      ) : (
        <>
          <p>実際に配当を受け取る月を選択してください。</p>
          <div className="month-pick">
            {Array.from({ length: 12 }, (_, i) => (
              <button
                type="button"
                key={i}
                aria-pressed={Object.hasOwn(weights, i + 1)}
                onClick={() => toggle(i + 1)}
              >
                {i + 1}月
              </button>
            ))}
          </div>
          <p className="subtle">
            配分は比率で指定します。均等ならすべて1、年2回で4割と6割なら4と6を入力してください。
          </p>
          {months.map((p) => (
            <label key={p.month} className="weight-row">
              {p.month}月
              <input
                aria-label={p.month + '月の配分'}
                type="number"
                inputMode="decimal"
                step="any"
                min="0.0001"
                max="100000"
                value={weights[p.month]}
                onChange={(e) => setWeights({ ...weights, [p.month]: e.target.value })}
              />
              <span>{sum > 0 ? fmt((100 * p.weight) / sum, 1) + '%' : '—'}</span>
            </label>
          ))}
        </>
      )}
      <label className="pay-free">
        非課税株数（株）
        <input
          type="number"
          min="0"
          max={old.qty}
          inputMode="numeric"
          value={exempt}
          onChange={(e) => setExempt(e.target.value)}
        />
      </label>
      <div className="pay-toolbar">
        <button className="link" onClick={() => setExempt('0')}>
          全株を課税
        </button>
        <button className="link" onClick={() => setExempt(String(old.qty))}>
          全株を非課税
        </button>
      </div>
      <TaxNote />
      {!valid && (
        <p className="warning" role="alert">
          受取月は手動の場合に1つ以上、配分は正の数、非課税株数は0〜{fmt(old.qty)}の整数で入力してください。
        </p>
      )}
      <button className="primary full" disabled={!valid || saving} onClick={save}>
        受取設定を保存
      </button>
    </>
  )
}

const fields = {
  principal: '初期投資額（円）',
  monthly: '毎月の積立額（円）',
  rate: '購入利回り（%）',
  growth: '年間増配率（%）',
  years: '運用期間（年）',
  goal: '目標の月平均（円）',
}

function Projection({ rows, field, goal, reinvest }) {
  const last = rows.at(-1)
  const max = Math.max(1, ...rows.map((r) => r[field]))
  const reached = rows.find((r) => r[field] >= goal * 12)
  const x = (i) => 4 + (292 * i) / last.year
  const y = (r) => 83 - (76 * r[field]) / max
  const points = rows.map((r, i) => x(i) + ',' + y(r)).join(' ')
  return (
    <>
      <div className="pay-plot" aria-live="polite">
        <div className="pay-toolbar">
          <span>{last.year}年後の年間配当</span>
          <small>{field === 'net' ? '手取り' : '税引前'}</small>
        </div>
        <b>{yen(last[field])}</b>
        <span>月平均 {yen(last[field] / 12)}</span>
        <svg
          viewBox="0 0 300 90"
          role="img"
          aria-label={
            '年間配当の推移　現在' + yen(rows[0][field]) + 'から' + last.year + '年後' + yen(last[field])
          }
        >
          <defs>
            <linearGradient id="income-fade" x1="0" x2="0" y1="0" y2="1">
              <stop stopColor="#8271f5" stopOpacity="0.38" />
              <stop offset="1" stopColor="#8271f5" stopOpacity="0.02" />
            </linearGradient>
          </defs>
          {[7, 45, 83].map((v) => (
            <path key={v} d={'M4 ' + v + ' H296'} stroke="#d9d6f2" strokeDasharray="3 3" />
          ))}
          <polygon points={'4,83 ' + points + ' 296,83'} fill="url(#income-fade)" />
          <polyline
            points={points}
            stroke="currentColor"
            fill="none"
            strokeWidth="2.4"
            strokeLinejoin="round"
          />
          {rows.map((r, i) => (
            <circle
              key={i}
              cx={x(i)}
              cy={y(r)}
              r={i === last.year || i === 0 ? 3.5 : 1.75}
              fill="currentColor"
            />
          ))}
        </svg>
        <div className="pay-toolbar">
          <small>現在 {compact(rows[0][field])}</small>
          <small>
            {last.year}年後 {compact(last[field])}
          </small>
        </div>
      </div>
      {goal > 0 && (
        <div className="pay-goal">
          <Target size={18} />
          <span>
            月平均{yen(goal)}の目標{' '}
            <b>
              {reached ? (reached.year === 0 ? '現在達成' : reached.year + '年後に初達成') : '期間内に未達'}
            </b>
            {reached && last[field] < goal * 12 && '（最終年は未達）'}
          </span>
        </div>
      )}
      <div className="pay-summary pay-total">
        <div>
          <small>累計配当{reinvest ? '（再投資含む）' : ''}</small>
          <b>{yen(field === 'net' ? last.totalNet : last.totalGross)}</b>
        </div>
        <div>
          <small>追加投資{reinvest ? '＋再投資' : 'の累計'}</small>
          <b>{yen(last.contributed + last.reinvested)}</b>
        </div>
      </div>
      <details className="pay-notes">
        <summary>年ごとの配当を見る</summary>
        <table aria-label="年別の配当試算">
          <thead>
            <tr>
              <th>経過</th>
              <th>年間配当</th>
              <th>月平均</th>
              <th>累計配当</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.year}>
                <th>{r.year ? r.year + '年後' : '現在'}</th>
                <td>{yen(r[field])}</td>
                <td>{yen(r[field] / 12)}</td>
                <td>{yen(field === 'net' ? r.totalNet : r.totalGross)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </>
  )
}

const initialMode = (saved) => saved?.growthMode ?? (saved?.growth && !saved.custom ? 'manual' : 'latest')

function GrowthBreakdown({ last, field, opts }) {
  const positions = last.breakdown
  const applied = positions.filter((r) => r.comparison)
  const flat = positions.filter((r) => !r.comparison && r.pos.gross > 0).length
  const years = opts.growthYears ?? opts.years
  const high = applied.find((r) => r.comparison.rate >= 30)
  return (
    <div className="income-growth">
      <details>
        <summary>
          銘柄別の内訳　増配率を反映 {applied.length}銘柄{flat > 0 && ' ・ 据え置き ' + flat + '銘柄'}
        </summary>
        <div className="pay-caption">
          {opts.growthMode === 'latest'
            ? '今期予想と前期実績を比較し、比較できなければ直近2期の実績を使用します。'
            : '連続4期の配当実績から3年間の年平均増配率を計算します。'}
          手入力の配当は開始額にのみ使います。計算には丸める前の増配率を使います。
        </div>
        <div className="growth-legend">
          <span>銘柄・年率の根拠</span>
          <span>現在 → {last.year}年後</span>
        </div>
        {positions.map(({ pos, comparison: c, ...future }) => (
          <div className="growth-line" key={pos.s.code}>
            <div>
              <b>{pos.s.name}</b>
              <span className={c?.rate > 0 ? 'up' : c?.rate < 0 ? 'down' : ''}>
                {c ? signed(c.rate, 2) : pos.gross == null ? '対象外' : pos.gross === 0 ? '無配' : '0%で試算'}
              </span>
            </div>
            <div>
              <span>
                {pos.s.code} ・ {pos.fallback ? '実績で補完' : pos.s.dividendSource || '年額'}
              </span>
              <b>{pos.gross == null ? '配当額不明' : yen(pos[field]) + ' → ' + yen(future[field])}</b>
            </div>
            {c ? (
              <small>
                1株配当　{c.year - c.years}年 {fmt(c.from, 2)}円 → {c.year}年
                {c.kind === '予想' ? '予想' : '実績'} {fmt(c.to, 2)}円{c.fixed && '（固定例を使用）'}
              </small>
            ) : (
              pos.gross > 0 && (
                <small>
                  {pos.rates?.blocked
                    ? '株式分割や決算期の確認が必要です。'
                    : '比較できる連続した配当データが不足しています。'}
                </small>
              )
            )}
          </div>
        ))}
        {last.purchases[field] > 0 && (
          <div className="growth-legend">
            <span>積立・再投資分</span>
            <b>{yen(last.purchases[field])}</b>
          </div>
        )}
      </details>
      {high && years > 1 && (
        <div className="growth-warning">
          {high.pos.s.name}は年率{signed(high.comparison.rate, 1)}が{years}
          年間続く想定です。特別配当などで一時的に増えた年は、試算額が大きく膨らみます。
        </div>
      )}
    </div>
  )
}

function Simulator({ plan, field, coverage, settings, supplement }) {
  const { update, prefState, notify } = useApp()
  const [base, setBase] = useState(prefState)
  const [useHold, choose] = useState(!!plan.rows.length && !base.prefs.simulation?.custom)
  const [saved, setSaved] = useState(null)
  const resultRef = useRef(null)
  const [values, set] = useState(() => base.prefs.simulation ?? defaults)
  const [busy, busySet] = useState(false)
  const [mode, setMode] = useState(() => initialMode(base.prefs.simulation))
  const [duration, setDuration] = useState(base.prefs.simulation?.growthYears ?? null)
  const individual = useHold && mode !== 'manual'
  const change = (k, v) => {
    setSaved(null)
    set({ ...values, [k]: v })
  }
  const opts = Object.fromEntries(
    Object.keys(defaults).map((k) => [
      k,
      typeof defaults[k] === 'boolean' ? values[k] : values[k] === '' ? NaN : Number(values[k]),
    ]),
  )
  opts.custom = !useHold
  opts.growthMode = mode
  opts.growthYears = duration <= opts.years ? duration : null
  opts.supplement = supplement
  if (
    useHold &&
    !(Number.isInteger(opts.principal) && opts.principal >= 0 && opts.principal <= limits.principal[1])
  )
    opts.principal = defaults.principal
  const missing = useHold && plan.rows.length === plan.missing
  const valid = validScenario(opts)
  const rows = !missing && valid ? simulateIncome(useHold ? plan : null, opts) : null
  function input(k) {
    const [min, max] = limits[k]
    return (
      <label key={k}>
        {k === 'growth' && individual ? '買付分の増配率（%）' : fields[k]}
        <input
          type="number"
          inputMode={['rate', 'growth'].includes(k) ? 'decimal' : 'numeric'}
          step={['rate', 'growth'].includes(k) ? 'any' : 1}
          required
          min={min}
          max={max}
          value={values[k]}
          onChange={(e) => change(k, e.target.value)}
        />
      </label>
    )
  }
  async function save() {
    if (busy || !rows) return
    busySet(true)
    if (await update({ simulation: opts }, base)) {
      setBase({ ...base, prefs: { ...base.prefs, simulation: opts } })
      setSaved(JSON.stringify(opts))
      notify('試算条件を保存しました')
    }
    busySet(false)
  }
  return (
    <>
      {!!plan.rows.length && (
        <Switch
          label="試算の開始条件"
          value={useHold}
          choose={(v) => {
            choose(v)
            setSaved(null)
          }}
          options={[
            [true, '保有銘柄から'],
            [false, '元本を指定'],
          ]}
        />
      )}
      {useHold ? (
        <>
          {coverage}
          <button className="link pay-link" onClick={settings}>
            非課税株数を設定
          </button>
        </>
      ) : (
        input('principal')
      )}
      {useHold && (
        <div className="growth-controls">
          <h3>保有銘柄の増配率</h3>
          <Switch
            label="保有銘柄の増配率"
            value={mode}
            choose={setMode}
            options={[
              ['latest', '直近の増配率'],
              ['three', '3年平均'],
              ['manual', '一律入力'],
            ]}
          />
          {individual && (
            <>
              <div className="fields">
                {input('years')}
                <label>
                  増配率の適用期間
                  <select
                    aria-label="増配率の適用期間"
                    value={opts.growthYears ?? ''}
                    onChange={(e) => setDuration(e.target.value ? Number(e.target.value) : null)}
                  >
                    <option value="">全期間</option>
                    {Array.from(
                      {
                        length:
                          Number.isInteger(opts.years) && opts.years > 0 && opts.years <= limits.years[1]
                            ? opts.years
                            : 0,
                      },
                      (_, i) => (
                        <option key={i} value={i + 1}>
                          {i + 1}年間
                        </option>
                      ),
                    )}
                  </select>
                </label>
              </div>
              <p className="subtle">
                {mode === 'latest'
                  ? '今期予想の前期比を優先し、なければ実績の前年比を使います。'
                  : '過去3年間の年平均増配率を使います。'}
                減配も反映し、率が不明な銘柄と適用期間後の配当は据え置きます。
              </p>
            </>
          )}
        </div>
      )}
      <div className="pay-result" ref={resultRef}>
        {rows ? (
          <>
            {individual && <GrowthBreakdown last={rows.at(-1)} field={field} opts={opts} />}
            <Projection rows={rows} field={field} goal={opts.goal} reinvest={opts.reinvest} />
          </>
        ) : (
          <div className="warning" role="alert">
            {missing
              ? '集計できる配当がありません。元本を指定して試算できます。'
              : !valid
                ? '入力範囲を確認してください。運用期間は1〜40年、手入力の増配率は−100〜100%、購入利回りは0〜100%です。'
                : '試算額が大きすぎます。金額や期間を小さくしてください。'}
          </div>
        )}
      </div>
      <div className="pay-toolbar">
        <h3>試算条件</h3>
        <button
          className="link"
          onClick={() => {
            setSaved(null)
            set(defaults)
            setMode('latest')
            setDuration(null)
          }}
        >
          初期値に戻す
        </button>
      </div>
      <button
        type="button"
        className="pay-preview"
        onClick={() => resultRef.current?.scrollIntoView({ block: 'start' })}
      >
        {rows ? (
          <>
            <span>
              {opts.years}年後 ・ {field === 'net' ? '手取り' : '税引前'}
            </span>
            <b>年 {yen(rows.at(-1)[field])}</b>
            <span>結果へ ↑</span>
          </>
        ) : (
          <span>試算の条件を確認してください ↑</span>
        )}
      </button>
      {individual && (
        <p className="subtle">以下の利回りと増配率は、年末に積立・再投資で新たに買う分だけに適用します。</p>
      )}
      <div className="fields pay-inputs">
        {(individual ? ['monthly', 'rate', 'growth', 'goal'] : ['monthly', 'rate', 'growth', 'years']).map(
          input,
        )}
      </div>
      <button
        className="link pay-sign"
        type="button"
        onClick={() => change('growth', String(-Number(values.growth || 0)))}
      >
        増配率の＋／−を反転
      </button>
      {!individual && input('goal')}
      <label className="pay-check">
        <input
          type="checkbox"
          checked={values.reinvest}
          onChange={(e) => change('reinvest', e.target.checked)}
        />
        手取り配当を全額再投資する
      </label>
      <label className="pay-check">
        <input type="checkbox" checked={values.free} onChange={(e) => change('free', e.target.checked)} />
        {useHold ? '追加投資・再投資' : '指定元本・積立・再投資'}を非課税で試算
      </label>
      <button className="secondary full pay-save" disabled={busy || !rows} onClick={save}>
        試算条件を保存
      </button>
      {saved === JSON.stringify(opts) && (
        <p className="good" role="status">
          試算条件をこの端末に保存しました。
        </p>
      )}
      <p className="subtle">
        入力と同時に再計算します。積立と再投資は年末にまとめて購入し、翌年分から配当を加算します。増配率はマイナスも指定できます。購入利回りは新規資金に適用します。
      </p>
      <details className="pay-notes">
        <summary>計算の前提と保存内容</summary>
        <p>
          {individual &&
            '保有銘柄ごとに年間配当を指定年数だけ複利で計算し、合算します。追加購入分には買付分の増配率を運用終了まで使用します。'}
          年初に見込んだ配当をその年に受け取り、増配と購入を反映した翌年の年額を「○年後」に表示します。累計はその時点までに受け取った配当の合計です。月平均は年間配当を12で割った値です。
        </p>
        <p>
          利回りと増配率は仮定です。株価変動・単元・手数料・非課税枠の上限は考慮しません。将来の受取額は保証されません。
        </p>
        <TaxNote />
        <p>
          試算条件を端末に保存します。銘柄別の増配率は、開くたびに最新の収録データで計算します。実際の保有株数は変わりません。
        </p>
      </details>
    </>
  )
}

export function IncomeDialog({ simulation, close }) {
  const { p, prefs, ranking, day, open } = useApp()
  const [field, show] = useState('gross')
  const [supplement, include] = useState(
    () => simulation && (prefs.simulation?.supplement ?? initialMode(prefs.simulation) !== 'manual'),
  )
  const [selected, select] = useState(null)
  const [list, setList] = useState(false)
  const [code, edit] = useState(null)
  const ref = useRef()
  const plan = useMemo(
    () => planIncome(p.positions, prefs.hold, ranking.byCode, day, supplement),
    [p, prefs.hold, ranking.byCode, day, supplement],
  )
  const pos = plan.rows.find((r) => r.s.code === code)
  const coverage = <Coverage plan={plan} supplement={supplement} setSupplement={include} />
  function change(fn) {
    if (!ref.current) return
    fn()
    const dialog = ref.current.closest('dialog')
    dialog.scrollTop = 0
    dialog.focus({ preventScroll: true })
  }
  const back = () =>
    change(() => {
      if (code) edit(null)
      else setList(false)
    })
  const settings = () => change(() => setList(true))
  const stock = (c) => change(() => edit(c))
  const title = simulation ? '配当金シミュレーション' : '配当金受け取りカレンダー'
  return (
    <Dialog title={title} close={close} wide>
      <div className="income-view" ref={ref}>
        {(code || list) && (
          <button className="link pay-back" onClick={back}>
            <ArrowLeft size={15} />
            {code && list ? '銘柄別設定' : simulation ? '試算に戻る' : 'カレンダーに戻る'}
          </button>
        )}
        <div hidden={!!code || list}>
          <Switch
            label="配当金の表示"
            value={field}
            choose={show}
            options={[
              ['gross', '税引前'],
              ['net', '手取り（概算）'],
            ]}
          />
          {simulation ? (
            <Simulator
              plan={plan}
              field={field}
              coverage={coverage}
              settings={settings}
              supplement={supplement}
            />
          ) : !plan.rows.length ? (
            <>
              <p>保有銘柄を登録すると、月ごとの受取見込みを確認できます。</p>
              <button className="primary full" onClick={() => open('holding')}>
                保有株を追加
              </button>
            </>
          ) : (
            <>
              {coverage}
              <Calendar
                plan={plan}
                field={field}
                selected={selected}
                select={select}
                settings={settings}
                edit={stock}
              />
            </>
          )}
        </div>
        {code ? (
          pos ? (
            <ReceiptEditor key={pos.s.code} pos={pos} close={back} />
          ) : (
            <p>この銘柄は保有一覧から削除されました。</p>
          )
        ) : (
          list && <StockSettings plan={plan} edit={stock} />
        )}
      </div>
    </Dialog>
  )
}
