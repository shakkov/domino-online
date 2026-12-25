import type {
  FinishReason,
  Game,
  Look,
  MatchFinished,
  MatchMode,
  Outcome,
  Player,
  PlayerView,
  Seat,
} from '@domino/contracts'
import { IllegalMoveError, other } from '@domino/engine'
import { createSecret } from '@domino/fair'
import { and, asc, count, eq, gte, inArray, isNotNull } from 'drizzle-orm'
import { alias } from 'drizzle-orm/pg-core'
import { uuidv7 } from 'uuidv7'
import type { Db, Tx } from '../../db/index.ts'
import type { Lease } from '../../db/lease.ts'
import { matchEvents, matches, matchPlayers, playerStats, plusAccess, profiles } from '../../db/schema.ts'
import { AppError, uniqueViolation } from '../../errors.ts'
import type { Log } from '../../log.ts'
import type { Realtime } from '../../realtime/realtime.ts'
import { PLAIN_LOOK } from '../items/catalog.ts'
import { looksOf } from '../items/items.ts'
import { badgedOf, plusBadge } from '../plus/access.ts'
import { BOT, toPlayer } from '../profile/profile.ts'
import { lockStats, openStats, ratingOf } from '../profile/stats.ts'
import { dayOf } from '../progress/quests.ts'
import type { Seasons } from '../seasons/seasons.ts'
import type { Wallet } from '../wallet/wallet.ts'
import { type AnyCommand, type AnyEvent, type AnyModule, type AnyState, games } from './games/index.ts'
import { nextRating } from './rating.ts'
import type { Timing } from './timing.ts'

type Timer = ReturnType<typeof setTimeout>
type LiveSeat = {
  userId: string | null
  player: Player
  look: Look
  seed: string | null
  reserveMs: number
  online: boolean
  returnBy: number | null
  returnTimer: Timer | null
  /** Не появлялся с перезапуска сервера. */
  missing: boolean
}
type Live = {
  id: string
  rules: AnyModule
  mode: MatchMode
  stake: number
  version: number
  state: AnyState | null
  lastEvents: AnyEvent[]
  log: AnyEvent[]
  seats: [LiveSeat, LiveSeat]
  secret: string
  hash: string
  startsAt: number
  seedBy: number
  turnEndsAt: number
  closed: boolean
  /** Команды одного матча идут строго по очереди. */
  queue: Promise<unknown>
  timers: Set<Timer>
}

export type FinishedMatch = {
  id: string
  game: Game
  mode: MatchMode
  stake: number
  users: [string | null, string | null]
  reason: FinishReason
}
export type MatchHooks = {
  onCreated(userIds: string[]): void
  onFinished(match: FinishedMatch): void
}
type CreateInput = {
  game: Game
  mode: MatchMode
  stake: number
  users: [string, string | null]
  rematchOf?: string
  /** Дополнительные изменения в той же транзакции. */
  within?: (tx: Tx, matchId: string) => Promise<void>
}
type Settled = { finished: [MatchFinished, MatchFinished]; balances: Map<string, number> }

const SEATS = [0, 1] as const
const RETRY_MS = 2_000
/** Сколько партий пары за день меняют рейтинг. Иначе его можно поднять со второго аккаунта. */
const RATED_PER_PAIR = 3

export class Matches {
  private readonly db: Db
  private readonly wallet: Wallet
  private readonly seasons: Seasons
  private readonly rt: Realtime
  private readonly log: Log
  private readonly timing: Timing
  private readonly lease: Lease
  private readonly live = new Map<string, Live>()
  private readonly byUser = new Map<string, string>()
  private hooks: MatchHooks = { onCreated() {}, onFinished() {} }
  private stopped = false

  constructor(
    db: Db,
    wallet: Wallet,
    seasons: Seasons,
    rt: Realtime,
    log: Log,
    timing: Timing,
    lease: Lease,
  ) {
    this.timing = timing
    this.lease = lease
    this.db = db
    this.wallet = wallet
    this.seasons = seasons
    this.rt = rt
    this.log = log
  }

  setHooks(hooks: MatchHooks) {
    this.hooks = hooks
  }

  isPlaying(userId: string) {
    return this.byUser.has(userId)
  }

  /** Транзакция над партией. Проходит, только пока партии ведёт этот сервер. */
  private write<T>(job: (tx: Tx) => Promise<T>): Promise<T> {
    return this.db.transaction(async (tx) => {
      await this.lease.guard(tx)
      return job(tx)
    })
  }

  // ---- создание

  async create(input: CreateInput): Promise<string> {
    const { game, mode, stake, users, rematchOf, within } = input
    const rules = games[game]
    const id = uuidv7()
    const secret = createSecret()
    const hash = await rules.hash(id, secret)
    const humans = users.filter((u) => u !== null)
    let startsAt = 0
    let balances = new Map<string, number>()
    let found: (typeof profiles.$inferSelect)[] = []
    let ratings = new Map<string, number>()
    let looks = new Map<string, Look>()
    let badged = new Set<string>()
    try {
      await this.write(async (tx) => {
        startsAt = Date.now() + this.timing.startDelay
        // Блокировка не даёт удалить аккаунт, пока матч создаётся.
        found = await tx
          .select()
          .from(profiles)
          .where(inArray(profiles.userId, humans))
          .orderBy(asc(profiles.userId))
          .for('share')
        if (found.filter((p) => p.nickname).length !== humans.length) throw new AppError('NOT_FOUND')
        ratings = await openStats(tx, game, humans)
        looks = await looksOf(tx, humans)
        badged = await badgedOf(tx, humans)
        await tx.insert(matches).values({
          id,
          game,
          ruleset: rules.ruleset,
          mode,
          stake,
          dealSecret: secret,
          dealHash: hash,
          rematchOf,
          startsAt: new Date(startsAt),
        })
        await tx.insert(matchPlayers).values(
          SEATS.map((seat) => ({
            matchId: id,
            seat,
            userId: users[seat],
            reserveMs: this.timing.reserve,
            ratingBefore: mode === 'ranked' ? ratings.get(users[seat] ?? '') : null,
            look: looks.get(users[seat] ?? '') ?? PLAIN_LOOK,
          })),
        )
        if (stake > 0) balances = await this.wallet.holdStakes(tx, id, stake, humans)
        await within?.(tx, id)
      })
    } catch (e) {
      const index = uniqueViolation(e)
      if (index === 'match_players_active') throw new AppError('ALREADY_IN_MATCH')
      if (index === 'matches_rematch_of') throw new AppError('REMATCH_UNAVAILABLE')
      throw e
    }
    // Транзакция могла ждать блокировку, поэтому отсчёт ведём от её конца, а не раньше.
    const now = Date.now()
    startsAt = Math.max(startsAt, now + this.timing.seedWindow)
    const seat = (i: Seat): LiveSeat => {
      const userId = users[i]
      return {
        userId,
        player:
          userId === null
            ? BOT
            : toPlayer(
                found.find((p) => p.userId === userId) ?? null,
                ratings.get(userId) ?? null,
                badged.has(userId),
              ),
        look: looks.get(userId ?? '') ?? PLAIN_LOOK,
        seed: userId === null ? '' : null,
        reserveMs: this.timing.reserve,
        online: true,
        returnBy: null,
        returnTimer: null,
        missing: false,
      }
    }
    const live: Live = {
      id,
      rules,
      mode,
      stake,
      version: 0,
      state: null,
      lastEvents: [],
      log: [],
      seats: [seat(0), seat(1)],
      secret,
      hash,
      startsAt,
      seedBy: now + this.timing.seedWindow,
      turnEndsAt: startsAt + this.timing.turn,
      closed: false,
      queue: Promise.resolve(),
      timers: new Set(),
    }
    this.add(live)
    this.hooks.onCreated(humans)
    for (const s of SEATS) {
      const userId = users[s]
      if (!userId) continue
      this.sendFound(live, s)
      const balance = balances.get(userId)
      if (balance !== undefined) this.rt.send(userId, 'wallet:balance', { balance })
    }
    // Только после match:found: с новой партией клиент забывает прежние данные о связи.
    for (const s of SEATS) {
      const userId = users[s]
      if (userId && !this.rt.isOnline(userId)) this.setSeatOnline(live, s, false)
    }
    this.later(live, live.seedBy - now, () => this.deal(live))
    return id
  }

  private add(live: Live) {
    this.live.set(live.id, live)
    for (const s of live.seats) if (s.userId) this.byUser.set(s.userId, live.id)
  }

  private remove(live: Live) {
    live.closed = true
    for (const t of live.timers) clearTimeout(t)
    live.timers.clear()
    for (const s of live.seats) {
      if (s.returnTimer) clearTimeout(s.returnTimer)
      if (s.userId && this.byUser.get(s.userId) === live.id) this.byUser.delete(s.userId)
    }
    this.live.delete(live.id)
  }

  /** Ставит дело матча в его очередь. */
  private run<T>(live: Live, job: () => Promise<T>): Promise<T> {
    const result = live.queue.then(job)
    live.queue = result.catch(() => {})
    return result
  }

  /** Отложенное действие сервера. При сбое базы повторяется, чтобы партия не зависла. */
  private later(live: Live, delay: number, job: () => Promise<void>) {
    const timer = setTimeout(
      () => {
        live.timers.delete(timer)
        this.run(live, async () => {
          if (!live.closed && !this.stopped) await job()
        }).catch((err) => {
          this.log.error({ err, matchId: live.id }, 'match timer failed')
          if (!live.closed && !this.stopped) this.later(live, RETRY_MS, job)
        })
      },
      Math.max(0, delay),
    )
    live.timers.add(timer)
  }

  // ---- раздача

  async seed(userId: string, matchId: string, seed: string) {
    const { live, seat } = this.seatOf(userId, matchId)
    await this.run(live, async () => {
      const mine = live.seats[seat]
      if (mine.seed === seed) return
      if (live.closed || live.state || mine.seed !== null || Date.now() > live.seedBy) {
        throw new AppError('ILLEGAL_MOVE')
      }
      await this.write((tx) => tx.update(matchPlayers).set({ seed }).where(this.seatRow(matchId, seat)))
      mine.seed = seed
      if (live.seats.every((s) => s.seed !== null)) await this.deal(live)
    })
  }

  private fairInput(live: Live) {
    const seeds: [string, string] = [live.seats[0].seed ?? '', live.seats[1].seed ?? '']
    return { matchId: live.id, secret: live.secret, seeds }
  }

  private async deal(live: Live) {
    if (live.state) return
    const { state, events, dealTiles } = await live.rules.start(this.fairInput(live))
    const turnEndsAt = Math.max(Date.now(), live.startsAt) + this.timing.turn
    await this.write(async (tx) => {
      await tx
        .update(matches)
        .set({ state, dealTiles, version: 1, turnEndsAt: new Date(turnEndsAt) })
        .where(eq(matches.id, live.id))
      await this.saveEvents(tx, live, events)
    })
    live.log.push(...events)
    Object.assign(live, { state, version: 1, turnEndsAt, lastEvents: events })
    this.broadcast(live)
    this.schedule(live)
  }

  private async saveEvents(tx: Tx, live: Live, events: AnyEvent[]) {
    if (!events.length) return
    await tx.insert(matchEvents).values(
      events.map((event, i) => ({
        matchId: live.id,
        seq: live.log.length + 1 + i,
        seat: event.seat,
        type: event.type,
        payload: event,
      })),
    )
  }

  // ---- ходы

  /** Команда игрока. Команда чужой игры для этой партии всё равно что ход не по правилам. */
  async command(userId: string, matchId: string, version: number, game: Game, cmd: AnyCommand) {
    const { live, seat } = this.seatOf(userId, matchId)
    await this.run(live, async () => {
      if (live.closed) throw new AppError('MATCH_NOT_FOUND')
      if (live.rules.game !== game) throw new AppError('ILLEGAL_MOVE')
      if (version !== live.version) {
        this.sendState(live, seat)
        throw new AppError('VERSION_CONFLICT')
      }
      if (Date.now() < live.startsAt) throw new AppError('ILLEGAL_MOVE')
      await this.applyCommand(live, seat, cmd)
    })
  }

  async resign(userId: string, matchId: string) {
    const { live, seat } = this.seatOf(userId, matchId)
    await this.run(live, async () => {
      if (live.closed) throw new AppError('MATCH_NOT_FOUND')
      if (!live.state || Date.now() < live.startsAt) throw new AppError('ILLEGAL_MOVE')
      await this.finish(live, 'resign', other(seat))
    })
  }

  private async applyCommand(live: Live, seat: Seat, cmd: AnyCommand) {
    const now = Date.now()
    if (!live.state) throw new AppError('ILLEGAL_MOVE')
    const { rules } = live
    let moved: ReturnType<typeof rules.apply>
    try {
      moved = rules.apply(live.state, seat, cmd)
    } catch (e) {
      if (e instanceof IllegalMoveError) throw new AppError(e.code)
      throw e
    }
    const reserveMs = live.seats[seat].reserveMs - Math.max(0, now - live.turnEndsAt)
    // Таймер мог опоздать на долю секунды: ход после исчерпанного запаса не засчитываем.
    if (reserveMs <= 0) return this.finish(live, 'timeout', other(seat))

    // Следующий бросок уже определён секретом, поэтому сохраняем его вместе с ходом.
    const passedOn = !moved.state.result && moved.state.turn !== seat
    const next = passedOn ? await rules.next(moved.state, this.fairInput(live)) : null
    const state = next?.state ?? moved.state
    const events = [...moved.events, ...(next?.events ?? [])]

    let turnEndsAt = live.turnEndsAt
    if (state.turn !== seat) turnEndsAt = now + this.timing.turn
    // Перерасход уже списан, поэтому после добора отсчёт запаса продолжается с этого момента.
    else if (now > turnEndsAt) turnEndsAt = now
    if (rules.mustPass(state)) turnEndsAt = Math.max(turnEndsAt, now + this.timing.pass * 2)

    const version = live.version + 1
    const settled = await this.write(async (tx) => {
      await tx
        .update(matches)
        .set({ state, version, turnEndsAt: new Date(turnEndsAt) })
        .where(eq(matches.id, live.id))
      await this.saveEvents(tx, live, events)
      await tx.update(matchPlayers).set({ reserveMs }).where(this.seatRow(live.id, seat))
      return state.result ? this.settle(tx, live, state, state.result.reason, state.result.winner) : null
    })
    live.seats[seat].reserveMs = reserveMs
    live.log.push(...events)
    Object.assign(live, { state, version, turnEndsAt, lastEvents: events })
    this.broadcast(live)
    if (settled) this.announce(live, settled, state.result?.reason ?? 'out')
    else this.schedule(live)
  }

  /** Заводит таймеры текущего хода: пропуск, ход бота и конец времени. */
  private schedule(live: Live) {
    for (const t of live.timers) clearTimeout(t)
    live.timers.clear()
    const { state, rules } = live
    if (!state || state.result || live.closed) return
    const seat = state.turn
    const now = Date.now()
    const from = Math.max(now, live.startsAt)
    const mine = live.seats[seat]
    const { version } = live
    // Пока таймер ждал очереди, игрок мог успеть походить: тогда он уже не нужен.
    const after = (delay: number, job: () => Promise<void>) =>
      this.later(live, delay, async () => {
        if (live.version === version) await job()
      })
    if (rules.mustPass(state)) {
      after(from - now + this.timing.pass, () => this.applyCommand(live, seat, { type: 'pass' }))
    } else if (mine.userId === null) {
      after(from - now + this.timing.bot(), async () => {
        const move = rules.chooseBot(rules.viewFor(state, seat))
        if (move) await this.applyCommand(live, seat, move)
      })
    }
    after(live.turnEndsAt + mine.reserveMs - now, () => this.finish(live, 'timeout', other(seat)))
  }

  // ---- конец партии

  private async finish(live: Live, reason: FinishReason, winner: Seat) {
    // После перезапуска не вернулся никто: виноват сервер, а не игроки.
    if (live.seats.every((s) => s.missing)) {
      const users = live.seats.flatMap((s) => s.userId ?? [])
      await this.cancel(live.id, live.stake, users)
      this.remove(live)
      return
    }
    const settled = await this.write((tx) => this.settle(tx, live, live.state, reason, winner))
    this.announce(live, settled, reason)
  }

  private async settle(
    tx: Tx,
    live: Live,
    state: AnyState | null,
    reason: FinishReason,
    winner: Seat | null,
  ): Promise<Settled> {
    const { at, season } = await this.seasons.finish(tx)
    const closed = await tx
      .update(matches)
      .set({ status: 'finished', reason, winnerSeat: winner, finishedAt: at })
      .where(and(eq(matches.id, live.id), eq(matches.status, 'active')))
      .returning({ id: matches.id })
    if (!closed.length) throw new Error('Матч уже рассчитан')

    const users = live.seats.map((s) => s.userId)
    const humans = users.filter((u) => u !== null)
    let balances = new Map<string, number>()
    if (live.stake > 0) {
      const winnerId = winner === null ? null : users[winner]
      balances = winnerId
        ? await this.wallet.payout(tx, live.id, live.stake, winnerId)
        : await this.wallet.refund(tx, live.id, live.stake, humans)
    }

    const { game } = live.rules
    const ratings: [[number | null, number | null], [number | null, number | null]] = [
      [null, null],
      [null, null],
    ]
    let rated = false
    if (live.mode !== 'bot') {
      const rows = await lockStats(tx, game, humans)
      rated = live.mode === 'ranked' && (await this.ratedToday(tx, humans, at)) < RATED_PER_PAIR
      for (const seat of SEATS) {
        const me = rows.find((r) => r.userId === users[seat])
        const rival = rows.find((r) => r.userId === users[other(seat)])
        if (!me || !rival) continue
        const score = winner === null ? 0.5 : winner === seat ? 1 : 0
        const rating = rated ? nextRating(me.rating, rival.rating, me.games, score) : me.rating
        const streak = score === 1 ? me.streak + 1 : 0
        if (live.mode === 'ranked') ratings[seat] = [me.rating, rated ? rating : null]
        if (rated && season) await this.seasons.rate(tx, season, me.userId, game, rating, at)
        await tx
          .update(playerStats)
          .set({
            rating,
            games: me.games + 1,
            wins: me.wins + (score === 1 ? 1 : 0),
            losses: me.losses + (score === 0 ? 1 : 0),
            draws: me.draws + (score === 0.5 ? 1 : 0),
            streak,
            bestStreak: Math.max(me.bestStreak, streak),
          })
          .where(and(eq(playerStats.userId, me.userId), eq(playerStats.game, me.game)))
      }
    }
    const pips = live.rules.pips(state)
    for (const seat of SEATS) {
      await tx
        .update(matchPlayers)
        .set({
          active: false,
          pips: pips?.[seat],
          ratingBefore: ratings[seat][0],
          ratingAfter: ratings[seat][1],
        })
        .where(this.seatRow(live.id, seat))
    }

    const result = (seat: Seat): MatchFinished => {
      const outcome: Outcome = winner === null ? 'draw' : winner === seat ? 'win' : 'loss'
      return {
        ...live.rules.summary(state),
        matchId: live.id,
        mode: live.mode,
        stake: live.stake,
        you: seat,
        outcome,
        reason,
        delta: outcome === 'win' ? live.stake : outcome === 'loss' ? -live.stake : 0,
        ratingBefore: ratings[seat][0],
        ratingAfter: ratings[seat][1],
        rated,
        unratedReason: live.mode === 'ranked' && !rated ? 'same_opponent' : null,
      }
    }
    return { finished: [result(0), result(1)], balances }
  }

  /** Сколько партий этой пары за день уже изменили рейтинг, в обеих играх вместе. */
  private async ratedToday(tx: Tx, users: string[], at: Date): Promise<number> {
    const rival = alias(matchPlayers, 'rival')
    const [first = '', second = ''] = users
    const [row] = await tx
      .select({ n: count() })
      .from(matchPlayers)
      .innerJoin(rival, and(eq(rival.matchId, matchPlayers.matchId), eq(rival.userId, second)))
      .innerJoin(matches, eq(matches.id, matchPlayers.matchId))
      .where(
        and(
          eq(matchPlayers.userId, first),
          isNotNull(matchPlayers.ratingAfter),
          gte(matches.finishedAt, new Date(dayOf(at))),
        ),
      )
    return row?.n ?? 0
  }

  private announce(live: Live, settled: Settled, reason: FinishReason) {
    this.remove(live)
    for (const seat of SEATS) {
      const { userId } = live.seats[seat]
      if (!userId) continue
      this.rt.send(userId, 'match:finished', settled.finished[seat])
      const balance = settled.balances.get(userId)
      if (balance !== undefined) this.rt.send(userId, 'wallet:balance', { balance })
    }
    this.hooks.onFinished({
      id: live.id,
      game: live.rules.game,
      mode: live.mode,
      stake: live.stake,
      users: [live.seats[0].userId, live.seats[1].userId],
      reason,
    })
  }

  // ---- связь

  setOnline(userId: string, online: boolean) {
    const live = this.liveOf(userId)
    if (!live) return
    const seat: Seat = live.seats[0].userId === userId ? 0 : 1
    this.setSeatOnline(live, seat, online)
  }

  private setSeatOnline(live: Live, seat: Seat, online: boolean) {
    const mine = live.seats[seat]
    if (mine.online === online) return
    mine.online = online
    if (mine.returnTimer) clearTimeout(mine.returnTimer)
    mine.returnTimer = null
    mine.returnBy = null
    if (online) mine.missing = false
    if (!online) {
      const now = Date.now()
      const returnBy = Math.max(now, live.startsAt) + this.timing.returnBy
      mine.returnBy = returnBy
      const expire = () => {
        this.run(live, async () => {
          if (!live.closed && !this.stopped && mine.returnBy === returnBy) {
            await this.finish(live, 'disconnect', other(seat))
          }
        }).catch((err) => {
          this.log.error({ err, matchId: live.id }, 'disconnect timer failed')
          if (!live.closed && !this.stopped && mine.returnBy === returnBy) {
            mine.returnTimer = setTimeout(expire, RETRY_MS)
          }
        })
      }
      mine.returnTimer = setTimeout(expire, returnBy - now)
    }
    this.sendPresence(live, seat, live.seats[other(seat)].userId)
  }

  /** Полный снимок для только что подключившейся вкладки. Возвращает номер идущей партии. */
  resend(userId: string): string | null {
    const live = this.liveOf(userId)
    if (!live) return null
    const seat: Seat = live.seats[0].userId === userId ? 0 : 1
    this.sendFound(live, seat)
    this.sendState(live, seat)
    this.sendPresence(live, other(seat), userId)
    return live.id
  }

  private sendPresence(live: Live, seat: Seat, to: string | null) {
    if (!to) return
    const { online, returnBy } = live.seats[seat]
    this.rt.send(to, 'match:presence', { matchId: live.id, seat, online, returnBy, serverNow: Date.now() })
  }

  private sendFound(live: Live, seat: Seat) {
    const { userId, player } = live.seats[seat]
    if (!userId) return
    this.rt.send(userId, 'match:found', {
      matchId: live.id,
      game: live.rules.game,
      mode: live.mode,
      opponent: live.seats[other(seat)].player,
      yourRating: player.rating ?? 0,
      looks: this.looks(live),
      stake: live.stake,
      you: seat,
      dealHash: live.hash,
      seedBy: live.seedBy,
      startsAt: live.startsAt,
      serverNow: Date.now(),
    })
  }

  private looks = (live: Live): [Look, Look] => [live.seats[0].look, live.seats[1].look]

  private broadcast(live: Live) {
    for (const seat of SEATS) this.sendState(live, seat)
  }

  private sendState(live: Live, seat: Seat) {
    const { userId } = live.seats[seat]
    const view = this.viewFor(live, seat)
    if (userId && view) this.rt.send(userId, 'match:state', view)
  }

  private viewFor(live: Live, seat: Seat): PlayerView | null {
    const { state, rules } = live
    if (!state) return null
    const view = {
      ...rules.viewFor(state, seat),
      game: rules.game,
      matchId: live.id,
      version: live.version,
      stake: live.stake,
      looks: this.looks(live),
      lastEvents: live.lastEvents.map((e) => rules.publicEvent(e, seat)),
      log: live.log.map((e) => rules.publicEvent(e, seat)),
      clock: {
        serverNow: Date.now(),
        turnEndsAt: live.turnEndsAt,
        reserveMs: [live.seats[0].reserveMs, live.seats[1].reserveMs],
      },
    }
    // Стол и события одной игры: их отдал один и тот же модуль.
    return view as unknown as PlayerView
  }

  /** Место игрока в идущей партии. Чужой матч неотличим от несуществующего. */
  seatOf(userId: string, matchId: string): { live: Live; seat: Seat } {
    const live = this.live.get(matchId)
    if (live?.seats[0].userId === userId) return { live, seat: 0 }
    if (live?.seats[1].userId === userId) return { live, seat: 1 }
    throw new AppError('MATCH_NOT_FOUND')
  }

  opponentOf(userId: string, matchId: string): { seat: Seat; opponentId: string | null } {
    const { live, seat } = this.seatOf(userId, matchId)
    return { seat, opponentId: live.seats[other(seat)].userId }
  }

  private liveOf(userId: string): Live | null {
    const id = this.byUser.get(userId)
    return (id && this.live.get(id)) || null
  }

  private seatRow(matchId: string, seat: Seat) {
    return and(eq(matchPlayers.matchId, matchId), eq(matchPlayers.seat, seat))
  }

  // ---- перезапуск сервера

  async restore() {
    const rows = await this.db.select().from(matches).where(eq(matches.status, 'active'))
    for (const row of rows) {
      const rules = games[row.game]
      const players = await this.db
        .select({ seat: matchPlayers, profile: profiles, plus: plusBadge })
        .from(matchPlayers)
        .leftJoin(profiles, eq(profiles.userId, matchPlayers.userId))
        .leftJoin(plusAccess, eq(plusAccess.userId, matchPlayers.userId))
        .where(eq(matchPlayers.matchId, row.id))
        .orderBy(asc(matchPlayers.seat))
      const [first, second] = players
      if (!first || !second || (row.state && !rules.isSound(row.state))) {
        await this.cancel(
          row.id,
          row.stake,
          players.flatMap((p) => p.seat.userId ?? []),
        )
        continue
      }
      const events = await this.db
        .select({ payload: matchEvents.payload })
        .from(matchEvents)
        .where(eq(matchEvents.matchId, row.id))
        .orderBy(asc(matchEvents.seq))
      const ratings = await Promise.all(
        [first, second].map((p) => (p.seat.userId ? ratingOf(this.db, p.seat.userId, row.game) : null)),
      )
      const now = Date.now()
      const startsAt = Math.max(now, row.startsAt.getTime())
      const seat = (p: typeof first): LiveSeat => ({
        userId: p.seat.userId,
        player: p.seat.userId ? toPlayer(p.profile, ratings[p.seat.seat] ?? null, p.plus) : BOT,
        look: p.seat.look ?? PLAIN_LOOK,
        seed: p.seat.userId ? p.seat.seed : '',
        reserveMs: p.seat.reserveMs,
        online: true,
        returnBy: null,
        returnTimer: null,
        missing: p.seat.userId !== null,
      })
      const log = events.map((e) => e.payload)
      const live: Live = {
        id: row.id,
        rules,
        mode: row.mode,
        stake: row.stake,
        version: row.version,
        state: row.state,
        lastEvents: log.slice(-1),
        log,
        seats: [seat(first), seat(second)],
        secret: row.dealSecret,
        hash: row.dealHash,
        startsAt,
        seedBy: now + this.timing.seedWindow,
        turnEndsAt: startsAt + this.timing.turn,
        closed: false,
        queue: Promise.resolve(),
        timers: new Set(),
      }
      this.add(live)
      for (const s of SEATS) if (live.seats[s].userId) this.setSeatOnline(live, s, false)
      if (live.state) this.schedule(live)
      else this.later(live, this.timing.seedWindow, () => this.deal(live))
    }
    if (rows.length) this.log.info({ count: rows.length }, 'active matches restored')
  }

  private async cancel(matchId: string, stake: number, users: string[]) {
    const balances = await this.write(async (tx) => {
      await tx
        .update(matches)
        .set({ status: 'cancelled', finishedAt: new Date() })
        .where(eq(matches.id, matchId))
      await tx.update(matchPlayers).set({ active: false }).where(eq(matchPlayers.matchId, matchId))
      return stake > 0 ? this.wallet.refund(tx, matchId, stake, users) : new Map<string, number>()
    })
    this.log.error({ matchId }, 'match cancelled')
    for (const userId of users) this.cancelled.set(userId, { matchId, refund: stake })
    for (const [userId, balance] of balances) this.rt.send(userId, 'wallet:balance', { balance })
  }

  /** Отмена случается до подключения игроков, поэтому сообщение ждёт их возвращения. */
  private readonly cancelled = new Map<string, { matchId: string; refund: number }>()
  notifyCancelled(userId: string) {
    const data = this.cancelled.get(userId)
    if (!data) return
    this.cancelled.delete(userId)
    this.rt.send(userId, 'match:cancelled', data)
  }

  /** Останавливает таймеры. Партии остаются в базе и продолжатся после запуска. */
  async stop() {
    this.stopped = true
    const pending = [...this.live.values()]
    for (const live of pending) this.remove(live)
    await Promise.all(pending.map((l) => l.queue))
  }
}
