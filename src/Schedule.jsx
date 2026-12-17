import React, { useRef } from 'react'
import { Clock, ExternalLink, RefreshCw } from 'lucide-react'
import { Dialog, fmt, useApp } from './ui.jsx'
import { tokyoDay } from './dividends.js'
import { domestic } from './universe.js'

const repo = 'https://github.com/tracesvides-alt/Kohaito-scouter'
const workflow = repo + '/actions/workflows/market.yml'
const explanation = {
  budget: '月内の更新枠を確保するため、取得を停止しました。',
  rate: 'APIの回数制限に達しました。取得済みのデータを維持しています。',
  coverage: '取得件数が少なかったため、不完全なデータの反映を見送りました。',
  error: '通信やデータの確認に失敗しました。前回の有効な結果を維持しています。',
  timeout: '実行時間の上限に達しました。未取得分は次回に繰り越します。',
  running: '株価を先に反映しました。財務更新の進捗はGitHubで確認できます。',
}
function Link({ href, children }) {
  return (
    <a href={href} target="_blank" rel="noreferrer">
      {children} <ExternalLink size={12} />
    </a>
  )
}

export function ScheduleDialog({ close }) {
  const { schedule: s, universe } = useApp()
  const field = useRef()
  const starting = useRef(false)
  const info = s.info
  const blocked = !s.ready || s.busy || universe.busy
  const checked =
    info?.checkedAt &&
    new Date(info.checkedAt).toLocaleString('ja-JP', {
      timeZone: 'Asia/Tokyo',
      month: 'numeric',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    })
  const pending = info?.pending || 0
  const late = info?.week && Date.parse(tokyoDay()) - Date.parse(info.week) > 8 * 86400000
  return (
    <Dialog title="自動更新" close={close}>
      <div className="stack forecast-form schedule-form">
        {info && (
          <section className="universe-summary">
            <b>ZENITH Code ・ {checked} 確認</b>
            <div>
              <span>全銘柄の株価取得成功日</span>
              <strong>{info.week || '未取得'}</strong>
            </div>
            <div>
              <span>財務更新</span>
              <strong>
                {pending
                  ? '未完了'
                  : info.financeCompleted
                    ? '完了 ' + info.financeCompleted
                    : info.scan
                      ? '照合済み'
                      : '未取得'}
              </strong>
            </div>
            <div>
              <span>月間残量の目安</span>
              <strong>{fmt(info.remaining)} トークン</strong>
            </div>
            <div>
              <span>今月の確保分</span>
              <strong>{fmt(info.reserved)} トークン</strong>
            </div>
            <div>
              <span>全銘柄の終値</span>
              <strong>{info.asOf || '未取得'}</strong>
            </div>
            <div>
              <span>前回の取得件数</span>
              <strong>
                {fmt(info.count || 0)} / {fmt(info.total || domestic.length)}
              </strong>
            </div>
            <div>
              <span>保有・お気に入りの終値</span>
              <strong>{info.watchAsOf || '未取得'}</strong>
            </div>
            <div>
              <span>配当・開示の照合日</span>
              <strong>{info.scan || '未取得'}</strong>
            </div>
            <div>
              <span>業績予想の取得待ち</span>
              <strong>{fmt(pending)}銘柄</strong>
            </div>
            <small>残量は自動処理時点の推計です。ほかの端末や手動取得で変動します。</small>
          </section>
        )}
        {late && (
          <div role="alert" className="warning">
            全銘柄の株価更新から8日を超えています。GitHub Actionsの実行状況とキー設定を確認してください。
          </div>
        )}
        {info && explanation[info.status] && <div className="warning">{explanation[info.status]}</div>}
        {info && pending > 0 && (
          <small>
            {info.pendingSince || info.scan}
            から取得待ちです。次の週次更新で残量を確認し、続きから再開します。すぐに再開するにはGitHub
            Actionsの weekly を実行してください。予想EPSが未取得の間は買い候補から外れます。
          </small>
        )}
        <section className="schedule-times">
          <b>
            <Clock size={16} />
            更新予定（日本時間）
          </b>
          <div>
            <strong>営業日 20:23</strong>
            <span>保有・お気に入り {fmt(s.count)}銘柄の終値</span>
          </div>
          <div>
            <strong>土曜 10:17</strong>
            <span>全{fmt(domestic.length)}銘柄の終値と利回り</span>
          </div>
          <div>
            <strong>第1土曜</strong>
            <span>配当予想・業績の変更分、銘柄一覧と決算実績</span>
          </div>
          <small>
            GitHub
            Actionsで実行します。開始時刻は前後します。月内の株価更新分と予備100トークンを確保し、残りで財務を取得します。
          </small>
        </section>
        {!info ? (
          <>
            <div className="forecast-notes">
              <p>この端末は未接続です。定期更新の稼働状況はGitHub Actionsで確認してください。</p>
              <b>初回設定 ・ リポジトリの所有者用</b>
              <ol>
                <li>
                  <Link href="https://zenithcode.net/">ZENITH Code</Link>のキーを
                  <Link href={repo + '/settings/secrets/actions/new'}>GitHubのシークレット</Link>に{' '}
                  <code>ZENITH_API_KEY</code> という名前で保存します。稼働を必須にする場合はActionsの変数
                  MARKET_UPDATES_ENABLED を true にすると、キーがないときに失敗として通知されます。
                </li>
                <li>
                  <Link href={workflow}>GitHub Actions</Link> の「Run workflow」で <b>monthly</b>{' '}
                  を実行します。初回は株価から取得し、完了まで数時間かかる場合があります。
                </li>
                <li>株価の取得後、同じキーでこの端末を接続します。</li>
              </ol>
            </div>
            <label>
              ZENITH Code のAPIキー
              <input
                ref={field}
                type="password"
                autoComplete="off"
                autoCapitalize="none"
                placeholder="zenith_…"
                maxLength={512}
              />
            </label>
            <small>
              入力したキーは端末内で接続用と暗号化用の鍵に変換して保存します。保有・お気に入りの銘柄コードだけを暗号化して同期します。株数や取得単価は送りません。
            </small>
          </>
        ) : (
          <div className="forecast-notes">
            <b>急落時に株価を更新するには</b>
            <br />
            <Link href={workflow}>GitHub Actions</Link> の「Run workflow」で、全銘柄は <b>weekly</b>
            、保有・お気に入りは <b>watch</b> を選びます。完了後、下のボタンで結果を反映できます。
          </div>
        )}
        {s.error && (
          <div className="warning" role="alert">
            {s.error}
          </div>
        )}
        {s.message && (
          <div className="sync-state" role="status">
            {s.message}
          </div>
        )}
        <button
          className="primary full"
          disabled={blocked}
          onClick={async () => {
            if (blocked || starting.current) return
            starting.current = true
            const secret = field.current?.value
            if (field.current) field.current.value = ''
            try {
              await s.sync({ secret, manual: true })
            } finally {
              starting.current = false
            }
          }}
        >
          <RefreshCw />
          {s.busy ? '確認中…' : info ? '最新の保存結果を反映' : 'この端末を接続'}
        </button>
        {info && (
          <>
            <small>
              保有・お気に入りの変更を暗号化して同期します。複数端末の対象を合わせ、重複を除いて取得します。解除するとこの端末の対象だけを消去します。全銘柄の自動取得も停止するには
              <Link href={repo + '/settings/secrets/actions'}>GitHubでシークレットを削除</Link>
              し、Actions変数の MARKET_UPDATES_ENABLED を false にしてください。
            </small>
            <button className="link" disabled={blocked} onClick={() => s.sync({ disconnect: true })}>
              この端末の接続を解除
            </button>
          </>
        )}
      </div>
    </Dialog>
  )
}
