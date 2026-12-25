import { randomInt } from 'node:crypto'
import type { ChestOpened, ChestResult, Chests as ChestsInfo, ItemRef } from '@domino/contracts'
import { and, asc, eq, isNull } from 'drizzle-orm'
import type { Db, Tx } from '../../db/index.ts'
import { chests, userItems } from '../../db/schema.ts'
import { AppError } from '../../errors.ts'
import type { Progress } from '../progress/progress.ts'
import type { Gift, Wallet } from '../wallet/wallet.ts'
import { leftOf, oddsOf, pick } from './odds.ts'

function draw(level: number, has: ItemRef[]): ChestResult {
  const one = pick(oddsOf(level, has), randomInt(100))
  if (one.kind === 'coins') return { kind: 'coins', amount: one.amount }
  const left = leftOf(one.rarity, has)
  const skin = left[randomInt(left.length)]
  if (!skin) throw new Error('Скин не выбран')
  return { kind: 'skin', item: { kind: skin.kind, id: skin.id }, rarity: one.rarity }
}

/** Бесплатный сундук за каждый уровень. Купить его нельзя, неоткрытый не сгорает. */
export class Chests {
  private readonly db: Db
  private readonly wallet: Wallet
  private readonly progress: Progress
  constructor(db: Db, wallet: Wallet, progress: Progress) {
    this.db = db
    this.wallet = wallet
    this.progress = progress
  }

  async list(userId: string): Promise<ChestsInfo> {
    const rows = await this.db
      .select({ id: chests.id, level: chests.level })
      .from(chests)
      .where(and(eq(chests.userId, userId), isNull(chests.openedAt)))
      .orderBy(asc(chests.level))
    const [next] = rows
    return {
      count: rows.length,
      next: next ? { ...next, odds: oddsOf(next.level, await this.has(this.db, userId)) } : null,
    }
  }

  /** Повтор отдаёт прежний результат и ничего не начисляет. */
  async open(userId: string, id: string): Promise<ChestOpened & { first: boolean }> {
    const { update, ...opened } = await this.db.transaction(async (tx) => {
      const [row] = await this.progress.lock(tx, [userId])
      if (!row) throw new AppError('UNAUTHORIZED')
      const mine = and(eq(chests.id, id), eq(chests.userId, userId))
      const [chest] = await tx.select().from(chests).where(mine).for('update')
      if (!chest) throw new AppError('NOT_FOUND')
      if (chest.result) {
        const balance = await this.wallet.lock(tx, userId)
        return { result: chest.result, balance, first: false, update: null }
      }
      const result = draw(chest.level, await this.has(tx, userId))
      await tx.update(chests).set({ openedAt: new Date(), result }).where(mine)
      const gifts: Gift[] = []
      if (result.kind === 'coins')
        gifts.push({
          userId,
          kind: 'chest',
          amount: result.amount,
          item: String(chest.level),
          key: `chest:${id}`,
        })
      else
        await tx.insert(userItems).values({
          userId,
          kind: result.item.kind,
          itemId: result.item.id,
          source: 'chest',
          price: 0,
        })
      // Новый скин может дать ступень достижения.
      const settled = await this.progress.collect(tx, row)
      const balances = await this.wallet.give(tx, [...gifts, ...settled.gifts])
      const balance = balances.get(userId) ?? (await this.wallet.lock(tx, userId))
      return { result, balance, first: true, update: settled.update }
    })
    if (update) this.progress.tell(userId, update)
    return opened
  }

  private has(db: Db | Tx, userId: string): Promise<ItemRef[]> {
    return db
      .select({ kind: userItems.kind, id: userItems.itemId })
      .from(userItems)
      .where(eq(userItems.userId, userId))
  }
}
