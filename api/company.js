import { extractMentions } from '../src/themeMatcher.js'
import { guard, jsonWithin } from '../lib/resources.js'
import { readOverview, readSegments } from '../lib/company.js'
import listings from '../src/listings.json' with { type: 'json' }
import { sectors } from '../src/finance.js'

const validCodes = new Set(sectors.flatMap((sector) => listings.groups[sector].map(([code]) => code)))
const pending = new Map()
let resumeAt = 0
async function request(path) {
  const response = await fetch('https://query1.jfnc.org/' + path, {
    redirect: 'error',
    signal: AbortSignal.timeout(15500),
  })
  if (response.status === 404) return null
  if (response.status === 429 || response.status === 503) {
    const retry = response.headers.get('Retry-After')
    const time = retry && /^\d+$/.test(retry) ? Date.now() + Number(retry) * 1000 : Date.parse(retry)
    resumeAt = Math.max(resumeAt, time || Date.now() + 30000)
  }
  if (!response.ok) throw new Error('upstream error')
  return (await jsonWithin(response, 2 * 1024 * 1024)).value
}

async function lookup(code) {
  const [profile, breakdown] = await Promise.allSettled([
    request('v10/finance/quoteSummary/' + code + '.T?modules=assetProfile&lang=ja'),
    request('jf/v1/ticker/' + code + '.T/segments?lang=ja'),
  ])
  const overview = readOverview(profile.value)
  const segments = readSegments(breakdown.value, code, overview.doc)
  const partial = profile.status === 'rejected' || breakdown.status === 'rejected'
  return {
    code,
    ...overview,
    themeTerms: overview.doc
      ? extractMentions(profile.value?.quoteSummary?.result?.[0]?.assetProfile?.longBusinessSummary)
      : {},
    segments,
    partial,
    credit:
      '出典　EDINET閲覧（提出）サイト（https://disclosure2.edinet-fsa.go.jp/）、PDL1.0（https://www.digital.go.jp/resources/open_data/public_data_license_v1.0）。EDINET閲覧（提出）サイトをもとに jfinance 作成。高配当スカウターが事業説明を抜粋、事業別数値を集計。EDINETタクソノミ © Copyright 2014 Financial Services Agency, The Japanese Government',
    terms: '/EDINET_Taxonomy_Legal_Statement.txt',
  }
}

async function company(req, res) {
  const code = req.query?.code
  res.setHeader('Cache-Control', 'no-store')
  if (req.method !== 'GET') return res.status(405).json({ message: 'GET required' })
  if (!validCodes.has(code))
    return res.status(400).json({ message: '国内株の銘柄コードを確認してください。' })
  const blocked = () => {
    res.setHeader('Retry-After', String(Math.ceil((resumeAt - Date.now()) / 1000)))
    return res.status(503).json({ message: '企業情報の取得を一時停止しています。' })
  }
  if (resumeAt > Date.now()) return blocked()
  if (!pending.has(code))
    pending.set(
      code,
      lookup(code).finally(() => pending.delete(code)),
    )
  let result
  try {
    result = await pending.get(code)
  } catch {
    return res.status(502).json({ message: '企業情報の形式を確認できません。' })
  }
  if (result.partial && !result.doc && !result.excerpt && !result.segments) {
    if (resumeAt > Date.now()) return blocked()
    return res.status(502).json({ message: '企業情報を取得できませんでした。' })
  }
  if (!result.partial)
    res.setHeader('Cache-Control', 'public, max-age=3600, s-maxage=604800, stale-while-revalidate=86400')
  return res.json(result)
}
export default guard('company', company)
