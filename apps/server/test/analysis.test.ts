import type { AnalysisState, Seat } from '@domino/contracts'
import {
  classicDraw,
  type Dice,
  FULL_SET,
  type GameEvent,
  type GameState,
  longNardy,
  type NardyEvent,
} from '@domino/engine'
import { describe, expect, it } from 'vitest'
import * as domino from '../src/modules/analysis/domino.ts'
import * as nardy from '../src/modules/analysis/nardy.ts'
import { randomFrom, shuffle } from '../src/modules/analysis/random.ts'
import { type Job, review } from '../src/modules/analysis/review.ts'
import { chooseBotMove } from '../src/modules/bot/domino.ts'
import { chooseNardyMove } from '../src/modules/bot/nardy.ts'
import { startWorld, type World } from './harness.ts'

const w: World = await startWorld()
type P = Awaited<ReturnType<World['player']>>

const bits = (tiles: string[]) => tiles.reduce((sum, t) => sum | (1 << FULL_SET.indexOf(t)), 0)
function dealBy(name: string): string[] {
  const order = FULL_SET.map((_, i) => i)
  shuffle(order, randomFrom(name))
  return order.map((i) => FULL_SET[i] as string)
}
/** Партия двух ботов в домино. */
function botGame(tiles: string[]) {
  let state: GameState = classicDraw.deal(tiles)
  const events: GameEvent[] = []
  const hands: string[][] = []
  while (!state.result) {
    const move = chooseBotMove(classicDraw.viewFor(state, state.turn))
    if (!move) throw new Error('Нет хода')
    hands[events.length] = state.hands[state.turn === 0 ? 1 : 0]
    const next = classicDraw.apply(state, state.turn, move)
    events.push(...next.events)
    state = next.state
  }
  return { events, hands }
}

describe('быстрый расчёт', () => {
  it('доигрывает домино по тем же правилам, что и сервер', () => {
    for (let n = 0; n < 300; n++) {
      let state = classicDraw.deal(dealBy(`rules${n}`))
      state = classicDraw.apply(state, state.turn, classicDraw.legal(state, state.turn)[0] as never).state
      const table = {
        left: state.chain[0]?.left as number,
        right: state.chain.at(-1)?.right as number,
        hands: state.hands.map(bits) as [number, number],
        boneyard: state.boneyard.map((t) => FULL_SET.indexOf(t)),
        turn: state.turn,
      }
      while (!state.result) {
        const legal = classicDraw.legal(state, state.turn)
        const [left, right] = [state.chain[0]?.left as number, state.chain.at(-1)?.right as number]
        const move = domino.choose(bits(state.hands[state.turn]), left, right)
        const command = move && {
          type: 'play' as const,
          tile: FULL_SET[move.tile] as string,
          end: move.toLeft ? ('left' as const) : ('right' as const),
        }
        // Выбранный ход законен, а без хода правила велят добирать или пропускать.
        if (command) expect(legal).toContainEqual(command)
        state = classicDraw.apply(state, state.turn, command ?? (legal[0] as never)).state
      }
      const { winner } = state.result
      expect(domino.playOut(table)).toBe(winner === null ? 0.5 : winner === 0 ? 1 : 0)
    }
  })

  it('представляет руку соперника только по тому, что видел игрок', () => {
    const random = randomFrom('guess')
    let sure = 0
    for (let n = 0; n < 300; n++) {
      const tiles = dealBy(`hands${n}`)
      const { events, hands } = botGame(tiles)
      for (const d of domino.decisionsOf(tiles, events, 0)) {
        const real = bits(hands[d.seq] as string[])
        const guesses = Array.from({ length: 12 }, () => domino.guessHand(d, random))
        for (const guess of guesses) {
          expect(guess & ~d.unseen).toBe(0)
          expect(domino.countBits(guess)).toBe(domino.countBits(real))
        }
        // Все известные запреты верны и для настоящей руки.
        const last = d.known.at(-1)
        if (last?.type === 'passed') {
          expect(real & last.ends).toBe(0)
          expect(guesses.every((g) => (g & last.ends) === 0)).toBe(true)
          sure++
        }
      }
    }
    expect(sure).toBeGreaterThan(10)
  })
})

describe('разбор', () => {
  it('находит ход, который сразу выигрывает, и не раскрывает чужих костей', () => {
    const tiles = dealBy('review')
    const { events } = botGame(tiles)
    const job: Job = { game: 'domino', matchId: 'm', seat: 0, tiles, events }
    const result = review(
      job,
      () => {},
      () => {},
    )
    expect(
      review(
        job,
        () => {},
        () => {},
      ),
    ).toEqual(result)
    const mine = events.flatMap((e, seq) => (e.type === 'played' && e.seat === 0 ? [seq] : []))
    expect(result.moves.map((m) => m.seq)).toEqual(mine)
    const own = new Set([
      ...classicDraw.deal(tiles).hands[0],
      ...events.flatMap((e) => (e.type === 'drew' && e.seat === 0 ? e.tiles : [])),
    ])
    const shown = JSON.stringify(result).match(/\d-\d/g) ?? []
    expect(shown.length).toBeGreaterThan(0)
    expect(shown.every((t) => own.has(t))).toBe(true)
    for (const m of result.moves) {
      expect(m.bestChance).toBeGreaterThanOrEqual(m.chance)
      expect(m.grade === null).toBe(m.chance === 0 && m.bestChance === 0)
    }
  })

  it('победный ход оценивает в сто процентов', () => {
    // Последняя кость подходит к концу: после неё партия выиграна.
    for (let n = 0; n < 60; n++) {
      const tiles = dealBy(`win${n}`)
      const { events } = botGame(tiles)
      const last = events.at(-1)
      if (last?.type !== 'played') continue
      const d = domino.decisionsOf(tiles, events, last.seat).at(-1) as domino.Decision
      if (domino.countBits(d.hand) > 1) continue
      const totals = [{ wins: 0, stuck: 0 }]
      domino.tryOut(d, domino.optionsOf(d).slice(0, 1), 50, randomFrom('w'), totals)
      expect(totals[0]?.wins).toBe(50)
      return
    }
    throw new Error('Не нашлось партии, где выложились')
  })

  it('в нардах сравнивает ход с другими и видит выигрыш', () => {
    const random = randomFrom('nardy')
    const die = () => 1 + Math.floor(random() * 6)
    const opened = longNardy.start([[6, 3]], [die(), die()])
    let { state } = opened
    const events: NardyEvent[] = [...opened.events]
    while (!state.result) {
      const view = longNardy.viewFor(state, state.turn)
      const move = (view.canMove && chooseNardyMove(view)) || { type: 'pass' as const }
      const next = longNardy.apply(state, state.turn, move)
      events.push(...next.events)
      state = next.state
      if (state.result) break
      const rolled = longNardy.roll(state, [die(), die()] as Dice)
      events.push(...rolled.events)
      state = rolled.state
    }
    const seat = state.result.winner as Seat
    const seen: number[] = []
    const result = review(
      { game: 'nardy', matchId: 'n', seat, events },
      (done) => seen.push(done),
      () => {},
    )
    const moved = events.flatMap((e, seq) => (e.type === 'moved' && e.seat === seat ? [seq] : []))
    expect(result.moves.map((m) => m.seq)).toEqual(moved)
    expect(seen).toEqual(moved.map((_, i) => i))
    expect(result.accuracy).toBeGreaterThan(50)
    for (const m of result.moves) expect(m.bestChance).toBeGreaterThanOrEqual(m.chance)
    const last = nardy.decisionsOf(events, seat).at(-1) as nardy.Decision
    expect(nardy.compare(last.state, last.after, () => {})[0]?.chance).toBe(1)
  })
})

// ---- через сервер

const state = async (p: P, id: string, method = 'GET') =>
  (await p.http(method, `/api/matches/${id}/analysis`)) as {
    status: number
    body: AnalysisState & { code?: string }
  }
async function ready(p: P, id: string) {
  for (let i = 0; i < 400; i++) {
    const { body } = await state(p, id)
    if (body.status !== 'running') return body
    await new Promise((r) => setTimeout(r, 100))
  }
  throw new Error('Разбор не закончился')
}
/** Сыгранная до конца партия с ботом. */
async function played(p: P, game: 'domino' | 'nardy' = 'domino') {
  const { body } = await p.http('POST', '/api/matches/bot', { game })
  await w.ready(body.matchId, p)
  await w.playOut(body.matchId, [p])
  return body.matchId as string
}
const giveDays = (p: P, days: number) =>
  w.pool.query(
    `insert into plus_access (user_id, valid_until, source) values ($1, now() + $2 * interval '1 day', 'manual')
     on conflict (user_id) do update set valid_until = excluded.valid_until`,
    [p.me.id, days],
  )

// Разбор нард считается около десяти секунд, а на занятом компьютере дольше.
describe('заказ разбора', { timeout: 60_000 }, () => {
  it('только с подпиской: без неё закрыты и заказ, и готовый', async () => {
    const [a, b] = [await w.player(), await w.player()]
    const first = await played(a)
    const refused = { status: 403, body: { code: 'PLUS_REQUIRED' } }
    const locked = (ready: boolean) => ({ status: 200, body: { status: 'locked', ready } })
    expect(await state(a, first)).toEqual(expect.objectContaining(locked(false)))
    expect(await state(a, first, 'POST')).toMatchObject(refused)

    await giveDays(a, 5)
    expect((await state(a, first, 'POST')).status).toBe(200)
    expect(await ready(a, first)).toMatchObject({
      status: 'ready',
      quota: { left: 19, limit: 20 },
      analysis: { game: 'domino' },
    })
    // Чужую партию не видно ни до, ни после разбора.
    expect((await state(b, first)).status).toBe(404)
    expect((await state(b, first, 'POST')).status).toBe(404)

    // Срок вышел: разбор закрыт, но не удалён, и с новой подпиской открывается сразу.
    await giveDays(a, -1)
    expect(await state(a, first)).toEqual(expect.objectContaining(locked(true)))
    expect(await state(a, first, 'POST')).toMatchObject(refused)
    await giveDays(a, 5)
    expect((await state(a, first)).body).toMatchObject({ status: 'ready', analysis: { game: 'domino' } })
  })

  it('двадцать в день: предел считает и те, что ещё в очереди', async () => {
    const a = await w.player()
    await giveDays(a, 5)
    const [first, second, third] = [await played(a), await played(a), await played(a)]
    await state(a, first, 'POST')
    await ready(a, first)
    // Ещё восемнадцать сегодняшних разборов: место остаётся одно.
    await w.pool.query(
      `insert into match_analysis (match_id, seat, engine_version, result)
       select match_id, seat, 100 + n, result from match_analysis, generate_series(1, 18) n where match_id = $1`,
      [first],
    )
    expect((await state(a, second)).body).toMatchObject({ quota: { left: 1 } })
    const orders = await Promise.all([second, third].map((id) => state(a, id, 'POST')))
    expect(orders.map((o) => o.body.code).filter(Boolean)).toEqual(['ANALYSIS_LIMIT'])
  })

  it('нарды тоже, а идущую партию нельзя', async () => {
    const a = await w.player()
    await giveDays(a, 5)
    const id = await played(a, 'nardy')
    await state(a, id, 'POST')
    const result = await ready(a, id)
    expect(result).toMatchObject({ status: 'ready', analysis: { game: 'nardy' } })
    const { body } = await a.http('POST', '/api/matches/bot', { game: 'domino' })
    await w.ready(body.matchId, a)
    expect((await state(a, body.matchId, 'POST')).status).toBe(404)
    // Сдался, не сделав хода: разбирать нечего.
    await a.emit('match:resign', { matchId: body.matchId })
    await a.wait('match:finished', (f) => f.matchId === body.matchId)
    const early = await state(a, body.matchId, 'POST')
    expect([200, 409]).toContain(early.status)
    // Удаление аккаунта убирает разборы.
    expect((await a.http('DELETE', '/api/me', { password: 'kettle-on-tuesday' })).status).toBe(200)
    expect((await w.pool.query('select 1 from match_analysis where match_id = $1', [id])).rowCount).toBe(0)
  })

  it('один подписчик занимает не больше трёх мест в очереди', async () => {
    const [a, b] = [await w.player(), await w.player()]
    for (const p of [a, b]) await giveDays(p, 5)
    const ids = [await played(a, 'nardy'), await played(a), await played(a), await played(a)]
    const orders = await Promise.all(ids.map((id) => state(a, id, 'POST')))
    expect(orders.map((o) => o.body.code).filter(Boolean)).toEqual(['ANALYSIS_BUSY'])
    expect((await state(b, await played(b), 'POST')).status).toBe(200)
    // Место освобождает первый же готовый.
    await Promise.any(ids.filter((_, i) => orders[i]?.status === 200).map((id) => ready(a, id)))
    const left = ids[orders.findIndex((o) => o.status !== 200)] as string
    expect((await state(a, left, 'POST')).status).toBe(200)
  })

  it('неудача попытку не тратит', async () => {
    const a = await w.player()
    await giveDays(a, 5)
    const id = await played(a)
    // Испорченная раздача: расчёт падает.
    const { rows } = await w.pool.query('select deal_tiles from matches where id = $1', [id])
    await w.pool.query('update matches set deal_tiles = $2 where id = $1', [id, ['0-0']])
    await state(a, id, 'POST')
    expect(await ready(a, id)).toMatchObject({ status: 'failed', quota: { left: 20 } })
    await w.pool.query('update matches set deal_tiles = $2 where id = $1', [id, rows[0].deal_tiles])
    await state(a, id, 'POST')
    expect(await ready(a, id)).toMatchObject({ status: 'ready' })
  })
})
