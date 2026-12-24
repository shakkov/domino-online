import {
  acrossPoint,
  CHECKERS,
  HOME,
  type NardyCommand,
  type NardyTable,
  other,
  turnEndings,
} from '@domino/engine'

/** Цена позиции после хода: пустая голова, пункты подряд, шашки ближе к дому и меньше запертых. */
function score(mine: number[], off: number, theirs: number[]): number {
  let total = off * 30 - (mine[0] ?? 0) * 7
  let run = 0
  for (let q = 0; q < mine.length; q++) {
    // Считаем по пути соперника: именно там мои пункты подряд ему мешают.
    run = mine[acrossPoint(q)] ? run + 1 : 0
    if (run > 1 && theirs.slice(0, q).some((count) => count > 0)) total += run * 2
  }
  mine.forEach((count, p) => {
    if (!count) return
    if (p > 0 && p < HOME) total += 4
    // Высокие стопки до дома стоят без дела.
    if (p > 0 && p < HOME && count > 2) total -= (count - 2) * 2
    if (p >= HOME) total += count * 5
    // Чем плотнее соперник впереди, тем раньше отсюда надо уходить.
    let wall = 0
    for (let d = 1; d <= 6 && p + d < mine.length; d++) if (theirs[acrossPoint(p + d)]) wall++
    if (p < HOME) total -= wall * wall * 0.6
  })
  return total
}

/** Бот видит то же, что и человек за его местом: доску и текущий бросок, но не будущие. */
export function chooseNardyMove(view: NardyTable): NardyCommand | null {
  const theirs = view.points[other(view.you)]
  let best: NardyCommand | null = null
  let bestScore = Number.NEGATIVE_INFINITY
  for (const { moves, points, off } of turnEndings(view)) {
    const value = off === CHECKERS ? Number.POSITIVE_INFINITY : score(points, off, theirs)
    if (!best || value > bestScore) {
      best = { type: 'move', moves }
      bestScore = value
    }
  }
  return best
}
