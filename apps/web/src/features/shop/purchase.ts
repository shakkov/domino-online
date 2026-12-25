import type { Equipped, Goal, ItemKind, Shop, ShopItem } from '@domino/contracts'
import { useMutation } from '@tanstack/react-query'
import { api, failureOf, patchMe, queries, queryClient } from '../../lib/api.ts'
import { textOf } from '../../lib/errors.ts'
import { lowerFirst } from '../../lib/format.ts'
import { toast } from '../../lib/toast.ts'
import { fullName, SET_KINDS } from '../../ui/items.tsx'
import { patchProgress } from '../progress/relief.tsx'

const patchShop = (patch: (shop: Shop) => Shop) =>
  queryClient.setQueryData(queries.shop.queryKey, (shop) => shop && patch(shop))

export function worn(equipped: Equipped) {
  patchMe({ equipped })
  patchShop((shop) => ({ ...shop, equipped }))
}
export function rereadShop() {
  void queryClient.invalidateQueries({ queryKey: queries.shop.queryKey })
  void queryClient.invalidateQueries({ queryKey: queries.me.queryKey })
}

type Item = { kind: ItemKind; id: string }
export const sameItem = (a: Item | null | undefined, b: Item) => a?.kind === b.kind && a.id === b.id

/** Предметы комплекта: у всех один id. */
export const setItems = (items: ShopItem[], id: string) =>
  SET_KINDS.flatMap((kind) => items.find((i) => i.kind === kind && i.id === id) ?? [])
/** Рамка за полный комплект. У нефрита и янтаря её нет. */
export const setFrame = (items: ShopItem[], id: string) =>
  items.find((i) => i.kind === 'frame' && i.id === id && i.level === null)

function gotGoal(goal: Goal | null) {
  patchShop((shop) => ({ ...shop, goal }))
  patchProgress({ goal })
}

/**
 * Покупка. Ответ применяем здесь, а не в окне: его могли уже закрыть.
 * Возвращает true, если собран комплект и игрок получил рамку.
 */
export async function buyItem(kind: ItemKind, id: string, price: number) {
  const { equipped, balance } = await api.buyItem(kind, id, price)
  return bought(kind, id, { equipped, balance })
}
export function bought(kind: ItemKind, id: string, me: { equipped: Equipped; balance?: number }) {
  patchShop((shop) => ({
    ...shop,
    items: shop.items.map((i) => (sameItem(i, { kind, id }) ? { ...i, owned: true } : i)),
    equipped: me.equipped,
  }))
  patchMe(me)
  const shop = queryClient.getQueryData(queries.shop.queryKey)
  if (sameItem(shop?.goal, { kind, id })) gotGoal(null)
  void queryClient.invalidateQueries({ queryKey: ['entries'] })
  const items = shop?.items ?? []
  const whole = setFrame(items, id) !== undefined && setItems(items, id).every((i) => i.owned)
  if (whole) void queryClient.invalidateQueries({ queryKey: queries.shop.queryKey })
  return whole
}

/** Ставит свой предмет сразу, не дожидаясь ответа. Быстрые нажатия уходят по очереди, остаётся последнее. */
export const useEquip = () =>
  useMutation({
    scope: { id: 'equip' },
    mutationFn: ({ kind, id }: Item) => api.equip(kind, id),
    onError: (e) => {
      rereadShop()
      const { code } = failureOf(e)
      if (code !== 'ITEM_NOT_OWNED' && code !== 'NOT_FOUND') toast('alert', textOf(e))
    },
    onMutate: ({ kind, id }) => {
      const me = queryClient.getQueryData(queries.me.queryKey)
      if (me) worn({ ...me.equipped, [kind]: id })
    },
  })

/** Выбирает предмет, на который игрок копит. null: больше не копить. */
export const useGoal = () =>
  useMutation({
    scope: { id: 'goal' },
    mutationFn: (item: Item | null) => api.setGoal(item && { kind: item.kind, id: item.id }),
    onSuccess: ({ goal }) => {
      gotGoal(goal)
      if (goal) toast('flag', `Цель: ${lowerFirst(fullName(goal))}`)
    },
    onError: (e) => {
      // Предмет уже куплен в другой вкладке: новые данные скажут это сами.
      if (failureOf(e).code !== 'ITEM_NOT_FOR_SALE') toast('alert', textOf(e))
      rereadShop()
    },
  })
