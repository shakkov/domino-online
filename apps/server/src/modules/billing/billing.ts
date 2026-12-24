import type { IncomingHttpHeaders } from 'node:http'
import type { PlusInfo, PlusPlanId, Subscription } from '@domino/contracts'
import { and, desc, eq, isNull, ne } from 'drizzle-orm'
import type { Db, Tx } from '../../db/index.ts'
import { billingCheckouts, billingEvents, plusAccess, profiles, subscriptions } from '../../db/schema.ts'
import { AppError } from '../../errors.ts'
import type { Log } from '../../log.ts'
import type { Realtime } from '../../realtime/realtime.ts'
import type { Plus } from '../plus/plus.ts'
import type { BillingEvent, PaymentProvider } from './provider.ts'

type Row = typeof subscriptions.$inferSelect

/** Продление и уведомление о нём приходят чуть позже конца срока. */
const RENEWAL_LAG = 2 * 60 * 60_000
/** Столько доступ сохраняется, если продлить не вышло. */
const PAST_DUE = 3 * 24 * 60 * 60_000

/** До какого времени подписка открывает доступ. */
function accessOf({ status, periodEnd, lastEventAt }: Row): number {
  const end = periodEnd.getTime()
  if (status === 'refunded') return Math.min(end, lastEventAt.getTime())
  return end + (status === 'active' ? RENEWAL_LAG : status === 'past_due' ? PAST_DUE : 0)
}

/**
 * Меняет ли событие подписку. Более старые уже ничего не меняют. Возврат денег окончательный: снимает его
 * только новая оплата, а сам он действует, даже если отмена дошла раньше.
 */
function applies(known: Row, { type, at, periodEnd }: BillingEvent): boolean {
  const newer = at >= known.lastEventAt
  if (known.status === 'refunded') return newer && type === 'active' && periodEnd > known.periodEnd
  return newer || (type === 'refunded' && periodEnd >= known.periodEnd)
}
const renews = (status?: Row['status']) => status === 'active' || status === 'past_due'

/** Оплата подписки. Доступ даёт только подтверждённое уведомление сервиса, а не возврат игрока на сайт. */
export class Billing {
  private readonly db: Db
  private readonly plus: Plus
  private readonly provider: PaymentProvider | null
  private readonly rt: Realtime
  private readonly log: Log
  constructor(db: Db, plus: Plus, provider: PaymentProvider | null, rt: Realtime, log: Log) {
    this.db = db
    this.plus = plus
    this.provider = provider
    this.rt = rt
    this.log = log
  }

  get plans(): PlusInfo['plans'] {
    return this.provider?.plans ?? []
  }

  async current(userId: string): Promise<Subscription | null> {
    const row = await this.live(userId)
    if (!row || row.status === 'refunded') return null
    return { plan: row.plan, status: row.status, periodEnd: row.periodEnd.toISOString() }
  }

  async checkout(userId: string, plan: PlusPlanId): Promise<{ url: string }> {
    const provider = this.open()
    // Замок держим до ответа сервиса: два запроса сразу иначе открыли бы две страницы оплаты.
    return this.db.transaction(async (tx) => {
      await this.lock(tx, userId)
      if (await this.live(userId, tx)) throw new AppError('ALREADY_SUBSCRIBED')
      const open = await tx
        .select()
        .from(billingCheckouts)
        .where(and(eq(billingCheckouts.userId, userId), isNull(billingCheckouts.closedAt)))
      for (const { id } of open) {
        if (!(await this.ask(() => provider.closeCheckout(id)))) throw new AppError('PAYMENT_PENDING')
        await this.close(tx, id)
      }
      const [row] = await tx.insert(billingCheckouts).values({ userId, plan }).returning()
      if (!row) throw new Error('Оплата не записана')
      return { url: await this.ask(() => provider.createCheckout(row.id, plan)) }
    })
  }

  async portal(userId: string): Promise<{ url: string }> {
    const provider = this.open()
    const row = await this.live(userId)
    if (row?.provider !== provider.name) throw new AppError('NOT_FOUND')
    return { url: await this.ask(() => provider.portalUrl(row.providerId)) }
  }

  /** Отменяет продление. Доступ остаётся до конца срока. */
  async cancel(userId: string) {
    const rows = await this.db
      .select()
      .from(subscriptions)
      .where(and(eq(subscriptions.userId, userId), ne(subscriptions.status, 'refunded')))
    for (const row of rows) {
      if (row.status === 'cancelled') continue
      // Тестовая оплата денег не берёт: без неё отменять нечего.
      if (row.provider !== this.provider?.name && row.provider === 'test') continue
      const provider = this.open()
      if (row.provider !== provider.name) throw new AppError('BILLING_UNAVAILABLE')
      await this.ask(() => provider.cancel(row.providerId))
      // Сервис принял отмену, уведомление лишь повторит её. Доступа это не добавляет.
      await this.db.transaction(async (tx) => {
        await this.lock(tx, userId)
        const cancelled = await tx
          .update(subscriptions)
          .set({ status: 'cancelled' })
          .where(and(key(row.provider, row.providerId), eq(subscriptions.lastEventAt, row.lastEventAt)))
          .returning()
        if (cancelled.length) await this.recount(tx, userId)
      })
    }
  }

  /** Применяет уведомление сервиса. Повтор и более старое событие ничего не меняют. */
  async webhook(name: string, body: Buffer, headers: IncomingHttpHeaders) {
    const { provider } = this
    if (provider?.name !== name) throw new AppError('NOT_FOUND')
    const event = provider.parseWebhook(body, headers)
    if (!event) return
    const { subscriptionId: providerId, periodEnd, at: lastEventAt, type: status } = event
    const done = await this.db.transaction(async (tx) => {
      const [checkout] = await tx
        .select()
        .from(billingCheckouts)
        .where(eq(billingCheckouts.id, event.checkoutId))
      // Без ответа 200 сервис пришлёт событие ещё раз.
      if (!checkout) throw new AppError('NOT_FOUND')
      const { userId, plan } = checkout
      const alive = await this.lock(tx, userId)
      const fresh = await tx
        .insert(billingEvents)
        .values({ provider: name, eventId: event.id, type: status, occurredAt: lastEventAt })
        .onConflictDoNothing()
        .returning()
      const [known] = await tx.select().from(subscriptions).where(key(name, providerId))
      if (!fresh.length || (known && (known.userId !== userId || !applies(known, event))))
        return { userId, alive, changed: false, renews: renews(known?.status) }
      if (status === 'active') await this.close(tx, checkout.id)
      await tx
        .insert(subscriptions)
        .values({ provider: name, providerId, userId, plan, status, periodEnd, lastEventAt })
        .onConflictDoUpdate({
          target: [subscriptions.provider, subscriptions.providerId],
          set: { status, periodEnd, lastEventAt },
        })
      if (alive) await this.recount(tx, userId)
      return { userId, alive, changed: true, renews: renews(status) }
    })
    if (done.alive) {
      if (!done.changed) return
      // Доступ уже открыт. Если скины не выдались, их выдаст следующий вход.
      await this.plus.give(done.userId).catch((err) => this.log.error({ err }, 'plus items failed'))
      this.rt.send(done.userId, 'plus:updated', {})
    } else if (renews(status) && done.renews) {
      // Аккаунт удалили, пока шла оплата: больше списаний быть не должно. Не вышло отменить: ответим ошибкой,
      // сервис пришлёт событие ещё раз, и повтор снова попробует.
      await this.ask(() => provider.cancel(providerId))
    }
  }

  private open(): PaymentProvider {
    if (!this.provider) throw new AppError('PLUS_CLOSED')
    return this.provider
  }

  /** Сбой сервиса не наша ошибка, и игроку нужен понятный ответ. */
  private async ask<T>(request: () => Promise<T>): Promise<T> {
    try {
      return await request()
    } catch (err) {
      this.log.error({ err }, 'billing provider failed')
      throw new AppError('BILLING_UNAVAILABLE')
    }
  }

  /** Подписка, которая ещё даёт доступ. Из нескольких та, что дольше. */
  private async live(userId: string, db: Db | Tx = this.db): Promise<Row | null> {
    const rows = await db
      .select()
      .from(subscriptions)
      .where(eq(subscriptions.userId, userId))
      .orderBy(desc(subscriptions.periodEnd))
    return rows.find((row) => accessOf(row) > Date.now()) ?? null
  }

  /** По профилю события одного игрока идут по очереди. false: аккаунт удалён. */
  private async lock(tx: Tx, userId: string): Promise<boolean> {
    const [profile] = await tx.select().from(profiles).where(eq(profiles.userId, userId)).for('update')
    return Boolean(profile && !profile.deletedAt)
  }

  private async close(tx: Tx, checkoutId: string) {
    await tx
      .update(billingCheckouts)
      .set({ closedAt: new Date() })
      .where(and(eq(billingCheckouts.id, checkoutId), isNull(billingCheckouts.closedAt)))
  }

  private async recount(tx: Tx, userId: string) {
    const rows = await tx.select().from(subscriptions).where(eq(subscriptions.userId, userId))
    if (!rows.length) return
    const [known] = await tx.select().from(plusAccess).where(eq(plusAccess.userId, userId))
    const paid = new Date(Math.max(...rows.map(accessOf)))
    // Выданное вручную на больший срок оплата не укорачивает.
    if (known?.source === 'manual' && known.validUntil > paid) return
    const access = { validUntil: paid, source: 'subscription' as const }
    await tx
      .insert(plusAccess)
      .values({ userId, ...access })
      .onConflictDoUpdate({ target: plusAccess.userId, set: access })
  }
}

const key = (provider: string, providerId: string) =>
  and(eq(subscriptions.provider, provider), eq(subscriptions.providerId, providerId))
