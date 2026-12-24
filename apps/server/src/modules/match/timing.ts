import {
  PASS_DELAY_MS,
  REMATCH_MS,
  REMATCH_PAUSE_MS,
  RESERVE_MS,
  RETURN_MS,
  SEED_WINDOW_MS,
  START_DELAY_MS,
  TURN_MS,
} from '@domino/contracts'

/** Длительности партии. Тесты подставляют короткие, чтобы не ждать минутами. */
export type Timing = {
  startDelay: number
  seedWindow: number
  turn: number
  reserve: number
  returnBy: number
  pass: number
  rematch: number
  rematchPause: number
  bot: () => number
}

export const defaultTiming: Timing = {
  startDelay: START_DELAY_MS,
  seedWindow: SEED_WINDOW_MS,
  turn: TURN_MS,
  reserve: RESERVE_MS,
  returnBy: RETURN_MS,
  pass: PASS_DELAY_MS,
  rematch: REMATCH_MS,
  rematchPause: REMATCH_PAUSE_MS,
  bot: () => 900 + Math.random() * 900,
}
