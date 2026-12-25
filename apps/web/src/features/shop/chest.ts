import type { ChestOpened } from '@domino/contracts'
import { api, failureOf, patchMe, queries, queryClient } from '../../lib/api.ts'
import { reducedMotion } from '../../lib/format.ts'

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))
/** Крышка качается хотя бы столько. Кто просил меньше движения, видит приз сразу. */
const SHAKE = 600
const GIVE_UP = 10_000

/** Открывает сундук. Связь оборвалась: повторяем тот же запрос, сервер вернёт прежний приз. */
export async function openChest(id: string): Promise<ChestOpened['result']> {
  const until = Date.now() + GIVE_UP
  const shaken = wait(reducedMotion() ? 0 : SHAKE)
  for (;;) {
    try {
      const { result, balance } = await api.openChest(id, Math.max(1, until - Date.now()))
      await shaken
      patchMe({ balance })
      queryClient.setQueryData(
        queries.shop.queryKey,
        (shop) =>
          shop && {
            ...shop,
            items: shop.items.map((i) =>
              result.kind === 'skin' && i.kind === result.item.kind && i.id === result.item.id
                ? { ...i, owned: true }
                : i,
            ),
          },
      )
      for (const key of ['chests', 'shop', 'entries', 'progress', 'achievements'])
        void queryClient.invalidateQueries({ queryKey: [key] })
      // Сколько осталось, видно вместе с призом. Шансы следующего сундука уже другие, их даст сервер.
      queryClient.setQueryData(queries.chests.queryKey, (c) => c && { count: c.count - 1, next: null })
      return result
    } catch (e) {
      if (failureOf(e).code !== 'OFFLINE' || Date.now() + 1_000 > until) throw e
      await wait(1_000)
    }
  }
}
