import type { MatchDetail, MatchSummary, Outcome, Page, Player, Seat } from '@domino/contracts'
import { and, asc, desc, eq, isNotNull, isNull, lt, ne, type SQL } from 'drizzle-orm'
import { alias } from 'drizzle-orm/pg-core'
import type { Db } from '../../db/index.ts'
import { matchEvents, matches, matchPlayers, profiles } from '../../db/schema.ts'
import { AppError } from '../../errors.ts'
import { BOT, toPlayer } from '../profile/profile.ts'

const PAGE = 20
type Row = {
  match: typeof matches.$inferSelect
  mine: typeof matchPlayers.$inferSelect
  rival: typeof matchPlayers.$inferSelect
  profile: typeof profiles.$inferSelect | null
}

const outcomeOf = (winner: Seat | null, seat: Seat): Outcome =>
  winner === null ? 'draw' : winner === seat ? 'win' : 'loss'

function summary({ match, mine, rival, profile }: Row): MatchSummary {
  const outcome = outcomeOf(match.winnerSeat, mine.seat)
  return {
    id: match.id,
    mode: match.mode,
    opponent: rival.userId ? toPlayer(profile, rival.ratingBefore) : BOT,
    stake: match.stake,
    outcome,
    reason: match.reason ?? 'out',
    delta: outcome === 'win' ? match.stake : outcome === 'loss' ? -match.stake : 0,
    finishedAt: (match.finishedAt ?? match.createdAt).toISOString(),
  }
}

export class History {
  private readonly db: Db
  constructor(db: Db) {
    this.db = db
  }

  private rows(userId: string, where: SQL | undefined, limit: number): Promise<Row[]> {
    const rival = alias(matchPlayers, 'rival')
    return this.db
      .select({ match: matches, mine: matchPlayers, rival, profile: profiles })
      .from(matchPlayers)
      .innerJoin(matches, eq(matches.id, matchPlayers.matchId))
      .innerJoin(rival, and(eq(rival.matchId, matches.id), ne(rival.seat, matchPlayers.seat)))
      .leftJoin(profiles, eq(profiles.userId, rival.userId))
      .where(and(eq(matchPlayers.userId, userId), eq(matches.status, 'finished'), where))
      .orderBy(desc(matches.id))
      .limit(limit)
  }

  async list(userId: string, result?: Outcome, cursor?: string): Promise<Page<MatchSummary>> {
    const filter =
      result === 'win'
        ? eq(matches.winnerSeat, matchPlayers.seat)
        : result === 'loss'
          ? and(isNotNull(matches.winnerSeat), ne(matches.winnerSeat, matchPlayers.seat))
          : result === 'draw'
            ? isNull(matches.winnerSeat)
            : undefined
    const rows = await this.rows(userId, and(filter, cursor ? lt(matches.id, cursor) : undefined), PAGE + 1)
    const items = rows.slice(0, PAGE).map(summary)
    return { items, nextCursor: rows.length > PAGE ? (items.at(-1)?.id ?? null) : null }
  }

  /** Только завершённая партия и только её участнику: до конца здесь нет ни рук, ни секрета. */
  async detail(userId: string, matchId: string): Promise<MatchDetail> {
    const [row] = await this.rows(userId, eq(matches.id, matchId), 1)
    if (!row) throw new AppError('MATCH_NOT_FOUND')
    const { match, mine, rival } = row
    const [events, [me]] = await Promise.all([
      this.db
        .select({ payload: matchEvents.payload })
        .from(matchEvents)
        .where(eq(matchEvents.matchId, matchId))
        .orderBy(asc(matchEvents.seq)),
      this.db.select().from(profiles).where(eq(profiles.userId, userId)),
    ])
    const base = summary(row)
    const self = toPlayer(me ?? null, mine.ratingBefore)
    const inSeatOrder = <T>(own: T, theirs: T): [T, T] => (mine.seat === 0 ? [own, theirs] : [theirs, own])
    return {
      ...base,
      you: mine.seat,
      players: inSeatOrder<Player>(self, base.opponent),
      chain: match.state?.chain ?? [],
      opening: match.state?.chain.length ? match.state.opening : null,
      moves: events.map((e) => e.payload),
      hands: match.state?.hands ?? [[], []],
      pips: inSeatOrder(mine.pips ?? 0, rival.pips ?? 0),
      ratingBefore: mine.ratingBefore,
      ratingAfter: mine.ratingAfter,
      deal: match.dealTiles
        ? {
            hash: match.dealHash,
            secret: match.dealSecret,
            seeds: inSeatOrder(mine.seed ?? '', rival.seed ?? ''),
            tiles: match.dealTiles,
          }
        : null,
    }
  }
}
