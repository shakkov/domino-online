import type { Game } from '@domino/contracts'
import type { Command, GameEvent, GameState, NardyCommand, NardyEvent, NardyState } from '@domino/engine'
import { domino } from './domino.ts'
import type { GameModule } from './module.ts'
import { nardy } from './nardy.ts'

export type AnyState = GameState | NardyState
export type AnyEvent = GameEvent | NardyEvent
export type AnyCommand = Command | NardyCommand
export type AnyModule = GameModule<AnyState, AnyCommand, AnyEvent, object>

/** Партия хранит свой модуль рядом с состоянием, поэтому чужое состояние в него не попадает. */
export const games = { domino, nardy } as unknown as Record<Game, AnyModule>
