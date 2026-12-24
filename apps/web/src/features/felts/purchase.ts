import type { Backgrounds } from '@domino/contracts'
import { useMutation } from '@tanstack/react-query'
import { api, failureOf, patchMe, queries, queryClient } from '../../lib/api.ts'
import { textOf } from '../../lib/errors.ts'
import { toast } from '../../lib/toast.ts'

const patchShop = (patch: (shop: Backgrounds) => Backgrounds) =>
  queryClient.setQueryData(queries.backgrounds.queryKey, (shop) => shop && patch(shop))

function putOnTable(id: string) {
  patchMe({ background: id })
  patchShop((shop) => ({ ...shop, selected: id }))
}
export function rereadShop() {
  void queryClient.invalidateQueries({ queryKey: queries.backgrounds.queryKey })
  void queryClient.invalidateQueries({ queryKey: queries.me.queryKey })
}

/** Покупка. Ответ применяем здесь, а не в окне: его могли уже закрыть. */
export async function buyFelt(id: string, price: number) {
  const { selected, balance } = await api.buyBackground(id, price)
  patchShop((shop) => ({
    items: shop.items.map((i) => (i.id === id ? { ...i, owned: true } : i)),
    selected,
  }))
  patchMe({ background: selected, balance })
  void queryClient.invalidateQueries({ queryKey: ['entries'] })
}

/** Ставит свой фон сразу, не дожидаясь ответа. Быстрые нажатия уходят по очереди, остаётся последнее. */
export const useFeltChoice = () =>
  useMutation({
    scope: { id: 'background' },
    mutationFn: api.selectBackground,
    onError: (e) => {
      rereadShop()
      const { code } = failureOf(e)
      if (code !== 'BACKGROUND_NOT_OWNED' && code !== 'NOT_FOUND') toast('alert', textOf(e))
    },
    onMutate: putOnTable,
  })
