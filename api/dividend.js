import { readAnnual, tokyoDay } from '../src/dividends.js'

const credit =
  '出典：EDINET閲覧（提出）サイト（https://disclosure2.edinet-fsa.go.jp/）、PDL1.0（https://www.digital.go.jp/resources/open_data/public_data_license_v1.0）。EDINET閲覧（提出）サイト（https://disclosure2.edinet-fsa.go.jp/）をもとに jfinance 作成。高配当スカウターが直近の年間配当を抽出・加工。'
export default async function dividend(req, res) {
  const code = req.query?.code
  const fail = (status, message) => {
    res.setHeader('Cache-Control', 'no-store')
    return res.status(status).json({ message })
  }
  if (req.method !== 'GET') return fail(405, 'GET required')
  if (typeof code !== 'string' || !/^[0-9][0-9A-Z]{3}$/.test(code))
    return fail(400, '銘柄コードを確認してください。')
  try {
    const response = await fetch(
      'https://query1.jfnc.org/ws/fundamentals-timeseries/v1/finance/timeseries/' +
        code +
        '.T?type=annualDividendPerShare',
      { signal: AbortSignal.timeout(12000), redirect: 'error' },
    )
    if (response.status === 429) {
      res.setHeader('Retry-After', '10')
      return fail(429, '取得回数の制限に達しました。')
    }
    if (!response.ok && response.status !== 404) return fail(502, '配当実績を取得できませんでした。')
    const actual = response.ok ? readAnnual(await response.json(), code, tokyoDay()) : null
    res.setHeader('Cache-Control', 'public, max-age=1800, s-maxage=21600, stale-while-revalidate=86400')
    return res.json({ code, actual, credit })
  } catch {
    return fail(502, '配当実績を取得できませんでした。')
  }
}
