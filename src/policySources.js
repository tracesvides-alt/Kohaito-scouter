import issuers from './issuerSources.json' with { type: 'json' }
import { listingDate, directory } from './directory.js'
import { dateOk } from './dates.js'

export function reportLinks(index, code, today) {
  const row = index?.rows?.[code]
  if (!Array.isArray(row) || index.directory !== listingDate || !dateOk(index.asOf) || !directory.has(code))
    return null
  const [issuer, doc, end, filed] = row
  if (
    typeof issuer !== 'string' ||
    typeof doc !== 'string' ||
    !/^E[0-9]{5}$/.test(issuer) ||
    !/^S[A-Z0-9]{7}$/.test(doc) ||
    !dateOk(end) ||
    !dateOk(filed) ||
    end > filed ||
    filed > index.asOf ||
    filed > today
  )
    return null
  return {
    pdf: 'https://disclosure2dl.edinet-fsa.go.jp/searchdocument/pdf/' + doc + '.pdf',
    text:
      'https://edinetdb.jp/company/' +
      issuer +
      '/text?fy=' +
      end.slice(0, 4) +
      '#:~:text=' +
      encodeURIComponent('【配当政策】'),
    end,
    filed,
  }
}
export function issuerLinks(code) {
  if (!directory.has(code) || !/^\d[A-Z0-9]{3}$/.test(code)) return null
  const link = issuers[code]
  return {
    exchange: 'https://www2.jpx.co.jp/tseHpFront/StockSearch.do?method=topsearch&topSearchStr=' + code,
    other:
      link?.[0] === directory.get(code).name && link[2].startsWith('https://')
        ? { label: link[1], url: link[2] }
        : null,
  }
}

let index
export function getReports() {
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
