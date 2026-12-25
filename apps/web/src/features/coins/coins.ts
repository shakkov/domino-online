import type { CoinsInfo } from '@domino/contracts'
import { queries, queryClient } from '../../lib/api.ts'
import { money } from '../../lib/format.ts'
import { paidPack } from '../../lib/session.ts'
import { toast } from '../../lib/toast.ts'

/** Покупки, возвраты или долг изменились. */
export function coinsChanged() {
  for (const key of ['coins', 'entries', 'me']) void queryClient.invalidateQueries({ queryKey: [key] })
}

/** Монеты пришли. Если игрок ждёт их в окне, скажет оно. */
export function coinsCredited(coins: number) {
  const waiting = location.pathname === '/wallet' && new URLSearchParams(location.search).has('payment')
  if (!waiting) toast('coin', `+${money(coins)} монет`)
}

/** Покупка, ради которой игрок уходил на страницу оплаты. */
export const boughtNow = (info: CoinsInfo | undefined) => {
  const paid = paidPack.get()
  return paid ? info?.purchases.find((p) => p.checkoutId === paid.checkoutId) : undefined
}

export const packOf = (info: CoinsInfo | undefined, id: string | undefined) =>
  info?.packs.find((p) => p.id === id)

export const rereadCoins = () => void queryClient.invalidateQueries({ queryKey: queries.coins.queryKey })
