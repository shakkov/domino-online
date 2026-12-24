import {
  type Page,
  SIGNUP_BONUS,
  TOPUP_DAY_LIMIT,
  type TopupResult,
  type WalletEntry,
  type WalletKind,
} from '@domino/contracts'
import { and, asc, desc, eq, gte, inArray, lt, or, sql } from 'drizzle-orm'
import type { Db, Tx } from '../../db/index.ts'
import { matches, matchPlayers, profiles, topups, walletEntries, wallets } from '../../db/schema.ts'
import { AppError } from '../../errors.ts'

const DELETED = 'Удалённый игрок'
const PAGE = 20
const DAY = 24 * 60 * 60_000
/** Пополнение, оборванное падением сервера, перестаёт занимать лимит через 5 минут. */
const PENDING_TTL = 5 * 60_000

export interface TopupProvider {
  readonly name: string
  /** Повтор с тем же ключом не списывает деньги второй раз. */
  charge(input: { key: string; amount: number; simulateFailure: boolean }): Promise<boolean>
}

export class TestProvider implements TopupProvider {
  readonly name = 'test'
  async charge(input: { simulateFailure: boolean }) {
    return !input.simulateFailure
  }
}

type Entry = {
  userId: string
  kind: WalletKind
  amount: number
  key: string
  matchId?: string
  topupId?: string
  backgroundId?: string
}

/** Единственное место, где меняется баланс. */
export class Wallet {
  private readonly db: Db
  private readonly provider: TopupProvider
  constructor(db: Db, provider: TopupProvider = new TestProvider()) {
    this.db = db
    this.provider = provider
  }

  async balance(userId: string): Promise<number> {
    const [row] = await this.db.select().from(wallets).where(eq(wallets.userId, userId))
    return row?.balance ?? 0
  }

  /** Проводит записи одной транзакцией. Кошельки блокируются по порядку user_id. */
  private async post(tx: Tx, entries: Entry[]): Promise<Map<string, number>> {
    const ids = [...new Set(entries.map((e) => e.userId))]
    if (!ids.length) return new Map()
    const rows = await tx
      .select()
      .from(wallets)
      .where(inArray(wallets.userId, ids))
      .orderBy(asc(wallets.userId))
      .for('update')
    const balances = new Map(rows.map((r) => [r.userId, r.balance]))
    for (const e of entries) {
      const before = balances.get(e.userId)
      if (before === undefined) throw new Error('Нет кошелька')
      const after = before + e.amount
      const inserted = await tx
        .insert(walletEntries)
        .values({
          userId: e.userId,
          kind: e.kind,
          amount: e.amount,
          balanceAfter: after,
          matchId: e.matchId,
          topupId: e.topupId,
          backgroundId: e.backgroundId,
          idempotencyKey: e.key,
        })
        .onConflictDoNothing({ target: walletEntries.idempotencyKey })
        .returning({ id: walletEntries.id })
      if (!inserted.length) continue
      if (after < 0) throw new AppError('INSUFFICIENT_FUNDS', { userId: e.userId })
      balances.set(e.userId, after)
      await tx.update(wallets).set({ balance: after }).where(eq(wallets.userId, e.userId))
    }
    return balances
  }

  async open(tx: Tx, userId: string) {
    await tx.insert(wallets).values({ userId }).onConflictDoNothing()
    await this.post(tx, [{ userId, kind: 'signup_bonus', amount: SIGNUP_BONUS, key: `signup:${userId}` }])
  }

  holdStakes(tx: Tx, matchId: string, stake: number, userIds: string[]) {
    return this.post(
      tx,
      userIds.map((userId) => ({
        userId,
        kind: 'stake_hold',
        amount: -stake,
        matchId,
        key: `match:${matchId}:hold:${userId}`,
      })),
    )
  }

  payout(tx: Tx, matchId: string, stake: number, winnerId: string) {
    return this.post(tx, [
      { userId: winnerId, kind: 'payout', amount: stake * 2, matchId, key: `match:${matchId}:payout` },
    ])
  }

  refund(tx: Tx, matchId: string, stake: number, userIds: string[]) {
    return this.post(
      tx,
      userIds.map((userId) => ({
        userId,
        kind: 'refund',
        amount: stake,
        matchId,
        key: `match:${matchId}:refund:${userId}`,
      })),
    )
  }

  /** Списывает цену фона и возвращает новый баланс. */
  async buyBackground(tx: Tx, userId: string, backgroundId: string, price: number): Promise<number> {
    const key = `background:${userId}:${backgroundId}`
    const balances = await this.post(tx, [{ userId, kind: 'purchase', amount: -price, backgroundId, key }])
    return balances.get(userId) ?? 0
  }

  async topupRemaining(userId: string, db: Db | Tx = this.db): Promise<number> {
    const now = Date.now()
    const [row] = await db
      .select({ used: sql<number>`coalesce(sum(${topups.amount}), 0)::int` })
      .from(topups)
      .where(
        and(
          eq(topups.userId, userId),
          or(
            and(eq(topups.status, 'succeeded'), gte(topups.createdAt, new Date(now - DAY))),
            and(eq(topups.status, 'pending'), gte(topups.createdAt, new Date(now - PENDING_TTL))),
          ),
        ),
      )
    return Math.max(0, TOPUP_DAY_LIMIT - (row?.used ?? 0))
  }

  async topup(
    userId: string,
    amount: number,
    clientKey: string,
    simulateFailure: boolean,
  ): Promise<TopupResult> {
    const own = and(eq(topups.userId, userId), eq(topups.clientKey, clientKey))
    const topup = await this.db.transaction(async (tx) => {
      // Блокировка кошелька не даёт двум одновременным пополнениям вместе превысить лимит.
      await tx.select().from(wallets).where(eq(wallets.userId, userId)).for('update')
      const [known] = await tx.select().from(topups).where(own)
      // Ключ принадлежит одной попытке: с другой суммой это уже другое пополнение.
      if (known && known.amount !== amount) {
        throw new AppError('VALIDATION_FAILED', { fields: { clientKey: 'Ключ уже использован' } })
      }
      if (known && known.status !== 'failed') return known
      if (amount > (await this.topupRemaining(userId, tx))) throw new AppError('TOPUP_LIMIT_EXCEEDED')
      const values = { amount, status: 'pending' as const, createdAt: new Date() }
      const [row] = known
        ? await tx.update(topups).set(values).where(own).returning()
        : await tx
            .insert(topups)
            .values({ ...values, userId, clientKey, provider: this.provider.name })
            .returning()
      if (!row) throw new AppError('TOPUP_FAILED')
      return row
    })

    if (topup.status === 'pending') {
      const paid = await this.provider
        .charge({ key: topup.id, amount: topup.amount, simulateFailure })
        .catch(() => false)
      await this.db.transaction(async (tx) => {
        const changed = await tx
          .update(topups)
          .set({ status: paid ? 'succeeded' : 'failed' })
          .where(and(eq(topups.id, topup.id), eq(topups.status, 'pending')))
          .returning({ id: topups.id })
        if (paid && changed.length) {
          await this.post(tx, [
            { userId, kind: 'topup', amount: topup.amount, topupId: topup.id, key: `topup:${topup.id}` },
          ])
        }
      })
      if (!paid) throw new AppError('TOPUP_FAILED')
    }
    return {
      amount: topup.amount,
      balance: await this.balance(userId),
      topupRemaining: await this.topupRemaining(userId),
    }
  }

  async entries(
    userId: string,
    filter: 'match' | 'topup' | undefined,
    cursor?: string,
  ): Promise<Page<WalletEntry>> {
    const kinds: WalletKind[] | null =
      filter === 'match'
        ? ['stake_hold', 'payout', 'refund']
        : filter === 'topup'
          ? ['topup', 'signup_bonus']
          : null
    const rows = await this.db
      .select({
        entry: walletEntries,
        game: matches.game,
        status: matches.status,
        opponent: profiles.nickname,
      })
      .from(walletEntries)
      .leftJoin(matches, eq(matches.id, walletEntries.matchId))
      .leftJoin(
        matchPlayers,
        and(
          eq(matchPlayers.matchId, walletEntries.matchId),
          sql`${matchPlayers.userId} <> ${walletEntries.userId}`,
        ),
      )
      .leftJoin(profiles, eq(profiles.userId, matchPlayers.userId))
      .where(
        and(
          eq(walletEntries.userId, userId),
          kinds ? inArray(walletEntries.kind, kinds) : undefined,
          cursor ? lt(walletEntries.id, cursor) : undefined,
        ),
      )
      .orderBy(desc(walletEntries.id))
      .limit(PAGE + 1)
    const items = rows.slice(0, PAGE).map(
      ({ entry, game, status, opponent }): WalletEntry => ({
        id: entry.id,
        kind: entry.kind,
        amount: entry.amount,
        balanceAfter: entry.balanceAfter,
        opponent: game ? (opponent ?? DELETED) : null,
        game,
        cancelled: status === 'cancelled',
        backgroundId: entry.backgroundId,
        createdAt: entry.createdAt.toISOString(),
      }),
    )
    return { items, nextCursor: rows.length > PAGE ? (items.at(-1)?.id ?? null) : null }
  }
}
