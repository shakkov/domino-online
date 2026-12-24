import type { NardyMove, NardyStep, Seat } from '@domino/contracts'
import { mineOnScreen, rivalOnScreen } from '../../../ui/nardy.tsx'

/** Перемещения в нумерации на экране: откуда и куда, 0 — лоток. */
export const onScreen = (moves: readonly NardyStep[], mine: boolean) => {
  const name = mine ? mineOnScreen : rivalOnScreen
  return moves.map(({ from, die }) => ({ from: name(from), to: name(from + die) }))
}

/** «24→19, 5 снята». Соперника тоже пишем в моей нумерации. */
export const movesText = (moves: readonly NardyStep[], mine: boolean) =>
  onScreen(moves, mine)
    .map(({ from, to }) => (to ? `${from}→${to}` : `${from} снята`))
    .join(', ')

/** Журнал: строка на розыгрыш и на каждый сыгранный бросок. */
export function nardyLines(events: readonly NardyMove[], you: Seat, opponent: string): string[] {
  const lines: string[] = []
  let dice = ''
  for (const e of events) {
    const who = e.seat === you ? 'Вы' : opponent
    if (e.type === 'opened') {
      const [mine, theirs] = you === 0 ? e.dice : [e.dice[1], e.dice[0]]
      const same = mine === theirs
      lines.push(
        `Розыгрыш хода: ${same ? `${mine} и ${theirs}, поровну` : `вы ${mine}, ${opponent} ${theirs}`}`,
      )
    } else if (e.type === 'rolled') dice = e.dice.join('–')
    else
      lines.push(`${who}: ${dice}, ${e.type === 'moved' ? movesText(e.moves, e.seat === you) : 'хода нет'}`)
  }
  return lines
}
