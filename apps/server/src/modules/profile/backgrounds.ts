import type { BackgroundPurchase, Backgrounds as Shop } from '@domino/contracts'
import { eq } from 'drizzle-orm'
import type { Db, Tx } from '../../db/index.ts'
import { profiles, userBackgrounds, wallets } from '../../db/schema.ts'
import { AppError } from '../../errors.ts'
import type { Wallet } from '../wallet/wallet.ts'

/** Фоны стола. Id попадает в базу, поэтому менять и удалять его нельзя. Названия и цвета знает клиент. */
const CATALOG = new Map([
  ['dusk', 0],
  ['cobalt', 0],
  ['felt', 300],
  ['asphalt', 300],
  ['walnut', 600],
  ['plum', 600],
  ['sea', 1200],
  ['carpet', 1200],
])

export class Backgrounds {
  private readonly db: Db
  private readonly wallet: Wallet
  constructor(db: Db, wallet: Wallet) {
    this.db = db
    this.wallet = wallet
  }

  async list(userId: string): Promise<Shop> {
    // Одним запросом: иначе между двумя могла бы пройти покупка.
    const rows = await this.db
      .select({ selected: profiles.backgroundId, owned: userBackgrounds.backgroundId })
      .from(profiles)
      .leftJoin(userBackgrounds, eq(userBackgrounds.userId, profiles.userId))
      .where(eq(profiles.userId, userId))
    const [first] = rows
    if (!first) throw new AppError('NOT_FOUND')
    const owned = new Set(rows.map((r) => r.owned))
    return {
      items: [...CATALOG].map(([id, price]) => ({ id, price, owned: price === 0 || owned.has(id) })),
      selected: first.selected,
    }
  }

  /** Списывает монеты и сразу ставит фон на стол. Повтор после успеха ничего не меняет. */
  async buy(
    userId: string,
    id: string,
    seenPrice: number,
  ): Promise<BackgroundPurchase & { charged: boolean }> {
    const price = this.price(id)
    return this.db.transaction(async (tx) => {
      const selected = await this.lock(tx, userId)
      const [purse] = await tx.select().from(wallets).where(eq(wallets.userId, userId)).for('update')
      if (!purse) throw new Error('Нет кошелька')
      if (await this.owns(tx, userId, id)) return { selected, balance: purse.balance, charged: false }
      if (price !== seenPrice) throw new AppError('PRICE_CHANGED', { price })
      await tx.insert(userBackgrounds).values({ userId, backgroundId: id, price })
      const balance = await this.wallet.buyBackground(tx, userId, id, price)
      await tx.update(profiles).set({ backgroundId: id }).where(eq(profiles.userId, userId))
      return { selected: id, balance, charged: true }
    })
  }

  async select(userId: string, id: string) {
    this.price(id)
    await this.db.transaction(async (tx) => {
      await this.lock(tx, userId)
      if (!(await this.owns(tx, userId, id))) throw new AppError('BACKGROUND_NOT_OWNED')
      await tx.update(profiles).set({ backgroundId: id }).where(eq(profiles.userId, userId))
    })
    return { selected: id }
  }

  private price(id: string): number {
    const price = CATALOG.get(id)
    if (price === undefined) throw new AppError('NOT_FOUND')
    return price
  }

  /** Профиль блокируем раньше кошелька, как при создании матча. */
  private async lock(tx: Tx, userId: string): Promise<string> {
    const [profile] = await tx.select().from(profiles).where(eq(profiles.userId, userId)).for('update')
    if (!profile || profile.deletedAt) throw new AppError('UNAUTHORIZED')
    return profile.backgroundId
  }

  private async owns(tx: Tx, userId: string, id: string): Promise<boolean> {
    if (this.price(id) === 0) return true
    const rows = await tx
      .select({ id: userBackgrounds.backgroundId })
      .from(userBackgrounds)
      .where(eq(userBackgrounds.userId, userId))
    return rows.some((r) => r.id === id)
  }
}
