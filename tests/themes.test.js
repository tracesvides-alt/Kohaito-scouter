import survey from '../src/themeSurvey.json' with { type: 'json' }

import { domestic } from '../src/universe.js'
import test from 'node:test'
import assert from 'node:assert/strict'
import { directory, listingDate } from '../src/directory.js'
import {
  buildThemes,
  matchesThemes,
  themeQuery,
  toggleTag,
  fromReport,
  roles,
  themes,
} from '../src/themes.js'
import { extractMentions, validMention } from '../src/themeMatcher.js'
import catalog from '../src/themeCatalog.json' with { type: 'json' }
import filings from '../src/themeMentions.json' with { type: 'json' }

const day = '2026-12-19'
const { byCode, counts } = buildThemes(day)
test('theme evidence is scoped to a listed issuer, valid roles, distinct labels and secure public sources', () => {
  for (const [code, { issuer, evidence }] of Object.entries(catalog.rows)) {
    assert.equal(issuer, directory.get(code)?.name, code)
    assert.ok(evidence.length)
    for (const { tags, role, note, url } of evidence) {
      assert.ok(Object.hasOwn(roles, role) && role !== 'mention', code)
      assert.ok(note && tags.length && tags.every((tag) => Object.hasOwn(themes, tag)), code)
      const link = new URL(url)
      assert.equal(link.protocol, 'https:')
      assert.equal(link.username + link.password + link.port, '')
    }
  }
  for (const [code, p] of Object.entries(filings)) {
    assert.ok(p.issuer && p.filed && p.doc)
    assert.ok(
      Object.entries(p.terms).every(([id, term]) => validMention(id, term)),
      code,
    )
  }
  for (const [code, data] of byCode) {
    assert.equal(data.tags.length, new Set(data.tags).size, code)
  }
  for (const [key, count] of Object.entries(counts)) {
    assert.ok(count > 0, key)
    assert.equal(count, [...byCode.values()].filter((e) => e.tags.includes(key)).length, key)
  }
})
test('AI, robotics and infrastructure can be filtered together and by the role for that theme', () => {
  const f = { tags: ['ai', 'robot'], allTags: true }
  assert.ok(matchesThemes(byCode.get('6954'), f))
  assert.ok(matchesThemes(byCode.get('5803'), { ...f, themeRole: 'supply' }))
  assert.ok(!matchesThemes(byCode.get('6266'), f))
  assert.ok(matchesThemes(byCode.get('6266'), { ...f, allTags: false }))
  assert.ok(matchesThemes(byCode.get('5803'), { ...f, allTags: false }))
  assert.ok(
    matchesThemes(byCode.get('5803'), { tags: ['ai', 'optic', 'dc'], allTags: true, themeRole: 'supply' }),
  )
  assert.ok(matchesThemes(byCode.get('3741'), { tags: ['robot', 'space'], allTags: true }))
  assert.ok(matchesThemes(byCode.get('8267'), { ...f, themeRole: 'use' }))
  assert.ok(!matchesThemes(byCode.get('8267'), { ...f, themeRole: 'product' }))
  assert.ok(!matchesThemes(byCode.get('7203'), { tags: ['robot'], themeRole: 'product' }))
  assert.ok(matchesThemes(null, {}))
  assert.ok(!matchesThemes(null, f))
  assert.ok(matchesThemes(byCode.get('5803'), { tags: ['ai'], themeRole: 'reviewed' }))
  assert.ok(matchesThemes(byCode.get('6266'), { tags: ['robot'], themeRole: 'product' }))
  assert.ok(matchesThemes(byCode.get('1720'), { tags: ['robot'], themeRole: 'mention' }))
  assert.ok(!matchesThemes(byCode.get('1720'), { tags: ['robot'], themeRole: 'reviewed' }))
  assert.deepEqual(toggleTag(f, 'robot'), { tags: ['ai'], allTags: false })
})
test('exact theme searches accept aliases and preserve ordinary names and codes', () => {
  assert.equal(themeQuery(' Ａｉ '), 'ai')
  assert.equal(themeQuery('ロボティクス'), 'robot')
  assert.equal(themeQuery('#光通信'), 'optic')
  assert.equal(themeQuery('核融合'), 'fusion')
  for (const word of ['AIAIグループ', 'AI inside', 'AIメカテック', 'ロボティクス株式会社', '5803', ''])
    assert.equal(themeQuery(word), undefined)
})
test('extracts terms only from business descriptions, excluding lookalikes and discontinued business', () => {
  assert.deepEqual(extractMentions('当社は生成ＡＩと産業用ロボットの制御システムを開発しています。'), {
    ai: '生成AI',
    robot: '産業用ロボット',
  })
  assert.deepEqual(extractMentions('当社は半導体製造装置を製造。光通信の事業を終了しました。'), {
    chip: '半導体製造装置',
  })
  for (const sample of [
    null,
    42,
    [],
    'AIAIグループ株式会社、DAIWA、SHANGHAI。',
    '株式会社AIメカテックと取引。',
    'NSD AIテクノロジー株式会社に商号変更。',
    '半導体不足による影響。',
    'サイバーエージェントは広告会社。',
    'AI'.repeat(300000),
  ])
    assert.deepEqual(extractMentions(sample), {})
})
test('invalid report contents or issuer changes never introduce tags or arbitrary links', () => {
  const good = { doc: 'S100ABCD', filed: day, terms: { ai: '生成AI', robot: '<img src=x>', bad: 'HTML' } }
  for (const patch of [
    { doc: 'javascript:test' },
    { filed: '2026-12-20' },
    { filed: '2023-12-01' },
    { terms: { bad: 'text' } },
  ])
    assert.equal(fromReport({ ...good, ...patch }, day), null)
  const { byCode: found } = buildThemes(
    day,
    { 5803: good },
    { asOf: day, rows: { 5803: { issuer: '別会社', evidence: [{}] } } },
    {},
  )
  assert.deepEqual(found.get('5803').tags, ['ai'])
  assert.equal(found.get('5803').evidence[0].role, 'mention')
  assert.match(
    found.get('5803').evidence[0].url,
    /^https:\/\/disclosure2dl\.edinet-fsa\.go\.jp\/searchdocument\/pdf\/S100ABCD.pdf$/,
  )
  assert.equal(buildThemes('2030-01-01').byCode.size, 0)
})

test('survey covers exactly the eligible listing snapshot with one traceable source per stock', () => {
  const scan = buildThemes(survey.asOf)
  const all = Object.entries({ ...survey.rows, ...filings })
  assert.equal(all.length, Object.keys(survey.rows).length + Object.keys(filings).length)
  if (listingDate === survey.directory) {
    assert.equal(scan.surveyed.size, scan.targetCount)
    assert.deepEqual([...scan.surveyed.keys()].sort(), domestic.map((s) => s.code).sort())
  }
  for (const [code, record] of all) {
    if (listingDate === survey.directory) assert.equal(record.issuer, directory.get(code)?.name, code)
    if (record.doc) {
      assert.match(record.doc, /^S[0-9A-Z]{7}$/)
      assert.ok(record.filed <= survey.asOf)
    } else {
      assert.match(record.url, /^https:\/\/[a-z0-9.-]+\//i)
    }
    for (const terms of [record.terms, record.research]) {
      for (const [id, term] of Object.entries(terms ?? {})) {
        assert.ok(validMention(id, term), code)
        if (listingDate === survey.directory) assert.ok(scan.byCode.get(code)?.tags.includes(id), code)
      }
    }
  }
  assert.equal(buildThemes('2030-01-01').surveyed.size, 0)
})
test('a no-hit review differs from missing material and from a research-only reference', () => {
  const stock = directory.get('5803')
  const reference = { issuer: stock.name, doc: 'S100ABCD', filed: day }
  const source = { asOf: day, rows: {} }
  function result(row) {
    return buildThemes(day, {}, source, { 5803: row })
  }
  assert.equal(result(reference).byCode.size, 0)
  assert.ok(result(reference).surveyed.has('5803'))
  for (const invalid of [
    { issuer: '別の会社' },
    { doc: 'broken' },
    { filed: '2022-01-01' },
    { filed: '2028-01-01' },
  ]) {
    const index = result({ ...reference, ...invalid, terms: { ai: '生成AI' } })
    assert.equal(index.byCode.size + index.surveyed.size, 0)
  }
  const hit = result({ ...reference, research: { quantum: '量子通信', ai: 'bad' } }).byCode.get('5803')
  assert.deepEqual(hit.tags, ['quantum'])
  assert.match(hit.evidence[0].note, /研究開発活動/)
  assert.ok(!matchesThemes(hit, { themeRole: 'reviewed' }))
  const ipo = result({
    issuer: stock.name,
    url: 'https://www.jpx.co.jp/sample.pdf#page=7',
    label: '上場時資料',
    terms: { drone: 'ドローン' },
  })
  assert.equal(ipo.byCode.get('5803').evidence[0].label, '上場時資料')
  assert.equal(
    result({ issuer: stock.name, url: 'javascript:alert()', label: '企業公表資料' }).surveyed.size,
    0,
  )
})
test('loan products, model names and corporate names are not advanced technology mentions', () => {
  for (const raw of [
    '銀行のカードローンとセカンドローン',
    'ワールドローンが貸金事業を行っております。',
    '株式会社光通信が株主です。',
    'マーシャルAiという端末です。',
  ])
    assert.deepEqual(extractMentions(raw), {})
  assert.deepEqual(extractMentions('カードローンとドローン測量に対応。'), { drone: 'ドローン' })
  assert.deepEqual(extractMentions('警備ロボットを運用。事業所向け蓄電池の販売。'), {
    robot: '警備ロボット',
    battery: '蓄電池',
  })
})
