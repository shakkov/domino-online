import type { TableView } from '@domino/engine'
import { type Command, parseTile, pips } from '@domino/engine'

/**
 * Бот видит то же, что и человек за его местом. Раньше сбрасывает тяжёлые кости и дубли
 * и старается оставить на концах числа, которые есть у него на руке.
 */
export function chooseBotMove(view: TableView): Command | null {
  let best: Command | null = null
  let bestScore = Number.NEGATIVE_INFINITY
  for (const move of view.legal) {
    if (move.type !== 'play') return move
    const [a, b] = parseTile(move.tile)
    const rest = view.hand.filter((t) => t !== move.tile)
    const matched = view.ends?.[move.end]
    const open = matched === a ? b : a
    const kept = move.end === 'left' ? view.ends?.right : view.ends?.left
    const follow = rest.filter((t) => parseTile(t).some((n) => n === open || n === kept)).length
    const score = pips([move.tile]) + (a === b ? 4 : 0) + follow * 3
    if (score > bestScore) {
      best = move
      bestScore = score
    }
  }
  return best
}
