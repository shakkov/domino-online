import type {
  Dice,
  DominoDetail,
  Game,
  MatchDetail,
  MatchSummary,
  NardyDetail,
  Outcome,
  Page,
  Player,
  Seat,
} from '@domino/contracts'
import { type GameState, type NardyEvent, type NardyState, startPoints } from '@domino/engine'
import { and, asc, desc, eq, isNotNull, isNull, lt, ne, type SQL } from 'drizzle-orm'
import { alias } from 'drizzle-orm/pg-core'
import type { Db } from '../../db/index.ts'
import { matchEvents, matches, matchPlayers, plusAccess, profiles } from '../../db/schema.ts'
import { AppError } from '../../errors.ts'
import { PLAIN_LOOK } from '../items/catalog.ts'
import { plusBadge } from '../plus/access.ts'
import { BOT, toPlayer } from '../profile/profile.ts'

const PAGE = 20
type Row = {
  match: typeof matches.$inferSelect
  mine: typeof matchPlayers.$inferSelect
  rival: typeof matchPlayers.$inferSelect
  profile: typeof profiles.$inferSelect | null
  plus: boolean
}

const outcomeOf = (winner: Seat | null, seat: Seat): Outcome =>
  winner === null ? 'draw' : winner === seat ? 'win' : 'loss'
const nardyState = (match: Row['match']) =>
  match.game === 'nardy' ? (match.state as NardyState | null) : null

function summary({ match, mine, rival, profile, plus }: Row): MatchSummary {
  const outcome = outcomeOf(match.winnerSeat, mine.seat)
  return {
    id: match.id,
    game: match.game,
    mode: match.mode,
    opponent: rival.userId ? toPlayer(profile, rival.ratingBefore, plus) : BOT,
    stake: match.stake,
    outcome,
    reason: match.reason ?? 'out',
    delta: outcome === 'win' ? match.stake : outcome === 'loss' ? -match.stake : 0,
    mars: nardyState(match)?.result?.mars ?? false,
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
      .select({ match: matches, mine: matchPlayers, rival, profile: profiles, plus: plusBadge })
      .from(matchPlayers)
      .innerJoin(matches, eq(matches.id, matchPlayers.matchId))
      .innerJoin(rival, and(eq(rival.matchId, matches.id), ne(rival.seat, matchPlayers.seat)))
      .leftJoin(profiles, eq(profiles.userId, rival.userId))
      .leftJoin(plusAccess, eq(plusAccess.userId, rival.userId))
      .where(and(eq(matchPlayers.userId, userId), eq(matches.status, 'finished'), where))
      .orderBy(desc(matches.id))
      .limit(limit)
  }

  async list(
    userId: string,
    { game, result, cursor }: { game?: Game; result?: Outcome; cursor?: string },
  ): Promise<Page<MatchSummary>> {
    const filter =
      result === 'win'
        ? eq(matches.winnerSeat, matchPlayers.seat)
        : result === 'loss'
          ? and(isNotNull(matches.winnerSeat), ne(matches.winnerSeat, matchPlayers.seat))
          : result === 'draw'
            ? isNull(matches.winnerSeat)
            : undefined
    const where = and(
      filter,
      game ? eq(matches.game, game) : undefined,
      cursor ? lt(matches.id, cursor) : undefined,
    )
    const rows = await this.rows(userId, where, PAGE + 1)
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
      this.db
        .select({ profile: profiles, plus: plusBadge })
        .from(profiles)
        .leftJoin(plusAccess, eq(plusAccess.userId, profiles.userId))
        .where(eq(profiles.userId, userId)),
    ])
    const base = summary(row)
    const self = toPlayer(me?.profile ?? null, mine.ratingBefore, me?.plus ?? false)
    const inSeatOrder = <T>(own: T, theirs: T): [T, T] => (mine.seat === 0 ? [own, theirs] : [theirs, own])
    const common = {
      ...base,
      you: mine.seat,
      players: inSeatOrder<Player>(self, base.opponent),
      looks: inSeatOrder(mine.look ?? PLAIN_LOOK, rival.look ?? PLAIN_LOOK),
      ratingBefore: mine.ratingBefore,
      ratingAfter: mine.ratingAfter,
      rated: mine.ratingAfter !== null,
      unratedReason: match.mode === 'ranked' && mine.ratingAfter === null ? ('same_opponent' as const) : null,
    }
    const proof = {
      hash: match.dealHash,
      secret: match.dealSecret,
      seeds: inSeatOrder(mine.seed ?? '', rival.seed ?? ''),
    }
    if (match.game === 'nardy') {
      const state = nardyState(match)
      const moves = events.map((e) => e.payload as NardyEvent)
      const rolls = moves.flatMap((e): { n: number; seat: Seat | null; dice: Dice }[] =>
        e.type === 'opened'
          ? [{ n: e.n, seat: null, dice: e.dice }]
          : e.type === 'rolled'
            ? [{ n: e.n, seat: e.seat, dice: e.dice }]
            : [],
      )
      return {
        ...common,
        game: 'nardy',
        points: state?.points ?? [startPoints(), startPoints()],
        off: state?.off ?? [0, 0],
        moves,
        deal: state ? { ...proof, rolls } : null,
      } satisfies NardyDetail
    }
    const state = match.state as GameState | null
    return {
      ...common,
      game: 'domino',
      chain: state?.chain ?? [],
      opening: state?.chain.length ? state.opening : null,
      moves: events.map((e) => e.payload) as DominoDetail['moves'],
      hands: state?.hands ?? [[], []],
      pips: inSeatOrder(mine.pips ?? 0, rival.pips ?? 0),
      deal: match.dealTiles ? { ...proof, tiles: match.dealTiles } : null,
    } satisfies DominoDetail
  }
}
