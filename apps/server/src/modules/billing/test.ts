import { createHmac, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto'
import type { IncomingHttpHeaders } from 'node:http'
import type { PlusPlan, PlusPlanId } from '@domino/contracts'
import { eq } from 'drizzle-orm'
import type { FastifyInstance } from 'fastify'
import { z } from 'zod'
import type { Config } from '../../config.ts'
import type { Db } from '../../db/index.ts'
import { billingCheckouts, subscriptions } from '../../db/schema.ts'
import { AppError } from '../../errors.ts'
import type { BillingEvent, PaymentProvider } from './provider.ts'

export const SIGNATURE = 'x-billing-signature'
export const TEST_PATH = '/billing-test'
/** Подпись старше не принимаем: перехваченное уведомление нельзя прислать потом. */
const MAX_AGE = 5 * 60_000
const LATE = 10_000
const DAY = 24 * 60 * 60_000
const LENGTH: Record<PlusPlanId, number> = { year: 365 * DAY, month: 30 * DAY }

const eventSchema = z.object({
  id: z.string().min(1).max(100),
  type: z.enum(['active', 'past_due', 'cancelled', 'refunded']),
  at: z.coerce.date(),
  checkoutId: z.uuid(),
  subscriptionId: z.string().min(1).max(100),
  periodEnd: z.coerce.date(),
})
type Deliver = (body: string, signature: string) => Promise<void>

/**
 * Тестовая оплата: вместо сервиса своя страница с кнопками, денег не берёт. Уведомления она подписывает
 * и шлёт на тот же адрес, что и настоящий сервис, поэтому весь путь проверяется целиком.
 */
export class TestBilling implements PaymentProvider {
  readonly name = 'test'
  readonly plans: PlusPlan[] = [
    { id: 'year', amount: 24_99, currency: 'USD' },
    { id: 'month', amount: 3_99, currency: 'USD' },
  ]
  private readonly db: Db
  private readonly origin: string
  private readonly secret: string
  private deliver: Deliver = async () => {}
  /** Оплачено, но уведомление могло ещё не дойти. */
  private readonly paid = new Set<string>()

  constructor(db: Db, config: Config) {
    this.db = db
    this.origin = config.APP_URL
    this.secret = config.BILLING_TEST_SECRET ?? randomBytes(32).toString('hex')
  }

  async createCheckout(checkoutId: string) {
    return `${this.origin}${TEST_PATH}/checkout/${checkoutId}`
  }
  async closeCheckout(checkoutId: string) {
    return !this.paid.has(checkoutId)
  }
  async portalUrl(subscriptionId: string) {
    return `${this.origin}${TEST_PATH}/portal/${subscriptionId}`
  }
  async cancel(subscriptionId: string) {
    await this.act(subscriptionId, 'cancel')
  }

  parseWebhook(body: Buffer, headers: IncomingHttpHeaders): BillingEvent | null {
    const [, time = '', given = ''] =
      /^t=(\d+),v1=([0-9a-f]{64})$/.exec(String(headers[SIGNATURE] ?? '')) ?? []
    const known = this.sign(time, body)
    const same = given && timingSafeEqual(Buffer.from(given, 'hex'), known)
    if (!same || Math.abs(Date.now() - Number(time)) > MAX_AGE) throw new AppError('FORBIDDEN')
    const event = eventSchema.safeParse(jsonOf(body))
    if (!event.success) throw new AppError('VALIDATION_FAILED')
    return event.data
  }

  private sign(time: string, body: Buffer | string): Buffer {
    return createHmac('sha256', this.secret).update(`${time}.`).update(body).digest()
  }

  private async emit(event: Omit<BillingEvent, 'id' | 'at'>) {
    const body = JSON.stringify({ id: `evt_${randomUUID()}`, at: new Date(), ...event })
    const time = String(Date.now())
    await this.deliver(body, `t=${time},v1=${this.sign(time, body).toString('hex')}`)
  }

  // ---- страницы вместо сайта платёжного сервиса

  private async pay(checkoutId: string, plan: PlusPlanId) {
    await this.emit({
      type: 'active',
      checkoutId,
      subscriptionId: `sub_${checkoutId}`,
      periodEnd: new Date(Date.now() + LENGTH[plan]),
    })
  }

  private async act(subscriptionId: string, action: string) {
    const row = await this.subscription(subscriptionId)
    const now = Date.now()
    const { periodEnd } = row
    const next = {
      renew: { type: 'active', periodEnd: new Date(Math.max(now, periodEnd.getTime()) + LENGTH[row.plan]) },
      resume: { type: 'active', periodEnd },
      fail: { type: 'past_due', periodEnd: new Date(Math.min(now, periodEnd.getTime())) },
      cancel: { type: 'cancelled', periodEnd },
      expire: { type: 'cancelled', periodEnd: new Date(Math.min(now, periodEnd.getTime())) },
      refund: { type: 'refunded', periodEnd },
    }[action] as Pick<BillingEvent, 'type' | 'periodEnd'> | undefined
    if (!next) throw new AppError('NOT_FOUND')
    await this.emit({ ...next, checkoutId: subscriptionId.replace(/^sub_/, ''), subscriptionId })
  }

  private async subscription(id: string) {
    const [row] = await this.db.select().from(subscriptions).where(eq(subscriptions.providerId, id))
    if (row?.provider !== this.name) throw new AppError('NOT_FOUND')
    return row
  }

  private async checkout(id: string) {
    if (!z.uuid().safeParse(id).success) throw new AppError('NOT_FOUND')
    const [row] = await this.db.select().from(billingCheckouts).where(eq(billingCheckouts.id, id))
    if (!row) throw new AppError('NOT_FOUND')
    return row
  }

  async routes(app: FastifyInstance, deliver: Deliver) {
    this.deliver = deliver
    app.addContentTypeParser('application/x-www-form-urlencoded', { parseAs: 'string' }, (_req, body, done) =>
      done(null, Object.fromEntries(new URLSearchParams(String(body)))),
    )
    const idOf = (params: unknown) => (params as { id: string }).id
    const actionOf = (body: unknown) => String((body as { action?: string } | null)?.action)

    app.get(`${TEST_PATH}/checkout/:id`, async (req, reply) => {
      const { plan, closedAt } = await this.checkout(idOf(req.params))
      if (closedAt) return reply.type('text/html').send(page('Эта страница оплаты уже не действует', {}))
      const amount = (this.plans.find((p) => p.id === plan)?.amount ?? 0) / 100
      return reply.type('text/html').send(
        page(`Подписка на ${plan === 'year' ? 'год' : 'месяц'}, ${amount} $`, {
          pay: 'Оплатить',
          late: 'Оплатить, подтверждение через 10 секунд',
          decline: 'Оплата не прошла',
        }),
      )
    })
    app.post(`${TEST_PATH}/checkout/:id`, async (req, reply) => {
      const { id, plan, closedAt } = await this.checkout(idOf(req.params))
      const action = actionOf(req.body)
      const paid = !closedAt && !this.paid.has(id) && (action === 'pay' || action === 'late')
      if (paid) this.paid.add(id)
      if (paid && action === 'pay') await this.pay(id, plan)
      if (paid && action === 'late') setTimeout(() => void this.pay(id, plan).catch(() => {}), LATE).unref()
      return reply.redirect(`${this.origin}/plus?payment=${paid ? 'done' : 'failed'}`, 303)
    })
    app.get(`${TEST_PATH}/portal/:id`, async (req, reply) => {
      const { status, periodEnd } = await this.subscription(idOf(req.params))
      return reply.type('text/html').send(
        page(`Состояние: ${status}, срок до ${periodEnd.toISOString().slice(0, 16).replace('T', ' ')} UTC`, {
          renew: 'Продление прошло',
          fail: 'Продлить не вышло',
          resume: 'Возобновить после отмены',
          cancel: 'Отменить продление',
          expire: 'Срок закончился сейчас',
          refund: 'Вернуть деньги',
        }),
      )
    })
    app.post(`${TEST_PATH}/portal/:id`, async (req, reply) => {
      await this.act(idOf(req.params), actionOf(req.body))
      return reply.redirect(`${this.origin}/plus`, 303)
    })
  }
}

function jsonOf(body: Buffer): unknown {
  try {
    return JSON.parse(body.toString())
  } catch {
    return null
  }
}

/** Текст только свой, данных игрока на странице нет. */
const page = (title: string, actions: Record<string, string>) => `<!doctype html>
<html lang="ru"><meta charset="utf-8"><meta name="viewport" content="width=device-width">
<title>Тестовая оплата</title>
<style>body{font:17px/1.5 system-ui;max-width:26rem;margin:2rem auto;padding:0 1rem;color:#0e1747}
button{font:inherit;display:block;width:100%;margin:.6rem 0;padding:.8rem;border:2px solid #0e1747;border-radius:12px;background:#fff;cursor:pointer}</style>
<h1>Тестовая оплата</h1><p>Это не настоящий платёж: денег никто не списывает и данные карты не нужны.</p>
<p><b>${title}</b></p><form method="post">${Object.entries(actions)
  .map(([action, text]) => `<button name="action" value="${action}">${text}</button>`)
  .join('')}</form><p><a href="/plus">Вернуться в игру</a></p></html>`
