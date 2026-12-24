import { type ChestOdds, type ItemRef, RARITIES, type Rarity } from '@domino/contracts'
import { CATALOG, type CatalogItem } from '../items/catalog.ts'

type Chances = { coins: Record<number, number> } & Record<Rarity, number>
const PLAIN: Chances = { coins: { 50: 30, 100: 25, 150: 15 }, common: 20, rare: 8, special: 2 }
/** Каждый пятый уровень скин точно. */
const FIFTH: Chances = { coins: {}, common: 67, rare: 27, special: 6 }
/** Монеты вместо скина, когда вся редкость собрана. */
const SPARE = 150

const skins = (rarity: Rarity) => CATALOG.filter((i) => i.rarity === rarity)
export const leftOf = (rarity: Rarity, has: ItemRef[]): CatalogItem[] =>
  skins(rarity).filter((s) => !has.some((h) => h.kind === s.kind && h.id === s.id))

/** Шансы игрока, у которого уже есть эти предметы. По ним же сундук и открывается. */
export function oddsOf(level: number, has: ItemRef[]): ChestOdds[] {
  const chances = level % 5 ? PLAIN : FIFTH
  const coins = new Map(Object.entries(chances.coins).map(([amount, percent]) => [Number(amount), percent]))
  const odds: ChestOdds[] = []
  for (const rarity of RARITIES) {
    const percent = chances[rarity]
    const left = leftOf(rarity, has).length
    if (left) odds.push({ kind: 'skin', rarity, percent, left, total: skins(rarity).length })
    else coins.set(SPARE, (coins.get(SPARE) ?? 0) + percent)
  }
  return [...[...coins].map(([amount, percent]) => ({ kind: 'coins' as const, amount, percent })), ...odds]
}

/** roll: случайное целое от 0 до 99. */
export function pick(odds: ChestOdds[], roll: number): ChestOdds {
  let upTo = 0
  for (const one of odds) {
    upTo += one.percent
    if (roll < upTo) return one
  }
  throw new Error('Шансы в сумме меньше 100')
}
