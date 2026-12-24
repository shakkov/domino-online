import type { ItemRef, Me } from '@domino/contracts'
import { and, eq } from 'drizzle-orm'
import type { Db, Tx } from '../../db/index.ts'
import { playerSeason, plusAccess, userItems } from '../../db/schema.ts'
import { CATALOG } from '../items/catalog.ts'
import type { Progress } from '../progress/progress.ts'
import { dayOf } from '../progress/quests.ts'
import type { Seasons } from '../seasons/seasons.ts'
import { plusTrack } from '../seasons/track.ts'
import type { Wallet } from '../wallet/wallet.ts'
import { hasPlus, ownedOf } from './access.ts'

/** Месяц по часам сервера, например 2027-01. */
const monthOf = (when: Date) => dayOf(when).slice(0, 7)
const skinOf = (month: string): ItemRef | null => {
  const item = CATALOG.find((i) => i.month === month)
  return item ? { kind: item.kind, id: item.id } : null
}

/** Что даёт подписка «Дубль+», кроме отсутствия рекламы и разборов. */
export class Plus {
  private readonly db: Db
  private readonly progress: Progress
  private readonly wallet: Wallet
  private readonly seasons: Seasons
  constructor(db: Db, progress: Progress, wallet: Wallet, seasons: Seasons) {
    this.db = db
    this.progress = progress
    this.wallet = wallet
    this.seasons = seasons
  }

  async me(userId: string): Promise<Me['plus']> {
    const [row] = await this.db.select().from(plusAccess).where(eq(plusAccess.userId, userId))
    if (!row) return { active: false, until: null, badge: true, monthSkin: null, ended: false }
    const now = new Date()
    const active = row.validUntil > now
    if (active) await this.give(userId)
    const month = monthOf(now)
    return {
      active,
      until: row.validUntil.toISOString(),
      badge: row.showBadge,
      monthSkin: active && row.monthSeen !== month ? skinOf(month) : null,
      ended: !active && row.endSeen?.getTime() !== row.validUntil.getTime(),
    }
  }

  /** Выдаёт то, что уже положено: скин месяца и пройденные шаги второй дорожки. Остаётся у игрока навсегда. */
  async give(userId: string) {
    if (!(await hasPlus(this.db, userId)) || !(await this.missing(this.db, userId)).length) return
    const update = await this.db.transaction(async (tx) => {
      const [row] = await this.progress.lock(tx, [userId])
      const items = row ? await this.missing(tx, userId) : []
      if (!row || !items.length) return null
      await tx
        .insert(userItems)
        .values(
          items.map(({ kind, id }) => ({ userId, kind, itemId: id, source: 'plus' as const, price: 0 })),
        )
      // Новые скины могут дать ступень достижения.
      const { update, gifts } = await this.progress.collect(tx, row)
      await this.wallet.give(tx, gifts)
      return update
    })
    if (update) this.progress.tell(userId, update)
  }

  private async missing(db: Db | Tx, userId: string): Promise<ItemRef[]> {
    const now = new Date()
    const month = skinOf(monthOf(now))
    const season = await this.seasons.at(db, now)
    const track = season ? plusTrack(season.id) : []
    const [mine] = season
      ? await db
          .select({ step: playerSeason.step })
          .from(playerSeason)
          .where(and(eq(playerSeason.seasonId, season.id), eq(playerSeason.userId, userId)))
      : []
    const due = [
      ...(month ? [month] : []),
      ...track.filter((s) => s.n <= (mine?.step ?? 0)).map((s) => s.item),
    ]
    if (!due.length) return []
    const has = await ownedOf(db, userId, due)
    return due.filter((item) => !has(item))
  }

  /** Окно со скином месяца или о конце подписки показано, больше его не открываем. */
  async seen(userId: string, what: 'month' | 'end') {
    await this.db
      .update(plusAccess)
      .set(what === 'month' ? { monthSeen: monthOf(new Date()) } : { endSeen: plusAccess.validUntil })
      .where(eq(plusAccess.userId, userId))
  }

  async showBadge(userId: string, showBadge: boolean) {
    await this.db.update(plusAccess).set({ showBadge }).where(eq(plusAccess.userId, userId))
  }
}
