import * as fc from 'fast-check'
import { describe, expect, it } from 'vitest'
import {
  type Command,
  FULL_SET,
  type GameState,
  IllegalMoveError,
  type Placed,
  publicEvent,
  classicDraw as rules,
  type Seat,
} from '../src/index.ts'

const deck = (a: string[], b: string[]) => [
  ...a,
  ...b,
  ...FULL_SET.filter((t) => !a.includes(t) && !b.includes(t)),
]
const chain = (...tiles: [number, number][]): Placed[] =>
  tiles.map(([left, right]) => ({
    tile: `${Math.max(left, right)}-${Math.min(left, right)}`,
    left,
    right,
    seat: 0 as Seat,
  }))
const state = (over: Partial<GameState>): GameState => ({
  chain: [],
  hands: [[], []],
  boneyard: [],
  turn: 0,
  opening: null,
  result: null,
  ...over,
})
const code = (fn: () => unknown) => {
  try {
    fn()
  } catch (e) {
    return e instanceof IllegalMoveError ? e.code : String(e)
  }
  return 'ok'
}

describe('раздача и первый ход', () => {
  it('начинает старший дубль, и другой костью ходить нельзя', () => {
    const s = rules.deal(
      deck(
        ['6-5', '1-1', '2-0', '3-0', '4-0', '5-0', '6-0'],
        ['5-5', '2-1', '3-1', '4-1', '5-1', '6-1', '3-2'],
      ),
    )
    expect(s).toMatchObject({ turn: 1, opening: '5-5' })
    expect(rules.legal(s, 1)).toEqual([{ type: 'play', tile: '5-5', end: 'right' }])
    expect(code(() => rules.apply(s, 1, { type: 'play', tile: '6-1', end: 'right' }))).toBe('ILLEGAL_MOVE')
    expect(code(() => rules.apply(s, 0, { type: 'play', tile: '6-5', end: 'right' }))).toBe('NOT_YOUR_TURN')
  })
  it('0-0 не считается старшим дублем', () => {
    const s = rules.deal(
      deck(
        ['0-0', '2-1', '3-1', '4-1', '5-1', '3-2', '4-2'],
        ['6-4', '1-0', '2-0', '3-0', '4-0', '5-0', '5-2'],
      ),
    )
    expect(s).toMatchObject({ turn: 1, opening: '6-4' })
  })
  it('при равной сумме старше кость с большим числом', () => {
    const s = rules.deal(
      deck(
        ['5-4', '1-0', '2-0', '3-0', '4-0', '2-1', '3-1'],
        ['6-3', '5-0', '4-1', '5-1', '3-2', '4-2', '5-2'],
      ),
    )
    expect(s).toMatchObject({ turn: 1, opening: '6-3' })
  })
  it('не принимает неполный набор', () => {
    expect(() => rules.deal(FULL_SET.slice(1))).toThrow()
    expect(() => rules.deal([...FULL_SET.slice(1), '6-6'])).toThrow()
  })
  it('не показывает обязательную кость сопернику до первого хода', () => {
    const s = rules.deal([...FULL_SET])
    for (const seat of [0, 1] as const) expect(rules.viewFor(s, seat).opening).toBeNull()
  })
})

describe('ход', () => {
  it('кость к обоим концам даёт два хода', () => {
    const s = state({ chain: chain([2, 6], [6, 1]), hands: [['2-1', '5-5'], ['3-3']] })
    expect(rules.legal(s, 0)).toEqual([
      { type: 'play', tile: '2-1', end: 'left' },
      { type: 'play', tile: '2-1', end: 'right' },
    ])
    expect(rules.apply(s, 0, { type: 'play', tile: '2-1', end: 'left' }).state.chain[0]).toMatchObject({
      left: 1,
      right: 2,
    })
    expect(rules.apply(s, 0, { type: 'play', tile: '2-1', end: 'right' }).state.chain.at(-1)).toMatchObject({
      left: 1,
      right: 2,
    })
  })
  it('добор при подходящей кости запрещён', () => {
    const s = state({ chain: chain([2, 1]), hands: [['2-2'], ['3-3']], boneyard: ['4-4'] })
    expect(code(() => rules.apply(s, 0, { type: 'draw' }))).toBe('ILLEGAL_MOVE')
  })
  it('добор берёт кости до первой подходящей и оставляет ход', () => {
    const s = state({ chain: chain([2, 1]), hands: [['5-5'], ['3-3']], boneyard: ['4-4', '6-2', '1-1'] })
    const r = rules.apply(s, 0, { type: 'draw' })
    expect(r.state).toMatchObject({ turn: 0, hands: [['5-5', '4-4', '6-2'], ['3-3']], boneyard: ['1-1'] })
    expect(publicEvent(r.events[0]!, 1)).toEqual({ type: 'drew', seat: 0, count: 2 })
    expect(publicEvent(r.events[0]!, 0)).toHaveProperty('tiles')
  })
  it('пустой базар без хода ведёт к пропуску', () => {
    const s = state({ chain: chain([2, 1]), hands: [['5-5'], ['2-2']], boneyard: ['4-4', '6-3'] })
    const drawn = rules.apply(s, 0, { type: 'draw' }).state
    expect(drawn.hands[0]).toEqual(['5-5', '4-4', '6-3'])
    expect(rules.legal(drawn, 0)).toEqual([{ type: 'pass' }])
    expect(rules.apply(drawn, 0, { type: 'pass' }).state.turn).toBe(1)
  })
})

describe('конец партии', () => {
  const fives = chain([5, 0], [0, 1], [1, 5], [5, 5], [5, 2], [2, 3], [3, 5], [5, 4], [4, 6])
  it('рыба наступает сразу, даже если базар не пуст', () => {
    const s = state({ chain: fives, hands: [['6-5', '1-1'], ['4-4']], boneyard: ['0-0', '3-3'] })
    const r = rules.apply(s, 0, { type: 'play', tile: '6-5', end: 'right' }).state
    expect(r.result).toEqual({ reason: 'blocked', winner: 0, pips: [2, 8] })
    expect(rules.legal(r, 1)).toEqual([])
  })
  it('рыба с равными очками — ничья', () => {
    const s = state({ chain: fives, hands: [['6-5', '4-4'], ['6-2']], boneyard: ['0-0'] })
    const r = rules.apply(s, 0, { type: 'play', tile: '6-5', end: 'right' }).state
    expect(r.result).toEqual({ reason: 'blocked', winner: null, pips: [8, 8] })
  })
  it('последняя кость, закрывшая цепочку, — победа out', () => {
    const s = state({ chain: fives, hands: [['6-5'], ['0-0']] })
    const r = rules.apply(s, 0, { type: 'play', tile: '6-5', end: 'right' }).state
    expect(r.result).toEqual({ reason: 'out', winner: 0, pips: [0, 0] })
  })
})

it('случайные партии всегда заканчиваются, на столе всегда 28 разных костей', () => {
  fc.assert(
    fc.property(
      fc.shuffledSubarray([...FULL_SET], { minLength: 28, maxLength: 28 }),
      fc.array(fc.nat({ max: 1000 }), { minLength: 120, maxLength: 120 }),
      (tiles, picks) => {
        let s = rules.deal(tiles)
        let steps = 0
        while (!s.result) {
          expect(++steps).toBeLessThan(120)
          const moves = rules.legal(s, s.turn)
          expect(moves.length).toBeGreaterThan(0)
          const view = JSON.stringify(rules.viewFor(s, s.turn))
          for (const hidden of [...s.hands[s.turn === 0 ? 1 : 0], ...s.boneyard]) {
            expect(view).not.toContain(`"${hidden}"`)
          }
          s = rules.apply(s, s.turn, moves[(picks[steps - 1] ?? 0) % moves.length] as Command).state
          const all = [...s.chain.map((p) => p.tile), ...s.hands[0], ...s.hands[1], ...s.boneyard]
          expect(new Set(all).size).toBe(28)
          expect(all).toHaveLength(28)
          s.chain.slice(1).forEach((p, i) => {
            expect(p.left).toBe(s.chain[i]?.right)
          })
        }
      },
    ),
    { numRuns: 400 },
  )
})
