export type Seat = 0 | 1
/** '6-4': большее число первым. */
export type TileId = string
export type End = 'left' | 'right'
/** Кость на столе: left и right — числа так, как она лежит в цепочке слева направо. */
export type Placed = { tile: TileId; left: number; right: number; seat: Seat }

export type Result = {
  reason: 'out' | 'blocked'
  /** null = ничья */
  winner: Seat | null
  pips: [number, number]
}

export type GameState = {
  chain: Placed[]
  hands: [TileId[], TileId[]]
  boneyard: TileId[]
  turn: Seat
  /** Кость, которой обязан быть первый ход. От неё же строится раскладка стола. */
  opening: TileId | null
  result: null | Result
}

export type Command = { type: 'play'; tile: TileId; end: End } | { type: 'draw' } | { type: 'pass' }

export type GameEvent =
  | { type: 'played'; seat: Seat; tile: TileId; end: End }
  | { type: 'drew'; seat: Seat; count: number; tiles: TileId[] }
  | { type: 'passed'; seat: Seat }

/** Событие глазами игрока: tiles приходит только тому, кто добирал. */
export type PublicEvent =
  | { type: 'played'; seat: Seat; tile: TileId; end: End }
  | { type: 'drew'; seat: Seat; count: number; tiles?: TileId[] }
  | { type: 'passed'; seat: Seat }

export type TableView = {
  you: Seat
  chain: Placed[]
  hand: TileId[]
  ends: null | { left: number; right: number }
  /** Первая кость партии. null, пока она не выложена: раньше это выдало бы чужую руку. */
  opening: TileId | null
  opponentCount: number
  boneyardCount: number
  turn: Seat
  legal: Command[]
}

export interface RuleSet {
  deal(shuffled: TileId[]): GameState
  legal(state: GameState, seat: Seat): Command[]
  apply(state: GameState, seat: Seat, cmd: Command): { state: GameState; events: GameEvent[] }
  viewFor(state: GameState, seat: Seat): TableView
}

export class IllegalMoveError extends Error {
  readonly code: 'ILLEGAL_MOVE' | 'NOT_YOUR_TURN'
  constructor(code: 'ILLEGAL_MOVE' | 'NOT_YOUR_TURN' = 'ILLEGAL_MOVE') {
    super(code)
    this.name = 'IllegalMoveError'
    this.code = code
  }
}

export const HAND_SIZE = 7

/** Полный набор в каноническом порядке: 0-0, 1-0, 1-1, 2-0 … 6-6. */
export const FULL_SET: readonly TileId[] = Array.from({ length: 7 }, (_, high) =>
  Array.from({ length: high + 1 }, (_, low) => `${high}-${low}`),
).flat()

export const other = (seat: Seat): Seat => (seat === 0 ? 1 : 0)

export function parseTile(tile: TileId): [number, number] {
  return [Number(tile[0]), Number(tile[2])]
}

export function pips(hand: readonly TileId[]): number {
  return hand.reduce((sum, tile) => {
    const [a, b] = parseTile(tile)
    return sum + a + b
  }, 0)
}

const isDouble = (tile: TileId) => tile[0] === tile[2]

const fits = (tile: TileId, end: number) => {
  const [a, b] = parseTile(tile)
  return a === end || b === end
}

export function endsOf(chain: readonly Placed[]): null | { left: number; right: number } {
  const first = chain[0]
  const last = chain.at(-1)
  return first && last ? { left: first.left, right: last.right } : null
}

/** Старше ли кость a, чем b, для первого хода: сначала дубли от 1-1, затем сумма, затем большее число. */
function openingRank(tile: TileId): number {
  const [a, b] = parseTile(tile)
  if (isDouble(tile) && a > 0) return 1000 + a
  return (a + b) * 10 + a
}

function findOpening(hands: [TileId[], TileId[]]): { seat: Seat; tile: TileId } {
  let best: { seat: Seat; tile: TileId } | null = null
  for (const seat of [0, 1] as const) {
    for (const tile of hands[seat]) {
      if (!best || openingRank(tile) > openingRank(best.tile)) best = { seat, tile }
    }
  }
  if (!best) throw new Error('Пустые руки')
  return best
}

function deal(shuffled: TileId[]): GameState {
  if (
    shuffled.length !== 28 ||
    new Set(shuffled).size !== 28 ||
    shuffled.some((t) => !FULL_SET.includes(t))
  ) {
    throw new Error('Нужен полный набор из 28 разных костей')
  }
  const hands: [TileId[], TileId[]] = [shuffled.slice(0, HAND_SIZE), shuffled.slice(HAND_SIZE, HAND_SIZE * 2)]
  const opening = findOpening(hands)
  return {
    chain: [],
    hands,
    boneyard: shuffled.slice(HAND_SIZE * 2),
    turn: opening.seat,
    opening: opening.tile,
    result: null,
  }
}

function legal(state: GameState, seat: Seat): Command[] {
  if (state.result || state.turn !== seat) return []
  const ends = endsOf(state.chain)
  if (!ends) return state.opening ? [{ type: 'play', tile: state.opening, end: 'right' }] : []
  const plays: Command[] = []
  for (const tile of state.hands[seat]) {
    if (fits(tile, ends.left)) plays.push({ type: 'play', tile, end: 'left' })
    if (fits(tile, ends.right)) plays.push({ type: 'play', tile, end: 'right' })
  }
  if (plays.length) return plays
  return [state.boneyard.length ? { type: 'draw' } : { type: 'pass' }]
}

function place(chain: Placed[], tile: TileId, end: End, seat: Seat): Placed[] {
  const [a, b] = parseTile(tile)
  const ends = endsOf(chain)
  if (!ends) return [{ tile, left: a, right: b, seat }]
  if (end === 'right') return [...chain, { tile, left: ends.right, right: a === ends.right ? b : a, seat }]
  return [{ tile, left: a === ends.left ? b : a, right: ends.left, seat }, ...chain]
}

function resultAfterPlay(state: Omit<GameState, 'result'>, seat: Seat): null | Result {
  const totals: [number, number] = [pips(state.hands[0]), pips(state.hands[1])]
  if (state.hands[seat].length === 0) return { reason: 'out', winner: seat, pips: totals }
  const ends = endsOf(state.chain)
  if (!ends) return null
  const unplayed = [...state.hands[0], ...state.hands[1], ...state.boneyard]
  if (unplayed.some((t) => fits(t, ends.left) || fits(t, ends.right))) return null
  const winner = totals[0] === totals[1] ? null : totals[0] < totals[1] ? 0 : 1
  return { reason: 'blocked', winner, pips: totals }
}

function apply(state: GameState, seat: Seat, cmd: Command): { state: GameState; events: GameEvent[] } {
  if (state.turn !== seat) throw new IllegalMoveError('NOT_YOUR_TURN')
  const allowed = legal(state, seat).some(
    (c) =>
      c.type === cmd.type &&
      (c.type !== 'play' || (cmd.type === 'play' && c.tile === cmd.tile && c.end === cmd.end)),
  )
  if (!allowed) throw new IllegalMoveError()

  if (cmd.type === 'pass') {
    return { state: { ...state, turn: other(seat) }, events: [{ type: 'passed', seat }] }
  }

  if (cmd.type === 'draw') {
    const ends = endsOf(state.chain)
    const found = state.boneyard.findIndex((t) => ends && (fits(t, ends.left) || fits(t, ends.right)))
    const count = found === -1 ? state.boneyard.length : found + 1
    const tiles = state.boneyard.slice(0, count)
    const hands: [TileId[], TileId[]] = [...state.hands]
    hands[seat] = [...hands[seat], ...tiles]
    return {
      state: { ...state, hands, boneyard: state.boneyard.slice(count) },
      events: [{ type: 'drew', seat, count, tiles }],
    }
  }

  const hands: [TileId[], TileId[]] = [...state.hands]
  hands[seat] = hands[seat].filter((t) => t !== cmd.tile)
  const next = { ...state, hands, chain: place(state.chain, cmd.tile, cmd.end, seat), turn: other(seat) }
  return {
    state: { ...next, result: resultAfterPlay(next, seat) },
    events: [{ type: 'played', seat, tile: cmd.tile, end: cmd.end }],
  }
}

function viewFor(state: GameState, seat: Seat): TableView {
  return {
    you: seat,
    chain: state.chain,
    hand: state.hands[seat],
    ends: endsOf(state.chain),
    opening: state.chain.length ? state.opening : null,
    opponentCount: state.hands[other(seat)].length,
    boneyardCount: state.boneyard.length,
    turn: state.turn,
    legal: legal(state, seat),
  }
}

/** Скрывает кости, взятые соперником. */
export function publicEvent(event: GameEvent, seat: Seat): PublicEvent {
  if (event.type !== 'drew' || event.seat === seat) return event
  return { type: 'drew', seat: event.seat, count: event.count }
}

/** Классическое домино с добором, один на один. */
export const classicDraw: RuleSet = { deal, legal, apply, viewFor }
