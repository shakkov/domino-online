import type { Analysis, DominoPlay, Grade, MoveReview, NardyStep, Seat } from '@domino/contracts'
import type { GameEvent, NardyEvent } from '@domino/engine'
import * as domino from './domino.ts'
import * as nardy from './nardy.ts'
import { randomFrom } from './random.ts'

/** Меняется вместе с расчётом: прежние разборы остаются, новые считаются заново. */
export const ENGINE_VERSION = 1

/** Партия глазами игрока. tiles: раздача домино, без неё не восстановить его руку. */
export type Job = { matchId: string; seat: Seat } & (
  | { game: 'domino'; tiles: string[]; events: GameEvent[] }
  | { game: 'nardy'; events: NardyEvent[] }
)
type Progress = (done: number, total: number) => void

/** Сколько раз доигрываем партию после каждого варианта хода, порциями по столько. */
const SAMPLES = 3_000
const PORTION = 100

/** Насколько ход уступает сильнейшему. Разница до сотой меньше точности расчёта. */
function gradeOf(game: Job['game'], lost: number): Grade {
  if (lost <= 0.01) return 'best'
  // В нардах один ход решает меньше.
  const [good, inaccuracy] = game === 'domino' ? [0.04, 0.1] : [0.03, 0.08]
  return lost <= good ? 'good' : lost <= inaccuracy ? 'inaccuracy' : 'mistake'
}

type Facts = { chance: number; reasons: { reason: Reason; value: number; weight: number }[] }
type Reason = NonNullable<MoveReview<never>['why']>['reason']

/** Самое заметное, чем сильнейший ход лучше. weight: сколько стоит единица разницы. */
function whyOf(best: Facts, played: Facts): MoveReview<never>['why'] {
  const found = best.reasons
    .flatMap(({ reason, value, weight }) => {
      const mine = played.reasons.find((r) => r.reason === reason)
      const gain = mine ? (value - mine.value) * weight : 0
      return mine && gain >= 1 ? [{ reason, played: mine.value, best: value, gain }] : []
    })
    .sort((a, b) => b.gain - a.gain)
  const [top] = found
  return top ? { reason: top.reason, played: top.played, best: top.best } : null
}

const percent = (share: number) => Math.round(share * 100)

function judge<Move>(
  game: Job['game'],
  seq: number,
  played: { move: Move } & Facts,
  best: { move: Move } & Facts,
): MoveReview<Move> & { kept: number } {
  const lost = Math.max(0, best.chance - played.chance)
  const grade = gradeOf(game, lost)
  // Равный по силе ход и есть лучший.
  const top = grade === 'best' ? played : best
  return {
    seq,
    played: played.move,
    best: top.move,
    grade,
    chance: percent(played.chance),
    bestChance: percent(top.chance),
    why: grade === 'best' ? null : whyOf(best, played),
    kept: best.chance > 0 ? played.chance / best.chance : 1,
  }
}

const forced = <Move>(seq: number, move: Move): MoveReview<Move> & { kept: null } => ({
  ...{ seq, played: move, best: move, grade: null, chance: 0, bestChance: 0, why: null },
  kept: null,
})

/** Общая точность: ходы без выбора не считаем. */
function finish<Move>(moves: (MoveReview<Move> & { kept: number | null })[]) {
  const kept = moves.flatMap((m) => m.kept ?? [])
  return {
    accuracy: kept.length ? percent(kept.reduce((sum, k) => sum + k, 0) / kept.length) : null,
    moves: moves.map(({ kept: _own, ...move }) => move),
  }
}

export function review(job: Job, progress: Progress, pause: () => void): Analysis {
  return job.game === 'domino'
    ? { game: 'domino', ...finish(reviewDomino(job, progress, pause)) }
    : { game: 'nardy', ...finish(reviewNardy(job, progress, pause)) }
}

function reviewDomino(job: Extract<Job, { game: 'domino' }>, progress: Progress, pause: () => void) {
  const random = randomFrom(`${job.matchId}:${job.seat}`)
  const decisions = domino.decisionsOf(job.tiles, job.events, job.seat)
  return decisions.map((d, i) => {
    progress(i, decisions.length)
    const options = domino.optionsOf(d)
    if (options.length < 2) return forced<DominoPlay>(d.seq, d.played)
    const totals = options.map(() => ({ wins: 0, stuck: 0 }))
    for (let n = 0; n < SAMPLES; n += PORTION) {
      domino.tryOut(d, options, PORTION, random, totals)
      pause()
    }
    const all = options.map((o, k) => {
      const { wins, stuck } = totals[k] as { wins: number; stuck: number }
      return {
        move: o.play,
        chance: wins / SAMPLES,
        reasons: [
          { reason: 'stuck' as const, value: percent(stuck / SAMPLES), weight: 0.1 },
          { reason: 'follow' as const, value: domino.followOf(o), weight: 1 },
          { reason: 'weight' as const, value: domino.weightOfPlay(o), weight: 0.3 },
        ],
      }
    })
    const played = all.find((o) => o.move.tile === d.played.tile && o.move.end === d.played.end)
    const best = all.reduce((top, o) => (o.chance > top.chance ? o : top))
    return judge('domino', d.seq, played ?? best, best)
  })
}

function reviewNardy(job: Extract<Job, { game: 'nardy' }>, progress: Progress, pause: () => void) {
  const decisions = nardy.decisionsOf(job.events, job.seat)
  return decisions.map((d, i) => {
    progress(i, decisions.length)
    const all = nardy.compare(d.state, d.after, pause).map((o) => ({
      move: o.moves,
      points: o.points,
      chance: o.chance,
      reasons: [
        { reason: 'stuck' as const, value: percent(o.stuck), weight: 0.2 },
        { reason: 'off' as const, value: o.off, weight: 1 },
        // Чем меньше осталось на голове, тем лучше.
        { reason: 'head' as const, value: o.points[0] ?? 0, weight: -1.5 },
        { reason: 'wall' as const, value: nardy.wallOf(o.points), weight: 1 },
      ],
    }))
    const [best] = all
    const played = all.find((o) => o.points.every((count, p) => count === d.after[p]))
    if (!best || !played || all.length < 2) return forced<NardyStep[]>(d.seq, d.played)
    return judge('nardy', d.seq, { ...played, move: d.played }, best)
  })
}
