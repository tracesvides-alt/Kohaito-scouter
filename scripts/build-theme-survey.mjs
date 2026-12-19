// Offline import. Keep disclosure text outside the repository. Missing, duplicate or
// mismatched records abort the entire run before either snapshot is overwritten.
import { readFileSync, writeFileSync } from 'node:fs'
import { dateOk, tokyoDay } from '../src/dates.js'
import { listingDate } from '../src/directory.js'
import { domestic } from '../src/universe.js'
import { extractMentions, validMention } from '../src/themeMatcher.js'
import index from '../public/policy-reports.json' with { type: 'json' }

const input = JSON.parse(readFileSync(process.argv[2], 'utf8'))
if (
  !dateOk(input.asOf) ||
  input.asOf > tokyoDay() ||
  input.directory !== listingDate ||
  index.directory !== listingDate ||
  input.rows.length !== domestic.length
)
  throw Error('Survey snapshot mismatch')
const names = new Map(domestic.map(({ code, name }) => [code, name]))
const mentions = {},
  rows = {}
function parse(text) {
  if (typeof text !== 'string' || text.length > 500000 || !/[一-龠ぁ-ん]{3}/.test(text))
    throw Error('Empty or invalid disclosure')
  return extractMentions(text.replace(/\s*[\r\n\f]+\s*/g, ''))
}
for (const rec of input.rows) {
  const { code, issuer, doc, url, label } = rec
  if (names.get(code) !== issuer || !names.delete(code)) throw Error('Invalid issuer: ' + code)
  const entry = { issuer }
  let terms
  if (doc) {
    const report = index.rows[code]
    if (report?.[1] !== doc || !/^S[A-Z0-9]{7}$/.test(doc) || !dateOk(report[3]) || report[3] > input.asOf)
      throw Error('Invalid filing: ' + code)
    entry.doc = doc
    entry.filed = report[3]
    terms = parse(rec.business)
    if (rec.research) {
      const research = parse(rec.research)
      for (const key of Object.keys(terms)) delete research[key]
      if (Object.keys(research).length) entry.research = research
    }
  } else {
    const link = new URL(url)
    if (
      link.protocol !== 'https:' ||
      link.username ||
      link.password ||
      link.port ||
      !['上場時資料', '発行者情報', '企業公表資料'].includes(label)
    )
      throw Error('Invalid reference: ' + code)
    entry.url = url
    entry.label = label
    if (rec.reviewed === true && label === '企業公表資料') terms = rec.terms ?? {}
    else terms = parse(rec.business)
  }
  for (const key of rec.omit ?? []) {
    delete terms[key]
    if (entry.research) delete entry.research[key]
  }
  if (entry.research && !Object.keys(entry.research).length) delete entry.research
  if (Object.entries(terms).some(([id, word]) => !validMention(id, word)))
    throw Error('Unknown term: ' + code)
  if (Object.keys(terms).length || entry.research) entry.terms = terms
  if (doc && entry.terms) mentions[code] = entry
  else rows[code] = entry
}
if (names.size) throw Error('Incomplete coverage')
const compact = (obj) =>
  Object.entries(obj)
    .map(([key, value]) => '  ' + JSON.stringify(key) + ':' + JSON.stringify(value))
    .join(',\n')
writeFileSync(new URL('../src/themeMentions.json', import.meta.url), '{\n' + compact(mentions) + '\n}\n')
const meta = { asOf: input.asOf, directory: listingDate }
writeFileSync(
  new URL('../src/themeSurvey.json', import.meta.url),
  JSON.stringify(meta).slice(0, -1) + ',"rows":{\n' + compact(rows) + '\n}}\n',
)
console.log(
  input.asOf,
  'EDINET hits',
  Object.keys(mentions).length,
  'other records',
  Object.keys(rows).length,
)
