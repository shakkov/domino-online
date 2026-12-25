import { mkdtemp, writeFile } from 'node:fs/promises'
import { request } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import Fastify from 'fastify'
import { uuidv7 } from 'uuidv7'
import { describe, expect, it } from 'vitest'
import { loadConfig } from '../src/config.ts'
import { lobbyPage } from '../src/modules/ads/lobby.ts'
import { FAST, startWorld, type World } from './harness.ts'

const ADS = { ADS_ENABLED: 'true', ADS_PROVIDER: 'test', ADS_ORIGIN: 'http://ads.test' }
const PAUSE = 700
const w: World = await startWorld({ ...FAST, rematchPause: PAUSE }, ADS)
type P = Awaited<ReturnType<World['player']>>

const BOT_GAME = `with m as (
         insert into matches (id, game, mode, status, stake, deal_secret, deal_hash, starts_at, reason, winner_seat, finished_at)
         values ($1, 'domino', 'bot', 'finished', 0, 's', 'h', now(), 'out', 0, now())
       ) insert into match_players (match_id, seat, user_id, reserve_ms, active) values ($1, 0, $2, 1, false), ($1, 1, null, 1, false)`

/** Прошлые партии с ботом прямо в базе: первые три идут без рекламы. */
async function veteran(games = 3) {
  const p = await w.player()
  for (let i = 0; i < games; i++) await w.pool.query(BOT_GAME, [uuidv7(), p.me.id])
  return p
}
const next = async (p: P, matchId: string) => (await p.http('POST', '/api/ads/next', { matchId })).body.show
const free = async (p: P) => (await p.http('GET', '/api/me')).body.ads.free
/** Партия закончена, оба согласны на реванш. */
async function agreed(a: P, b: P, stake: 100 | 1000 = 100) {
  const matchId = await w.pair(stake, a, b)
  await a.emit('match:resign', { matchId })
  await b.wait('rematch:state', (r) => r.matchId === matchId && r.status === 'open')
  await a.emit('rematch:offer', { matchId })
  await b.emit('rematch:offer', { matchId })
  return matchId
}
const reasonFor = async (p: P, matchId: string) =>
  (await p.wait('rematch:state', (r) => r.matchId === matchId && r.status === 'closed')).reason
const found = (p: P, not: string) => p.seen['match:found']?.some((m) => m.matchId !== not) ?? false

describe('когда положена реклама', () => {
  it('первые три партии без неё, потом один показ за партию', async () => {
    const [a, b] = [await veteran(2), await veteran(0)]
    expect(await free(a)).toBe(1)
    const third = await w.pair(100, a, b)
    // Пока партия идёт, показа нет.
    expect(await next(a, third)).toBe(false)
    await a.emit('match:resign', { matchId: third })
    await a.wait('match:finished')
    expect([await free(a), await next(a, third)]).toEqual([0, false])

    const fourth = await w.pair(100, a, b)
    await b.emit('match:resign', { matchId: fourth })
    await a.wait('match:finished', (f) => f.matchId === fourth)
    // Две вкладки спрашивают одновременно, показ достаётся одной.
    const both = await Promise.all([next(a, fourth), next(a, fourth)])
    expect(both.sort()).toEqual([false, true])
    expect(await next(a, fourth)).toBe(false)
    expect(await next(b, fourth)).toBe(false)
    // Прошлая партия и чужая показа не дают.
    expect(await next(a, third)).toBe(false)
    expect(await next(await veteran(), fourth)).toBe(false)
    expect((await a.http('POST', '/api/ads/next', { matchId: 'x' })).status).toBe(422)
  })

  it('партия с ботом и сданная тоже считаются', async () => {
    const a = await veteran()
    const { body } = await a.http('POST', '/api/matches/bot', { game: 'domino' })
    await w.ready(body.matchId, a)
    await a.emit('match:resign', { matchId: body.matchId })
    await a.wait('match:finished', (f) => f.matchId === body.matchId)
    expect(await next(a, body.matchId)).toBe(true)
    // Удаление аккаунта убирает и показы.
    const gone = await a.http('DELETE', '/api/me', { password: 'kettle-on-tuesday' })
    expect(gone.status).toBe(200)
    const { rowCount } = await w.pool.query('select 1 from ad_views where user_id = $1', [a.me.id])
    expect(rowCount).toBe(0)
  })
})

describe('пауза перед реваншем', () => {
  it('партия начинается, когда вернулись оба, и только тогда списывает ставки', async () => {
    const [a, b] = [await veteran(), await veteran()]
    const matchId = await agreed(a, b)
    const pause = await a.wait('rematch:pause')
    expect(pause).toMatchObject({ matchId, stake: 100, ready: false, again: false })
    expect(pause.until - pause.serverNow).toBeGreaterThan(PAUSE - 100)
    const before = [await w.balance(a), await w.balance(b)]
    expect((await a.emit('rematch:ready', { matchId })).ok).toBe(true)
    await a.wait('rematch:pause', (p) => p.ready)
    expect(b.last('rematch:pause')?.ready).toBe(false)
    expect(found(a, matchId)).toBe(false)
    expect([await w.balance(a), await w.balance(b)]).toEqual(before)
    await b.emit('rematch:ready', { matchId })
    const match = await a.wait('match:found', (m) => m.matchId !== matchId)
    expect(match.stake).toBe(100)
    expect(await reasonFor(b, matchId)).toBe('started')
    expect([await w.balance(a), await w.balance(b)]).toEqual(before.map((x) => x - 100))
    expect((await a.emit('rematch:ready', { matchId })).ok).toBe(false)
  })

  it('новичок ждёт сразу готовым, а двум новичкам пауза не нужна', async () => {
    const [a, b, c] = [await veteran(), await veteran(0), await veteran(0)]
    const matchId = await agreed(a, b)
    expect((await b.wait('rematch:pause')).ready).toBe(true)
    await a.emit('rematch:ready', { matchId })
    const second = await b.wait('match:found', (m) => m.matchId !== matchId)
    await w.ready(second.matchId, a, b)
    await b.emit('match:resign', { matchId: second.matchId })
    await b.wait('match:finished', (f) => f.matchId === second.matchId)
    await b.emit('rematch:decline', { matchId: second.matchId })
    const third = await agreed(b, c)
    await c.wait('match:found', (m) => m.matchId !== third)
    expect(c.seen['rematch:pause']).toBeUndefined()
  })

  it('не вернулся за срок: партии нет, ставки целы, каждый знает почему', async () => {
    const [a, b] = [await veteran(), await veteran()]
    const matchId = await agreed(a, b)
    const before = [await w.balance(a), await w.balance(b)]
    await a.emit('rematch:ready', { matchId })
    expect([await reasonFor(a, matchId), await reasonFor(b, matchId)]).toEqual(['opponent_late', 'own_late'])
    expect((await b.emit('rematch:ready', { matchId })).ok).toBe(false)
    expect(found(a, matchId)).toBe(false)
    expect([await w.balance(a), await w.balance(b)]).toEqual(before)
  })

  it('обрыв связи паузу не заканчивает, а отказ и новый поиск заканчивают', async () => {
    const [a, b] = [await veteran(), await veteran()]
    const matchId = await agreed(a, b)
    await a.emit('rematch:ready', { matchId })
    a.disconnect()
    await b.emit('rematch:ready', { matchId })
    await b.wait('rematch:pause', (p) => p.ready)
    await a.connect()
    expect(await a.wait('rematch:pause', (p) => p.again)).toMatchObject({ matchId, ready: false })
    await a.emit('rematch:ready', { matchId })
    const match = await b.wait('match:found', (m) => m.matchId !== matchId)
    await w.ready(match.matchId, a, b)

    const [c, d, e, f] = [await veteran(), await veteran(), await veteran(), await veteran()]
    const declined = await agreed(c, d)
    await d.emit('rematch:decline', { matchId: declined })
    expect(await reasonFor(c, declined)).toBe('declined')
    const searched = await agreed(e, f)
    await f.emit('queue:join', { game: 'nardy', stake: 50 })
    expect(await reasonFor(e, searched)).toBe('opponent_unavailable')
    await f.emit('queue:leave', {})
  })

  it('монеты потратили за время паузы: партии нет', async () => {
    const [a, b] = [await veteran(), await veteran()]
    const matchId = await agreed(a, b)
    await w.pool.query('update wallets set balance = 10 where user_id = $1', [a.me.id])
    await a.emit('rematch:ready', { matchId })
    await b.emit('rematch:ready', { matchId })
    expect([await reasonFor(a, matchId), await reasonFor(b, matchId)]).toEqual([
      'own_funds',
      'opponent_unavailable',
    ])
  })
})

describe('адрес рекламного кадра', () => {
  const ask = (host: string, path: string) =>
    new Promise<{ status?: number; headers: Record<string, unknown>; body: string }>((resolve, reject) => {
      const req = request(w.base() + path, { headers: { host } }, (res) => {
        let body = ''
        res.on('data', (chunk) => {
          body += chunk
        })
        res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body }))
      })
      req.on('error', reject)
      req.end()
    })

  it('отдаёт только свои файлы, а игра разрешает кадр только оттуда', async () => {
    const page = await ask('ads.test', '/frame.html?net=test')
    expect(page).toMatchObject({ status: 200 })
    expect(page.body).toContain('frame.js')
    expect(page.headers['content-security-policy']).toContain('frame-ancestors http://domino.test')
    expect(page.headers['x-frame-options']).toBeUndefined()
    for (const path of ['/', '/api/me', '/../package.json', '/constructor', '/health', '/health/ready'])
      expect((await ask('ads.test', path)).status, path).toBe(404)
    const game = await ask('domino.test', '/health/live')
    expect(game.status).toBe(200)
    expect(game.headers['content-security-policy']).toContain('frame-src http://ads.test')
    expect((await ask('domino.test', '/frame.js')).status).toBe(404)
  })

  it('без отдельного адреса сервер с рекламой не запускается', () => {
    const base = {
      DATABASE_URL: 'postgres://x',
      BETTER_AUTH_SECRET: 'x'.repeat(32),
      APP_URL: 'https://dubl.test',
    }
    expect(loadConfig(base).ADS_PROVIDER).toBe('none')
    expect(() => loadConfig({ ...base, ADS_PROVIDER: 'test' })).toThrow('отдельный адрес')
    expect(() => loadConfig({ ...base, ADS_PROVIDER: 'test', ADS_ORIGIN: 'https://dubl.test:8443' })).toThrow(
      'не должен совпадать',
    )
  })
})

const LINK = 'https://ads.example/offer'
const CODE = 'https://ads.example/1/abc'
const CODES = { scripts: [CODE], native: null }
const linked = await startWorld(FAST, { ADS_ENABLED: 'true', ADS_LINK_URL: LINK, ADS_CODE_2_URL: CODE })
const off = await startWorld(FAST, { ...ADS, ADS_ENABLED: 'false', ADS_LINK_URL: LINK, ADS_CODE_2_URL: CODE })
describe('рекламная ссылка и код для лобби', () => {
  it('видны всем с первой партии, кроме подписчика', async () => {
    const p = await linked.player()
    const ads = async () => (await p.http('GET', '/api/me')).body.ads
    expect(await ads()).toEqual({ frame: null, link: LINK, codes: CODES, free: 3 })
    // Показывать в кадре нечего, поэтому и показ не засчитывается.
    expect((await p.http('POST', '/api/ads/next', { matchId: uuidv7() })).body.show).toBe(false)
    await linked.pool.query(
      `insert into plus_access (user_id, valid_until, source) values ($1, now() + interval '1 day', 'manual')`,
      [p.me.id],
    )
    expect(await ads()).toBeNull()
  })

  it('общий выключатель гасит всё, что настроено', async () => {
    const p = await off.player()
    expect((await p.http('GET', '/api/me')).body.ads).toBeNull()
    expect((await p.http('POST', '/api/ads/next', { matchId: uuidv7() })).body.show).toBe(false)
    expect(off.config).toMatchObject({ ADS_PROVIDER: 'none', ADS_CODE_2_URL: undefined })
  })

  it('только https', () => {
    const base = {
      DATABASE_URL: 'postgres://x',
      BETTER_AUTH_SECRET: 'x'.repeat(32),
      APP_URL: 'https://dubl.test',
    }
    expect(loadConfig({ ...base, ADS_ENABLED: 'true', ADS_LINK_URL: LINK })).toMatchObject({
      ADS_LINK_URL: LINK,
      ADS_PROVIDER: 'none',
    })
    for (const bad of ['javascript:alert(1)', 'http://ads.example'])
      expect(() => loadConfig({ ...base, ADS_LINK_URL: bad })).toThrow()
  })

  it('чужой код разрешён только странице лобби, с одноразовой меткой', async () => {
    const file = join(await mkdtemp(join(tmpdir(), 'dubl-')), 'index.html')
    await writeFile(file, '<html lang="ru"><script type="module" src="/b.js"></script></html>')
    const app = Fastify()
    const lobby = lobbyPage(file, 'https://dubl.test')
    app.get('/lobby', (_req, reply) => lobby(reply))
    const nonces = []
    for (let i = 0; i < 2; i++) {
      const res = await app.inject('/lobby')
      const csp = String(res.headers['content-security-policy'])
      const nonce = /'nonce-([^']+)'/.exec(csp)?.[1] ?? ''
      expect(res.body).toBe(
        `<html data-ads lang="ru"><script nonce="${nonce}" type="module" src="/b.js"></script></html>`,
      )
      expect(/script-src [^;]*/.exec(csp)?.[0]).toBe(`script-src 'nonce-${nonce}' 'strict-dynamic'`)
      nonces.push(nonce)
    }
    expect(nonces[0]).not.toBe(nonces[1])
  })
})
