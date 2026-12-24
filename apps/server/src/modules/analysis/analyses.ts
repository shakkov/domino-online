import { Worker } from 'node:worker_threads'
import {
  ANALYSES_PER_DAY,
  type Analysis,
  type AnalysisQuota,
  type AnalysisState,
  type Seat,
} from '@domino/contracts'
import type { GameEvent, NardyEvent } from '@domino/engine'
import { and, asc, count, desc, eq, gte, sql } from 'drizzle-orm'
import type { Db } from '../../db/index.ts'
import { matchAnalysis, matchEvents, matches, matchPlayers } from '../../db/schema.ts'
import { AppError } from '../../errors.ts'
import type { Log } from '../../log.ts'
import { hasPlus } from '../plus/access.ts'
import { dayOf, endOf } from '../progress/quests.ts'
import { ENGINE_VERSION, type Job } from './review.ts'
import type { Message } from './worker.ts'

type Task = { key: string; userId: string; job: Job; done: number; total: number; failed: boolean }

/** Дольше разбор не идёт. На бесплатном тарифе нарды занимают около минуты. */
const LIMIT_MS = 4 * 60_000
/** Столько помним о неудаче, чтобы показать её игроку. */
const FORGET_MS = 10 * 60_000
/** Больше ждущих не берём: последнему пришлось бы ждать слишком долго. */
const QUEUE = 20
/** Столько мест может занять один игрок, чтобы очередь досталась и другим. */
const PER_PLAYER = 3

/** Разбор законченных партий: по одному, в отдельном потоке, чтобы не тормозить идущие. */
export class Analyses {
  private readonly db: Db
  private readonly log: Log
  private readonly limitMs: number
  private readonly tasks = new Map<string, Task>()
  private worker: Worker | null = null
  private running: Task | null = null
  private stopped = false
  constructor(db: Db, log: Log, limitMs = LIMIT_MS) {
    this.db = db
    this.log = log
    this.limitMs = limitMs
  }

  async get(userId: string, matchId: string): Promise<AnalysisState> {
    const { seat } = await this.find(userId, matchId)
    const [quota, analysis] = await Promise.all([this.quota(userId), this.ready(matchId, seat)])
    if (!quota) return { status: 'locked', ready: analysis !== null }
    if (analysis) return { quota, status: 'ready', analysis }
    const task = this.tasks.get(keyOf(matchId, seat))
    if (!task) return { quota, status: 'none' }
    return task.failed
      ? { quota, status: 'failed' }
      : { quota, status: 'running', done: task.done, total: task.total }
  }

  /** Ставит разбор в очередь. Готовый или уже начатый второй раз не считается. */
  async order(userId: string, matchId: string): Promise<AnalysisState> {
    const { match, seat } = await this.find(userId, matchId)
    await this.allowed(userId)
    const key = keyOf(matchId, seat)
    if (!(await this.ready(matchId, seat)) && !this.isWaiting(key)) {
      const events = await this.db
        .select({ payload: matchEvents.payload })
        .from(matchEvents)
        .where(eq(matchEvents.matchId, matchId))
        .orderBy(asc(matchEvents.seq))
      const job = jobOf(match, seat, events)
      if (!job) throw new AppError('ANALYSIS_UNAVAILABLE')
      const { left } = await this.allowed(userId)
      // С этого места до записи в очередь ожиданий нет: два запроса сразу лишнего не займут.
      const waiting = [...this.tasks.values()].filter((t) => !t.failed)
      if (!this.isWaiting(key)) {
        const mine = waiting.filter((t) => t.userId === userId).length
        if (left <= mine) throw new AppError('ANALYSIS_LIMIT')
        if (mine >= PER_PLAYER) throw new AppError('ANALYSIS_BUSY')
        if (waiting.length >= QUEUE) throw new AppError('RATE_LIMITED')
        this.tasks.delete(key)
        this.tasks.set(key, { key, userId, job, done: 0, total: 0, failed: false })
        this.next()
      }
    }
    return this.get(userId, matchId)
  }

  /** Без подписки закрыты и новые разборы, и готовые. О готовом говорим только, что он есть. */
  private async allowed(userId: string): Promise<AnalysisQuota> {
    const quota = await this.quota(userId)
    if (!quota) throw new AppError('PLUS_REQUIRED')
    return quota
  }

  /** null: подписки нет. */
  async quota(userId: string): Promise<AnalysisQuota | null> {
    if (!(await hasPlus(this.db, userId))) return null
    const today = dayOf(new Date())
    const [row] = await this.db
      .select({ n: count() })
      .from(matchAnalysis)
      .innerJoin(
        matchPlayers,
        and(eq(matchPlayers.matchId, matchAnalysis.matchId), eq(matchPlayers.seat, matchAnalysis.seat)),
      )
      .where(
        and(
          eq(matchPlayers.userId, userId),
          gte(matchAnalysis.createdAt, new Date(today)),
          // Партия, где выбирать было не из чего, попытку не тратит.
          sql`${matchAnalysis.result} ->> 'accuracy' is not null`,
        ),
      )
    return {
      left: Math.max(0, ANALYSES_PER_DAY - (row?.n ?? 0)),
      limit: ANALYSES_PER_DAY,
      resetsAt: new Date(endOf('d', today)).toISOString(),
    }
  }

  /** Аккаунт удаляют: его разборы больше не нужны. */
  forget(userId: string) {
    for (const [key, task] of this.tasks) {
      if (task.userId !== userId) continue
      this.tasks.delete(key)
      if (task === this.running) void this.worker?.terminate()
    }
  }

  async stop() {
    this.stopped = true
    await this.worker?.terminate()
  }

  private isWaiting(key: string) {
    const task = this.tasks.get(key)
    return Boolean(task && !task.failed)
  }

  /** Только своя законченная партия. */
  private async find(userId: string, matchId: string) {
    const [row] = await this.db
      .select({ match: matches, seat: matchPlayers.seat })
      .from(matchPlayers)
      .innerJoin(matches, eq(matches.id, matchPlayers.matchId))
      .where(and(eq(matchPlayers.userId, userId), eq(matches.id, matchId), eq(matches.status, 'finished')))
    if (!row) throw new AppError('MATCH_NOT_FOUND')
    return row
  }

  private async ready(matchId: string, seat: Seat): Promise<Analysis | null> {
    const [row] = await this.db
      .select({ result: matchAnalysis.result })
      .from(matchAnalysis)
      .where(and(eq(matchAnalysis.matchId, matchId), eq(matchAnalysis.seat, seat)))
      .orderBy(desc(matchAnalysis.engineVersion))
      .limit(1)
    return row?.result ?? null
  }

  private next() {
    if (this.running || this.stopped) return
    const task = [...this.tasks.values()].find((t) => !t.failed)
    if (!task) return
    this.running = task
    void this.run(task)
      .then(() => this.tasks.delete(task.key))
      .catch((err) => {
        // Неудача лимит не тратит: он считается по готовым разборам.
        task.failed = true
        setTimeout(() => this.tasks.get(task.key) === task && this.tasks.delete(task.key), FORGET_MS).unref()
        if (!this.stopped) this.log.error({ err }, 'match analysis failed')
      })
      .finally(() => {
        this.running = null
        this.next()
      })
  }

  private async run(task: Task) {
    // Потоку не нужны ни настройки, ни секреты сервера.
    const worker = new Worker(new URL('./worker.ts', import.meta.url), {
      workerData: task.job,
      env: {},
      resourceLimits: { maxOldGenerationSizeMb: 96 },
    })
    this.worker = worker
    const timer = setTimeout(() => void worker.terminate(), this.limitMs)
    try {
      const analysis = await new Promise<Analysis>((resolve, reject) => {
        worker.on('message', (m: Message) => ('analysis' in m ? resolve(m.analysis) : Object.assign(task, m)))
        worker.on('error', reject)
        worker.on('exit', () => reject(new Error('Разбор остановлен')))
      })
      if (!this.tasks.has(task.key)) return
      const { matchId, seat } = task.job
      await this.db
        .insert(matchAnalysis)
        .values({ matchId, seat, engineVersion: ENGINE_VERSION, result: analysis })
        .onConflictDoNothing()
    } finally {
      clearTimeout(timer)
      this.worker = null
      await worker.terminate()
    }
  }
}

const keyOf = (matchId: string, seat: Seat) => `${matchId}:${seat}`

/** null: игрок не сделал ни одного хода или раздача не сохранилась. */
function jobOf(
  { id: matchId, game, dealTiles: tiles }: typeof matches.$inferSelect,
  seat: Seat,
  rows: { payload: GameEvent | NardyEvent }[],
): Job | null {
  const events = rows.map((r) => r.payload)
  if (!events.some((e) => e.seat === seat && (e.type === 'played' || e.type === 'moved'))) return null
  if (game === 'nardy') return { matchId, seat, game, events: events as NardyEvent[] }
  return tiles ? { matchId, seat, game, tiles, events: events as GameEvent[] } : null
}
