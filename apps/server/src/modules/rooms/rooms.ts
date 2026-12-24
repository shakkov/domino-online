import { randomInt } from 'node:crypto'
import { CODE_ALPHABET, type Game, ROOM_TTL_MS, type RoomInfo, type Stake } from '@domino/contracts'
import { and, desc, eq, lte } from 'drizzle-orm'
import type { Db } from '../../db/index.ts'
import { plusAccess, profiles, rooms } from '../../db/schema.ts'
import { AppError, uniqueViolation } from '../../errors.ts'
import type { Log } from '../../log.ts'
import type { Realtime } from '../../realtime/realtime.ts'
import type { Matches } from '../match/match.ts'
import { plusBadge } from '../plus/access.ts'
import type { Profiles } from '../profile/profile.ts'
import type { Wallet } from '../wallet/wallet.ts'

const newCode = () => Array.from({ length: 6 }, () => CODE_ALPHABET[randomInt(CODE_ALPHABET.length)]).join('')

export class Rooms {
  private readonly db: Db
  private readonly matches: Matches
  private readonly profiles: Profiles
  private readonly wallet: Wallet
  private readonly rt: Realtime
  private readonly log: Log
  private timer: ReturnType<typeof setInterval> | null = null

  constructor(db: Db, matches: Matches, profiles: Profiles, wallet: Wallet, rt: Realtime, log: Log) {
    this.db = db
    this.matches = matches
    this.profiles = profiles
    this.wallet = wallet
    this.rt = rt
    this.log = log
  }

  start() {
    this.timer = setInterval(() => {
      // Без игроков сообщать некому, а запросы не дали бы бесплатной базе уснуть.
      if (!this.rt.hasSockets()) return
      this.expire().catch((err) => this.log.error({ err }, 'room expiry failed'))
    }, 5_000)
  }

  stop() {
    if (this.timer) clearInterval(this.timer)
  }

  async create(userId: string, game: Game, stake: Stake): Promise<RoomInfo> {
    await this.profiles.ready(userId)
    if (this.matches.isPlaying(userId)) throw new AppError('ALREADY_IN_MATCH')
    if ((await this.wallet.balance(userId)) < stake) throw new AppError('INSUFFICIENT_FUNDS')
    await this.closeOwn(userId)
    for (let attempt = 0; attempt < 5; attempt++) {
      const code = newCode()
      try {
        await this.db
          .insert(rooms)
          .values({ code, game, hostId: userId, stake, expiresAt: new Date(Date.now() + ROOM_TTL_MS) })
        return await this.info(userId, code)
      } catch (e) {
        if (uniqueViolation(e) === null) throw e
      }
    }
    throw new AppError('INTERNAL')
  }

  async info(userId: string, code: string): Promise<RoomInfo> {
    const { room, host, plus } = await this.find(code)
    return {
      code: room.code,
      game: room.game,
      stake: room.stake,
      host: { nickname: host.nickname ?? '', avatarId: host.avatarId, plus },
      mine: room.hostId === userId,
      expiresAt: room.expiresAt.toISOString(),
    }
  }

  async join(userId: string, code: string): Promise<string> {
    await this.profiles.ready(userId)
    const { room } = await this.find(code)
    if (room.hostId === userId) throw new AppError('ROOM_NOT_FOUND')
    if (this.matches.isPlaying(userId)) throw new AppError('ALREADY_IN_MATCH')
    try {
      const matchId = await this.matches.create({
        game: room.game,
        mode: 'room',
        stake: room.stake,
        users: [room.hostId, userId],
        within: async (tx, matchId) => {
          const taken = await tx
            .update(rooms)
            .set({ status: 'started', matchId })
            .where(and(eq(rooms.id, room.id), eq(rooms.status, 'open')))
            .returning({ id: rooms.id })
          if (!taken.length) throw new AppError('ROOM_NOT_FOUND')
          // Хозяин закрыл вкладку: ставку не списываем, код остаётся рабочим.
          if (!this.rt.isOnline(room.hostId)) throw new AppError('ROOM_HOST_AWAY')
        },
      })
      this.rt.send(room.hostId, 'room:updated', { code: room.code, status: 'started', matchId })
      return matchId
    } catch (e) {
      if (e instanceof AppError && e.code === 'INSUFFICIENT_FUNDS' && e.userId === room.hostId) {
        await this.closeOwn(room.hostId)
        throw new AppError('ROOM_NOT_FOUND')
      }
      throw e
    }
  }

  async close(userId: string, code: string) {
    const { room } = await this.find(code)
    if (room.hostId !== userId) throw new AppError('ROOM_NOT_FOUND')
    await this.closeOwn(userId)
  }

  /** Закрывает открытую комнату игрока, если она есть. */
  async closeOwn(userId: string) {
    const closed = await this.db
      .update(rooms)
      .set({ status: 'closed' })
      .where(and(eq(rooms.hostId, userId), eq(rooms.status, 'open')))
      .returning({ code: rooms.code })
    for (const { code } of closed)
      this.rt.send(userId, 'room:updated', { code, status: 'closed', matchId: null })
  }

  private async find(code: string) {
    const [row] = await this.db
      .select({ room: rooms, host: profiles, plus: plusBadge })
      .from(rooms)
      .innerJoin(profiles, eq(profiles.userId, rooms.hostId))
      .leftJoin(plusAccess, eq(plusAccess.userId, rooms.hostId))
      .where(eq(rooms.code, code))
      .orderBy(desc(rooms.createdAt))
      .limit(1)
    if (!row) throw new AppError('ROOM_NOT_FOUND')
    const late = row.room.status === 'open' && row.room.expiresAt.getTime() <= Date.now()
    if (row.room.status === 'expired' || late) throw new AppError('ROOM_EXPIRED')
    if (row.room.status !== 'open') throw new AppError('ROOM_NOT_FOUND')
    return row
  }

  private async expire() {
    const gone = await this.db
      .update(rooms)
      .set({ status: 'expired' })
      .where(and(eq(rooms.status, 'open'), lte(rooms.expiresAt, new Date())))
      .returning({ code: rooms.code, hostId: rooms.hostId })
    for (const r of gone)
      this.rt.send(r.hostId, 'room:updated', { code: r.code, status: 'expired', matchId: null })
  }
}
