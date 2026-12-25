import { createHash } from 'node:crypto'
import type { Game, Period, Quest } from '@domino/contracts'
import type { playerQuests } from '../../db/schema.ts'
import { measure, type Played } from './metrics.ts'
import { type QuestRule, REWARDS } from './rewards.ts'

export type QuestRow = typeof playerQuests.$inferSelect
export const SETS = { d: REWARDS.daily, w: REWARDS.weekly }

const DAY = 24 * 60 * 60_000
/** День один для всех, по UTC и часам сервера. */
export const dayOf = (at: Date | number) => new Date(at).toISOString().slice(0, 10)
export const shift = (day: string, days: number) => dayOf(Date.parse(day) + days * DAY)
/** С какого дня идёт набор: неделя начинается в понедельник. */
export const startOf = (period: Period, day: string) =>
  period === 'd' ? day : shift(day, -((new Date(day).getUTCDay() + 6) % 7))
export const endOf = (period: Period, startsOn: string) => shift(startsOn, period === 'd' ? 1 : 7)

const lastReached = (steps: number[], value: number) => steps.findLastIndex((step) => value >= step)
/** Диапазон целей от 0 до 3. games: партии за дни с игрой, от старых к новым. */
export function bracketOf(level: number, games: number[]): number {
  const average = games.reduce((avg, n) => avg + (n - avg) / 10, 2)
  const { byLevel, byGames } = REWARDS.brackets
  return Math.max(0, Math.min(lastReached(byLevel, level), lastReached(byGames, average)))
}

const ruleOf = (period: Period, id: string): QuestRule => {
  const rule = SETS[period].quests.find((q) => q.id === id)
  if (!rule) throw new Error(`Нет задания ${id}`)
  return rule
}
const likeOf = (rule: QuestRule) => rule.like ?? rule.metric

type For = { userId: string; period: Period; startsOn: string; bracket: number; games: Set<Game> }
/** Подходящие задания для места в порядке, который зависит только от игрока и дня: обновлением страницы его не сменить. */
function candidates({ userId, period, startsOn, games }: For, slot: number, others: string[]) {
  const taken = others.map((id) => likeOf(ruleOf(period, id)))
  const order = (id: string) =>
    createHash('sha256').update(`${userId}:${startsOn}:${slot}:${id}`).digest('hex')
  return SETS[period].quests
    .filter((q) => (q.slot ?? slot) === slot && (!q.game || games.has(q.game)) && !taken.includes(likeOf(q)))
    .map((q) => ({ q, key: order(q.id) }))
    .sort((a, b) => (a.key < b.key ? -1 : 1))
    .map(({ q }) => q)
}

/** Новый набор на день или неделю. */
export function newSet(who: For) {
  const { userId, period, startsOn, bracket } = who
  const ids: string[] = []
  return SETS[period].coins.map((_, i) => {
    const slot = i + 1
    const [rule] = candidates(who, slot, ids)
    if (!rule) throw new Error(`Нет задания для места ${slot}`)
    ids.push(rule.id)
    return { userId, period, startsOn, slot, questId: rule.id, bracket, target: rule.targets[bracket] ?? 1 }
  })
}

/** Другое задание вместо невыполненного. Уже сделанное за этот день не предлагаем. */
export function replacement(who: For, set: QuestRow[], row: QuestRow, played: Played[], dailyDone: number) {
  for (const rule of candidates(
    who,
    row.slot,
    set.map((q) => q.questId),
  )) {
    const target = rule.targets[row.bracket] ?? 1
    const progress = measure(rule.metric, played, dailyDone)
    if (progress < target) return { questId: rule.id, target, progress, replaced: true }
  }
  return null
}

/** Сколько сделано. Назад не идёт: соперник мог удалить аккаунт, и его номера уже нет. */
export const advance = (row: QuestRow, played: Played[], dailyDone = 0) =>
  Math.max(
    row.progress,
    Math.min(row.target, measure(ruleOf(row.period, row.questId).metric, played, dailyDone)),
  )

const scaled = (xp: number, bracket: number) => Math.round(xp * (REWARDS.brackets.xp[bracket] ?? 1))
export const allReward = (period: Period, bracket: number) => ({
  coins: SETS[period].allCoins,
  xp: scaled(SETS[period].allXp, bracket),
})
export const toQuest = ({ period, slot, questId, progress, target, bracket, doneAt }: QuestRow): Quest => ({
  slot,
  questId,
  progress,
  target,
  coins: SETS[period].coins[slot - 1] ?? 0,
  xp: scaled(SETS[period].xp[slot - 1] ?? 0, bracket),
  doneAt: doneAt?.toISOString() ?? null,
})
