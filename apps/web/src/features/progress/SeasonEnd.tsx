import { GAMES, type SeasonResult } from '@domino/contracts'
import { useQuery } from '@tanstack/react-query'
import { useNavigate } from '@tanstack/react-router'
import type { ReactNode } from 'react'
import { api, queries, queryClient } from '../../lib/api.ts'
import { coins, lowerFirst, money, plural } from '../../lib/format.ts'
import { LeagueBadge, leagueName, seasonName, themeOf } from '../../ui/season.tsx'
import { Dialog } from '../../ui/ui.tsx'
import { useLive } from '../match/store.ts'
import { GAME_NAME } from '../match/texts.ts'
import { useHoldToasts } from './rewards.ts'

/** Итог прошлого сезона при первом входе после его конца. Окно нового уровня показываем раньше, остальные вопросы (after) позже. */
export function SeasonEnd({ after }: { after: ReactNode }) {
  const { data, isPending } = useQuery(queries.seasonLast)
  const waits = useLive((s) => s.levelUp !== null)
  if (waits || isPending) return null
  return data ? <Summary {...data} /> : after
}

function Summary(result: SeasonResult) {
  const { id, number, step, coins: sum, items, leagues } = result
  const navigate = useNavigate()
  useHoldToasts(true)
  const close = () => {
    queryClient.setQueryData(queries.seasonLast.queryKey, null)
    // Не дошло: окно покажется ещё раз, это не страшно.
    api.seasonSeen().catch(() => {})
  }
  const mine = GAMES.flatMap((game) => {
    const at = leagues[game]
    return at ? [{ game, ...at }] : []
  })
  const got = [
    sum > 0 && coins(sum),
    items.length > 0 && `${items.length} ${plural(items.length, 'скин', 'скина', 'скинов')}`,
  ].filter(Boolean)
  return (
    <Dialog label="Итоги сезона" onClose={close}>
      <div className="mid col" style={{ gap: 14 }}>
        <p className="sm mute">Сезон {number} закончен</p>
        <h2>{themeOf(id) ? `Ваш «${seasonName(result)}»` : 'Ваш итог'}</h2>
        {mine.length > 0 && (
          <div className="row wrap" style={{ justifyContent: 'center', gap: 12 }}>
            {mine.map(({ game, league, place }) => (
              <span className="gift" key={game}>
                <LeagueBadge league={league} size={64} />
                <b>
                  {GAME_NAME[game]}: {lowerFirst(leagueName(league))}
                </b>
                <span className="sm mute">{money(place)}-е место</span>
              </span>
            ))}
          </div>
        )}
        <p className="num">
          {step > 0
            ? `Пройдено ${step} ${plural(step, 'шаг', 'шага', 'шагов')}, получено ${got.join(' и ')}.`
            : 'До первого шага дойти не успели. В новом сезоне получится.'}
        </p>
        <p className="mute sm">
          {mine.length > 0 && 'Значки лиг теперь в вашем кабинете. '}Рейтинг и уровень остались прежними.
        </p>
      </div>
      <button
        type="button"
        className="b big full"
        onClick={() => {
          close()
          void navigate({ to: '/season' })
        }}
      >
        К новому сезону
      </button>
      <button type="button" className="b out full" onClick={close}>
        Закрыть
      </button>
    </Dialog>
  )
}
