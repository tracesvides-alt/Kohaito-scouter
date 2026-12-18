import React, { useEffect, useState } from 'react'
import { Building2, ChevronDown, ExternalLink } from 'lucide-react'
import { getReports, reportLinks } from './policySources.js'
import { tokyoDay } from './dates.js'
import { fmt, pct, useApp } from './ui.jsx'
import { notes } from './companyNotes.js'
import { trimCompanies } from './cacheLimits.js'
import initial from './companySeed.json' with { type: 'json' }

const cache = new Map()
function loadCompany(code) {
  const found = cache.get(code)
  if (found?.until > Date.now()) return found.request
  function discard() {
    if (cache.get(code)?.request === request) cache.delete(code)
  }
  const request = fetch('/api/company?code=' + code, { signal: AbortSignal.timeout(22000) })
    .then(async (response) => {
      if (!response.ok) throw new Error('unavailable')
      const data = await response.json()
      if (data.code !== code) throw new Error('wrong company')
      if (data.partial) discard()
      return data
    })
    .catch(() => {
      discard()
      return null
    })
  cache.set(code, { request, until: Date.now() + 3600000 })
  trimCompanies(cache, Date.now())
  return request
}

function amount(value) {
  if (value == null) return '—'
  if (value !== 0 && Math.abs(value) < 1e7) return fmt(value / 1e4, 1) + '万円'
  return fmt(value / 1e8, 1) + '億円'
}

function Report({ doc, children }) {
  return (
    <a
      target="_blank"
      rel="noreferrer"
      href={'https://disclosure2dl.edinet-fsa.go.jp/searchdocument/pdf/' + doc + '.pdf'}
    >
      {children} <ExternalLink size={12} />
    </a>
  )
}

function Breakdown({ segments }) {
  const [more, setMore] = useState(false)
  const { items, leader, profitLabel, total, end, scope } = segments
  const hasSales = items.some((x) => x.revenue != null)
  const best = items.find((x) => x.name === leader)
  const regions =
    items.some((x) => x.name === '日本' || x.name === '国内') &&
    items.some((x) => /中国|米州|北米|アジア|欧州|海外|アメリカ/.test(x.name))
  const type = regions ? '地域' : '事業'
  const short = items.length > 3 || !!profitLabel || (hasSales && !total)
  return (
    <section className="segments">
      <div className="company-title">
        <h3>{regions ? '地域別の内訳' : '主力事業'}</h3>
        <small>
          {end.slice(0, 7).replace('-', '/')}期 ・ {scope === 'consolidated' ? '連結' : '単体'}
        </small>
      </div>
      {hasSales ? (
        <div className="segment-list">
          <div className="segment-row segment-header">
            <span>{type}名</span>
            <span>外部売上高</span>
            {total != null && <span>構成比</span>}
          </div>
          {items.slice(0, more ? items.length : 3).map((item, i) => (
            <div className="segment-entry" key={i}>
              <div className="segment-row">
                <span>{item.name}</span>
                <span>{amount(item.revenue)}</span>
                {total != null && <strong>{pct((item.revenue * 100) / total, 1)}</strong>}
              </div>
              {total != null && (
                <div aria-hidden="true" className="segment-track">
                  <div style={{ width: (item.revenue * 100) / total + '%' }} />
                </div>
              )}
              {more && profitLabel && (
                <small>
                  {profitLabel}　{amount(item.profit)}
                </small>
              )}
            </div>
          ))}
        </div>
      ) : (
        <div className="segment-tags">
          {items.slice(0, more ? items.length : 3).map((item, i) => (
            <span key={i}>
              {item.name}
              {more && profitLabel && '　' + amount(item.profit)}
            </span>
          ))}
        </div>
      )}
      {best && (
        <div className="segment-best">
          <span>{profitLabel}が最大</span>
          <b>{best.name}</b>
          <b>{amount(best.profit)}</b>
        </div>
      )}
      {more && (
        <p className="subtle">
          {hasSales
            ? total != null
              ? '構成比は各区分の外部顧客向け売上高を、全区分の外部売上高の合計で割った値です。'
              : '外部顧客向け売上高の全体を確認できないため、構成比は表示していません。'
            : '区分別の外部売上高がないため、表示順は売上順位を表しません。' +
              (profitLabel ? '金額は' + profitLabel + 'です。' : '')}
          {profitLabel && ' 利益は調整額を除いた各区分の開示値で、連結利益とは異なります。'}
        </p>
      )}
      {short && (
        <button className="company-link" aria-expanded={more} onClick={() => setMore(!more)}>
          {more
            ? '閉じる（内訳）'
            : items.length > 3
              ? '全' + items.length + type + 'の内訳'
              : profitLabel
                ? type + '別の利益を見る'
                : '構成比について'}{' '}
          <ChevronDown size={14} />
        </button>
      )}
    </section>
  )
}

export function CompanyProfile({ code }) {
  const { rememberThemes } = useApp()
  const [result, setResult] = useState(undefined)
  const [attempt, setAttempt] = useState(0)
  const [expanded, setExpanded] = useState(false)
  const note = notes[code]
  const seed = initial[code]
  useEffect(() => {
    let active = true
    loadCompany(code).then((data) => {
      if (active) setResult(data)
    })
    return () => {
      active = false
    }
  }, [code, attempt])
  useEffect(() => {
    if (result?.code !== code || !result.doc || !Object.keys(result.themeTerms ?? {}).length) return
    let live = true
    getReports().then((index) => {
      const ref = reportLinks(index, code, tokyoDay())
      if (live && ref && index.rows[code][1] === result.doc)
        rememberThemes(code, { terms: result.themeTerms, filed: ref.filed, doc: result.doc })
    })
    return () => {
      live = false
    }
  }, [code, result, rememberThemes])
  const loading = result === undefined
  const failed = result === null || result?.partial
  const data = result ?? seed
  const doc = data?.doc || data?.segments?.doc
  const breakdown = data?.segments ?? (failed ? seed?.segments : null)
  const segments = breakdown && Date.now() - Date.parse(breakdown.end) <= 550 * 86400000 ? breakdown : null
  const summary = note || data?.excerpt
  const first = summary?.split('\n')[0]
  const preview = first?.length > 150 ? first.slice(0, 146) + '…' : first
  const needsMore = summary !== preview
  const external = (
    <a href={'https://finance.yahoo.co.jp/quote/' + code + '.T/profile'} target="_blank" rel="noreferrer">
      企業情報を確認 <ExternalLink size={12} />
    </a>
  )
  return (
    <section className="company-profile" aria-label="企業概要と主力事業">
      <div className="company-title">
        <h3>
          <Building2 size={17} />
          企業概要
        </h3>
        {doc ? <Report doc={doc}>有価証券報告書</Report> : external}
      </div>
      {summary ? (
        <div className="company-text">
          {!note && <small>有報「事業の内容」より抜粋</small>}
          <p>
            {needsMore && !expanded ? preview : summary}
            {needsMore && (
              <button
                className="company-link"
                aria-expanded={expanded}
                onClick={() => setExpanded(!expanded)}
              >
                {expanded ? '折りたたむ' : '続きを読む'}
              </button>
            )}
          </p>
        </div>
      ) : (
        !loading && (
          <p className="subtle">
            {segments ? '事業の区分は以下のとおりです。' : '企業概要の掲載データがありません。'}{' '}
            {doc && external}
          </p>
        )
      )}
      {segments && <Breakdown key={segments.doc} segments={segments} />}
      {!loading && !failed && !segments && summary && (
        <div className="company-status">事業別の売上・利益の内訳は未取得です。</div>
      )}
      {loading && !seed && (
        <div className="company-status" role="status">
          有報から事業情報を取得中…
        </div>
      )}
      {failed && (
        <div className="company-status" role="status">
          {result?.partial
            ? '事業情報を一部取得できませんでした。'
            : seed
              ? '収録済みの事業情報を表示しています。'
              : '有報を取得できませんでした。'}
          <button
            className="company-link"
            onClick={() => {
              setResult(undefined)
              setAttempt((x) => x + 1)
            }}
          >
            再取得
          </button>
        </div>
      )}
      {(segments || data?.excerpt || doc) && (
        <div className="company-sources">
          <span>
            出典　
            <a href="https://jfnc.org/ja/" target="_blank" rel="noreferrer">
              EDINET（jfinance経由）
            </a>
          </span>
          {segments && doc !== segments.doc && <Report doc={segments.doc}>内訳の原文</Report>}
          <a href="/company-sources.html" target="_blank" rel="noreferrer">
            集計方法・利用条件
          </a>
        </div>
      )}
    </section>
  )
}
