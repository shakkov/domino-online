import { describe, expect, it } from 'vitest'
import { startWorld, type World } from './harness.ts'

const w: World = await startWorld()
type P = Awaited<ReturnType<World['player']>>

const shop = async (p: P) => (await p.http('GET', '/api/backgrounds')).body
const buy = (p: P, id: string, price: number) => p.http('POST', `/api/backgrounds/${id}/purchase`, { price })
const select = (p: P, id: string) => p.http('PUT', '/api/me/background', { id })
const me = async (p: P) => (await p.http('GET', '/api/me')).body
const give = (p: P, amount: number) =>
  p.http('POST', '/api/topups', { amount, clientKey: crypto.randomUUID() })
const purchases = async (p: P) =>
  (
    await w.pool.query(
      `select background_id, amount from wallet_entries where user_id = $1 and kind = 'purchase' order by id`,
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

describe('фоны стола', () => {
  it('у нового игрока «Сумерки», бесплатные уже его', async () => {
    const p = await w.player()
    expect((await me(p)).background).toBe('dusk')
    const { items, selected } = await shop(p)
    expect(selected).toBe('dusk')
    expect(items.map((i: { id: string; price: number }) => [i.id, i.price])).toEqual([
      ['dusk', 0],
      ['cobalt', 0],
      ['felt', 300],
      ['asphalt', 300],
      ['walnut', 600],
      ['plum', 600],
      ['sea', 1200],
      ['carpet', 1200],
    ])
    expect(items.filter((i: { owned: boolean }) => i.owned).map((i: { id: string }) => i.id)).toEqual([
      'dusk',
      'cobalt',
    ])
    expect((await select(p, 'cobalt')).body).toEqual({ selected: 'cobalt' })
    expect((await me(p)).background).toBe('cobalt')
  })

  it('покупка списывает цену, ставит фон и видна в кошельке и во всех вкладках', async () => {
    const p = await w.player()
    await p.connect()
    expect((await buy(p, 'walnut', 600)).body).toEqual({ selected: 'walnut', balance: 400 })
    expect((await p.wait('wallet:balance', (m) => m.balance === 400)).balance).toBe(400)
    expect((await me(p)).background).toBe('walnut')
    const [entry] = (await p.http('GET', '/api/wallet/entries')).body.items
    expect(entry).toMatchObject({ kind: 'purchase', amount: -600, balanceAfter: 400, backgroundId: 'walnut' })
    expect(await settled(p)).toBe(400)
    // Повтор после успеха: денег не берёт и выбранный с тех пор фон не меняет, даже со старой ценой.
    await select(p, 'dusk')
    expect((await buy(p, 'walnut', 1)).body).toEqual({ selected: 'dusk', balance: 400 })
    expect((await buy(p, 'cobalt', 0)).body).toEqual({ selected: 'dusk', balance: 400 })
    expect(await purchases(p)).toHaveLength(1)
  })

  it('отказы ничего не списывают', async () => {
    const p = await w.player()
    expect(await buy(p, 'walnut', 500)).toMatchObject({
      status: 409,
      body: { code: 'PRICE_CHANGED', price: 600 },
    })
    expect((await buy(p, 'sea', 1200)).body.code).toBe('INSUFFICIENT_FUNDS')
    expect((await buy(p, 'nope', 0)).body.code).toBe('NOT_FOUND')
    expect((await buy(p, 'walnut', -1)).body.code).toBe('VALIDATION_FAILED')
    expect((await select(p, 'walnut')).body.code).toBe('BACKGROUND_NOT_OWNED')
    expect((await select(p, 'constructor')).body.code).toBe('NOT_FOUND')
    expect((await w.newPlayer().http('GET', '/api/backgrounds')).status).toBe(401)
    expect(await shop(p)).toMatchObject({ selected: 'dusk' })
    expect((await shop(p)).items.filter((i: { owned: boolean }) => i.owned)).toHaveLength(2)
    expect(await purchases(p)).toHaveLength(0)
    expect(await settled(p)).toBe(1000)
  })

  it('одновременные запросы на один фон списывают один раз', async () => {
    const p = await w.player()
    const all = await Promise.all(Array.from({ length: 8 }, () => buy(p, 'felt', 300)))
    expect(all.map((r) => r.status)).toEqual(Array(8).fill(200))
    expect(all.every((r) => r.body.balance === 700)).toBe(true)
    expect(await purchases(p)).toEqual([{ background_id: 'felt', amount: -300 }])
    expect(await settled(p)).toBe(700)
  })

  it('на две покупки сразу денег не хватает: проходит одна', async () => {
    const p = await w.player()
    const all = await Promise.all([buy(p, 'walnut', 600), buy(p, 'plum', 600)])
    expect(all.map((r) => r.status).sort()).toEqual([200, 409])
    expect(all.find((r) => r.status === 409)?.body.code).toBe('INSUFFICIENT_FUNDS')
    const [bought] = await purchases(p)
    expect((await shop(p)).selected).toBe(bought.background_id)
    expect(await settled(p)).toBe(400)
  })

  it('покупка одновременно со ставкой: баланс не уходит ниже нуля', async () => {
    for (let round = 0; round < 4; round++) {
      const [a, b] = await Promise.all([w.player(), w.player()])
      await Promise.all([a.connect(), b.connect()])
      const room = (await a.http('POST', '/api/rooms', { game: 'domino', stake: 500 })).body
      const [joined, bought] = await Promise.all([
        b.http('POST', `/api/rooms/${room.code}/join`),
        buy(b, 'walnut', 600),
      ])
      expect([joined.status, bought.status].sort()).toEqual([200, 409])
      expect([joined, bought].find((r) => r.status === 409)?.body.code).toBe('INSUFFICIENT_FUNDS')
      expect(await settled(b)).toBe(bought.status === 200 ? 400 : 500)
      await settled(a)
    }
  })

  it('соперник не узнаёт чужой фон', async () => {
    const [a, b] = await Promise.all([w.player(), w.player()])
    await Promise.all([a.connect(), b.connect()])
    expect((await buy(a, 'walnut', 600)).status).toBe(200)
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

  it('удаление аккаунта стирает фоны, журнал остаётся, а покупка в ту же секунду не ломает его', async () => {
    for (let round = 0; round < 4; round++) {
      const p = await w.player()
      await buy(p, 'felt', 300)
      const [gone, late] = await Promise.all([
        p.http('DELETE', '/api/me', { password: 'kettle-on-tuesday' }),
        new Promise((r) => setTimeout(r, round * 40)).then(() => buy(p, 'asphalt', 300)),
      ])
      expect(gone.status).toBe(200)
      expect([200, 401]).toContain(late.status)
      const count = async (sql: string) => (await w.pool.query(sql, [p.me.id])).rowCount
      expect(await count('select 1 from user_backgrounds where user_id = $1')).toBe(0)
      expect(await count(`select 1 from profiles where user_id = $1 and background_id = 'dusk'`)).toBe(1)
      expect(await purchases(p)).toHaveLength(late.status === 200 ? 2 : 1)
      await settled(p)
    }
  })

  it('больше 30 изменений в минуту не принимаем', async () => {
    const p = await w.player()
    await give(p, 1000)
    const codes = []
    for (let i = 0; i < 31; i++) codes.push((await select(p, i % 2 ? 'dusk' : 'cobalt')).status)
    expect(codes).toEqual([...Array(30).fill(200), 429])
    expect((await buy(p, 'felt', 300)).status).toBe(429)
    expect((await shop(p)).items).toHaveLength(8)
  })
})
