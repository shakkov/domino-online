import { type Game, START_RATING } from '@domino/contracts'
import { and, asc, eq, inArray } from 'drizzle-orm'
import type { Db, Tx } from '../../db/index.ts'
import { playerStats } from '../../db/schema.ts'

export type PlayerStats = typeof playerStats.$inferSelect

export async function ratingOf(db: Db | Tx, userId: string, game: Game): Promise<number> {
  const [row] = await db
    .select({ rating: playerStats.rating })
    .from(playerStats)
    .where(and(eq(playerStats.userId, userId), eq(playerStats.game, game)))
  return row?.rating ?? START_RATING
}

/** Заводит недостающие строки статистики и отдаёт рейтинги. Порядок по user_id защищает от взаимной блокировки. */
export async function openStats(tx: Tx, game: Game, userIds: string[]): Promise<Map<string, number>> {
  const rows = [...userIds].sort().map((userId) => ({ userId, game }))
  await tx.insert(playerStats).values(rows).onConflictDoNothing()
  const found = await tx
    .select()
    .from(playerStats)
    .where(and(eq(playerStats.game, game), inArray(playerStats.userId, userIds)))
  return new Map(found.map((r) => [r.userId, r.rating]))
}

export const lockStats = (tx: Tx, game: Game, userIds: string[]): Promise<PlayerStats[]> =>
  tx
    .select()
    .from(playerStats)
    .where(and(eq(playerStats.game, game), inArray(playerStats.userId, userIds)))
    .orderBy(asc(playerStats.userId))
    .for('update')
