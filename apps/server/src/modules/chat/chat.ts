import type { ChatMessage } from '@domino/contracts'
import { desc, eq } from 'drizzle-orm'
import type { Db } from '../../db/index.ts'
import { chatMessages } from '../../db/schema.ts'
import { AppError } from '../../errors.ts'
import type { Realtime } from '../../realtime/realtime.ts'
import type { Matches } from '../match/match.ts'

const LIMIT = 5
const WINDOW_MS = 10_000

const toMessage = (row: typeof chatMessages.$inferSelect): ChatMessage => ({
  id: row.id,
  matchId: row.matchId,
  seat: row.seat,
  text: row.text,
  at: row.createdAt.getTime(),
})

export class Chat {
  private readonly db: Db
  private readonly matches: Matches
  private readonly rt: Realtime
  private readonly recent = new Map<string, number[]>()

  constructor(db: Db, matches: Matches, rt: Realtime) {
    this.db = db
    this.matches = matches
    this.rt = rt
  }

  async send(userId: string, matchId: string, text: string) {
    const { seat, opponentId } = this.matches.opponentOf(userId, matchId)
    if (!opponentId) throw new AppError('MATCH_NOT_FOUND')
    const now = Date.now()
    const times = (this.recent.get(userId) ?? []).filter((t) => now - t < WINDOW_MS)
    if (times.length >= LIMIT) throw new AppError('RATE_LIMITED')
    this.recent.set(userId, [...times, now])
    const [row] = await this.db.insert(chatMessages).values({ matchId, seat, text }).returning()
    if (!row) throw new AppError('INTERNAL')
    for (const to of [userId, opponentId]) this.rt.send(to, 'chat:message', toMessage(row))
  }

  forget(userId: string) {
    this.recent.delete(userId)
  }

  /** Переписка партии для вернувшегося игрока. Повторы клиент отбрасывает по id. */
  async resend(userId: string, matchId: string) {
    const rows = await this.db
      .select()
      .from(chatMessages)
      .where(eq(chatMessages.matchId, matchId))
      .orderBy(desc(chatMessages.createdAt))
      .limit(50)
    for (const row of rows.reverse()) this.rt.send(userId, 'chat:message', toMessage(row))
  }
}
