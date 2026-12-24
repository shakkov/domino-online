import { type Game, levelStep, type MatchMode, type NoRewardReason, type Period } from '@domino/contracts'
import type { GameEvent, NardyEvent } from '@domino/engine'
import { uuidv7 } from 'uuidv7'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { HIDDEN, hiddenBy, type Moment, move } from '../src/modules/progress/counters.ts'
import { type Facts, factsOf } from '../src/modules/progress/facts.ts'
import { levelOf, startOf } from '../src/modules/progress/levels.ts'
import { measure, type Played } from '../src/modules/progress/metrics.ts'
import { bracketOf, newSet, startOf as weekOf } from '../src/modules/progress/quests.ts'
import { REWARDS } from '../src/modules/progress/rewards.ts'
import { startWorld, type World } from './harness.ts'

const w: World = await startWorld()
type P = Awaited<ReturnType<World['player']>>

const progress = async (p: P) => (await p.http('GET', '/api/progress')).body
const bonus = (p: P) => p.http('POST', '/api/me/bonus')
const relief = (p: P) => p.http('POST', '/api/me/relief')
const entries = async (p: P, kind: string) =>
  (
    await w.pool.query(
      'select amount, item, idempotency_key from wallet_entries where user_id = $1 and kind = $2 order by id',
      [p.me.id, kind],
    )
  ).rows
const settled = async (p: P) => {
  const { rows } = await w.pool.query(
    `select w.balance::int, (select sum(amount)::int from wallet_entries e where e.user_id = w.user_id) total
     from wallets w where user_id = $1`,
    [p.me.id],
  )
  expect(rows[0].balance).toBe(rows[0].total)
  return rows[0].balance as number
}
const setXp = (p: P, xp: number) =>
  w.pool.query(
    `insert into player_progress (user_id, xp, level) values ($1, $2, $3)
     on conflict (user_id) do update set xp = $2, level = $3`,
    [p.me.id, xp, levelOf(xp)],
  )
type Goal = [id: string, target: number]
/** Задания, которые нужны проверке, по местам с первого. На остальных местах недостижимая цель. */
const setQuests = async (p: P, daily: Goal[], weekly: Goal[] = []) => {
  await progress(p)
  await w.pool.query('update player_quests set target = 9999 where user_id = $1', [p.me.id])
  for (const [period, goals] of Object.entries({ d: daily, w: weekly }))
    for (const [i, [id, target]] of goals.entries())
      await w.pool.query(
        'update player_quests set quest_id = $1, target = $2 where user_id = $3 and period = $4 and slot = $5',
        [id, target, p.me.id, period, i + 1],
      )
}
const { series: SERIES, hidden } = REWARDS.achievements
/** Все достижения уже взяты: проверке нужны только партии, задания и уровни. */
const noTiers = async (...players: P[]) => {
  for (const p of players)
    for (const [id, tier] of [
      ...SERIES.map((s) => [s.id, s.tiers.length]),
      ...hidden.ids.map((h) => [h.id, 1]),
    ])
      await w.pool.query(
        'insert into player_achievements (user_id, series, tier, done_at, rewarded) values ($1, $2, $3, now(), true)',
        [p.me.id, id, tier],
      )
}
/** Игроки без достижений и с недостижимыми заданиями. */
const plain = async (count: number) => {
  const players = await Promise.all(Array.from({ length: count }, () => w.player()))
  await noTiers(...players)
  for (const p of players) await setQuests(p, [])
  return players as [P, P, P]
}

type Finished = {
  game?: Game
  mode?: MatchMode
  winner?: 0 | 1 | null
  reason?: string
  moves?: [number, number]
  /** Партия сыграна до появления наград: строка есть, что в ней было, не посчитано. */
  past?: string
}
/** Законченная партия прямо в базе. Награду за неё сервер добирает сам, как после своего падения. */
async function insert(a: P, b: P | null, m: Finished = {}) {
  const { game = 'domino', winner = 0, reason = 'out', moves = [5, 5], past } = m
  const id = uuidv7()
  const at = past ? new Date(past) : new Date()
  const client = await w.pool.connect()
  try {
    await client.query('begin')
    await client.query(
      `insert into matches (id, game, mode, status, stake, deal_secret, deal_hash, starts_at, reason, winner_seat, finished_at, rewarded_at)
       values ($1, $2, $3, 'finished', 0, 's', 'h', now(), $4, $5, $6, $7)`,
      [id, game, m.mode ?? (b ? 'room' : 'bot'), reason, winner, at, past ? at : null],
    )
    for (const [seat, p] of [a, b].entries()) {
      await client.query(
        'insert into match_players (match_id, seat, user_id, reserve_ms, active) values ($1, $2, $3, 1, false)',
        [id, seat, p?.me.id ?? null],
      )
      const event =
        game === 'domino'
          ? { type: 'played', seat, tile: '1-2', end: 'right' }
          : { type: 'moved', seat, moves: [] }
      await client.query(
        `insert into match_events (match_id, seq, seat, type, payload)
         select $1, n * 2 + $2::int, $2::int, $4, $5::jsonb from generate_series(1, $3::int) n`,
        [id, seat, moves[seat], event.type, event],
      )
      if (past && p)
        await client.query(
          'insert into match_rewards (match_id, user_id, opponent_id, day, xp) values ($1, $2, $3, $4, 0)',
          [id, p.me.id, (seat ? a : b)?.me.id ?? null, past.slice(0, 10)],
        )
    }
    await client.query('commit')
  } finally {
    client.release()
  }
  return id
}
async function finished(a: P, b: P | null, m: Finished = {}) {
  const id = await insert(a, b, m)
  const [mine] = await Promise.all(
    [a, b].filter((p) => p !== null).map((p) => p.wait('progress:updated', (u) => u.matchId === id)),
  )
  if (!mine) throw new Error('Нет ответа')
  return { id, mine, theirs: b?.seen['progress:updated']?.find((u) => u.matchId === id) }
}
const tiersOf = async (p: P) =>
  (
    await w.pool.query(
      `select series || ' ' || tier as t, rewarded from player_achievements where user_id = $1 order by 1`,
      [p.me.id],
    )
  ).rows as { t: string; rewarded: boolean }[]
const counters = async (p: P) =>
  Object.fromEntries(
    (await w.pool.query('select metric, value from player_counters where user_id = $1', [p.me.id])).rows.map(
      (r) => [r.metric, r.value],
    ),
  )

afterEach(() => {
  vi.useRealTimers()
})
/** Часы сервера: он работает в этом же процессе. */
const at = (time: string | number) => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date(time) })
}
const DAY = 24 * 60 * 60_000
const tomorrow = () => (Math.floor(Date.now() / DAY) + 1) * DAY

const FACTS: Facts = {
  ...{ game: 'domino', mode: 'room', outcome: 'win', natural: true, skin: false, revenge: false, doubles: 0 },
  ...{ drawn: 0, last: null, fish: false, rivalPips: 0, rivalTiles: 0 },
  ...{ mars: false, off: 0, rivalDoubles: 0, doublesRow: 0, fours: 0, wall: false, rivalLeft: 0 },
}
const game = (facts: Partial<Facts> = {}, rest: Partial<Played> = {}): Played => ({
  ...{ day: '2026-12-24', opponentId: 'x', reason: null, facts: { ...FACTS, ...facts } },
  ...rest,
})

describe('правила без базы', () => {
  it('уровни: 50 + 14 за каждый следующий, после двухсотого звёзды по 3 000', () => {
    expect([1, 2, 3, 199, 200, 201].map(levelStep)).toEqual([50, 64, 78, 2822, 3000, 3000])
    expect([0, 49, 50, 113, 114, 1129, 1130].map(levelOf)).toEqual([1, 1, 2, 2, 3, 10, 11])
    for (let n = 1; n < 230; n++) {
      expect(startOf(n + 1) - startOf(n)).toBe(levelStep(n))
      expect([levelOf(startOf(n)), levelOf(startOf(n + 1) - 1)]).toEqual([n, n])
    }
    expect(startOf(200)).toBe(285_764)
  })

  it('каталог: 22 дневных, 17 недельных, 41 цепочка и 12 скрытых', () => {
    expect([REWARDS.daily, REWARDS.weekly].map((s) => s.quests.length)).toEqual([22, 17])
    expect([SERIES.length, SERIES.flatMap((s) => s.tiers).length, hidden.ids.length]).toEqual([41, 282, 12])
    expect(Object.keys(HIDDEN).sort()).toEqual(hidden.ids.map((h) => h.id).sort())
  })

  it('набор зависит только от игрока и дня, без повторов и без заброшенной игры', () => {
    const who = { userId: 'u', period: 'd' as Period, startsOn: '2026-12-24', bracket: 1 }
    const both = new Set<Game>(['domino', 'nardy'])
    expect(newSet({ ...who, games: both })).toEqual(newSet({ ...who, games: both }))
    for (const period of ['d', 'w'] as const) {
      const rules = (period === 'd' ? REWARDS.daily : REWARDS.weekly).quests
      const seen = new Set<string>()
      for (let i = 0; i < 400; i++) {
        const set = newSet({ ...who, period, startsOn: `day${i}`, games: both })
        const mine = set.map((q) => rules.find((r) => r.id === q.questId))
        expect(new Set(mine.map((r) => r?.like ?? r?.metric)).size).toBe(set.length)
        for (const [n, q] of set.entries()) expect(q.target).toBe(mine[n]?.targets[1])
        for (const q of set) seen.add(q.questId)
        const nardy = newSet({ ...who, period, startsOn: `day${i}`, games: new Set<Game>(['nardy']) })
        expect(nardy.some((q) => rules.find((r) => r.id === q.questId)?.game === 'domino')).toBe(false)
      }
      expect(seen.size).toBe(rules.length)
    }
  })

  it('цели растут и с уровнем, и с числом партий в день: берётся меньшее', () => {
    const daily = (n: number) => Array<number>(60).fill(n)
    expect(bracketOf(1, daily(20))).toBe(0)
    expect(bracketOf(200, [])).toBe(0)
    expect([4, 6, 20].map((n) => bracketOf(200, daily(n)))).toEqual([1, 2, 3])
    expect([10, 40, 99].map((level) => bracketOf(level, daily(20)))).toEqual([1, 2, 2])
  })

  it('неделя начинается в понедельник', () => {
    expect(['2026-12-20', '2026-12-21', '2026-12-27', '2027-01-01'].map((d) => weekOf('w', d))).toEqual([
      ...['2026-12-14', '2026-12-21', '2026-12-21', '2026-12-28'],
    ])
  })

  it('домино: дубли, добор, последняя кость и что осталось у соперника', () => {
    const events: GameEvent[] = [
      { type: 'played', seat: 0, tile: '6-6', end: 'right' },
      { type: 'drew', seat: 1, count: 3, tiles: [] },
      { type: 'played', seat: 1, tile: '6-1', end: 'right' },
      { type: 'drew', seat: 0, count: 1, tiles: [] },
      { type: 'played', seat: 0, tile: '0-0', end: 'left' },
    ] as GameEvent[]
    const match = {
      ...{ game: 'domino' as const, mode: 'ranked' as const, reason: 'out', winnerSeat: 0 as const },
      state: { hands: [[], ['5-5', '1-2']] } as never,
    }
    const side = { skin: true, revenge: false }
    expect(factsOf(match, events, { ...side, seat: 0 })).toEqual({
      ...{ ...FACTS, mode: 'ranked', skin: true, doubles: 2, drawn: 1, last: '0-0' },
      ...{ rivalPips: 13, rivalTiles: 2 },
    })
    expect(factsOf(match, events, { ...side, seat: 1 })).toMatchObject({
      ...{ outcome: 'loss', doubles: 0, drawn: 3, last: null, rivalPips: 0, rivalTiles: 0 },
    })
    // Соперник ушёл: чем закончилась партия, не считается.
    expect(factsOf({ ...match, reason: 'resign' }, events, { ...side, seat: 0 })).toMatchObject({
      ...{ outcome: 'win', natural: false, last: null, fish: false },
    })
  })

  it('нарды: шесть пунктов подряд, четыре шашки за ход, дубли подряд и марс', () => {
    const roll = (seat: 0 | 1, a: number, b: number) => ({ type: 'rolled', seat, n: 1, dice: [a, b] })
    const step = (from: number, die: number) => ({ from, die })
    const events = [
      roll(0, 1, 1),
      { type: 'moved', seat: 0, moves: [1, 2, 3, 4, 5].map((n) => step(0, n)) },
      roll(1, 2, 2),
      roll(0, 6, 6),
      { type: 'moved', seat: 0, moves: Array(4).fill(step(18, 6)) },
      roll(0, 3, 2),
    ] as NardyEvent[]
    const match = {
      ...{ game: 'nardy' as const, mode: 'room' as const, reason: 'out', winnerSeat: 0 as const },
      state: { off: [15, 0], result: { mars: true } } as never,
    }
    expect(factsOf(match, events, { seat: 0, skin: false, revenge: true })).toEqual({
      ...{ ...FACTS, game: 'nardy', revenge: true, doubles: 2, doublesRow: 2, rivalDoubles: 1 },
      ...{ wall: true, off: 4, fours: 1, mars: true, rivalLeft: 15 },
    })
    expect(factsOf(match, events, { seat: 1, skin: false, revenge: false })).toMatchObject({
      ...{ outcome: 'loss', wall: false, off: 0, mars: false, doubles: 1, rivalLeft: 0 },
    })
  })

  it('задания: свои партии, серии и дни', () => {
    const lost = { outcome: 'loss' as const }
    const list = [
      game({ mode: 'bot' }, { opponentId: null }),
      game({ doubles: 3, rivalPips: 9 }),
      game(lost, { reason: 'own_exit' }),
      game({ game: 'nardy', off: 15, doubles: 2 }, { opponentId: 'y' }),
      game({ rivalPips: 7, natural: false }, { reason: 'same_opponent' }),
      game({ ...lost, rivalPips: 50 }, { day: '2026-12-25' }),
      game({}, { day: '2026-12-25', opponentId: 'y' }),
    ]
    const all = (metrics: string) =>
      Object.fromEntries(metrics.split(' ').map((m) => [m, measure(m, list, 2)]))
    expect(all('a_any a_w a_d a_n a_dw a_nw a_dd a_nd a_off a_pips a_both a_row dq day bothd')).toEqual({
      ...{ a_any: 5, a_w: 4, a_d: 4, a_n: 1, a_dw: 3, a_nw: 1, a_dd: 3, a_nd: 2, a_off: 15, a_pips: 9 },
      ...{ a_both: 1, a_row: 3, dq: 2, day: 2, bothd: 1 },
    })
    expect(all('h_any h_w h_d h_n h_dw h_nw h_opp h_run')).toEqual({
      ...{ h_any: 4, h_w: 3, h_d: 3, h_n: 1, h_dw: 2, h_nw: 1, h_opp: 2, h_run: 1 },
    })
  })

  it('счётчики: серии, лучший день, обе игры, пять дней недели, бот отдельно', () => {
    const values = new Map<string, number>()
    const week: Played[] = []
    const play = (p: Played) => {
      if (p.facts.mode !== 'bot' && p.reason === null) week.push(p)
      move(values, { match: p, week, lastDay: null })
    }
    play(game({ mode: 'bot' }))
    expect(Object.fromEntries(values)).toEqual({ bw: 1 })
    play(game())
    play(game({ game: 'nardy', mars: true }))
    play(game({ game: 'nardy', mars: true }))
    expect(Object.fromEntries(values)).toMatchObject({
      hg: 3,
      hw: 3,
      st: 3,
      mxw: 3,
      day: 1,
      both: 1,
      marsRun: 2,
    })
    // Незасчитанная победа ничего не меняет, незасчитанное поражение обрывает серию.
    play(game({}, { reason: 'same_opponent' }))
    expect(values.get('run')).toBe(3)
    play(game({ outcome: 'loss' }, { reason: 'own_exit' }))
    expect([values.get('run'), values.get('st'), values.get('lost'), values.get('hg')]).toEqual([0, 3, 0, 3])
    for (const day of ['25', '26', '27', '28']) play(game({}, { day: `2026-12-${day}` }))
    expect(Object.fromEntries(values)).toMatchObject({ day: 5, wk5: 1, st: 4, mxw: 3 })
  })

  it('каждое скрытое достижение открывается своим условием', () => {
    const before = new Map([
      ['marsRun', 1],
      ['lost', 3],
    ])
    const open = (p: Played, m: Partial<Moment> = {}, values = new Map<string, number>()) =>
      hiddenBy({ match: p, week: [p], lastDay: null, ...m }, values)
    expect(open(game())).toEqual([])
    expect(open(game({ last: '0-0', outcome: 'loss' }))).toEqual(['zero'])
    expect(open(game({ drawn: 8 }))).toEqual(['deep'])
    expect(open(game({ rivalTiles: 7, rivalPips: 70 }))).toEqual(['heap', 'seventy'])
    expect(open(game({ game: 'nardy', doublesRow: 3, rivalLeft: 1 }))).toEqual(['triple', 'last_checker'])
    expect(open(game({ game: 'nardy', mars: true }), {}, before)).toEqual(['double_mars', 'phoenix'])
    expect(open(game({ outcome: 'draw' }))).toEqual(['draw'])
    const ten = Array.from({ length: 10 }, (_, i) => game({}, { opponentId: `r${i}` }))
    expect(open(game({}, { opponentId: 'r9' }), { week: ten })).toEqual(['ten_rivals'])
    expect(open(game({}, { day: '2027-01-01' }), { lastDay: '2026-12-02' })).toEqual(['new_year', 'return'])
    expect(open(game({ mode: 'bot', last: '0-0' }))).toEqual([])
    expect(open(game({ last: '0-0' }, { reason: 'same_opponent' }))).toEqual([])
  })
})

describe('ежедневный бонус', () => {
  it('двойное нажатие и две вкладки дают один бонус', async () => {
    const p = await w.player()
    expect((await progress(p)).bonus).toEqual({
      available: true,
      step: 0,
      amounts: [30, 40, 50, 60, 70, 80, 120],
    })
    const all = await Promise.all(Array.from({ length: 8 }, () => bonus(p)))
    expect(all.map((r) => r.body.granted).sort((a, b) => a - b)).toEqual([0, 0, 0, 0, 0, 0, 0, 30])
    // Первый бонус это ещё и ступень достижения: 20 монет и 30 опыта.
    expect(
      all.every((r) => r.body.balance === 1050 && !r.body.bonus.available && r.body.bonus.step === 1),
    ).toBe(true)
    await p.wait('wallet:balance', (m) => m.balance === 1050)
    expect(await p.wait('progress:updated')).toMatchObject({
      ...{ matchId: null, xp: 0, coins: 20, levelBefore: 1, levelAfter: 1 },
      achievements: [{ series: 'bonus', tier: 1, target: 1, coins: 20, xp: 30 }],
    })
    expect(await progress(p)).toMatchObject({ xp: 30, bonus: { available: false, step: 1 } })
    expect(await entries(p, 'daily_bonus')).toHaveLength(1)
    expect((await entries(p, 'achievement')).map((e) => e.item)).toEqual(['bonus:1'])
    expect(await settled(p)).toBe(1050)
  })

  it('день меняется в полночь по UTC, шаги идут по кругу, пропуск ничего не сбрасывает', async () => {
    const p = await w.player()
    const midnight = tomorrow()
    at(midnight - 1000)
    expect((await bonus(p)).body.granted).toBe(30)
    expect((await bonus(p)).body.granted).toBe(0)
    const before = await progress(p)
    expect(before.daily.resetsAt).toBe(new Date(midnight).toISOString())
    at(midnight)
    const after = await progress(p)
    expect(after.bonus).toMatchObject({ available: true, step: 1 })
    expect(new Date(after.daily.resetsAt).getTime()).toBe(midnight + DAY)
    expect((await bonus(p)).body.granted).toBe(40)
    const granted = []
    // Со второго раза через день.
    for (let day = 2; day <= 14; day += 2) {
      at(midnight + day * DAY - 1)
      granted.push((await bonus(p)).body.granted)
    }
    expect(granted).toEqual([50, 60, 70, 80, 120, 30, 40])
    expect((await entries(p, 'achievement')).map((e) => e.item)).toEqual(['bonus:1', 'bonus:2'])
    await settled(p)
  })

  it('покупка одновременно с бонусом не теряет монеты', async () => {
    for (let round = 0; round < 4; round++) {
      const p = await w.player()
      await p.http('POST', '/api/topups', { amount: 9000, clientKey: crypto.randomUUID() })
      const [bought, got] = await Promise.all([
        p.http('POST', '/api/shop/tile/birch/purchase', { price: 7000 }),
        bonus(p),
      ])
      expect([bought.status, got.body.granted]).toEqual([200, 30])
      // По ступени за бонус и за предмет, вместе 60 опыта: второй уровень.
      expect(await settled(p)).toBe(3000 + 30 + 20 + 20 + 50)
      expect(await progress(p)).toMatchObject({ level: 2, xp: 10 })
    }
  })
})

describe('начисление за партию', () => {
  it('настоящая партия: опыт, задания и монеты обоим, ставка отдельно', async () => {
    const [a, b] = await plain(2)
    for (const p of [a, b])
      await setQuests(p, [
        ['d_any', 1],
        ['win', 1],
        ['h_win', 1],
      ])
    const matchId = await w.pair(100, a, b)
    const [first] = await w.playOut(matchId, [a, b])
    const draw = first?.outcome === 'draw'
    const winner = first?.outcome === 'win' ? a : b
    const loser = winner === a ? b : a
    const won = await winner.wait('progress:updated', (u) => u.matchId === matchId)
    const lost = await loser.wait('progress:updated', (u) => u.matchId === matchId)
    if (draw) return expect([won.xp, lost.xp]).toEqual([25, 25])
    // 30 за партию, 20 + 30 + 50 за задания и 20 за весь набор: 150 опыта, третий уровень.
    expect(won).toMatchObject({ xp: 30, reason: null, levelBefore: 1, levelAfter: 3, coins: 220 })
    expect(won.quests.map((q) => [q.period, q.questId, Boolean(q.doneAt)]).slice(0, 3)).toEqual([
      ['d', 'd_any', true],
      ['d', 'win', true],
      ['d', 'h_win', true],
    ])
    expect(won.sets).toEqual([{ period: 'd', coins: 20, xp: 20 }])
    expect(won.items).toEqual([{ kind: 'frame', id: 'bronze' }])
    expect(lost).toMatchObject({ xp: 20, reason: null, levelBefore: 1, levelAfter: 1, coins: 20, items: [] })
    expect(await settled(winner)).toBe(1320)
    expect(await settled(loser)).toBe(920)
    expect(await progress(winner)).toMatchObject({ level: 3, stars: 0, xp: 36, xpNext: 78 })
    expect((await winner.http('GET', '/api/me')).body.level).toBe(3)
    const { items } = (await winner.http('GET', '/api/wallet/entries?kind=reward')).body
    const of = (kind: string) => items.filter((e: { kind: string }) => e.kind === kind)
    expect(
      of('level')
        .map((e: { level: number }) => e.level)
        .sort(),
    ).toEqual([2, 3])
    expect(of('quest').map((e: { quest: object; amount: number }) => [e.quest, e.amount])).toEqual(
      expect.arrayContaining([
        [{ id: 'h_win', target: 1 }, 50],
        [{ id: 'd', target: 3 }, 20],
      ]),
    )
    // Что было в партии, посчитано по её настоящей записи.
    const { rows } = await w.pool.query(
      `select facts, (select pips from match_players p where p.match_id = r.match_id and p.user_id <> r.user_id) pips
       from match_rewards r where match_id = $1 and user_id = $2`,
      [matchId, winner.me.id],
    )
    expect(rows[0].facts).toMatchObject({ game: 'domino', mode: 'ranked', outcome: 'win', natural: true })
    expect(rows[0].facts.rivalPips).toBe(rows[0].pips)
  })

  it('нарды до конца: выброшены все 15 шашек', async () => {
    const [a, b] = await plain(2)
    const matchId = await w.pair(50, a, b, 'nardy')
    await w.playOut(matchId, [a, b])
    await a.wait('progress:updated', (u) => u.matchId === matchId)
    const { rows } = await w.pool.query('select facts from match_rewards where match_id = $1', [matchId])
    const winner = rows.map((r) => r.facts as Facts).find((f) => f.outcome === 'win')
    const loser = rows.map((r) => r.facts as Facts).find((f) => f.outcome === 'loss')
    if (!winner || !loser) return expect(rows.map((r) => r.facts.outcome)).toEqual(['draw', 'draw'])
    expect([winner.off, loser.rivalLeft]).toEqual([15, 0])
    expect(winner.rivalLeft).toBe(15 - loser.off)
    expect(winner.mars).toBe(loser.off === 0)
    expect([winner.doubles, winner.rivalDoubles]).toEqual([loser.rivalDoubles, loser.doubles])
  }, 60_000)

  it('скачок через уровни платит за каждый, повтор начисления не платит ничего', async () => {
    const [a, b] = await plain(2)
    await setQuests(a, [
      ['any', 2],
      ['win', 1],
      ['h_win', 1],
    ])
    const { id, mine } = await finished(a, b)
    expect(mine).toMatchObject({ xp: 30, levelBefore: 1, levelAfter: 2, coins: 130 })
    expect(
      mine.quests.filter((q) => q.period === 'd').map((q) => [q.questId, q.progress, !!q.doneAt]),
    ).toEqual([
      ['any', 1, false],
      ['win', 1, true],
      ['h_win', 1, true],
    ])
    const before = await settled(a)
    // Даже если отметка пропала, вторая строка награды не запишется, и транзакция отменится целиком.
    await w.pool.query('update matches set rewarded_at = null where id = $1', [id])
    await new Promise((r) => setTimeout(r, 500))
    expect(await settled(a)).toBe(before)
    expect((await entries(a, 'level')).map((e) => e.item)).toEqual(['2'])
    await w.pool.query('update matches set rewarded_at = now() where id = $1', [id])
    await setXp(a, startOf(5) - 5)
    const next = await finished(a, b, { game: 'nardy', moves: [12, 12] })
    // Второе задание «any» выполнено, это и весь набор: +20 и +20 опыта, +20 и +20 монет.
    expect(next.mine).toMatchObject({ levelBefore: 4, levelAfter: 5, items: [{ kind: 'tile', id: 'sky' }] })
    expect(next.mine.coins).toBe(20 + 20 + 50)
  })

  it('двадцатый уровень даёт 500 монет, после двухсотого идут звёзды', async () => {
    const [a, b] = await plain(2)
    await setXp(a, startOf(20) - 1)
    expect((await finished(a, b)).mine).toMatchObject({ levelAfter: 20, coins: 500 })
    await setXp(a, startOf(201) - 1)
    const { mine } = await finished(a, b)
    expect(mine).toMatchObject({ levelBefore: 200, levelAfter: 201, coins: 50, items: [] })
    expect(await progress(a)).toMatchObject({ level: 200, stars: 1, xp: 29, xpNext: 3000 })
    expect((await a.http('GET', '/api/me')).body.level).toBe(200)
  })

  it('четвёртая партия с тем же соперником не засчитана, с другим засчитана', async () => {
    const [a, b, c] = await plain(3)
    const reasons: (NoRewardReason | null)[] = []
    for (const game of ['domino', 'nardy', 'domino', 'nardy'] as const) {
      const { mine, theirs } = await finished(a, b, { game, winner: 1 })
      reasons.push(mine.reason)
      expect(theirs?.reason).toBe(mine.reason)
      expect(mine.xp).toBe(mine.reason ? 0 : 20)
    }
    expect(reasons).toEqual([null, null, null, 'same_opponent'])
    expect((await finished(a, c, { winner: null, reason: 'blocked' })).mine).toMatchObject({
      reason: null,
      xp: 25,
    })
    expect(await counters(a)).toMatchObject({ hg: 4, opp: 2 })
    expect(await counters(b)).toMatchObject({ hg: 3, hw: 3, oppw: 1 })
  })

  it('уход соперника: победителю только после достаточного числа ходов, ушедшему ничего', async () => {
    const [a, b] = await plain(2)
    const early = await finished(a, b, { reason: 'resign', moves: [3, 4] })
    expect([early.mine.reason, early.theirs?.reason]).toEqual(['too_short', 'own_exit'])
    const nardy = await finished(a, b, { game: 'nardy', reason: 'timeout', moves: [10, 9] })
    expect([nardy.mine.reason, nardy.theirs?.reason]).toEqual(['too_short', 'own_exit'])
    const late = await finished(a, b, { reason: 'disconnect', moves: [4, 4] })
    expect([late.mine.reason, late.mine.xp, late.theirs?.reason, late.theirs?.xp]).toEqual([
      null,
      30,
      'own_exit',
      0,
    ])
    // Сдался сразу после раздачи по-настоящему.
    const matchId = await w.pair(50, a, b)
    await a.emit('match:resign', { matchId })
    expect((await b.wait('progress:updated', (u) => u.matchId === matchId)).reason).toBe('too_short')
    expect((await a.wait('progress:updated', (u) => u.matchId === matchId)).reason).toBe('own_exit')
  })

  it('бот: опыт за первые три, задания идут всегда, задание с людьми не двигается', async () => {
    const [p] = await plain(1)
    await setQuests(p, [
      ['any', 2],
      ['both', 1],
      ['h_any', 2],
    ])
    const xp = []
    for (const game of ['domino', 'domino', 'domino', 'nardy'] as const) {
      const { mine } = await finished(p, null, { game, winner: 1 })
      const moved = mine.quests.filter((q) => q.period === 'd').map((q) => `${q.questId} ${q.progress}`)
      xp.push([mine.xp, mine.reason, moved.join()])
    }
    expect(xp).toEqual([
      [10, null, 'any 1'],
      [10, null, 'any 2'],
      [10, null, ''],
      [0, 'bot_limit', 'both 1'],
    ])
    expect((await progress(p)).daily.items.map((q: { doneAt: string }) => Boolean(q.doneAt))).toEqual([
      true,
      true,
      false,
    ])
  })

  it('партия за минуту до полуночи относится к своему дню', async () => {
    const [a, b] = await plain(2)
    // Граница дня, но не недели.
    const midnight = new Date(tomorrow()).getUTCDay() === 1 ? tomorrow() + DAY : tomorrow()
    at(midnight - 500)
    await setQuests(a, [['any', 5]], [['w_any', 5]])
    await finished(a, b)
    at(midnight)
    const next = await progress(a)
    expect(next.daily.items.every((q: { progress: number }) => q.progress === 0)).toBe(true)
    expect(next.weekly.items[0]).toMatchObject({ questId: 'w_any', progress: 1 })
    await finished(a, b)
    expect((await progress(a)).weekly.items[0].progress).toBe(2)
    const { rows } = await w.pool.query(
      'select day::text, games from player_days where user_id = $1 order by day',
      [a.me.id],
    )
    expect(rows).toEqual([
      { day: new Date(midnight - DAY).toISOString().slice(0, 10), games: 1 },
      { day: new Date(midnight).toISOString().slice(0, 10), games: 1 },
    ])
  })

  it('ошибка начисления не держит выплату, а после перезапуска всё добирается', async () => {
    const [a, b] = await plain(2)
    await w.pool.query('alter table match_rewards rename to match_rewards_off')
    let matchId = ''
    try {
      matchId = await w.pair(100, a, b)
      const [result] = await w.playOut(matchId, [a, b])
      const delta = result?.delta ?? 0
      await expect.poll(() => w.balance(a)).toBe(1000 + delta)
      expect(await w.balance(b)).toBe(1000 - delta)
      await new Promise((r) => setTimeout(r, 300))
      expect(a.last('progress:updated')).toBeUndefined()
    } finally {
      await w.restartWith(async () => {
        await w.pool.query('alter table match_rewards_off rename to match_rewards')
      })
    }
    const rewarded = async () =>
      (await w.pool.query('select xp from match_rewards where match_id = $1', [matchId])).rowCount
    await expect.poll(rewarded).toBe(2)
    expect((await progress(a)).xp).toBeGreaterThan(1)
    await settled(a)
    await settled(b)
  })

  it('удаление аккаунта стирает прогресс, а у соперника остаётся безымянная партия', async () => {
    const [a, b] = [await w.player(), await w.player()]
    const { id } = await finished(a, b)
    await bonus(b)
    const before = await counters(a)
    expect((await b.http('DELETE', '/api/me', { password: 'kettle-on-tuesday' })).status).toBe(200)
    for (const table of [
      ...['player_progress', 'player_quests', 'player_counters', 'player_achievements', 'player_days'],
      ...['player_opponents', 'match_rewards', 'user_items', 'user_equipped'],
    ])
      expect((await w.pool.query(`select 1 from ${table} where user_id = $1`, [b.me.id])).rowCount).toBe(0)
    const { rows } = await w.pool.query(
      'select user_id, opponent_id from match_rewards where match_id = $1',
      [id],
    )
    expect(rows).toEqual([{ user_id: a.me.id, opponent_id: null }])
    expect((await a.http('GET', `/api/matches/${id}`)).body.opponent.kind).toBe('deleted')
    // Разных соперников у оставшегося меньше не стало.
    expect(
      (await w.pool.query('select 1 from player_opponents where user_id = $1', [a.me.id])).rowCount,
    ).toBe(0)
    expect(await counters(a)).toEqual(before)
  })
})

describe('задания', () => {
  it('набор недели: пять наград и общая, дневные считаются в недельном', async () => {
    const [a, b] = await plain(2)
    await setQuests(
      a,
      [['any', 1]],
      [
        ['w_any', 1],
        ['w_win', 1],
        ['w_days', 1],
        ['w_daily', 1],
        ['w_opp', 1],
      ],
    )
    const { mine } = await finished(a, b)
    // Партия 30, дневное 20, пять недельных по 60 и 150 за все: 500 опыта, седьмой уровень с 510. Первый шаг сезона с 350 очков, 40 монет.
    expect(mine.sets).toEqual([{ period: 'w', coins: 100, xp: 150 }])
    expect(mine).toMatchObject({ levelAfter: 6, coins: 20 + 5 * 40 + 100 + 5 * 50 + 40 })
    const keys = (await entries(a, 'quest')).map((e) => e.idempotency_key.split(':').slice(2).join(':'))
    const monday = weekOf('w', new Date().toISOString().slice(0, 10))
    expect(keys.filter((k) => k.startsWith('w')).sort()).toEqual(
      [0, 1, 2, 3, 4, 5].map((slot) => `w:${monday}:${slot}`),
    )
    expect(await counters(a)).toMatchObject({ dq: 1, wq: 5, wa: 1 })
    await settled(a)
    // Вторая партия уже выполненное не платит.
    expect((await finished(a, b)).mine).toMatchObject({ xp: 30, quests: expect.any(Array), sets: [] })
    expect(await entries(a, 'quest')).toHaveLength(7)
  })

  it('замена: одна в день и одна в неделю, выполненное и чужое место не меняются', async () => {
    const [p] = await plain(1)
    const replace = (period: string, slot: number) =>
      p.http('POST', '/api/me/quests/replace', { period, slot })
    await setQuests(p, [['any', 1]])
    await finished(p, null)
    const { daily, weekly } = await progress(p)
    expect([daily.canReplace, weekly.canReplace]).toEqual([true, true])
    expect((await replace('d', 1)).body.code).toBe('QUEST_REPLACE_UNAVAILABLE')
    expect((await replace('d', 4)).body.code).toBe('QUEST_REPLACE_UNAVAILABLE')
    expect((await replace('m', 1)).body.code).toBe('VALIDATION_FAILED')
    // Две вкладки сразу: меняется один раз.
    const both = await Promise.all([replace('d', 2), replace('d', 2)])
    expect(both.map((r) => r.status).sort()).toEqual([200, 409])
    const after = (await progress(p)).daily
    expect(after.canReplace).toBe(false)
    expect(after.items[1].questId).not.toBe(daily.items[1].questId)
    expect([after.items[0], after.items[2]]).toEqual([daily.items[0], daily.items[2]])
    expect((await replace('d', 3)).body.code).toBe('QUEST_REPLACE_UNAVAILABLE')
    expect((await replace('w', 5)).body.canReplace).toBe(false)
    expect((await replace('w', 1)).body.code).toBe('QUEST_REPLACE_UNAVAILABLE')
    // Новое задание сразу учитывает сегодняшнее и готовым не бывает.
    for (const q of [...after.items.slice(1), ...(await progress(p)).weekly.items])
      expect(q.progress).toBeLessThan(q.target)
    await finished(p, null, { game: 'nardy', moves: [12, 12] })
    await settled(p)
  })
})

describe('достижения', () => {
  it('первая победа берёт первые ступени, повтор партии их не платит', async () => {
    const [a, b] = [await w.player(), await w.player()]
    await setQuests(a, [])
    const { mine } = await finished(a, b)
    const first = 'd_dry d_games d_wins day_wins games items opponents rivals_won rooms wins'.split(' ')
    expect(mine.achievements.map((t) => `${t.series} ${t.tier} ${t.coins} ${t.xp}`).sort()).toEqual(
      first.map((id) => `${id} 1 20 30`),
    )
    // 30 за партию и 10 ступеней по 30: 330 опыта, пятый уровень с 284. «items» взята рамкой за третий.
    expect(mine).toMatchObject({ xp: 30, levelAfter: 5, coins: 10 * 20 + 4 * 50 })
    const { series, hidden: found } = (await a.http('GET', '/api/achievements')).body
    expect(series).toHaveLength(41)
    expect(found).toEqual({ found: [], total: 12 })
    expect(series.find((s: { id: string }) => s.id === 'games')).toMatchObject({
      ...{ group: 'Партии', tier: 1, progress: 1, next: 10, doneAt: expect.any(String) },
    })
    expect(series.find((s: { id: string }) => s.id === 'd_fish')).toMatchObject({
      tier: 0,
      next: 1,
      doneAt: null,
    })
    expect(series.find((s: { id: string }) => s.id === 'items')).toMatchObject({ progress: 2 })
    await settled(a)
    const entry = (await a.http('GET', '/api/wallet/entries?kind=reward')).body.items.find(
      (e: { kind: string }) => e.kind === 'achievement',
    )
    expect(entry).toMatchObject({ amount: 20, achievement: { tier: 1, series: expect.any(String) } })
  })

  it('ступень даёт опыт, опыт уровень, уровень предмет, предмет ещё ступень', async () => {
    const [a, b] = await plain(2)
    await w.pool.query(
      `delete from player_achievements where user_id = $1 and series in ('games', 'items')`,
      [a.me.id],
    )
    // До третьего уровня с рамкой не хватает 60: 30 за партию и 30 за первую ступень «games».
    await setXp(a, startOf(3) - 60)
    const { mine } = await finished(a, b)
    expect(mine.achievements.map((t) => t.series)).toEqual(['games', 'items'])
    expect(mine).toMatchObject({ levelBefore: 2, levelAfter: 3, coins: 20 + 20 + 50 })
    expect(await progress(a)).toMatchObject({ level: 3, xp: 30 })
  })

  it('прежние партии пересчитываются один раз: ступени без монет и опыта, серии по порядку', async () => {
    const [a, b] = [await w.player(), await w.player()]
    const balance = await settled(a)
    for (const [i, winner] of [0, 0, 1, 0].entries())
      await insert(a, b, { winner: winner as 0 | 1, past: `2026-11-0${i + 1}T10:00:00Z` })
    await insert(a, b, { game: 'nardy', winner: null, past: '2026-11-04T12:00:00Z' })
    const count = () =>
      w.pool.query('select 1 from match_rewards where user_id = $1 and facts is null', [a.me.id])
    await w.restart()
    await Promise.all([a.connect(), b.connect()])
    await expect.poll(async () => (await count()).rowCount).toBe(0)
    expect(await counters(a)).toMatchObject({ hg: 5, hw: 3, st: 2, day: 4, both: 1, dg: 4, ng: 1, opp: 1 })
    const tiers = await tiersOf(a)
    expect(tiers.map((t) => t.t)).toEqual(expect.arrayContaining(['games 1', 'streak 1', 'draw 1', 'fair 1']))
    expect(tiers.some((t) => t.rewarded)).toBe(false)
    expect(await progress(a)).toMatchObject({ level: 1, xp: 0, pastTiers: tiers.length })
    expect((await progress(a)).daily.items.every((q: { progress: number }) => q.progress === 0)).toBe(true)
    expect(await settled(a)).toBe(balance)
    // Ещё один запуск ничего не добавляет, а новая партия продолжает счёт и платит как обычно.
    await w.restart()
    await Promise.all([a.connect(), b.connect()])
    await new Promise((r) => setTimeout(r, 300))
    expect(await counters(a)).toMatchObject({ hg: 5 })
    await setQuests(a, [])
    const { mine } = await finished(a, b)
    expect(mine.xp).toBe(30)
    expect(await counters(a)).toMatchObject({ hg: 6, hw: 4, st: 2 })
  })
})

describe('помощь и пополнение', () => {
  const poor = async (p: P, left: number) => {
    // Списание через журнал, чтобы баланс сошёлся с ним.
    await w.pool.query('update wallets set balance = $2 where user_id = $1', [p.me.id, left])
    await w.pool.query(
      `insert into wallet_entries (id, user_id, kind, amount, balance_after, idempotency_key) values ($1, $2, 'purchase', $3, $4, $5)`,
      [uuidv7(), p.me.id, left - 1000, left, `test:${uuidv7()}`],
    )
  }

  it('доводит счёт до 200 раз в день и только при пустом счёте', async () => {
    const p = await w.player()
    expect((await progress(p)).relief).toEqual({ available: false, takenToday: false })
    expect(await relief(p)).toMatchObject({ status: 409, body: { code: 'RELIEF_UNAVAILABLE' } })
    await poor(p, 49)
    expect((await progress(p)).relief).toEqual({ available: true, takenToday: false })
    const all = await Promise.all([relief(p), relief(p), relief(p)])
    expect(all.map((r) => r.body.granted).sort((a, b) => a - b)).toEqual([0, 0, 151])
    expect(all.every((r) => r.body.balance === 200)).toBe(true)
    expect((await progress(p)).relief).toEqual({ available: false, takenToday: true })
    expect(await settled(p)).toBe(200)
  })

  it('во время партии помощи нет', async () => {
    const p = await w.player()
    await poor(p, 0)
    const { matchId } = (await p.http('POST', '/api/matches/bot', { game: 'domino' })).body
    expect((await progress(p)).relief.available).toBe(false)
    expect((await relief(p)).body.code).toBe('RELIEF_UNAVAILABLE')
    await w.ready(matchId, p)
    await p.emit('match:resign', { matchId })
    await p.wait('match:finished')
    expect((await relief(p)).body.granted).toBe(200)
  })

  it('пополнение выключено, пока его не включат на сервере', async () => {
    const p = await w.player()
    expect((await p.http('GET', '/api/me')).body.topupEnabled).toBe(true)
    w.config.TOPUP_ENABLED = false
    try {
      await w.restart()
      expect((await p.http('GET', '/api/me')).body.topupEnabled).toBe(false)
      const body = { amount: 500, clientKey: crypto.randomUUID() }
      expect(await p.http('POST', '/api/topups', body)).toMatchObject({
        status: 403,
        body: { code: 'FORBIDDEN' },
      })
      expect(await settled(p)).toBe(1000)
    } finally {
      w.config.TOPUP_ENABLED = true
      await w.restart()
    }
  })
  it('выключенное пополнение списывает тестовые монеты один раз и не во время партии', async () => {
    const [idle, spent, low, never, busy, rival] = await Promise.all(
      Array.from({ length: 6 }, () => w.player()),
    )
    if (!idle || !spent || !low || !never || !busy || !rival) throw new Error('Нет игроков')
    const topup = (p: P, amount: number) =>
      p.http('POST', '/api/topups', { amount, clientKey: crypto.randomUUID() })
    for (const p of [idle, spent, low, busy]) await topup(p, 5000)
    await topup(idle, 200)
    await spent.http('POST', '/api/shop/tile/mint/purchase', { price: 4000 })
    await poor(low, 700)
    const matchId = await w.pair(500, busy, rival)
    w.config.TOPUP_ENABLED = false
    try {
      await w.restart()
      const resets = (p: P) => entries(p, 'topup_reset')
      await expect.poll(() => w.balance(idle)).toBe(1000)
      // Куплено на 4 000: осталось 2 020, списываем до 1 000. У кого меньше тысячи, баланс прежний.
      await expect.poll(() => w.balance(spent)).toBe(1000)
      expect((await spent.http('GET', '/api/shop')).body.equipped.tile).toBe('mint')
      expect((await resets(idle)).map((e) => e.amount)).toEqual([-5200])
      expect((await resets(spent)).map((e) => e.amount)).toEqual([-1020])
      expect([await w.balance(low), await w.balance(never), await w.balance(busy)]).toEqual([700, 1000, 5500])
      expect([await resets(low), await resets(never), await resets(busy)]).toEqual([[], [], []])
      await Promise.all([busy.connect(), rival.connect()])
      await rival.emit('match:resign', { matchId })
      await busy.wait('match:finished', (r) => r.matchId === matchId)
      // 6 500 после выигрыша минус 5 000.
      await expect.poll(() => w.balance(busy)).toBe(1500)
      await w.restart()
      await new Promise((r) => setTimeout(r, 300))
      for (const p of [idle, spent, busy]) expect(await resets(p)).toHaveLength(1)
      for (const p of [idle, spent, never, busy, rival]) await settled(p)
      expect(
        (await w.pool.query('select 1 from topups where cleared_at is null and status = $1', ['succeeded']))
          .rowCount,
      ).toBe(0)
    } finally {
      w.config.TOPUP_ENABLED = true
      await w.restart()
    }
  })
})
