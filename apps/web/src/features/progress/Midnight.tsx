import { useQuery } from '@tanstack/react-query'
import { useEffect } from 'react'
import { queries, queryClient } from '../../lib/api.ts'
import { plural } from '../../lib/format.ts'
import { useNow } from '../../lib/hooks.ts'
import { useLive } from '../match/store.ts'

const MINUTE = 60_000
const DAY = 24 * 60 * MINUTE
/** Часы компьютера могут спешить: чаще этого за новым днём не ходим. */
const RETRY = 30_000

/** Сколько осталось до времени сервера: «8:42», а если больше суток, то «3 дня». */
export function Till({ at }: { at: string }) {
  const offset = useLive((s) => s.offset)
  const now = useNow(true, 5_000) + offset
  const left = Math.max(0, Date.parse(at) - now)
  if (left > DAY) {
    const days = Math.floor(left / DAY)
    return `${days}\u00a0${plural(days, 'день', 'дня', 'дней')}`
  }
  const minutes = Math.ceil(left / MINUTE)
  return `${Math.floor(minutes / 60)}:${String(minutes % 60).padStart(2, '0')}`
}
/** Сколько осталось до нового дня. */
export function TillMidnight() {
  const { data } = useQuery(queries.progress)
  return data ? <Till at={data.daily.resetsAt} /> : null
}

/** День сменился при открытой странице: бонус, задания и помощь уже новые. */
export function useNewDay() {
  const { data, dataUpdatedAt } = useQuery(queries.progress)
  const offset = useLive((s) => s.offset)
  const resetsAt = data?.daily.resetsAt
  useEffect(() => {
    if (!resetsAt) return
    const at = Math.max(Date.parse(resetsAt) - offset + 1_000, dataUpdatedAt + RETRY)
    const timer = setTimeout(
      () => void queryClient.invalidateQueries({ queryKey: queries.progress.queryKey }),
      at - Date.now(),
    )
    return () => clearTimeout(timer)
  }, [resetsAt, dataUpdatedAt, offset])
}
