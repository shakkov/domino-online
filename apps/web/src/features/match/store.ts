import type {
  ChatMessage,
  MatchFinished,
  MatchFound,
  PlayerView,
  Presence,
  ProgressUpdate,
  QueueStatus,
  RematchCloseReason,
  RematchPause,
  RematchState,
  ServerEvents,
} from '@domino/contracts'
import { create } from 'zustand'

export type RoomUpdate = Parameters<ServerEvents['room:updated']>[0]
type Live = {
  /** null, пока соединения ещё не было. */
  online: boolean | null
  offlineSince: number | null
  /** Насколько часы сервера впереди часов браузера. */
  offset: number
  queue: (QueueStatus & { receivedAt: number }) | null
  found: MatchFound | null
  view: PlayerView | null
  presence: Presence | null
  finished: MatchFinished | null
  finishedAt: number
  /** Что дала последняя партия. */
  progress: ProgressUpdate | null
  /** Новые уровни, о которых игроку ещё не сказали. */
  levelUp: { from: number; to: number; items: ProgressUpdate['items'] } | null
  cancelled: { matchId: string; refund: number } | null
  rematch: RematchState | null
  /** Пауза перед реваншем. lost: почему он не начался. */
  pause: (RematchPause & { lost: RematchCloseReason | null }) | null
  chat: ChatMessage[]
  unread: number
  room: RoomUpdate | null
}

const empty: Live = {
  online: null,
  offlineSince: null,
  offset: 0,
  queue: null,
  found: null,
  view: null,
  presence: null,
  finished: null,
  finishedAt: 0,
  progress: null,
  levelUp: null,
  cancelled: null,
  rematch: null,
  pause: null,
  chat: [],
  unread: 0,
  room: null,
}

export const useLive = create<Live>()(() => empty)
export const live = {
  get: useLive.getState,
  set: useLive.setState,
  reset: () => useLive.setState(empty),
  /** Партия, которая ещё идёт. */
  activeId: () => {
    const s = useLive.getState()
    const id = s.found?.matchId
    return id && s.finished?.matchId !== id && s.cancelled?.matchId !== id ? id : null
  },
}
export const serverTime = (offset: number, now: number) => now + offset
