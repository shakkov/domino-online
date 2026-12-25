import {
  GAMES,
  type Game,
  MAX_LEVEL,
  type Me,
  type Player,
  START_RATING,
  type Stats,
} from '@domino/contracts'
import { and, count, eq, gt, isNull, ne, sql } from 'drizzle-orm'
import { uuidv7 } from 'uuidv7'
import type { Db, Tx } from '../../db/index.ts'
import {
  account,
  adViews,
  chests,
  coinPurchases,
  lookSets,
  matchAnalysis,
  matches,
  matchPlayers,
  matchRewards,
  playerAchievements,
  playerCounters,
  playerDays,
  playerOpponents,
  playerProgress,
  playerQuests,
  playerSeason,
  playerStats,
  plusAccess,
  profiles,
  recoveryCodes,
  rooms,
  seasonRatings,
  session,
  user,
  userBackgrounds,
  userEquipped,
  userItems,
} from '../../db/schema.ts'
import { AppError, uniqueViolation } from '../../errors.ts'
import type { Ads } from '../ads/ads.ts'
import { equippedOf } from '../items/items.ts'
import type { Plus } from '../plus/plus.ts'
import { badgesOf } from '../seasons/seasons.ts'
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

const credential = (userId: string) => and(eq(account.userId, userId), eq(account.providerId, 'credential'))

export type Profile = typeof profiles.$inferSelect

export const BOT: Player = { kind: 'bot', nickname: 'Бот', avatarId: 0, rating: null, plus: false }
export const toPlayer = (
  p: Pick<Profile, 'nickname' | 'avatarId'> | null,
  rating: number | null,
  plus: boolean,
): Player =>
  p?.nickname
    ? { kind: 'human', nickname: p.nickname, avatarId: p.avatarId, rating, plus }
    : { kind: 'deleted', nickname: 'Удалённый игрок', avatarId: 4, rating: null, plus: false }

export class Profiles {
  private readonly db: Db
  private readonly wallet: Wallet
  private readonly ads: Ads
  private readonly plus: Plus
  private readonly topupEnabled: boolean
  constructor(db: Db, wallet: Wallet, ads: Ads, plus: Plus, topupEnabled: boolean) {
    this.ads = ads
    this.plus = plus
    this.topupEnabled = topupEnabled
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
    const [
      { balance, debt: coinDebt },
      topupRemaining,
      [active],
      [room],
      stats,
      [recovery],
      equipped,
      [progress],
      badges,
      ads,
      plus,
    ] = await Promise.all([
      this.wallet.account(account.id),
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
      equippedOf(this.db, [account.id]),
      this.db
        .select({ level: playerProgress.level })
        .from(playerProgress)
        .where(eq(playerProgress.userId, account.id)),
      badgesOf(this.db, account.id),
      this.ads.infoFor(account.id),
      this.plus.me(account.id),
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
      coinDebt,
      topupRemaining,
      activeMatchId: active?.id ?? null,
      recovery: !recovery ? 'none' : recovery.confirmedAt ? 'saved' : 'unconfirmed',
      openRoom: room ?? null,
      equipped: equipped(account.id),
      level: Math.min(progress?.level ?? 1, MAX_LEVEL),
      badges,
      topupEnabled: this.topupEnabled,
      ads,
      plus,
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

  /**
   * Аккаунт по нику в любом регистре. По подтверждённой почте входит только старый аккаунт, который ещё не
   * выбрал ник: иначе по ответам можно было бы узнать, какая почта у игрока с этим ником.
   */
  async byLogin(login: string) {
    const [row] = await this.db
      .select({ id: user.id, email: user.email, nickname: profiles.nickname })
      .from(user)
      .leftJoin(profiles, eq(profiles.userId, user.id))
      .where(
        login.includes('@')
          ? and(eq(user.email, login.toLowerCase()), eq(user.emailVerified, true), isNull(profiles.nickname))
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
      // Пароль блокируем первым, как и остальные: иначе две записи ждали бы друг друга.
      await tx.select({ id: account.id }).from(account).where(credential(userId)).for('update')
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

  /** Меняет пароль и код, завершает остальные входы и возвращает их номера. null: старый пароль уже не тот. */
  async changePassword(
    userId: string,
    known: string,
    passwordHash: string,
    codeHash: string,
    keep: string,
  ): Promise<string[] | null> {
    return this.db.transaction(async (tx) => {
      if (!(await this.passwordIs(tx, userId, known))) return null
      await this.writeRecovery(tx, userId, codeHash)
      await this.writePassword(tx, userId, passwordHash)
      const ended = await tx
        .delete(session)
        .where(and(eq(session.userId, userId), ne(session.id, keep)))
        .returning({ id: session.id })
      return ended.map((s) => s.id)
    })
  }

  private async writePassword(tx: Tx, userId: string, password: string) {
    await tx.update(account).set({ password, updatedAt: new Date() }).where(credential(userId))
  }

  /** Кладёт новый код. false: пароль, которым его подтвердили, уже сменили. */
  async setRecovery(userId: string, known: string, codeHash: string): Promise<boolean> {
    return this.db.transaction(async (tx) => {
      if (!(await this.passwordIs(tx, userId, known))) return false
      await this.writeRecovery(tx, userId, codeHash)
      return true
    })
  }

  private async writeRecovery(tx: Tx, userId: string, codeHash: string) {
    await tx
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

  async passwordHash(userId: string): Promise<string | null> {
    const [row] = await this.db.select({ hash: account.password }).from(account).where(credential(userId))
    return row?.hash ?? null
  }

  /** Блокирует пароль до конца транзакции и отвечает, тот ли он ещё. */
  private async passwordIs(tx: Tx, userId: string, hash: string): Promise<boolean> {
    const [row] = await tx
      .select({ hash: account.password })
      .from(account)
      .where(credential(userId))
      .for('update')
    return row?.hash === hash
  }

  /** Оставляет новую сессию, если пароль за время входа не сменили. Иначе удаляет её. */
  async keepSession(userId: string, hash: string, token: string): Promise<boolean> {
    return this.db.transaction(async (tx) => {
      if (await this.passwordIs(tx, userId, hash)) return true
      await tx.delete(session).where(eq(session.token, token))
      return false
    })
  }

  /** Личные данные стираются, матчи и журнал монет остаются. */
  async remove(userId: string, known: string) {
    await this.db.transaction(async (tx) => {
      if (!(await this.passwordIs(tx, userId, known))) throw new AppError('UNAUTHORIZED')
      const [profile] = await tx.select().from(profiles).where(eq(profiles.userId, userId)).for('update')
      if (!profile) throw new AppError('NOT_FOUND')
      const playing = await tx
        .select({ id: matchPlayers.matchId })
        .from(matchPlayers)
        .where(and(eq(matchPlayers.userId, userId), eq(matchPlayers.active, true)))
      if (playing.length) throw new AppError('ALREADY_IN_MATCH')
      await tx
        .update(profiles)
        .set({ nickname: null, avatarId: 0, backgroundId: 'dusk', deletedAt: new Date() })
        .where(eq(profiles.userId, userId))
      await tx.delete(session).where(eq(session.userId, userId))
      await tx.delete(account).where(eq(account.userId, userId))
      await tx.delete(recoveryCodes).where(eq(recoveryCodes.userId, userId))
      for (const table of [
        userBackgrounds,
        userItems,
        userEquipped,
        chests,
        adViews,
        plusAccess,
        lookSets,
        playerSeason,
        seasonRatings,
        matchRewards,
        playerQuests,
        playerCounters,
        playerAchievements,
        playerOpponents,
        playerDays,
        playerProgress,
      ])
        await tx.delete(table).where(eq(table.userId, userId))
      await tx.delete(playerOpponents).where(eq(playerOpponents.opponentId, userId))
      // Номер оплаты и сумма нужны для споров, а чья она была, больше не храним.
      await tx.update(coinPurchases).set({ userId: null }).where(eq(coinPurchases.userId, userId))
      await tx.update(matchRewards).set({ opponentId: null }).where(eq(matchRewards.opponentId, userId))
      const seats = tx
        .select({ matchId: matchPlayers.matchId, seat: matchPlayers.seat })
        .from(matchPlayers)
        .where(eq(matchPlayers.userId, userId))
      await tx.delete(matchAnalysis).where(sql`(${matchAnalysis.matchId}, ${matchAnalysis.seat}) in ${seats}`)
      await tx.update(matchPlayers).set({ look: null }).where(eq(matchPlayers.userId, userId))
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
