import type { Me, Player, Stats } from '@domino/contracts'
import { and, eq, ne, or, sql } from 'drizzle-orm'
import type { Db } from '../../db/index.ts'
import { account, matchPlayers, profiles, session, user, verification } from '../../db/schema.ts'
import { AppError, uniqueViolation } from '../../errors.ts'
import type { Auth } from '../auth/auth.ts'
import type { Wallet } from '../wallet/wallet.ts'

export type Profile = typeof profiles.$inferSelect

export const BOT: Player = { kind: 'bot', nickname: 'Бот', avatarId: 0, rating: null }
export const toPlayer = (
  p: Pick<Profile, 'nickname' | 'avatarId' | 'rating'> | null,
  rating?: number | null,
): Player =>
  p?.nickname
    ? { kind: 'human', nickname: p.nickname, avatarId: p.avatarId, rating: rating ?? p.rating }
    : { kind: 'deleted', nickname: 'Удалённый игрок', avatarId: 4, rating: null }

export class Profiles {
  private readonly db: Db
  private readonly wallet: Wallet
  constructor(db: Db, wallet: Wallet) {
    this.db = db
    this.wallet = wallet
  }

  /** Сессия бывает только у подтверждённой почты, поэтому первый запрос заводит профиль, кошелёк и подарок. */
  async ensure(userId: string): Promise<Profile> {
    const [found] = await this.db.select().from(profiles).where(eq(profiles.userId, userId))
    if (found) return found
    return this.db.transaction(async (tx) => {
      await tx.insert(profiles).values({ userId }).onConflictDoNothing()
      await this.wallet.open(tx, userId)
      const [created] = await tx.select().from(profiles).where(eq(profiles.userId, userId))
      if (!created) throw new Error('Профиль не создан')
      return created
    })
  }

  /** Профиль с ником: без него играть нельзя. */
  async ready(userId: string): Promise<Profile & { nickname: string }> {
    const profile = await this.ensure(userId)
    if (!profile.nickname)
      throw new AppError('VALIDATION_FAILED', { fields: { nickname: 'Сначала выберите ник' } })
    return { ...profile, nickname: profile.nickname }
  }

  async me(account: { id: string; email: string }): Promise<Me> {
    const profile = await this.ensure(account.id)
    const [balance, topupRemaining, [active]] = await Promise.all([
      this.wallet.balance(account.id),
      this.wallet.topupRemaining(account.id),
      this.db
        .select({ id: matchPlayers.matchId })
        .from(matchPlayers)
        .where(and(eq(matchPlayers.userId, account.id), eq(matchPlayers.active, true))),
    ])
    return {
      id: account.id,
      email: account.email,
      nickname: profile.nickname,
      avatarId: profile.avatarId,
      rating: profile.rating,
      games: profile.games,
      createdAt: profile.createdAt.toISOString(),
      balance,
      topupRemaining,
      activeMatchId: active?.id ?? null,
    }
  }

  async update(userId: string, patch: { nickname: string; avatarId: number }) {
    await this.ensure(userId)
    try {
      await this.db.update(profiles).set(patch).where(eq(profiles.userId, userId))
    } catch (e) {
      if (uniqueViolation(e) === 'profiles_nickname') throw new AppError('NICKNAME_TAKEN')
      throw e
    }
  }

  async nicknameFree(userId: string, nickname: string): Promise<boolean> {
    const rows = await this.db
      .select({ id: profiles.userId })
      .from(profiles)
      .where(and(sql`lower(${profiles.nickname}) = lower(${nickname})`, ne(profiles.userId, userId)))
      .limit(1)
    return rows.length === 0
  }

  async stats(userId: string): Promise<Stats> {
    const { rating, games, wins, losses, draws, bestStreak } = await this.ensure(userId)
    return { rating, games, wins, losses, draws, bestStreak }
  }

  async checkPassword(auth: Auth, userId: string, password: string): Promise<boolean> {
    const [row] = await this.db
      .select({ hash: account.password })
      .from(account)
      .where(and(eq(account.userId, userId), eq(account.providerId, 'credential')))
    if (!row?.hash) return false
    return (await auth.$context).password.verify({ hash: row.hash, password })
  }

  /** Личные данные стираются, матчи и журнал монет остаются. */
  async remove(userId: string) {
    await this.db.transaction(async (tx) => {
      const [profile] = await tx.select().from(profiles).where(eq(profiles.userId, userId)).for('update')
      if (!profile) throw new AppError('NOT_FOUND')
      const playing = await tx
        .select({ id: matchPlayers.matchId })
        .from(matchPlayers)
        .where(and(eq(matchPlayers.userId, userId), eq(matchPlayers.active, true)))
      if (playing.length) throw new AppError('ALREADY_IN_MATCH')
      const [row] = await tx.select({ email: user.email }).from(user).where(eq(user.id, userId))
      await tx
        .update(profiles)
        .set({ nickname: null, avatarId: 0, deletedAt: new Date() })
        .where(eq(profiles.userId, userId))
      await tx.delete(session).where(eq(session.userId, userId))
      await tx.delete(account).where(eq(account.userId, userId))
      if (row) {
        await tx
          .delete(verification)
          .where(
            or(
              eq(verification.value, userId),
              eq(verification.identifier, `email-verification-otp-${row.email}`),
            ),
          )
      }
      await tx
        .update(user)
        .set({
          email: `${userId}@deleted.invalid`,
          name: '',
          image: null,
          emailVerified: false,
          updatedAt: new Date(),
        })
        .where(eq(user.id, userId))
    })
  }
}
