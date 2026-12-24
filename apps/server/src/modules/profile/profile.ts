import { GAMES, type Game, type Me, type Player, START_RATING, type Stats } from '@domino/contracts'
import { and, count, eq, gt, ne, sql } from 'drizzle-orm'
import { uuidv7 } from 'uuidv7'
import type { Db, Tx } from '../../db/index.ts'
import {
  account,
  matches,
  matchPlayers,
  playerStats,
  profiles,
  recoveryCodes,
  rooms,
  session,
  user,
} from '../../db/schema.ts'
import { AppError, uniqueViolation } from '../../errors.ts'
import type { Auth } from '../auth/auth.ts'
import type { Wallet } from '../wallet/wallet.ts'

/** За этими именами игра говорит сама, игроку их не отдаём. Записаны в виде, который даёт skeleton. */
const RESERVED = [
  ...['бот', 'bot', 'удаленный игрок', 'дубль', 'поддержка', 'support'],
  ...['админ', 'администратор', 'admin', 'administrator', 'модер', 'модератор', 'moderator'],
]
const LOOKALIKE: Record<string, string> = {
  ...{ a: 'а', b: 'в', c: 'с', e: 'е', h: 'н', k: 'к', m: 'м', o: 'о', p: 'р', t: 'т', x: 'х', y: 'у' },
  ...{ u: 'и', r: 'г', n: 'п', g: 'д', 0: 'о', 3: 'з', 6: 'б', ё: 'е', і: 'и', i: 'и', l: 'л' },
}
/** Одинаковый вид для ников, которые легко перепутать: «Bот», «6от» и «б_о_т» превращаются в одно и то же. */
const skeleton = (name: string) =>
  [...name.normalize('NFKC').toLowerCase()]
    .filter((c) => /[\p{L}\p{N}]/u.test(c))
    .map((c) => LOOKALIKE[c] ?? c)
    .join('')
const reserved = new Set(RESERVED.map(skeleton))
// «B» похожа и на «в», и на «б».
const isReserved = (name: string) =>
  reserved.has(skeleton(name)) || reserved.has(skeleton(name.replace(/b/gi, 'б')))

/** Вход идёт по нику, но Better Auth требует почту у каждого: даём ей несуществующий адрес. */
export const internalEmail = () => `${uuidv7()}@players.invalid`

export type Profile = typeof profiles.$inferSelect

export const BOT: Player = { kind: 'bot', nickname: 'Бот', avatarId: 0, rating: null }
export const toPlayer = (p: Pick<Profile, 'nickname' | 'avatarId'> | null, rating: number | null): Player =>
  p?.nickname
    ? { kind: 'human', nickname: p.nickname, avatarId: p.avatarId, rating }
    : { kind: 'deleted', nickname: 'Удалённый игрок', avatarId: 4, rating: null }

export class Profiles {
  private readonly db: Db
  private readonly wallet: Wallet
  constructor(db: Db, wallet: Wallet) {
    this.db = db
    this.wallet = wallet
  }

  /** Первый запрос с сессией заводит профиль, кошелёк и подарок. */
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

  async me(account: { id: string }): Promise<Me> {
    const profile = await this.ensure(account.id)
    const [balance, topupRemaining, [active], [room], stats, [recovery]] = await Promise.all([
      this.wallet.balance(account.id),
      this.wallet.topupRemaining(account.id),
      this.db
        .select({ id: matchPlayers.matchId })
        .from(matchPlayers)
        .where(and(eq(matchPlayers.userId, account.id), eq(matchPlayers.active, true))),
      this.db
        .select({ code: rooms.code, game: rooms.game, stake: rooms.stake })
        .from(rooms)
        .where(and(eq(rooms.hostId, account.id), eq(rooms.status, 'open'), gt(rooms.expiresAt, new Date()))),
      this.db.select().from(playerStats).where(eq(playerStats.userId, account.id)),
      this.db
        .select({ confirmedAt: recoveryCodes.confirmedAt })
        .from(recoveryCodes)
        .where(eq(recoveryCodes.userId, account.id)),
    ])
    const ratings = Object.fromEntries(
      GAMES.map((game) => {
        const { rating, games } = stats.find((s) => s.game === game) ?? { rating: START_RATING, games: 0 }
        return [game, { rating, games }]
      }),
    ) as Me['ratings']
    return {
      id: account.id,
      nickname: profile.nickname,
      avatarId: profile.avatarId,
      ratings,
      createdAt: profile.createdAt.toISOString(),
      balance,
      topupRemaining,
      activeMatchId: active?.id ?? null,
      recovery: !recovery ? 'none' : recovery.confirmedAt ? 'saved' : 'unconfirmed',
      openRoom: room ?? null,
    }
  }

  async update(userId: string, patch: { nickname: string; avatarId: number }) {
    await this.ensure(userId)
    if (isReserved(patch.nickname)) throw new AppError('NICKNAME_TAKEN')
    try {
      await this.db.update(profiles).set(patch).where(eq(profiles.userId, userId))
    } catch (e) {
      if (uniqueViolation(e) === 'profiles_nickname') throw new AppError('NICKNAME_TAKEN')
      throw e
    }
  }

  async nicknameFree(userId: string | null, nickname: string): Promise<boolean> {
    if (isReserved(nickname)) return false
    const rows = await this.db
      .select({ id: profiles.userId })
      .from(profiles)
      .where(
        and(
          sql`lower(${profiles.nickname}) = lower(${nickname})`,
          userId ? ne(profiles.userId, userId) : undefined,
        ),
      )
      .limit(1)
    return rows.length === 0
  }

  async stats(userId: string, game: Game): Promise<Stats> {
    const [[row], [marsRow]] = await Promise.all([
      this.db
        .select()
        .from(playerStats)
        .where(and(eq(playerStats.userId, userId), eq(playerStats.game, game))),
      this.db
        .select({ count: count() })
        .from(matchPlayers)
        .innerJoin(matches, eq(matches.id, matchPlayers.matchId))
        .where(
          and(
            eq(matchPlayers.userId, userId),
            eq(matches.game, game),
            ne(matches.mode, 'bot'),
            eq(matches.winnerSeat, matchPlayers.seat),
            sql`${matches.state} -> 'result' ->> 'mars' = 'true'`,
          ),
        ),
    ])
    const mars = marsRow?.count ?? 0
    if (!row) return { rating: START_RATING, games: 0, wins: 0, losses: 0, draws: 0, bestStreak: 0, mars }
    const { rating, games, wins, losses, draws, bestStreak } = row
    return { rating, games, wins, losses, draws, bestStreak, mars }
  }

  /** Аккаунт по нику в любом регистре. У старых аккаунтов подходит и подтверждённая почта. */
  async byLogin(login: string) {
    const [row] = await this.db
      .select({ id: user.id, email: user.email, nickname: profiles.nickname })
      .from(user)
      .leftJoin(profiles, eq(profiles.userId, user.id))
      .where(
        login.includes('@')
          ? and(eq(user.email, login.toLowerCase()), eq(user.emailVerified, true))
          : sql`lower(${profiles.nickname}) = lower(${login})`,
      )
    return row ?? null
  }

  /** Новый игрок целиком: ник, кошелёк с подарком и код восстановления. Занятый ник отменяет всё сразу. */
  async create(userId: string, nickname: string, codeHash: string) {
    try {
      await this.db.transaction(async (tx) => {
        await tx.insert(profiles).values({ userId, nickname })
        await this.wallet.open(tx, userId)
        await tx.insert(recoveryCodes).values({ userId, codeHash })
      })
    } catch (e) {
      if (uniqueViolation(e) === 'profiles_nickname') throw new AppError('NICKNAME_TAKEN')
      throw e
    }
  }

  /** Аккаунт, которому не достался ник: его занял другой, пока мы создавали этот. */
  async discard(userId: string) {
    await this.db.delete(user).where(eq(user.id, userId))
  }

  async codeMatches(userId: string, codeHash: string): Promise<boolean> {
    const rows = await this.db.select().from(recoveryCodes).where(eq(recoveryCodes.userId, userId))
    return rows[0]?.codeHash === codeHash
  }

  /** Гасит код, меняет пароль, завершает все входы и кладёт новый код. false: код уже использован. */
  async recover(userId: string, codeHash: string, passwordHash: string, nextHash: string): Promise<boolean> {
    return this.db.transaction(async (tx) => {
      const used = await tx
        .update(recoveryCodes)
        .set({ codeHash: nextHash, createdAt: new Date(), confirmedAt: null })
        .where(and(eq(recoveryCodes.userId, userId), eq(recoveryCodes.codeHash, codeHash)))
        .returning({ id: recoveryCodes.userId })
      if (!used.length) return false
      await this.writePassword(tx, userId, passwordHash)
      await tx.delete(session).where(eq(session.userId, userId))
      return true
    })
  }

  /** Меняет пароль и завершает остальные входы. Возвращает их номера. */
  async changePassword(userId: string, passwordHash: string, keep: string): Promise<string[]> {
    return this.db.transaction(async (tx) => {
      await this.writePassword(tx, userId, passwordHash)
      const ended = await tx
        .delete(session)
        .where(and(eq(session.userId, userId), ne(session.id, keep)))
        .returning({ id: session.id })
      return ended.map((s) => s.id)
    })
  }

  private async writePassword(tx: Tx, userId: string, password: string) {
    await tx
      .update(account)
      .set({ password, updatedAt: new Date() })
      .where(and(eq(account.userId, userId), eq(account.providerId, 'credential')))
  }

  async setRecovery(userId: string, codeHash: string) {
    await this.db
      .insert(recoveryCodes)
      .values({ userId, codeHash })
      .onConflictDoUpdate({
        target: recoveryCodes.userId,
        set: { codeHash, createdAt: new Date(), confirmedAt: null },
      })
  }

  async confirmRecovery(userId: string) {
    await this.db
      .update(recoveryCodes)
      .set({ confirmedAt: new Date() })
      .where(eq(recoveryCodes.userId, userId))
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
      await tx
        .update(profiles)
        .set({ nickname: null, avatarId: 0, deletedAt: new Date() })
        .where(eq(profiles.userId, userId))
      await tx.delete(session).where(eq(session.userId, userId))
      await tx.delete(account).where(eq(account.userId, userId))
      await tx.delete(recoveryCodes).where(eq(recoveryCodes.userId, userId))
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
