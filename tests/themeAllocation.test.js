import test from 'node:test'
import assert from 'node:assert/strict'
import { portfolio } from '../src/finance.js'
import { themeAllocation } from '../src/themeAllocation.js'

const index = {
  byCode: new Map([
    [
      '1001',
      {
        evidence: [
          { role: 'product', tags: ['ai', 'chip'] },
          { role: 'supply', tags: ['ai', 'ai'] },
          { role: 'mention', tags: ['dc'] },
        ],
      },
    ],
    ['1002', { evidence: [{ role: 'mention', tags: ['ai', 'dc'] }] }],
    ['1003', { evidence: [{ role: 'use', tags: ['ai'] }] }],
  ]),
  surveyed: new Map([['1004', {}]]),
}
const stocks = [
  { code: '1001', sector: '電気機器', price: 40, dps: 4 },
  { code: '1002', sector: '建設業', price: 20, dps: 1 },
  { code: '1003', sector: '建設業', price: 30, dps: 3 },
  { code: '1004', sector: '鉄鋼', price: 10, dps: 2 },
]
const makePortfolio = (rows) =>
  portfolio(rows, Object.fromEntries(rows.map(({ code }) => [code, { qty: 10 }])))
const holdings = makePortfolio(stocks)
const find = (result, id) => result.rows.find((r) => r.id === id)

test('overlapping themes count a stock only once in each theme and distinguish evidence per tag', () => {
  const result = themeAllocation(holdings, index, 'value')
  assert.equal(result.total, 1000)
  assert.deepEqual(
    result.rows.map((r) => [r.id, r.amount, r.share]),
    [
      ['ai', 900, 90],
      ['dc', 600, 60],
      ['chip', 400, 40],
    ],
  )
  const ai = find(result, 'ai')
  assert.equal(ai.sectors, 2)
  assert.equal(ai.reviewed, 700)
  assert.equal(ai.automatic, 200)
  assert.deepEqual(
    ai.members.map((m) => m.stock.code),
    ['1001', '1003', '1002'],
  )
  assert.deepEqual(ai.members[0].roles, ['product', 'supply'])
  assert.equal(find(result, 'dc').automatic, 600)
  assert.equal(result.others[0].reason, '調査範囲で関連未確認')
})

test('role filters keep all holdings in the denominator for value, count and dividends', () => {
  const allocation = (metric, role) => themeAllocation(holdings, index, metric, role)
  assert.equal(find(allocation('income', ''), 'ai').share, 80)
  assert.equal(find(allocation('count', ''), 'ai').share, 75)
  assert.equal(find(allocation('value', 'reviewed'), 'ai').share, 70)
  assert.equal(find(allocation('value', 'reviewed'), 'dc'), undefined)
  assert.equal(find(allocation('value', 'provider'), 'ai').share, 40)
  assert.equal(find(allocation('count', 'provider'), 'ai').share, 25)
  assert.equal(find(allocation('value', 'use'), 'ai').share, 30)
  assert.equal(find(allocation('value', 'mention'), 'ai').share, 20)
  assert.equal(find(allocation('value', 'mention'), 'dc').share, 60)
  const noMatch = allocation('count', 'research')
  assert.equal(noMatch.rows.length, 0)
  assert.equal(noMatch.others.length, 4)
  assert.equal(noMatch.others[0].reason, '関わり方の条件外')
})

test('missing prices and dividends are excluded from amounts but retained in the lists', () => {
  const partial = makePortfolio([
    { ...stocks[0], price: null, dps: null },
    { ...stocks[1], dps: 0 },
    stocks[3],
  ])
  const value = themeAllocation(partial, index, 'value')
  assert.equal(value.total, 300)
  assert.equal(value.missing, 1)
  const ai = find(value, 'ai')
  assert.equal(ai.missing, 1)
  assert.equal(ai.amount, 200)
  assert.equal(ai.members.length, 2)
  assert.equal(find(value, 'chip').amount, null)
  assert.equal(find(value, 'chip').share, null)
  const income = themeAllocation(partial, index, 'income')
  assert.equal(income.missing, 1)
  assert.equal(income.total, 20)
  assert.equal(find(income, 'chip').amount, null)
  assert.equal(find(income, 'ai').amount, 0)
  assert.equal(find(income, 'ai').share, 0)
  assert.equal(find(themeAllocation(partial, index, 'count'), 'ai').amount, 2)
})

test('zero dividends and all unknown values never produce a misleading percentage', () => {
  const p = makePortfolio([{ ...stocks[0], price: null, dps: 0 }])
  const value = themeAllocation(p, index, 'value')
  const income = themeAllocation(p, index, 'income')
  assert.equal(value.total, null)
  assert.equal(income.total, 0)
  for (const result of [value, income]) assert.ok(result.rows.every((r) => r.share === null))
  assert.equal(find(themeAllocation(p, index, 'count'), 'ai').share, 100)
})

test('custom and unsurveyed holdings are visible even when no theme matches', () => {
  const custom = makePortfolio([{ code: '999X', sector: 'その他', price: 42, dps: null }])
  const result = themeAllocation(custom, index, 'value')
  assert.equal(result.total, 420)
  assert.equal(result.rows.length, 0)
  assert.equal(result.others[0].reason, '調査資料なし・期限切れ')
  assert.deepEqual(themeAllocation(makePortfolio([]), index, 'count').rows, [])
})
