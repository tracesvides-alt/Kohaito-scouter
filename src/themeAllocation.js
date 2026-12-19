import { themes } from './themeMatcher.js'

function accepts(role, filter) {
  if (!filter) return true
  if (filter === 'reviewed') return role !== 'mention'
  if (filter === 'provider') return role === 'product' || role === 'supply'
  return role === filter
}

const byAmount = (a, b) => (b.amount ?? -1) - (a.amount ?? -1)

// Each holding contributes once per theme. Filters never shrink the portfolio denominator.
export function themeAllocation(portfolio, index, metric, filter = '') {
  const { positions } = portfolio
  const missing = metric === 'value' ? portfolio.missingPrice : metric === 'income' ? portfolio.missing : 0
  const total = missing === positions.length ? null : portfolio[metric]
  const groups = new Map()
  const others = []
  for (const stock of positions) {
    const entry = index.byCode.get(stock.code)
    const amount = metric === 'count' ? 1 : stock[metric]
    const perTheme = new Map()
    for (const { role, tags } of entry?.evidence ?? []) {
      if (!accepts(role, filter)) continue
      for (const tag of tags) {
        if (!Object.hasOwn(themes, tag)) continue
        if (!perTheme.has(tag)) perTheme.set(tag, new Set())
        perTheme.get(tag).add(role)
      }
    }
    if (!perTheme.size) {
      const reason = entry
        ? '関わり方の条件外'
        : index.surveyed.has(stock.code)
          ? '調査範囲で関連未確認'
          : '調査資料なし・期限切れ'
      others.push({ stock, amount, reason })
    }
    for (const [id, roles] of perTheme) {
      if (!groups.has(id)) groups.set(id, { id, members: [], reviewed: 0, automatic: 0, missing: 0 })
      const group = groups.get(id)
      if (roles.size > 1) roles.delete('mention')
      group.members.push({ stock, amount, roles: [...roles] })
      if (amount == null) group.missing++
      else if (roles.has('mention')) group.automatic += amount
      else group.reviewed += amount
    }
  }
  const rows = [...groups.values()]
    .map((group) => {
      const { members, reviewed, automatic } = group
      const amount = group.missing === members.length ? null : reviewed + automatic
      return {
        ...group,
        amount,
        members: members.sort(byAmount),
        sectors: new Set(members.map((m) => m.stock.sector).filter(Boolean)).size,
        share: total > 0 && amount != null ? (100 * amount) / total : null,
      }
    })
    .sort(
      (a, b) =>
        byAmount(a, b) ||
        b.members.length - a.members.length ||
        themes[a.id].localeCompare(themes[b.id], 'ja'),
    )
  return { total, missing, rows, others: others.sort(byAmount) }
}
