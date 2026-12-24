import { and, eq, isNull } from 'drizzle-orm'
import type { Tx } from '../../db/index.ts'
import { billingCheckouts, profiles } from '../../db/schema.ts'
import { AppError } from '../../errors.ts'
import type { Log } from '../../log.ts'
import type { PaymentProvider } from './provider.ts'

export type Checkout = typeof billingCheckouts.$inferSelect

/** По профилю события одного игрока идут по очереди. false: аккаунт удалён. */
export async function lockPlayer(tx: Tx, userId: string): Promise<boolean> {
  const [profile] = await tx.select().from(profiles).where(eq(profiles.userId, userId)).for('update')
  return Boolean(profile && !profile.deletedAt)
}

/** Сбой сервиса не наша ошибка, и игроку нужен понятный ответ. */
export async function askProvider<T>(log: Log, request: () => Promise<T>): Promise<T> {
  try {
    return await request()
  } catch (err) {
    log.error({ err }, 'billing provider failed')
    throw new AppError('BILLING_UNAVAILABLE')
  }
}

/** По этой странице больше не заплатить. */
export async function closeCheckout(tx: Tx, checkoutId: string) {
  await tx
    .update(billingCheckouts)
    .set({ closedAt: new Date() })
    .where(and(eq(billingCheckouts.id, checkoutId), isNull(billingCheckouts.closedAt)))
}

/**
 * Записывает новую оплату вместо прежних незаконченных: по двум открытым страницам списали бы дважды.
 * Игрок должен быть заблокирован до ответа сервиса, иначе два запроса сразу откроют две страницы.
 */
export async function newCheckout(
  tx: Tx,
  log: Log,
  provider: PaymentProvider,
  values: typeof billingCheckouts.$inferInsert & { kind: Checkout['kind'] },
): Promise<string> {
  const open = await tx
    .select()
    .from(billingCheckouts)
    .where(
      and(
        eq(billingCheckouts.userId, values.userId),
        eq(billingCheckouts.kind, values.kind),
        isNull(billingCheckouts.closedAt),
      ),
    )
  for (const { id } of open) {
    if (!(await askProvider(log, () => provider.closeCheckout(id)))) throw new AppError('PAYMENT_PENDING')
    await closeCheckout(tx, id)
  }
  const [row] = await tx.insert(billingCheckouts).values(values).returning()
  if (!row) throw new Error('Оплата не записана')
  return row.id
}
