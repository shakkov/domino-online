import type { Game, MatchMode, Outcome, Seat } from '@domino/contracts'
import {
  CHECKERS,
  type GameEvent,
  type GameState,
  type NardyEvent,
  type NardyState,
  other,
  POINTS,
  parseTile,
  pips,
  startPoints,
} from '@domino/engine'

/** Что было в партии для одного игрока. По этим строкам считаются задания и достижения. */
export type Facts = {
  game: Game
  mode: MatchMode
  outcome: Outcome
  /** Партия доиграна по правилам, никто не ушёл. */
  natural: boolean
  /** Играл своим скином, а не бесплатным. */
  skin: boolean
  /** Реванш после поражения в прошлой партии. */
  revenge: boolean
  /** Сколько выложил дублей в домино или бросил в нардах. */
  doubles: number

  // домино
  /** Сколько костей добрал. */
  drawn: number
  /** Своя кость, которой закончилась партия. */
  last: string | null
  /** Закончилась рыбой. */
  fish: boolean
  rivalPips: number
  rivalTiles: number

  // нарды
  mars: boolean
  /** Сколько шашек выбросил. */
  off: number
  rivalDoubles: number
  /** Сколько дублей подряд бросил, самое большее. */
  doublesRow: number
  /** В скольких ходах выбросил четыре шашки. */
  fours: number
  /** Стояли шесть своих пунктов подряд. */
  wall: boolean
  /** Сколько шашек соперник не выбросил. */
  rivalLeft: number
}

type Side = { seat: Seat; skin: boolean; revenge: boolean }
type Finished = {
  game: Game
  mode: MatchMode
  reason: string | null
  winnerSeat: Seat | null
  state: GameState | NardyState | null
}

const WALL = 6
const isDouble = (tile: string) => {
  const [a, b] = parseTile(tile)
  return a === b
}
const hasWall = (points: number[]) =>
  points.some((_, from) => from + WALL <= POINTS && points.slice(from, from + WALL).every((c) => c > 0))

export function factsOf(match: Finished, events: (GameEvent | NardyEvent)[], side: Side): Facts {
  const { game, mode, reason, winnerSeat } = match
  const { seat, skin, revenge } = side
  const facts: Facts = {
    game,
    mode,
    outcome: winnerSeat === null ? 'draw' : winnerSeat === seat ? 'win' : 'loss',
    natural: reason === 'out' || reason === 'blocked',
    skin,
    revenge,
    doubles: 0,
    drawn: 0,
    last: null,
    fish: game === 'domino' && reason === 'blocked',
    rivalPips: 0,
    rivalTiles: 0,
    mars: false,
    off: 0,
    rivalDoubles: 0,
    doublesRow: 0,
    fours: 0,
    wall: false,
    rivalLeft: 0,
  }
  return game === 'domino'
    ? domino(facts, match.state as GameState | null, events as GameEvent[], seat)
    : nardy(facts, match.state as NardyState | null, events as NardyEvent[], seat)
}

function domino(facts: Facts, state: GameState | null, events: GameEvent[], seat: Seat): Facts {
  let last: { seat: Seat; tile: string } | null = null
  for (const e of events) {
    if (e.type === 'played') last = e
    if (e.seat !== seat) continue
    if (e.type === 'played' && isDouble(e.tile)) facts.doubles++
    if (e.type === 'drew') facts.drawn += e.count
  }
  if (facts.natural && last?.seat === seat) facts.last = last.tile
  const rival = state?.hands[other(seat)] ?? []
  facts.rivalPips = pips(rival)
  facts.rivalTiles = rival.length
  return facts
}

function nardy(facts: Facts, state: NardyState | null, events: NardyEvent[], seat: Seat): Facts {
  const points = startPoints()
  let row = 0
  for (const e of events) {
    if (e.type === 'rolled') {
      const double = e.dice[0] === e.dice[1]
      if (e.seat !== seat) facts.rivalDoubles += Number(double)
      else {
        row = double ? row + 1 : 0
        facts.doubles += Number(double)
        facts.doublesRow = Math.max(facts.doublesRow, row)
      }
    }
    if (e.type !== 'moved' || e.seat !== seat) continue
    let off = 0
    for (const { from, die } of e.moves) {
      const to = from + die
      points[from] = (points[from] ?? 0) - 1
      if (to < POINTS) points[to] = (points[to] ?? 0) + 1
      else off++
    }
    facts.off += off
    if (off === 4) facts.fours++
    facts.wall ||= hasWall(points)
  }
  facts.rivalLeft = CHECKERS - (state?.off[other(seat)] ?? 0)
  facts.mars = facts.natural && facts.outcome === 'win' && state?.result?.mars === true
  return facts
}
