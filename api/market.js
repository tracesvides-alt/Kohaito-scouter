import { guard, jsonWithin } from '../lib/resources.js'
import { master, prepare } from '../src/jquants.js'

// This endpoint uses only the requesting user's own key, never a shared account.
async function handler(req, res) {
  res.setHeader('Cache-Control', 'private, no-store')
  const fail = (status, message) => res.status(status).json({ message })
  if (req.method !== 'POST' || !req.headers['content-type']?.includes('application/json'))
    return fail(405, 'POST required')
  if (req.headers['sec-fetch-site'] && req.headers['sec-fetch-site'] !== 'same-origin')
    return fail(403, '同一サイトからのみ利用できます')
  const { key, code, name, sector } = req.body || {}
  const holdings = req.body?.holdings === true
  const { series, day } = req.body || {}
  const daily = {
    prices: ['equities/bars/daily', 'Code Date C AdjFactor'],
    values: ['equities/valuation', 'Code Date FwdEPS ROE'],
    reports: [
      'fins/summary',
      'Code DiscDate DiscTime DiscNo DocType CurPerType CurFYSt CurFYEn NxtFYEn DivAnn EPS NP FDivAnn NxFDivAnn FEPS NxFEPS FNP NxFNp NxFNP EqAR PayoutRatioAnn CFO CFI DivTotalAnn',
    ],
  }
  if (
    series != null &&
    (typeof series !== 'string' ||
      !Object.hasOwn(daily, series) ||
      typeof day !== 'string' ||
      code != null ||
      !/^\d{4}-\d{2}-\d{2}$/.test(day) ||
      !Number.isFinite(Date.parse(day)) ||
      new Date(day).toISOString().slice(0, 10) !== day)
  )
    return fail(400, '取得条件を確認してください')
  if (typeof key !== 'string' || !/^\S{8,512}$/.test(key)) return fail(400, 'APIキーの形式を確認してください')
  if (
    (holdings || code != null) &&
    (typeof code !== 'string' ||
      !/^[0-9][A-Z0-9]{3}$/.test(code) ||
      (!holdings && (typeof name !== 'string' || typeof sector !== 'string')))
  )
    return fail(400, '銘柄コードを確認してください')
  const deadline = AbortSignal.timeout(45000)
  let remaining = 24 * 1024 * 1024
  async function get(path) {
    const list = [],
      cursors = new Set()
    const url = new URL('https://api.jquants.com/v2/' + path)
    if (code) url.searchParams.set('code', code)
    if (series) url.searchParams.set('date', day)
    for (let n = 0; n < 20; n++) {
      const response = await fetch(url, {
        headers: { 'x-api-key': key },
        signal: AbortSignal.any([deadline, AbortSignal.timeout(18000)]),
        redirect: 'error',
        cache: 'no-store',
      })
      if (!response.ok) throw Object.assign(new Error('J-Quants'), { status: response.status })
      const { value: data, bytes } = await jsonWithin(response, remaining)
      remaining -= bytes
      if (!Array.isArray(data.data) || data.data.length + list.length > 40000) throw Error('format')
      list.push(...data.data)
      if (!data.pagination_key) return list
      if (
        typeof data.pagination_key !== 'string' ||
        data.pagination_key.length > 2048 ||
        cursors.has(data.pagination_key)
      )
        throw Error('page')
      cursors.add(data.pagination_key)
      url.searchParams.set('pagination_key', data.pagination_key)
    }
    throw Error('未完了')
  }
  try {
    if (series) {
      const [path, columns] = daily[series]
      const items = await get(path)
      const fields = columns.split(' ')
      const rows = items.filter(
        (r) => /^\d[A-Z0-9]{3}0$/.test(r.Code) && (series === 'reports' ? r.DiscDate : r.Date) === day,
      )
      if (items.length && !items.some((r) => (series === 'reports' ? r.DiscDate : r.Date) === day))
        return fail(422, '日付と銘柄を照合できません')
      return res.json(
        rows.map((r) =>
          Object.fromEntries(fields.filter((f) => r[f] != null && r[f] !== '').map((f) => [f, r[f]])),
        ),
      )
    }
    if (code == null) {
      const stocks = master(await get('equities/master'))
      if (!stocks.length) return fail(422, '銘柄一覧が空です')
      return res.json(stocks)
    }
    const bars = await get('equities/bars/daily')
    if (!bars.length) return fail(422, '株価データがありません')
    const reports = await get('fins/summary')
    if (!reports.length) return fail(422, '決算データがありません')
    if (holdings) {
      const matches = (r) => r.Code === code + '0' || r.Code === code
      const prices = bars.filter(matches)
      const filings = reports.filter(matches)
      if (!prices.length || !filings.length) return fail(422, '対応する国内普通株がありません')
      const { price, date, dps, forecastEnd, dividendDate, review } = prepare({ code }, prices, filings)
      return res.json({ code, price, date, dps, forecastEnd, dividendDate, review })
    }
    return res.json(prepare({ code, name: name.slice(0, 80), sector: sector.slice(0, 30) }, bars, reports))
  } catch (e) {
    if (e.status === 429) return fail(429, 'APIの回数制限です。1分後に再試行してください。')
    if ([401, 403].includes(e.status))
      return fail(403, '認証に失敗しました。APIキーとプランをご確認ください。')
    return fail(502, 'J-Quantsから取得できませんでした。時間をおいて再度お試しください。')
  }
}

export default guard('market', handler)
