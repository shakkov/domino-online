import type { RematchPause } from '@domino/contracts'
import { useEffect } from 'react'
import { create } from 'zustand'
import { api, queries, queryClient } from '../../lib/api.ts'
import { useSettings } from '../../lib/settings.ts'

/** Столько ждём объявление. Не пришло: игра идёт дальше без него. */
export const LOAD_MS = 3_000

/** Куда игрок идёт с экрана итога. */
export type Goal = 'lobby' | 'search' | 'bot' | 'rematch'
/** Спрашиваем согласие, спрашиваем сервер, открываем кадр, показываем. */
type Step = 'consent' | 'asking' | 'opening' | 'shown'
type Ad = { id: number; goal: Goal; step: Step }
/** go: можно идти дальше. taken: показ забрала другая вкладка. stopped: началась партия или игрок ушёл сам. */
type Outcome = 'go' | 'taken' | 'stopped'

export const useAds = create<{ ad: Ad | null; prepared: boolean }>()(() => ({ ad: null, prepared: false }))

/** Реклама в кадре положена сейчас: она включена и первые партии позади. */
const active = () => {
  const ads = queryClient.getQueryData(queries.me.queryKey)?.ads
  return ads?.frame && ads.free === 0 ? ads : null
}
const consent = () => useSettings.getState().adConsent

type Signal = 'chosen' | 'shown' | 'empty' | 'closed' | 'stopped' | 'timeout'
let wake: ((signal: Signal) => void) | null = null
/** Что случилось в окне согласия или в рекламном кадре. */
export const signal = (what: Signal) => wake?.(what)
const nextSignal = (ms?: number) =>
  new Promise<Signal>((resolve) => {
    const timer = ms === undefined ? undefined : setTimeout(() => signal('timeout'), ms)
    wake = (what) => {
      clearTimeout(timer)
      wake = null
      resolve(what)
    }
  })

/** Кадр загружаем заранее, пока игрок смотрит итог партии: тогда объявление открывается сразу. */
export function usePreparedAd() {
  useEffect(() => {
    if (active() && consent()) useAds.setState({ prepared: true })
    return () => useAds.setState({ prepared: false })
  }, [])
}

/** Второе нажатие подряд на «Закрыть» иначе попадёт в то, что оказалось под рекламой. */
function skipSecondClick() {
  const skip = (e: Event) => {
    e.preventDefault()
    e.stopPropagation()
  }
  document.addEventListener('click', skip, true)
  setTimeout(() => document.removeEventListener('click', skip, true), 500)
}

let runs = 0
/** Показывает рекламу, если она положена, и отвечает, когда можно идти дальше. Ошибок наружу не бывает. */
export async function showAd(matchId: string, goal: Goal): Promise<Outcome> {
  if (useAds.getState().ad) return 'stopped'
  if (!active()) return 'go'
  const id = ++runs
  const stopped = () => useAds.getState().ad?.id !== id
  const go = (step: Step) => useAds.setState({ ad: { id, goal, step } })
  const end = (outcome: Outcome) => {
    if (stopped()) return 'stopped'
    useAds.setState({ ad: null })
    return outcome
  }
  if (!consent()) {
    // В лобби спросит само лобби, а соперника перед реваншем вопросом не задерживаем.
    if (goal === 'lobby' || goal === 'rematch') return 'go'
    go('consent')
    await nextSignal()
    if (stopped() || !consent()) return end('go')
  }
  go('asking')
  const until = Date.now() + LOAD_MS
  // Запрос обрывается и тогда, когда игрок уходит со страницы. Такая страница паузу не переживёт
  // и не скажет за него, что он вернулся к реваншу.
  const answer = await api
    .nextAd(matchId, LOAD_MS)
    .catch(() => new Promise<null>((resolve) => setTimeout(() => resolve(null), 300)))
  if (stopped() || !answer) return end('go')
  if (!answer.show) return end('taken')
  go('opening')
  if ((await nextSignal(Math.max(0, until - Date.now()))) !== 'shown' || stopped()) return end('go')
  go('shown')
  await nextSignal()
  skipSecondClick()
  return end('go')
}

/** Началась партия, игрок вышел или ушёл с рекламы по ссылке: она сразу исчезает и никуда не ведёт. */
export function stopAds() {
  useAds.setState({ ad: null, prepared: false })
  signal('stopped')
}

let paused = ''
/** Реванш согласован: показываем рекламу и говорим серверу, что вернулись. */
export async function watchInPause(pause: RematchPause, ready: () => void) {
  // Рекламу ещё смотрят: скажем, когда закроют.
  if (pause.ready || useAds.getState().ad) return
  if (pause.again) return location.pathname === '/lobby' ? undefined : ready()
  if (paused === pause.matchId) return
  paused = pause.matchId
  // Рекламу смотрят в другой вкладке: готовность сообщит она или кнопка.
  if ((await showAd(pause.matchId, 'rematch')) === 'go') ready()
}
