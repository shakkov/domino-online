import * as fc from 'fast-check'
import { describe, expect, it } from 'vitest'
import {
  acrossPoint,
  type Dice,
  IllegalMoveError,
  type NardyState,
  type NardyStep,
  nextSteps,
  longNardy as rules,
  type Seat,
  turnEndings,
} from '../src/index.ts'

/** Доска из пар «пункт: шашки». Остаток до 15 считается выброшенным. */
const board = (at: Record<number, number>) => Array.from({ length: 24 }, (_, p) => at[p] ?? 0)
const off = (points: number[]) => 15 - points.reduce((a, b) => a + b, 0)
function state(
  mine: Record<number, number>,
  theirs: Record<number, number>,
  dice: Dice,
  over = {},
): NardyState {
  const points: [number[], number[]] = [board(mine), board(theirs)]
  return {
    points,
    off: [off(points[0]), off(points[1])],
    turn: 0,
    dice,
    rollNo: 5,
    firstTurn: [false, false],
    result: null,
    ...over,
  }
}
const steps = (...list: [number, number][]): NardyStep[] => list.map(([from, die]) => ({ from, die }))
const move = (s: NardyState, ...list: [number, number][]) =>
  rules.apply(s, s.turn, { type: 'move', moves: steps(...list) })
const code = (fn: () => unknown) => {
  try {
    fn()
  } catch (e) {
    return e instanceof IllegalMoveError ? e.code : String(e)
  }
  return 'ok'
}
/** Занятые пункты каждого исхода хода: «6:2» — две шашки на шестом. */
const outcomes = (s: NardyState) =>
  turnEndings(s)
    .map((e) => e.points.flatMap((c, p) => (p > 0 && c > 0 ? [`${p}:${c}`] : [])).join(' '))
    .sort()
const opening = (dice: Dice) => rules.start([[6, 1]], dice).state

describe('начало', () => {
  it('начинает тот, у кого больше, равные кубики перебрасываются', () => {
    const { state: s, events } = rules.start(
      [
        [2, 2],
        [3, 5],
      ],
      [6, 1],
    )
    expect(s).toMatchObject({ turn: 1, dice: [6, 1], rollNo: 2, firstTurn: [true, true], off: [0, 0] })
    expect(events.map((e) => [e.type, e.seat, 'n' in e && e.n])).toEqual([
      ['opened', 0, 0],
      ['opened', 1, 1],
      ['rolled', 1, 2],
    ])
    expect(() => rules.start([[2, 2]], [1, 1])).toThrow()
    expect(() =>
      rules.start(
        [
          [2, 1],
          [3, 1],
        ],
        [1, 1],
      ),
    ).toThrow()
  })
  it('первый ход дублями', () => {
    expect(outcomes(opening([6, 6]))).toEqual(['6:2'])
    expect(turnEndings(opening([6, 6]))[0]?.moves).toHaveLength(2)
    expect(outcomes(opening([4, 4]))).toEqual(['8:2'])
    expect(turnEndings(opening([4, 4]))[0]?.moves).toHaveLength(4)
    expect(outcomes(opening([3, 3]))).toEqual(['3:1 9:1', '6:2'])
    expect(outcomes(opening([5, 5]))).toEqual(['20:1'])
  })
  it('вторая шашка с головы: у обоих в первый ход, дальше никогда', () => {
    const second = rules.roll(move(opening([2, 1]), [0, 2], [2, 1]).state, [6, 6]).state
    expect(second.turn).toBe(1)
    expect(outcomes(second)).toEqual(['6:2'])
    const later = state({ 0: 14, 3: 1 }, { 0: 14, 3: 1 }, [4, 4])
    for (const e of turnEndings(later)) expect(e.points[0]).toBeGreaterThanOrEqual(13)
    expect(code(() => move(opening([2, 1]), [0, 2], [0, 1]))).toBe('ILLEGAL_MOVE')
  })
})

describe('ход', () => {
  it('на пункт соперника вставать нельзя, в том числе промежуточно', () => {
    // Пункты 3 и 5 соперника — это 15 и 17 на моём пути, а 20 свободен.
    const s = state({ 12: 15 }, { 3: 8, 5: 7 }, [5, 3])
    expect(nextSteps(s, [])).toEqual([])
    expect(code(() => move(s, [12, 5], [17, 3]))).toBe('ILLEGAL_MOVE')
    expect(rules.viewFor(s, 0).canMove).toBe(false)
    const passed = rules.apply(s, 0, { type: 'pass' })
    expect(passed.events).toEqual([{ type: 'passed', seat: 0 }])
    expect(passed.state.turn).toBe(1)
  })
  it('пропустить ход, когда ходить есть чем, нельзя', () => {
    expect(code(() => rules.apply(opening([2, 1]), 0, { type: 'pass' }))).toBe('ILLEGAL_MOVE')
    expect(code(() => rules.apply(opening([2, 1]), 1, { type: 'pass' }))).toBe('NOT_YOUR_TURN')
    expect(code(() => rules.apply(opening([2, 1]), 0, { type: 'move', moves: [] }))).toBe('ILLEGAL_MOVE')
  })
  it('неполный ход и ход чужими кубиками отклоняются', () => {
    const s = opening([6, 1])
    expect(code(() => move(s, [0, 6]))).toBe('ILLEGAL_MOVE')
    expect(code(() => move(s, [0, 5], [5, 1]))).toBe('ILLEGAL_MOVE')
    expect(code(() => move(s, [0, 6], [6, 1], [7, 1]))).toBe('ILLEGAL_MOVE')
    expect(code(() => move(s, [0, 6], [6, 1]))).toBe('ok')
  })
  it('если играется только один кубик, обязателен больший', () => {
    // Одна подвижная шашка на 10. Свободны 12 (кубик 2) и 15 (кубик 5), а 17 занят.
    const s = state({ 10: 1, 23: 14 }, { 5: 15 }, [5, 2])
    expect(nextSteps(s, [])).toEqual(steps([10, 5]))
    expect(code(() => move(s, [10, 2]))).toBe('ILLEGAL_MOVE')
    expect(code(() => move(s, [10, 5]))).toBe('ok')
  })
  it('если больший сыграть нельзя, играется меньший', () => {
    const s = state({ 10: 1, 23: 14 }, { 3: 8, 5: 7 }, [5, 2])
    expect(nextSteps(s, [])).toEqual(steps([10, 2]))
    expect(code(() => move(s, [10, 2]))).toBe('ok')
  })
  it('начать с кубика, после которого второй пропадёт, нельзя', () => {
    // 15 занят, поэтому на 17 шашка с 10 попадает только через 12.
    const s = state({ 10: 1, 23: 14 }, { 3: 15 }, [2, 5])
    expect(nextSteps(s, [])).toEqual(steps([10, 2]))
    expect(nextSteps(s, steps([10, 2]))).toEqual(steps([12, 5]))
    expect(nextSteps(s, steps([10, 2], [12, 5]))).toEqual([])
    expect(() => nextSteps(s, steps([10, 5]))).toThrow(IllegalMoveError)
  })
})

describe('забор', () => {
  it('шестая шашка не может замкнуть забор, который соперник не прошёл', () => {
    // Мои 1–6 — это 13–18 соперника. Все его шашки до забора.
    const s = state({ 0: 10, 2: 1, 3: 1, 4: 1, 5: 1, 6: 1 }, { 0: 15 }, [1, 2])
    expect(code(() => move(s, [0, 1], [0, 2]))).toBe('ILLEGAL_MOVE')
    // Второе перемещение забор разбирает, но и «на ходу» он запрещён.
    expect(code(() => move(s, [0, 1], [2, 2]))).toBe('ILLEGAL_MOVE')
  })
  it('когда шашка соперника впереди забора или выброшена, забор законен', () => {
    const mine = { 0: 10, 2: 1, 3: 1, 4: 1, 5: 1, 6: 1 }
    const ahead = state(mine, { 0: 14, 22: 1 }, [1, 2])
    expect(code(() => move(ahead, [0, 1], [6, 2]))).toBe('ok')
    const gone = state(mine, { 0: 14 }, [1, 2])
    expect(gone.off[1]).toBe(1)
    expect(code(() => move(gone, [0, 1], [6, 2]))).toBe('ok')
  })
  it('шашка соперника перед забором не помогает', () => {
    // Мои 13–18 — это 1–6 соперника. Его шашки на 0 до забора ещё не дошли.
    const s = state({ 0: 9, 12: 0, 13: 2, 14: 1, 15: 1, 16: 1, 17: 1 }, { 0: 15 }, [5, 1])
    expect(code(() => move(s, [13, 5], [0, 1]))).toBe('ILLEGAL_MOVE')
    const passed = { ...s, points: [s.points[0], board({ 0: 14, 7: 1 })] as [number[], number[]] }
    expect(code(() => move(passed, [13, 5], [0, 1]))).toBe('ok')
  })
  it('забор через 23 и 0 своего пути — обычный', () => {
    // 21, 22, 23, 0, 1 заняты, кубик 2 с головы замыкает шестой пункт.
    const s = state({ 0: 11, 1: 1, 21: 1, 22: 1, 23: 1 }, { 0: 15 }, [2, 6])
    expect(code(() => move(s, [0, 2], [2, 6]))).toBe('ILLEGAL_MOVE')
    expect(code(() => move(s, [0, 6], [6, 2]))).toBe('ok')
  })
  it('шесть подряд через 11 и 12 своего пути забором не считаются', () => {
    const s = state({ 0: 10, 8: 1, 9: 1, 10: 1, 11: 1, 12: 1 }, { 3: 15 }, [6, 1])
    expect(code(() => move(s, [12, 1], [6, 1]))).toBe('ILLEGAL_MOVE')
    expect(code(() => move(s, [0, 6], [12, 1]))).toBe('ok')
    // Встали 7–12: по пути соперника это 19–23 и 0, подряд для него только пять.
    const six = state({ 0: 9, 7: 1, 8: 1, 9: 1, 10: 1, 11: 2 }, { 3: 15 }, [1, 2])
    expect(code(() => move(six, [11, 1], [0, 2]))).toBe('ok')
  })
  it('пять подряд разрешены всегда', () => {
    const s = state({ 0: 11, 3: 1, 4: 1, 5: 1, 6: 1 }, { 0: 15 }, [2, 6])
    expect(code(() => move(s, [0, 2], [3, 6]))).toBe('ok')
  })
})

describe('выброс', () => {
  it('пока не все дома, выбрасывать нельзя', () => {
    const s = state({ 17: 1, 23: 14 }, { 0: 15 }, [1, 6])
    // Последняя шашка вошла в дом первым кубиком, вторым уже можно выбрасывать.
    expect(code(() => move(s, [23, 1], [17, 6]))).toBe('ILLEGAL_MOVE')
    const r = move(s, [17, 1], [18, 6]).state
    expect(r.off[0]).toBe(1)
  })
  it('большим кубиком снимается самая дальняя, ходить внутри дома тоже можно', () => {
    const s = state({ 20: 2, 22: 1 }, { 0: 15 }, [6, 1])
    expect(nextSteps(s, []).filter((x) => x.die === 6)).toEqual(steps([20, 6]))
    expect(nextSteps(s, []).filter((x) => x.die === 1)).toEqual(steps([20, 1], [22, 1]))
    const gap = state({ 18: 1, 20: 1 }, { 0: 15 }, [5, 5])
    expect(nextSteps(gap, [])).toEqual(steps([18, 5]))
  })
  it('последняя шашка заканчивает партию, остаток кубиков сгорает', () => {
    const s = state({ 22: 2 }, { 0: 15 }, [6, 6])
    const r = move(s, [22, 6], [22, 6]).state
    expect(r.result).toEqual({ reason: 'out', winner: 0, mars: true })
    expect(code(() => rules.apply(r, 1, { type: 'pass' }))).toBe('ILLEGAL_MOVE')
    const one = state({ 20: 1 }, { 0: 14 }, [5, 1])
    expect(move(one, [20, 5]).state.result).toEqual({ reason: 'out', winner: 0, mars: false })
    expect(move(one, [20, 1], [21, 5]).state.result?.winner).toBe(0)
  })
})

it('испорченная позиция распознаётся', () => {
  const good = opening([2, 1])
  expect(rules.isSound(good)).toBe(true)
  for (const bad of [
    {},
    { ...good, off: [1, 0] },
    { ...good, dice: [7, 1] },
    { ...good, points: [board({ 0: 14, 12: 1 }), good.points[1]] },
    { ...good, points: [good.points[0].slice(1), good.points[1]] },
    { ...good, result: { reason: 'out', winner: 0, mars: false } },
  ])
    expect(rules.isSound(bad as NardyState)).toBe(false)
})

const banned = (s: NardyState, seat: Seat) => {
  const foe = seat === 0 ? 1 : 0
  if (s.off[foe]) return false
  for (let q = 0; q <= 18; q++) {
    const wall = [0, 1, 2, 3, 4, 5].every((i) => s.points[seat][acrossPoint(q + i)])
    if (wall && !s.points[foe].some((c, p) => c > 0 && p > q + 5)) return true
  }
  return false
}
it('случайные партии заканчиваются, шашек всегда по 15, запрещённых заборов нет', () => {
  fc.assert(
    fc.property(fc.integer({ min: 1 }), (seed) => {
      let x = seed
      // xorshift32: один и тот же seed повторяет всю партию
      const pick = (n: number) => {
        x ^= x << 13
        x ^= x >>> 17
        x ^= x << 5
        return (x >>> 0) % n
      }
      const dice = (): Dice => [pick(6) + 1, pick(6) + 1]
      let s = rules.start([[6, 1]], dice()).state
      for (let turns = 0; !s.result; turns++) {
        expect(turns).toBeLessThan(400)
        expect(rules.isSound(s)).toBe(true)
        const moves: NardyStep[] = []
        for (let next = nextSteps(s, moves); next.length; next = nextSteps(s, moves))
          moves.push(next[pick(next.length)] as NardyStep)
        const seat = s.turn
        s = rules.apply(s, seat, moves.length ? { type: 'move', moves } : { type: 'pass' }).state
        expect(banned(s, seat)).toBe(false)
        if (!s.result) s = rules.roll(s, dice()).state
      }
      expect(s.result.reason).toBe('out')
    }),
    { numRuns: 100 },
  )
}, 60_000)
