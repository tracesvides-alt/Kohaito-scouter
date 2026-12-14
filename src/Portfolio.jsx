import React, { useState } from 'react'
import {
  Plus,
  Pencil,
  ShieldCheck,
  Scale,
  TrendingUp,
  ChevronRight,
  ArrowRight,
  Search,
  Radar,
  RotateCcw,
} from 'lucide-react'
import { recommend, objectives, sectors } from './finance.js'
import {
  useApp,
  Metric,
  Dialog,
  Empty,
  Identity,
  match,
  Favorite,
  DonutScore,
  money,
  fmt,
  pct,
  signed,
  tone,
  yenInt,
} from './ui.jsx'
export function Holding({ code, close }) {
  const { stocks, prefs, update, notify, put } = useApp()
  const [custom, manual] = useState(false),
    [q, query] = useState(''),
    [selected, select] = useState(code),
    [error, setError] = useState('')
  const old = prefs.hold[selected]
  const s = stocks.find((x) => x.code === selected)
  function save(p) {
    const hold = { ...prefs.hold }
    if (!p) delete hold[selected]
    else hold[p.code] = { qty: p.qty, cost: p.cost }
    update({ hold })
    close()
    notify(p ? '保有株を保存しました' : '保有株から削除しました')
  }
  async function submit(e) {
    e.preventDefault()
    const r = Object.fromEntries(new FormData(e.target))
    const c = custom ? r.code.toUpperCase() : selected
    if (!c) return
    if (custom) {
      if (stocks.some((x) => x.code === c) && s?.source !== 'manual')
        return setError('登録済みです。銘柄名・コードで検索してください。')
      const data = {
        name: r.name.trim(),
        sector: r.sector,
        code: c,
        dps: r.dps === '' ? null : Number(r.dps),
        price: Number(r.price),
        date: new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Tokyo' }),
        source: 'manual',
      }
      if (!data.name) return setError('銘柄名を入力してください')
      try {
        await put([data])
      } catch (err) {
        return setError(err.message)
      }
    }
    save({ code: c, qty: Number(r.qty), cost: r.cost ? Number(r.cost) : null })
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
              placeholder="銘柄名・コードで検索"
              value={q}
              onChange={(e) => query(e.target.value)}
            />
          </label>
          <div className="options">
            {stocks
              .filter((s) => match(s, q))
              .slice(0, 30)
              .map((x) => (
                <button key={x.code} className="split" onClick={() => select(x.code)}>
                  <span>
                    <b>{x.name}</b>{' '}
                    <small>
                      {x.code}
                      {prefs.hold[x.code] ? '・保有中' : ''}
                    </small>
                  </span>
                  <ChevronRight size={17} />
                </button>
              ))}
          </div>
          <button className="secondary full" onClick={() => manual(true)}>
            一覧にない銘柄を手入力
          </button>
          <p className="subtle">データ設定からJ-Quantsで銘柄を追加することもできます。</p>
        </>
      ) : (
        <form onSubmit={submit} className="stack" key={selected}>
          {custom ? (
            <>
              <div className="fields">
                <label>
                  コード
                  <input
                    name="code"
                    required
                    pattern="[0-9][0-9A-Za-z]{3}"
                    defaultValue={s?.code || (/^[0-9][0-9A-Za-z]{3}$/.test(q) ? q : '')}
                    readOnly={!!s}
                  />
                </label>
                <label>
                  銘柄名
                  <input name="name" maxLength={60} required defaultValue={s?.name} />
                </label>
              </div>
              <label>
                東証33業種
                <select name="sector" required defaultValue={s?.sector || ''}>
                  <option value="">選択</option>
                  {sectors.map((x) => (
                    <option key={x}>{x}</option>
                  ))}
                </select>
              </label>
              <div className="fields">
                <label>
                  現在の株価（円）
                  <input
                    name="price"
                    required
                    type="number"
                    min="0.01"
                    max="100000000"
                    step=".01"
                    defaultValue={s?.price}
                  />
                </label>
                <label>
                  年間予想配当（円）
                  <input
                    name="dps"
                    type="number"
                    min="0"
                    max="1000000"
                    step=".001"
                    placeholder="未定なら空欄"
                    defaultValue={s?.dps}
                  />
                </label>
              </div>
            </>
          ) : (
            <div className="split">
              <b>
                {s.name}　{s.code}
              </b>
              {s.source === 'manual' ? (
                <button type="button" className="link" onClick={() => manual(true)}>
                  株価を更新
                </button>
              ) : (
                <small>{money(s.price)}</small>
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
              defaultValue={old?.cost}
              placeholder="未入力でも登録できます"
            />
          </label>
          {error && (
            <div role="alert" className="warning">
              {error}
            </div>
          )}
          <p className="subtle">
            保有株数の合計を入力してください。保有情報はこのブラウザにのみ保存されます。
          </p>
          <button className="primary full">{old ? '変更を保存' : '保有銘柄に追加'}</button>
          {old ? (
            <button
              className="danger"
              type="button"
              onClick={() => {
                if (confirm(s.name + 'を保有銘柄から削除しますか？')) save(null)
              }}
            >
              保有銘柄から削除
            </button>
          ) : (
            <button
              type="button"
              className="link"
              onClick={() => {
                manual(false)
                select(null)
              }}
            >
              銘柄を選び直す
            </button>
          )}
        </form>
      )}
    </Dialog>
  )
}
const colors = ['#6255e8', '#1ab5a5', '#649cf7', '#ecad45', '#dd799e', '#8892b6', '#b980e8', '#398c99']
export function Portfolio() {
  const { p, open, go, prefs } = useApp()
  const [key, toggle] = useState('value')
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
      {!p.value ? (
        <div className="panel">
          <Empty label="最初の銘柄を登録" action={() => open('holding')}>
            保有株を登録すると、年間の予想配当と業種の偏りを確認できます。
          </Empty>
        </div>
      ) : (
        <>
          <div className="panel padded">
            <div className="stats four">
              <Metric title="時価評価額" value={yenInt(p.value)} />
              <Metric title="年間予想配当" value={yenInt(p.income)} color="accent" />
              <Metric title="時価配当利回り" value={pct(p.rate)} />
              <Metric
                title="評価損益"
                value={p.costSum ? (p.gain >= 0 ? '+' : '') + yenInt(p.gain) : '—'}
                info="取得単価の登録分"
                color={tone(p.gain)}
              />
            </div>
            {!!p.missing && (
              <p className="warning">
                配当未定の{p.missing}銘柄は配当金の合計に含みません。利回りは総評価額を分母にしています。
              </p>
            )}
          </div>
          <div className="panel padded">
            <div className="split">
              <h2>業種別の構成</h2>
              <div className="switch">
                {['value', 'income'].map((k, i) => (
                  <button key={k} className={key === k ? 'on' : ''} onClick={() => toggle(k)}>
                    {i ? '配当金' : '評価額'}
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
                        {g.sector} <small>{g.count}銘柄</small>
                      </span>
                      <span>{yenInt(g[key])}</span>
                      <b className={prefs.cap && share > prefs.cap ? 'warm' : ''}>{pct(share, 1)}</b>
                    </div>
                  )
                })}
              </div>
            </div>
            {p[key] > 0 && groups[0][key] / p[key] > (prefs.cap || 25) / 100 && (
              <div className="warning">
                {groups[0].sector}が{key === 'income' ? '配当金' : '評価額'}の
                {pct((groups[0][key] / p[key]) * 100, 1)}を占めています。
              </div>
            )}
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
                <Identity s={s} />
                <div className="num">
                  <b>{fmt(s.qty)}株</b>
                  <small>{yenInt(s.value)}</small>
                </div>
                <div className="num">
                  <b>{s.income == null ? '未定' : '年 ' + yenInt(s.income)}</b>
                  <small>{pct(s.yld)}</small>
                </div>
                <button
                  className="icon"
                  aria-label={s.code + ' を編集'}
                  onClick={() => open('holding', s.code)}
                >
                  <Pencil size={17} />
                </button>
              </div>
            ))}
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
  const { p, prefs, update, open, stocks, go } = useApp()
  const [form, edit] = useState({ ...prefs, goal: null, scope: 'all' }),
    [result, setResult] = useState(null)
  function field(k, v) {
    edit({ ...form, [k]: v })
  }
  const args = (t) => ({ value: form[t], onChange: (e) => field(t, e.target.value) })
  const rows = result ? recommend(stocks, p, result) : []
  function submit(e) {
    e.preventDefault()
    if (form.goal == null) return
    const options = {
      budget: +form.budget,
      unit: +form.unit,
      max: +form.max,
      cap: +form.cap,
      exclude: form.exclude,
    }
    update(options)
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
          {!p.value && (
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
          {rows.some((s) => s.sim.concentrated) && (
            <p className="subtle">現在の評価額か配当収入の30%を超える業種は、ほかの業種の後に表示します。</p>
          )}
          {!rows.length ? (
            <div className="panel">
              <Empty action={restart} label="条件を見直す">
                今回は見送り。予算・保有上限・業種・業績条件を満たす候補がありません。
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
                      <Favorite code={s.code} />
                    </div>
                    <DonutScore value={s.detail.total} />
                  </div>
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
                    {p.value > 0 && !t.group && ' 新しい業種に分散できます。'}
                  </p>
                  <div className="stats">
                    <Metric title="購入株数" value={fmt(t.qty) + '株'} info={money(t.cost)} />
                    <Metric title="年間配当の増加" value={'+' + yenInt(t.inc)} color="up" />
                    <Metric
                      title="全体の利回り"
                      value={pct(t.afterYield)}
                      info={p.value ? '現在 ' + pct(p.rate) : '購入後'}
                    />
                  </div>
                  <div className="line split">
                    {' '}
                    {s.sector}の評価額比率{' '}
                    <b>
                      {pct(t.nowValue, 1)} → {pct(t.valueShare, 1)}
                    </b>
                  </div>
                  <div className="line split">
                    {' '}
                    同業種の配当収入比率{' '}
                    <b>
                      {pct(t.nowIncome, 1)} → {pct(t.incomeShare, 1)}
                    </b>
                  </div>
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
