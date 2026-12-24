import type { Game } from '@domino/contracts'
import { describe, expect, it } from 'vitest'
import { nextRating } from '../src/modules/match/rating.ts'
import { pairUp, spread } from '../src/modules/matchmaking/matchmaking.ts'

const entry = (id: string, rating: number, since: number, stake = 100, game: Game = 'domino') => ({
  id,
  rating,
  since,
  stake,
  game,
})
const ids = (pairs: { id: string }[][]) => pairs.map((p) => p.map((e) => e.id).join(''))

describe('подбор', () => {
  it('диапазон растёт на 50 каждые 5 секунд и снимается через минуту', () => {
    expect([0, 4999, 5000, 30_000, 59_999, 60_000].map(spread)).toEqual([100, 100, 150, 400, 650, Infinity])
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
})

it('Эло: 40 за первые 30 партий, затем 20', () => {
  expect(nextRating(1500, 1500, 0, 1)).toBe(1520)
  expect(nextRating(1500, 1500, 30, 1)).toBe(1510)
  expect(nextRating(1500, 1500, 0, 0.5)).toBe(1500)
  expect(nextRating(1600, 1500, 30, 0)).toBe(1587)
})
