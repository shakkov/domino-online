import type { DominoFinished, Game, NardyFinished, Seat } from '@domino/contracts'

/** Из этого получаются раздача и все броски. До конца партии наружу и в журнал не попадает. */
export type FairInput = { matchId: string; secret: string; seeds: [string, string] }
export type BaseState = {
  turn: Seat
  result: null | { reason: 'out' | 'blocked'; winner: Seat | null }
}
export type BaseEvent = { type: string; seat: Seat }
type Step<S, E> = { state: S; events: E[] }
/** Поля итога, которые есть только у одной игры. */
export type OwnResult =
  Pick<DominoFinished, 'game' | 'hands' | 'pips'> | Pick<NardyFinished, 'game' | 'off' | 'mars'>

/** Всё, чем одна игра отличается от другой. match.ts ведёт часы, связь и расчёт и правил не знает. */
export interface GameModule<S extends BaseState, C, E extends BaseEvent, V> {
  game: Game
  ruleset: string
  /** Отпечаток секрета, который игроки получают до партии. */
  hash(matchId: string, secret: string): Promise<string>
  /** Раздача домино или розыгрыш первого хода в нардах. */
  start(input: FairInput): Promise<Step<S, E> & { dealTiles?: string[] }>
  /** Бросает IllegalMoveError, если ход не по правилам. */
  apply(state: S, seat: Seat, cmd: C): Step<S, E>
  /** Подготовка к ходу следующего игрока: в нардах бросок, в домино ничего. */
  next(state: S, input: FairInput): Promise<Step<S, E>>
  mustPass(state: S): boolean
  viewFor(state: S, seat: Seat): V
  publicEvent(event: E, seat: Seat): E
  /** Состояние из базы пригодно для игры. */
  isSound(state: S): boolean
  chooseBot(view: V): C | null
  /** Очки рук для match_players.pips. null: игра их не считает. */
  pips(state: S | null): [number, number] | null
  summary(state: S | null): OwnResult
}
