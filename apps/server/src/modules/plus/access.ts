import type { ItemRef } from '@domino/contracts'
import { and, eq, gt, inArray, sql } from 'drizzle-orm'
import type { Db, Tx } from '../../db/index.ts'
import { plusAccess, userItems } from '../../db/schema.ts'

/** Открыт ли игроку «Дубль+». Другой проверки этого права на сервере нет. */
export async function hasPlus(db: Db | Tx, userId: string): Promise<boolean> {
  const rows = await db
    .select({ id: plusAccess.userId })
    .from(plusAccess)
    .where(and(eq(plusAccess.userId, userId), gt(plusAccess.validUntil, new Date())))
  return rows.length > 0
}

/** Виден ли значок у ника. Для запросов, где plus_access присоединена к профилю. */
export const plusBadge = sql<boolean>`coalesce(${plusAccess.validUntil} > now() and ${plusAccess.showBadge}, false)`

/** У кого из игроков виден значок. */
export async function badgedOf(db: Db | Tx, userIds: string[]): Promise<Set<string>> {
  const rows = await db
    .select({ id: plusAccess.userId })
    .from(plusAccess)
    .where(and(inArray(plusAccess.userId, userIds), plusBadge))
  return new Set(rows.map((r) => r.id))
}

/** Какие из этих предметов у игрока уже есть. */
export async function ownedOf(
  db: Db | Tx,
  userId: string,
  items: ItemRef[],
): Promise<(item: ItemRef) => boolean> {
  const rows = await db
    .select({ kind: userItems.kind, id: userItems.itemId })
    .from(userItems)
    .where(
      and(
        eq(userItems.userId, userId),
        inArray(
          userItems.itemId,
          items.map((i) => i.id),
        ),
      ),
    )
  return (item) => rows.some((r) => r.kind === item.kind && r.id === item.id)
}
