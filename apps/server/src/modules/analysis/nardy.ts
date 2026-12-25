import {
  acrossPoint,
  CHECKERS,
  type Dice,
  HOME,
  longNardy,
  type NardyEvent,
  type NardyState,
  type NardyStep,
  other,
  POINTS,
  type Seat,
  turnEndings,
} from '@domino/engine'

type Ending = { moves: NardyStep[]; points: number[]; off: number }

/*
 * Оценка позиции: вес каждого признака игрока, который только что сходил, и его соперника. Подобраны по
 * 7700 партиям программы с собой. Порядок: осталось пройти, голова, дом, занятые пункты, из них до дома, лишние
 * шашки в стопках, шашки в первой половине пути, свободные ходы, запертость, стенки, удержанные стенками,
 * выброшено, последняя шашка.
 */
const MINE = [-20.5, 98.2, 56.8, 188, -214, -39.5, -64.7, 2.6, -3.7, 50, -36.6, 630.2, 209.8]
const THEIRS = [21.9, -51.6, -60.1, -150, 269, 85.2, 13.7, -21.4, 2.8, -40.1, 41, -724.4, -206.1]
const BASE = -327.8

const ACROSS = Array.from({ length: POINTS }, (_, p) => acrossPoint(p))
const at = (points: number[], p: number) => points[p] as number
const facing = (points: number[], p: number) => at(points, ACROSS[p] as number)

function side(own: number[], off: number, rival: number[], w: number[]): number {
  let [pips, home, points, outer, spare, far, free, locked, last] = [0, 0, 0, 0, 0, 0, 0, 0, POINTS]
  for (let p = POINTS - 1; p >= 0; p--) {
    const count = at(own, p)
    if (!count) continue
    last = p
    points++
    pips += count * (POINTS - p)
    if (p >= HOME) home += count
    else if (p > 0) {
      outer++
      spare += Math.max(0, count - 2)
    }
    if (p < POINTS / 2) far += count
    let blocked = 0
    for (let q = p + 1; q <= p + 6 && q < POINTS; q++) {
      if (facing(rival, q)) blocked++
      else free++
    }
    locked += count * blocked * blocked
  }
  let [run, behind, walls, held] = [0, 0, 0, 0]
  for (let q = 0; q < POINTS; q++) {
    run = facing(own, q) ? run + 1 : 0
    if (run > 1 && behind) {
      walls += run
      held += (run * behind) / CHECKERS
    }
    behind += at(rival, q)
  }
  const signs = [pips, at(own, 0), home, points, outer, spare, far, free, locked, walls, held, off, last]
  return signs.reduce((sum, sign, i) => sum + sign * (w[i] as number), 0)
}

/** Шанс победы того, кто только что сходил. */
function value(own: number[], off: number, rival: number[], rivalOff: number): number {
  if (off === CHECKERS) return 1
  const sum = BASE + side(own, off, rival, MINE) + side(rival, rivalOff, own, THEIRS)
  return 1 / (1 + Math.exp(-sum / 1000))
}

const ROLLS: { dice: Dice; share: number }[] = [1, 2, 3, 4, 5, 6].flatMap((a) =>
  [1, 2, 3, 4, 5, 6]
    .filter((b) => b >= a)
    .map((b) => ({ dice: [a, b] as Dice, share: a === b ? 1 / 36 : 1 / 18 })),
)

export type Reviewed = Ending & {
  chance: number
  /** Доля бросков, после которых сопернику нечем ходить. */
  stuck: number
}

/** Смотрит на ход вперёд: на каждый из 21 броска соперник отвечает лучшим для себя ходом. */
function lookAhead(state: NardyState, ending: Ending, pause: () => void): Reviewed {
  const seat = state.turn
  const rival = other(seat)
  if (ending.off === CHECKERS) return { ...ending, chance: 1, stuck: 0 }
  const pair = <T>(own: T, theirs: T): [T, T] => (seat === 0 ? [own, theirs] : [theirs, own])
  const after: NardyState = {
    ...state,
    points: pair(ending.points, state.points[rival]),
    off: pair(ending.off, state.off[rival]),
    firstTurn: pair(false, state.firstTurn[rival]),
    turn: rival,
  }
  let chance = 0
  let stuck = 0
  for (const { dice, share } of ROLLS) {
    pause()
    const replies = turnEndings({ ...after, dice })
    if (!replies.length) stuck += share
    let best = replies.length ? 0 : value(after.points[rival], after.off[rival], ending.points, ending.off)
    for (const r of replies) best = Math.max(best, value(r.points, r.off, ending.points, ending.off))
    chance += share * (1 - best)
  }
  return { ...ending, chance, stuck }
}

/** Сколько лучших на первый взгляд ходов считать подробно. */
const CANDIDATES = 4

/** Сравнивает ход с остальными. Первым идёт сильнейший. */
export function compare(state: NardyState, played: number[] | null, pause: () => void): Reviewed[] {
  const rival = other(state.turn)
  const isPlayed = (e: Ending) => played !== null && e.points.every((c, p) => c === played[p])
  const all = turnEndings(state)
    .map((e) => ({ e, v: value(e.points, e.off, state.points[rival], state.off[rival]) }))
    .sort((a, b) => b.v - a.v)
    .map(({ e }) => e)
  return all
    .filter((e, i) => i < CANDIDATES || isPlayed(e))
    .map((e) => lookAhead(state, e, pause))
    .sort((a, b) => b.chance - a.chance)
}

export type Decision = { seq: number; state: NardyState; played: NardyStep[]; after: number[] }

/** Ходы игрока в законченной партии. Доска и кубики в нардах открыты обоим. */
export function decisionsOf(events: NardyEvent[], seat: Seat): Decision[] {
  const opening = events.flatMap((e) => (e.type === 'opened' ? [e.dice] : []))
  const first = events.find((e) => e.type === 'rolled')
  if (!first) return []
  let state = longNardy.start(opening, first.dice).state
  const found: Decision[] = []
  events.slice(opening.length + 1).forEach((event, i) => {
    if (event.type === 'rolled') state = longNardy.roll(state, event.dice).state
    else if (event.type === 'passed') state = longNardy.apply(state, event.seat, { type: 'pass' }).state
    else if (event.type === 'moved') {
      const next = longNardy.apply(state, event.seat, { type: 'move', moves: event.moves }).state
      if (event.seat === seat)
        found.push({ seq: opening.length + 1 + i, state, played: event.moves, after: next.points[seat] })
      state = next
    }
  })
  return found
}

/** Самая длинная стенка на пути соперника. */
export function wallOf(points: number[]): number {
  let run = 0
  let best = 0
  for (let q = 0; q < POINTS; q++) {
    run = facing(points, q) ? run + 1 : 0
    best = Math.max(best, run)
  }
  return best
}
