import {
  checkoutSchema,
  gameSchema,
  lookNameSchema,
  type PlusInfo,
  plusBadgeSchema,
  plusSeenSchema,
  STATS_PERIODS,
} from '@domino/contracts'
import type { FastifyInstance, FastifyRequest } from 'fastify'
import { z } from 'zod'
import type { Db } from '../../db/index.ts'
import { AppError } from '../../errors.ts'
import type { Analyses } from '../analysis/analyses.ts'
import type { Billing } from '../billing/billing.ts'
import type { Coins } from '../billing/coins.ts'
import type { TestBilling } from '../billing/test.ts'
import type { Seasons } from '../seasons/seasons.ts'
import { hasPlus } from './access.ts'
import type { Looks } from './looks.ts'
import type { Plus } from './plus.ts'
import { isTimeZone, playedSince, summarize } from './stats.ts'

type Deps = {
  app: FastifyInstance
  db: Db
  plus: Plus
  billing: Billing
  coins: Coins
  analyses: Analyses
  looks: Looks
  seasons: Seasons
  parse: <T extends z.ZodType>(schema: T, data: unknown) => z.infer<T>
  /** Вошедший игрок. changing ещё и считает его изменения. */
  player: (req: FastifyRequest) => Promise<{ id: string }>
  changing: (req: FastifyRequest) => Promise<{ id: string }>
}

export const WEBHOOK_PATH = '/api/billing/webhook/:provider'
const WEBHOOK_BODY = 64 * 1024

/** Подписка и всё, что в неё входит: оплата, разбор партий, наборы вида, подробная статистика. */
export async function plusRoutes(deps: Deps) {
  const { app, db, plus, billing, coins, analyses, looks, seasons, parse, player, changing } = deps
  const idOf = (req: FastifyRequest, code: 'NOT_FOUND' | 'MATCH_NOT_FOUND' = 'NOT_FOUND') => {
    const id = z.uuid().safeParse((req.params as { id: string }).id)
    if (!id.success) throw new AppError(code)
    return id.data
  }

  app.get('/api/plus', async (req): Promise<PlusInfo> => {
    const { id } = await player(req)
    const [subscription, quota, { sets, limit }, { plusSteps }] = await Promise.all([
      billing.current(id),
      analyses.quota(id),
      looks.list(id),
      seasons.get(id),
    ])
    return {
      plans: billing.plans,
      subscription,
      quota,
      looks: { saved: sets.length, limit },
      track: { owned: plusSteps.filter((s) => s.owned).length, total: plusSteps.length },
    }
  })
  // Цены видны и до входа. База для них не нужна.
  app.get('/api/plus/plans', async () => ({ plans: billing.plans }))
  app.put('/api/plus/badge', async (req) => {
    const { id } = await changing(req)
    const { show } = parse(plusBadgeSchema, req.body)
    await plus.showBadge(id, show)
    return { show }
  })
  app.post('/api/plus/seen', async (req) => {
    const { id } = await changing(req)
    await plus.seen(id, parse(plusSeenSchema, req.body).what)
    return { ok: true }
  })

  app.post('/api/billing/checkout', async (req) => {
    const { id } = await changing(req)
    const what = parse(checkoutSchema, req.body)
    return 'plan' in what ? billing.checkout(id, what.plan) : coins.checkout(id, what.packId)
  })
  app.post('/api/billing/portal', async (req) => billing.portal((await changing(req)).id))
  app.post('/api/billing/cancel', async (req) => {
    const { id } = await changing(req)
    await billing.cancel(id)
    return { subscription: await billing.current(id) }
  })
  app.get('/api/coins', async (req) => coins.info((await player(req)).id))
  app.post('/api/coins/purchases/:id/refund', async (req) => {
    const { id } = await changing(req)
    return coins.refund(id, idOf(req))
  })
  app.post('/api/coins/debt/repay', async (req) => coins.repay((await changing(req)).id))
  // Сюда пишет платёжный сервис: сессии и Origin у него нет, вместо них подпись. Она считается по исходному телу.
  await app.register(async (scope) => {
    scope.removeAllContentTypeParsers()
    scope.addContentTypeParser('*', { parseAs: 'buffer' }, (_req, body, done) => done(null, body))
    scope.post(
      WEBHOOK_PATH,
      { bodyLimit: WEBHOOK_BODY, config: { rateLimit: { max: 600, timeWindow: 60_000 } } },
      async (req) => {
        const body = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0)
        const { provider: name } = req.params as { provider: string }
        // Подписку и монеты могут принимать разные сервисы.
        const provider = [billing.provider, coins.provider].find((p) => p?.name === name)
        if (!provider) throw new AppError('NOT_FOUND')
        const event = provider.parseWebhook(body, req.headers)
        if (event?.kind === 'plus') await billing.apply(provider, event)
        if (event?.kind === 'coins') await coins.apply(provider, event)
        return { ok: true }
      },
    )
  })

  app.get('/api/matches/:id/analysis', async (req) => {
    const me = await player(req)
    return analyses.get(me.id, idOf(req, 'MATCH_NOT_FOUND'))
  })
  app.post('/api/matches/:id/analysis', async (req) => {
    const me = await changing(req)
    return analyses.order(me.id, idOf(req, 'MATCH_NOT_FOUND'))
  })

  app.get('/api/me/stats/detailed', async (req) => {
    const me = await player(req)
    if (!(await hasPlus(db, me.id))) throw new AppError('PLUS_REQUIRED')
    const query = z.object({
      game: gameSchema,
      period: z.enum(STATS_PERIODS),
      zone: z.string().max(60).refine(isTimeZone).catch('UTC'),
    })
    const { game, period, zone } = parse(query, req.query)
    return summarize(await playedSince(db, seasons, me.id, game, period), zone)
  })

  app.get('/api/looks', async (req) => looks.list((await player(req)).id))
  app.post('/api/looks', async (req) => {
    const me = await changing(req)
    return looks.save(me.id, parse(lookNameSchema, req.body).name)
  })
  app.patch('/api/looks/:id', async (req) => {
    const me = await changing(req)
    return looks.rename(me.id, idOf(req), parse(lookNameSchema, req.body).name)
  })
  app.delete('/api/looks/:id', async (req) => looks.remove((await changing(req)).id, idOf(req)))
  app.post('/api/looks/:id/wear', async (req) => looks.wear((await changing(req)).id, idOf(req)))
}

/** Страницы тестовой оплаты. Уведомление проходит через настоящий адрес, как от внешнего сервиса. */
export async function testBillingRoutes(app: FastifyInstance, provider: TestBilling) {
  await app.register(async (scope) => {
    await provider.routes(scope, async (body, signature) => {
      const reply = await app.inject({
        method: 'POST',
        url: WEBHOOK_PATH.replace(':provider', provider.name),
        headers: { 'content-type': 'application/json', 'x-billing-signature': signature },
        payload: body,
      })
      if (reply.statusCode !== 200) throw new Error(`Уведомление не принято: ${reply.statusCode}`)
    })
  })
}
