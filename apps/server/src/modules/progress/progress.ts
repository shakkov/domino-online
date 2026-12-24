import {
  type Achievements,
  BONUS_STEPS,
  type Bonus,
  type BonusResult,
  levelCoins,
  levelStep,
  MATCH_XP,
  MAX_LEVEL,
  type NoRewardReason,
  type Period,
  type Progress as ProgressInfo,
  type ProgressUpdate,
  type QuestSet,
  RELIEF_BELOW,
  type ReliefResult,
  SEASON_STEPS,
  type Seat,
  type TierDone,
} from '@domino/contracts'
import { other } from '@domino/engine'
import { and, asc, count, desc, eq, gte, inArray, isNotNull, isNull, lt, ne, sql } from 'drizzle-orm'
import type { Db, Tx } from '../../db/index.ts'
import {
  chests,
  matchEvents,
  matches,
  matchPlayers,
  matchRewards,
  playerAchievements,
  playerCounters,
  playerDays,
  playerOpponents,
  playerProgress,
  playerQuests,
  profiles,
  userItems,
} from '../../db/schema.ts'
import { AppError } from '../../errors.ts'
import type { Log } from '../../log.ts'
import type { Realtime } from '../../realtime/realtime.ts'
import { CATALOG, DEFAULTS, goalOf } from '../items/catalog.ts'
import type { SeasonEarned, Seasons } from '../seasons/seasons.ts'
import { itemsIn } from '../seasons/track.ts'
import type { Gift, Wallet } from '../wallet/wallet.ts'
import { achievementsOf, hiddenTier, newTiers } from './achievements.ts'
import { hiddenBy, type Moment, move, type Values } from './counters.ts'
import { factsOf } from './facts.ts'
import { levelOf, startOf as levelStart } from './levels.ts'
import { human, isCounted, type Played, won } from './metrics.ts'
import {
  advance,
  allReward,
  bracketOf,
  dayOf,
  endOf,
  newSet,
  type QuestRow,
  replacement,
  shift,
  startOf,
  toQuest,
} from './quests.ts'

export type ProgressRow = typeof playerProgress.$inferSelect
type Match = typeof matches.$inferSelect
type Player = typeof matchPlayers.$inferSelect
type Events = (typeof matchEvents.$inferSelect)[]
/** Партия глазами игрока. */
type Side = { me: Player; rival: Player | undefined; rivalId: string | null; events: Events }
/** Что дало опыт, кроме самих достижений. */
type Earned = { xp: number; gifts: Gift[]; hidden: string[]; season: SeasonEarned | null }
export type Settled = { update: ProgressUpdate; gifts: Gift[] }

/** Сколько партий с одним и тем же соперником за день засчитывается. */
const RIVAL_LIMIT = 3
/** Сколько ходов должен сделать каждый, чтобы победа из-за ухода соперника засчиталась. */
const MIN_MOVES = { domino: 4, nardy: 10 }
/** Сколько пропущенных партий добираем за один раз. */
const BATCH = 100
/** По скольким последним дням с игрой судим, сколько игрок играет, и за сколько дней он мог забросить игру. */
const RECENT_DAYS = 60
const FRESH_DAYS = 14

const bonusOf = (row: ProgressRow | undefined, day: string): Bonus => ({
  available: row?.bonusDay !== day,
  step: (row?.bonusStep ?? 0) % BONUS_STEPS.length,
  amounts: [...BONUS_STEPS],
})
const canReplace = (set: QuestRow[]) => !set.some((q) => q.replaced) && set.some((q) => !q.doneAt)
const toSet = (period: Period, startsOn: string, set: QuestRow[]): QuestSet => ({
  items: set.map(toQuest),
  allReward: allReward(period, set[0]?.bracket ?? 0),
  canReplace: canReplace(set),
  resetsAt: new Date(endOf(period, startsOn)).toISOString(),
})
const sum = <T>(list: T[], of: (item: T) => number) => list.reduce((total, item) => total + of(item), 0)

/** Опыт, уровни, задания, достижения, очки сезона, бонус и помощь. На ход партии, ставку и рейтинг они не влияют. */
export class Progress {
  private readonly db: Db
  private readonly wallet: Wallet
  private readonly seasons: Seasons
  private readonly rt: Realtime
  private readonly log: Log
  private readonly jobs = new Set<Promise<void>>()
  /** Идёт пересчёт прежних партий. Новые ждут его: победы подряд и дни считаются по порядку. */
  private past: Promise<void> | null = null
  private stopped = false
  constructor(db: Db, wallet: Wallet, seasons: Seasons, rt: Realtime, log: Log) {
    this.db = db
    this.wallet = wallet
    this.seasons = seasons
    this.rt = rt
    this.log = log
  }

  // ---- для игрока

  async get(userId: string): Promise<ProgressInfo> {
    const day = dayOf(Date.now())
    const [daily, weekly, [row], takenToday, balance, playing, [past]] = await Promise.all([
      this.shownSet(userId, 'd', day),
      this.shownSet(userId, 'w', day),
      this.db.select().from(playerProgress).where(eq(playerProgress.userId, userId)),
      this.wallet.reliefTaken(userId, day),
      this.wallet.balance(userId),
      this.isPlaying(this.db, userId),
      this.db
        .select({ tiers: count() })
        .from(playerAchievements)
        .where(and(eq(playerAchievements.userId, userId), eq(playerAchievements.rewarded, false))),
    ])
    const level = row?.level ?? 1
    return {
      level: Math.min(level, MAX_LEVEL),
      stars: Math.max(0, level - MAX_LEVEL),
      xp: (row?.xp ?? 0) - levelStart(level),
      xpNext: levelStep(level),
      bonus: bonusOf(row, day),
      daily,
      weekly,
      relief: { available: !takenToday && balance < RELIEF_BELOW && !playing, takenToday },
      goal: goalOf(row),
      pastTiers: past?.tiers ?? 0,
    }
  }

  async achievements(userId: string): Promise<Achievements> {
    const [row] = await this.db.select().from(playerProgress).where(eq(playerProgress.userId, userId))
    const [values, rows] = await Promise.all([
      this.values(this.db, userId, row),
      this.db.select().from(playerAchievements).where(eq(playerAchievements.userId, userId)),
    ])
    return achievementsOf(values, rows)
  }

  /** Другое задание вместо невыполненного: одно в день и одно в неделю. */
  async replace(userId: string, period: Period, slot: number): Promise<QuestSet> {
    return this.db.transaction(async (tx) => {
      const [row] = await this.lock(tx, [userId])
      if (!row) throw new AppError('UNAUTHORIZED')
      const day = dayOf(Date.now())
      const startsOn = startOf(period, day)
      const set = await this.openSet(tx, row, period, day)
      const quest = set.find((q) => q.slot === slot)
      if (!quest || quest.doneAt || !canReplace(set)) throw new AppError('QUEST_REPLACE_UNAVAILABLE')
      const who = await this.whoFor(tx, row, period, startsOn)
      const played = await this.playedIn(tx, userId, startsOn, endOf(period, startsOn))
      const next = replacement(who, set, quest, played, await this.dailyDone(tx, userId, startsOn))
      if (!next) throw new AppError('QUEST_REPLACE_UNAVAILABLE')
      await this.save(tx, quest, next)
      return toSet(
        period,
        startsOn,
        set.map((q) => (q === quest ? { ...q, ...next } : q)),
      )
    })
  }

  /** Ежедневный бонус. Повтор за день ничего не начисляет. */
  async bonus(userId: string): Promise<BonusResult> {
    const { result, update } = await this.db.transaction(async (tx) => {
      const [row] = await this.lock(tx, [userId])
      if (!row) throw new AppError('UNAUTHORIZED')
      // День смотрим после блокировки: ждать её могли и через полночь.
      const day = dayOf(Date.now())
      const now = bonusOf(row, day)
      if (!now.available) {
        const balance = await this.wallet.lock(tx, userId)
        return { result: { granted: 0, balance, bonus: now }, update: null }
      }
      const amount = BONUS_STEPS[now.step] ?? BONUS_STEPS[0]
      const next = { ...row, bonusStep: row.bonusStep + 1, bonusDay: day }
      await tx
        .update(playerProgress)
        .set({ bonusStep: next.bonusStep, bonusDay: day })
        .where(eq(playerProgress.userId, userId))
      const { update, gifts } = await this.collect(tx, next)
      const balances = await this.wallet.give(tx, [
        { userId, kind: 'daily_bonus', amount, key: `bonus:${userId}:${day}` },
        ...gifts,
      ])
      const balance = balances.get(userId) ?? 0
      return { result: { granted: amount, balance, bonus: bonusOf(next, day) }, update }
    })
    if (update) this.tell(userId, update)
    return result
  }

  /** Помощь, когда не хватает даже на наименьшую ставку. */
  async relief(userId: string): Promise<ReliefResult> {
    return this.db.transaction(async (tx) => {
      // Полная блокировка профиля: пока она держится, новая партия не начнётся.
      const [profile] = await tx.select().from(profiles).where(eq(profiles.userId, userId)).for('update')
      if (!profile || profile.deletedAt) throw new AppError('UNAUTHORIZED')
      const day = dayOf(Date.now())
      const taken = await this.wallet.reliefTaken(userId, day, tx)
      if (!taken && (await this.isPlaying(tx, userId))) throw new AppError('RELIEF_UNAVAILABLE')
      return this.wallet.relieve(tx, userId, day)
    })
  }

  private async isPlaying(db: Db | Tx, userId: string): Promise<boolean> {
    const rows = await db
      .select({ id: matchPlayers.matchId })
      .from(matchPlayers)
      .where(and(eq(matchPlayers.userId, userId), eq(matchPlayers.active, true)))
    return rows.length > 0
  }

  /** Сообщает о взятых ступенях и новых уровнях. Пустое не отправляем. */
  tell(userId: string, update: ProgressUpdate) {
    if (update.matchId || update.achievements.length) this.rt.send(userId, 'progress:updated', update)
  }

  // ---- за партию

  /** Начисляет в фоне. Ошибка не мешает игре: партию доберёт catchUp. */
  start(matchId: string) {
    if (this.stopped) return
    const past = this.past?.catch(() => {}) ?? Promise.resolve()
    const job: Promise<void> = past
      .then(() => this.reward(matchId))
      .catch((err) => this.log.error({ err, matchId }, 'match reward failed'))
      .finally(() => this.jobs.delete(job))
    this.jobs.add(job)
  }

  /** Партии, которые закончились, но остались без начисления: сервер упал или база ответила ошибкой. */
  async catchUp() {
    const rows = await this.db
      .select({ id: matches.id })
      .from(matches)
      .where(and(eq(matches.status, 'finished'), isNull(matches.rewardedAt)))
      .orderBy(asc(matches.finishedAt))
      .limit(BATCH)
    for (const { id } of rows) {
      if (this.stopped) return
      this.start(id)
      await Promise.all(this.jobs)
    }
  }

  /** Один раз проходит партии, сыгранные до появления достижений: счётчики и ступени без монет и опыта. */
  readPast(): Promise<void> {
    this.past ??= this.readAll().finally(() => {
      this.past = null
    })
    return this.past
  }

  private async readAll() {
    const rows = await this.db
      .selectDistinct({ id: matches.id, at: matches.finishedAt })
      .from(matchRewards)
      .innerJoin(matches, eq(matches.id, matchRewards.matchId))
      .where(isNull(matchRewards.facts))
      .orderBy(asc(matches.finishedAt), asc(matches.id))
    for (const { id } of rows) {
      if (this.stopped) return
      await this.reward(id, true).catch((err) =>
        this.log.error({ err, matchId: id }, 'past match reading failed'),
      )
    }
  }

  /** Пополнение было тестовым. Когда его выключают, монеты из него списываются один раз, но не во время партии. */
  async clearTopups() {
    for (const userId of await this.wallet.withTopups()) {
      const balance = await this.db.transaction(async (tx) => {
        // Пока держится полная блокировка профиля, новая партия не начнётся.
        await tx.select().from(profiles).where(eq(profiles.userId, userId)).for('update')
        return (await this.isPlaying(tx, userId)) ? null : this.wallet.clearTopups(tx, userId)
      })
      if (balance !== null) this.rt.send(userId, 'wallet:balance', { balance })
    }
  }

  async stop() {
    this.stopped = true
    await this.past?.catch(() => {})
    await Promise.all(this.jobs)
  }

  /** past: партия уже отмечена начисленной, считаем только счётчики и ступени. */
  private async reward(matchId: string, past = false) {
    const done = await this.db.transaction(async (tx) => {
      const [match] = await tx.select().from(matches).where(eq(matches.id, matchId)).for('update')
      if (match?.status !== 'finished' || Boolean(match.rewardedAt) !== past) return null
      const players = await tx.select().from(matchPlayers).where(eq(matchPlayers.matchId, matchId))
      const events = await tx
        .select()
        .from(matchEvents)
        .where(eq(matchEvents.matchId, matchId))
        .orderBy(asc(matchEvents.seq))
      const humans = players.flatMap((p) => p.userId ?? [])
      const rows = await this.lock(tx, humans)
      const settled: Settled[] = []
      for (const row of rows) {
        const me = players.find((p) => p.userId === row.userId)
        if (!me) continue
        const rival = players.find((p) => p.seat === other(me.seat))
        const rivalId = rows.find((r) => r.userId === rival?.userId)?.userId ?? null
        const one = await this.rewardOne(tx, match, row, { me, rival, rivalId, events }, past)
        if (one) settled.push(one)
      }
      if (past) return null
      const balances = await this.wallet.give(
        tx,
        settled.flatMap((s) => s.gifts),
      )
      await tx.update(matches).set({ rewardedAt: new Date() }).where(eq(matches.id, matchId))
      return {
        updates: settled.map((s, i) => ({ userId: rows[i]?.userId ?? '', update: s.update })),
        balances,
      }
    })
    if (!done) return
    for (const { userId, update } of done.updates) {
      this.tell(userId, update)
      const balance = done.balances.get(userId)
      if (balance !== undefined) this.rt.send(userId, 'wallet:balance', { balance })
    }
  }

  private async rewardOne(tx: Tx, match: Match, row: ProgressRow, side: Side, past: boolean) {
    const { userId } = row
    const { me, rivalId } = side
    const day = dayOf(match.finishedAt ?? Date.now())
    const monday = startOf('w', day)
    const week = await this.playedIn(tx, userId, monday, endOf('w', monday), match.id)
    const reason = this.refusal(
      match,
      side,
      week.filter((p) => p.day === day),
    )
    const facts = factsOf(
      match,
      side.events.map((e) => e.payload),
      { seat: me.seat, skin: this.hasSkin(match, me), revenge: await this.isRevenge(tx, match, userId) },
    )
    const played: Played = { day, opponentId: rivalId, reason, facts }
    const xp =
      past || reason
        ? 0
        : !human(facts)
          ? MATCH_XP.bot
          : MATCH_XP.human + (won(facts) ? MATCH_XP.win : facts.outcome === 'draw' ? MATCH_XP.draw : 0)
    if (past) {
      const read = await tx
        .update(matchRewards)
        .set({ reason, facts })
        .where(
          and(
            eq(matchRewards.matchId, match.id),
            eq(matchRewards.userId, userId),
            isNull(matchRewards.facts),
          ),
        )
        .returning({ day: matchRewards.day })
      if (!read.length) return null
    } else {
      await tx
        .insert(matchRewards)
        .values({ matchId: match.id, userId, opponentId: rivalId, day, xp, reason, facts })
    }

    const values = await this.values(tx, userId, row)
    const before = new Map(values)
    const moment: Moment = {
      match: played,
      week: [...week, played].filter((p) => isCounted(p.reason) && human(p.facts)),
      lastDay: await this.lastDay(tx, userId, day),
    }
    move(values, moment)
    const hidden = hiddenBy(moment, before)
    const counted = isCounted(reason)
    const quests =
      counted && !past
        ? await this.moveQuests(tx, row, day, [...week, played], values)
        : { quests: [], sets: [], gifts: [] }
    if (counted) {
      await this.countDay(tx, userId, played)
      if (rivalId && human(facts)) await this.countRival(tx, userId, rivalId, won(facts), values)
    }

    const at = match.finishedAt ?? new Date()
    const earned = xp + sum([...quests.quests.filter((q) => q.doneAt), ...quests.sets], (q) => q.xp)
    // Очки сезона это опыт за партию и задания. За достижения и уровни их нет.
    const season = past ? null : await this.seasons.earn(tx, userId, at, earned)
    if (season) {
      const { taken, step } = season
      values.set('sst', (values.get('sst') ?? 0) + taken.length)
      if (taken.length && step === SEASON_STEPS) values.set('sfull', (values.get('sfull') ?? 0) + 1)
    }
    const settled = await this.settle(
      tx,
      row,
      values,
      before,
      { xp: earned, gifts: quests.gifts, hidden, season },
      past ? at : null,
    )
    return {
      gifts: settled.gifts,
      update: { ...settled.update, matchId: match.id, xp, reason, quests: quests.quests, sets: quests.sets },
    }
  }

  /** Двигает задания дня и недели. Возвращает продвинувшиеся и монеты за выполненные. */
  private async moveQuests(tx: Tx, row: ProgressRow, day: string, week: Played[], values: Values) {
    const { userId } = row
    const quests: ProgressUpdate['quests'] = []
    const sets: ProgressUpdate['sets'] = []
    const gifts: Gift[] = []
    const add = (metric: string, by = 1) => by && values.set(metric, (values.get(metric) ?? 0) + by)
    // Дневные раньше: недельное задание считает выполненные дневные.
    for (const period of ['d', 'w'] as const) {
      const startsOn = startOf(period, day)
      const key = `quest:${userId}:${period}:${startsOn}`
      const set = await this.openSet(tx, row, period, day)
      const played = period === 'd' ? week.filter((p) => p.day === day) : week
      const dailyDone = period === 'w' ? await this.dailyDone(tx, userId, startsOn) : 0
      const wasDone = set.every((q) => q.doneAt)
      for (const [i, quest] of set.entries()) {
        const progress = advance(quest, played, dailyDone)
        if (quest.doneAt || progress === quest.progress) continue
        const next = { progress, doneAt: progress >= quest.target ? new Date() : null }
        await this.save(tx, quest, next)
        const moved = { ...quest, ...next }
        set[i] = moved
        const shown = toQuest(moved)
        quests.push({ ...shown, period })
        if (!next.doneAt) continue
        add(period === 'd' ? 'dq' : 'wq')
        const item = `${quest.questId}:${quest.target}`
        gifts.push({ userId, kind: 'quest', amount: shown.coins, item, key: `${key}:${quest.slot}` })
      }
      if (wasDone || !set.every((q) => q.doneAt)) continue
      add(period === 'd' ? 'da' : 'wa')
      const reward = allReward(period, set[0]?.bracket ?? 0)
      sets.push({ period, ...reward })
      const item = `${period}:${set.length}`
      gifts.push({ userId, kind: 'quest', amount: reward.coins, item, key: `${key}:0` })
    }
    return { quests, sets, gifts }
  }

  /** Почему партия не засчитана. null: засчитана. today: партии этого дня до неё. */
  private refusal(match: Match, { me, rivalId, events }: Side, today: Played[]): NoRewardReason | null {
    if (match.reason !== 'out' && match.reason !== 'blocked') {
      if (match.winnerSeat !== me.seat) return 'own_exit'
      // Пропуск, бросок и добор из базара не ходы.
      const moves = (seat: Seat) =>
        events.filter((e) => e.seat === seat && (e.type === 'played' || e.type === 'moved')).length
      if (Math.min(moves(0), moves(1)) < MIN_MOVES[match.game]) return 'too_short'
    }
    const paid = today.filter((p) => p.reason === null)
    if (match.mode === 'bot')
      return paid.filter((p) => !human(p.facts)).length >= MATCH_XP.botGames ? 'bot_limit' : null
    const same = rivalId ? paid.filter((p) => p.opponentId === rivalId).length : 0
    return same >= RIVAL_LIMIT ? 'same_opponent' : null
  }

  private hasSkin({ game }: Match, { look }: Player): boolean {
    const kinds = game === 'domino' ? (['tile'] as const) : (['checkers', 'dice'] as const)
    return look !== null && kinds.some((kind) => look[kind] !== DEFAULTS[kind])
  }

  /** Реванш после партии, которую игрок проиграл. */
  private async isRevenge(tx: Tx, match: Match, userId: string): Promise<boolean> {
    if (!match.rematchOf) return false
    const [first] = await tx
      .select({ winner: matches.winnerSeat, seat: matchPlayers.seat })
      .from(matches)
      .innerJoin(matchPlayers, and(eq(matchPlayers.matchId, matches.id), eq(matchPlayers.userId, userId)))
      .where(eq(matches.id, match.rematchOf))
    return first ? first.winner !== null && first.winner !== first.seat : false
  }

  // ---- уровни и достижения

  /** Ступени за то, что изменилось не в партии: бонус или новый предмет. */
  async collect(tx: Tx, row: ProgressRow): Promise<Settled> {
    const values = await this.values(tx, row.userId, row)
    return this.settle(tx, row, values, values, { xp: 0, gifts: [], hidden: [], season: null }, null)
  }

  /**
   * Записывает счётчики, ступени, опыт и уровень. Ступень даёт опыт, опыт новый уровень, уровень предмет,
   * а предмет может дать ещё ступень, поэтому идём по кругу, пока появляется новое.
   * pastAt: партия из прошлого, ступени отмечаются этим временем без монет и опыта.
   */
  private async settle(
    tx: Tx,
    row: ProgressRow,
    values: Values,
    before: Values,
    earned: Earned,
    pastAt: Date | null,
  ): Promise<Settled> {
    const { userId } = row
    const changed = [...values].filter(([metric, value]) => value !== (before.get(metric) ?? 0))
    if (changed.length) {
      await tx
        .insert(playerCounters)
        .values(changed.map(([metric, value]) => ({ userId, metric, value })))
        .onConflictDoUpdate({
          target: [playerCounters.userId, playerCounters.metric],
          set: { value: sql`excluded.value` },
        })
    }

    const rows = await tx
      .select({ series: playerAchievements.series, tier: playerAchievements.tier })
      .from(playerAchievements)
      .where(eq(playerAchievements.userId, userId))
    const taken = new Map<string, number>()
    for (const { series, tier } of rows) taken.set(series, Math.max(tier, taken.get(series) ?? 0))

    const { season } = earned
    const won = season ? itemsIn(season.taken).length + season.plusItems.length : 0
    if (won) values.set('it', (values.get('it') ?? 0) + won)

    const done: TierDone[] = []
    let xp = row.xp + earned.xp
    let level = row.level
    let found = earned.hidden.filter((id) => !taken.has(id)).map(hiddenTier)
    for (;;) {
      found.push(...newTiers(values, taken))
      for (const { series, tier } of found) taken.set(series, tier)
      done.push(...found)
      if (!pastAt) xp += sum(found, (t) => t.xp)
      // Уровень назад не идёт.
      const next = Math.max(level, levelOf(xp))
      if (!found.length && next === level) break
      values.set('it', (values.get('it') ?? 0) + this.openedBy(level, next).length)
      level = next
      found = []
    }

    if (done.length) {
      await tx.insert(playerAchievements).values(
        done.map(({ series, tier }) => ({
          userId,
          series,
          tier,
          doneAt: pastAt ?? new Date(),
          rewarded: !pastAt,
        })),
      )
    }
    if (xp !== row.xp)
      await tx.update(playerProgress).set({ xp, level }).where(eq(playerProgress.userId, userId))

    const levels = Array.from({ length: level - row.level }, (_, i) => row.level + 1 + i)
    // За звёзды сундуков нет.
    const chested = levels.filter((n) => n <= MAX_LEVEL)
    if (chested.length)
      await tx
        .insert(chests)
        .values(chested.map((n) => ({ userId, level: n })))
        .onConflictDoNothing()
    const [closed] = await tx
      .select({ n: count() })
      .from(chests)
      .where(and(eq(chests.userId, userId), isNull(chests.openedAt)))
    const gifts: Gift[] = [
      ...earned.gifts,
      ...(season?.gifts ?? []),
      ...(pastAt ? [] : done).map(({ series, tier, coins }) => ({
        userId,
        kind: 'achievement' as const,
        amount: coins,
        item: `${series}:${tier}`,
        key: `achievement:${userId}:${series}:${tier}`,
      })),
      ...levels.map((n) => ({
        userId,
        kind: 'level' as const,
        amount: levelCoins(n),
        item: String(n),
        key: `level:${userId}:${n}`,
      })),
    ]
    return {
      gifts,
      update: {
        matchId: null,
        xp: 0,
        reason: null,
        levelBefore: row.level,
        levelAfter: level,
        coins: sum(gifts, (g) => g.amount),
        quests: [],
        sets: [],
        achievements: done,
        items: this.openedBy(row.level, level).map(({ kind, id }) => ({ kind, id })),
        seasonPoints: season?.points ?? null,
        seasonStep: season?.step ?? null,
        seasonSteps: season?.taken ?? [],
        plusItems: season?.plusItems ?? [],
        chests: closed?.n ?? 0,
      },
    }
  }

  private openedBy(before: number, after: number) {
    return CATALOG.filter((i) => i.level !== null && i.level > before && i.level <= after)
  }

  /** Счётчики игрока. Число бонусов и предметов берётся из своих мест и в player_counters не пишется. */
  private async values(db: Db | Tx, userId: string, row: ProgressRow | undefined): Promise<Values> {
    const rows = await db.select().from(playerCounters).where(eq(playerCounters.userId, userId))
    const [bought] = await db.select({ n: count() }).from(userItems).where(eq(userItems.userId, userId))
    return new Map([
      ...rows.map((r) => [r.metric, r.value] as const),
      ['bon', row?.bonusStep ?? 0],
      ['it', (bought?.n ?? 0) + this.openedBy(0, row?.level ?? 1).length],
    ])
  }

  // ---- строки базы

  /** Партии игрока за дни от from до to, не включая to, от старых к новым. */
  private async playedIn(tx: Tx, userId: string, from: string, to: string, except?: string) {
    const rows = await tx
      .select({
        day: matchRewards.day,
        opponentId: matchRewards.opponentId,
        reason: matchRewards.reason,
        facts: matchRewards.facts,
      })
      .from(matchRewards)
      .innerJoin(matches, eq(matches.id, matchRewards.matchId))
      .where(
        and(
          eq(matchRewards.userId, userId),
          gte(matchRewards.day, from),
          lt(matchRewards.day, to),
          isNotNull(matchRewards.facts),
          except ? ne(matchRewards.matchId, except) : undefined,
        ),
      )
      .orderBy(asc(matches.finishedAt), asc(matches.id))
    return rows.flatMap(({ facts, ...r }): Played[] => (facts ? [{ ...r, facts }] : []))
  }

  private async lastDay(tx: Tx, userId: string, before: string): Promise<string | null> {
    const [last] = await tx
      .select({ day: playerDays.day })
      .from(playerDays)
      .where(and(eq(playerDays.userId, userId), lt(playerDays.day, before)))
      .orderBy(desc(playerDays.day))
      .limit(1)
    return last?.day ?? null
  }

  private async countDay(tx: Tx, userId: string, { day, facts }: Played) {
    const add = {
      games: 1,
      domino: Number(facts.game === 'domino'),
      nardy: Number(facts.game === 'nardy'),
      wins: Number(won(facts)),
    }
    await tx
      .insert(playerDays)
      .values({ userId, day, ...add })
      .onConflictDoUpdate({
        target: [playerDays.userId, playerDays.day],
        set: {
          games: sql`${playerDays.games} + ${add.games}`,
          domino: sql`${playerDays.domino} + ${add.domino}`,
          nardy: sql`${playerDays.nardy} + ${add.nardy}`,
          wins: sql`${playerDays.wins} + ${add.wins}`,
        },
      })
  }

  /** Новый соперник и первая победа над ним двигают свои счётчики. */
  private async countRival(tx: Tx, userId: string, opponentId: string, win: boolean, values: Values) {
    const wins = Number(win)
    const [row] = await tx
      .insert(playerOpponents)
      .values({ userId, opponentId, games: 1, wins })
      .onConflictDoUpdate({
        target: [playerOpponents.userId, playerOpponents.opponentId],
        set: {
          games: sql`${playerOpponents.games} + 1`,
          wins: sql`${playerOpponents.wins} + ${wins}`,
        },
      })
      .returning()
    if (row?.games === 1) values.set('opp', (values.get('opp') ?? 0) + 1)
    if (win && row?.wins === 1) values.set('oppw', (values.get('oppw') ?? 0) + 1)
  }

  private questSet(db: Db | Tx, userId: string, period: Period, startsOn: string) {
    return db
      .select()
      .from(playerQuests)
      .where(
        and(
          eq(playerQuests.userId, userId),
          eq(playerQuests.period, period),
          eq(playerQuests.startsOn, startsOn),
        ),
      )
      .orderBy(asc(playerQuests.slot))
  }

  /** Набор для экрана. Первое обращение за день или неделю его записывает. */
  private async shownSet(userId: string, period: Period, day: string): Promise<QuestSet> {
    const startsOn = startOf(period, day)
    const found = await this.questSet(this.db, userId, period, startsOn)
    if (found.length) return toSet(period, startsOn, found)
    const set = await this.db.transaction(async (tx) => {
      const [row] = await this.lock(tx, [userId])
      if (!row) throw new AppError('UNAUTHORIZED')
      return this.openSet(tx, row, period, day)
    })
    return toSet(period, startsOn, set)
  }

  private async openSet(tx: Tx, row: ProgressRow, period: Period, day: string): Promise<QuestRow[]> {
    const startsOn = startOf(period, day)
    const found = await this.questSet(tx, row.userId, period, startsOn)
    if (found.length) return found
    const who = await this.whoFor(tx, row, period, startsOn)
    return tx.insert(playerQuests).values(newSet(who)).returning()
  }

  /** По каким данным подбираются задания: уровень, сколько партий в день и какие игры не заброшены. */
  private async whoFor(tx: Tx, { userId, level }: ProgressRow, period: Period, startsOn: string) {
    const days = await tx
      .select()
      .from(playerDays)
      .where(and(eq(playerDays.userId, userId), lt(playerDays.day, startsOn)))
      .orderBy(desc(playerDays.day))
      .limit(RECENT_DAYS)
    const fresh = days.filter((d) => d.day >= shift(startsOn, -FRESH_DAYS))
    const games = (['domino', 'nardy'] as const).filter((g) => !fresh.length || fresh.some((d) => d[g] > 0))
    const bracket = bracketOf(level, days.map((d) => d.games).reverse())
    return { userId, period, startsOn, bracket, games: new Set(games) }
  }

  private async save(tx: Tx, quest: QuestRow, next: Partial<QuestRow>) {
    await tx
      .update(playerQuests)
      .set(next)
      .where(
        and(
          eq(playerQuests.userId, quest.userId),
          eq(playerQuests.period, quest.period),
          eq(playerQuests.startsOn, quest.startsOn),
          eq(playerQuests.slot, quest.slot),
        ),
      )
  }

  /** Сколько дневных заданий выполнено за неделю. */
  private async dailyDone(tx: Tx, userId: string, monday: string): Promise<number> {
    const [row] = await tx
      .select({ n: count() })
      .from(playerQuests)
      .where(
        and(
          eq(playerQuests.userId, userId),
          eq(playerQuests.period, 'd'),
          gte(playerQuests.startsOn, monday),
          lt(playerQuests.startsOn, endOf('w', monday)),
          isNotNull(playerQuests.doneAt),
        ),
      )
    return row?.n ?? 0
  }

  /** Не даёт удалить аккаунт до конца транзакции. Отдаёт тех, кто ещё не удалён. */
  private async alive(tx: Tx, userIds: string[]): Promise<string[]> {
    const rows = await tx
      .select({ id: profiles.userId })
      .from(profiles)
      .where(and(inArray(profiles.userId, userIds), isNull(profiles.deletedAt)))
      .orderBy(asc(profiles.userId))
      .for('share')
    return rows.map((r) => r.id)
  }

  /** Блокирует прогресс игроков по порядку user_id. Удалённых пропускает. */
  async lock(tx: Tx, userIds: string[]): Promise<ProgressRow[]> {
    const ids = await this.alive(tx, userIds)
    if (!ids.length) return []
    await tx
      .insert(playerProgress)
      .values(ids.map((userId) => ({ userId })))
      .onConflictDoNothing()
    return tx
      .select()
      .from(playerProgress)
      .where(inArray(playerProgress.userId, ids))
      .orderBy(asc(playerProgress.userId))
      .for('update')
  }
}
