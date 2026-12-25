import { type Game, stakeSchema, type Table } from '@domino/contracts'
import { describe, expect, it } from 'vitest'
import { nextRating } from '../src/modules/match/rating.ts'
import { pairUp, spread } from '../src/modules/matchmaking/matchmaking.ts'

const entry = (
  id: string,
  rating: number,
  since: number,
  stake = 100,
  game: Game = 'domino',
  ...also: Table[]
) => ({
  id,
  rating,
  since,
  stake,
  game,
  also,
})
const ids = (pairs: { users: { id: string }[] }[]) => pairs.map((p) => p.users.map((e) => e.id).join(''))
const tables = (pairs: ReturnType<typeof pairUp>) => pairs.map((p) => `${p.game} ${p.stake}`)

describe('подбор', () => {
  it('диапазон растёт на 100 каждые 5 секунд и снимается через 15 секунд', () => {
    expect([0, 4999, 5000, 14_999, 15_000].map(spread)).toEqual([100, 100, 200, 300, Infinity])
  })
  it('разница рейтингов должна подходить обоим', () => {
    expect(pairUp([entry('a', 1500, 0), entry('b', 1700, 19_000)], 20_000)).toEqual([])
    expect(ids(pairUp([entry('a', 1500, 0), entry('b', 1700, 0)], 20_000))).toEqual(['ab'])
  })
  it('разные ставки не встречаются, дольше ждущий выбирает первым', () => {
    const list = [entry('c', 1500, 3), entry('a', 1500, 1), entry('b', 1510, 2), entry('d', 1500, 0, 50)]
    expect(ids(pairUp(list, 10))).toEqual(['ac'])
  })
  it('домино и нарды не встречаются', () => {
    const list = [entry('a', 1500, 0), entry('b', 1500, 0, 100, 'nardy'), entry('c', 1500, 1, 100, 'nardy')]
    expect(ids(pairUp(list, 10))).toEqual(['bc'])
  })
  it('согласие сводит без границ рейтинга, партия идёт на стол, который выбрали оба', () => {
    const b = entry('b', 2400, 1, 1337)
    expect(pairUp([entry('a', 1500, 0), b], 10)).toEqual([])
    const agreed = pairUp([entry('a', 1500, 0, 100, 'domino', { game: 'domino', stake: 1337 }), b], 10)
    expect([ids(agreed), tables(agreed)]).toEqual([['ab'], ['domino 1337']])
    const nardy = pairUp(
      [entry('a', 1500, 0), entry('b', 1500, 1, 700, 'nardy', { game: 'domino', stake: 100 })],
      10,
    )
    expect(tables(nardy)).toEqual(['domino 100'])
  })
  it('согласились навстречу: одна партия на меньшую ставку', () => {
    const a = entry('a', 1500, 0, 1000, 'domino', { game: 'nardy', stake: 300 })
    const b = entry('b', 1500, 1, 300, 'nardy', { game: 'domino', stake: 1000 })
    expect(tables(pairUp([a, b], 10))).toEqual(['nardy 300'])
  })
  it('одинаковый поиск важнее согласия, из нескольких согласий ближе рейтинг', () => {
    const a = entry('a', 1500, 0, 500, 'domino', { game: 'domino', stake: 50 })
    expect(ids(pairUp([a, entry('b', 1500, 1, 50), entry('c', 1500, 2, 500)], 10))).toEqual(['ac'])
    expect(ids(pairUp([a, entry('b', 1900, 1, 50), entry('c', 1510, 2, 50)], 10))).toEqual(['ac'])
  })
  it('согласие на третий стол не снимает границ рейтинга с общего поиска', () => {
    const a = entry('a', 1500, 0, 500, 'domino', { game: 'domino', stake: 50 })
    expect(pairUp([a, entry('b', 2400, 1, 500)], 10)).toEqual([])
  })
})

it('Эло: 40 за первые 30 партий, затем 20', () => {
  expect(nextRating(1500, 1500, 0, 1)).toBe(1520)
  expect(nextRating(1500, 1500, 30, 1)).toBe(1510)
  expect(nextRating(1500, 1500, 0, 0.5)).toBe(1500)
  expect(nextRating(1600, 1500, 30, 0)).toBe(1587)
})

it('ставка: целое число от 50 до 20 000', () => {
  const ok = (v: unknown) => stakeSchema.safeParse(v).success
  expect([50, 1337, 20_000].map(ok)).toEqual([true, true, true])
  expect([49, 20_001, 99.5, '100', null, Number.NaN].map(ok)).toEqual([
    false,
    false,
    false,
    false,
    false,
    false,
  ])
})
