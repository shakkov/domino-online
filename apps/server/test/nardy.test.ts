import type { NardyDetail } from '@domino/contracts'
import { nextSteps } from '@domino/engine'
import { nardyRoll, verifyNardy } from '@domino/fair'
import { describe, expect, it } from 'vitest'
import { FAST, startWorld } from './harness.ts'

const w = await startWorld()
const secretsOf = async (matchId: string) => {
  const { rows } = await w.pool.query('select deal_secret from matches where id = $1', [matchId])
  const seeds = await w.pool.query('select seed from match_players where match_id = $1 order by seat', [
    matchId,
  ])
  return {
    secret: rows[0].deal_secret as string,
    seeds: seeds.rows.map((r) => r.seed ?? '') as [string, string],
  }
}

it('партия из подбора: броски, выплата, свой рейтинг, история и проверка', { timeout: 60_000 }, async () => {
  const [a, b] = [await w.player(), await w.player()]
  const [seedA, seedB] = ['a1'.repeat(16), 'b2'.repeat(16)]
  await a.emit('queue:join', { game: 'nardy', stake: 250 })
  expect(await a.wait('queue:status')).toMatchObject({ game: 'nardy', range: [1400, 1600] })
  await b.emit('queue:join', { game: 'nardy', stake: 250 })
  const found = await a.wait('match:found')
  expect(found).toMatchObject({ game: 'nardy', stake: 250, yourRating: 1500 })
  const { matchId } = found
  await a.emit('match:seed', { matchId, seed: seedA })
  await b.emit('match:seed', { matchId, seed: seedB })
  await w.ready(matchId, a, b)

  const first = a.nardy()
  expect(first).toMatchObject({ off: [0, 0], firstTurn: [true, true], canMove: true })
  const opened = first?.log.filter((e) => e.type === 'opened') ?? []
  expect(first?.rollNo).toBe(opened.length)

  const [fa, fb] = await w.playOut(matchId, [a, b])
  if (fa?.game !== 'nardy' || fb?.game !== 'nardy') throw new Error('Не та игра')
  expect(fa).toMatchObject({ reason: 'out', off: fb.off, mars: Math.min(...fa.off) === 0 })
  expect(Math.max(...fa.off)).toBe(15)
  expect(fa.delta + fb.delta).toBe(0)

  // До конца партии ни секрета, ни чисел: они открыли бы все будущие броски.
  const { secret } = await secretsOf(matchId)
  const seen = JSON.stringify([a.seen, b.seen])
  for (const hidden of [secret, seedA, seedB]) expect(seen).not.toContain(hidden)

  const detail = (await a.http('GET', `/api/matches/${matchId}`)).body as NardyDetail
  if (!detail.deal) throw new Error('Нет бросков')
  expect(detail.deal.rolls[0]?.seat).toBeNull()
  const check = await verifyNardy({
    matchId,
    proof: detail.deal,
    you: detail.you,
    saved: { hash: found.dealHash, seed: seedA, accepted: true },
    moves: detail.moves,
    final: { points: detail.points, off: detail.off },
  })
  expect(check).toMatchObject({ ok: true, ownSeedOk: true, full: true })

  const winner = fa.outcome === 'win' ? a : b
  const stats = (game: string) => winner.http('GET', `/api/me/stats?game=${game}`).then((r) => r.body)
  expect(await stats('nardy')).toMatchObject({ rating: 1520, games: 1, wins: 1, mars: fa.mars ? 1 : 0 })
  expect(await stats('domino')).toMatchObject({ rating: 1500, games: 0 })
  expect((await winner.http('GET', '/api/me')).body.ratings).toEqual({
    domino: { rating: 1500, games: 0 },
    nardy: { rating: 1520, games: 1 },
  })
  expect((await a.http('GET', '/api/me/stats')).status).toBe(422)
  const list = (query: string) => a.http('GET', `/api/me/matches?${query}`).then((r) => r.body.items)
  expect(await list('game=nardy')).toMatchObject([{ id: matchId, game: 'nardy', mars: fa.mars }])
  expect(await list(`game=nardy&result=${fb.outcome}`)).toEqual([])
  expect(await list('game=domino')).toEqual([])
  expect((await a.http('GET', '/api/wallet/entries?kind=match')).body.items.at(-1)).toMatchObject({
    kind: 'stake_hold',
    game: 'nardy',
  })
})

describe('команды', () => {
  it('неполный ход, чужая игра, чужой ход и лишние данные отклоняются', async () => {
    const [a, b] = [await w.player(), await w.player()]
    const matchId = await w.pair(50, a, b, 'nardy')
    const [mover, waiter] = a.nardy()?.turn === a.nardy()?.you ? [a, b] : [b, a]
    const state = mover.nardy()
    if (!state) throw new Error('Нет доски')
    const { version } = state
    const [step] = nextSteps(state, [])
    if (!step) throw new Error('Нет хода')
    const illegal = { ok: false, code: 'ILLEGAL_MOVE' }
    const invalid = { ok: false, code: 'VALIDATION_FAILED' }
    expect(await mover.emit('match:move', { matchId, version, moves: [step] })).toEqual(illegal)
    expect(await mover.emit('match:move', { matchId, version, moves: [{ from: 5, die: 1 }] })).toEqual(
      illegal,
    )
    expect(await mover.emit('match:draw', { matchId, version })).toEqual(illegal)
    expect(await mover.emit('match:play', { matchId, version, tile: '6-6', end: 'left' })).toEqual(illegal)
    expect((await waiter.emit('match:move', { matchId, version, moves: [step] })).ok).toBe(false)
    for (const moves of [
      [],
      [step, step, step, step, step],
      [{ from: 24, die: 1 }],
      [{ from: 0, die: 7 }],
      [{ ...step, to: 3 }],
    ])
      expect(await mover.emit('match:move', { matchId, version, moves })).toEqual(invalid)
    expect(mover.nardy()?.version).toBe(version)

    const domino = await w.player()
    const other = (await domino.http('POST', '/api/matches/bot', { game: 'domino' })).body.matchId
    await w.ready(other, domino)
    expect(await domino.emit('match:move', { matchId: other, version: 1, moves: [step] })).toEqual(illegal)
    expect(await domino.emit('match:move', { matchId, version, moves: [step] })).toMatchObject({
      code: 'MATCH_NOT_FOUND',
    })
    await mover.emit('match:resign', { matchId })
    expect(await waiter.wait('match:finished')).toMatchObject({
      outcome: 'win',
      reason: 'resign',
      mars: false,
    })
  })

  it('без названия игры ни поиск, ни комната, ни бот не начинаются', async () => {
    const p = await w.player()
    // biome-ignore lint/suspicious/noExplicitAny: нарочно неполные данные
    expect(await p.emit('queue:join', { stake: 50 } as any)).toMatchObject({ code: 'VALIDATION_FAILED' })
    expect((await p.http('POST', '/api/rooms', { stake: 50 })).status).toBe(422)
    expect((await p.http('POST', '/api/matches/bot', {})).status).toBe(422)
    expect((await p.http('POST', '/api/matches/bot', { game: 'chess' })).status).toBe(422)
  })
})

it('одна партия на обе игры, в разных играх не встречаются, реванш в ту же игру', async () => {
  const [a, b] = [await w.player(), await w.player()]
  await a.emit('queue:join', { game: 'domino', stake: 100 })
  await b.emit('queue:join', { game: 'nardy', stake: 100 })
  await new Promise((r) => setTimeout(r, 1_300))
  expect(a.last('match:found')).toBeUndefined()
  // Каждый видит, где ждёт другой, но не кто это.
  expect((await a.wait('queue:status', (s) => s.others.length > 0)).others).toEqual([
    { game: 'nardy', stake: 100 },
  ])
  expect((await b.wait('queue:status', (s) => s.others.length > 0)).others).toEqual([
    { game: 'domino', stake: 100 },
  ])
  await a.emit('queue:join', { game: 'nardy', stake: 100 })
  const { matchId } = await a.wait('match:found')
  expect(await a.emit('queue:join', { game: 'domino', stake: 100 })).toMatchObject({
    code: 'ALREADY_IN_MATCH',
  })
  await w.ready(matchId, a, b)
  await a.emit('match:resign', { matchId })
  await b.wait('rematch:state', (r) => r.status === 'open')
  await Promise.all([a.emit('rematch:offer', { matchId }), b.emit('rematch:offer', { matchId })])
  expect(await a.wait('match:found', (m) => m.matchId !== matchId)).toMatchObject({
    game: 'nardy',
    stake: 100,
  })
})

it('согласились навстречу друг другу: одна партия на меньшую ставку, списано столько же', async () => {
  const [a, b] = [await w.player(), await w.player()]
  // Далёкий рейтинг: согласию он не мешает.
  await w.pool.query(
    'update player_stats set rating = 2400 where user_id = (select user_id from profiles where nickname = $1)',
    [a.nickname],
  )
  await a.emit('queue:join', { game: 'domino', stake: 777 })
  await b.emit('queue:join', { game: 'nardy', stake: 333 })
  await Promise.all([
    a.emit('queue:accept', { game: 'nardy', stake: 333 }),
    b.emit('queue:accept', { game: 'domino', stake: 777 }),
  ])
  const found = await Promise.all([a, b].map((p) => p.wait('match:found', undefined, 3_000)))
  expect(found[0]?.matchId).toBe(found[1]?.matchId)
  // Оба согласия успели до подбора или одно: стол в любом случае из тех, что выбрали оба.
  expect([333, 777]).toContain(found[0]?.stake)
  expect(await w.balance(a)).toBe(1000 - (found[0]?.stake ?? 0))
})

it('согласие: своя очередь остаётся, повтор не меняет, после отмены соперника поиск идёт', async () => {
  const [a, b] = [await w.player(), await w.player()]
  const table = { game: 'domino', stake: 1000 } as const
  expect(await a.emit('queue:accept', table)).toMatchObject({ code: 'VALIDATION_FAILED' })
  await a.emit('queue:join', { game: 'domino', stake: 61 })
  expect(await a.emit('queue:accept', { ...table, stake: 1001 })).toMatchObject({
    code: 'INSUFFICIENT_FUNDS',
  })
  await b.emit('queue:join', table)
  await b.emit('queue:leave', {})
  expect(await a.emit('queue:accept', table)).toEqual({ ok: true })
  expect(await a.emit('queue:accept', table)).toEqual({ ok: true })
  await a.emit('queue:join', { game: 'domino', stake: 61 })
  await new Promise((r) => setTimeout(r, 1_200))
  expect(a.last('queue:status')).toMatchObject({ state: 'waiting', stake: 61, also: [table], others: [] })
  // Другая ставка это другой поиск: прежние согласия к нему не относятся.
  await a.emit('queue:join', { game: 'domino', stake: 62 })
  expect(a.last('queue:status')).toMatchObject({ stake: 62, also: [] })
  await a.emit('queue:leave', {})
})

it('монеты ушли на фон после согласия: партии нет, у соперника поиск идёт и ставка цела', async () => {
  const [a, b] = [await w.player(), await w.player()]
  await w.pool.query(`update wallets set balance = 7500 where user_id = $1`, [a.me.id])
  await a.emit('queue:join', { game: 'domino', stake: 63 })
  expect(await a.emit('queue:accept', { game: 'nardy', stake: 900 })).toEqual({ ok: true })
  expect((await a.http('POST', '/api/shop/background/walnut/purchase', { price: 7000 })).status).toBe(200)
  await b.emit('queue:join', { game: 'nardy', stake: 900 })
  await a.wait('queue:status', (s) => s.state === 'left' && s.code === 'INSUFFICIENT_FUNDS', 3_000)
  expect(b.last('match:found')).toBeUndefined()
  expect(b.last('queue:status')).toMatchObject({ state: 'waiting', stake: 900 })
  // 500 осталось от покупки, 20 дали за первый предмет.
  expect([await w.balance(a), await w.balance(b)]).toEqual([520, 1000])
  await b.emit('queue:leave', {})
})

it('комната хранит игру', async () => {
  const [a, b] = [await w.player(), await w.player()]
  const { code } = (await a.http('POST', '/api/rooms', { game: 'nardy', stake: 50 })).body
  expect((await a.http('GET', '/api/me')).body.openRoom).toEqual({ code, game: 'nardy', stake: 50 })
  expect((await b.http('GET', `/api/rooms/${code}`)).body).toMatchObject({ game: 'nardy', mine: false })
  await b.http('POST', `/api/rooms/${code}/join`, {})
  expect(await a.wait('match:found')).toMatchObject({ game: 'nardy', mode: 'room' })
})

it('партия с ботом идёт до конца без монет и статистики', { timeout: 60_000 }, async () => {
  const p = await w.player()
  const { matchId } = (await p.http('POST', '/api/matches/bot', { game: 'nardy' })).body
  await w.ready(matchId, p)
  await w.playOut(matchId, [p])
  expect(await w.balance(p)).toBe(1000)
  expect((await p.http('GET', '/api/me/stats?game=nardy')).body).toMatchObject({ games: 0, mars: 0 })
})

describe('перезапуск', () => {
  it('позиция на месте, следующий бросок тот же, что обещан секретом', async () => {
    await w.restart({ ...FAST, returnBy: 5_000 })
    const [a, b] = [await w.player(), await w.player()]
    const matchId = await w.pair(100, a, b, 'nardy')
    for (const p of [a, b]) await p.playAny()
    const before = await a.wait('match:state', (s) => s.version === 2)
    await w.restart({ ...FAST, returnBy: 5_000 })
    for (const p of [a, b]) for (const key of Object.keys(p.seen)) delete p.seen[key as keyof typeof p.seen]
    await Promise.all([a.connect(), b.connect()])
    const after = await a.wait('match:state')
    await b.wait('match:state')
    if (before.game !== 'nardy' || after.game !== 'nardy') throw new Error('Не та игра')
    const { points, dice, rollNo, log } = before
    expect(after).toMatchObject({ version: 2, points, dice, rollNo, log })
    const { secret, seeds } = await secretsOf(matchId)
    await new Promise((r) => setTimeout(r, 80))
    for (const p of [a, b]) await p.playAny()
    const next = await a.wait('match:state', (s) => s.version === 3)
    expect(next).toMatchObject({
      rollNo: rollNo + 1,
      dice: await nardyRoll(matchId, secret, seeds, rollNo + 1),
    })
    await a.emit('match:resign', { matchId })
  })

  it('испорченная партия отменяется, ставки возвращаются', async () => {
    const [a, b] = [await w.player(), await w.player()]
    const matchId = await w.pair(500, a, b, 'nardy')
    await w.restartWith(async () => {
      await w.pool.query(`update matches set state = jsonb_set(state, '{off}', '[3, 0]') where id = $1`, [
        matchId,
      ])
    })
    await a.connect()
    expect(await a.wait('match:cancelled')).toEqual({ matchId, refund: 500 })
    expect([await w.balance(a), await w.balance(b)]).toEqual([1000, 1000])
  })
})
