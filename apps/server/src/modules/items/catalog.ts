import {
  type Equipped,
  type Goal,
  ITEM_KINDS,
  type ItemKind,
  type ItemOrigin,
  type ItemRef,
  type Look,
  MAX_LEVEL,
  type Rarity,
} from '@domino/contracts'

export type CatalogItem = ItemRef & ItemOrigin

const item = (kind: ItemKind, id: string, origin: Partial<ItemOrigin> = {}): CatalogItem => ({
  ...{ kind, id, price: null, level: null, season: null, step: null, rarity: null },
  ...{ plus: false, month: null },
  ...origin,
})
const sold = (kind: ItemKind, prices: Record<string, number>, season: string | null = null) =>
  Object.entries(prices).map(([id, price]) => item(kind, id, { price, season }))
const earned = (kind: ItemKind, levels: Record<string, number>) =>
  Object.entries(levels).map(([id, level]) => item(kind, id, { level }))
const inChests = (kind: ItemKind, ids: Record<Rarity, string[]>) =>
  Object.entries(ids).flatMap(([rarity, list]) =>
    list.map((id) => item(kind, id, { rarity: rarity as Rarity })),
  )
const onTrack = (kind: ItemKind, id: string, season: string, step: number, plus = false) =>
  item(kind, id, { season, step, plus })

/** Дорогие комплекты: в каждом фон, кости, шашки и кубики по одной цене. */
const SET_KINDS = ['background', 'tile', 'checkers', 'dice'] as const
const SET_PRICES = { jade: 30_000, amber: 50_000, living: 80_000, royal: 150_000, fire: 250_000 }
/** За купленный целиком комплект рамка с тем же id. */
const FRAMED = ['living', 'royal', 'fire']

/** Все предметы. Id попадает в базу, поэтому менять и удалять его нельзя. Названия и вид знает клиент. */
export const CATALOG: CatalogItem[] = [
  ...sold('background', { dusk: 0, cobalt: 0, felt: 4_000, asphalt: 4_000 }),
  ...sold('background', { walnut: 7_000, plum: 7_000, sea: 20_000, carpet: 20_000, ...SET_PRICES }),
  ...earned('background', { dawn: 35, forest: 75, harbor: 115, observatory: 155, legend: 195 }),
  ...sold('tile', { classic: 0, cream: 4_000, mint: 4_000, birch: 7_000, marble: 12_000, night: 20_000 }),
  ...sold('tile', SET_PRICES),
  ...earned('tile', { sky: 5, wave: 45, mosaic: 85, lace: 125, constellation: 165 }),
  ...sold('checkers', { classic: 0, rings: 4_000, star: 4_000, petal: 7_000, sun: 12_000, crown: 20_000 }),
  ...sold('checkers', SET_PRICES),
  ...earned('checkers', { compass: 15, leaf: 55, anchor: 95, crystal: 135, phoenix: 175 }),
  ...sold('dice', { classic: 0, square: 4_000, diamond: 4_000, ring: 7_000, star: 12_000, gold: 20_000 }),
  ...sold('dice', SET_PRICES),
  ...earned('dice', { heart: 25, comet: 65, lotus: 105, aurora: 145, eclipse: 185 }),
  ...sold('frame', { none: 0 }),
  ...earned('frame', { bronze: 3, silver: 20, gold: 40, ruby: 60, emerald: 80, sapphire: 100 }),
  ...earned('frame', { amethyst: 120, diamond: 140, obsidian: 160, aurora: 180, legend: 200 }),
  ...FRAMED.map((id) => item('frame', id)),
  ...sold('title', { none: 0 }),
  ...earned('title', { yard: 10, expert: 30, master: 50, veteran: 70, strategist: 90, maestro: 110 }),
  ...earned('title', { grandmaster: 130, champion: 150, titan: 170, myth: 190 }),
  // Сезон 1. Новинки остаются в продаже и после него.
  ...sold('background', { blizzard: 30_000 }, 'winter1'),
  ...sold('tile', { gingerbread: 7_000, spruce: 20_000 }, 'winter1'),
  ...sold('checkers', { pine: 4_000, lantern: 12_000 }, 'winter1'),
  ...sold('dice', { bow: 7_000 }, 'winter1'),
  onTrack('dice', 'ice', 'winter1', 10),
  onTrack('checkers', 'snow', 'winter1', 20),
  onTrack('tile', 'frost', 'winter1', 30),
  onTrack('dice', 'tree', 'winter1', 5, true),
  onTrack('checkers', 'bell', 'winter1', 10, true),
  onTrack('tile', 'mandarin', 'winter1', 15, true),
  onTrack('dice', 'berry', 'winter1', 20, true),
  onTrack('checkers', 'wreath', 'winter1', 25, true),
  onTrack('tile', 'garland', 'winter1', 30, true),
  // Скины месяца по подписке.
  item('tile', 'jan', { month: '2027-01' }),
  ...inChests('tile', {
    common: ['peach', 'lilac', 'lemon'],
    rare: ['forest', 'cherry'],
    special: ['malachite'],
  }),
  ...inChests('checkers', {
    common: ['dots', 'wheel', 'square'],
    rare: ['clover', 'spiral'],
    special: ['cup'],
  }),
  ...inChests('dice', { common: ['plus', 'tri', 'six'], rare: ['moon', 'drop'], special: ['gem'] }),
]
const byKey = new Map(CATALOG.map((item) => [`${item.kind}:${item.id}`, item]))
export const findItem = (kind: string, id: string) => byKey.get(`${kind}:${id}`)

/** Рамка за комплект открывается четырьмя покупками. */
export const wholeSet = ({ kind, id }: ItemRef, has: ItemRef[]) =>
  kind === 'frame' &&
  FRAMED.includes(id) &&
  SET_KINDS.every((part) => has.some((b) => b.kind === part && b.id === id))

/** Первый предмет каждого вида: он есть у всех и выбран, пока игрок не выберет другой. */
export const DEFAULTS = Object.fromEntries(
  ITEM_KINDS.map((kind) => [kind, CATALOG.find((item) => item.kind === kind)?.id]),
) as Equipped

export const lookOf = ({ background: _own, ...look }: Equipped, level: number | null): Look => ({
  ...look,
  level: level && Math.min(level, MAX_LEVEL),
})
/** Предмет, на который игрок копит. Ушедший из продажи целью не остаётся. */
export function goalOf(row: { goalKind: ItemKind | null; goalItem: string | null } | undefined): Goal | null {
  const item = row?.goalKind && row.goalItem ? findItem(row.goalKind, row.goalItem) : undefined
  return item?.price ? { kind: item.kind, id: item.id, price: item.price } : null
}
/** Бот, а ещё партии и игроки, о которых скин не записан. */
export const PLAIN_LOOK = lookOf(DEFAULTS, null)
