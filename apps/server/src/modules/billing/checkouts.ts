import { and, eq, gt, isNull } from 'drizzle-orm'
import type { Db, Tx } from '../../db/index.ts'
import { billingCheckouts, profiles } from '../../db/schema.ts'
import { AppError } from '../../errors.ts'
import type { Log } from '../../log.ts'
import type { PaymentProvider } from './provider.ts'

export type Checkout = typeof billingCheckouts.$inferSelect

/** Дольше об оплате не спрашиваем: сервисы повторяют уведомления не больше трёх дней. */
const FORGOTTEN = 3 * 24 * 60 * 60_000

/** По профилю события одного игрока идут по очереди. false: аккаунт удалён. */
export async function lockPlayer(tx: Tx, userId: string): Promise<boolean> {
  const [profile] = await tx.select().from(profiles).where(eq(profiles.userId, userId)).for('update')
  return Boolean(profile && !profile.deletedAt)
}

/** Сбой сервиса не наша ошибка, и игроку нужен понятный ответ. Внутри транзакции не вызывать. */
export async function askProvider<T>(log: Log, request: () => Promise<T>): Promise<T> {
  try {
    return await request()
  } catch (err) {
    log.error({ err }, 'billing provider failed')
    throw new AppError('BILLING_UNAVAILABLE')
  }
}

/** По этой странице больше не заплатить. */
export async function closeCheckout(db: Db | Tx, checkoutId: string) {
  await db
    .update(billingCheckouts)
    .set({ closedAt: new Date() })
    .where(and(eq(billingCheckouts.id, checkoutId), isNull(billingCheckouts.closedAt)))
}

/** Незаконченные оплаты, уведомления о которых могли потеряться. */
export function unfinished(db: Db, kind: Checkout['kind']) {
  return db
    .select({ id: billingCheckouts.id })
    .from(billingCheckouts)
    .where(
      and(
        eq(billingCheckouts.kind, kind),
        isNull(billingCheckouts.closedAt),
        gt(billingCheckouts.createdAt, new Date(Date.now() - FORGOTTEN)),
      ),
    )
}

/** Сбой на одной оплате не мешает остальным. */
export async function each(log: Log, jobs: (() => Promise<unknown>)[]) {
  for (const job of jobs) await job().catch((err) => log.error({ err }, 'payment check failed'))
}

type Order = {
  userId: string
  kind: Checkout['kind']
  /** Блокирует игрока, проверяет, можно ли ему платить, и отдаёт, за что. */
  allow(tx: Tx): Promise<Omit<typeof billingCheckouts.$inferInsert, 'userId' | 'kind'>>
  /** Адрес страницы оплаты. */
  page(checkoutId: string): Promise<string>
  /** Спрашивает сервис об оплате, уведомление о которой ещё не дошло. */
  check(checkoutId: string): Promise<void>
}

/**
 * Открывает страницу оплаты вместо прежних незаконченных: по двум открытым списали бы дважды.
 * Запросы игрока идут по очереди в памяти: сервер один, а замок в базе на время ответа сервиса занял бы соединение.
 */
export class Checkouts {
  private readonly db: Db
  private readonly log: Log
  private readonly turns = new Map<string, Promise<unknown>>()
  constructor(db: Db, log: Log) {
    this.db = db
    this.log = log
  }

  async open(provider: PaymentProvider, order: Order): Promise<{ id: string; url: string }> {
    const key = `${order.kind}:${order.userId}`
    const before = this.turns.get(key)
    const turn = (async () => {
      await before?.catch(() => {})
      return this.replace(provider, order)
    })()
    this.turns.set(key, turn)
    try {
      return await turn
    } finally {
      if (this.turns.get(key) === turn) this.turns.delete(key)
    }
  }

  private async replace(provider: PaymentProvider, { userId, kind, allow, page, check }: Order) {
    await this.db.transaction(allow)
    const open = await this.db
      .select()
      .from(billingCheckouts)
      .where(
        and(
          eq(billingCheckouts.userId, userId),
          eq(billingCheckouts.kind, kind),
          isNull(billingCheckouts.closedAt),
        ),
      )
    for (const { id } of open) {
      if (!(await askProvider(this.log, () => provider.closeCheckout(id)))) {
        // Уже заплатили. Уведомление могло потеряться, поэтому спрашиваем сами.
        await each(this.log, [() => check(id)])
        throw new AppError('PAYMENT_PENDING')
      }
      await closeCheckout(this.db, id)
    }
    // Пока сервис отвечал, всё могло измениться: проверяем ещё раз.
    const id = await this.db.transaction(async (tx) => {
      const what = await allow(tx)
      const [row] = await tx
        .insert(billingCheckouts)
        .values({ ...what, userId, kind })
        .returning()
      if (!row) throw new Error('Оплата не записана')
      return row.id
    })
    return { id, url: await askProvider(this.log, () => page(id)) }
  }
}
