import { COUNTERS, human, isCounted, type Played, won } from './metrics.ts'

/** Партия и всё, что рядом с ней нужно счётчикам. */
export type Moment = {
  match: Played
  /** Засчитанные партии с людьми с понедельника, от старых к новым, эта последняя. */
  week: Played[]
  /** Последний день с засчитанной партией до этого. */
  lastDay: string | null
}
export type Values = Map<string, number>

const rivals = (played: Played[]) => new Set(played.flatMap((p) => p.opponentId ?? [])).size
const games = (played: Played[]) => new Set(played.map((p) => p.facts.game)).size
const daysBetween = (from: string, to: string) => (Date.parse(to) - Date.parse(from)) / (24 * 60 * 60_000)

/** Двигает счётчики одной партией. Незасчитанная не двигает ничего, но поражение в ней обрывает победы подряд. */
export function move(values: Values, { match, week }: Moment) {
  const { facts, reason, day } = match
  const add = (metric: string, by = 1) => by && values.set(metric, (values.get(metric) ?? 0) + by)
  const best = (metric: string, value: number) => values.set(metric, Math.max(values.get(metric) ?? 0, value))
  const run = (metric: string, goesOn: boolean) =>
    values.set(metric, goesOn ? (values.get(metric) ?? 0) + 1 : 0)

  if (isCounted(reason)) for (const [metric, count] of Object.entries(COUNTERS)) add(metric, count(facts))
  if (!human(facts)) return
  if (!isCounted(reason)) {
    if (!won(facts)) run('run', false)
    return
  }
  run('run', won(facts))
  run('lost', facts.outcome === 'loss')
  if (facts.game === 'nardy') run('marsRun', facts.mars)
  best('st', values.get('run') ?? 0)

  const today = week.filter((p) => p.day === day)
  const earlier = today.slice(0, -1)
  best('mxw', today.filter((p) => won(p.facts)).length)
  if (games(today) === 2 && games(earlier) === 1) add('both')
  if (earlier.length) return
  add('day')
  if (new Set(week.map((p) => p.day)).size === 5) add('wk5')
}

type Rule = (m: Moment, before: Values) => boolean
const clean = ({ match: { facts } }: Moment) => won(facts) && facts.natural
const inDomino = ({ match: { facts } }: Moment) => facts.game === 'domino'

/** Скрытые достижения. before: счётчики до этой партии. */
export const HIDDEN: Record<string, Rule> = {
  zero: ({ match }) => match.facts.last === '0-0',
  deep: (m) => inDomino(m) && clean(m) && m.match.facts.drawn >= 8,
  heap: (m) => clean(m) && m.match.facts.rivalTiles >= 7,
  seventy: (m) => clean(m) && m.match.facts.rivalPips >= 70,
  triple: ({ match }) => match.facts.doublesRow >= 3,
  last_checker: (m) => !inDomino(m) && clean(m) && m.match.facts.rivalLeft === 1,
  double_mars: ({ match }, before) => match.facts.mars && (before.get('marsRun') ?? 0) >= 1,
  draw: ({ match }) => match.facts.outcome === 'draw',
  phoenix: ({ match }, before) => won(match.facts) && (before.get('lost') ?? 0) >= 3,
  ten_rivals: ({ match, week }) => rivals(week.filter((p) => p.day === match.day)) >= 10,
  new_year: ({ match }) => match.day.endsWith('-01-01'),
  return: ({ match, lastDay }) => lastDay !== null && daysBetween(lastDay, match.day) >= 30,
}

/** Какие скрытые открыла партия. Считаются только засчитанные партии с людьми. */
export const hiddenBy = (moment: Moment, before: Values): string[] =>
  human(moment.match.facts) && isCounted(moment.match.reason)
    ? Object.keys(HIDDEN).filter((id) => HIDDEN[id]?.(moment, before))
    : []
