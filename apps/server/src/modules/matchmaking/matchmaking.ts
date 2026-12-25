import { type Game, QUEUE_SLOW_MS, type QueueStatus, type Stake, type Table } from '@domino/contracts'
import type { Db } from '../../db/index.ts'
import { AppError } from '../../errors.ts'
import type { Log } from '../../log.ts'
import type { Realtime } from '../../realtime/realtime.ts'
import type { Matches } from '../match/match.ts'
import type { Profiles } from '../profile/profile.ts'
import { ratingOf } from '../profile/stats.ts'
import type { Wallet } from '../wallet/wallet.ts'

type Seeker = Table & { rating: number; since: number; also: Table[] }
type Entry = Seeker & { userId: string; sent: string }
type Pair<T> = Table & { users: [T, T] }

/** Больше согласий, чем столов в подсказках, честному игроку не нужно. */
const ALSO_MAX = 10
/** Сколько чужих столов показать. Лишние и слишком дорогие отсеет клиент: баланс знает он. */
const OTHERS_MAX = 20

const same = (a: Table, b: Table) => a.game === b.game && a.stake === b.stake

/** Ширина диапазона рейтинга: ±100, +100 каждые 5 секунд, после 15 секунд без границ: игроков пока мало. */
export function spread(waitedMs: number): number {
  return waitedMs >= 15_000 ? Number.POSITIVE_INFINITY : 100 + 100 * Math.floor(waitedMs / 5_000)
}

/**
 * Пары на этот миг. Первым обслуживается тот, кто ждёт дольше. Сначала одинаковый поиск с близким рейтингом,
 * потом столы, на которые кто-то согласился сам: там рейтинг не важен, а из общих столов берём самый дешёвый.
 */
export function pairUp<T extends Seeker>(entries: T[], now: number): Pair<T>[] {
  let waiting = [...entries].sort((a, b) => a.since - b.since)
  const pairs: Pair<T>[] = []
  const pass = (tableFor: (a: T, b: T) => Table | null) => {
    const left: T[] = []
    while (waiting.length) {
      const first = waiting.shift() as T
      const [best] = waiting
        .flatMap((other) => {
          const table = tableFor(first, other)
          return table ? [{ other, table, gap: Math.abs(first.rating - other.rating) }] : []
        })
        .sort((x, y) => x.table.stake - y.table.stake || x.gap - y.gap)
      if (!best) {
        left.push(first)
        continue
      }
      waiting.splice(waiting.indexOf(best.other), 1)
      pairs.push({ game: best.table.game, stake: best.table.stake, users: [first, best.other] })
    }
    waiting = left
  }
  pass((a, b) => {
    const allowed = Math.min(spread(now - a.since), spread(now - b.since))
    return same(a, b) && Math.abs(a.rating - b.rating) <= allowed ? a : null
  })
  pass((a, b) => {
    // Стол, который каждый ищет сам, требует близкого рейтинга: его уже проверил первый проход.
    const common = [a, ...a.also].filter(
      (t) => [b, ...b.also].some((u) => same(t, u)) && !(same(t, a) && same(t, b)),
    )
    return common.sort((x, y) => x.stake - y.stake)[0] ?? null
  })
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
  /** Последний начатый вход в очередь. Отмена во время входа не должна оставить игрока в поиске. */
  private readonly joining = new Map<string, symbol>()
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
    const attempt = Symbol()
    this.joining.set(userId, attempt)
    try {
      await this.enter(userId, game, stake, () => this.joining.get(userId) === attempt)
    } finally {
      if (this.joining.get(userId) === attempt) this.joining.delete(userId)
    }
  }

  private async enter(userId: string, game: Game, stake: Stake, current: () => boolean) {
    await this.profiles.ready(userId)
    // Сначала монеты: по ALREADY_IN_MATCH клиент заканчивает тренировку и ищет снова, зря её отнимать нельзя.
    if ((await this.wallet.balance(userId)) < stake) throw new AppError('INSUFFICIENT_FUNDS')
    if (this.matches.isPlaying(userId)) throw new AppError('ALREADY_IN_MATCH')
    const rating = await ratingOf(this.db, userId, game)
    if (!current() || !this.rt.isOnline(userId)) return
    // Пока читали базу, партия могла начаться: например, соперник принял приглашение в комнату.
    if (this.matches.isPlaying(userId)) throw new AppError('ALREADY_IN_MATCH')
    const known = this.entries.get(userId)
    // Вторая вкладка с той же игрой и ставкой не сбрасывает время ожидания.
    const entry: Entry =
      known?.game === game && known.stake === stake
        ? { ...known, sent: '' }
        : { userId, game, stake, rating, since: Date.now(), also: [], sent: '' }
    this.entries.set(userId, entry)
    this.report(entry, Date.now())
  }

  /** Игрок остаётся в своём поиске и соглашается ещё на один стол. */
  async accept(userId: string, table: Table) {
    if (!this.entries.has(userId)) throw new AppError('VALIDATION_FAILED')
    if ((await this.wallet.balance(userId)) < table.stake) throw new AppError('INSUFFICIENT_FUNDS')
    // Пока читали баланс, поиск мог закончиться или смениться.
    const entry = this.entries.get(userId)
    if (!entry) throw new AppError('VALIDATION_FAILED')
    if (same(entry, table) || entry.also.some((t) => same(t, table))) return
    if (entry.also.length >= ALSO_MAX) throw new AppError('VALIDATION_FAILED')
    entry.also.push(table)
    this.report(entry, Date.now())
  }

  leave(userId: string) {
    this.joining.delete(userId)
    const entry = this.entries.get(userId)
    if (!entry) return
    this.entries.delete(userId)
    this.sendLeft(entry)
  }

  /** Партия уже создана: об этом игрок узнаёт из match:found. */
  drop(userId: string) {
    this.joining.delete(userId)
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

  private async seat({ game, stake, users: [a, b] }: Pair<Entry>) {
    try {
      await this.matches.create({ game, mode: 'ranked', stake, users: [a.userId, b.userId] })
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
    const others = this.others(entry)
    const key = JSON.stringify([state, range, others, entry.also])
    if (entry.sent === key) return
    entry.sent = key
    this.rt.send(entry.userId, 'queue:status', {
      state,
      game: entry.game,
      stake: entry.stake,
      waitedMs,
      range,
      others,
      also: entry.also,
    })
  }

  /** Столы, где ждут другие: сначала та же игра, в ней ближайшие ставки. */
  private others(entry: Entry): Table[] {
    const found = new Map<string, Table>()
    for (const { game, stake } of this.entries.values()) {
      const table = { game, stake }
      if (![entry, ...entry.also].some((t) => same(t, table))) found.set(`${game}:${stake}`, table)
    }
    const far = (t: Table) => Math.abs(t.stake - entry.stake)
    return [...found.values()]
      .sort(
        (a, b) =>
          Number(b.game === entry.game) - Number(a.game === entry.game) ||
          far(a) - far(b) ||
          a.stake - b.stake,
      )
      .slice(0, OTHERS_MAX)
  }

  private sendLeft(entry: Entry, code?: QueueStatus['code']) {
    const status: QueueStatus = {
      state: 'left',
      game: entry.game,
      stake: entry.stake,
      waitedMs: Date.now() - entry.since,
      range: null,
      others: [],
      also: [],
    }
    this.rt.send(entry.userId, 'queue:status', code ? { ...status, code } : status)
  }
}
