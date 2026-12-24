import { type Equipped, LOOK_SETS, type LookSet, type LookSets } from '@domino/contracts'
import { and, asc, eq } from 'drizzle-orm'
import type { Db, Tx } from '../../db/index.ts'
import { lookSets, profiles } from '../../db/schema.ts'
import { AppError } from '../../errors.ts'
import { equippedOf, type Items } from '../items/items.ts'
import { hasPlus } from './access.ts'

/** Сохранённые наборы вида. Лишние после конца подписки остаются, но поставить можно только первые. */
export class Looks {
  private readonly db: Db
  private readonly items: Items
  constructor(db: Db, items: Items) {
    this.db = db
    this.items = items
  }

  async list(userId: string, db: Db | Tx = this.db): Promise<LookSets> {
    const sets = await db
      .select({ id: lookSets.id, name: lookSets.name, items: lookSets.items })
      .from(lookSets)
      .where(eq(lookSets.userId, userId))
      .orderBy(asc(lookSets.createdAt), asc(lookSets.id))
    return { sets, limit: (await hasPlus(db, userId)) ? LOOK_SETS.plus : LOOK_SETS.free }
  }

  /** Запоминает то, что стоит сейчас. */
  async save(userId: string, name: string): Promise<LookSets> {
    return this.db.transaction(async (tx) => {
      // Два запроса сразу не должны превысить предел.
      const [profile] = await tx.select().from(profiles).where(eq(profiles.userId, userId)).for('update')
      if (!profile || profile.deletedAt) throw new AppError('UNAUTHORIZED')
      const { sets, limit } = await this.list(userId, tx)
      if (sets.length >= limit) throw new AppError('LOOKS_FULL')
      await tx.insert(lookSets).values({ userId, name, items: (await equippedOf(tx, [userId]))(userId) })
      return this.list(userId, tx)
    })
  }

  async rename(userId: string, id: string, name: string): Promise<LookSets> {
    const renamed = await this.db.update(lookSets).set({ name }).where(mine(userId, id)).returning()
    if (!renamed.length) throw new AppError('NOT_FOUND')
    return this.list(userId)
  }

  async remove(userId: string, id: string): Promise<LookSets> {
    await this.db.delete(lookSets).where(mine(userId, id))
    return this.list(userId)
  }

  async wear(userId: string, id: string): Promise<{ equipped: Equipped }> {
    const { sets, limit } = await this.list(userId)
    const at = sets.findIndex((s) => s.id === id)
    const set: LookSet | undefined = sets[at]
    if (!set) throw new AppError('NOT_FOUND')
    if (at >= limit) throw new AppError('PLUS_REQUIRED')
    return this.items.equipAll(userId, set.items)
  }
}

const mine = (userId: string, id: string) => and(eq(lookSets.id, id), eq(lookSets.userId, userId))
