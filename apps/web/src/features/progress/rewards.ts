import { levelCoins, type ProgressUpdate } from '@domino/contracts'
import { useEffect } from 'react'
import { coins, money, plural } from '../../lib/format.ts'
import { holdToasts, type Notice, toastLater } from '../../lib/toast.ts'
import { live } from '../match/store.ts'
import { tierWords } from './quests.ts'

const total = (rewards: { coins: number }[]) => rewards.reduce((sum, r) => sum + r.coins, 0)

function questNotice({ quests, sets }: ProgressUpdate): Notice[] {
  const done = quests.filter((q) => q.doneAt)
  if (!done.length) return []
  const what = sets.length
    ? sets.map((s) => (s.period === 'd' ? 'День закрыт' : 'Неделя закрыта')).join(', ')
    : plural(done.length, 'Задание выполнено', 'Задания выполнены', 'Задания выполнены')
  return [{ icon: 'coin', text: `${what}: +${money(total([...done, ...sets]))} монет` }]
}
function tierNotice({ achievements }: ProgressUpdate): Notice[] {
  const [first] = achievements
  if (!first) return []
  const award =
    achievements.length > 1
      ? {
          tier: Math.max(...achievements.map((a) => a.tier)),
          title: `Новых ступеней: ${achievements.length}`,
          text: `+${coins(total(achievements))}`,
        }
      : { tier: first.tier, title: tierWords(first)[0], text: tierWords(first)[1] }
  return [{ icon: 'star', text: award.text, award }]
}

/** Новые награды: задания и ступени уведомлением, уровень отдельным окном. */
export function announce(update: ProgressUpdate) {
  toastLater([...questNotice(update), ...tierNotice(update)])
  const { levelBefore: from, levelAfter: to, items } = update
  if (to <= from) return
  const before = live.get().levelUp
  live.set({
    levelUp: { from: before?.from ?? from, to, items: [...(before?.items ?? []), ...items] },
  })
}
/** Монеты за все уровни после from. */
export const coinsBetween = (from: number, to: number) =>
  Array.from({ length: to - from }, (_, i) => levelCoins(from + i + 1)).reduce((sum, n) => sum + n, 0)

/** Пока active, уведомления о наградах ждут. */
export const useHoldToasts = (active: boolean) =>
  useEffect(() => (active ? holdToasts() : undefined), [active])

const PAST = 'domino-past-tiers'
/** Партии, сыгранные до появления достижений, сервер пересчитал разом. Говорим об этом один раз. */
export function tellPast(tiers: number) {
  if (!tiers || localStorage.getItem(PAST)) return
  localStorage.setItem(PAST, '1')
  toastLater([
    {
      icon: 'star',
      text: 'За партии, которые вы уже сыграли',
      award: { tier: 1, title: `Новых ступеней: ${tiers}` },
    },
  ])
}
