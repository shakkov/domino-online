import { IllegalMoveError, other, type Seat } from '../domino/index.ts'

export type Dice = [number, number]
/** Перемещение одной шашки: пункт своего пути (0 — голова, 18–23 — дом) и кубик. */
export type NardyStep = { from: number; die: number }

export type NardyResult = {
  reason: 'out' | 'blocked'
  /** null = ничья */
  winner: Seat | null
  /** Соперник не выбросил ни одной шашки. На монеты и рейтинг не влияет. */
  mars: boolean
}

export type NardyState = {
  /** По 24 числа: сколько шашек на каждом пункте, у каждого по своему пути. */
  points: [number[], number[]]
  off: [number, number]
  turn: Seat
  dice: Dice
  /** Номер текущего броска в партии. */
  rollNo: number
  /** Игрок ещё не ходил. */
  firstTurn: [boolean, boolean]
  result: null | NardyResult
}

export type NardyCommand = { type: 'move'; moves: NardyStep[] } | { type: 'pass' }

export type NardyEvent =
  /** Розыгрыш первого хода: кубики мест 0 и 1. seat — кто начинает, при равных кубиках он ничего не значит. */
  | { type: 'opened'; seat: Seat; n: number; dice: Dice }
  | { type: 'rolled'; seat: Seat; n: number; dice: Dice }
  | { type: 'moved'; seat: Seat; moves: NardyStep[] }
  | { type: 'passed'; seat: Seat }

/** В нардах всё открыто: скрыты только секрет и будущие броски, а их здесь нет. */
export type NardyTable = {
  you: Seat
  points: [number[], number[]]
  off: [number, number]
  turn: Seat
  dice: Dice
  rollNo: number
  firstTurn: [boolean, boolean]
  /** false: ходить нечем, сервер пропустит ход сам. */
  canMove: boolean
}

export const CHECKERS = 15
export const POINTS = 24
export const HOME = 18
const FENCE = 6

/** Пункт p одного игрока — это пункт acrossPoint(p) другого. */
export const acrossPoint = (p: number) => (p + 12) % POINTS

export const startPoints = (): number[] => [CHECKERS, ...Array<number>(POINTS - 1).fill(0)]

/** Кубики хода: дубль играется четыре раза. */
export const diceToPlay = ([a, b]: Dice): number[] => (a === b ? [a, a, a, a] : [a, b])

type Position = { mine: number[]; off: number; head: number }

/**
 * Запрещённый забор: шесть моих пунктов подряд на пути соперника, который не прошла ни одна его шашка.
 * Через конец и начало своего пути соперник не ходит, поэтому там шесть подряд забором не считаются.
 */
function hasBannedFence(mine: number[], theirs: number[], theirOff: number): boolean {
  if (theirOff > 0) return false
  let farthest = POINTS - 1
  while (farthest >= 0 && !theirs[farthest]) farthest--
  let run = 0
  for (let q = 0; q < POINTS; q++) {
    run = mine[acrossPoint(q)] ? run + 1 : 0
    if (run >= FENCE && farthest < q) return true
  }
  return false
}

/** Разбор одного хода: какими перемещениями его можно законно закончить. */
class Turn {
  private readonly theirs: number[]
  private readonly theirOff: number
  private readonly dice: Dice
  private readonly headLimit: number
  private readonly known = new Map<string, number>()
  readonly start: Position

  constructor(state: NardyState, seat: Seat, dice: Dice = state.dice) {
    this.theirs = state.points[other(seat)]
    this.theirOff = state.off[other(seat)]
    this.dice = dice
    // Дубли 3-3, 4-4 и 6-6 одной шашкой не сыграть: дорогу закрывает голова соперника.
    const double = dice[0] === dice[1] && [3, 4, 6].includes(dice[0])
    this.headLimit = state.firstTurn[seat] && double ? 2 : 1
    this.start = { mine: state.points[seat], off: state.off[seat], head: 0 }
  }

  /** Позиция после перемещения или null, если оно не по правилам. */
  move(at: Position, { from, die }: NardyStep): Position | null {
    const { mine } = at
    if (!mine[from] || (from === 0 && at.head >= this.headLimit)) return null
    const to = from + die
    const next = [...mine]
    next[from] = (next[from] ?? 0) - 1
    const head = at.head + (from === 0 ? 1 : 0)
    if (to < POINTS) {
      if (this.theirs[acrossPoint(to)]) return null
      next[to] = (next[to] ?? 0) + 1
      // Новый забор появляется, только если занят пустой пункт.
      if (!mine[to] && hasBannedFence(next, this.theirs, this.theirOff)) return null
      return { mine: next, off: at.off, head }
    }
    if (mine.some((count, p) => count > 0 && p < HOME)) return null
    if (to > POINTS && mine.some((count, p) => count > 0 && p < from)) return null
    return { mine: next, off: at.off + 1, head }
  }

  /** Правило, которое запрещает перемещение, если его не видно с доски: голова или глухой забор. */
  refusal(at: Position, step: NardyStep): 'head' | 'fence' | null {
    if (!at.mine[step.from]) return null
    if (step.from === 0 && at.head >= this.headLimit) return 'head'
    const to = step.from + step.die
    const free = to < POINTS && !this.theirs[acrossPoint(to)]
    return free && !this.move(at, step) ? 'fence' : null
  }

  private options(at: Position, dice: number[]): { step: NardyStep; next: Position; rest: number[] }[] {
    return [...new Set(dice)].flatMap((die) => {
      const rest = [...dice]
      rest.splice(rest.indexOf(die), 1)
      return at.mine.flatMap((_, from) => {
        const next = this.move(at, { from, die })
        return next ? [{ step: { from, die }, next, rest }] : []
      })
    })
  }

  /** Сколько кубиков ещё можно сыграть. После последней шашки остаток сгорает и считается сыгранным. */
  private playable(at: Position, dice: number[]): number {
    if (!dice.length || at.off === CHECKERS) return dice.length
    const key = `${at.mine}|${at.head}|${dice}`
    const seen = this.known.get(key)
    if (seen !== undefined) return seen
    let best = 0
    for (const { next, rest } of this.options(at, dice)) {
      best = Math.max(best, 1 + this.playable(next, rest))
      if (best === dice.length) break
    }
    this.known.set(key, best)
    return best
  }

  /** Перемещения, с которых ход ещё можно закончить по правилам. */
  steps(at: Position, dice: number[]) {
    if (!dice.length || at.off === CHECKERS) return []
    const total = this.playable(at, dice)
    if (!total) return []
    const good = this.options(at, dice).filter((o) => 1 + this.playable(o.next, o.rest) === total)
    // Из двух разных кубиков играется только один: обязателен больший, если им есть ход.
    const [a, b] = dice
    if (total === 1 && dice.length === 2 && a !== b) {
      const high = good.filter((o) => o.step.die === Math.max(...dice))
      if (high.length) return high
    }
    return good
  }

  /** Проигрывает начало хода. null: перемещения не по правилам. */
  replay(moves: readonly NardyStep[]) {
    let at = this.start
    let dice = diceToPlay(this.dice)
    for (const move of moves) {
      const found = this.steps(at, dice).find((o) => o.step.from === move.from && o.step.die === move.die)
      if (!found) return null
      at = found.next
      dice = found.rest
    }
    return { at, steps: this.steps(at, dice), dice }
  }

  /** Все разные позиции, которыми может закончиться ход. */
  endings(): { moves: NardyStep[]; at: Position }[] {
    const found = new Map<string, { moves: NardyStep[]; at: Position }>()
    const visited = new Set<string>()
    const walk = (at: Position, dice: number[], moves: NardyStep[]) => {
      const key = `${at.mine}|${at.head}|${dice}`
      if (visited.has(key)) return
      visited.add(key)
      const steps = this.steps(at, dice)
      if (!steps.length && moves.length) found.set(String(at.mine), { moves, at })
      for (const o of steps) walk(o.next, o.rest, [...moves, o.step])
    }
    walk(this.start, diceToPlay(this.dice), [])
    return [...found.values()]
  }
}

/**
 * Какими перемещениями можно продолжить набранную часть хода. Пустой список: ход закончен
 * или, если перемещений ещё не было, ходить нечем.
 */
export function nextSteps(state: NardyState | NardyTable, moves: readonly NardyStep[]): NardyStep[] {
  const turn = new Turn({ result: null, ...state }, state.turn).replay(moves)
  if (!turn) throw new IllegalMoveError()
  return turn.steps.map((o) => o.step)
}

/** Доска ходящего игрока после набранной части хода и оставшиеся кубики. */
export function previewMoves(state: NardyState | NardyTable, moves: readonly NardyStep[]) {
  const turn = new Turn({ result: null, ...state }, state.turn).replay(moves)
  if (!turn) throw new IllegalMoveError()
  return { points: turn.at.mine, off: turn.at.off, dice: turn.dice }
}

/** Для подсказки на доске: каким правилом запрещено перемещение. null: можно или причина видна сама. */
export function refusalOf(state: NardyState | NardyTable, moves: readonly NardyStep[], step: NardyStep) {
  const turn = new Turn({ result: null, ...state }, state.turn)
  const at = turn.replay(moves)?.at
  return at ? turn.refusal(at, step) : null
}

/** Все разные исходы текущего хода: последовательность перемещений и доска после неё. */
export const turnEndings = (state: NardyState | NardyTable) =>
  new Turn({ result: null, ...state }, state.turn)
    .endings()
    .map(({ moves, at }) => ({ moves, points: at.mine, off: at.off }))

/** Есть ли у игрока ход хотя бы при одном числе на кубике. Нужна, чтобы партия не зависла на вечных пропусках. */
function canEverMove(state: NardyState, seat: Seat): boolean {
  return [1, 2, 3, 4, 5, 6].some((die) => {
    // Числа не дубль: снять с головы две шашки сразу эта проверка не должна.
    const turn = new Turn(state, seat, [die, die === 1 ? 2 : 1])
    return state.points[seat].some((_, from) => turn.move(turn.start, { from, die }) !== null)
  })
}

/** Начальная позиция. opening — розыгрыш первого хода, first — первый бросок начинающего. */
function start(opening: Dice[], first: Dice): { state: NardyState; events: NardyEvent[] } {
  const last = opening.at(-1)
  if (!last || last[0] === last[1] || opening.slice(0, -1).some(([a, b]) => a !== b)) {
    throw new Error('Розыгрыш первого хода заканчивается первой же парой разных кубиков')
  }
  const starts = ([a, b]: Dice): Seat => (b > a ? 1 : 0)
  const turn = starts(last)
  const n = opening.length
  return {
    state: {
      points: [startPoints(), startPoints()],
      off: [0, 0],
      turn,
      dice: first,
      rollNo: n,
      firstTurn: [true, true],
      result: null,
    },
    events: [
      ...opening.map((dice, i): NardyEvent => ({ type: 'opened', seat: starts(dice), n: i, dice })),
      { type: 'rolled', seat: turn, n, dice: first },
    ],
  }
}

/** Ход передаётся сопернику, но кубики остаются прежними: новый бросок добавляет roll. */
function apply(
  state: NardyState,
  seat: Seat,
  cmd: NardyCommand,
): { state: NardyState; events: NardyEvent[] } {
  if (state.result) throw new IllegalMoveError()
  if (state.turn !== seat) throw new IllegalMoveError('NOT_YOUR_TURN')
  const turn = new Turn(state, seat).replay(cmd.type === 'move' ? cmd.moves : [])
  if (
    !turn ||
    turn.steps.length ||
    (cmd.type === 'move') !== turn.at.mine.some((c, p) => c !== state.points[seat][p])
  )
    throw new IllegalMoveError()

  const firstTurn: [boolean, boolean] = [...state.firstTurn]
  firstTurn[seat] = false
  if (cmd.type === 'pass') {
    return { state: { ...state, firstTurn, turn: other(seat) }, events: [{ type: 'passed', seat }] }
  }

  const points: [number[], number[]] = [...state.points]
  points[seat] = turn.at.mine
  const off: [number, number] = [...state.off]
  off[seat] = turn.at.off
  const next: NardyState = { ...state, points, off, firstTurn, turn: other(seat) }
  if (off[seat] === CHECKERS) {
    next.result = { reason: 'out', winner: seat, mars: off[other(seat)] === 0 }
  } else if (!canEverMove(next, 0) && !canEverMove(next, 1)) {
    next.result = { reason: 'blocked', winner: null, mars: false }
  }
  const moves = cmd.moves.map(({ from, die }) => ({ from, die }))
  return { state: next, events: [{ type: 'moved', seat, moves }] }
}

/** Бросок для нового хода. */
function roll(state: NardyState, dice: Dice): { state: NardyState; events: NardyEvent[] } {
  const n = state.rollNo + 1
  return { state: { ...state, dice, rollNo: n }, events: [{ type: 'rolled', seat: state.turn, n, dice }] }
}

function viewFor(state: NardyState, seat: Seat): NardyTable {
  const { points, off, turn, dice, rollNo, firstTurn } = state
  const canMove = !state.result && nextSteps(state, []).length > 0
  return { you: seat, points, off, turn, dice, rollNo, firstTurn, canMove }
}

const isCount = (n: unknown): n is number => Number.isInteger(n) && (n as number) >= 0

/** Идущая партия из базы пригодна для игры: у каждого 15 шашек, на пункте шашки одного игрока. */
function isSound(state: NardyState): boolean {
  try {
    const { points, off, dice, turn, rollNo, firstTurn, result } = state
    return (
      result === null &&
      (turn === 0 || turn === 1) &&
      isCount(rollNo) &&
      rollNo > 0 &&
      dice.length === 2 &&
      dice.every((d) => isCount(d) && d >= 1 && d <= 6) &&
      firstTurn.length === 2 &&
      firstTurn.every((f) => typeof f === 'boolean') &&
      points.length === 2 &&
      ([0, 1] as const).every(
        (seat) =>
          points[seat].length === POINTS &&
          points[seat].every(isCount) &&
          isCount(off[seat]) &&
          points[seat].reduce((sum, c) => sum + c, off[seat]) === CHECKERS,
      ) &&
      points[0].every((count, p) => !count || !points[1][acrossPoint(p)])
    )
  } catch {
    return false
  }
}

/** Длинные нарды, один на один. */
export const longNardy = { start, apply, roll, viewFor, isSound }
