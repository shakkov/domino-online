import { expect, it } from 'vitest'
import { createSecret, createSeed, dealHash, isSeed, shuffle, verifyDeal } from '../src/index.ts'

const matchId = '01941f29-7c00-7000-8000-000000000001'
const secret = '000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f'
const seed0 = 'a0'.repeat(16)
const seed1 = 'b1'.repeat(16)

it('совпадает с контрольным примером архитектуры', async () => {
  expect(await dealHash(matchId, secret)).toBe(
    '70aaf34fb91e8d94a900a95275ff980f1f4b98127e2a3fb916acddb7eba26be8',
  )
  expect((await shuffle(matchId, secret, [seed0, seed1])).join(' ')).toBe(
    '4-4 3-0 4-0 6-3 4-2 6-2 6-4 2-2 0-0 2-0 5-1 6-6 5-0 5-5 5-3 6-0 1-1 3-2 1-0 6-1 3-1 6-5 5-4 2-1 4-3 4-1 5-2 3-3',
  )
  expect((await shuffle(matchId, secret, [seed0, ''])).join(' ')).toBe(
    '4-2 4-0 6-5 4-1 6-4 5-2 5-0 5-4 3-3 3-0 6-2 2-0 6-6 5-5 1-0 0-0 3-1 2-1 1-1 3-2 6-1 4-4 5-3 6-0 2-2 6-3 4-3 5-1',
  )
})

it('создаёт секрет и число нужной длины', () => {
  expect(createSecret()).toMatch(/^[0-9a-f]{64}$/)
  expect(isSeed(createSeed())).toBe(true)
  expect(isSeed('A0'.repeat(16))).toBe(false)
})

it('находит подмену отпечатка, числа, порядка и ходов', async () => {
  const hash = await dealHash(matchId, secret)
  const tiles = await shuffle(matchId, secret, [seed0, seed1])
  const base = {
    matchId,
    you: 0 as const,
    proof: { hash, secret, seeds: [seed0, seed1] as [string, string], tiles },
    saved: { hash, seed: seed0, accepted: true },
    moves: [
      { type: 'played' as const, seat: 0 as const, tile: '4-4' },
      { type: 'drew' as const, seat: 1 as const, tiles: ['5-3', '6-0'] },
    ],
    finalHands: [tiles.slice(1, 7), [...tiles.slice(7, 14), '5-3', '6-0']] as [string[], string[]],
  }
  expect(await verifyDeal(base)).toMatchObject({ ok: true, full: true })
  expect(await verifyDeal({ ...base, saved: null })).toMatchObject({ ok: true, full: false, ownSeedOk: null })
  expect(await verifyDeal({ ...base, saved: { ...base.saved, hash: 'x' } })).toMatchObject({
    ok: false,
    hashOk: false,
  })
  expect(await verifyDeal({ ...base, saved: { ...base.saved, seed: seed1 } })).toMatchObject({
    ownSeedOk: false,
  })
  expect(await verifyDeal({ ...base, proof: { ...base.proof, tiles: [...tiles].reverse() } })).toMatchObject({
    ok: false,
    orderOk: false,
  })
  expect(await verifyDeal({ ...base, moves: [{ type: 'played', seat: 0, tile: '3-3' }] })).toMatchObject({
    ok: false,
    movesOk: false,
  })
  const dropped = await shuffle(matchId, secret, ['', seed1])
  const proof = { ...base.proof, seeds: ['', seed1] as [string, string], tiles: dropped }
  const rest = {
    proof,
    moves: [],
    finalHands: [dropped.slice(0, 7), dropped.slice(7, 14)] as [string[], string[]],
  }
  expect(await verifyDeal({ ...base, ...rest })).toMatchObject({ ok: false, ownSeedOk: false })
  expect(await verifyDeal({ ...base, ...rest, saved: { hash, seed: seed0, accepted: false } })).toMatchObject(
    { ok: true },
  )
})
