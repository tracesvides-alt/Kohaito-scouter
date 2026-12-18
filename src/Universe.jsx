import React, { useState, useRef } from 'react'
import { RefreshCw, Pause, ExternalLink } from 'lucide-react'
import { useApp, Dialog, fmt } from './ui.jsx'
import { sources } from './forecast.js'
import { closeSource } from './closePrices.js'
import { domestic } from './universe.js'

export function UniverseBar() {
  const { universe: u, stocks, open, ranking, schedule, closing } = useApp()
  const daily = closing.data
  const applied = daily && stocks.filter((s) => s.closeDate === daily.date).length
  const size = ranking.rows.length
  const count = stocks.filter((s) => s.eligible).length
  return (
    <div className="market-status">
      <div>
        <b>
          {u.active || daily
            ? '全銘柄の集計'
            : stocks.every((s) => s.source === 'snapshot')
              ? '初期データ'
              : '個別データ'}
          {' ・ '}
          {fmt(size)}銘柄
        </b>
        {closing.busy && <small role="status">終値を反映中…</small>}
        {closing.status && <small role="alert">{closing.status}</small>}
        {daily && (
          <details className="close-info">
            <summary>
              {daily.date.slice(5).replace('-', '/')} 終値　{fmt(applied)}銘柄に反映
            </summary>
            <small>
              {daily.date} 引け後 ・{' '}
              <a href={closeSource} target="_blank" rel="noreferrer">
                テクニカル投資研究会
              </a>
            </small>
            <small>
              終値あり {fmt(Object.keys(daily.prices).length)}銘柄。終値なし {fmt(daily.noTrade.length)}
              銘柄は前回値があれば維持します。手入力・CSVと同日以降の株価を優先します。
            </small>
            {!ranking.loading && (
              <small>
                今回の終値で計算した利回り　予想{' '}
                {fmt(ranking.rows.filter((s) => s.closeDate && s.displayYield?.basis === '予想').length)}銘柄
                ・ 実績{' '}
                {fmt(ranking.rows.filter((s) => s.closeDate && s.displayYield?.basis === '実績').length)}銘柄
              </small>
            )}
            <small>このブラウザでのみ使用します。会社予想は別途取得したデータです。</small>
            <button className="link" disabled={closing.busy} onClick={closing.clear}>
              今回の終値を外す
            </button>
          </details>
        )}
        {(u.busy || u.pending || u.active) && (
          <small>
            {u.busy
              ? u.progress
              : u.pending
                ? '全銘柄の更新を再開できます'
                : '終値 ' + fmt(stocks.length) + '件 ・ 候補の基本条件を満たす ' + fmt(count) + '銘柄'}
          </small>
        )}
        <small aria-live="polite">
          {ranking.loading
            ? '決算実績を読み込み中…'
            : '東証3市場　' + fmt(ranking.ratedPrimary) + ' / ' + fmt(ranking.primary) + ' 銘柄を採点'}
        </small>
        {!ranking.loading && (
          <>
            <small>うち暫定 {fmt(ranking.provisionalPrimary)}銘柄</small>
            {size > ranking.primary && (
              <small>
                PRO Market・外国株　{fmt(ranking.scored - ranking.ratedPrimary)} /{' '}
                {fmt(size - ranking.primary)} 銘柄を採点
              </small>
            )}
          </>
        )}
        {u.active?.retained > 0 && (
          <small>
            前回の株価を維持した銘柄　{fmt(u.active.retained)}件。各銘柄の基準日をご確認ください。
          </small>
        )}
        {ranking.incomplete && !ranking.loading && (
          <small>
            決算・配当実績の一部を読み込めません。
            <button className="link" onClick={ranking.reload}>
              再読み込み
            </button>
          </small>
        )}
      </div>
      <div className="market-actions">
        <button
          className="secondary"
          onClick={() =>
            open(u.busy && u.policyMode ? 'policies' : u.busy && u.quickMode ? 'yields' : 'universe')
          }
        >
          <RefreshCw />
          {u.busy ? '進捗を見る' : u.pending ? '更新を再開' : '全銘柄を更新'}
        </button>
        <button className="link" onClick={() => open('schedule')}>
          {schedule.error
            ? '自動更新を確認'
            : schedule.info
              ? '自動更新 ・ ' + (schedule.info.asOf || '待機中')
              : '自動更新を設定'}
        </button>
      </div>
    </div>
  )
}
export function UniverseDialog({ close, quick = false }) {
  const {
    universe: u,
    dividends: { sync },
    baseStocks: stocks,
  } = useApp()
  const pending = quick ? u.yieldJob : u.pending
  const [choice, setChoice] = useState(
    quick ? 'zenith' : pending?.provider || sync.auto || u.saved?.provider || 'jquants',
  )
  const [free, setFree] = useState(pending?.free ?? (quick ? true : (u.saved?.free ?? true)))
  const [useSaved, setUseSaved] = useState(true)
  const [validation, message] = useState('')
  const field = useRef()
  const source = sources[choice]
  const zen = choice === 'zenith'
  const saved = sync.auto === choice && useSaved
  const resume = pending?.provider === choice && pending?.free === free
  const blocked = u.busy || !u.started || sync.busy
  const starting = useRef(false)
  async function start(restart) {
    if (blocked || starting.current) return
    const key = saved ? '' : field.current?.value.trim() || ''
    if (!saved && (!/^[\x21-\x7e]{8,512}$/.test(key) || zen !== key.startsWith('zenith_')))
      return message('取得先とAPIキーを確認してください。')
    if (field.current) field.current.value = ''
    message('')
    starting.current = true
    try {
      await u.run({ quick, provider: choice, key, free, resume: resume && !restart })
    } finally {
      starting.current = false
    }
  }
  const stats = u.active && {
    prices: stocks.length,
    forecasts: stocks.filter((s) => s.dps != null).length,
    eps: stocks.filter((s) => s.dps != null && s.eps != null).length,
    eligible: stocks.filter((s) => s.eligible).length,
  }
  return (
    <Dialog title={quick ? '配当利回りを更新' : '全銘柄を更新'} close={close}>
      <div className="stack forecast-form">
        {quick && u.metrics && (
          <div className="sync-state">
            取得済み　{fmt(u.metrics.count)}銘柄 ・ 最新の基準日 {u.metrics.asOf}
            {u.metrics.retained > 0 && ' ・ 前回値 ' + fmt(u.metrics.retained) + '件'}
          </div>
        )}
        {!quick && stats && (
          <section className="universe-summary">
            <b>
              {sources[u.active.provider].name} ・ 株価基準日 {u.active.asOf}
            </b>
            <div>
              <span>対象の国内株</span>
              <strong>{fmt(u.active.total)}銘柄</strong>
            </div>
            <div>
              <span>終値あり</span>
              <strong>{fmt(stats.prices)}銘柄</strong>
            </div>
            <div>
              <span>年間配当予想あり（無配含む）</span>
              <strong>{fmt(stats.forecasts)}銘柄</strong>
            </div>
            <div>
              <span>配当予想・予想EPSあり</span>
              <strong>{fmt(stats.eps)}銘柄</strong>
            </div>
            <div>
              <span>候補の基本条件を通過</span>
              <strong>{fmt(stats.eligible)}銘柄</strong>
            </div>
            <small>
              配当予想がない{fmt(stats.prices - stats.forecasts)}
              銘柄は候補から除外。予算・業種などの条件は診断時に適用します。
            </small>
          </section>
        )}
        {!quick && (
          <div className="forecast-notes">
            保有・未保有を問わず東証の普通株を対象にします。PRO
            Market・外国株の取得可否は取得先によって異なります。ETFやREITなどは対象外です。完了後、ランキング・買い候補・保有株にまとめて反映します。
          </div>
        )}
        <div className="fields">
          <label>
            取得先
            <select
              disabled={u.busy || quick}
              value={choice}
              onChange={(e) => {
                setChoice(e.target.value)
                setFree(true)
                message('')
              }}
            >
              <option value="jquants">J-Quants</option>
              <option value="zenith">ZENITH Code</option>
            </select>
          </label>
          <label>
            契約プラン
            <select
              disabled={u.busy}
              value={free ? 'free' : 'paid'}
              onChange={(e) => setFree(e.target.value === 'free')}
            >
              <option value="free">Free</option>
              <option value="paid">{zen ? 'Pro以上' : 'Light以上'}</option>
            </select>
          </label>
        </div>
        <div className="forecast-notes">
          {quick ? (
            <>
              <b>
                {fmt(domestic.length)}銘柄 ・ 最大{fmt(Math.ceil(domestic.length / 50) * 10 + 1)}
                トークン（再試行を除く）
              </b>
              <br />
              直近の終値を使った配当利回りを一括取得します。再開時は銘柄ごとに基準日が異なる場合があります。最新期の会社予想がある場合は予想を含み、なければ実績を使います。「最新期」と表示し、予想配当やスコアは変更しません。Freeでは約8分です。
            </>
          ) : zen ? (
            <>
              <b>{fmt(domestic.length)}銘柄 ・ 数千トークンを消費</b>
              <br />
              全銘柄の終値と年間配当を取得後、配当予想がプラスの銘柄の業績予想を照合します。
              {free ? '数時間かかる場合があります。月間の確保分に達する前に停止します。' : ''}
              開示後24時間は反映待ちです。キーは取得先に直接送ります。
            </>
          ) : (
            <>
              <b>{free ? '約12週間遅れ ・ 初回約26分〜' : '直近の取引日 ・ 初回数分〜'}</b>
              <br />
              125日分の決算・配当修正を確認します。期間内の開示がなければ予想は空欄です。過去の配当実績には分割未調整の値を含みます。キーはサーバー経由でJ-Quantsに送ります。
            </>
          )}
          <small>
            取得先の利用枠を消費します。保有情報は送りません。この画面で入力したキーは保存しません。
          </small>
        </div>
        {!u.busy && (
          <>
            {sync.auto === choice && (
              <label className="check">
                <input type="checkbox" checked={useSaved} onChange={(e) => setUseSaved(e.target.checked)} />
                保有株の更新用に保存したキーを使う
              </label>
            )}
            {!saved && (
              <div>
                <label>
                  {source.name} のAPIキー
                  <input
                    key={choice}
                    ref={field}
                    type="password"
                    autoComplete="off"
                    autoCapitalize="none"
                    maxLength={512}
                    placeholder={zen ? 'zenith_…' : 'J-Quants V2 APIキー'}
                  />
                </label>
                <a className="signup" target="_blank" href={source.signup} rel="noreferrer">
                  キーを取得 <ExternalLink size={13} />
                </a>
              </div>
            )}
          </>
        )}
        {zen && u.quota && (
          <small>
            前回の残量目安 {fmt(u.quota.remaining)} トークン ・ 確保分 {fmt(u.quota.floor)}
          </small>
        )}
        {(validation || (!u.policyMode && u.quickMode === quick && u.error)) && (
          <div className="warning" role="alert">
            {validation || u.error}
          </div>
        )}
        {!u.policyMode && (u.busy || u.quickMode === quick) && u.progress && (
          <div className="sync-state" role="status">
            {u.progress}
          </div>
        )}
        {u.policyMode && u.busy ? (
          <small>配当方針を取得中です。</small>
        ) : u.busy ? (
          <>
            <small>画面を閉じてもアプリ内で処理を続けます。中断後は保存した分から再開できます。</small>
            <button className="secondary full" onClick={u.stop}>
              <Pause />
              更新を中断
            </button>
          </>
        ) : (
          <>
            {sync.busy && <small>保有株の更新が完了したら開始できます。</small>}
            {pending && (
              <small>
                {sources[pending.provider].name}（{pending.day}開始）の途中データがあります。
                {resume ? '' : '別条件で開始すると再開用データを置き換えます。'}
              </small>
            )}
            <button className="primary full" disabled={blocked} onClick={() => start(false)}>
              <RefreshCw />
              {resume ? '続きから取得' : quick ? '利回りの取得を開始' : '全銘柄の取得を開始'}
            </button>
            {resume && (
              <button className="link" disabled={blocked} onClick={() => start(true)}>
                最初から取得し直す
              </button>
            )}
            {!quick && u.saved && (
              <button className="secondary full" onClick={() => u.activate(!u.active)}>
                {u.active ? '固定例・個別データの表示に戻す' : '前回の全銘柄データを表示'}
              </button>
            )}
          </>
        )}
      </div>
    </Dialog>
  )
}
