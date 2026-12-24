import { expect, it } from 'vitest'
import { FAST, startWorld } from './harness.ts'

const w = await startWorld({ ...FAST, turn: 300, reserve: 300, returnBy: 60_000 })

it('время хода и запас вышли: поражение timeout', async () => {
  const [a, b] = [await w.player(), await w.player()]
  const matchId = await w.pair(100, a, b)
  const f = await a.wait('match:finished')
  expect(f).toMatchObject({ matchId, reason: 'timeout' })
  const slow = f.outcome === 'loss' ? a : b
  expect(slow.domino()?.legal.length).toBeGreaterThan(0)
  expect((await w.balance(a)) + (await w.balance(b))).toBe(2000)
})

it('невозврат засчитывается как поражение, возврат продолжает партию', async () => {
  await w.restart({ ...FAST, returnBy: 500 })
  const [a, b] = [await w.player(), await w.player()]
  const matchId = await w.pair(100, a, b)
  await a.emit('chat:send', { matchId, text: 'Привет' })
  a.disconnect()
  expect(await b.wait('match:presence', (p) => !p.online)).toMatchObject({
    matchId,
    returnBy: expect.any(Number),
  })
  for (const key of Object.keys(a.seen)) delete a.seen[key as keyof typeof a.seen]
  await a.connect()
  expect((await b.wait('match:presence', (p) => p.online)).returnBy).toBeNull()
  expect((await a.wait('match:state')).matchId).toBe(matchId)
  expect((await a.wait('chat:message')).text).toBe('Привет')
  a.disconnect()
  expect(await b.wait('match:finished')).toMatchObject({ outcome: 'win', reason: 'disconnect' })
  expect(await w.balance(b)).toBe(1100)
})

it('перезапуск посреди партии: состояние на месте, партия доигрывается', async () => {
  await w.restart({ ...FAST, returnBy: 5_000 })
  const [a, b] = [await w.player(), await w.player()]
  const matchId = await w.pair(250, a, b)
  const mover = a.domino()?.legal.length ? a : b
  const move = mover.domino()?.legal[0]
  if (move?.type !== 'play') throw new Error('Нет первого хода')
  await mover.emit('match:play', { matchId, version: 1, tile: move.tile, end: move.end })
  await a.wait('match:state', (s) => s.version === 2)
  const before = a.domino()
  await w.restart({ ...FAST, returnBy: 5_000 })
  for (const p of [a, b]) for (const key of Object.keys(p.seen)) delete p.seen[key as keyof typeof p.seen]
  await Promise.all([a.connect(), b.connect()])
  const after = await a.wait('match:state')
  await b.wait('match:state')
  expect(after).toMatchObject({ version: 2, chain: before?.chain, hand: before?.hand, log: before?.log })
  await w.playOut(matchId, [a, b])
  expect((await w.balance(a)) + (await w.balance(b))).toBe(2000)
})

it('испорченная партия отменяется, ставки возвращаются', async () => {
  const [a, b] = [await w.player(), await w.player()]
  const matchId = await w.pair(500, a, b)
  await w.restartWith(async () => {
    await w.pool.query(`update matches set state = '{"chain":[]}' where id = $1`, [matchId])
  })
  await a.connect()
  expect(await a.wait('match:cancelled')).toEqual({ matchId, refund: 500 })
  expect(await w.balance(a)).toBe(1000)
  expect(await w.balance(b)).toBe(1000)
  expect((await a.http('GET', '/api/me')).body.activeMatchId).toBeNull()
})

it('после перезапуска не вернулся никто: партия отменяется, ставки и рейтинг на месте', async () => {
  await w.restart(FAST)
  const [a, b] = [await w.player(), await w.player()]
  const matchId = await w.pair(100, a, b)
  await w.restart({ ...FAST, returnBy: 300 })
  await expect
    .poll(
      async () => (await w.pool.query('select status from matches where id = $1', [matchId])).rows[0].status,
    )
    .toBe('cancelled')
  await a.connect()
  expect(await a.wait('match:cancelled')).toEqual({ matchId, refund: 100 })
  for (const p of [a, b])
    expect((await p.http('GET', '/api/me')).body).toMatchObject({
      balance: 1000,
      ratings: { domino: { rating: 1500, games: 0 } },
    })
})

it('после перезапуска вернулся один: второй проигрывает как обычно', async () => {
  await w.restart(FAST)
  const [a, b] = [await w.player(), await w.player()]
  await w.pair(100, a, b)
  await w.restart({ ...FAST, returnBy: 500 })
  await b.connect()
  expect(await b.wait('match:finished')).toMatchObject({ outcome: 'win', reason: 'disconnect' })
  expect([await w.balance(a), await w.balance(b)]).toEqual([900, 1100])
})
