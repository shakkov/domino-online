import type { Look, Seat } from '@domino/contracts'
import { useSettings } from '../../lib/settings.ts'
import type { BoardSkins } from '../../ui/nardy.tsx'

/** Скины обоих. Чужие можно выключить в настройках: тогда они обычные. */
export function useLooks(looks: [Look, Look], you: Seat): { mine: Look; rival: Look } {
  const shown = useSettings((s) => s.rivalSkins)
  const rival = looks[you === 0 ? 1 : 0]
  const plain = { tile: 'classic', checkers: 'classic', dice: 'classic' }
  return { mine: looks[you], rival: shown ? rival : { ...rival, ...plain } }
}
export const boardSkins = ({ mine, rival }: ReturnType<typeof useLooks>): BoardSkins => ({ mine, rival })

type Played = { type: string; seat: Seat; tile?: string }
/** Скин кости на столе: того игрока, который её положил. */
export function tileSkins(moves: Played[], you: Seat, { mine, rival }: ReturnType<typeof useLooks>) {
  const owner = new Map(
    moves.flatMap((m) => (m.type === 'played' && m.tile ? [[m.tile, m.seat] as const] : [])),
  )
  return (tile: string) => (owner.get(tile) === you ? mine : rival).tile
}
