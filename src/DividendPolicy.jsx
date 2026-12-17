import React from 'react'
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
  const source = publishedPolicy(s.code)
  return (
    <section className="policy" aria-label="株主還元方針">
      <div className="policy-heading">
        <h3>株主還元方針</h3>
        {source && (
          <a href={source.source} rel="noreferrer" target="_blank">
            企業開示{source.source.includes('.pdf') && '（PDF）'}
            <ExternalLink size={13} />
          </a>
        )}
      </div>
      {policy ? (
        <>
          <div className="policy-date">
            {policy.period} ・ {policy.checked.replaceAll('-', '/')} 確認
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
            : '未確認です。会社が方針を公表している場合もあります。'}
        </p>
      )}
      {s.source === 'csv' && s.policy && <p>CSVの記載　{s.policy}</p>}
    </section>
  )
}
