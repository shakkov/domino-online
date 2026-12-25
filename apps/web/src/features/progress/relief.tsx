import { type Progress, RELIEF_BELOW, RELIEF_TO } from '@domino/contracts'
import { useMutation, useQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { api, failureOf, patchMe, queries, queryClient } from '../../lib/api.ts'
import { textOf } from '../../lib/errors.ts'
import { money } from '../../lib/format.ts'
import { toast } from '../../lib/toast.ts'
import { Button, CoinIcon } from '../../ui/ui.tsx'
import { TillMidnight } from './Midnight.tsx'

export const patchProgress = (patch: Partial<Progress>) =>
  queryClient.setQueryData(queries.progress.queryKey, (p) => p && { ...p, ...patch })
export const rereadRewards = () => {
  for (const key of ['progress', 'me', 'entries']) void queryClient.invalidateQueries({ queryKey: [key] })
}

/** Помощь видна, когда монет не хватает даже на наименьшую ставку и её можно взять или уже взяли. */
export function useRelief() {
  const balance = useQuery(queries.me).data?.balance ?? 0
  const { data } = useQuery(queries.progress)
  if (!data || balance >= RELIEF_BELOW) return null
  return data.relief.available ? 'ready' : data.relief.takenToday ? 'taken' : null
}

export function ReliefButton({ className = '' }: { className?: string }) {
  const balance = useQuery(queries.me).data?.balance ?? 0
  const take = useMutation({
    mutationFn: api.takeRelief,
    onSuccess: ({ granted, balance }) => {
      patchMe({ balance })
      patchProgress({ relief: { available: false, takenToday: true } })
      if (granted) toast('coin', `Помощь: +${money(granted)} монет`)
      rereadRewards()
    },
    onError: (e) => {
      // Помощь уже взяли в другой вкладке или началась партия: новые данные скажут это сами.
      if (failureOf(e).code !== 'RELIEF_UNAVAILABLE') toast('alert', textOf(e))
      rereadRewards()
    },
  })
  return (
    <Button className={className} busy={take.isPending} busyLabel="Получаем" onClick={() => take.mutate()}>
      Получить помощь: {money(RELIEF_TO - balance)}
    </Button>
  )
}

/** Блок в лобби и кошельке. */
export function Relief() {
  const state = useRelief()
  if (!state) return null
  const ready = state === 'ready'
  return (
    <section className="help" aria-label="Помощь">
      <CoinIcon size={44} />
      <div>
        <b>{ready ? 'Монеты кончились?' : 'Помощь на сегодня получена'}</b>
        <span>
          {ready ? (
            `Раз в день, когда на счёте меньше ${RELIEF_BELOW}, доводим баланс до ${RELIEF_TO}.`
          ) : (
            <>
              Следующую можно взять через <TillMidnight />. Пока заработайте бонусом, заданиями или сыграйте с
              ботом.
            </>
          )}
        </span>
      </div>
      {ready && <ReliefButton />}
    </section>
  )
}

/** Кнопка там, где не хватает монет: помощь, если её можно взять, иначе туда, где монеты дают. */
export const EarnButton = ({ className = 'big full' }: { className?: string }) =>
  useRelief() === 'ready' ? (
    <ReliefButton className={className} />
  ) : (
    <Link className={`b ${className}`} to="/lobby" hash="today">
      К бонусу и заданиям
    </Link>
  )
