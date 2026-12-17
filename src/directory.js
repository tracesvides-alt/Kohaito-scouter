import listings from './listings.json' with { type: 'json' }

// Common names not contained in the exchange's registered name.
const aliases = {
  1605: 'インペックス',
  1925: 'ダイワハウス',
  2432: 'DeNA',
  2502: 'アサヒビール',
  2503: 'キリンビール',
  2914: 'JT 日本タバコ産業 ジェイティー',
  3382: 'セブンイレブン セブンアイ 7&i',
  4502: '武田薬品 タケダ',
  4689: 'ヤフー Yahoo',
  4901: '富士フイルム 富士フィルム',
  5020: 'エネオス',
  5108: 'ブリジストン',
  5401: '日鉄 新日鉄 新日鐵',
  5801: '古河電工',
  5802: '住友電工',
  6098: 'リクルート',
  6178: '日本郵政グループ',
  6301: 'コマツ',
  6501: '日立 HITACHI',
  6594: '日本電産',
  6701: 'NEC エヌイーシー',
  6758: 'SONY',
  7011: '三菱重工',
  7013: '石川島播磨重工業',
  7203: 'TOYOTA',
  7267: 'ホンダ HONDA 本田技研',
  7270: 'スバル 富士重工業',
  7453: '無印良品',
  7974: 'Nintendo ニンテンドー',
  8035: '東エレ TEL',
  8306: 'MUFG 三菱UFJ銀行 三菱UFJFG',
  8308: 'りそな銀行',
  8316: 'SMFG SMBC 三井住友銀行 三井住友FG',
  8411: 'みずほ銀行 みずほFG',
  8593: '三菱HC 三菱キャピタル',
  8725: 'MSAD MS&AD 三井住友海上',
  8750: '第一生命 第一生命HD',
  8766: '東京海上日動 東京海上HD',
  9020: 'JR東日本 JR東',
  9021: 'JR西日本 JR西',
  9022: 'JR東海',
  9201: 'JAL 日航',
  9202: '全日空 全日本空輸',
  9432: '日本電信電話 エヌティティ',
  9433: 'au ケイディーディーアイ',
  9434: 'ソフトバンク通信',
  9501: '東電 東京電力',
  9503: '関電',
  9531: '東京ガス',
  9532: '大阪ガス',
  9983: 'ユニクロ ファストリ',
  9984: 'SBG ソフトバンクG',
}
export const normalizeCode = (v) => String(v).normalize('NFKC').trim().toUpperCase().replace(/\.T$/, '')
const fold = (v) =>
  normalizeCode(v)
    .replace(/[ぁ-ゖ]/g, (c) => String.fromCharCode(c.charCodeAt(0) + 0x60))
    .replace(/株式会社|\(株\)|[\s・、.\-]/g, '')
    .replaceAll('ホールディングス', 'HD')
    .replaceAll('フィナンシャルグループ', 'FG')

export const listingDate = listings.asOf
export const listingSource = listings.source
export const directory = new Map()
for (const [sector, entries] of Object.entries(listings.groups)) {
  for (const [code, name] of entries) directory.set(code, { code, name, sector, source: 'listing' })
}

function terms(s) {
  const names = [s.name, directory.get(s.code)?.name, ...(aliases[s.code] || '').split(' ')]
  return [...new Set(names.filter(Boolean).map(fold))]
}
const names = new Map([...directory.values()].map((s) => [s.code, terms(s)]))

export const matchesListedName = (code, name) =>
  typeof name === 'string' && names.get(code)?.includes(fold(name))

function relevance(s, q) {
  if (s.code === q) return 0
  const variants =
    s.source === 'listing' && directory.get(s.code)?.name === s.name ? names.get(s.code) : terms(s)
  if (variants.includes(q)) return 1
  if (s.code.startsWith(q)) return 2
  if (variants.some((v) => v.startsWith(q))) return 3
  if (variants.some((v) => v.includes(q))) return 4
  if (s.code.includes(q)) return 5
  if (fold(s.sector).includes(q)) return 6
  return -1
}

export const match = (s, query) => !query.trim() || relevance(s, fold(query)) >= 0

// Keep directory-only entries outside the financial ranking and the data refresh queue.
export function catalog(stocks, hold) {
  const all = new Map(stocks.map((s) => [s.code, s]))
  for (const [code, p] of Object.entries(hold)) {
    if (all.has(code) || !p.entry) continue
    const { price, dps } = p.entry
    all.set(code, {
      ...p.entry,
      ...directory.get(code),
      code,
      source: 'listing',
      yld: price > 0 && dps != null ? (100 * dps) / price : null,
    })
  }
  for (const [code, s] of directory) if (!all.has(code)) all.set(code, s)
  return all
}
export function lookup(all, query) {
  const q = fold(query)
  if (!q) return [...all.values()]
  const results = []
  for (const s of all.values()) {
    const rank = relevance(s, q)
    if (rank >= 0) results.push({ s, rank })
  }
  return results
    .sort((a, b) => a.rank - b.rank || a.s.name.length - b.s.name.length || a.s.code.localeCompare(b.s.code))
    .map((r) => r.s)
}
