import {
  type Badge,
  GAMES,
  type Game,
  type ItemRef,
  LEADERS,
  LEAGUE_GAMES,
  LEAGUES,
  type Leaderboard,
  type LeagueStatus,
  leagueOf,
  MAX_LEVEL,
  SEASON_STEP_XP,
  SEASON_STEPS,
  type Season as SeasonInfo,
  type SeasonResult,
  type SeasonStep,
} from '@domino/contracts'
import { and, asc, desc, eq, gt, gte, inArray, isNotNull, isNull, lt, lte, or, sql } from 'drizzle-orm'
import type { Db, Tx } from '../../db/index.ts'
import {
  matches,
  playerProgress,
  playerSeason,
  plusAccess,
  profiles,
  seasonRatings,
  seasons,
  userEquipped,
  userItems,
} from '../../db/schema.ts'
import { DEFAULTS } from '../items/catalog.ts'
import { hasPlus, ownedOf, plusBadge } from '../plus/access.ts'
import { dayOf, startOf } from '../progress/quests.ts'
import type { Gift } from '../wallet/wallet.ts'
import { coinsIn, itemsIn, plusTrack, seasonId, stepsOf } from './track.ts'

type Season = typeof seasons.$inferSelect
/** Что партия дала в сезоне. */
export type SeasonEarned = {
  points: number
  step: number
  taken: SeasonStep[]
  plusItems: ItemRef[]
  gifts: Gift[]
}

const LENGTH = 8 * 7 * 24 * 60 * 60_000
const byGame = <T>(of: (game: Game) => T) =>
  Object.fromEntries(GAMES.map((g) => [g, of(g)])) as Record<Game, T>

/** Сезоны, лиги и таблица. */
export class Seasons {
  private readonly db: Db
  constructor(db: Db) {
    this.db = db
  }

  /** Сезон, в который попадает это время. Недостающие заводит: первый с понедельника, остальные встык. null: до первого сезона. */
  async at(db: Db | Tx, when: Date): Promise<Season | null> {
    const [last] = await db.select().from(seasons).orderBy(desc(seasons.number)).limit(1)
    let number = last?.number ?? 0
    let startsAt = last?.endsAt ?? new Date(startOf('w', dayOf(when)))
    while (startsAt <= when) {
      number++
      const endsAt = new Date(startsAt.getTime() + LENGTH)
      await db
        .insert(seasons)
        .values({ id: seasonId(number), number, startsAt, endsAt })
        .onConflictDoNothing()
      startsAt = endsAt
    }
    const [season] = await db
      .select()
      .from(seasons)
      .where(and(lte(seasons.startsAt, when), gt(seasons.endsAt, when)))
    return season ?? null
  }

  /** Время окончания партии и её сезон. До конца транзакции этот сезон не закроют, а закрытый партию уже не возьмёт. */
  async finish(tx: Tx): Promise<{ at: Date; season: Season | null }> {
    let at = new Date()
    for (;;) {
      const season = await this.at(tx, at)
      if (!season) return { at, season }
      const open = await tx
        .select()
        .from(seasons)
        .where(and(eq(seasons.id, season.id), isNull(seasons.closedAt)))
        .for('share')
      if (open.length) return { at, season }
      at = new Date(Math.max(Date.now(), season.endsAt.getTime()))
    }
  }

  /** Записывает рейтинг после партии для таблицы. */
  async rate(tx: Tx, season: Season, userId: string, game: Game, rating: number, at: Date) {
    await tx
      .insert(seasonRatings)
      .values({ seasonId: season.id, userId, game, games: 1, rating, lastMatchAt: at })
      .onConflictDoUpdate({
        target: [seasonRatings.seasonId, seasonRatings.userId, seasonRatings.game],
        set: { games: sql`${seasonRatings.games} + 1`, rating, lastMatchAt: at },
      })
  }

  /** Прибавляет очки за партию и выдаёт предметы новых шагов. Прогресс игрока блокирует вызывающий. */
  async earn(tx: Tx, userId: string, at: Date, points: number): Promise<SeasonEarned | null> {
    const season = await this.at(tx, at)
    if (!season) return null
    const [row] = await tx
      .insert(playerSeason)
      .values({ seasonId: season.id, userId, points })
      .onConflictDoUpdate({
        target: [playerSeason.seasonId, playerSeason.userId],
        set: { points: sql`${playerSeason.points} + ${points}` },
      })
      .returning()
    if (!row) return null
    const step = Math.min(SEASON_STEPS, Math.floor(row.points / SEASON_STEP_XP))
    const taken = stepsOf(season.id).slice(row.step, step)
    if (taken.length)
      await tx
        .update(playerSeason)
        .set({ step })
        .where(and(eq(playerSeason.seasonId, season.id), eq(playerSeason.userId, userId)))
    const passed = plusTrack(season.id).filter((s) => s.n > row.step && s.n <= step)
    const plusItems = passed.length && (await hasPlus(tx, userId)) ? passed.map((s) => s.item) : []
    const won = [
      ...itemsIn(taken).map((item) => ({ ...item, source: 'season' as const })),
      ...plusItems.map((item) => ({ ...item, source: 'plus' as const })),
    ]
    if (won.length)
      await tx
        .insert(userItems)
        .values(won.map(({ kind, id, source }) => ({ userId, kind, itemId: id, source, price: 0 })))
        .onConflictDoNothing()
    const gifts = taken.flatMap((s): Gift[] =>
      'coins' in s
        ? [
            {
              userId,
              kind: 'season',
              amount: s.coins,
              item: `${season.id}:${s.n}`,
              key: `season:${userId}:${season.id}:${s.n}`,
            },
          ]
        : [],
    )
    return { points: row.points, step, taken, plusItems, gifts }
  }

  /**
   * Закрывает закончившиеся сезоны: записывает места и лиги. Повтор ничего не меняет.
   * Пока опыт хотя бы одной партии сезона не начислен, ждёт: он идёт в этот сезон.
   */
  async close() {
    const now = new Date()
    await this.at(this.db, now)
    const over = await this.db
      .select({ id: seasons.id })
      .from(seasons)
      .where(and(isNull(seasons.closedAt), lte(seasons.endsAt, now)))
      .orderBy(asc(seasons.number))
    for (const { id } of over)
      await this.db.transaction(async (tx) => {
        const [season] = await tx
          .select()
          .from(seasons)
          .where(and(eq(seasons.id, id), isNull(seasons.closedAt)))
          .for('update')
        if (!season) return
        const waiting = await tx
          .select({ id: matches.id })
          .from(matches)
          .where(
            and(
              eq(matches.status, 'finished'),
              isNull(matches.rewardedAt),
              lt(matches.finishedAt, season.endsAt),
            ),
          )
          .limit(1)
        if (waiting.length) return
        for (const game of GAMES) {
          const table = this.table(tx, id, game)
          const mine = and(eq(seasonRatings.seasonId, id), eq(seasonRatings.game, game))
          await tx
            .update(seasonRatings)
            .set({ place: sql`${table.place}` })
            .from(table)
            .where(and(mine, eq(seasonRatings.userId, table.userId)))
          for (const { id: league, from } of LEAGUES)
            await tx
              .update(seasonRatings)
              .set({ league })
              .where(and(mine, isNotNull(seasonRatings.place), gte(seasonRatings.rating, from)))
        }
        await tx.update(seasons).set({ closedAt: now }).where(eq(seasons.id, id))
      })
  }

  /** Все, у кого хватает партий, с местами. При равном рейтинге выше тот, кто набрал его раньше. */
  private table(db: Db | Tx, season: string, game: Game) {
    return db
      .select({
        userId: seasonRatings.userId,
        rating: seasonRatings.rating,
        place:
          sql<number>`(row_number() over (order by ${seasonRatings.rating} desc, ${seasonRatings.lastMatchAt}, ${seasonRatings.userId}))::int`.as(
            'n',
          ),
      })
      .from(seasonRatings)
      .innerJoin(profiles, and(eq(profiles.userId, seasonRatings.userId), isNull(profiles.deletedAt)))
      .where(
        and(
          eq(seasonRatings.seasonId, season),
          eq(seasonRatings.game, game),
          gte(seasonRatings.games, LEAGUE_GAMES),
        ),
      )
      .as('ranked')
  }

  private async status(season: string, userId: string, game: Game): Promise<LeagueStatus> {
    const [row] = await this.db
      .select()
      .from(seasonRatings)
      .where(
        and(
          eq(seasonRatings.seasonId, season),
          eq(seasonRatings.userId, userId),
          eq(seasonRatings.game, game),
        ),
      )
    if (!row || row.games < LEAGUE_GAMES)
      return { games: row?.games ?? 0, rating: row?.rating ?? null, league: null, place: null }
    const table = this.table(this.db, season, game)
    const [mine] = await this.db.select().from(table).where(eq(table.userId, userId))
    return {
      games: row.games,
      rating: row.rating,
      league: leagueOf(row.rating),
      place: mine?.place ?? null,
    }
  }

  private async current(): Promise<Season> {
    const season = await this.at(this.db, new Date())
    if (!season) throw new Error('Нет сезона')
    return season
  }

  async get(userId: string): Promise<SeasonInfo> {
    const season = await this.current()
    const track = plusTrack(season.id)
    const [[mine], domino, nardy, owned] = await Promise.all([
      this.db
        .select()
        .from(playerSeason)
        .where(and(eq(playerSeason.seasonId, season.id), eq(playerSeason.userId, userId))),
      this.status(season.id, userId, 'domino'),
      this.status(season.id, userId, 'nardy'),
      ownedOf(
        this.db,
        userId,
        track.map((s) => s.item),
      ),
    ])
    return {
      id: season.id,
      number: season.number,
      startsAt: season.startsAt.toISOString(),
      endsAt: season.endsAt.toISOString(),
      points: mine?.points ?? 0,
      step: mine?.step ?? 0,
      steps: stepsOf(season.id),
      plusSteps: track.map((s) => ({ ...s, owned: owned(s.item) })),
      myLeague: { domino, nardy },
    }
  }

  async leaderboard(userId: string, game: Game): Promise<Leaderboard> {
    const { id, number } = await this.current()
    const table = this.table(this.db, id, game)
    const [rows, me] = await Promise.all([
      this.db
        .select({
          userId: table.userId,
          place: table.place,
          rating: table.rating,
          nickname: profiles.nickname,
          avatarId: profiles.avatarId,
          level: playerProgress.level,
          frame: userEquipped.itemId,
          plus: plusBadge,
        })
        .from(table)
        .innerJoin(profiles, eq(profiles.userId, table.userId))
        .leftJoin(playerProgress, eq(playerProgress.userId, table.userId))
        .leftJoin(userEquipped, and(eq(userEquipped.userId, table.userId), eq(userEquipped.kind, 'frame')))
        .leftJoin(plusAccess, eq(plusAccess.userId, table.userId))
        .where(or(lte(table.place, LEADERS), eq(table.userId, userId)))
        .orderBy(asc(table.place)),
      this.status(id, userId, game),
    ])
    return {
      season: { id, number },
      leaders: rows.map((r) => ({
        place: r.place,
        nickname: r.nickname ?? '',
        avatarId: r.avatarId,
        frame: r.frame ?? DEFAULTS.frame,
        level: Math.min(r.level ?? 1, MAX_LEVEL),
        rating: r.rating,
        league: leagueOf(r.rating),
        mine: r.userId === userId,
        plus: r.plus,
      })),
      me,
    }
  }

  /** Итог последнего закрытого сезона, если игрок в нём играл и ещё не видел его. */
  async last(userId: string): Promise<SeasonResult | null> {
    const [season] = await this.db
      .select()
      .from(seasons)
      .where(isNotNull(seasons.closedAt))
      .orderBy(desc(seasons.number))
      .limit(1)
    if (!season) return null
    const mine = and(eq(playerSeason.seasonId, season.id), eq(playerSeason.userId, userId))
    const [row] = await this.db
      .select()
      .from(playerSeason)
      .where(and(mine, isNull(playerSeason.seenAt)))
    if (!row) return null
    const ratings = await this.db
      .select()
      .from(seasonRatings)
      .where(and(eq(seasonRatings.seasonId, season.id), eq(seasonRatings.userId, userId)))
    const taken = stepsOf(season.id).slice(0, row.step)
    const track = plusTrack(season.id).map((s) => s.item)
    const owned = await ownedOf(this.db, userId, track)
    return {
      id: season.id,
      number: season.number,
      points: row.points,
      step: row.step,
      coins: coinsIn(taken),
      items: [...itemsIn(taken), ...track.filter(owned)],
      leagues: byGame((game) => {
        const { league, place } = ratings.find((r) => r.game === game) ?? {}
        return league && place ? { league, place } : null
      }),
    }
  }

  async seen(userId: string) {
    const closed = this.db.select({ id: seasons.id }).from(seasons).where(isNotNull(seasons.closedAt))
    await this.db
      .update(playerSeason)
      .set({ seenAt: new Date() })
      .where(
        and(
          eq(playerSeason.userId, userId),
          isNull(playerSeason.seenAt),
          inArray(playerSeason.seasonId, closed),
        ),
      )
  }
}

/** Лиги прошлых сезонов, от новых к старым. */
export async function badgesOf(db: Db, userId: string): Promise<Badge[]> {
  const rows = await db
    .select({
      seasonId: seasons.id,
      number: seasons.number,
      game: seasonRatings.game,
      league: seasonRatings.league,
    })
    .from(seasonRatings)
    .innerJoin(seasons, eq(seasons.id, seasonRatings.seasonId))
    .where(and(eq(seasonRatings.userId, userId), isNotNull(seasonRatings.league)))
    .orderBy(desc(seasons.number), asc(seasonRatings.game))
  return rows.flatMap(({ league, ...r }) => (league ? [{ ...r, league }] : []))
}
