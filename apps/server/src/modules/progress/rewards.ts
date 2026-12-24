import { GAMES } from '@domino/contracts'
import { z } from 'zod'
import { HIDDEN } from './counters.ts'
import { COUNTERS, isQuestMetric, OTHER_COUNTERS } from './metrics.ts'
import data from './rewards.json' with { type: 'json' }

const amount = z.number().int().min(0)
const goal = z.number().int().min(1)
const id = z.string().regex(/^[a-z][a-z0-9_]*$/)
const perBracket = z.tuple([goal, goal, goal, goal])

const questSchema = z.strictObject({
  id,
  /** Место в наборе дня. У недельных нет. */
  slot: z.number().int().optional(),
  /** Для людей, которые читают файл. Слова на экране знает клиент. */
  condition: z.string(),
  /** Задание по одной игре. */
  game: z.enum(GAMES).optional(),
  metric: z.string().refine(isQuestMetric, 'Неизвестная метрика'),
  /** Метрика, рядом с которой задание выглядит повтором. */
  like: z.string().refine(isQuestMetric, 'Неизвестная метрика').optional(),
  targets: perBracket.refine((t) => t.every((n, i) => n >= (t[i - 1] ?? 0)), 'Цели убывают'),
})
const setSchema = z
  .strictObject({
    coins: z.array(amount),
    xp: z.array(amount),
    allCoins: amount,
    allXp: amount,
    quests: z.array(questSchema),
  })
  .refine((s) => s.coins.length === s.xp.length, 'Монет и опыта разное число')
const seriesSchema = z.strictObject({
  id,
  group: z.string(),
  condition: z.string(),
  metric: z.string().refine((m) => m in COUNTERS || OTHER_COUNTERS.includes(m), 'Неизвестная метрика'),
  tiers: z
    .array(goal)
    .min(1)
    .refine((t) => t.every((n, i) => n > (t[i - 1] ?? 0)), 'Ступени не растут'),
})
const schema = z
  .strictObject({
    /** Диапазон целей: меньший из двух, по уровню и по среднему числу партий в день. */
    brackets: z.strictObject({
      byLevel: perBracket,
      byGames: z.array(amount).length(4),
      xp: z.array(z.number()).length(4),
    }),
    daily: setSchema,
    weekly: setSchema,
    achievements: z.strictObject({
      coins: z.array(amount),
      xp: z.array(amount),
      series: z.array(seriesSchema),
      hidden: z.strictObject({
        coins: amount,
        xp: amount,
        ids: z.array(
          z.strictObject({ id: id.refine((x) => x in HIDDEN, 'Неизвестное условие'), condition: z.string() }),
        ),
      }),
    }),
  })
  .superRefine(({ daily, weekly, achievements: { coins, xp, series, hidden } }, ctx) => {
    const unique = (ids: string[], what: string) => {
      const twice = ids.find((x, i) => ids.indexOf(x) !== i)
      if (twice) ctx.addIssue(`${what}: id ${twice} повторяется`)
    }
    unique(
      [...daily.quests, ...weekly.quests].map((q) => q.id),
      'Задания',
    )
    unique(
      [...series, ...hidden.ids].map((s) => s.id),
      'Достижения',
    )
    for (const slot of daily.coins.keys())
      if (!daily.quests.some((q) => q.slot === slot + 1)) ctx.addIssue(`Нет заданий для места ${slot + 1}`)
    if (Math.max(...series.map((s) => s.tiers.length)) > Math.min(coins.length, xp.length))
      ctx.addIssue('Для верхних ступеней нет награды')
  })

/** Суммы, цели и условия. Id попадают в базу, поэтому менять и удалять их нельзя. Ошибка в файле не даёт запуститься. */
export const REWARDS = schema.parse(data)
export type QuestRule = z.infer<typeof questSchema>
