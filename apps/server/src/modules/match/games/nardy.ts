import {
  type Dice,
  type NardyCommand,
  type NardyEvent,
  type NardyState,
  type NardyTable,
  nextSteps,
  longNardy as rules,
} from '@domino/engine'
import { nardyHash, nardyRoll } from '@domino/fair'
import { chooseNardyMove } from '../../bot/nardy.ts'
import type { FairInput, GameModule } from './module.ts'

const rollOf = ({ matchId, secret, seeds }: FairInput, n: number) => nardyRoll(matchId, secret, seeds, n)

export const nardy: GameModule<NardyState, NardyCommand, NardyEvent, NardyTable> = {
  game: 'nardy',
  ruleset: 'long-nardy',
  hash: nardyHash,
  async start(input) {
    const opening: Dice[] = []
    let dice: Dice
    do {
      dice = await rollOf(input, opening.length)
      opening.push(dice)
    } while (dice[0] === dice[1])
    return rules.start(opening, await rollOf(input, opening.length))
  },
  apply: rules.apply,
  next: async (state, input) => rules.roll(state, await rollOf(input, state.rollNo + 1)),
  mustPass: (state) => !state.result && nextSteps(state, []).length === 0,
  viewFor: rules.viewFor,
  publicEvent: (event) => event,
  isSound: rules.isSound,
  chooseBot: chooseNardyMove,
  pips: () => null,
  summary: (state) => ({ game: 'nardy', off: state?.off ?? [0, 0], mars: state?.result?.mars ?? false }),
}
