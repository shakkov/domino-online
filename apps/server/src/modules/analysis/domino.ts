import type { DominoPlay } from '@domino/contracts'
import {
  type Command,
  classicDraw,
  FULL_SET,
  type GameEvent,
  type GameState,
  other,
  parseTile,
  type Seat,
} from '@domino/engine'
import { type Random, shuffle } from './random.ts'

/*
 * Кости здесь это номера в FULL_SET, а рука это биты с этими номерами: партию приходится доигрывать
 * тысячи раз. Что правила те же, что в engine, проверяет тест.
 */
const HIGH = FULL_SET.map((t) => parseTile(t)[0])
const LOW = FULL_SET.map((t) => parseTile(t)[1])
const WEIGHT = FULL_SET.map((_, i) => (HIGH[i] as number) + (LOW[i] as number))
/** Все кости с этим числом. */
const WITH = Array.from({ length: 7 }, (_, n) =>
  FULL_SET.reduce((bits, _, i) => (HIGH[i] === n || LOW[i] === n ? bits | (1 << i) : bits), 0),
)
const ALL = (1 << FULL_SET.length) - 1
const withNumber = (n: number) => WITH[n] as number
const indexOf = (tile: string) => FULL_SET.indexOf(tile)
const bitsOf = (tiles: string[]) => tiles.reduce((bits, t) => bits | (1 << indexOf(t)), 0)
const listOf = (bits: number) => FULL_SET.flatMap((_, i) => (bits & (1 << i) ? [i] : []))

export function countBits(bits: number) {
  let v = bits - ((bits >> 1) & 0x55555555)
  v = (v & 0x33333333) + ((v >> 2) & 0x33333333)
  return Math.imul((v + (v >> 4)) & 0x0f0f0f0f, 0x01010101) >> 24
}
function weightOf(bits: number) {
  let sum = 0
  for (let left = bits; left; left &= left - 1) sum += WEIGHT[31 - Math.clz32(left & -left)] as number
  return sum
}

/** Стол в расчёте: концы цепочки и руки по местам. */
export type Table = { left: number; right: number; hands: [number, number]; boneyard: number[]; turn: Seat }

/** Ход, которым играет бот: тяжёлые кости и дубли раньше, на концах свои числа. */
export function choose(hand: number, left: number, right: number): { tile: number; toLeft: boolean } | null {
  let tile = -1
  let toLeft = false
  let best = -1
  for (let rest = hand & (withNumber(left) | withNumber(right)); rest; rest &= rest - 1) {
    const i = 31 - Math.clz32(rest & -rest)
    const [a, b] = [HIGH[i] as number, LOW[i] as number]
    const own = hand & ~(1 << i)
    const base = a + b + (a === b ? 4 : 0)
    if (a === left || b === left) {
      const open = a === left ? b : a
      const score = base + countBits(own & (withNumber(open) | withNumber(right))) * 3
      if (score > best) [best, tile, toLeft] = [score, i, true]
    }
    if (a === right || b === right) {
      const open = a === right ? b : a
      const score = base + countBits(own & (withNumber(open) | withNumber(left))) * 3
      if (score > best) [best, tile, toLeft] = [score, i, false]
    }
  }
  return tile < 0 ? null : { tile, toLeft }
}

/** Доигрывает партию за обоих. Итог для места 0: 1 победа, 0.5 ничья, 0 поражение. */
export function playOut(table: Table): number {
  let { left, right, turn } = table
  const hands: [number, number] = [...table.hands]
  let drawn = 0
  let closed = 0
  for (const i of table.boneyard) closed |= 1 << i
  for (;;) {
    const open = withNumber(left) | withNumber(right)
    if (!((hands[0] | hands[1] | closed) & open)) {
      const diff = weightOf(hands[1]) - weightOf(hands[0])
      return diff > 0 ? 1 : diff < 0 ? 0 : 0.5
    }
    while (!(hands[turn] & open) && closed) {
      const bit = 1 << (table.boneyard[drawn++] as number)
      closed &= ~bit
      hands[turn] |= bit
    }
    const move = choose(hands[turn], left, right)
    if (move) {
      const { tile, toLeft } = move
      hands[turn] &= ~(1 << tile)
      if (!hands[turn]) return turn === 0 ? 1 : 0
      const sum = WEIGHT[tile] as number
      if (toLeft) left = sum - left
      else right = sum - right
    }
    turn = other(turn)
  }
}

/** Что игрок знал о руке соперника: откуда у того кости и какими они быть не могут. */
type Known =
  | { type: 'drew'; count: number; ends: number }
  | { type: 'played'; tile: number }
  | { type: 'passed'; ends: number }

/** Ход, который был у игрока, глазами самого игрока. */
export type Decision = {
  /** Номер события партии. */
  seq: number
  left: number
  right: number
  hand: number
  /** Кости, которых игрок не видел: они у соперника или в базаре. */
  unseen: number
  opponentCount: number
  /** Кости старше первой у соперника быть не могло. */
  above: number
  known: Known[]
  options: DominoPlay[]
  played: DominoPlay
}

/** Ходы игрока в законченной партии. Чужие кости сюда не попадают. */
export function decisionsOf(tiles: string[], events: GameEvent[], seat: Seat): Decision[] {
  let state: GameState = classicDraw.deal(tiles)
  const above = ALL & ~olderThan(state.opening as string)
  const known: Known[] = []
  const found: Decision[] = []
  events.forEach((event, seq) => {
    const { chain } = state
    const [left, right] = [chain[0]?.left ?? -1, chain.at(-1)?.right ?? -1]
    const ends = left < 0 ? 0 : withNumber(left) | withNumber(right)
    if (event.seat === seat && event.type === 'played') {
      const { hand, legal, opponentCount } = classicDraw.viewFor(state, seat)
      const mine = bitsOf(hand)
      const seen = mine | bitsOf(chain.map((p) => p.tile))
      found.push({
        ...{ seq, left, right, hand: mine, unseen: ALL & ~seen, opponentCount, above, known: [...known] },
        options: legal.flatMap((c) => (c.type === 'play' ? [{ tile: c.tile, end: c.end }] : [])),
        played: { tile: event.tile, end: event.end },
      })
    } else if (event.seat !== seat) {
      if (event.type === 'played') known.push({ type: 'played', tile: indexOf(event.tile) })
      else if (event.type === 'drew') known.push({ type: 'drew', count: event.count, ends })
      else known.push({ type: 'passed', ends })
    }
    state = classicDraw.apply(state, event.seat, commandOf(event)).state
  })
  return found
}

const commandOf = (event: GameEvent): Command =>
  event.type === 'played'
    ? { type: 'play', tile: event.tile, end: event.end }
    : { type: event.type === 'drew' ? 'draw' : 'pass' }

/** Кости, которые по правилу первого хода не старше этой. */
function olderThan(opening: string): number {
  const rank = (i: number) => {
    const [a, b] = [HIGH[i] as number, LOW[i] as number]
    return a === b && a > 0 ? 1000 + a : (a + b) * 10 + a
  }
  const limit = rank(indexOf(opening))
  return FULL_SET.reduce((bits, _, i) => (rank(i) <= limit ? bits | (1 << i) : bits), 0)
}

const TRIES = 40

/** Случайная рука соперника, возможная по всему, что игрок видел. */
export function guessHand(d: Decision, random: Random): number {
  for (let attempt = 0; attempt < TRIES; attempt++) {
    const hand = tryHand(d, random)
    if (hand !== null) return hand
  }
  return pick(d.unseen, d.opponentCount, random) as number
}

function tryHand({ known, above, unseen, opponentCount }: Decision, random: Random): number | null {
  // Кости с одной судьбой: сданы сразу или взяты одним добором. not: какими они быть не могут.
  const groups = [{ size: 7, not: above }]
  for (const [n, event] of known.entries()) {
    if (event.type === 'played') {
      const before = known[n - 1]
      // Последняя взятая кость подошла, и её сразу выложили: в группу она не входила.
      if (before?.type === 'drew') continue
      const bit = 1 << event.tile
      const from = groups.filter((g) => g.size > 0 && !(g.not & bit))
      let at = random() * from.reduce((sum, g) => sum + g.size, 0)
      const group = from.find((g) => {
        at -= g.size
        return at < 0
      })
      if (!group) return null
      group.size--
    } else {
      for (const g of groups) g.not |= event.ends
      if (event.type === 'drew') {
        const fitted = known[n + 1]?.type === 'played'
        groups.push({ size: event.count - (fitted ? 1 : 0), not: event.ends })
      }
    }
  }
  let hand = 0
  for (const g of groups.sort((a, b) => countBits(b.not) - countBits(a.not))) {
    const taken = pick(unseen & ~g.not & ~hand, g.size, random)
    if (taken === null) return null
    hand |= taken
  }
  return countBits(hand) === opponentCount ? hand : null
}

/** size случайных костей из набора. null: столько не набралось. */
function pick(bits: number, size: number, random: Random): number | null {
  if (!size) return 0
  const list = listOf(bits)
  if (list.length < size) return null
  shuffle(list, random)
  return list.slice(0, size).reduce((sum, i) => sum | (1 << i), 0)
}

export type Option = { play: DominoPlay; open: number; kept: number; hand: number }

/** Разные по сути ходы: при одинаковых концах сторона не важна. */
export function optionsOf(d: Decision): Option[] {
  const seen = new Map<string, Option>()
  for (const play of d.options) {
    const i = indexOf(play.tile)
    const [end, kept] = play.end === 'left' ? [d.left, d.right] : [d.right, d.left]
    const open = (WEIGHT[i] as number) - end
    const key = `${i}:${Math.min(open, kept)}:${Math.max(open, kept)}`
    const same = seen.get(key)
    const isPlayed = play.tile === d.played.tile && play.end === d.played.end
    if (!same || isPlayed) seen.set(key, { play, open, kept, hand: d.hand & ~(1 << i) })
  }
  return [...seen.values()]
}

/** Сколько своих костей подойдёт к концам после хода. */
export const followOf = (o: Option) => countBits(o.hand & (withNumber(o.open) | withNumber(o.kept)))
/** Сколько очков сброшено с руки. */
export const weightOfPlay = (o: Option) => WEIGHT[indexOf(o.play.tile)] as number

/**
 * Доигрывает партию после каждого варианта и копит победы и случаи, когда сопернику нечем ответить.
 * Соперник и базар в каждой попытке одни на все варианты.
 */
export function tryOut(
  d: Decision,
  options: Option[],
  samples: number,
  random: Random,
  totals: { wins: number; stuck: number }[],
) {
  for (let n = 0; n < samples; n++) {
    const theirs = guessHand(d, random)
    const boneyard = listOf(d.unseen & ~theirs)
    shuffle(boneyard, random)
    options.forEach((o, k) => {
      const total = totals[k] as { wins: number; stuck: number }
      if (!(theirs & (withNumber(o.open) | withNumber(o.kept)))) total.stuck++
      const table: Table = { left: o.open, right: o.kept, hands: [o.hand, theirs], boneyard, turn: 1 }
      total.wins += o.hand ? playOut(table) : 1
    })
  }
}
