import type { Equipped, Goal, ItemKind, ItemPurchase, Look, Shop } from '@domino/contracts'
import { eq, inArray, sql } from 'drizzle-orm'
import type { Db, Tx } from '../../db/index.ts'
import { playerProgress, profiles, userEquipped, userItems } from '../../db/schema.ts'
import { AppError } from '../../errors.ts'
import type { Progress } from '../progress/progress.ts'
import type { Wallet } from '../wallet/wallet.ts'
import { CATALOG, type CatalogItem, DEFAULTS, findItem, goalOf, lookOf, wholeSet } from './catalog.ts'

/** Что выбрано у каждого из игроков. */
export async function equippedOf(db: Db | Tx, userIds: string[]): Promise<(userId: string) => Equipped> {
  const rows = await db.select().from(userEquipped).where(inArray(userEquipped.userId, userIds))
  return (userId) => ({
    ...DEFAULTS,
    ...Object.fromEntries(rows.filter((r) => r.userId === userId).map((r) => [r.kind, r.itemId])),
  })
}

/** Скины и уровни игроков для новой партии. */
export async function looksOf(tx: Tx, userIds: string[]): Promise<Map<string, Look>> {
  const equipped = await equippedOf(tx, userIds)
  const levels = await tx
    .select({ userId: playerProgress.userId, level: playerProgress.level })
    .from(playerProgress)
    .where(inArray(playerProgress.userId, userIds))
  const levelOf = (id: string) => levels.find((l) => l.userId === id)?.level ?? 1
  return new Map(userIds.map((id) => [id, lookOf(equipped(id), levelOf(id))]))
}

/** Магазин: фоны стола, скины, рамки и титулы. */
export class Items {
  private readonly db: Db
  private readonly wallet: Wallet
  private readonly progress: Progress
  constructor(db: Db, wallet: Wallet, progress: Progress) {
    this.db = db
    this.wallet = wallet
    this.progress = progress
  }

  async shop(userId: string): Promise<Shop> {
    // Один снимок на все запросы: иначе между ними могла бы пройти покупка.
    return this.db.transaction(
      async (tx) => {
        const owns = await this.ownership(tx, userId)
        const equipped = await equippedOf(tx, [userId])
        const [row] = await tx.select().from(playerProgress).where(eq(playerProgress.userId, userId))
        return {
          items: CATALOG.map((item) => ({ ...item, owned: owns(item) })),
          equipped: equipped(userId),
          goal: goalOf(row),
        }
      },
      { isolationLevel: 'repeatable read', accessMode: 'read only' },
    )
  }

  /** Списывает монеты и сразу ставит предмет. Повтор после успеха ничего не меняет. */
  async buy(
    userId: string,
    kind: string,
    id: string,
    seenPrice: number,
  ): Promise<ItemPurchase & { charged: boolean }> {
    const item = this.find(kind, id)
    const { update, ...result } = await this.db.transaction(async (tx) => {
      await this.lock(tx, userId)
      const [row] = await this.progress.lock(tx, [userId])
      if (!row) throw new AppError('UNAUTHORIZED')
      const balance = await this.wallet.lock(tx, userId)
      const owns = await this.ownership(tx, userId)
      const equipped = (await equippedOf(tx, [userId]))(userId)
      if (owns(item)) return { equipped, balance, charged: false, update: null }
      // Предмет за уровень купить нельзя.
      if (item.price === null) throw new AppError('ITEM_NOT_FOR_SALE')
      if (item.price !== seenPrice) throw new AppError('PRICE_CHANGED', { price: item.price })
      await tx
        .insert(userItems)
        .values({ userId, kind: item.kind, itemId: id, source: 'purchase', price: item.price })
      const left = await this.wallet.buyItem(tx, userId, `${kind}:${id}`, item.price)
      await this.put(tx, userId, item)
      if (row.goalKind === item.kind && row.goalItem === id) await this.putGoal(tx, userId, null)
      // Новый предмет может дать ступень достижения.
      const { update, gifts } = await this.progress.collect(tx, row)
      const balances = await this.wallet.give(tx, gifts)
      return {
        equipped: { ...equipped, [item.kind]: id },
        balance: balances.get(userId) ?? left,
        charged: true,
        update,
      }
    })
    if (update) this.progress.tell(userId, update)
    return result
  }

  async equip(userId: string, kind: ItemKind, id: string): Promise<{ equipped: Equipped }> {
    const item = this.find(kind, id)
    return this.db.transaction(async (tx) => {
      await this.lock(tx, userId)
      if (!(await this.ownership(tx, userId))(item)) throw new AppError('ITEM_NOT_OWNED')
      await this.put(tx, userId, item)
      return { equipped: (await equippedOf(tx, [userId]))(userId) }
    })
  }

  /** Ставит сохранённый набор целиком. */
  async equipAll(userId: string, look: Equipped): Promise<{ equipped: Equipped }> {
    return this.db.transaction(async (tx) => {
      await this.lock(tx, userId)
      const owns = await this.ownership(tx, userId)
      for (const [kind, id] of Object.entries(look)) {
        const item = findItem(kind, id)
        if (item && owns(item)) await this.put(tx, userId, item)
      }
      return { equipped: (await equippedOf(tx, [userId]))(userId) }
    })
  }

  /** Отмечает предмет, на который игрок копит. */
  async setGoal(
    userId: string,
    wanted: { kind: ItemKind; id: string } | null,
  ): Promise<{ goal: Goal | null }> {
    const item = wanted && this.find(wanted.kind, wanted.id)
    return this.db.transaction(async (tx) => {
      const [row] = await this.progress.lock(tx, [userId])
      if (!row) throw new AppError('UNAUTHORIZED')
      if (item && (!item.price || (await this.ownership(tx, userId))(item)))
        throw new AppError('ITEM_NOT_FOR_SALE')
      await this.putGoal(tx, userId, item)
      return { goal: item?.price ? { kind: item.kind, id: item.id, price: item.price } : null }
    })
  }

  private async putGoal(tx: Tx, userId: string, item: CatalogItem | null) {
    await tx
      .update(playerProgress)
      .set({ goalKind: item?.kind ?? null, goalItem: item?.id ?? null })
      .where(eq(playerProgress.userId, userId))
  }

  private find(kind: string, id: string): CatalogItem {
    const item = findItem(kind, id)
    if (!item) throw new AppError('NOT_FOUND')
    return item
  }

  private async put(tx: Tx, userId: string, { kind, id: itemId }: CatalogItem) {
    await tx
      .insert(userEquipped)
      .values({ userId, kind, itemId })
      .onConflictDoUpdate({ target: [userEquipped.userId, userEquipped.kind], set: { itemId } })
    // Копия на прежнем месте. Если она разойдётся с user_equipped, фон сменили на старом сервере.
    if (kind === 'background')
      await tx.update(profiles).set({ backgroundId: itemId }).where(eq(profiles.userId, userId))
  }

  /** При обновлении старый сервер ещё работает рядом. Переносит выбранное на нём, а покупки переносит сама база. */
  async adoptBackgrounds() {
    await this.db.execute(sql`
      insert into user_equipped (user_id, kind, item_id)
      select p.user_id, 'background', p.background_id
      from profiles p left join user_equipped e on e.user_id = p.user_id and e.kind = 'background'
      where p.deleted_at is null and p.background_id <> coalesce(e.item_id, ${DEFAULTS.background})
      on conflict (user_id, kind) do update set item_id = excluded.item_id`)
  }

  /** Профиль блокируем раньше кошелька, как при создании матча. */
  private async lock(tx: Tx, userId: string) {
    const [profile] = await tx.select().from(profiles).where(eq(profiles.userId, userId)).for('update')
    if (!profile || profile.deletedAt) throw new AppError('UNAUTHORIZED')
  }

  /** Бесплатное есть у всех, остальное куплено, выиграно, открыто уровнем или получено за комплект. */
  private async ownership(tx: Tx, userId: string): Promise<(item: CatalogItem) => boolean> {
    const bought = await tx
      .select({ kind: userItems.kind, id: userItems.itemId })
      .from(userItems)
      .where(eq(userItems.userId, userId))
    const [progress] = await tx
      .select({ level: playerProgress.level })
      .from(playerProgress)
      .where(eq(playerProgress.userId, userId))
    const level = progress?.level ?? 1
    return (item) =>
      item.price === 0 ||
      (item.level !== null && item.level <= level) ||
      bought.some((b) => b.kind === item.kind && b.id === item.id) ||
      wholeSet(item, bought)
  }
}
