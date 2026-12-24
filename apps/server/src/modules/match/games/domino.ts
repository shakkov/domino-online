import {
  type Command,
  FULL_SET,
  type GameEvent,
  type GameState,
  pips,
  publicEvent,
  classicDraw as rules,
  type TableView,
} from '@domino/engine'
import { dealHash, shuffle } from '@domino/fair'
import { chooseBotMove } from '../../bot/domino.ts'
import type { GameModule } from './module.ts'

const totals = (state: GameState | null): [number, number] =>
  state ? [pips(state.hands[0]), pips(state.hands[1])] : [0, 0]

export const domino: GameModule<GameState, Command, GameEvent, TableView> = {
  game: 'domino',
  ruleset: 'classic-draw',
  hash: dealHash,
  async start({ matchId, secret, seeds }) {
    const dealTiles = await shuffle(matchId, secret, seeds)
    return { state: rules.deal(dealTiles), events: [], dealTiles }
  },
  apply: rules.apply,
  next: async (state) => ({ state, events: [] }),
  mustPass: (state) => rules.legal(state, state.turn)[0]?.type === 'pass',
  viewFor: rules.viewFor,
  publicEvent: (event, seat) => publicEvent(event, seat) as GameEvent,
  /** Все 28 костей на месте. */
  isSound(state) {
    try {
      const all = [...state.chain.map((p) => p.tile), ...state.hands[0], ...state.hands[1], ...state.boneyard]
      return all.length === 28 && FULL_SET.every((t) => all.includes(t)) && !state.result
    } catch {
      return false
    }
  },
  chooseBot: chooseBotMove,
  pips: totals,
  summary: (state) => ({ game: 'domino', hands: state?.hands ?? [[], []], pips: totals(state) }),
}
