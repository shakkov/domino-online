import { eq, sql } from 'drizzle-orm'
import { uuidv7 } from 'uuidv7'
import type { Db, Tx } from './index.ts'
import { serverLease } from './schema.ts'

/**
 * Кто ведёт партии. При обновлении хостинг около минуты держит старый и новый сервер вместе, а партии живут
 * в памяти. Последний запущенный забирает их себе, запись прежнего в базу после этого не проходит.
 */
export class Lease {
  private readonly holder = uuidv7()
  private readonly db: Db
  private readonly onLost: () => void
  lostAt: number | null = null

  constructor(db: Db, onLost: () => void) {
    this.db = db
    this.onLost = onLost
  }

  /** Ждёт начатые записи прежнего сервера: блокировку строки они держат до конца своей транзакции. */
  async claim() {
    const { holder } = this
    await this.db
      .insert(serverLease)
      .values({ id: 1, holder })
      .onConflictDoUpdate({ target: serverLease.id, set: { holder, claimedAt: sql`now()` } })
  }

  /** Первый запрос в каждой транзакции, которая меняет партию. */
  async guard(tx: Tx) {
    const [row] = await tx.select().from(serverLease).where(eq(serverLease.id, 1)).for('share')
    if (row?.holder === this.holder) return
    this.lose()
    throw new Error('Партии ведёт другой сервер')
  }

  async check() {
    if (this.lostAt !== null) return
    const [row] = await this.db.select().from(serverLease).where(eq(serverLease.id, 1))
    if (row?.holder !== this.holder) this.lose()
  }

  private lose() {
    if (this.lostAt !== null) return
    this.lostAt = Date.now()
    this.onLost()
  }
}
