import type { Equipped, Goal } from '@domino/contracts'
import { describe, expect, it, vi } from 'vitest'
import { startWorld, type World } from './harness.ts'

const w: World = await startWorld()
type P = Awaited<ReturnType<World['player']>>

type Item = {
  month: string | null
  plus: boolean
  kind: string
  id: string
  price: number | null
  level: number | null
  season: string | null
  step: number | null
  rarity: string | null
  owned: boolean
}
const shop = async (p: P) =>
  (await p.http('GET', '/api/shop')).body as { items: Item[]; equipped: Equipped; goal: Goal | null }
const buy = (p: P, id: string, price: number, kind = 'background') =>
  p.http('POST', `/api/shop/${kind}/${id}/purchase`, { price })
const select = (p: P, id: string, kind = 'background') => p.http('PUT', '/api/me/equipped', { kind, id })
const PLAIN = {
  background: 'dusk',
  tile: 'classic',
  checkers: 'classic',
  dice: 'classic',
  frame: 'none',
  title: 'none',
}
const setLevel = (p: P, level: number) =>
  w.pool.query(
    `insert into player_progress (user_id, level) values ($1, $2) on conflict (user_id) do update set level = $2`,
    [p.me.id, level],
  )
const me = async (p: P) => (await p.http('GET', '/api/me')).body
const give = (p: P, amount: number) =>
  p.http('POST', '/api/topups', { amount, clientKey: crypto.randomUUID() })
/** Игрок с 10 000 монет. Первый предмет даёт ступень достижения, это ещё 20. */
const rich = async () => {
  const p = await w.player()
  await give(p, 9_000)
  return p
}
const purchases = async (p: P) =>
  (
    await w.pool.query(
      `select item, amount from wallet_entries where user_id = $1 and kind = 'purchase' order by id`,
      [p.me.id],
    )
  ).rows
/** Баланс всегда равен сумме журнала. */
const settled = async (p: P) => {
  const { rows } = await w.pool.query(
    `select w.balance::int, (select sum(amount)::int from wallet_entries e where e.user_id = w.user_id) total
     from wallets w where user_id = $1`,
    [p.me.id],
  )
  expect(rows[0].balance).toBe(rows[0].total)
  expect(rows[0].balance).toBeGreaterThanOrEqual(0)
  return rows[0].balance as number
}

describe('магазин', () => {
  it('каталог с ценами и уровнями, бесплатное уже своё', async () => {
    const p = await w.player()
    const { items, equipped } = await shop(p)
    expect(equipped).toEqual(PLAIN)
    expect((await me(p)).equipped).toEqual(PLAIN)
    const list = (kind: string) =>
      items
        .filter((i) => i.kind === kind && !i.season && !i.rarity && !i.month)
        .map((i) => `${i.id} ${i.price ?? `L${i.level}`}`)
    expect(list('background').join()).toBe(
      'dusk 0,cobalt 0,felt 4000,asphalt 4000,walnut 7000,plum 7000,sea 20000,carpet 20000,jade 30000,amber 50000,living 80000,royal 150000,fire 250000,dawn L35,forest L75,harbor L115,observatory L155,legend L195',
    )
    expect(list('tile').join()).toBe(
      'classic 0,cream 4000,mint 4000,birch 7000,marble 12000,night 20000,jade 30000,amber 50000,living 80000,royal 150000,fire 250000,sky L5,wave L45,mosaic L85,lace L125,constellation L165',
    )
    expect(list('checkers').join()).toBe(
      'classic 0,rings 4000,star 4000,petal 7000,sun 12000,crown 20000,jade 30000,amber 50000,living 80000,royal 150000,fire 250000,compass L15,leaf L55,anchor L95,crystal L135,phoenix L175',
    )
    expect(list('dice').join()).toBe(
      'classic 0,square 4000,diamond 4000,ring 7000,star 12000,gold 20000,jade 30000,amber 50000,living 80000,royal 150000,fire 250000,heart L25,comet L65,lotus L105,aurora L145,eclipse L185',
    )
    expect(list('frame').join()).toBe(
      'none 0,bronze L3,silver L20,gold L40,ruby L60,emerald L80,sapphire L100,amethyst L120,diamond L140,obsidian L160,aurora L180,legend L200,living Lnull,royal Lnull,fire Lnull',
    )
    expect(list('title').join()).toBe(
      'none 0,yard L10,expert L30,master L50,veteran L70,strategist L90,maestro L110,grandmaster L130,champion L150,titan L170,myth L190',
    )
    const special = items.filter((i) => i.season || i.rarity)
    expect(special.map((i) => `${i.kind}/${i.id} ${i.price ?? i.step ?? i.rarity}`)).toEqual([
      ...['background/blizzard 30000', 'tile/gingerbread 7000', 'tile/spruce 20000'],
      ...['checkers/pine 4000', 'checkers/lantern 12000', 'dice/bow 7000'],
      ...['dice/ice 10', 'checkers/snow 20', 'tile/frost 30'],
      ...['dice/tree 5', 'checkers/bell 10', 'tile/mandarin 15'],
      ...['dice/berry 20', 'checkers/wreath 25', 'tile/garland 30'],
      ...['tile/peach common', 'tile/lilac common', 'tile/lemon common'],
      ...['tile/forest rare', 'tile/cherry rare', 'tile/malachite special'],
      ...['checkers/dots common', 'checkers/wheel common', 'checkers/square common'],
      ...['checkers/clover rare', 'checkers/spiral rare', 'checkers/cup special'],
      ...['dice/plus common', 'dice/tri common', 'dice/six common'],
      ...['dice/moon rare', 'dice/drop rare', 'dice/gem special'],
    ])
    expect(items.filter((i) => i.plus).map((i) => i.step)).toEqual([5, 10, 15, 20, 25, 30])
    expect(items.filter((i) => i.month).map((i) => `${i.kind}/${i.id} ${i.month}`)).toEqual([
      'tile/jan 2027-01',
    ])
    expect(items.filter((i) => i.owned).every((i) => i.price === 0)).toBe(true)
    expect((await select(p, 'cobalt')).body).toEqual({ equipped: { ...PLAIN, background: 'cobalt' } })
    expect((await me(p)).equipped.background).toBe('cobalt')
  })

  it('предмет за уровень открывается уровнем, а купить его нельзя', async () => {
    const p = await w.player()
    for (const [id, kind] of [
      ['frost', 'tile'],
      ['cup', 'checkers'],
    ] as const)
      expect((await buy(p, id, 0, kind)).body.code).toBe('ITEM_NOT_FOR_SALE')
    expect((await buy(p, 'sky', 0, 'tile')).body.code).toBe('ITEM_NOT_FOR_SALE')
    expect((await select(p, 'sky', 'tile')).body.code).toBe('ITEM_NOT_OWNED')
    await setLevel(p, 4)
    expect((await select(p, 'sky', 'tile')).body.code).toBe('ITEM_NOT_OWNED')
    await setLevel(p, 10)
    expect((await select(p, 'sky', 'tile')).body.equipped.tile).toBe('sky')
    expect((await select(p, 'yard', 'title')).body.equipped).toMatchObject({ tile: 'sky', title: 'yard' })
    expect((await w.pool.query('select 1 from user_items where user_id = $1', [p.me.id])).rowCount).toBe(0)
    expect(await settled(p)).toBe(1000)
  })

  it('одинаковые id разных видов это разные покупки', async () => {
    const p = await rich()
    expect((await buy(p, 'star', 4000, 'checkers')).body.balance).toBe(6020)
    expect((await shop(p)).items.filter((i) => i.id === 'star' && i.owned).map((i) => i.kind)).toEqual([
      'checkers',
    ])
    expect((await select(p, 'star', 'dice')).body.code).toBe('ITEM_NOT_OWNED')
    expect((await buy(p, 'star', 4000, 'dice')).body.code).toBe('PRICE_CHANGED')
    expect(await purchases(p)).toEqual([{ item: 'checkers:star', amount: -4000 }])
  })

  it('покупка списывает цену, ставит фон и видна в кошельке и во всех вкладках', async () => {
    const p = await rich()
    await p.connect()
    expect((await buy(p, 'walnut', 7000)).body).toEqual({
      equipped: { ...PLAIN, background: 'walnut' },
      balance: 3020,
    })
    await p.wait('wallet:balance', (m) => m.balance === 3020)
    expect((await p.wait('progress:updated')).achievements).toEqual([
      { series: 'items', tier: 1, target: 1, coins: 20, xp: 30 },
    ])
    expect((await me(p)).equipped.background).toBe('walnut')
    const [entry] = (await p.http('GET', '/api/wallet/entries?kind=purchase')).body.items
    expect(entry).toMatchObject({
      kind: 'purchase',
      amount: -7000,
      balanceAfter: 3000,
      item: { kind: 'background', id: 'walnut' },
    })
    expect(await settled(p)).toBe(3020)
    // Повтор после успеха: денег не берёт и выбранный с тех пор фон не меняет, даже со старой ценой.
    await select(p, 'dusk')
    expect((await buy(p, 'walnut', 1)).body).toEqual({ equipped: PLAIN, balance: 3020 })
    expect((await buy(p, 'cobalt', 0)).body).toEqual({ equipped: PLAIN, balance: 3020 })
    expect(await purchases(p)).toHaveLength(1)
  })

  it('отказы ничего не списывают', async () => {
    const p = await rich()
    expect(await buy(p, 'walnut', 500)).toMatchObject({
      status: 409,
      body: { code: 'PRICE_CHANGED', price: 7000 },
    })
    expect((await buy(p, 'sea', 20000)).body.code).toBe('INSUFFICIENT_FUNDS')
    expect((await buy(p, 'nope', 0)).body.code).toBe('NOT_FOUND')
    expect((await buy(p, 'walnut', -1)).body.code).toBe('VALIDATION_FAILED')
    expect((await select(p, 'walnut')).body.code).toBe('ITEM_NOT_OWNED')
    expect((await select(p, 'constructor')).body.code).toBe('NOT_FOUND')
    expect((await buy(p, 'walnut', 7000, 'constructor')).body.code).toBe('NOT_FOUND')
    expect((await select(p, 'walnut', 'hat')).body.code).toBe('VALIDATION_FAILED')
    expect((await w.newPlayer().http('GET', '/api/shop')).status).toBe(401)
    expect((await p.http('GET', '/api/backgrounds')).status).toBe(404)
    expect((await shop(p)).equipped).toEqual(PLAIN)
    expect((await shop(p)).items.filter((i) => i.owned && i.kind === 'background')).toHaveLength(2)
    expect(await purchases(p)).toHaveLength(0)
    expect(await settled(p)).toBe(10_000)
  })

  it('одновременные запросы на один фон списывают один раз', async () => {
    const p = await rich()
    const all = await Promise.all(Array.from({ length: 8 }, () => buy(p, 'felt', 4000)))
    expect(all.map((r) => r.status)).toEqual(Array(8).fill(200))
    expect(all.every((r) => r.body.balance === 6020)).toBe(true)
    expect(await purchases(p)).toEqual([{ item: 'background:felt', amount: -4000 }])
    expect(await settled(p)).toBe(6020)
  })

  it('на две покупки сразу денег не хватает: проходит одна', async () => {
    const p = await rich()
    const all = await Promise.all([buy(p, 'walnut', 7000), buy(p, 'plum', 7000)])
    expect(all.map((r) => r.status).sort()).toEqual([200, 409])
    expect(all.find((r) => r.status === 409)?.body.code).toBe('INSUFFICIENT_FUNDS')
    const [bought] = await purchases(p)
    expect(`background:${(await shop(p)).equipped.background}`).toBe(bought.item)
    expect(await settled(p)).toBe(3020)
  })

  it('покупка одновременно со ставкой: баланс не уходит ниже нуля', async () => {
    for (let round = 0; round < 4; round++) {
      const [a, b] = await Promise.all([rich(), rich()])
      await Promise.all([a.connect(), b.connect()])
      const room = (await a.http('POST', '/api/rooms', { game: 'domino', stake: 5000 })).body
      const [joined, bought] = await Promise.all([
        b.http('POST', `/api/rooms/${room.code}/join`),
        buy(b, 'walnut', 7000),
      ])
      expect([joined.status, bought.status].sort()).toEqual([200, 409])
      expect([joined, bought].find((r) => r.status === 409)?.body.code).toBe('INSUFFICIENT_FUNDS')
      expect(await settled(b)).toBe(bought.status === 200 ? 3020 : 5000)
      await settled(a)
    }
  })

  it('цель накопления: только предмет за монеты, снимается после покупки', async () => {
    const p = await rich()
    const goal = (body: object | null) => p.http('PUT', '/api/me/goal', body as object)
    const birch = { kind: 'tile', id: 'birch' }
    expect((await shop(p)).goal).toBeNull()
    expect((await goal(birch)).body).toEqual({ goal: { ...birch, price: 7000 } })
    expect((await shop(p)).goal).toEqual({ ...birch, price: 7000 })
    expect((await p.http('GET', '/api/progress')).body.goal).toEqual({ ...birch, price: 7000 })
    for (const [kind, id] of [
      ['tile', 'classic'],
      ['tile', 'sky'],
    ])
      expect((await goal({ kind, id })).body.code).toBe('ITEM_NOT_FOR_SALE')
    expect((await goal({ kind: 'tile', id: 'nope' })).body.code).toBe('NOT_FOUND')
    expect((await goal({ kind: 'hat', id: 'birch' })).body.code).toBe('VALIDATION_FAILED')
    // Другая покупка цель не трогает.
    await give(p, 1000)
    await buy(p, 'cream', 4000, 'tile')
    expect((await shop(p)).goal?.id).toBe('birch')
    await buy(p, 'birch', 7000, 'tile')
    expect((await shop(p)).goal).toBeNull()
    expect((await goal(birch)).body.code).toBe('ITEM_NOT_FOR_SALE')
    await goal({ kind: 'dice', id: 'gold' })
    expect((await goal(null)).body).toEqual({ goal: null })
    expect((await shop(p)).goal).toBeNull()
  })

  it('рамка комплекта приходит за все четыре предмета и сама не продаётся', async () => {
    const p = await w.player()
    const put = (kind: string, id = 'living') =>
      w.pool.query(
        `insert into user_items (user_id, kind, item_id, source, price) values ($1, $2, $3, 'purchase', 80000)`,
        [p.me.id, kind, id],
      )
    const frames = async () =>
      (await shop(p)).items.filter((i) => i.kind === 'frame' && i.owned).map((i) => i.id)
    for (const kind of ['background', 'tile', 'checkers']) await put(kind)
    await put('dice', 'royal')
    expect(await frames()).toEqual(['none'])
    expect((await select(p, 'living', 'frame')).body.code).toBe('ITEM_NOT_OWNED')
    expect((await buy(p, 'living', 0, 'frame')).body.code).toBe('ITEM_NOT_FOR_SALE')
    await put('dice')
    expect(await frames()).toEqual(['none', 'living'])
    expect((await select(p, 'living', 'frame')).body.equipped.frame).toBe('living')
  })

  it('соперник не узнаёт чужой фон', async () => {
    const [a, b] = await Promise.all([rich(), rich()])
    await Promise.all([a.connect(), b.connect()])
    expect((await buy(a, 'walnut', 7000)).status).toBe(200)
    const room = await a.http('POST', '/api/rooms', { game: 'domino', stake: 50 })
    const info = await b.http('GET', `/api/rooms/${room.body.code}`)
    const { matchId } = (await b.http('POST', `/api/rooms/${room.body.code}/join`)).body
    await b.wait('match:state', (v) => v.matchId === matchId)
    await w.ready(matchId, a, b)
    expect(await a.emit('match:resign', { matchId })).toEqual({ ok: true })
    await b.wait('match:finished', (r) => r.matchId === matchId)
    const detail = await b.http('GET', `/api/matches/${matchId}`)
    expect(detail.status).toBe(200)
    expect(JSON.stringify([b.seen, info.body, detail.body])).not.toMatch(/walnut|background/i)
  })

  it('скины видны обоим, действуют со следующей партии и переживают перезапуск', async () => {
    const [a, b] = await Promise.all([rich(), rich()])
    await setLevel(a, 10)
    await buy(a, 'mint', 4000, 'tile')
    await select(a, 'yard', 'title')
    const room = await a.http('POST', '/api/rooms', { game: 'domino', stake: 50 })
    const { matchId } = (await b.http('POST', `/api/rooms/${room.body.code}/join`)).body
    await w.ready(matchId, a, b)
    const plain = { tile: 'classic', checkers: 'classic', dice: 'classic', frame: 'none', title: 'none' }
    const mint = { ...plain, tile: 'mint', title: 'yard', level: 10 }
    const found = await b.wait('match:found', (m) => m.matchId === matchId)
    expect(found.looks[found.you]).toEqual({ ...plain, level: 1 })
    expect(found.looks[found.you === 0 ? 1 : 0]).toEqual(mint)
    await select(a, 'classic', 'tile')
    const view = b.domino()
    expect(view?.looks).toEqual(found.looks)
    // Чужие кости по-прежнему только числом.
    expect(view?.opponentCount).toBe(7)
    const mine = new Set(a.domino()?.hand)
    const shown = JSON.stringify(b.seen)
    for (const tile of mine) expect(shown).not.toContain(`"${tile}"`)
    await w.restart()
    b.seen['match:found'] = []
    b.disconnect()
    await Promise.all([a.connect(), b.connect()])
    expect((await b.wait('match:found', (m) => m.matchId === matchId)).looks).toEqual(found.looks)
    await b.wait('match:presence', (x) => x.online)
    expect(await a.emit('match:resign', { matchId })).toEqual({ ok: true })
    await b.wait('match:finished', (r) => r.matchId === matchId)
    expect((await b.http('GET', `/api/matches/${matchId}`)).body.looks).toEqual(found.looks)
    // Старая партия без записанных скинов открывается со стандартными.
    await w.pool.query('update match_players set look = null where match_id = $1', [matchId])
    expect((await b.http('GET', `/api/matches/${matchId}`)).body.looks).toEqual([
      { ...plain, level: null },
      { ...plain, level: null },
    ])
  })

  it('удаление аккаунта стирает покупки, журнал остаётся, а покупка в ту же секунду не ломает его', async () => {
    for (let round = 0; round < 4; round++) {
      const p = await rich()
      await buy(p, 'felt', 4000)
      const [gone, late] = await Promise.all([
        p.http('DELETE', '/api/me', { password: 'kettle-on-tuesday' }),
        new Promise((r) => setTimeout(r, round * 40)).then(() => buy(p, 'asphalt', 4000)),
      ])
      expect(gone.status).toBe(200)
      expect([200, 401]).toContain(late.status)
      const count = async (sql: string) => (await w.pool.query(sql, [p.me.id])).rowCount
      expect(await count('select 1 from user_items where user_id = $1')).toBe(0)
      expect(await count('select 1 from user_equipped where user_id = $1')).toBe(0)
      expect(await purchases(p)).toHaveLength(late.status === 200 ? 2 : 1)
      await settled(p)
    }
  })

  it('больше 30 изменений в минуту не принимаем', async () => {
    const p = await w.player()
    const codes = []
    for (let i = 0; i < 31; i++) codes.push((await select(p, i % 2 ? 'dusk' : 'cobalt')).status)
    expect(codes).toEqual([...Array(30).fill(200), 429])
    expect((await buy(p, 'felt', 4000)).status).toBe(429)
    expect((await p.http('POST', '/api/me/bonus')).status).toBe(429)
    expect((await shop(p)).items.length).toBeGreaterThan(8)
  })
})

it('фон, купленный и выбранный на старом сервере во время обновления, переходит на новый', async () => {
  const p = await w.player()
  const old = async (id: string) => {
    await w.pool.query('insert into user_backgrounds values ($1, $2, 600) on conflict do nothing', [
      p.me.id,
      id,
    ])
    await w.pool.query('update profiles set background_id = $2 where user_id = $1', [p.me.id, id])
  }
  const background = async () => (await me(p)).equipped.background
  await old('walnut')
  await vi.waitFor(async () => expect(await background()).toBe('walnut'))
  expect((await shop(p)).items.find((i) => i.id === 'walnut')?.owned).toBe(true)
  // Сразу после покупки на старом, без ожидания переноса: второй раз монеты не спишутся.
  await w.pool.query('insert into user_backgrounds values ($1, $2, 300)', [p.me.id, 'asphalt'])
  expect((await buy(p, 'asphalt', 4000)).body.balance).toBe(1000)
  // Выбор на новом сервере остаётся, пока на старом не выбрали ещё раз.
  await select(p, 'cobalt')
  await new Promise((r) => setTimeout(r, 400))
  expect(await background()).toBe('cobalt')
  await select(p, 'dusk')
  await old('felt')
  await vi.waitFor(async () => expect(await background()).toBe('felt'))
  expect(await settled(p)).toBe(1000)
  // И наоборот: купленное на новом старый сервер сразу видит у себя.
  const q = await w.player()
  await q.http('POST', '/api/topups', { amount: 5000, clientKey: crypto.randomUUID() })
  expect((await buy(q, 'felt', 4000)).status).toBe(200)
  const { rows } = await w.pool.query('select background_id from user_backgrounds where user_id = $1', [
    q.me.id,
  ])
  expect(rows).toEqual([{ background_id: 'felt' }])
})
