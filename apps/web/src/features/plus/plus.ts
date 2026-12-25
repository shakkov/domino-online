import type { Me } from '@domino/contracts'
import { useMutation } from '@tanstack/react-query'
import { useNavigate } from '@tanstack/react-router'
import { useEffect } from 'react'
import { api, failureOf, queries, queryClient } from '../../lib/api.ts'
import { textOf } from '../../lib/errors.ts'
import { toast } from '../../lib/toast.ts'

/** Виден ли значок у моего ника. */
export const badged = (me: Me) => me.plus.active && me.plus.badge

/** Цена в сотых долях валюты: «24,99 $». */
export const price = (amount: number, currency: string) =>
  new Intl.NumberFormat('ru', { style: 'currency', currency }).format(amount / 100)

/** Доступ, срок или предметы изменились. Об оплате, которую игрок не ждёт на странице подписки, говорим уведомлением. */
export async function plusChanged() {
  const before = queryClient.getQueryData(queries.me.queryKey)?.plus.active
  for (const key of ['plus', 'season', 'shop', 'looks', 'analysis'])
    void queryClient.invalidateQueries({ queryKey: [key] })
  const me = await queryClient.fetchQuery({ ...queries.me, staleTime: 0 }).catch(() => null)
  if (before === false && me?.plus.active && location.pathname !== '/plus')
    toast('check', 'Дубль+ включён, рекламы больше нет')
}

/** Заказывает разбор и открывает его страницу. Она же расскажет, если разборы или подписка закончились. */
export function useAnalysis(id: string) {
  const navigate = useNavigate()
  const open = () => void navigate({ to: '/profile/history/$id/analysis', params: { id } })
  return useMutation({
    mutationFn: () => api.orderAnalysis(id),
    onSuccess: (state) => {
      queryClient.setQueryData(queries.analysis(id).queryKey, state)
      void queryClient.invalidateQueries({ queryKey: queries.plus.queryKey })
      open()
    },
    onError: (e) => {
      const { code } = failureOf(e)
      if (code !== 'ANALYSIS_LIMIT' && code !== 'PLUS_REQUIRED') return toast('alert', textOf(e))
      void queryClient.invalidateQueries({ queryKey: queries.me.queryKey })
      void queryClient.invalidateQueries({ queryKey: queries.analysis(id).queryKey })
      open()
    },
  })
}

/** Уводит на страницу платёжного сервиса. */
export function useOutside<T>(ask: (input: T) => Promise<{ url: string }>) {
  const leave = useMutation({
    mutationFn: ask,
    onSuccess: ({ url }) => location.assign(url),
    onError: () => {
      void queryClient.invalidateQueries({ queryKey: queries.coins.queryKey })
      void queryClient.invalidateQueries({ queryKey: queries.plus.queryKey })
      void queryClient.invalidateQueries({ queryKey: queries.me.queryKey })
    },
  })
  const { reset } = leave
  // По «Назад» браузер возвращает страницу такой, какой её оставили: с крутящейся кнопкой.
  useEffect(() => {
    const back = (e: PageTransitionEvent) => e.persisted && reset()
    window.addEventListener('pageshow', back)
    return () => window.removeEventListener('pageshow', back)
  }, [reset])
  return { ...leave, busy: leave.isPending || leave.isSuccess }
}
