import { type ItemRef, SEASON_COINS, SEASON_STEPS, type SeasonStep } from '@domino/contracts'
import { CATALOG } from '../items/catalog.ts'

/** Сезоны со своим оформлением по порядку. Id попадает в базу, поэтому менять его нельзя. */
const THEMES = ['winter1']
/** Вместо предмета в сезоне, для которого его не нарисовали. */
const NO_ITEM_COINS = 150

export const seasonId = (number: number) => THEMES[number - 1] ?? `season${number}`

/** Награды сезона по шагам. */
export function stepsOf(id: string): SeasonStep[] {
  return Array.from({ length: SEASON_STEPS }, (_, i) => {
    const n = i + 1
    if (n % 10) return { n, coins: SEASON_COINS[n < 10 ? 0 : n < 20 ? 1 : 2] }
    const item = CATALOG.find((c) => c.season === id && c.step === n && !c.plus)
    return item ? { n, item: { kind: item.kind, id: item.id } } : { n, coins: NO_ITEM_COINS }
  })
}
/** Вторая дорожка сезона, она входит в подписку. */
export const plusTrack = (id: string): { n: number; item: ItemRef }[] =>
  CATALOG.flatMap((c) =>
    c.season === id && c.plus && c.step ? [{ n: c.step, item: { kind: c.kind, id: c.id } }] : [],
  )
export const itemsIn = (steps: SeasonStep[]): ItemRef[] => steps.flatMap((s) => ('item' in s ? s.item : []))
export const coinsIn = (steps: SeasonStep[]) =>
  steps.reduce((sum, s) => sum + ('coins' in s ? s.coins : 0), 0)
