import { existsSync } from 'node:fs'
import { isIP } from 'node:net'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  adNextSchema,
  botMatchSchema,
  createRoomSchema,
  deleteAccountSchema,
  equipSchema,
  gameSchema,
  goalSchema,
  matchResultFilter,
  nicknameSchema,
  profilePatchSchema,
  purchaseSchema,
  replaceQuestSchema,
  roomCodeSchema,
  topupSchema,
  walletKindFilter,
} from '@domino/contracts'
import helmet from '@fastify/helmet'
import rateLimit from '@fastify/rate-limit'
import fastifyStatic from '@fastify/static'
import { and, gt, inArray, sql } from 'drizzle-orm'
import Fastify, { type FastifyRequest } from 'fastify'
import { z } from 'zod'
import type { Config } from './config.ts'
import { openDb } from './db/index.ts'
import { Lease } from './db/lease.ts'
import { session } from './db/schema.ts'
import { AppError } from './errors.ts'
import { Limiter, networkOf } from './limiter.ts'
import { loggerOptions } from './log.ts'
import { Ads, lobbyCodes } from './modules/ads/ads.ts'
import { adsHost } from './modules/ads/frame.ts'
import { lobbyPage } from './modules/ads/lobby.ts'
import { Analyses } from './modules/analysis/analyses.ts'
import { CLIENT_IP_HEADER, createAuth } from './modules/auth/auth.ts'
import { authRoutes } from './modules/auth/routes.ts'
import { Billing } from './modules/billing/billing.ts'
import { Checkouts } from './modules/billing/checkouts.ts'
import { Coins } from './modules/billing/coins.ts'
import { limited } from './modules/billing/provider.ts'
import { TestBilling } from './modules/billing/test.ts'
import { Chat } from './modules/chat/chat.ts'
import { Chests } from './modules/chests/chests.ts'
import { Items } from './modules/items/items.ts'
import { History } from './modules/match/history.ts'
import { Matches } from './modules/match/match.ts'
import { Rematches } from './modules/match/rematch.ts'
import { defaultTiming, type Timing } from './modules/match/timing.ts'
import { Matchmaking } from './modules/matchmaking/matchmaking.ts'
import { Looks } from './modules/plus/looks.ts'
import { Plus } from './modules/plus/plus.ts'
import { plusRoutes, testBillingRoutes, WEBHOOK_PATH } from './modules/plus/routes.ts'
import { Profiles } from './modules/profile/profile.ts'
import { Progress } from './modules/progress/progress.ts'
import { Rooms } from './modules/rooms/rooms.ts'
import { Seasons } from './modules/seasons/seasons.ts'
import { Wallet } from './modules/wallet/wallet.ts'
import { Realtime } from './realtime/realtime.ts'

const WEB_ROOT = fileURLToPath(new URL('../../web/dist', import.meta.url))
type Options = {
  logger?: boolean
  timing?: Partial<Timing>
  sessionCheckMs?: number
  leaseCheckMs?: number
  rewardCheckMs?: number
  paymentCheckMs?: number
  /** Сколько ждём ответа платёжного сервиса. */
  paymentAnswerMs?: number
  /** Предел времени на разбор партии. */
  analysisMs?: number
}

declare module 'fastify' {
  interface FastifyRequest {
    /** Адрес посетителя, который нельзя подделать. */
    clientIp: string
  }
}

/** Прежнему серверу не сменили смену: новый забрал партии, но так и не заработал. */
const HANDOVER_MS = 5 * 60_000

/** Проверяет вход по схеме и называет поля, которые не подошли. */
function parse<T extends z.ZodType>(schema: T, data: unknown): z.infer<T> {
  const result = schema.safeParse(data)
  if (result.success) return result.data
  const fields = Object.fromEntries(result.error.issues.map((i) => [i.path.join('.') || 'value', i.message]))
  throw new AppError('VALIDATION_FAILED', { fields })
}

export async function buildApp(config: Config, options: Options = {}) {
  const app = Fastify({
    logger: options.logger === false ? false : loggerOptions,
    trustProxy: config.TRUSTED_PROXIES.length ? config.TRUSTED_PROXIES : false,
    bodyLimit: 16 * 1024,
  })
  // Простая форма с чужого сайта шлёт text/plain без проверки CORS. Принимаем только JSON.
  app.removeContentTypeParser('text/plain')
  app.decorateRequest('clientIp', {
    getter(this: FastifyRequest) {
      const given = config.CLIENT_IP_HEADER && this.headers[config.CLIENT_IP_HEADER]
      return typeof given === 'string' && isIP(given) ? given : this.ip
    },
  })
  const log = app.log
  const { db, pool } = openDb(config.DATABASE_URL)
  pool.on('error', (err) => log.error({ err }, 'database connection lost'))

  const rt = new Realtime()
  const auth = createAuth(config, db, (ended) => rt.endSession(ended.id))
  const wallet = new Wallet(db)
  const ads = new Ads(db, config)
  const seasons = new Seasons(db)
  const progress = new Progress(db, wallet, seasons, rt, log)
  const plus = new Plus(db, progress, wallet, seasons)
  const testing = config.BILLING_PROVIDER === 'test' || config.COINS_PROVIDER === 'test'
  const testBilling = testing ? new TestBilling(db, config) : null
  const payments = testBilling && limited(testBilling, options.paymentAnswerMs ?? 10_000)
  const checkouts = new Checkouts(db, log)
  const billing = new Billing(
    db,
    plus,
    config.BILLING_PROVIDER === 'test' ? payments : null,
    checkouts,
    rt,
    log,
  )
  const coins = new Coins(
    db,
    wallet,
    config.COINS_PROVIDER === 'test' ? payments : null,
    config.COINS_SALE_ENABLED,
    checkouts,
    rt,
    log,
  )
  const profiles = new Profiles(db, wallet, ads, plus, config.TOPUP_ENABLED)
  const items = new Items(db, wallet, progress)
  const looks = new Looks(db, items)
  const analyses = new Analyses(db, log, options.analysisMs)
  const chests = new Chests(db, wallet, progress)
  const timing = { ...defaultTiming, ...options.timing }
  const lease = new Lease(db, () => {
    log.info({}, 'another server took over')
    queue.stop()
    rooms.stop()
    rematches.stop()
    matches.stop().catch(logFailure('match stop failed'))
    rt.retire()
  })
  const matches = new Matches(db, wallet, seasons, rt, log, timing, lease)
  const rematches = new Rematches(matches, wallet, ads, rt, log, timing)
  const queue = new Matchmaking(db, matches, profiles, wallet, rt, log)
  const rooms = new Rooms(db, matches, profiles, wallet, rt, log)
  const history = new History(db)
  const chat = new Chat(db, matches, rt)
  const logFailure = (message: string) => (err: unknown) => log.error({ err }, message)

  matches.setHooks({
    onCreated(userIds) {
      for (const id of userIds) {
        queue.drop(id)
        rematches.leave(id)
        rooms.closeOwn(id).catch(logFailure('room close failed'))
      }
    },
    onFinished(match) {
      progress.start(match.id)
      rematches.open(match).catch(logFailure('rematch open failed'))
    },
  })

  // ---- общие правила HTTP

  const adsPage = adsHost(config)
  if (adsPage) app.addHook('onRequest', adsPage)

  const secure = config.APP_URL.startsWith('https:')
  await app.register(helmet, {
    contentSecurityPolicy: {
      useDefaults: false,
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'"],
        styleSrc: ["'self'", "'unsafe-inline'"],
        imgSrc: ["'self'", 'data:'],
        fontSrc: ["'self'"],
        connectSrc: ["'self'", config.APP_URL.replace(/^http/, 'ws')],
        objectSrc: ["'none'"],
        baseUri: ["'none'"],
        formAction: ["'self'"],
        frameAncestors: ["'none'"],
        frameSrc: [config.ADS_PROVIDER === 'none' ? "'none'" : (config.ADS_ORIGIN ?? "'none'")],
      },
    },
    frameguard: { action: 'deny' },
    referrerPolicy: { policy: 'same-origin' },
    hsts: secure ? { maxAge: 365 * 24 * 60 * 60, includeSubDomains: false } : false,
  })
  await app.register(rateLimit, {
    global: false,
    keyGenerator: (req) => networkOf(req.clientIp),
    errorResponseBuilder: () => new AppError('RATE_LIMITED'),
  })
  app.setErrorHandler((error, _req, reply) => {
    if (error instanceof AppError) {
      return reply
        .status(error.status)
        .send({ code: error.code, message: error.code, fields: error.fields, price: error.price })
    }
    const status = (error as { statusCode?: number }).statusCode ?? 500
    if (status < 500)
      return reply.status(status).send({ code: 'VALIDATION_FAILED', message: 'Некорректный запрос' })
    log.error({ err: error }, 'request failed')
    return reply.status(500).send({ code: 'INTERNAL', message: 'Внутренняя ошибка' })
  })
  app.addHook('onRequest', async (req, reply) => {
    // Платёжный сервис подтверждает себя подписью.
    if (req.routeOptions.url === WEBHOOK_PATH) return
    if (
      secure &&
      config.TRUSTED_PROXIES.length &&
      req.protocol === 'http' &&
      !req.url.startsWith('/health')
    ) {
      return reply.redirect(config.APP_URL + req.url, 308)
    }
    if (req.url.startsWith('/api/')) reply.header('cache-control', 'no-store')
    // Менять данные может только наша страница. Браузер всегда ставит Origin в таких запросах.
    if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method) && req.headers.origin !== config.APP_URL) {
      throw new AppError('FORBIDDEN')
    }
  })

  const toHeaders = (req: FastifyRequest) => {
    const headers = new Headers()
    for (const [name, value] of Object.entries(req.headers)) {
      if (typeof value === 'string') headers.set(name, value)
    }
    headers.set(CLIENT_IP_HEADER, req.clientIp)
    return headers
  }
  const renewed = new WeakMap<FastifyRequest, string[]>()
  app.addHook('onSend', async (req, reply) => {
    const cookies = renewed.get(req)
    if (cookies) reply.header('set-cookie', cookies)
  })
  const account = async (req: FastifyRequest) => {
    const { headers, response: found } = await auth.api.getSession({
      headers: toHeaders(req),
      returnHeaders: true,
    })
    if (!found) throw new AppError('UNAUTHORIZED')
    // Раз в сутки Better Auth продлевает вход. Новый срок должен узнать и браузер.
    const cookies = headers.getSetCookie()
    if (cookies.length) renewed.set(req, cookies)
    return { id: found.user.id, sessionId: found.session.id }
  }
  const perMinute = (max: number) => ({ config: { rateLimit: { max, timeWindow: 60_000 } } })
  const pageQuery = z.object({ cursor: z.uuid().optional() })
  // Код комнаты нельзя подобрать: десять проверок в минуту на игрока.
  const codeChecks = new Limiter(10, 60_000)
  const codeParam = (req: FastifyRequest, userId: string) => {
    if (!codeChecks.take(userId)) throw new AppError('RATE_LIMITED')
    const code = roomCodeSchema.safeParse((req.params as { code: string }).code)
    if (!code.success) throw new AppError('ROOM_NOT_FOUND')
    return code.data
  }

  // ---- адреса

  // Для хостинга. Базу не трогаем: её короткий сбой не повод перезапускать сервер, и пусть спит, пока нет игроков.
  app.get('/health/live', async (_req, reply) => {
    const stuck = lease.lostAt !== null && Date.now() - lease.lostAt > HANDOVER_MS
    return reply.status(stuck ? 503 : 200).send({ ok: !stuck })
  })
  app.get('/health', async (_req, reply) => {
    try {
      await db.execute(sql`select 1`)
      return { ok: true }
    } catch {
      return reply.status(503).send({ ok: false })
    }
  })

  const { confirm } = authRoutes({ app, auth, profiles, config, rt, parse, account, toHeaders })

  app.get('/api/me', async (req) => profiles.me(await account(req)))
  app.patch('/api/me/profile', async (req) => {
    const me = await account(req)
    await profiles.update(me.id, parse(profilePatchSchema, req.body))
    return profiles.me(me)
  })
  app.delete('/api/me', async (req) => {
    const me = await account(req)
    const { password } = parse(deleteAccountSchema, req.body)
    if (matches.isPlaying(me.id)) throw new AppError('ALREADY_IN_MATCH')
    const known = await confirm(me.id, password)
    // Сначала останавливаем списания. Если сервис оплаты не ответил, аккаунт остаётся.
    await billing.cancel(me.id)
    queue.leave(me.id)
    rematches.leave(me.id)
    await rooms.closeOwn(me.id)
    await profiles.remove(me.id, known)
    rt.endUser(me.id)
    chat.forget(me.id)
    analyses.forget(me.id)
    return { ok: true }
  })
  // Предел общий для бонуса, помощи, покупки и выбора предмета.
  const rewardChanges = new Limiter(30, 60_000)
  const player = async (req: FastifyRequest) => {
    const me = await account(req)
    await profiles.ensure(me.id)
    return me
  }
  const changing = async (req: FastifyRequest) => {
    const me = await player(req)
    if (!rewardChanges.take(me.id)) throw new AppError('RATE_LIMITED')
    return me
  }
  app.get('/api/shop', async (req) => items.shop((await player(req)).id))
  app.post('/api/shop/:kind/:id/purchase', async (req) => {
    const me = await changing(req)
    const { price } = parse(purchaseSchema, req.body)
    const { kind, id } = req.params as { kind: string; id: string }
    const { charged, ...result } = await items.buy(me.id, kind, id, price)
    if (charged) rt.send(me.id, 'wallet:balance', { balance: result.balance })
    return result
  })
  app.put('/api/me/equipped', async (req) => {
    const me = await changing(req)
    const { kind, id } = parse(equipSchema, req.body)
    return items.equip(me.id, kind, id)
  })
  app.put('/api/me/goal', async (req) => {
    const me = await changing(req)
    return items.setGoal(me.id, parse(goalSchema, req.body))
  })
  app.get('/api/progress', async (req) => progress.get((await player(req)).id))
  app.get('/api/achievements', async (req) => progress.achievements((await player(req)).id))
  app.post('/api/me/quests/replace', async (req) => {
    const me = await changing(req)
    const { period, slot } = parse(replaceQuestSchema, req.body)
    return progress.replace(me.id, period, slot)
  })
  app.post('/api/me/bonus', async (req) => {
    const me = await changing(req)
    const result = await progress.bonus(me.id)
    if (result.granted) rt.send(me.id, 'wallet:balance', { balance: result.balance })
    return result
  })
  app.post('/api/me/relief', async (req) => {
    const me = await changing(req)
    const result = await progress.relief(me.id)
    if (result.granted) rt.send(me.id, 'wallet:balance', { balance: result.balance })
    return result
  })
  const gameQuery = z.object({ game: gameSchema })
  app.get('/api/season', async (req) => seasons.get((await player(req)).id))
  app.get('/api/season/last', async (req) => seasons.last((await player(req)).id))
  app.post('/api/season/last/seen', async (req) => {
    await seasons.seen((await changing(req)).id)
    return { ok: true }
  })
  app.get('/api/leaderboard', async (req) => {
    const me = await player(req)
    return seasons.leaderboard(me.id, parse(gameQuery, req.query).game)
  })
  app.post('/api/ads/next', async (req) => {
    const me = await changing(req)
    return { show: await ads.take(me.id, parse(adNextSchema, req.body).matchId) }
  })
  app.get('/api/chests', async (req) => chests.list((await player(req)).id))
  app.post('/api/chests/:id/open', async (req) => {
    const me = await changing(req)
    const id = z.uuid().safeParse((req.params as { id: string }).id)
    if (!id.success) throw new AppError('NOT_FOUND')
    const { first, ...opened } = await chests.open(me.id, id.data)
    if (first) rt.send(me.id, 'wallet:balance', { balance: opened.balance })
    return opened
  })
  app.get('/api/me/stats', async (req) => {
    const me = await account(req)
    return profiles.stats(me.id, parse(gameQuery, req.query).game)
  })
  app.get('/api/me/matches', async (req) => {
    const me = await account(req)
    const filters = { game: gameSchema.optional(), result: matchResultFilter.optional() }
    return history.list(me.id, parse(pageQuery.extend(filters), req.query))
  })
  app.get('/api/nicknames/check', perMinute(30), async (req) => {
    // При регистрации входа ещё нет. В настройках свой ник свободен для себя.
    const me = await account(req).catch(() => null)
    const { value } = parse(z.object({ value: nicknameSchema }), req.query)
    return { available: await profiles.nicknameFree(me?.id ?? null, value) }
  })
  app.get('/api/matches/:id', async (req) => {
    const me = await account(req)
    const id = z.uuid().safeParse((req.params as { id: string }).id)
    if (!id.success) throw new AppError('MATCH_NOT_FOUND')
    return history.detail(me.id, id.data)
  })
  app.post('/api/matches/bot', perMinute(20), async (req) => {
    const me = await account(req)
    const { game } = parse(botMatchSchema, req.body)
    await profiles.ready(me.id)
    return { matchId: await matches.create({ game, mode: 'bot', stake: 0, users: [me.id, null] }) }
  })
  app.get('/api/wallet/entries', async (req) => {
    const me = await account(req)
    const q = parse(pageQuery.extend({ kind: walletKindFilter.optional() }), req.query)
    return wallet.entries(me.id, q.kind, q.cursor)
  })
  app.post('/api/topups', perMinute(10), async (req) => {
    const me = await account(req)
    if (!config.TOPUP_ENABLED) throw new AppError('FORBIDDEN')
    const body = parse(topupSchema, req.body)
    await profiles.ensure(me.id)
    const fail = body.simulate === 'fail' && config.ALLOW_SIMULATED_FAILURES
    const result = await wallet.topup(me.id, body.amount, body.clientKey, fail)
    rt.send(me.id, 'wallet:balance', { balance: result.balance })
    return result
  })
  app.post('/api/rooms', perMinute(20), async (req) => {
    const me = await account(req)
    const { game, stake } = parse(createRoomSchema, req.body)
    const room = await rooms.create(me.id, game, stake)
    queue.leave(me.id)
    rematches.leave(me.id)
    return room
  })
  app.get('/api/rooms/:code', async (req) => {
    const me = await account(req)
    return rooms.info(me.id, codeParam(req, me.id))
  })
  app.post('/api/rooms/:code/join', async (req) => {
    const me = await account(req)
    return { matchId: await rooms.join(me.id, codeParam(req, me.id)) }
  })
  app.delete('/api/rooms/:code', async (req) => {
    const me = await account(req)
    await rooms.close(me.id, codeParam(req, me.id))
    return { ok: true }
  })

  await plusRoutes({ app, db, plus, billing, coins, analyses, looks, seasons, parse, player, changing })
  if (testBilling) await testBillingRoutes(app, testBilling)

  // ---- клиент

  const hasWeb = existsSync(WEB_ROOT)
  if (hasWeb) {
    await app.register(fastifyStatic, {
      root: WEB_ROOT,
      setHeaders(res, path) {
        const hashed = path.includes('/assets/')
        res.header('cache-control', hashed ? 'public, max-age=31536000, immutable' : 'no-cache')
      },
    })
  }
  if (hasWeb && lobbyCodes(config)) {
    const lobby = lobbyPage(join(WEB_ROOT, 'index.html'), config.APP_URL)
    app.get('/lobby', (_req, reply) => lobby(reply))
  }
  app.setNotFoundHandler((req, reply) => {
    // Адреса с расширением это файлы: вместо пропавшего файла страницу отдавать нельзя.
    const page = !req.url.startsWith('/api/') && !/\.\w+$/.test(req.url.split('?')[0] ?? '')
    if (hasWeb && req.method === 'GET' && page) return reply.sendFile('index.html')
    return reply.status(404).send({ code: 'NOT_FOUND', message: 'Не найдено' })
  })

  // ---- сокеты

  rt.attach(app.server, {
    origin: config.APP_URL,
    log,
    async authenticate(cookie) {
      const found = await auth.api.getSession({
        headers: new Headers({ cookie }),
        // Продлить куку через сокет нельзя, поэтому и срок в базе здесь не трогаем.
        query: { disableRefresh: true },
      })
      return found && { userId: found.user.id, sessionId: found.session.id }
    },
    onOnline(userId, firstSocket) {
      if (firstSocket) matches.setOnline(userId, true)
      const matchId = matches.resend(userId)
      if (matchId) chat.resend(userId, matchId).catch(logFailure('chat resend failed'))
      matches.notifyCancelled(userId)
      rematches.resend(userId)
    },
    onOffline(userId) {
      queue.drop(userId)
      rematches.offline(userId)
      matches.setOnline(userId, false)
      chat.forget(userId)
    },
    handlers: {
      async 'queue:join'(userId, { game, stake }) {
        await queue.join(userId, game, stake)
        rematches.leave(userId)
        await rooms.closeOwn(userId)
      },
      'queue:accept': (userId, table) => queue.accept(userId, table),
      'queue:leave': (userId) => queue.leave(userId),
      'match:seed': (userId, d) => matches.seed(userId, d.matchId, d.seed),
      'match:play': (userId, { matchId, version, tile, end }) =>
        matches.command(userId, matchId, version, 'domino', { type: 'play', tile, end }),
      'match:draw': (userId, { matchId, version }) =>
        matches.command(userId, matchId, version, 'domino', { type: 'draw' }),
      'match:move': (userId, { matchId, version, moves }) =>
        matches.command(userId, matchId, version, 'nardy', { type: 'move', moves }),
      'match:resign': (userId, d) => matches.resign(userId, d.matchId),
      'rematch:offer': (userId, d) => rematches.offer(userId, d.matchId),
      'rematch:cancel': (userId, d) => rematches.cancel(userId, d.matchId),
      'rematch:decline': (userId, d) => rematches.decline(userId, d.matchId),
      'rematch:ready': (userId, d) => rematches.ready(userId, d.matchId),
      'chat:send': (userId, d) => chat.send(userId, d.matchId, d.text),
    },
  })

  /** Сессия могла истечь или исчезнуть из базы в обход выхода. */
  const checkSessions = async () => {
    const open = rt.sessionIds()
    if (!open.length) return
    const alive = await db
      .select({ id: session.id })
      .from(session)
      .where(and(inArray(session.id, open), gt(session.expiresAt, new Date())))
    const ids = new Set(alive.map((s) => s.id))
    for (const id of open) if (!ids.has(id)) rt.endSession(id)
  }
  const sessionTimer = setInterval(
    () => void checkSessions().catch(logFailure('session check failed')),
    options.sessionCheckMs ?? 60_000,
  )

  const leaseTimer = setInterval(() => {
    if (rt.hasSockets()) lease.check().catch(logFailure('lease check failed'))
  }, options.leaseCheckMs ?? 3_000)

  // Без игроков базу не будим: пропущенное подождёт до первого подключения.
  const catchUp = async () => {
    await progress.readPast()
    await progress.catchUp()
    await seasons.close()
    await items.adoptBackgrounds()
    if (!config.TOPUP_ENABLED) await progress.clearTopups()
  }
  const rewardTimer = setInterval(() => {
    if (rt.hasSockets()) catchUp().catch(logFailure('reward catch-up failed'))
  }, options.rewardCheckMs ?? 60_000)

  const checkPayments = () =>
    Promise.all([
      billing.reconcile().catch(logFailure('subscriptions check failed')),
      coins.reconcile().catch(logFailure('coin payments check failed')),
    ])
  const paymentTimer = setInterval(
    () => {
      if (rt.hasSockets()) void checkPayments()
    },
    options.paymentCheckMs ?? 10 * 60_000,
  )

  app.addHook('onReady', async () => {
    await lease.claim()
    await seasons.at(db, new Date())
    await matches.restore()
    void catchUp().catch(logFailure('reward catch-up failed'))
    void checkPayments()
    queue.start()
    rooms.start()
  })
  app.addHook('preClose', async () => {
    clearInterval(sessionTimer)
    clearInterval(leaseTimer)
    clearInterval(rewardTimer)
    clearInterval(paymentTimer)
    queue.stop()
    rooms.stop()
    rematches.stop()
    await matches.stop()
    await progress.stop()
    await analyses.stop()
    await rt.close()
  })
  app.addHook('onClose', async () => {
    await pool.end()
  })
  return app
}
