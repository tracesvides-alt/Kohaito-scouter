import React, { useState, useEffect, useRef } from 'react'
import { useApp, Dialog, fmt } from './ui.jsx'
import { listingDate } from './directory.js'
import { issuerLinks, reportLinks } from './policySources.js'
import { tokyoDay } from './dates.js'
import { ExternalLink } from 'lucide-react'
import { publishedPolicy } from './dividendPolicy.js'

const fields = [
  ['doe', 'DOE'],
  ['progressive', '累進配当'],
  ['maintain', '維持・増配'],
  ['floor', '配当下限'],
  ['payout', '配当性向'],
  ['total', '総還元'],
]

export function DividendPolicy({ s }) {
  const policy = s.returnPolicy
  const { open } = useApp()
  const source = policy || publishedPolicy(s.code)
  return (
    <section className="policy" aria-label="株主還元方針">
      <div className="policy-heading">
        <h3>株主還元方針</h3>
        {source?.source && (
          <a href={source.source} rel="noreferrer" target="_blank">
            企業開示{source.source.includes('.pdf') && '（PDF）'}
            <ExternalLink size={13} />
          </a>
        )}
      </div>
      {policy ? (
        <>
          <div className="policy-date">
            {policy.period} ・ {policy.checked.replaceAll('-', '/')}{' '}
            {policy.provider === 'zenith' ? 'ZENITH Code 取得' : '確認'}
            {policy.published && ' ・ 資料公表 ' + policy.published.replaceAll('-', '/')}
          </div>
          <dl>
            {fields.map(
              ([key, label]) =>
                policy[key] && (
                  <div key={key}>
                    <dt>{label}</dt>
                    <dd>{policy[key]}</dd>
                  </div>
                ),
            )}
          </dl>
          {policy.note && <p>{policy.note}</p>}
          <div className="policy-caption">
            {policy.doe && 'DOEは株主資本などに対する配当の割合です。'}
            {policy.progressive && '累進配当は原則として減配せず、維持または増配する方針です。'}
            目標や方針は将来の配当を保証しません。
          </div>
        </>
      ) : (
        <p className="policy-date">
          {source
            ? '現在の方針は再確認待ちです。前回の確認日 ' + source.checked.replaceAll('-', '/')
            : '要約は未収録です。方針の有無や内容は開示資料でご確認ください。'}
        </p>
      )}
      <PolicyLinks code={s.code} source={source?.source} />
      {!policy && (
        <button className="link" onClick={() => open('policies')}>
          全銘柄の方針を一括取得
        </button>
      )}
      {s.source === 'csv' && s.policy && <p>CSVの記載　{s.policy}</p>}
    </section>
  )
}

let index
function getReports() {
  return (index ??= fetch('/policy-reports.json', { signal: AbortSignal.timeout(12000) })
    .then(async (r) => {
      if (!r.ok) throw Error()
      const data = await r.json()
      if (!data?.rows || data.directory !== listingDate) throw Error()
      return data
    })
    .catch(() => {
      index = null
      return null
    }))
}
function PolicyLinks({ code, source }) {
  const [reports, show] = useState()
  const [attempt, retry] = useState(0)
  const links = issuerLinks(code)
  useEffect(() => {
    let alive = true
    getReports().then((data) => {
      if (alive) show(data)
    })
    return () => {
      alive = false
    }
  }, [attempt])
  if (!links) return null
  const report = reportLinks(reports, code, tokyoDay())
  return (
    <div className="policy-links">
      {report && (
        <>
          <a href={report.text} target="_blank" rel="noreferrer">
            有報の「配当政策」を読む <ExternalLink size={13} />
          </a>
          {report.pdf !== source && (
            <a href={report.pdf} target="_blank" rel="noreferrer">
              有報PDF <ExternalLink size={13} />
            </a>
          )}
        </>
      )}
      {links.other && (
        <a href={links.other.url} target="_blank" rel="noreferrer">
          {links.other.label} <ExternalLink size={13} />
        </a>
      )}
      <a href={links.exchange} target="_blank" rel="noreferrer">
        東証の開示情報 <ExternalLink size={13} />
      </a>
      {report ? (
        <small>
          EDINET DB ・ {report.filed.replaceAll('-', '/')}{' '}
          提出分の有報。該当箇所に移動しない場合は「配当政策」でページ内検索してください。最新の変更は東証の開示情報で確認できます。
        </small>
      ) : links.other?.label.startsWith('上場時') ? (
        <small>上場時の資料です。最新の発行者情報もご確認ください。</small>
      ) : null}
      {reports === null && (
        <small>
          有報のリンクを取得できませんでした。
          <button
            className="link"
            onClick={() => {
              show(undefined)
              retry((n) => n + 1)
            }}
          >
            再読み込み
          </button>
        </small>
      )}
    </div>
  )
}

export function PolicyDialog({ close }) {
  const {
    universe: u,
    dividends: { sync },
    ranking,
  } = useApp()
  const [useSaved, toggle] = useState(true)
  const [error, warn] = useState('')
  const field = useRef(),
    starting = useRef(false)
  const saved = sync.auto === 'zenith' && useSaved
  const done = u.policyFeed?.asOf === tokyoDay()
  const blocked = u.busy || !u.started || sync.busy || done
  async function start() {
    if (blocked || starting.current) return
    const key = saved ? '' : field.current?.value.trim() || ''
    if (!saved && !/^zenith_[\x21-\x7e]{1,505}$/.test(key))
      return warn('ZENITH Code のAPIキーをご確認ください。')
    if (field.current) field.current.value = ''
    warn('')
    starting.current = true
    try {
      await u.run({ provider: 'zenith', policy: true, key })
    } catch {
      warn('取得を開始できません。ブラウザの設定をご確認ください。')
    } finally {
      starting.current = false
    }
  }
  return (
    <Dialog title="株主還元方針を一括取得" close={close}>
      <div className="stack forecast-form">
        <div className="sync-state">
          要約あり　{fmt(ranking.policyCount)} / {fmt(ranking.rows.length)} 銘柄
          {u.policyFeed && (
            <div>
              前回の取得　{u.policyFeed.asOf} ・ {fmt(u.policyFeed.count)}銘柄
            </div>
          )}
        </div>
        <div>
          ZENITH
          Codeで公開中の方針を全ページ取得し、DOE・累進配当などの絞り込みに反映します。未公表・未収録の企業もあります。キーがなくても銘柄詳細から開示資料を確認できます。
        </div>
        {!done && (
          <>
            <small>
              個人利用向けです。4ページで約41トークン、最大61トークンを使います。自動取得は行いません。取得結果はこのブラウザに保存し、最長90日間表示します。
            </small>
            <small>
              入力したキーは保存せず、取得先へ直接送ります。保有情報は送信しません。最新の適時開示は反映に時間がかかります。
            </small>
            {!u.busy && (
              <>
                {sync.auto === 'zenith' && (
                  <label className="check">
                    <input type="checkbox" checked={useSaved} onChange={(e) => toggle(e.target.checked)} />
                    保有株の更新用に保存したキーを使う
                  </label>
                )}
                {!saved && (
                  <label>
                    ZENITH Code のAPIキー
                    <input
                      type="password"
                      ref={field}
                      autoComplete="off"
                      autoCapitalize="none"
                      maxLength={512}
                      placeholder="zenith_…"
                    />
                  </label>
                )}
              </>
            )}
            {!saved && (
              <a className="signup" target="_blank" href="https://zenithcode.net/" rel="noreferrer">
                APIキーを取得 <ExternalLink size={13} />
              </a>
            )}
            <a
              className="signup"
              target="_blank"
              rel="noreferrer"
              href="https://zenithcode.net/docs/dividend-policies"
            >
              取得先と利用条件を確認 <ExternalLink size={13} />
            </a>
          </>
        )}
        {(error || (u.policyMode && u.error)) && (
          <div className="warning" role="alert">
            {error || u.error}
          </div>
        )}
        {u.policyMode && u.progress && (
          <div className="sync-state" role="status">
            {u.progress}
          </div>
        )}
        {done ? (
          <button className="primary full" onClick={close}>
            ランキングに戻る
          </button>
        ) : u.busy && u.policyMode ? (
          <button className="secondary full" onClick={u.stop}>
            取得を中断
          </button>
        ) : (
          <button className="primary full" disabled={blocked} onClick={start}>
            {u.busy || sync.busy ? '他の更新が完了するまでお待ちください' : '方針の取得を開始'}
          </button>
        )}
      </div>
    </Dialog>
  )
}
