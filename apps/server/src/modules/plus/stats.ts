import type { DetailedStats, Game, LossReason, Player, Seat, StatsPeriod } from '@domino/contracts'
import { and, asc, eq, gte, ne, sql } from 'drizzle-orm'
import { alias } from 'drizzle-orm/pg-core'
import type { Db } from '../../db/index.ts'
import { matches, matchPlayers, plusAccess, profiles } from '../../db/schema.ts'
import { toPlayer } from '../profile/profile.ts'
import type { Seasons } from '../seasons/seasons.ts'
import { plusBadge } from './access.ts'

const DAY = 24 * 60 * 60_000
/** Больше точек на графике не различить. */
const POINTS = 60
const OPPONENTS = 10

export type PlayedMatch = {
  startsAt: Date
  finishedAt: Date
  reason: LossReason
  won: boolean
  lost: boolean
  stake: number
  ratingBefore: number | null
  ratingAfter: number | null
  opponentId: string
  opponent: Player
}

/** Партии с людьми за период, от старых к новым. */
export async function playedSince(
  db: Db,
  seasons: Seasons,
  userId: string,
  game: Game,
  period: StatsPeriod,
): Promise<PlayedMatch[]> {
  const from = period === 'season' ? (await seasons.at(db, new Date()))?.startsAt : since(period)
  const rival = alias(matchPlayers, 'rival')
  const rows = await db
    .select({
      startsAt: matches.startsAt,
      finishedAt: matches.finishedAt,
      reason: matches.reason,
      winner: matches.winnerSeat,
      stake: matches.stake,
      mars: sql<boolean>`${matches.state} -> 'result' ->> 'mars' = 'true'`,
      seat: matchPlayers.seat,
      ratingBefore: matchPlayers.ratingBefore,
      ratingAfter: matchPlayers.ratingAfter,
      opponentId: rival.userId,
      nickname: profiles.nickname,
      avatarId: profiles.avatarId,
      plus: plusBadge,
    })
    .from(matchPlayers)
    .innerJoin(matches, eq(matches.id, matchPlayers.matchId))
    .innerJoin(rival, and(eq(rival.matchId, matches.id), ne(rival.seat, matchPlayers.seat)))
    .innerJoin(profiles, eq(profiles.userId, rival.userId))
    .leftJoin(plusAccess, eq(plusAccess.userId, rival.userId))
    .where(
      and(
        eq(matchPlayers.userId, userId),
        eq(matches.status, 'finished'),
        eq(matches.game, game),
        from ? gte(matches.finishedAt, from) : undefined,
      ),
    )
    .orderBy(asc(matches.finishedAt), asc(matches.id))
  return rows.flatMap(
    ({ finishedAt, reason, winner, seat, mars, opponentId, nickname, avatarId, plus, ...r }) => {
      if (!finishedAt || !opponentId) return []
      const won = winner === (seat as Seat)
      return {
        ...r,
        finishedAt,
        reason: mars && !won ? 'mars' : (reason ?? 'out'),
        won,
        lost: winner !== null && !won,
        opponentId,
        opponent: toPlayer({ nickname, avatarId }, null, plus),
      }
    },
  )
}

function since(period: StatsPeriod): Date | null {
  const days = { '7d': 7, '30d': 30, season: 0, all: 0 }[period]
  return days ? new Date(Date.now() - days * DAY) : null
}

/** Подробная статистика. zone: часовой пояс игрока, по нему считаются дни недели. */
export function summarize(played: PlayedMatch[], zone: string): DetailedStats {
  const weekday = new Intl.DateTimeFormat('en-US', { timeZone: zone, weekday: 'short' })
  const weekdays = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((name) => {
    const on = played.filter((m) => weekday.format(m.finishedAt) === name)
    return { games: on.length, wins: on.filter((m) => m.won).length }
  })
  const rated = played.flatMap((m) =>
    m.ratingBefore === null || m.ratingAfter === null
      ? []
      : { at: m.finishedAt.toISOString(), before: m.ratingBefore, rating: m.ratingAfter },
  )
  const every = Math.ceil(rated.length / POINTS)
  const losses = new Map<LossReason, number>()
  const opponents = new Map<string, DetailedStats['opponents'][number]>()
  for (const m of played) {
    if (m.lost) losses.set(m.reason, (losses.get(m.reason) ?? 0) + 1)
    const row = opponents.get(m.opponentId) ?? { player: m.opponent, games: 0, wins: 0, coins: 0 }
    row.games++
    if (m.won) row.wins++
    row.coins += m.won ? m.stake : m.lost ? -m.stake : 0
    opponents.set(m.opponentId, row)
  }
  const spent = played.reduce((sum, m) => sum + (m.finishedAt.getTime() - m.startsAt.getTime()), 0)
  return {
    games: played.length,
    wins: played.filter((m) => m.won).length,
    ratingDelta: rated.reduce((sum, r) => sum + r.rating - r.before, 0),
    averageMs: played.length ? Math.max(0, Math.round(spent / played.length)) : 0,
    // Последняя партия на графике есть всегда.
    rating: rated
      .filter((_, i) => (rated.length - 1 - i) % every === 0)
      .map(({ at, rating }) => ({ at, rating })),
    losses: [...losses].map(([reason, count]) => ({ reason, count })).sort((a, b) => b.count - a.count),
    weekdays,
    opponents: [...opponents.values()]
      .sort((a, b) => b.games - a.games || b.wins - a.wins)
      .slice(0, OPPONENTS),
  }
}

export function isTimeZone(zone: string): boolean {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: zone })
    return true
  } catch {
    return false
  }
}
