import { type Game, type ItemRef, SEASON_STEPS } from '@domino/contracts'
import { uuidv7 } from 'uuidv7'
import { afterAll, describe, expect, it, vi } from 'vitest'
import { openDb } from '../src/db/index.ts'
import { oddsOf, pick } from '../src/modules/chests/odds.ts'
import { CATALOG } from '../src/modules/items/catalog.ts'
import { startOf as levelStart } from '../src/modules/progress/levels.ts'
import { Seasons } from '../src/modules/seasons/seasons.ts'
import { coinsIn, itemsIn, stepsOf } from '../src/modules/seasons/track.ts'
import { startWorld, type World } from './harness.ts'

const w: World = await startWorld()
type P = Awaited<ReturnType<World['player']>>
const DAY = 24 * 60 * 60_000
const { db, pool } = openDb(w.config.DATABASE_URL)
const seasons = new Seasons(db)
afterAll(() => pool.end())

const query = async (text: string, values: unknown[] = []) => (await w.pool.query(text, values)).rows
const get = async (p: P, path: string) => (await p.http('GET', path)).body
const settled = async (p: P) => {
  const [row] = await query(
    `select w.balance::int, (select sum(amount)::int from wallet_entries e where e.user_id = w.user_id) total
     from wallets w where user_id = $1`,
    [p.me.id],
  )
  expect(row.balance).toBe(row.total)
  return row.balance as number
}
const setXp = (p: P, xp: number, level: number) =>
  query(
    `insert into player_progress (user_id, xp, level) values ($1, $2, $3)
     on conflict (user_id) do update set xp = $2, level = $3`,
    [p.me.id, xp, level],
  )
const setPoints = (p: P, season: string, points: number, step: number) =>
  query(
    `insert into player_season (season_id, user_id, points, step) values ($1, $2, $3, $4)
     on conflict (season_id, user_id) do update set points = $3, step = $4`,
    [season, p.me.id, points, step],
  )
/** Законченная партия прямо в базе. Награду за неё сервер добирает сам. */
async function finished(a: P, b: P, at = new Date()) {
  const id = uuidv7()
  await query(
    `with m as (
       insert into matches (id, game, mode, status, stake, deal_secret, deal_hash, starts_at, reason, winner_seat, finished_at)
       values ($1, 'domino', 'room', 'finished', 0, 's', 'h', now(), 'out', 0, $4)
     ) insert into match_players (match_id, seat, user_id, reserve_ms, active) values ($1, 0, $2, 1, false), ($1, 1, $3, 1, false)`,
    [id, a.me.id, b.me.id, at],
  )
  return id
}
const rewarded = (p: P, id: string) => p.wait('progress:updated', (u) => u.matchId === id)
const pointsOf = async (p: P) =>
  Object.fromEntries(
    (await query('select season_id, points from player_season where user_id = $1', [p.me.id])).map((r) => [
      r.season_id,
      r.points,
    ]),
  )
/** Недостижимые задания: проверке нужен опыт только за партию. */
const noQuests = async (...players: P[]) => {
  for (const p of players) {
    await get(p, '/api/progress')
    await query('update player_quests set target = 9999 where user_id = $1', [p.me.id])
  }
}
const rate = (p: P, season: string, rating: number, games = 5, game: Game = 'domino', at = 'now()') =>
  query(
    `insert into season_ratings (season_id, user_id, game, games, rating, last_match_at) values ($1, $2, $3, $4, $5, ${at})`,
    [season, p.me.id, game, games, rating],
  )

describe('дорожка сезона', () => {
  it('первый сезон идёт с понедельника 8 недель, 30 шагов дают 1 620 монет и три предмета', async () => {
    const p = await w.player()
    const season = await get(p, '/api/season')
    expect(season).toMatchObject({ id: 'winter1', number: 1, points: 0, step: 0 })
    const start = new Date(season.startsAt)
    expect([start.getUTCDay(), start.getTime() % DAY]).toEqual([1, 0])
    expect(Date.now() - start.getTime()).toBeLessThan(7 * DAY)
    expect(Date.parse(season.endsAt) - start.getTime()).toBe(56 * DAY)
    expect(season.steps).toHaveLength(SEASON_STEPS)
    expect(coinsIn(season.steps)).toBe(1_620)
    expect(season.steps.flatMap((s: object) => ('item' in s ? [s] : []))).toEqual([
      { n: 10, item: { kind: 'dice', id: 'ice' } },
      { n: 20, item: { kind: 'checkers', id: 'snow' } },
      { n: 30, item: { kind: 'tile', id: 'frost' } },
    ])
    const none = { games: 0, rating: null, league: null, place: null }
    expect(season.myLeague).toEqual({ domino: none, nardy: none })
    // Для сезона без своих предметов на их месте монеты.
    expect(itemsIn(stepsOf('season9'))).toEqual([])
    expect(coinsIn(stepsOf('season9'))).toBe(1_620 + 450)
  })

  it('очки дают партия и задания, но не достижения. Шаги приходят сами и один раз', async () => {
    const [a, b] = [await w.player(), await w.player()]
    await noQuests(a, b)
    await setPoints(a, 'winter1', 9 * 350 - 10, 8)
    const one = await rewarded(a, await finished(a, b))
    expect(one).toMatchObject({
      ...{ xp: 30, seasonPoints: 9 * 350 + 20, seasonStep: 9 },
      seasonSteps: [{ n: 9, coins: 40 }],
    })
    expect(one.achievements.length).toBeGreaterThan(0)
    expect((await get(b, '/api/season')).points).toBe(20)

    await setPoints(a, 'winter1', 20 * 350 - 1, 9)
    const many = await rewarded(a, await finished(a, b))
    expect(many.seasonSteps).toEqual([
      { n: 10, item: { kind: 'dice', id: 'ice' } },
      ...[11, 12, 13, 14, 15, 16, 17, 18, 19].map((n) => ({ n, coins: 60 })),
      { n: 20, item: { kind: 'checkers', id: 'snow' } },
    ])
    expect((await get(a, '/api/season')).step).toBe(20)
    const items = (await get(a, '/api/shop')).items as (ItemRef & { owned: boolean })[]
    expect(items.filter((i) => i.owned && ['ice', 'snow', 'frost'].includes(i.id)).map((i) => i.id)).toEqual([
      ...['ice', 'snow'],
    ])
    expect((await a.http('PUT', '/api/me/equipped', { kind: 'dice', id: 'ice' })).body.equipped.dice).toBe(
      'ice',
    )
    const paid = await query(
      `select item, amount, idempotency_key key from wallet_entries where user_id = $1 and kind = 'season' order by id`,
      [a.me.id],
    )
    expect(paid).toHaveLength(10)
    expect(paid[0]).toEqual({
      ...{ item: 'winter1:9', amount: 40, key: `season:${a.me.id}:winter1:9` },
    })
    const wallet = await get(a, '/api/wallet/entries?kind=reward')
    expect(wallet.items.find((e: { kind: string }) => e.kind === 'season').season).toEqual({
      ...{ id: 'winter1', step: 19 },
    })
    await settled(a)
  })

  it('пройденный целиком сезон двигает свои достижения, а очки сверх него ничего не дают', async () => {
    const [a, b] = [await w.player(), await w.player()]
    await noQuests(a, b)
    await setPoints(a, 'winter1', 30 * 350 - 1, 29)
    const last = await rewarded(a, await finished(a, b))
    expect(last.seasonSteps).toEqual([{ n: 30, item: { kind: 'tile', id: 'frost' } }])
    expect(last.achievements.map((t) => `${t.series} ${t.tier}`)).toContain('s_full 1')
    // Скин за шаг считается предметом коллекции.
    expect(last.achievements.map((t) => `${t.series} ${t.tier}`)).toContain('items 1')
    await setPoints(a, 'winter1', 60 * 350 - 1, 30)
    expect(await rewarded(a, await finished(a, b))).toMatchObject({ seasonStep: 30, seasonSteps: [] })
    const counters = await query(
      `select metric, value from player_counters where user_id = $1 and metric in ('sst', 'sfull', 'it') order by 1`,
      [a.me.id],
    )
    expect(counters).toEqual([
      { metric: 'sfull', value: 1 },
      { metric: 'sst', value: 1 },
    ])
  })
})

describe('рейтинг пары', () => {
  it('четвёртая рейтинговая партия с одним соперником за день его не меняет', async () => {
    const [a, b, c] = [await w.player(), await w.player(), await w.player()]
    const play = async (x: P, y: P) => {
      const id = await w.pair(50, x, y)
      await y.emit('match:resign', { matchId: id })
      return x.wait('match:finished', (f) => f.matchId === id)
    }
    // Побеждают по очереди: далёкие рейтинги поиск сразу не сводит.
    for (const [x, y] of [
      [a, b],
      [b, a],
      [a, b],
    ] as const)
      expect(await play(x, y)).toMatchObject({ rated: true, unratedReason: null, outcome: 'win' })
    const before = (await get(a, '/api/me')).ratings.domino.rating
    const fourth = await play(a, b)
    expect(fourth).toMatchObject({
      ...{ rated: false, unratedReason: 'same_opponent', delta: 50 },
      ...{ ratingBefore: before, ratingAfter: null },
    })
    expect((await get(a, '/api/me')).ratings.domino).toEqual({ rating: before, games: 4 })
    expect(await get(a, `/api/matches/${fourth.matchId}`)).toMatchObject({
      ...{ rated: false, unratedReason: 'same_opponent', ratingBefore: before, ratingAfter: null },
    })
    // С другим соперником рейтинг снова меняется. В сезоне считаются только изменившие его партии.
    const other = await play(a, c)
    expect(other).toMatchObject({ rated: true })
    expect((await get(a, '/api/season')).myLeague.domino).toEqual({
      ...{ games: 4, rating: other.ratingAfter, league: null, place: null },
    })
    expect(await settled(a)).toBeGreaterThan(1000)
  })

  it('вчерашние партии пары не считаются, партия в комнате рейтинг не меняет', async () => {
    const [a, b] = [await w.player(), await w.player()]
    for (let i = 0; i < 3; i++) {
      const id = await finished(a, b, new Date(Date.now() - DAY))
      await query('update match_players set rating_before = 1500, rating_after = 1500 where match_id = $1', [
        id,
      ])
    }
    const id = await w.pair(50, a, b)
    await b.emit('match:resign', { matchId: id })
    expect(await a.wait('match:finished', (f) => f.matchId === id)).toMatchObject({ rated: true })
    const { code } = (await a.http('POST', '/api/rooms', { game: 'domino', stake: 50 })).body
    const room = (await b.http('POST', `/api/rooms/${code}/join`)).body.matchId
    await w.ready(room, a, b)
    await b.emit('match:resign', { matchId: room })
    expect(await a.wait('match:finished', (f) => f.matchId === room)).toMatchObject({
      ...{ rated: false, unratedReason: null, ratingBefore: null },
    })
  })
})

describe('сундуки', () => {
  const skins = CATALOG.filter((i) => i.rarity)
  const chestOf = async (p: P, level: number) => {
    const id = uuidv7()
    await query('insert into chests (id, user_id, level) values ($1, $2, $3)', [id, p.me.id, level])
    return id
  }
  const open = async (p: P, id: string) => p.http('POST', `/api/chests/${id}/open`)

  it('шансы всегда в сумме 100, собранная редкость уходит в 150 монет', () => {
    const of = (level: number, has: ItemRef[]) =>
      oddsOf(level, has).map((o) => (o.kind === 'coins' ? [o.amount, o.percent] : [o.rarity, o.percent]))
    const without = (...rarities: string[]) => skins.filter((s) => rarities.includes(s.rarity ?? ''))
    expect(of(7, [])).toEqual([
      [50, 30],
      [100, 25],
      [150, 15],
      ['common', 20],
      ['rare', 8],
      ['special', 2],
    ])
    expect(of(10, [])).toEqual([
      ['common', 67],
      ['rare', 27],
      ['special', 6],
    ])
    expect(of(7, without('common', 'special'))).toEqual([
      [50, 30],
      [100, 25],
      [150, 37],
      ['rare', 8],
    ])
    expect(of(5, without('rare'))).toEqual([
      [150, 27],
      ['common', 67],
      ['special', 6],
    ])
    expect(of(5, skins)).toEqual([[150, 100]])
    for (let n = 0; n <= skins.length; n++)
      for (const level of [4, 5])
        expect(oddsOf(level, skins.slice(0, n)).reduce((sum, o) => sum + o.percent, 0)).toBe(100)
    const rolls = Array.from({ length: 100 }, (_, i) => pick(oddsOf(7, []), i))
    expect(rolls.filter((o) => o.kind === 'skin' && o.rarity === 'rare')).toHaveLength(8)
    expect(rolls.filter((o) => o.kind === 'coins' && o.amount === 50)).toHaveLength(30)
    expect(oddsOf(1, skins.slice(0, 1))[3]).toMatchObject({ left: 8, total: 9 })
  })

  it('каждый новый уровень до 200-го даёт один сундук, звёзды не дают', async () => {
    const [a, b] = [await w.player(), await w.player()]
    await noQuests(a, b)
    const empty = await get(b, '/api/chests')
    expect(empty).toEqual({ count: 0, next: null })
    await setXp(a, levelStart(199) - 10, 198)
    const up = await rewarded(a, await finished(a, b))
    expect([up.levelBefore, up.levelAfter, up.chests]).toEqual([198, 199, 1])
    await setXp(a, levelStart(202) - 10, 199)
    const star = await rewarded(a, await finished(a, b))
    expect([star.levelAfter, star.chests]).toEqual([202, 2])
    expect(await query('select level from chests where user_id = $1 order by 1', [a.me.id])).toEqual([
      { level: 199 },
      { level: 200 },
    ])
    expect(await get(a, '/api/chests')).toMatchObject({ count: 2, next: { level: 199 } })
  })

  it('два открытия сразу и повтор дают один и тот же приз', async () => {
    const p = await w.player()
    const id = await chestOf(p, 7)
    const before = await settled(p)
    const [one, two] = await Promise.all([open(p, id), open(p, id)])
    const three = await open(p, id)
    expect(one.status).toBe(200)
    expect(two.body.result).toEqual(one.body.result)
    expect(three.body).toEqual({ result: one.body.result, balance: await settled(p) })
    const { result } = one.body
    const owned = await query('select kind, item_id id, source, price from user_items where user_id = $1', [
      p.me.id,
    ])
    if (result.kind === 'coins') {
      expect([owned, await settled(p)]).toEqual([[], before + result.amount])
      const [entry] = (await get(p, '/api/wallet/entries')).items
      expect(entry).toMatchObject({ kind: 'chest', level: 7, amount: result.amount })
    } else {
      // Первый предмет ещё и ступень коллекции, 20 монет.
      expect(owned).toEqual([{ ...result.item, source: 'chest', price: 0 }])
      expect(await settled(p)).toBe(before + 20)
    }
    expect(await get(p, '/api/chests')).toEqual({ count: 0, next: null })
  })

  it('каждый пятый уровень скин точно, без повторов, а потом 150 монет', async () => {
    const p = await w.player()
    const got = new Set<string>()
    let coins = 0
    // Больше 30 запросов в минуту сервер не примет.
    for (let n = 1; n <= 25; n++) {
      const { result } = (await open(p, await chestOf(p, n * 5))).body
      if (result.kind === 'coins') {
        expect(result.amount).toBe(150)
        coins++
        continue
      }
      expect(got.has(`${result.item.kind}:${result.item.id}`)).toBe(false)
      got.add(`${result.item.kind}:${result.item.id}`)
    }
    // Монеты бывают, только когда вся редкость уже собрана.
    if (coins) expect(got.size).toBeGreaterThanOrEqual(3)
    expect(got.size + coins).toBe(25)
    for (const s of skins)
      await query(
        `insert into user_items (user_id, kind, item_id, source, price) values ($1, $2, $3, 'chest', 0) on conflict do nothing`,
        [p.me.id, s.kind, s.id],
      )
    const last = await chestOf(p, 199)
    expect((await get(p, '/api/chests')).next.odds).toEqual([
      { kind: 'coins', amount: 50, percent: 30 },
      { kind: 'coins', amount: 100, percent: 25 },
      { kind: 'coins', amount: 150, percent: 45 },
    ])
    expect((await open(p, last)).body.result.kind).toBe('coins')
    await settled(p)
  })

  it('чужой и несуществующий сундук не открыть', async () => {
    const [a, b] = [await w.player(), await w.player()]
    const id = await chestOf(a, 3)
    expect((await open(b, id)).status).toBe(404)
    expect((await open(b, uuidv7())).status).toBe(404)
    expect((await open(b, 'x')).status).toBe(404)
    expect((await get(a, '/api/chests')).count).toBe(1)
  })
})

describe('таблица и конец сезона', () => {
  it('первые 100, своё место ниже сотни, удалённых и новичков нет', async () => {
    const [a, b, gone] = [await w.player(), await w.player(), await w.player()]
    await query(
      `with u as (
         insert into "user" (id, name, email) select gen_random_uuid(), '', 'row' || n || '@x.test' from generate_series(1, 104) n returning id, email
       ), p as (
         insert into profiles (user_id, nickname) select id, 'row_' || substring(email from 'row([0-9]+)') from u
       ) insert into season_ratings (season_id, user_id, game, games, rating, last_match_at)
         select 'winter1', id, 'nardy', 5, 2000 - substring(email from 'row([0-9]+)')::int, now() from u`,
    )
    await rate(a, 'winter1', 1200, 5, 'nardy')
    await rate(b, 'winter1', 2500, 4, 'nardy')
    await rate(gone, 'winter1', 2400, 5, 'nardy')
    expect((await gone.http('DELETE', '/api/me', { password: 'kettle-on-tuesday' })).status).toBe(200)
    const mine = await get(a, '/api/leaderboard?game=nardy')
    expect(mine.leaders).toHaveLength(101)
    expect(mine.leaders[0]).toEqual({
      ...{ place: 1, nickname: 'row_1', avatarId: 0, frame: 'none', level: 1, rating: 1999 },
      ...{ league: 'diamond', mine: false, plus: false },
    })
    expect(mine.leaders.at(-1)).toMatchObject({ place: 105, league: 'bronze', mine: true })
    expect(mine.me).toEqual({ games: 5, rating: 1200, league: 'bronze', place: 105 })
    const novice = await get(b, '/api/leaderboard?game=nardy')
    expect(novice.leaders).toHaveLength(100)
    expect(novice.me).toEqual({ games: 4, rating: 2500, league: null, place: null })
    expect((await a.http('GET', '/api/leaderboard?game=chess')).status).toBe(422)
  })

  it('партия идёт в сезон по времени окончания, закрытие ждёт её награду и не повторяется', async () => {
    const [a, b, c, d] = [await w.player(), await w.player(), await w.player(), await w.player()]
    await noQuests(a, b)
    await rate(a, 'winter1', 1549)
    await rate(b, 'winter1', 1550, 5, 'domino', "now() - interval '1 hour'")
    await rate(c, 'winter1', 1550)
    await rate(d, 'winter1', 1900, 4)
    await setPoints(d, 'winter1', 0, 0)
    expect(await seasons.last(a.me.id)).toBe(null)

    // Конец сезона приближаем в базе: он закончился секунду назад.
    const end = new Date(Date.now() - 1000)
    const client = await w.pool.connect()
    await client.query('begin')
    const last = uuidv7()
    await client.query(
      `insert into matches (id, game, mode, status, stake, deal_secret, deal_hash, starts_at, reason, winner_seat, finished_at)
       values ($1, 'domino', 'room', 'finished', 0, 's', 'h', now(), 'out', 0, $2)`,
      [last, new Date(end.getTime() - 1)],
    )
    await client.query(
      'insert into match_players (match_id, seat, user_id, reserve_ms, active) values ($1, 0, $2, 1, false), ($1, 1, $3, 1, false)',
      [last, a.me.id, b.me.id],
    )
    await client.query("update seasons set ends_at = $1 where id = 'winter1'", [end])
    await client.query('commit')
    await client.query('begin')
    // Пока строка занята, награду за последнюю партию не начислить. Сервер мог успеть раньше: тогда ждать нечего.
    const { rows } = await client.query('select rewarded_at from matches where id = $1 for update', [last])
    if (!rows[0].rewarded_at) {
      await seasons.close()
      expect(await query("select closed_at from seasons where id = 'winter1'")).toEqual([{ closed_at: null }])
    }
    await client.query('commit')
    client.release()
    const first = await finished(a, b, end)
    await Promise.all([rewarded(a, last), rewarded(a, first)])
    expect(await pointsOf(a)).toEqual({ winter1: 30, season2: 30 })

    await Promise.all([seasons.close(), seasons.close(), seasons.close()])
    await vi.waitFor(async () =>
      expect((await query("select closed_at from seasons where id = 'winter1'"))[0].closed_at).not.toBe(null),
    )
    const results = await query(
      `select user_id, league, place, (select closed_at from seasons where id = 'winter1') closed
       from season_ratings where game = 'domino' and user_id = any($1) order by place`,
      [[a, b, c, d].map((p) => p.me.id)],
    )
    const placed = results.map((r) => [r.user_id, r.league])
    expect(placed).toEqual([
      [b.me.id, 'gold'],
      [c.me.id, 'gold'],
      [a.me.id, 'silver'],
      [d.me.id, null],
    ])
    await seasons.close()
    expect(await query("select closed_at from seasons where id = 'winter1'")).toEqual([
      { closed_at: results[0].closed },
    ])

    // Итог показывается один раз, значок остаётся.
    const summary = await seasons.last(a.me.id)
    expect(summary).toMatchObject({
      ...{ id: 'winter1', number: 1, points: 30, step: 0, coins: 0, items: [] },
      leagues: { domino: { league: 'silver', place: results[2].place }, nardy: null },
    })
    expect((await a.http('GET', '/api/season/last')).body).toEqual(summary)
    expect((await a.http('POST', '/api/season/last/seen')).body).toEqual({ ok: true })
    expect((await a.http('GET', '/api/season/last')).body).toBe(null)
    expect((await get(a, '/api/me')).badges).toEqual([
      { seasonId: 'winter1', number: 1, game: 'domino', league: 'silver' },
    ])
    expect((await get(d, '/api/me')).badges).toEqual([])
    // Нового сезона итог не касается, рейтинг и уровень остались.
    expect(await get(a, '/api/season')).toMatchObject({ id: 'season2', number: 2, points: 30 })
    expect(Date.parse((await get(a, '/api/season')).startsAt)).toBe(end.getTime())
    expect((await get(a, '/api/leaderboard?game=domino')).leaders).toEqual([])
  })

  it('партия, дождавшаяся закрытия сезона, попадает в следующий', async () => {
    const end = new Date(Date.now() - 1)
    const client = await w.pool.connect()
    await client.query('begin')
    await client.query("update seasons set ends_at = $1, closed_at = now() where id = 'season2'", [
      new Date(Date.now() + 200),
    ])
    const finishing = db.transaction((tx) => seasons.finish(tx))
    await new Promise((r) => setTimeout(r, 50))
    await client.query('commit')
    client.release()
    const { at, season } = await finishing
    expect(season?.id).toBe('season3')
    expect(at.getTime()).toBeGreaterThanOrEqual(season?.startsAt.getTime() ?? 0)
    expect(at.getTime()).toBeGreaterThan(end.getTime())
  })

  it('сервер спал несколько сезонов: пропущенные заводятся встык', async () => {
    const [last] = await query('select max(ends_at) at from seasons')
    const later = new Date(last.at.getTime() + 60 * DAY)
    const season = await seasons.at(db, later)
    expect(season && season.startsAt <= later && season.endsAt > later).toBe(true)
    const rows = await query('select number, starts_at, ends_at from seasons order by number')
    for (const [i, r] of rows.entries()) {
      expect(r.number).toBe(i + 1)
      if (i) expect(r.starts_at).toEqual(rows[i - 1].ends_at)
    }
  })
})
