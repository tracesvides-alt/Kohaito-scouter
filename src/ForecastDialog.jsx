import React, { useState, useRef } from 'react'
import { RefreshCw, ExternalLink, Square, Trash2 } from 'lucide-react'
import { useApp, Dialog } from './ui.jsx'
import { sources } from './forecast.js'

export function ForecastDialog({ close }) {
  const {
    dividends: { sync },
    all,
    open,
  } = useApp()
  const [target, select] = useState('')
  const [choice, choose] = useState(sync.activeProvider || sync.auto || 'zenith')
  const [remember, toggle] = useState(false)
  const [validation, report] = useState('')
  const field = useRef()
  const provider = sync.auto || choice
  const source = sources[provider]
  const total = sync.codes.length
  const locked = sync.busy || sync.auto === null
  const starting = useRef(false)
  async function submit(e) {
    e.preventDefault()
    if (locked || starting.current) return
    const secret = field.current?.value.trim() || ''
    if (!sync.auto) {
      if (!/^[\x21-\x7E]{8,512}$/.test(secret)) return report('APIキーを確認してください。')
      if ((provider === 'zenith') !== secret.startsWith('zenith_'))
        return report(
          'キーと取得先の組み合わせを確認してください。ZENITH Codeのキーは zenith_ から始まります。',
        )
      field.current.value = ''
    }
    report('')
    starting.current = true
    try {
      await sync.run({ provider, target, secret, remember: remember && !sync.auto && !target })
    } finally {
      starting.current = false
    }
    toggle(false)
  }
  return (
    <Dialog title="予想配当と株価の更新" close={close}>
      <form className="stack forecast-form" onSubmit={submit}>
        {!sync.busy && (
          <button type="button" className="link" onClick={() => open('universe')}>
            未保有株も含めて全銘柄を更新 →
          </button>
        )}
        {total > 0 ? (
          <>
            <label>
              取得する銘柄
              <select
                disabled={locked}
                value={target}
                onChange={(e) => {
                  select(e.target.value)
                  toggle(false)
                }}
              >
                <option value="">保有する国内株をすべて（{total}銘柄）</option>
                {sync.codes.map((c) => (
                  <option key={c} value={c}>
                    {c}　{all.get(c).name}
                  </option>
                ))}
              </select>
            </label>
            {!sync.auto && (
              <label>
                取得先
                <select
                  disabled={locked}
                  value={choice}
                  onChange={(e) => {
                    choose(e.target.value)
                    report('')
                  }}
                >
                  <option value="zenith">ZENITH Code</option>
                  <option value="jquants">J-Quants V2</option>
                </select>
              </label>
            )}
            {!sync.auto && !sync.busy && (
              <div>
                <label>
                  {source.name} のAPIキー
                  <input
                    type="password"
                    key={provider}
                    ref={field}
                    placeholder={provider === 'zenith' ? 'zenith_…' : 'J-Quants V2 APIキー'}
                    autoComplete="off"
                    spellCheck="false"
                    autoCapitalize="none"
                    required
                    maxLength={512}
                  />
                </label>
                <a className="signup" href={source.signup} target="_blank" rel="noreferrer">
                  {source.name} でキーを取得 <ExternalLink size={13} />
                </a>
              </div>
            )}
            <div className="forecast-notes">
              {provider === 'zenith'
                ? '開示から24時間以内の情報は反映待ちです。キーと証券コードをこのブラウザからZENITH Codeへ直接送ります。'
                : '無料プランは12週間遅れです。キーと証券コードをアプリのサーバー経由でJ-Quantsへ送ります。'}
              株数・取得単価は送りません。個別更新はランキング・買い候補・通知にも反映されます。保有評価は手入力を優先します。取得には契約中のAPI利用枠を使います。
            </div>
            {!sync.auto && !target && !sync.busy && (
              <div>
                <label className="check">
                  <input type="checkbox" checked={remember} onChange={(e) => toggle(e.target.checked)} />
                  この端末で自動更新する
                </label>
                <small>
                  {remember
                    ? 'キーをこのブラウザに暗号化して保存します。起動時・銘柄追加時に1日1回、未取得分を更新します。共有端末ではオフにしてください。'
                    : '手動取得ではキーを保存しません。'}
                </small>
              </div>
            )}
          </>
        ) : (
          <div className="hint">対象の国内株を保有登録すると予想配当を取得できます。</div>
        )}
        {sync.auto && (
          <div className="auto-box">
            <b>自動更新オン ・ {source.name}</b>
            <small>起動時と銘柄追加時に、当日未取得の国内株を更新します。</small>
            <button
              className="link"
              type="button"
              disabled={locked}
              onClick={() => {
                report('')
                sync.forget()
              }}
            >
              <Trash2 size={14} /> 自動更新を停止してキーを削除
            </button>
          </div>
        )}
        {sync.busy ? (
          <button type="button" className="secondary full" onClick={sync.stop}>
            <Square /> 更新を中止
          </button>
        ) : (
          total > 0 && (
            <button type="submit" className="primary full" disabled={locked}>
              <RefreshCw />
              {target ? 'この銘柄を取得' : total + '銘柄を一括取得'}
            </button>
          )
        )}
        <div aria-live="polite">
          {(validation || sync.error) && <div className="warning">{validation || sync.error}</div>}
          {(sync.progress || sync.summary) && (
            <div className="sync-state">{sync.progress || sync.summary}</div>
          )}
          {sync.busy && <small>この画面を閉じても、アプリを開いている間は処理を続けます。</small>}
        </div>
        {!!sync.results.length && (
          <div className="forecast-results">
            <b>取得結果</b>
            {sync.results.map((r) => (
              <div key={r.code}>
                <span>
                  {r.code}　{r.title}
                </span>
                <strong>{r.note}</strong>
              </div>
            ))}
            <small>
              年間予想がないときは実績を別表示します。保有画面では手入力や新しい開示が優先されます。
            </small>
            {!sync.busy && (
              <button type="button" className="secondary full" onClick={close}>
                閉じる
              </button>
            )}
          </div>
        )}
        <button type="button" className="link" onClick={() => open('settings')}>
          データ設定・出典を確認
        </button>
      </form>
    </Dialog>
  )
}
