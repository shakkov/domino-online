import type { DealMove } from '@domino/fair'
import { verifyDeal } from '@domino/fair'
import { describe, expect, it } from 'vitest'
import { startWorld } from './harness.ts'

const w = await startWorld()
const zeroSum = async (matchId: string) =>
  Number(
    (await w.pool.query('select sum(amount) s from wallet_entries where match_id = $1', [matchId])).rows[0].s,
  )

describe('партия из подбора', () => {
  it('раздача, ходы, выплата, рейтинг, история и проверка раздачи', async () => {
    const [a, b] = [await w.player(), await w.player()]
    const seedA = 'a1'.repeat(16)
    await a.emit('queue:join', { game: 'domino', stake: 250 })
    expect((await a.wait('queue:status')).range).toEqual([1400, 1600])
    await b.emit('queue:join', { game: 'domino', stake: 250 })
    const found = await a.wait('match:found')
    expect(found).toMatchObject({
      stake: 250,
      opponent: { nickname: b.nickname, rating: 1500 },
      yourRating: 1500,
    })
    const { matchId } = found
    expect(await a.emit('match:seed', { matchId, seed: seedA })).toEqual({ ok: true })
    expect((await a.emit('match:seed', { matchId, seed: 'b2'.repeat(16) })).ok).toBe(false)
    expect(await w.balance(a)).toBe(750)
    await w.ready(matchId, a, b)

    // Пока партия идёт, ничего лишнего наружу не выходит.
    expect((await a.http('GET', `/api/matches/${matchId}`)).status).toBe(404)
    const { rows } = await w.pool.query('select deal_secret, deal_tiles from matches where id = $1', [
      matchId,
    ])
    const [hidden, open] = [a.last('match:state')?.you === 0 ? 7 : 0, JSON.stringify(a.seen)]
    expect(open).not.toContain(rows[0].deal_secret)
    for (const tile of rows[0].deal_tiles.slice(hidden, hidden + 7)) expect(open).not.toContain(`"${tile}"`)

    const [fa, fb] = await w.playOut(matchId, [a, b])
    if (fa?.game !== 'domino' || fb?.game !== 'domino') throw new Error('Не та игра')
    expect(fa.hands).toEqual(fb.hands)
    expect((fa?.delta ?? 0) + (fb?.delta ?? 0)).toBe(0)
    expect(await zeroSum(matchId)).toBe(0)
    expect(await w.balance(a)).toBe(1000 + (fa?.delta ?? 0))
    expect((fa?.ratingAfter ?? 0) + (fb?.ratingAfter ?? 0)).toBe(3000)

    const detail = (await a.http('GET', `/api/matches/${matchId}`)).body
    expect(detail.deal.hash).toBe(found.dealHash)
    const check = await verifyDeal({
      matchId,
      proof: detail.deal,
      you: detail.you,
      saved: { hash: found.dealHash, seed: seedA, accepted: true },
      moves: detail.moves as DealMove[],
      finalHands: detail.hands,
    })
    expect(check).toMatchObject({ ok: true, ownSeedOk: true, movesOk: true, full: true })
    expect((await (await w.player()).http('GET', `/api/matches/${matchId}`)).status).toBe(404)
    const list = (await b.http('GET', `/api/me/matches?result=${fb?.outcome}`)).body
    expect(list.items).toHaveLength(1)
    expect((await a.http('GET', '/api/me/stats?game=domino')).body.games).toBe(1)
    const entries = (await a.http('GET', '/api/wallet/entries?kind=match')).body.items
    expect(entries.at(-1)).toMatchObject({ kind: 'stake_hold', amount: -250, opponent: b.nickname })
  })

  it('чужой ход, старая версия и повтор отклоняются', async () => {
    const [a, b] = [await w.player(), await w.player()]
    const matchId = await w.pair(50, a, b)
    const mover = a.domino()?.legal.length ? a : b
    const waiter = mover === a ? b : a
    const state = mover.domino()
    const move = state?.legal[0]
    if (move?.type !== 'play' || !state) throw new Error('Нет первого хода')
    const cmd = { matchId, version: state.version, tile: move.tile, end: move.end }
    expect(await waiter.emit('match:play', cmd)).toEqual({ ok: false, code: 'NOT_YOUR_TURN' })
    expect(await mover.emit('match:draw', { matchId, version: 1 })).toEqual({
      ok: false,
      code: 'ILLEGAL_MOVE',
    })
    const both = await Promise.all([mover.emit('match:play', cmd), mover.emit('match:play', cmd)])
    expect(both).toEqual([{ ok: true }, { ok: false, code: 'VERSION_CONFLICT' }])
    const stranger = await w.player()
    expect((await stranger.emit('match:resign', { matchId })).ok).toBe(false)
    expect((await a.emit('queue:join', { game: 'domino', stake: 50 })).ok).toBe(false)
    expect((await a.http('DELETE', '/api/me', { password: 'kettle-on-tuesday' })).body.code).toBe(
      'ALREADY_IN_MATCH',
    )
    // Две сдачи одновременно рассчитываются один раз.
    const resigned = await Promise.all([
      a.emit('match:resign', { matchId }),
      b.emit('match:resign', { matchId }),
    ])
    expect(resigned.filter((r) => r.ok)).toHaveLength(1)
    expect((await a.wait('match:finished')).reason).toBe('resign')
    expect(await zeroSum(matchId)).toBe(0)
  })

  it('кому не хватило монет, выходит из очереди, второй остаётся', async () => {
    const [a, b] = [await w.player(), await w.player()]
    await a.emit('queue:join', { game: 'domino', stake: 1000 })
    await w.pool.query('update wallets set balance = 10 where user_id = $1', [a.me.id])
    await b.emit('queue:join', { game: 'domino', stake: 1000 })
    expect(await a.wait('queue:status', (s) => s.state === 'left')).toMatchObject({
      code: 'INSUFFICIENT_FUNDS',
    })
    expect(b.last('queue:status')?.state).toBe('waiting')
    expect(await w.balance(b)).toBe(1000)
    await b.emit('queue:leave', {})
    // Отмена приходит, пока сервер ещё читает базу для входа: в очереди никто не остаётся.
    await Promise.all([b.emit('queue:join', { game: 'domino', stake: 1000 }), b.emit('queue:leave', {})])
    const c = await w.player()
    await c.emit('queue:join', { game: 'domino', stake: 1000 })
    await new Promise((r) => setTimeout(r, 1_300))
    expect(c.last('match:found')).toBeUndefined()
    await c.emit('queue:leave', {})
  })

  it('чат доходит обоим и ограничен по частоте', async () => {
    const [a, b] = [await w.player(), await w.player()]
    const matchId = await w.pair(100, a, b)
    for (let i = 0; i < 5; i++)
      expect((await a.emit('chat:send', { matchId, text: `<b>${i}</b>` })).ok).toBe(true)
    expect(await a.emit('chat:send', { matchId, text: 'ещё' })).toEqual({ ok: false, code: 'RATE_LIMITED' })
    expect((await b.wait('chat:message', (m) => m.text.includes('4'))).seat).toBe(a.last('match:state')?.you)
    expect((await a.emit('chat:send', { matchId, text: ' ' })).ok).toBe(false)
    await a.emit('match:resign', { matchId })
  })
})

describe('реванш', () => {
  it('встречные предложения создают один матч с той же ставкой', async () => {
    const [a, b] = [await w.player(), await w.player()]
    const matchId = await w.pair(100, a, b)
    await a.emit('match:resign', { matchId })
    await b.wait('rematch:state', (r) => r.status === 'open')
    await a.emit('rematch:offer', { matchId })
    expect(await b.wait('rematch:state', (r) => r.status === 'offered')).toMatchObject({ matchId })
    await a.emit('rematch:cancel', { matchId })
    await b.wait('rematch:state', (r) => r.status === 'open')
    await Promise.all([a.emit('rematch:offer', { matchId }), b.emit('rematch:offer', { matchId })])
    const next = await a.wait('match:found', (m) => m.matchId !== matchId)
    expect(next).toMatchObject({ stake: 100, mode: 'ranked' })
    expect(await a.emit('rematch:offer', { matchId })).toEqual({ ok: false, code: 'REMATCH_UNAVAILABLE' })
    const { rows } = await w.pool.query('select id from matches where rematch_of = $1', [matchId])
    expect(rows).toEqual([{ id: next.matchId }])
    await w.ready(next.matchId, a, b)
    await a.emit('match:resign', { matchId: next.matchId })
    await b.wait('rematch:state', (r) => r.matchId === next.matchId && r.status === 'open')
    await b.emit('rematch:decline', { matchId: next.matchId })
    expect(await a.wait('rematch:state', (r) => r.reason === 'declined')).toMatchObject({ status: 'closed' })
  })

  it('нехватка монет называется только своему игроку, уход закрывает реванш', async () => {
    const [a, b] = [await w.player(), await w.player()]
    const matchId = await w.pair(1000, a, b)
    await a.emit('match:resign', { matchId })
    expect((await a.wait('rematch:state', (r) => r.status === 'closed')).reason).toBe('own_funds')
    expect((await b.wait('rematch:state', (r) => r.status === 'closed')).reason).toBe('opponent_unavailable')
    const [c, d] = [await w.player(), await w.player()]
    const second = await w.pair(50, c, d)
    await c.emit('match:resign', { matchId: second })
    await d.wait('rematch:state', (r) => r.status === 'open')
    c.disconnect()
    expect((await d.wait('rematch:state', (r) => r.status === 'closed')).reason).toBe('opponent_unavailable')
  })
})

describe('комнаты', () => {
  it('вход по коду начинает партию, рейтинг не меняется', async () => {
    const [a, b] = [await w.player(), await w.player()]
    const room = (await a.http('POST', '/api/rooms', { game: 'domino', stake: 100 })).body
    expect(room).toMatchObject({ stake: 100, mine: true })
    expect((await b.http('GET', `/api/rooms/${room.code.toLowerCase()}`)).body).toMatchObject({
      mine: false,
      host: { nickname: a.nickname },
    })
    expect((await a.http('POST', `/api/rooms/${room.code}/join`, {})).body.code).toBe('ROOM_NOT_FOUND')
    const c = await w.player()
    const joins = await Promise.all([b, c].map((p) => p.http('POST', `/api/rooms/${room.code}/join`, {})))
    expect(joins.filter((j) => j.status === 200)).toHaveLength(1)
    const guest = joins[0]?.status === 200 ? b : c
    const { matchId } = await a.wait('match:found')
    expect((await a.wait('room:updated')).status).toBe('started')
    await w.ready(matchId, a, guest)
    const [fa] = await w.playOut(matchId, [a, guest])
    expect(fa).toMatchObject({ mode: 'room', ratingBefore: null, ratingAfter: null })
    expect(await zeroSum(matchId)).toBe(0)
  })

  it('пока хозяин не в сети, гость за стол не садится, а код остаётся рабочим', async () => {
    const [a, b] = [await w.player(), await w.player()]
    const { code } = (await a.http('POST', '/api/rooms', { game: 'domino', stake: 100 })).body
    expect((await a.http('GET', '/api/me')).body.openRoom).toEqual({ code, game: 'domino', stake: 100 })
    a.disconnect()
    const join = () => b.http('POST', `/api/rooms/${code}/join`, {})
    await expect.poll(async () => (await join()).body.code, { interval: 100 }).toBe('ROOM_HOST_AWAY')
    expect([await w.balance(a), await w.balance(b)]).toEqual([1000, 1000])
    await a.connect()
    expect((await join()).status).toBe(200)
    expect((await a.http('GET', '/api/me')).body.openRoom).toBeNull()
  })

  it('поиск сначала проверяет монеты, и только потом занятость', async () => {
    const a = await w.player()
    await w.pool.query('update wallets set balance = 60 where user_id = $1', [a.me.id])
    expect((await a.http('POST', '/api/matches/bot', { game: 'domino' })).status).toBe(200)
    expect(await a.emit('queue:join', { game: 'domino', stake: 100 })).toEqual({
      ok: false,
      code: 'INSUFFICIENT_FUNDS',
    })
    expect(await a.emit('queue:join', { game: 'domino', stake: 50 })).toEqual({
      ok: false,
      code: 'ALREADY_IN_MATCH',
    })
    await w.pool.query('update wallets set balance = 1000 where user_id = $1', [a.me.id])
  })

  it('закрытая, просроченная и чужая комнаты', async () => {
    const [a, b] = [await w.player(), await w.player()]
    const open = async () => (await a.http('POST', '/api/rooms', { game: 'domino', stake: 50 })).body.code
    const first = await open()
    const second = await open()
    expect((await b.http('GET', `/api/rooms/${first}`)).body.code).toBe('ROOM_NOT_FOUND')
    expect((await b.http('DELETE', `/api/rooms/${second}`)).status).toBe(404)
    await w.pool.query("update rooms set expires_at = now() - interval '1 second' where code = $1", [second])
    expect((await b.http('POST', `/api/rooms/${second}/join`, {})).body.code).toBe('ROOM_EXPIRED')
    const third = await open()
    expect((await a.http('DELETE', `/api/rooms/${third}`)).status).toBe(200)
    expect((await b.http('GET', `/api/rooms/${third}`)).body.code).toBe('ROOM_NOT_FOUND')
    expect((await b.http('GET', '/api/rooms/ZZZ')).status).toBe(404)
  })
})

it('партия с ботом идёт до конца без монет и статистики', async () => {
  const p = await w.player()
  const { matchId } = (await p.http('POST', '/api/matches/bot', { game: 'domino' })).body
  await w.ready(matchId, p)
  await w.playOut(matchId, [p])
  expect(await w.balance(p)).toBe(1000)
  expect((await p.http('GET', '/api/me/stats?game=domino')).body.games).toBe(0)
  expect((await p.http('GET', '/api/me/matches')).body.items[0]).toMatchObject({
    mode: 'bot',
    opponent: { kind: 'bot' },
    delta: 0,
  })
})

it('много партий подряд сохраняют сумму монет', async () => {
  const pairs = await Promise.all(
    Array.from({ length: 6 }, async () => [await w.player(), await w.player()] as const),
  )
  await Promise.all(
    pairs.map(async ([a, b]) => {
      const { code } = (await a.http('POST', '/api/rooms', { game: 'domino', stake: 50 })).body
      const { matchId } = (await b.http('POST', `/api/rooms/${code}/join`, {})).body
      await w.ready(matchId, a, b)
      await w.playOut(matchId, [a, b])
      expect(await zeroSum(matchId)).toBe(0)
      expect((await w.balance(a)) + (await w.balance(b))).toBe(2000)
    }),
  )
  const { rows } = await w.pool.query(
    'select w.user_id from wallets w join wallet_entries e using (user_id) where w.balance <> 10 group by 1, w.balance having sum(e.amount) <> w.balance',
  )
  expect(rows).toEqual([])
}, 30_000)
