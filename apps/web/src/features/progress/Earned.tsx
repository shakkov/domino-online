import { MAX_LEVEL, type NoRewardReason } from '@domino/contracts'
import { useQuery } from '@tanstack/react-query'
import { queries } from '../../lib/api.ts'
import { money } from '../../lib/format.ts'
import { Bar, Level } from '../../ui/ui.tsx'
import { useLive } from '../match/store.ts'

/** Сколько ждать начисления. Потом место под него убираем: доберёт сервер, но уже без нас. */
const WAIT = 3_000
const REASONS: Record<NoRewardReason, string> = {
  own_exit: 'За сдачу, выход и просроченное время его не дают',
  too_short: 'Партия закончилась слишком рано',
  same_opponent: 'Сегодня вы уже сыграли с этим соперником три партии',
  bot_limit: 'С ботом опыт дают за три партии в день',
}

/** Опыт на итоге партии. waited: сколько прошло после её конца. */
export function Earned({ matchId, waited }: { matchId: string; waited: number }) {
  const update = useLive((s) => (s.progress?.matchId === matchId ? s.progress : null))
  const { data, isFetching } = useQuery(queries.progress)

  // Полоса рисуется по свежим данным: после начисления их перечитывают.
  if (!update || isFetching) return waited < WAIT || update ? <div className="xp sk" /> : null
  const extra = [...update.quests.filter((q) => q.doneAt), ...update.sets, ...update.achievements]
  const xp = extra.reduce((sum, r) => sum + r.xp, update.xp)
  return (
    <section className="xp" aria-label="Опыт">
      <Level n={data?.level ?? update.levelAfter} size={40} />
      <div>
        {xp ? (
          <>
            <div className="row sp">
              <b>+{money(xp)} опыта</b>
              {data && (
                <span className="sm num mute">
                  {money(data.xp)} из {money(data.xpNext)}
                </span>
              )}
            </div>
            {data && <Bar value={data.xp} max={data.xpNext} label={untilNext(data)} />}
          </>
        ) : (
          <>
            <b>Опыт не начислен</b>
            {update.reason && <span className="sm mute">{REASONS[update.reason]}</span>}
          </>
        )}
      </div>
    </section>
  )
}

/** Подпись полосы опыта. После последнего уровня копится звезда. */
export const untilNext = ({ level }: { level: number }) =>
  level < MAX_LEVEL ? `Опыт до ${level + 1} уровня` : 'Опыт до следующей звезды'
