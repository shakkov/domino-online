import type {
  Ack,
  ClientEvents,
  CommandData,
  CommandName,
  ErrorCode,
  MatchFinished,
  ServerEvents,
} from '@domino/contracts'
import { MAX_LEVEL } from '@domino/contracts'
import { createSeed } from '@domino/fair'
import { io, type Socket } from 'socket.io-client'
import { patchMe, queries, queryClient, refreshAccount } from '../../lib/api.ts'
import { nav } from '../../lib/nav.ts'
import { savedFair } from '../../lib/session.ts'
import { stopAds, watchInPause } from '../ads/ads.ts'
import { coinsChanged, coinsCredited } from '../coins/coins.ts'
import { refundAnswered } from '../coins/Refund.tsx'
import { plusChanged } from '../plus/plus.ts'
import { announce } from '../progress/rewards.ts'
import { live } from './store.ts'

let socket: Socket<ServerEvents, ClientEvents> | null = null

/** Одно подключение на вкладку. Все события сервера складываются в хранилище партии. */
export function connect() {
  if (socket) return
  const s: Socket<ServerEvents, ClientEvents> = io({
    transports: ['websocket'],
    reconnectionDelay: 500,
    reconnectionDelayMax: 3000,
  })
  socket = s
  const clockFrom = (serverNow: number) => live.set({ offset: serverNow - Date.now() })
  const goOffline = () => {
    if (live.get().offlineSince === null) live.set({ online: false, offlineSince: Date.now() })
  }

  s.on('connect', () => {
    live.set({ online: true, offlineSince: null })
    const id = live.activeId()
    if (id) setTimeout(() => void catchUp(id), 1500)
  })
  s.on('disconnect', (reason) => {
    goOffline()
    // Сервер закрыл сокет сам: сессия закончилась или он перезапускается.
    if (reason === 'io server disconnect') setTimeout(() => s.connect(), 1000)
  })
  s.on('connect_error', (error) => {
    goOffline()
    if (error.message === 'UNAUTHORIZED') {
      nav.sessionLost()
    } else if (!s.active) setTimeout(() => s.connect(), 3000)
  })

  s.on('queue:status', (status) => live.set({ queue: { ...status, receivedAt: Date.now() } }))
  s.on('match:found', (found) => {
    clockFrom(found.serverNow)
    const isNew = live.get().found?.matchId !== found.matchId
    if (isNew) {
      stopAds()
      live.set({
        found,
        queue: null,
        view: null,
        presence: null,
        finished: null,
        cancelled: null,
        rematch: null,
        pause: null,
        chat: [],
        unread: 0,
      })
      patchMe({ activeMatchId: found.matchId })
    } else live.set({ found })
    void sendSeed(found.matchId, found.dealHash, found.seedBy - found.serverNow)
    // После перезагрузки страницы в идущую партию возвращает сам игрок.
    if (isNew && found.serverNow < found.startsAt) nav.toMatch(found.matchId)
  })
  s.on('match:state', (view) => {
    clockFrom(view.clock.serverNow)
    const known = live.get().view
    if (known?.matchId === view.matchId && known.version > view.version) return
    live.set({ view })
  })
  s.on('match:presence', (presence) => {
    clockFrom(presence.serverNow)
    live.set({ presence })
  })
  s.on('match:finished', (finished) => {
    live.set({ finished, finishedAt: Date.now() })
    patchMe({ activeMatchId: null })
    refreshAccount()
  })
  s.on('match:cancelled', (cancelled) => {
    live.set({ cancelled })
    patchMe({ activeMatchId: null })
    refreshAccount()
    nav.toMatch(cancelled.matchId)
  })
  s.on('rematch:state', (rematch) => {
    clockFrom(rematch.serverNow)
    const { pause, found } = live.get()
    if (rematch.status !== 'closed' || pause?.matchId !== rematch.matchId) return live.set({ rematch })
    const own = rematch.reason === 'declined' && rematch.by === found?.you
    live.set({
      rematch,
      pause: own || rematch.reason === 'started' ? null : { ...pause, lost: rematch.reason },
    })
  })
  s.on('rematch:pause', (pause) => {
    clockFrom(pause.serverNow)
    // Лобби в соседней вкладке паузы не касается. Зашли заново сразу в лобби: это уход, его заметит PauseScreen.
    if (location.pathname === '/lobby' && !pause.again) return
    // Отказ ещё в пути или потерялся вместе со связью: повторяем, чтобы это не сошло за возвращение.
    if (pause.matchId === left) return leaveRematch(pause.matchId)
    live.set({ pause: { ...pause, lost: null } })
    void watchInPause(pause, () => void comeBack(pause.matchId))
  })
  s.on('chat:message', (message) => {
    const { chat, view, unread } = live.get()
    if (chat.some((m) => m.id === message.id)) return
    const mine = view?.you === message.seat
    live.set({ chat: [...chat, message], unread: mine ? unread : unread + 1 })
  })
  s.on('progress:updated', (progress) => {
    if (progress.matchId) live.set({ progress })
    patchMe({ level: Math.min(MAX_LEVEL, progress.levelAfter) })
    const items =
      progress.items.length || progress.plusItems.length || progress.seasonSteps.some((s) => 'item' in s)
    const keys = ['progress', 'achievements', 'entries', 'season', 'chests', ...(items ? ['shop'] : [])]
    for (const key of keys) void queryClient.invalidateQueries({ queryKey: [key] })
    announce(progress)
  })
  s.on('plus:updated', () => void plusChanged())
  s.on('coins:updated', () => coinsChanged())
  s.on('coins:refund', ({ purchaseId, approved }) => void refundAnswered(purchaseId, approved))
  s.on('coins:credited', ({ coins }) => coinsCredited(coins))
  s.on('wallet:balance', ({ balance }) => patchMe({ balance }))
  s.on('room:updated', (room) => {
    live.set({ room })
    if (queryClient.getQueryData(queries.me.queryKey)?.openRoom?.code === room.code)
      patchMe({ openRoom: null })
  })
}

export function disconnect() {
  socket?.removeAllListeners()
  socket?.disconnect()
  socket = null
  stopAds()
  live.reset()
}

export async function send<K extends CommandName>(name: K, data: CommandData<K>): Promise<ErrorCode | null> {
  const s = socket
  if (!s?.connected) return 'INTERNAL'
  const emit = s.timeout(8000).emitWithAck as unknown as (n: K, d: CommandData<K>) => Promise<Ack>
  try {
    const ack = await emit.call(s.timeout(8000), name, data)
    return ack.ok ? null : ack.code
  } catch {
    return 'INTERNAL'
  }
}

/** Игрок вернулся после рекламы. Сервер мог уже забыть о реванше: тогда говорим, что он не начался. */
export async function comeBack(matchId: string) {
  if ((await send('rematch:ready', { matchId })) !== 'REMATCH_UNAVAILABLE') return
  // Так же он отвечает, когда партия уже создаётся. Даём ей секунду.
  setTimeout(() => loseRematch(matchId), 1_000)
}
let left = ''
/** Игрок ушёл с паузы перед реваншем: соперник узнаёт сразу, ставка не списывается. */
export function leaveRematch(matchId: string) {
  left = matchId
  live.set({ pause: null })
  void send('rematch:decline', { matchId })
}
export function loseRematch(matchId: string) {
  const { pause } = live.get()
  if (pause?.matchId === matchId && !pause.lost) live.set({ pause: { ...pause, lost: 'own_late' } })
}

/** Отпечаток и своё число сохраняем до раздачи: без них полная проверка невозможна. */
async function sendSeed(matchId: string, hash: string, timeLeft: number) {
  const known = savedFair.get(matchId)
  if (timeLeft <= 0 || known?.accepted || (known && known.seed === null)) return
  const seed = known?.seed ?? createSeed()
  savedFair.set(matchId, { hash, seed, accepted: false })
  const error = await send('match:seed', { matchId, seed })
  if (error === null) savedFair.set(matchId, { hash, seed, accepted: true })
  else if (error !== 'INTERNAL') savedFair.set(matchId, { hash, seed: null, accepted: false })
}

/** Пока связи не было, партия могла закончиться: тогда снимка не придёт, итог берём из истории. */
async function catchUp(matchId: string) {
  if (live.activeId() !== matchId || !live.get().online) return
  const me = await queryClient.fetchQuery({ ...queries.me, staleTime: 0 }).catch(() => null)
  if (!me || me.activeMatchId === matchId) return
  const detail = await queryClient.fetchQuery(queries.match(matchId)).catch(() => null)
  if (!detail || live.activeId() !== matchId) return
  const { mode, stake, you, outcome, reason, delta, ratingBefore, ratingAfter } = detail
  const { rated, unratedReason } = detail
  const rating = { ratingBefore, ratingAfter, rated, unratedReason }
  const common = { matchId, mode, stake, you, outcome, reason, delta, ...rating }
  const finished: MatchFinished =
    detail.game === 'nardy'
      ? { ...common, game: 'nardy', off: detail.off, mars: detail.mars }
      : { ...common, game: 'domino', hands: detail.hands, pips: detail.pips }
  live.set({ finished, finishedAt: Date.now() })
  refreshAccount()
}
