import type { Progress, Quest } from '@domino/contracts'
import { useMutation, useQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { useEffect, useRef } from 'react'
import { api, patchMe, queries } from '../../lib/api.ts'
import { textOf } from '../../lib/errors.ts'
import { money, reducedMotion } from '../../lib/format.ts'
import { toast } from '../../lib/toast.ts'
import { Icon } from '../../ui/icons.tsx'
import { Bar, Button, Coin, Level } from '../../ui/ui.tsx'
import { untilNext } from './Earned.tsx'
import { TillMidnight, useNewDay } from './Midnight.tsx'
import { questOf } from './quests.ts'
import { patchProgress, rereadRewards } from './relief.tsx'
import { tellPast } from './rewards.ts'

/** Бонус дня и задания. Данные не пришли: блока нет, игра работает и без него. */
export function Today() {
  const { data, isPending } = useQuery(queries.progress)
  useNewDay()
  const past = data?.pastTiers ?? 0
  useEffect(() => tellPast(past), [past])
  const section = useRef<HTMLElement>(null)
  const loaded = data !== undefined
  // Сюда ведут кнопки «К бонусу и заданиям», а на телефоне блок ниже первого экрана.
  useEffect(() => {
    if (loaded && location.hash === '#today')
      section.current?.scrollIntoView({ block: 'center', behavior: reducedMotion() ? 'auto' : 'smooth' })
  }, [loaded])
  if (isPending) return <TodayWait />
  if (!data) return null
  return (
    <section className="day" id="today" aria-label="Сегодня" ref={section}>
      <Bonus {...data.bonus} />
      <Quests progress={data} />
    </section>
  )
}

export const useBonus = () =>
  useMutation({
    mutationFn: api.takeBonus,
    onSuccess: ({ granted, balance, bonus }) => {
      patchMe({ balance })
      patchProgress({ bonus })
      // Ноль: бонус уже забрали в другой вкладке.
      if (granted) toast('coin', `Бонус дня: +${money(granted)} монет`)
      rereadRewards()
    },
    onError: (e) => {
      toast('alert', textOf(e))
      rereadRewards()
    },
  })

/** Номер сегодняшнего шага: забранного или того, который можно забрать. */
export const todayStep = ({ available, step, amounts }: Progress['bonus']) =>
  available ? step : (step + amounts.length - 1) % amounts.length

function Bonus(bonus: Progress['bonus']) {
  const { available, amounts } = bonus
  const take = useBonus()
  const today = todayStep(bonus)
  const amount = money(amounts[today] ?? 0)
  return (
    <div className="bon1">
      <div className="row sp">
        <h2>Бонус дня</h2>
        <span className="sm num">
          {available ? 'До смены дня ' : 'Следующий через '}
          <TillMidnight />
        </span>
      </div>
      <ol className="bst">
        {amounts.map((coins, i) => {
          const got = i < today || (i === today && !available)
          const now = i === today && available
          return (
            <li
              // biome-ignore lint/suspicious/noArrayIndexKey: номер и есть шаг
              key={i}
              className={got ? 'got' : now ? 'now' : ''}
              aria-current={i === today ? 'step' : undefined}
              aria-label={`${money(coins)} монет${got ? ', получено' : ''}`}
            >
              <span>{got ? <Icon name="check" size={18} /> : coins}</span>
            </li>
          )
        })}
      </ol>
      {available ? (
        <Button className="full" busy={take.isPending} busyLabel="Забираем" onClick={() => take.mutate()}>
          Забрать {amount} монет
        </Button>
      ) : (
        <button type="button" className="b full" disabled>
          <Icon name="check" size={20} />
          Забрали {amount}
        </button>
      )}
    </div>
  )
}

/** Уровень и полоса опыта, ведёт к наградам. */
export const LevelLink = ({ progress, size }: { progress: Progress; size: number }) => (
  <Link to="/profile/levels" className="ll">
    <Level n={progress.level} size={size} />
    <span className="sm num">
      {money(progress.xp)} из {money(progress.xpNext)}
      {size > 32 && ' опыта'}
      <br />
      <Bar value={progress.xp} max={progress.xpNext} label={untilNext(progress)} />
    </span>
  </Link>
)

function Quests({ progress }: { progress: Progress }) {
  return (
    <div className="qs">
      <div className="row sp">
        <h2>
          <Link to="/quests">Задания на сегодня</Link>
        </h2>
        <LevelLink progress={progress} size={32} />
      </div>
      <ul>
        {progress.daily.items.map((q) => (
          <QuestRow key={q.slot} quest={q} />
        ))}
      </ul>
    </div>
  )
}

function QuestRow({ quest }: { quest: Quest }) {
  const { progress, target, coins, doneAt } = quest
  const { icon, text } = questOf(quest)
  return (
    <li className={doneAt ? 'ok' : ''}>
      <i>
        <Icon name={doneAt ? 'check' : icon} />
      </i>
      <span>
        <b>{text}</b>
        <Bar value={progress} max={target} label={text} />
      </span>
      <span className="num mute">{doneAt ? 'Готово' : `${money(progress)} из ${money(target)}`}</span>
      <span className="qc">
        <Coin size={18}>
          {doneAt && '+'}
          {money(coins)}
        </Coin>
      </span>
    </li>
  )
}

/** Место под блок, чтобы страница под ним не прыгала: похожее содержимое, только невидимое. */
export const TodayWait = () => (
  <div className="day wait" aria-hidden="true">
    <div className="bon1">
      <h2>Бонус дня</h2>
      <ol className="bst">
        {[0, 1, 2, 3, 4, 5, 6].map((i) => (
          <li key={i}>
            <span>0</span>
          </li>
        ))}
      </ol>
      <span className="b full">Забрать</span>
    </div>
    <div className="qs">
      <div className="row sp">
        <h2>Задания на сегодня</h2>
        <span className="ll" />
      </div>
      <ul>
        {[1, 2, 3].map((slot) => (
          <li key={slot}>
            <i />
            <span>
              <b>Сыграйте 2 партии</b>
              <Bar value={0} max={1} label="" />
            </span>
          </li>
        ))}
      </ul>
    </div>
  </div>
)
