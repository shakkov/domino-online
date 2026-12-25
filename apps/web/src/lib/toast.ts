import { create } from 'zustand'
import type { IconName } from '../ui/icons.tsx'

export type Notice = {
  icon: IconName | 'coin'
  text: string
  /** Взятая ступень достижения: значок вместо иконки, а нажатие ведёт в достижения. */
  award?: { tier: number; title: string }
}
type State = {
  notice: (Notice & { id: number; reward?: { shownAt: number } }) | null
  /** Награды показываем по одной и не поверх партии или окна нового уровня. */
  queue: Notice[]
  holds: number
}
export const useNotice = create<State>()(() => ({ notice: null, queue: [], holds: 0 }))

/** За меньшее время уведомление не успеть прочитать, мс. */
const READ = 2_000
let id = 0
const next = () =>
  useNotice.setState(({ notice, queue: [first, ...queue], holds }) =>
    notice || holds || !first
      ? {}
      : { notice: { ...first, id: ++id, reward: { shownAt: Date.now() } }, queue },
  )
/** Чуть позже: окно нового уровня открывается той же отрисовкой и успевает придержать уведомления. */
const soon = () => setTimeout(next)
export const toast = (icon: Notice['icon'], text: string) =>
  useNotice.setState(({ notice, queue }) => {
    const shown = { notice: { id: ++id, icon, text } }
    // Награду, которую не успели прочитать, покажем ещё раз после этого уведомления.
    if (!notice?.reward || Date.now() - notice.reward.shownAt > READ) return shown
    const { id: _, reward: __, ...unread } = notice
    return { ...shown, queue: [unread, ...queue] }
  })
export function clearToast() {
  useNotice.setState({ notice: null })
  next()
}
export function toastLater(notices: Notice[]) {
  useNotice.setState(({ queue }) => ({ queue: [...queue, ...notices] }))
  soon()
}
/** Придерживает награды, пока им не место на экране. Возвращает отмену. */
export function holdToasts() {
  useNotice.setState(({ holds }) => ({ holds: holds + 1 }))
  return () => {
    useNotice.setState(({ holds }) => ({ holds: holds - 1 }))
    soon()
  }
}
