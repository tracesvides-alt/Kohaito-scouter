import { dateOk, tokyoDay } from './dates.js'
import { directory } from './directory.js'
import Papa from 'papaparse'
import { sectors } from './finance.js'
export const namespace = 'kohaito_v1'
export const empty = {
  hold: {},
  favs: [],
  targets: {},
  budget: 300000,
  unit: 100,
  cap: 0,
  max: 10,
  exclude: [],
  seen: '',
}
export function storage(items, reset = false) {
  return new Promise((resolve, reject) => {
    const db = indexedDB.open('kohaito-market', 1)
    db.onupgradeneeded = () => db.result.createObjectStore('stocks', { keyPath: 'code' })
    db.onerror = () => reject(Error('端末のストレージに接続できません'))
    db.onsuccess = () => {
      const c = db.result
      if (!c.objectStoreNames.contains('stocks')) {
        c.close()
        reject(Error('銘柄データを読み込めません。端末の保存領域を確認してください。'))
        return
      }
      const t = c.transaction('stocks', items ? 'readwrite' : 'readonly'),
        s = t.objectStore('stocks')
      if (reset) s.clear()
      if (items) items.forEach((row) => s.put(row))
      const req = items ? null : s.getAll()
      t.oncomplete = () => {
        resolve(req?.result)
        c.close()
      }
      t.onabort = () => {
        c.close()
        reject(Error('端末にデータを保存できません。空き容量を確認してください。'))
      }
    }
  })
}
export function download(file, data, mime = 'text/plain') {
  const a = document.createElement('a'),
    url = URL.createObjectURL(new Blob([data], { type: mime }))
  a.href = url
  a.download = file
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 3000)
}
const pattern = /^[0-9][0-9A-Z]{3}$/
export function csvExample() {
  return (
    '\ufeff' +
    Papa.unparse([
      [
        'code',
        'name',
        'sector',
        'price',
        'dps',
        'eps',
        'prevEPS',
        'profit',
        'prevProfit',
        'history',
        'year',
        'date',
        'high',
        'refYield',
        'refPe',
        'rank',
        'revision',
        'roe',
        'equity',
        'special',
        'streak',
        'eps3',
        'profit3',
        'vol',
        'policy',
        'forecastEnd',
      ],
      [
        '0000',
        '記入例（削除してください）',
        '情報・通信業',
        2000,
        60,
        150,
        120,
        1500,
        1200,
        '20|25|30|35|45',
        2026,
        '2026-12-14',
        3100,
        1.6,
        20,
        5,
        -2,
        13,
        45,
        0,
        4,
        12,
        10,
        18,
        '累進配当',
        '2027-03-31',
      ],
    ])
  )
}
export function parseCSV(text, today = tokyoDay()) {
  const parsed = Papa.parse(text.replace(/^\uFEFF/, ''), {
    header: true,
    skipEmptyLines: 'greedy',
    transformHeader: (h) => h.trim(),
  })
  if (parsed.errors.length) throw Error('CSVの列数・引用符を確認してください。')
  const list = [],
    seen = new Set()
  for (const [i, r] of parsed.data.entries()) {
    if (r.code === '0000') continue
    const fail = (field) => {
      throw Error(i + 2 + '行目の「' + field + '」を確認してください。')
    }
    const code = r.code?.trim().toUpperCase()
    if (!code || !pattern.test(code) || seen.has(code)) fail('code')
    seen.add(code)
    if (!r.name?.trim()) fail('name')
    if (!sectors.includes(r.sector)) fail('sector')
    if (!dateOk(r.date) || r.date > today) fail('date')
    if (r.forecastEnd && !dateOk(r.forecastEnd)) fail('forecastEnd')
    const stock = {
      code,
      name: r.name.trim().slice(0, 80),
      sector: r.sector,
      date: r.date,
      source: 'csv',
      forecastEnd: r.forecastEnd || null,
      policy: r.policy?.slice(0, 90),
    }
    for (const field of 'price dps eps prevEPS profit prevProfit year high refYield refPe rank revision roe equity special streak eps3 profit3 vol'.split(
      ' ',
    )) {
      const raw = r[field]?.trim()
      if (!raw) {
        stock[field] = null
        continue
      }
      stock[field] = Number(raw)
      if (!Number.isFinite(stock[field])) fail(field)
    }
    if (!(stock.price > 0)) fail('price')
    if (stock.dps < 0) fail('dps')
    if (stock.streak != null && (!Number.isInteger(stock.streak) || stock.streak < 0)) fail('streak')
    if (stock.rank != null && (stock.rank < 0 || stock.rank > 100)) fail('rank')
    stock.history = r.history ? r.history.split('|').map((v) => (v.trim() ? Number(v) : null)) : []
    if (stock.history.some((a) => a != null && (!Number.isFinite(a) || a < 0)) || stock.history.length > 40)
      fail('history')
    if (stock.history.length && !Number.isInteger(stock.year)) fail('year')
    list.push(stock)
  }
  if (!list.length) throw Error('有効な銘柄がありません。見本の行は取り込まれません。')
  return list
}
const record = (v) => v !== null && typeof v === 'object' && !Array.isArray(v)
const symbol = (c) => typeof c === 'string' && /^[0-9][A-Z0-9]{3,4}$/.test(c)
export function restore(text, codes, defaults = empty) {
  const obj = JSON.parse(text)
  if (obj?.version !== 1 || !record(obj.settings?.hold) || !Array.isArray(obj.settings.favs))
    throw Error('バックアップ形式を確認してください。')
  const s = obj.settings
  for (const [c, p] of Object.entries(s.hold)) {
    if (!record(p)) throw Error('保有データの形式が正しくありません。')
    if (p.entry != null) {
      const { name, sector, price, dps } = p.entry
      if (
        typeof name !== 'string' ||
        !name.trim() ||
        name.length > 250 ||
        (!sectors.includes(sector) && directory.get(c)?.sector !== sector) ||
        !(price == null || (Number.isFinite(price) && price > 0)) ||
        !(dps == null || (Number.isFinite(dps) && dps >= 0))
      )
        throw Error('登録した銘柄の名前・業種・金額を確認してください。')
    } else if (codes && !codes.has(c)) throw Error('先に ' + c + ' の銘柄データを追加してください。')
    if (
      (!pattern.test(c) && !/^[0-9][A-Z0-9]{4}$/.test(c)) ||
      !Number.isInteger(p.qty) ||
      p.qty < 1 ||
      p.qty > 1e8 ||
      !(p.cost == null || (Number.isFinite(p.cost) && p.cost >= 0))
    )
      throw Error('株数・取得単価に誤りがあります。')
  }
  const next = { ...defaults, ...s }
  if (
    !record(next.targets) ||
    !s.favs.every(symbol) ||
    !Object.entries(next.targets).every(([c, v]) => symbol(c) && Number.isFinite(v) && v > 0 && v <= 100) ||
    !Number.isFinite(next.budget) ||
    next.budget <= 0 ||
    ![1, 100].includes(next.unit) ||
    !Number.isInteger(next.max) ||
    next.max < 0 ||
    !Number.isFinite(next.cap) ||
    next.cap < 0 ||
    next.cap > 100 ||
    !Array.isArray(next.exclude) ||
    !next.exclude.every((v) => sectors.includes(v)) ||
    typeof next.seen !== 'string'
  )
    throw Error('設定の金額・銘柄・業種を確認してください。')
  const result = Object.fromEntries(Object.keys(empty).map((k) => [k, next[k]]))
  result.favs = [...new Set(s.favs)]
  return result
}
