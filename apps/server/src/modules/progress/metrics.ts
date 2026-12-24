import type { NoRewardReason } from '@domino/contracts'
import { parseTile } from '@domino/engine'
import type { Facts } from './facts.ts'

/** Партия игрока после начисления. */
export type Played = {
  day: string
  opponentId: string | null
  reason: NoRewardReason | null
  facts: Facts
}
type Count = (f: Facts) => number

/** Бот двигает задания и сверх своего предела опыта. */
export const isCounted = (reason: NoRewardReason | null) => reason === null || reason === 'bot_limit'

const when =
  (test: (f: Facts) => boolean): Count =>
  (f) =>
    Number(test(f))
export const won = (f: Facts) => f.outcome === 'win'
/** Победа за доской. Уход соперника не говорит о том, как она была сыграна. */
const clean = (f: Facts) => won(f) && f.natural
const inDomino = (f: Facts) => f.game === 'domino'
const inNardy = (f: Facts) => f.game === 'nardy'
export const human = (f: Facts) => f.mode !== 'bot'

/** Что одна партия добавляет к счёту. */
const COUNTS = {
  games: () => 1,
  wins: when(won),
  domino: when(inDomino),
  nardy: when(inNardy),
  dominoWins: when((f) => inDomino(f) && won(f)),
  nardyWins: when((f) => inNardy(f) && won(f)),
  tileDoubles: (f) => (inDomino(f) ? f.doubles : 0),
  diceDoubles: (f) => (inNardy(f) ? f.doubles : 0),
  off: (f) => f.off,
  fours: (f) => f.fours,
  pips: (f) => (clean(f) ? f.rivalPips : 0),
  dry: when((f) => inDomino(f) && clean(f) && f.drawn === 0),
  oneTile: when((f) => clean(f) && f.rivalTiles === 1),
  close: when((f) => inNardy(f) && clean(f) && f.rivalLeft <= 3),
  natural: when((f) => f.natural),
  room: when((f) => f.mode === 'room'),
  revenge: when((f) => won(f) && f.revenge),
  lastDouble: when((f) => {
    const [a, b] = f.last ? parseTile(f.last) : [0, 1]
    return a === b
  }),
  fish: when((f) => clean(f) && f.fish),
  comeback: when((f) => inDomino(f) && clean(f) && f.drawn >= 5),
  heavy: when((f) => clean(f) && f.rivalPips >= 40),
  mars: when((f) => f.mars),
  wall: when((f) => f.wall),
  luckless: when((f) => inNardy(f) && clean(f) && f.doubles < f.rivalDoubles),
  skin: when((f) => f.skin),
} satisfies Record<string, Count>

const only =
  (test: (f: Facts) => boolean, count: Count): Count =>
  (f) =>
    test(f) ? count(f) : 0

/** Метрики заданий, которые складываются по партиям: a_ любые партии, h_ только с людьми. */
const SUMS: Record<string, Count> = {
  a_any: COUNTS.games,
  a_w: COUNTS.wins,
  a_d: COUNTS.domino,
  a_n: COUNTS.nardy,
  a_dw: COUNTS.dominoWins,
  a_nw: COUNTS.nardyWins,
  a_dd: COUNTS.tileDoubles,
  a_nd: COUNTS.diceDoubles,
  a_off: COUNTS.off,
  a_four: COUNTS.fours,
  a_pips: COUNTS.pips,
  a_dry: COUNTS.dry,
  a_one: COUNTS.oneTile,
  a_cl: COUNTS.close,
  h_any: only(human, COUNTS.games),
  h_w: only(human, COUNTS.wins),
  h_d: only(human, COUNTS.domino),
  h_n: only(human, COUNTS.nardy),
  h_dw: only(human, COUNTS.dominoWins),
  h_nw: only(human, COUNTS.nardyWins),
}

/** Счётчики достижений. Партии с ботом идут только в bw и skin. */
export const COUNTERS: Record<string, Count> = {
  hg: only(human, COUNTS.games),
  hw: only(human, COUNTS.wins),
  room: only(human, COUNTS.room),
  rem: only(human, COUNTS.revenge),
  nat: only(human, COUNTS.natural),
  dg: only(human, COUNTS.domino),
  dw: only(human, COUNTS.dominoWins),
  dry: only(human, COUNTS.dry),
  ld: only(human, COUNTS.lastDouble),
  fish: only(human, COUNTS.fish),
  dd: only(human, COUNTS.tileDoubles),
  pips: only(human, COUNTS.pips),
  c5: only(human, COUNTS.comeback),
  one: only(human, COUNTS.oneTile),
  hv: only(human, COUNTS.heavy),
  ng: only(human, COUNTS.nardy),
  nw: only(human, COUNTS.nardyWins),
  mars: only(human, COUNTS.mars),
  off: only(human, COUNTS.off),
  nd: only(human, COUNTS.diceDoubles),
  wall: only(human, COUNTS.wall),
  four: only(human, COUNTS.fours),
  cl: only(human, COUNTS.close),
  few: only(human, COUNTS.luckless),
  bw: only((f) => !human(f), COUNTS.wins),
  skin: COUNTS.skin,
}
/** Счётчики, которые зависят не от одной партии: дни, соперники, серии, задания, бонус, предметы, сезоны. */
export const OTHER_COUNTERS = [
  ...['day', 'opp', 'oppw', 'both', 'st', 'mxw', 'wk5'],
  ...['dq', 'da', 'wq', 'wa', 'bon', 'it', 'sst', 'sfull'],
]

const distinct = (keys: (string | null)[]) => new Set(keys.filter((k) => k !== null)).size
/** Самая длинная серия: true продолжает, false обрывает, null не в счёт. */
function longest(results: (boolean | null)[]) {
  let best = 0
  let run = 0
  for (const ok of results) {
    if (ok !== null) run = ok ? run + 1 : 0
    best = Math.max(best, run)
  }
  return best
}
const daysWith = (played: Played[], test: (day: Played[]) => boolean) =>
  [...new Set(played.map((p) => p.day))].filter((day) => test(played.filter((p) => p.day === day))).length
const bothGames = (played: Played[]) => Number(distinct(played.map((p) => p.facts.game)) === 2)

/** Метрики заданий, для которых важен весь день или неделя. */
const SETS: Record<string, (counted: Played[], all: Played[], dailyDone: number) => number> = {
  a_both: bothGames,
  a_row: (_, all) =>
    longest(all.map((p) => (p.reason === 'own_exit' ? false : isCounted(p.reason) ? true : null))),
  h_opp: (counted) => distinct(counted.map((p) => p.opponentId)),
  h_run: (_, all) =>
    longest(
      all
        .filter((p) => human(p.facts))
        .map((p) => (!won(p.facts) ? false : isCounted(p.reason) ? true : null)),
    ),
  day: (counted) => daysWith(counted, () => true),
  bothd: (counted) => daysWith(counted, (day) => bothGames(day) === 1),
  dq: (_, __, dailyDone) => dailyDone,
}

export const isQuestMetric = (metric: string) => metric in SUMS || metric in SETS
/** Счёт задания по всем партиям дня или недели, от старых к новым. */
export function measure(metric: string, played: Played[], dailyDone = 0): number {
  const counted = played.filter((p) => isCounted(p.reason))
  const set = SETS[metric]
  if (set) return set(counted, played, dailyDone)
  return counted.reduce((sum, p) => sum + (SUMS[metric]?.(p.facts) ?? 0), 0)
}
