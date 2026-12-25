import {
  type Achievements,
  BONUS_STEPS,
  type Chests,
  type CoinsInfo,
  type DetailedStats,
  type DominoDetail,
  type ItemRef,
  type Leaderboard,
  type LeagueStatus,
  type Look,
  type MatchSummary,
  type NardyDetail,
  type Player,
  type PlusInfo,
  type Progress,
  type Quest,
  SEASON_COINS,
  type Season,
  type Shop,
  type ShopItem,
  type Stats,
  type WalletEntry,
} from '@domino/contracts'

/**
 * Образцы для скелетонов. Пока данные грузятся, экран рисует с ними свои же блоки, закрашенные серым,
 * поэтому размеры совпадают с настоящими. Сами значения игрок не видит, важны только длина и количество.
 */

const NOW = new Date().toISOString()
/** Дата словами: самая длинная подпись, на телефоне она переносится на вторую строку. */
const BEFORE = new Date(Date.now() - 5 * 24 * 3_600_000).toISOString()
const LATER = new Date(Date.now() + 5 * 3_600_000).toISOString()
const times = <T>(n: number, make: (i: number) => T) => Array.from({ length: n }, (_, i) => make(i))

const PLAYER: Player = { kind: 'human', nickname: 'Соперник', avatarId: 0, rating: 1500, plus: false }

export const MATCH_ROW: MatchSummary = {
  id: 'sample',
  game: 'domino',
  mode: 'ranked',
  opponent: PLAYER,
  stake: 250,
  outcome: 'win',
  reason: 'out',
  delta: 250,
  mars: false,
  finishedAt: BEFORE,
}

export const ENTRY: WalletEntry = {
  id: 'sample',
  kind: 'payout',
  amount: 500,
  balanceAfter: 1500,
  opponent: 'Соперник',
  game: 'domino',
  cancelled: false,
  payment: null,
  item: null,
  level: null,
  quest: null,
  achievement: null,
  season: null,
  createdAt: BEFORE,
}

const quest = (slot: number, questId: string, target: number): Quest => ({
  slot,
  questId,
  target,
  progress: 0,
  coins: 30,
  xp: 30,
  doneAt: null,
})
const set = (items: Quest[]) => ({
  items,
  allReward: { coins: 20, xp: 20 },
  canReplace: true,
  resetsAt: LATER,
})

export const PROGRESS: Progress = {
  level: 1,
  stars: 0,
  xp: 0,
  xpNext: 50,
  bonus: { available: true, step: 0, amounts: [...BONUS_STEPS] },
  daily: set([quest(1, 'any', 2), quest(2, 'd_win', 1), quest(3, 'h_nany', 1)]),
  weekly: set([
    quest(1, 'w_any', 10),
    quest(2, 'w_dwin', 3),
    quest(3, 'w_win', 5),
    quest(4, 'w_human', 5),
    quest(5, 'w_daily', 7),
  ]),
  relief: { available: false, takenToday: false },
  goal: null,
  pastTiers: 0,
}

const GROUPS: [string, string[]][] = [
  [
    'Партии',
    ['games', 'wins', 'days', 'opponents', 'rivals_won', 'rooms', 'rematch', 'bots', 'both', 'fair'],
  ],
  ['Домино', ['d_games', 'd_wins', 'd_dry', 'd_double', 'd_fish', 'd_doubles', 'd_pips', 'd_come']],
  ['Нарды', ['n_games', 'n_wins', 'n_mars', 'n_off', 'n_dice', 'n_wall', 'n_four', 'n_close', 'n_luckless']],
  ['Серии', ['streak', 'day_wins', 'week_days']],
  ['Мастерство', ['daily']],
  ['Коллекция', ['items']],
  ['Сезоны', ['s_steps']],
]
/** near: сколько начатых, они стоят в «Почти готово». */
export const achievements = (near: number): Achievements => ({
  series: GROUPS.flatMap(([group, ids], g) =>
    ids.map((id, i) => ({
      id,
      group,
      tier: 0,
      tiers: times(8, (n) => ({ target: n + 1, coins: 20, xp: 30 })),
      progress: g === 0 && i < near ? 1 : 0,
      next: 10,
      doneAt: null,
    })),
  ),
  hidden: { found: [], total: 12 },
})

const LEAGUE: LeagueStatus = { games: 5, rating: 1500, league: 'silver', place: 10 }
const SEASON_ITEMS: ItemRef[] = [
  { kind: 'dice', id: 'classic' },
  { kind: 'checkers', id: 'classic' },
  { kind: 'tile', id: 'classic' },
]
export const SEASON: Season = {
  id: 'winter1',
  number: 1,
  startsAt: NOW,
  endsAt: LATER,
  points: 0,
  step: 0,
  steps: times(30, (i) => {
    const item = (i + 1) % 10 ? undefined : SEASON_ITEMS[(i + 1) / 10 - 1]
    return item ? { n: i + 1, item } : { n: i + 1, coins: SEASON_COINS[Math.floor(i / 10)] ?? 40 }
  }),
  plusSteps: times(6, (i) => ({
    n: 5 * (i + 1),
    item: SEASON_ITEMS[i % 3] ?? { kind: 'tile', id: 'classic' },
    owned: false,
  })),
  myLeague: { domino: LEAGUE, nardy: LEAGUE },
}

export const leaderboard = (rows: number, games: number): Leaderboard => ({
  season: { id: 'winter1', number: 1 },
  leaders: times(rows, (i) => ({
    place: i + 1,
    nickname: 'Соперник',
    avatarId: 0,
    frame: 'none',
    level: 10,
    rating: 1600,
    league: 'gold',
    mine: false,
    plus: false,
  })),
  me: { ...LEAGUE, games },
})

export const NO_CHESTS: Chests = { count: 0, next: null }
export const CHESTS: Chests = {
  count: 1,
  next: {
    id: 'sample',
    level: 2,
    odds: [
      { kind: 'coins', amount: 40, percent: 40 },
      { kind: 'coins', amount: 80, percent: 25 },
      { kind: 'coins', amount: 150, percent: 10 },
      { kind: 'skin', rarity: 'common', percent: 15, left: 9, total: 9 },
      { kind: 'skin', rarity: 'rare', percent: 7, left: 6, total: 6 },
      { kind: 'skin', rarity: 'special', percent: 3, left: 3, total: 3 },
    ],
  },
}

const PACKS: CoinsInfo['packs'] = [
  { id: 'coins_8k', coins: 8_000, amount: 199, currency: 'USD' },
  { id: 'coins_22k', coins: 22_000, amount: 499, currency: 'USD' },
  { id: 'coins_48k', coins: 48_000, amount: 999, currency: 'USD' },
  { id: 'coins_105k', coins: 105_000, amount: 1999, currency: 'USD' },
  { id: 'coins_290k', coins: 290_000, amount: 4999, currency: 'USD' },
]

export const COINS: CoinsInfo = {
  available: true,
  blocked: false,
  packs: PACKS,
  monthLimit: 0,
  monthSpent: 0,
  limitedUntil: null,
  debt: 0,
  purchases: [],
}

export const PLUS: PlusInfo = {
  plans: [
    { id: 'year', amount: 2499, currency: 'USD' },
    { id: 'month', amount: 399, currency: 'USD' },
  ],
  subscription: { plan: 'year', status: 'active', periodEnd: LATER },
  quota: { left: 20, limit: 20, resetsAt: LATER },
  looks: { saved: 1, limit: 5 },
  track: { owned: 0, total: 6 },
}

export const STATS: Stats = {
  rating: 1500,
  games: 10,
  wins: 5,
  losses: 5,
  draws: 0,
  bestStreak: 2,
  mars: 0,
}

export const DETAILED: DetailedStats = {
  games: 10,
  wins: 5,
  ratingDelta: 10,
  averageMs: 300_000,
  rating: times(10, (i) => ({ at: new Date(Date.now() + i).toISOString(), rating: 1500 + (i % 3) * 10 })),
  losses: (['out', 'blocked', 'timeout'] as const).map((reason) => ({ reason, count: 2 })),
  weekdays: times(7, () => ({ games: 2, wins: 1 })),
  opponents: times(5, (i) => ({
    player: { ...PLAYER, nickname: `Соперник${i}` },
    games: 2,
    wins: 1,
    coins: 250,
  })),
}

// ---- магазин

/** Сколько предметов на каждой полке: столько же строк займёт и скелетон. */
const SHELVES: [ShopItem['kind'], Partial<ShopItem>, ids: string][] = [
  ['background', { price: 0, owned: true }, 'dusk cobalt'],
  ['background', { price: 4_000 }, 'felt asphalt walnut plum sea carpet jade amber living royal fire'],
  ['background', { price: 4_000, season: 'winter1' }, 'blizzard'],
  ['background', { level: 60 }, 'dawn forest harbor observatory legend'],
  ...(['tile', 'checkers', 'dice'] as const).flatMap(
    (kind): [ShopItem['kind'], Partial<ShopItem>, string][] => [
      [kind, { price: 0, owned: true }, 'classic'],
      [kind, { price: 4_000 }, 's1 s2 s3 s4 s5 jade amber living royal fire'],
      [kind, { price: 4_000, season: 'winter1' }, 's6 s7'],
      [kind, { level: { tile: 5, checkers: 15, dice: 70 }[kind] }, 'l1 l2 l3 l4 l5'],
      [kind, { step: 10, season: 'winter1' }, 'p1'],
      [kind, { step: 5, season: 'winter1', plus: true }, 'p2 p3'],
      [kind, { rarity: 'common' }, 'r1 r2 r3 r4 r5 r6'],
    ],
  ),
  ['frame', { price: 0, owned: true }, 'none'],
  ['frame', { level: 3 }, 'f1'],
  ['frame', { level: 20 }, 'f2'],
  ['frame', { level: 40 }, 'f3 f4 f5 f6 f7 f8 f9 f10 f11'],
  ['frame', {}, 'living royal fire'],
  ['title', { price: 0, owned: true }, 'none'],
  ['title', { level: 10 }, 'yard'],
]
export const SHOP: Shop = {
  items: SHELVES.flatMap(([kind, origin, ids]) =>
    ids.split(' ').map(
      (id): ShopItem => ({
        kind,
        id,
        price: null,
        level: null,
        season: null,
        step: null,
        rarity: null,
        plus: false,
        month: null,
        owned: false,
        ...origin,
      }),
    ),
  ),
  equipped: {
    background: 'dusk',
    tile: 'classic',
    checkers: 'classic',
    dice: 'classic',
    frame: 'none',
    title: 'none',
  },
  goal: null,
}

// ---- партия

const LOOK: Look = {
  tile: 'classic',
  checkers: 'classic',
  dice: 'classic',
  frame: 'none',
  title: 'none',
  level: 1,
}
const DETAIL = {
  you: 0 as const,
  players: [PLAYER, PLAYER] as [Player, Player],
  looks: [LOOK, LOOK] as [Look, Look],
  ratingBefore: 1500,
  ratingAfter: 1510,
  rated: true,
  unratedReason: null,
}
const HASH = '0'.repeat(64)
const PROOF = { hash: HASH, secret: HASH, seeds: [HASH.slice(32), HASH.slice(32)] as [string, string] }
const TILES = times(7, (a) => times(a + 1, (b) => `${b}-${a}`)).flat()

export const DOMINO: DominoDetail = {
  ...MATCH_ROW,
  ...DETAIL,
  game: 'domino',
  chain: [],
  opening: null,
  moves: times(13, (i) => ({ type: 'played', seat: i % 2 ? 1 : 0, tile: '3-5', end: 'left' })),
  hands: [[], TILES.slice(0, 3)],
  pips: [0, 12],
  deal: { ...PROOF, tiles: TILES },
}
const START = [15, ...times(23, () => 0)]
export const NARDY: NardyDetail = {
  ...MATCH_ROW,
  ...DETAIL,
  game: 'nardy',
  points: [START, START],
  off: [0, 0],
  moves: times(13, (i) => [
    {
      type: 'rolled' as const,
      seat: i % 2 ? (1 as const) : (0 as const),
      n: i,
      dice: [2, 1] as [number, number],
    },
    { type: 'moved' as const, seat: i % 2 ? (1 as const) : (0 as const), moves: [{ from: 0, die: 2 }] },
  ]).flat(),
  deal: { ...PROOF, rolls: times(25, (n) => ({ n, seat: n ? 0 : null, dice: [2, 1] })) },
}
