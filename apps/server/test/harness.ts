import type { AddressInfo } from 'node:net'
import type {
  Ack,
  ClientEvents,
  CommandData,
  CommandName,
  DominoView,
  Game,
  Me,
  NardyStep,
  NardyView,
  ServerEvents,
} from '@domino/contracts'
import { nextSteps } from '@domino/engine'
import pg from 'pg'
import { io, type Socket } from 'socket.io-client'
import { afterAll } from 'vitest'
import { buildApp } from '../src/app.ts'
import { loadConfig } from '../src/config.ts'
import { openDb } from '../src/db/index.ts'
import { prepareDatabase } from '../src/db/prepare.ts'
import type { Timing } from '../src/modules/match/timing.ts'

const ORIGIN = 'http://domino.test'
const ADMIN_URL = process.env.TEST_DATABASE_URL ?? 'postgres://domino:domino@127.0.0.1:5433/domino'
const PASSWORD = 'kettle-on-tuesday'

export const FAST: Partial<Timing> = { startDelay: 60, seedWindow: 40, pass: 10, bot: () => 1 }

type App = Awaited<ReturnType<typeof buildApp>>
type Events = { [E in keyof ServerEvents]: Parameters<ServerEvents[E]>[0] }

let counter = 0

/** Отдельная база и отдельный сервер на каждый тестовый файл. */
export async function startWorld(timing: Partial<Timing> = FAST, env: Record<string, string> = {}) {
  const name = `domino_test_${process.pid}_${Date.now()}_${counter++}`
  const admin = new pg.Client({ connectionString: ADMIN_URL })
  await admin.connect()
  await admin.query(`create database ${name}`)
  const url = new URL(ADMIN_URL)
  url.pathname = name
  const { pool } = openDb(url.href)
  // Сервер под проверкой работает с теми же урезанными правами, что и в production.
  const appUrl = new URL(url)
  appUrl.username = 'domino_test_app'
  appUrl.password = 'domino_test_app'
  await prepareDatabase(url.href, appUrl.href)

  const config = loadConfig({
    DATABASE_URL: appUrl.href,
    BETTER_AUTH_SECRET: 'test-secret-test-secret-test-secret',
    APP_URL: ORIGIN,
    ALLOW_SIMULATED_FAILURES: 'true',
    TRUSTED_PROXIES: '127.0.0.1',
    TOPUP_ENABLED: 'true',
    ...env,
  })
  let app: App
  let base = ''
  const boot = async (next = timing) => {
    app = await buildApp(config, {
      logger: false,
      timing: next,
      sessionCheckMs: 150,
      leaseCheckMs: 50,
      rewardCheckMs: 150,
      paymentCheckMs: 150,
      paymentAnswerMs: 1_500,
    })
    await app.listen({ port: 0, host: '127.0.0.1' })
    base = `http://127.0.0.1:${(app.server.address() as AddressInfo).port}`
  }
  await boot()
  const players: Player[] = []

  afterAll(async () => {
    for (const p of players) p.disconnect()
    await app.close()
    await pool.end()
    // Закрытые соединения база отпускает не сразу. Обрывать их силой нельзя: драйвер бросит ошибку.
    for (let i = 0; i < 100; i++) {
      const open = await admin.query('select 1 from pg_stat_activity where datname = $1', [name])
      if (!open.rowCount) break
      await new Promise((r) => setTimeout(r, 20))
    }
    await admin.query(`drop database ${name}`)
    await admin.end()
  })

  class Player {
    cookie = ''
    setCookies: string[] = []
    readonly ip = `10.0.${++counter >> 8}.${counter & 255}`
    readonly nickname: string
    recoveryCode = ''
    me!: Me
    socket: Socket<ServerEvents, ClientEvents> | null = null
    readonly seen: { [E in keyof Events]?: Events[E][] } = {}
    private wakers = new Set<() => void>()

    async http(method: string, path: string, body?: unknown) {
      const res = await fetch(base + path, {
        method,
        headers: {
          origin: ORIGIN,
          cookie: this.cookie,
          'x-forwarded-for': this.ip,
          ...(body === undefined ? {} : { 'content-type': 'application/json' }),
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      })
      const jar = new Map(this.cookie.split('; ').map((c) => [c.split('=')[0], c]))
      this.setCookies = res.headers.getSetCookie()
      for (const c of this.setCookies) jar.set(c.split('=')[0], c.split(';')[0] ?? '')
      this.cookie = [...jar.values()].filter(Boolean).join('; ')
      const text = await res.text()
      // biome-ignore lint/suspicious/noExplicitAny: тесты проверяют ответы как есть
      return { status: res.status, body: (text.startsWith('{') ? JSON.parse(text) : null) as any }
    }

    constructor(nickname = `player_${counter}`) {
      this.nickname = nickname
    }

    signUp(password = PASSWORD) {
      return this.http('POST', '/api/auth/sign-up', { nickname: this.nickname, password, adult: true })
    }

    signIn(password = PASSWORD, nickname = this.nickname) {
      return this.http('POST', '/api/auth/sign-in', { nickname, password })
    }

    async register() {
      const { status, body } = await this.signUp()
      if (status !== 200) throw new Error(`Регистрация не удалась: ${JSON.stringify(body)}`)
      this.recoveryCode = body.recoveryCode
      this.me = (await this.http('GET', '/api/me')).body
      return this
    }

    async connect() {
      const socket: Socket<ServerEvents, ClientEvents> = io(base, {
        transports: ['websocket'],
        forceNew: true,
        reconnection: false,
        extraHeaders: { cookie: this.cookie, origin: ORIGIN },
      })
      this.socket = socket
      socket.onAny((event: keyof Events, data) => {
        const seen = this.seen as Record<string, unknown[]>
        seen[event] = [...(seen[event] ?? []), data]
        for (const wake of this.wakers) wake()
      })
      await new Promise<void>((resolve, reject) => {
        socket.once('connect', resolve)
        socket.once('connect_error', reject)
      })
      return this
    }

    disconnect() {
      this.socket?.disconnect()
      this.socket = null
    }

    emit<K extends CommandName>(name: K, data: CommandData<K>): Promise<Ack> {
      const emit = this.socket?.emitWithAck as unknown as (n: K, d: CommandData<K>) => Promise<Ack>
      return emit.call(this.socket, name, data)
    }

    last<E extends keyof Events>(event: E): Events[E] | undefined {
      return (this.seen[event] as Events[E][] | undefined)?.at(-1)
    }

    /** Последний снимок стола домино. */
    domino() {
      const view = this.last('match:state')
      return view?.game === 'domino' ? (view as DominoView) : undefined
    }

    /** Последний снимок доски нард. */
    nardy() {
      const view = this.last('match:state')
      return view?.game === 'nardy' ? (view as NardyView) : undefined
    }

    /** Первый попавшийся законный ход. null: ходит соперник или ходить нечем. */
    async playAny() {
      const s = this.last('match:state')
      if (!s) return null
      const ref = { matchId: s.matchId, version: s.version }
      if (s.game === 'nardy') {
        if (s.turn !== s.you || !s.canMove) return null
        const moves: NardyStep[] = []
        for (let next = nextSteps(s, moves); next[0]; next = nextSteps(s, moves)) moves.push(next[0])
        return this.emit('match:move', { ...ref, moves })
      }
      const move = s.legal[0]
      if (!move || move.type === 'pass') return null
      return move.type === 'play'
        ? this.emit('match:play', { ...ref, tile: move.tile, end: move.end })
        : this.emit('match:draw', ref)
    }

    /** Ждёт событие, которое подходит под условие. Уже полученные тоже считаются. */
    async wait<E extends keyof Events>(event: E, match: (e: Events[E]) => boolean = () => true, ms = 5_000) {
      const find = () => (this.seen[event] as Events[E][] | undefined)?.findLast(match)
      const deadline = Date.now() + ms
      for (;;) {
        const hit = find()
        if (hit) return hit
        const left = deadline - Date.now()
        if (left <= 0) throw new Error(`Не дождались ${event}`)
        await new Promise<void>((resolve) => {
          const done = () => {
            clearTimeout(timer)
            this.wakers.delete(done)
            resolve()
          }
          const timer = setTimeout(done, left)
          this.wakers.add(done)
        })
      }
    }
  }

  const player = async () => {
    const p = await new Player().register()
    players.push(p)
    return p.connect()
  }

  /** Играет за обоих, пока сервер не пришлёт итог. */
  async function playOut(matchId: string, sides: Player[]) {
    const ended = () => sides.some((p) => p.last('match:finished')?.matchId === matchId)
    const reach = (p: Player, version: number) =>
      Promise.race([
        p.wait('match:state', (s) => s.matchId === matchId && s.version >= version),
        p.wait('match:finished', (f) => f.matchId === matchId),
      ])
    while (!ended()) {
      const version = Math.max(...sides.map((p) => p.last('match:state')?.version ?? 0))
      await Promise.all(sides.map((p) => reach(p, version)))
      if (ended()) break
      let ack: Ack | null = null
      for (const p of sides) ack ??= await p.playAny()
      // Тест ходит быстрее человека и иногда упирается в предел команд: тогда ждём, как ждал бы клиент.
      if (ack && !ack.ok) {
        if (ack.code !== 'RATE_LIMITED') throw new Error(`Ход отклонён: ${ack.code}`)
        await new Promise((r) => setTimeout(r, 250))
        continue
      }
      await Promise.all(sides.map((p) => reach(p, version + 1)))
    }
    return Promise.all(sides.map((p) => p.wait('match:finished', (f) => f.matchId === matchId)))
  }

  async function pair(stake: 50 | 100 | 250 | 500 | 1000, a: Player, b: Player, game: Game = 'domino') {
    await a.emit('queue:join', { game, stake })
    await b.emit('queue:join', { game, stake })
    const found = await a.wait(
      'match:found',
      (m) => m.stake === stake && !a.seen['match:finished']?.some((f) => f.matchId === m.matchId),
    )
    await ready(found.matchId, a, b)
    return found.matchId
  }

  async function ready(matchId: string, ...sides: Player[]) {
    for (const p of sides) await p.wait('match:state', (s) => s.matchId === matchId)
    await new Promise((r) => setTimeout(r, 80))
  }

  return {
    pool,
    config,
    adminUrl: ADMIN_URL,
    newPlayer: (nickname?: string) => {
      const p = new Player(nickname)
      players.push(p)
      return p
    },
    player,
    playOut,
    pair,
    ready,
    restart: async (next?: Partial<Timing>) => {
      await app.close()
      await boot(next)
    },
    /** Запускает новый сервер, не останавливая прежний, как при обновлении на хостинге. Возвращает прежний. */
    takeOver: async (next?: Partial<Timing>) => {
      const old = { app, base }
      await boot(next)
      return old
    },
    /** Меняет базу, пока сервер выключен. */
    restartWith: async (change: () => Promise<void>) => {
      await app.close()
      await change()
      await boot()
    },
    base: () => base,
    async balance(p: Player) {
      const { status, body } = await p.http('GET', '/api/me')
      if (status !== 200) throw new Error(`GET /api/me: ${status} ${JSON.stringify(body)}`)
      return body.balance as number
    },
  }
}
export type World = Awaited<ReturnType<typeof startWorld>>
