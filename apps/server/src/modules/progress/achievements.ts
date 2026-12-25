import type { Achievements, Series, TierDone } from '@domino/contracts'
import type { playerAchievements } from '../../db/schema.ts'
import type { Values } from './counters.ts'
import { REWARDS } from './rewards.ts'

type Row = typeof playerAchievements.$inferSelect
const { series: SERIES, coins, xp, hidden: HIDDEN } = REWARDS.achievements
const hiddenIds = new Set(HIDDEN.ids.map((h) => h.id))

const reward = (tier: number) => ({ coins: coins[tier - 1] ?? 0, xp: xp[tier - 1] ?? 0 })
const reached = (tiers: number[], value: number) => tiers.filter((target) => value >= target).length

/** Ступени, до которых дошли счётчики, но которых ещё нет. taken: сколько взято в каждой цепочке. */
export const newTiers = (values: Values, taken: Map<string, number>): TierDone[] =>
  SERIES.flatMap(({ id, metric, tiers }) => {
    const from = taken.get(id) ?? 0
    return tiers
      .slice(from, reached(tiers, values.get(metric) ?? 0))
      .map((target, i) => ({ series: id, tier: from + i + 1, target, ...reward(from + i + 1) }))
  })

export const hiddenTier = (id: string): TierDone => ({
  series: id,
  tier: 1,
  target: null,
  coins: HIDDEN.coins,
  xp: HIDDEN.xp,
})

export function achievementsOf(values: Values, rows: Row[]): Achievements {
  const series = SERIES.map(({ id, group, metric, tiers }): Series => {
    const last = rows.filter((r) => r.series === id).sort((a, b) => b.tier - a.tier)[0]
    const tier = last?.tier ?? 0
    return {
      id,
      group,
      tier,
      tiers: tiers.map((target, i) => ({ target, ...reward(i + 1) })),
      progress: values.get(metric) ?? 0,
      next: tiers[tier] ?? null,
      doneAt: last?.doneAt.toISOString() ?? null,
    }
  })
  const found = rows
    .filter((r) => hiddenIds.has(r.series))
    .map((r) => ({ id: r.series, doneAt: r.doneAt.toISOString() }))
  return { series, hidden: { found, total: HIDDEN.ids.length } }
}
