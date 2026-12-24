import { type Game, QUEUE_SLOW_MS, type QueueStatus, type Stake } from '@domino/contracts'
import type { Db } from '../../db/index.ts'
import { AppError } from '../../errors.ts'
import type { Log } from '../../log.ts'
import type { Realtime } from '../../realtime/realtime.ts'
import type { Matches } from '../match/match.ts'
import type { Profiles } from '../profile/profile.ts'
import { ratingOf } from '../profile/stats.ts'
import type { Wallet } from '../wallet/wallet.ts'

type Entry = { userId: string; game: Game; stake: Stake; rating: number; since: number; sent: string }

/** Ширина диапазона рейтинга: ±100, +50 каждые 5 секунд, после минуты без границ. */
export function spread(waitedMs: number): number {
  return waitedMs >= 60_000 ? Number.POSITIVE_INFINITY : 100 + 50 * Math.floor(waitedMs / 5_000)
}

/** Пары игроков с одинаковыми игрой и ставкой. Первым обслуживается тот, кто ждёт дольше. */
export function pairUp<T extends { game: Game; stake: number; rating: number; since: number }>(
  entries: T[],
  now: number,
): [T, T][] {
  const waiting = [...entries].sort((a, b) => a.since - b.since)
  const pairs: [T, T][] = []
  while (waiting.length) {
    const first = waiting.shift() as T
    let best = -1
    let bestGap = Number.POSITIVE_INFINITY
    waiting.forEach((other, i) => {
      const gap = Math.abs(first.rating - other.rating)
      const allowed = Math.min(spread(now - first.since), spread(now - other.since))
      const same = other.game === first.game && other.stake === first.stake
      if (same && gap <= allowed && gap < bestGap) {
        best = i
        bestGap = gap
      }
    })
    const [second] = best === -1 ? [] : waiting.splice(best, 1)
    if (second) pairs.push([first, second])
  }
  return pairs
}

export class Matchmaking {
  private readonly db: Db
  private readonly matches: Matches
  private readonly profiles: Profiles
  private readonly wallet: Wallet
  private readonly rt: Realtime
  private readonly log: Log
  private readonly entries = new Map<string, Entry>()
  private timer: ReturnType<typeof setInterval> | null = null
  private busy = false

  constructor(db: Db, matches: Matches, profiles: Profiles, wallet: Wallet, rt: Realtime, log: Log) {
    this.db = db
    this.matches = matches
    this.profiles = profiles
    this.wallet = wallet
    this.rt = rt
    this.log = log
  }

  start() {
    this.timer = setInterval(() => void this.tick(), 1_000)
  }

  stop() {
    if (this.timer) clearInterval(this.timer)
    this.entries.clear()
  }

  async join(userId: string, game: Game, stake: Stake) {
    await this.profiles.ready(userId)
    // Сначала монеты: по ALREADY_IN_MATCH клиент заканчивает тренировку и ищет снова, зря её отнимать нельзя.
    if ((await this.wallet.balance(userId)) < stake) throw new AppError('INSUFFICIENT_FUNDS')
    if (this.matches.isPlaying(userId)) throw new AppError('ALREADY_IN_MATCH')
    const rating = await ratingOf(this.db, userId, game)
    if (!this.rt.isOnline(userId)) return
    const known = this.entries.get(userId)
    // Вторая вкладка с той же игрой и ставкой не сбрасывает время ожидания.
    const entry: Entry =
      known?.game === game && known.stake === stake
        ? { ...known, sent: '' }
        : { userId, game, stake, rating, since: Date.now(), sent: '' }
    this.entries.set(userId, entry)
    this.report(entry, Date.now())
  }

  leave(userId: string) {
    const entry = this.entries.get(userId)
    if (!entry) return
    this.entries.delete(userId)
    this.sendLeft(entry)
  }

  /** Партия уже создана: об этом игрок узнаёт из match:found. */
  drop(userId: string) {
    this.entries.delete(userId)
  }

  private async tick() {
    if (this.busy) return
    this.busy = true
    try {
      const now = Date.now()
      const pairs = pairUp([...this.entries.values()], now)
      await Promise.all(pairs.map((pair) => this.seat(pair)))
      for (const entry of this.entries.values()) this.report(entry, now)
    } finally {
      this.busy = false
    }
  }

  private async seat([a, b]: [Entry, Entry]) {
    try {
      await this.matches.create({ game: a.game, mode: 'ranked', stake: a.stake, users: [a.userId, b.userId] })
    } catch (e) {
      if (e instanceof AppError && e.code === 'INSUFFICIENT_FUNDS' && e.userId) {
        const poor = e.userId === a.userId ? a : b
        if (this.entries.delete(poor.userId)) this.sendLeft(poor, 'INSUFFICIENT_FUNDS')
        return
      }
      if (e instanceof AppError && e.code === 'ALREADY_IN_MATCH') {
        for (const x of [a, b]) if (this.matches.isPlaying(x.userId)) this.drop(x.userId)
        return
      }
      this.log.error({ err: e }, 'pairing failed')
    }
  }

  private report(entry: Entry, now: number) {
    const waitedMs = Math.max(0, now - entry.since)
    const width = spread(waitedMs)
    const range: QueueStatus['range'] = Number.isFinite(width)
      ? [Math.max(0, entry.rating - width), entry.rating + width]
      : null
    const state = waitedMs >= QUEUE_SLOW_MS ? 'slow' : 'waiting'
    const key = `${state}:${range}`
    if (entry.sent === key) return
    entry.sent = key
    this.rt.send(entry.userId, 'queue:status', {
      state,
      game: entry.game,
      stake: entry.stake,
      waitedMs,
      range,
    })
  }

  private sendLeft(entry: Entry, code?: QueueStatus['code']) {
    const status: QueueStatus = {
      state: 'left',
      game: entry.game,
      stake: entry.stake,
      waitedMs: Date.now() - entry.since,
      range: null,
    }
    this.rt.send(entry.userId, 'queue:status', code ? { ...status, code } : status)
  }
}
