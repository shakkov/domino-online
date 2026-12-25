import type { Achievements, Period, Quest, QuestSet, Series } from '@domino/contracts'
import { useMutation, useQuery } from '@tanstack/react-query'
import { type ReactNode, useEffect, useState } from 'react'
import { Till, useNewDay } from '../features/progress/Midnight.tsx'
import { hiddenName, questOf, seriesOf } from '../features/progress/quests.ts'
import { patchProgress, rereadRewards } from '../features/progress/relief.tsx'
import { LevelLink } from '../features/progress/Today.tsx'
import { api, failureOf, queries } from '../lib/api.ts'
import { textOf } from '../lib/errors.ts'
import { longDate, money } from '../lib/format.ts'
import { achievements, PROGRESS } from '../lib/samples.ts'
import { nearSeen, questsSeen } from '../lib/session.ts'
import { toast } from '../lib/toast.ts'
import { Ghost, useSample } from '../ui/Ghost.tsx'
import { Icon } from '../ui/icons.tsx'
import { Shell } from '../ui/Shell.tsx'
import { ChestArt } from '../ui/season.tsx'
import { Bar, Button, Coin, Dialog, Filter, LoadError, Medal, Steps, SubTabs } from '../ui/ui.tsx'
import { MoreButton } from './wallet.tsx'

const TABS = [
  { to: '/quests', label: 'Сегодня' },
  { to: '/quests/week', label: 'Неделя' },
  { to: '/quests/achievements', label: 'Достижения' },
] as const

function Page({ at, children }: { at: (typeof TABS)[number]['to']; children: ReactNode }) {
  const { data: progress, isPending } = useQuery(queries.progress)
  useNewDay()
  return (
    <Shell section="lobby">
      <main className="main">
        <div className="row sp wrap">
          <h1>Задания</h1>
          {(progress || isPending) && (
            <Ghost when={!progress}>
              <LevelLink progress={progress ?? { ...PROGRESS, ...questsSeen.get() }} size={40} />
            </Ghost>
          )}
        </div>
        <SubTabs label="Разделы заданий" at={at} tabs={TABS} />
        {children}
      </main>
    </Shell>
  )
}

// ---- задания дня и недели

const WORDS = {
  d: {
    all: 'Закройте все три за день',
    closed: 'День закрыт',
    fresh: 'Новые через ',
    free: 'Одно невыполненное задание можно бесплатно заменить раз в день.',
    used: 'Замена на сегодня использована.',
    next: 'завтра',
  },
  w: {
    all: 'Закройте все пять за неделю',
    closed: 'Неделя закрыта',
    fresh: 'Новые в понедельник, через ',
    free: 'Одно невыполненное задание можно бесплатно заменить раз в неделю.',
    used: 'Замена на эту неделю использована.',
    next: 'на следующей неделе',
  },
}

export function Quests({ period }: { period: Period }) {
  const progress = useQuery(queries.progress)
  const set = progress.data?.[period === 'd' ? 'daily' : 'weekly']
  return (
    <Page at={period === 'd' ? '/quests' : '/quests/week'}>
      {set ? (
        <SetView key={period} set={set} period={period} />
      ) : progress.isError ? (
        <LoadError text={textOf(progress.error)} onRetry={() => progress.refetch()} />
      ) : (
        <Ghost>
          <SetView
            set={{ ...PROGRESS, ...questsSeen.get() }[period === 'd' ? 'daily' : 'weekly']}
            period={period}
          />
        </Ghost>
      )}
    </Page>
  )
}

function SetView({
  set: { items, allReward, canReplace, resetsAt },
  period,
}: {
  set: QuestSet
  period: Period
}) {
  const words = WORDS[period]
  const done = items.filter((q) => q.doneAt).length
  const closed = done === items.length
  const [asked, setAsked] = useState<Quest | null>(null)
  const swap = useMutation({
    mutationFn: ({ slot }: Quest) => api.replaceQuest(period, slot),
    onSuccess: (next) => {
      patchProgress(period === 'd' ? { daily: next } : { weekly: next })
      toast('swap', 'Задание заменено')
    },
    onError: (e) => {
      // Замену уже потратили в другой вкладке или задание выполнено: новые данные скажут это сами.
      if (failureOf(e).code !== 'QUEST_REPLACE_UNAVAILABLE') toast('alert', textOf(e))
      rereadRewards()
    },
    onSettled: () => setAsked(null),
  })
  return (
    <>
      <div className="row sp wrap">
        <p className="mute">Награды приходят сами, забирать не нужно.</p>
        <p className="num">
          {words.fresh}
          <Till at={resetsAt} />
        </p>
      </div>
      <div className={`qall ${closed ? 'ok' : ''}`}>
        <ChestArt size={76} open={closed} />
        <div>
          <b>{closed ? words.closed : words.all}</b>
          <Steps value={done} max={items.length} label="Готово" />
        </div>
        <Reward {...allReward} done={closed} size={24} />
      </div>
      <ul className="ql">
        {items.map((quest) => (
          <QuestCard
            key={quest.slot}
            quest={quest}
            canReplace={canReplace}
            busy={swap.isPending && swap.variables.slot === quest.slot}
            // Прогресс пропадёт, поэтому спрашиваем. Нетронутое задание меняем сразу.
            onReplace={() => (quest.progress ? setAsked(quest) : swap.mutate(quest))}
          />
        ))}
      </ul>
      {!closed && <p className="mute sm">{canReplace ? words.free : words.used}</p>}
      {asked && (
        <Dialog label="Заменить задание" onClose={swap.isPending ? undefined : () => setAsked(null)}>
          <div className="col" style={{ gap: 8 }}>
            <h2>Заменить задание?</h2>
            <p>
              «{questOf(asked).text}», готово {money(asked.progress)} из {money(asked.target)}.
            </p>
            <p className="mute">
              Появится другое такой же трудности. Этот прогресс пропадёт, а вторая замена будет {words.next}.
            </p>
          </div>
          <div className="acts">
            <button type="button" className="b out" disabled={swap.isPending} onClick={() => setAsked(null)}>
              Оставить
            </button>
            <Button busy={swap.isPending} busyLabel="Меняем" onClick={() => swap.mutate(asked)}>
              Заменить
            </Button>
          </div>
        </Dialog>
      )}
    </>
  )
}

const Reward = ({ coins, xp, done, size }: { coins: number; xp: number; done: boolean; size: number }) => (
  <span className="qr">
    <Coin size={size}>
      {done && '+'}
      {money(coins)}
    </Coin>
    <span className="sm num">
      {done && '+'}
      {money(xp)} опыта
    </span>
  </span>
)

function QuestCard(props: { quest: Quest; canReplace: boolean; busy: boolean; onReplace: () => void }) {
  const { quest, canReplace, busy, onReplace } = props
  const { progress, target, doneAt } = quest
  const { icon, text } = questOf(quest)
  return (
    <li className={doneAt ? 'ok' : ''}>
      <i>
        <Icon name={doneAt ? 'check' : icon} size={24} />
      </i>
      <div className="qm">
        <b>{text}</b>
        <Bar value={progress} max={target} label={text} />
        <span className="num sm">{doneAt ? 'Готово' : `${money(progress)} из ${money(target)}`}</span>
      </div>
      <Reward coins={quest.coins} xp={quest.xp} done={doneAt !== null} size={20} />
      {canReplace && !doneAt ? (
        <Button
          className="sec qx"
          busy={busy}
          busyLabel="Меняем"
          aria-label={`Заменить задание «${text}»`}
          onClick={onReplace}
        >
          <Icon name="swap" size={18} />
          Заменить
        </Button>
      ) : (
        <span className="qx" />
      )}
    </li>
  )
}

// ---- достижения

export function AchievementList() {
  const { data, isError, error, refetch } = useQuery(queries.achievements)
  return (
    <Page at="/quests/achievements">
      {data ? (
        <All {...data} />
      ) : isError ? (
        <LoadError text={textOf(error)} onRetry={() => refetch()} />
      ) : (
        <Ghost>
          <All {...achievements(nearSeen.get() ?? 0)} />
        </Ghost>
      )}
    </Page>
  )
}

const share = ({ progress, next }: Series) => (next ? progress / next : 0)

/** Групп на первом экране. Остальные по кнопке: весь список на телефоне длиной в девять экранов. */
const FIRST_GROUPS = 2

function All({ series, hidden }: Achievements) {
  const [group, setGroup] = useState('all')
  const [open, setOpen] = useState<string | null>(null)
  const [more, setMore] = useState(false)
  const groups = [...new Set(series.map((s) => s.group))]
  const visible = group !== 'all' ? [group] : more ? groups : groups.slice(0, FIRST_GROUPS)
  const taken = series.reduce((sum, s) => sum + s.tier, 0)
  const total = series.reduce((sum, s) => sum + s.tiers.length, 0)
  const sample = useSample()
  const near = series
    .filter((s) => s.next !== null && s.progress > 0)
    .sort((a, b) => share(b) - share(a))
    .slice(0, 3)
  const nearCount = near.length
  useEffect(() => {
    if (!sample) nearSeen.set(nearCount)
  }, [sample, nearCount])
  const shown = series.find((s) => s.id === open)
  return (
    <>
      <section className="ahd">
        <div>
          <b className="d num">{money(taken)}</b>
          <span>ступеней из {money(total)} взято</span>
        </div>
        {near.length > 0 && (
          <div className="ner">
            <b>Почти готово</b>
            {near.map((s) => (
              <span key={s.id}>
                <Medal tier={s.tier + 1} size={32} />
                <span>{seriesOf(s.id).name}</span>
                <span className="num">
                  {money(s.progress)} из {money(s.next ?? 0)}
                </span>
              </span>
            ))}
          </div>
        )}
      </section>
      <Filter
        label="Группа"
        value={group}
        onChange={setGroup}
        options={[['all', 'Все'], ...groups.map((g): [string, string] => [g, g])]}
      />
      {visible.map((g) => (
        <section key={g} className="col" style={{ gap: 14 }}>
          <h2>{g}</h2>
          <ul className="acl">
            {series
              .filter((s) => s.group === g)
              .map((s) => (
                <li key={s.id}>
                  <SeriesCard series={s} onOpen={() => setOpen(s.id)} />
                </li>
              ))}
          </ul>
        </section>
      ))}
      {group === 'all' &&
        (more ? <Hidden {...hidden} /> : <MoreButton busy={false} onClick={() => setMore(true)} />)}
      {shown && <SeriesDialog series={shown} onClose={() => setOpen(null)} />}
    </>
  )
}

function SeriesCard({ series, onOpen }: { series: Series; onOpen: () => void }) {
  const { tier, tiers, progress, next } = series
  const { name, condition } = seriesOf(series.id)
  return (
    <button type="button" className="ac" onClick={onOpen}>
      <Medal tier={tier} />
      <span className="qm">
        <b>{name}</b>
        <span className="sm">{condition}</span>
        <Bar value={next ? progress : 1} max={next ?? 1} label={name} />
        <span className="num sm">
          {next ? `${money(progress)} из ${money(next)}` : `Все ступени взяты, уже ${money(progress)}`}
        </span>
      </span>
      <span className="sm num stn">
        {tier} из {tiers.length}
      </span>
    </button>
  )
}

function Hidden({ found, total }: Achievements['hidden']) {
  return (
    <section className="col" style={{ gap: 14 }}>
      <h2>Скрытые</h2>
      <ul className="acl">
        {found.map(({ id, doneAt }) => (
          <li key={id}>
            <div className="hid">
              <Medal tier={1} />
              <div className="qm">
                <b>{hiddenName(id)}</b>
                <span className="sm">Открыто {longDate(doneAt)}</span>
              </div>
            </div>
          </li>
        ))}
        {Array.from({ length: Math.max(0, total - found.length) }, (_, i) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: закрытые карточки одинаковые
          <li key={i}>
            <div className="hid">
              <Medal tier={0} />
              <div className="qm">
                <b>???</b>
                <span className="sm">Откроется, когда вы его выполните</span>
              </div>
            </div>
          </li>
        ))}
      </ul>
    </section>
  )
}

function SeriesDialog({ series, onClose }: { series: Series; onClose: () => void }) {
  const { tier, tiers, progress } = series
  const { name, condition } = seriesOf(series.id)
  return (
    <Dialog label="Ступени достижения" onClose={onClose}>
      <div className="row" style={{ gap: 16 }}>
        <Medal tier={tier} size={72} />
        <div>
          <h2>{name}</h2>
          <p className="mute">
            {condition}. Сейчас {money(progress)}.
          </p>
        </div>
      </div>
      <ol className="stl">
        {tiers.map(({ target, coins, xp }, i) => (
          <li key={target} className={i < tier ? 'got' : i === tier ? 'now' : ''}>
            <Medal tier={i + 1} size={36} />
            <b className="num">{money(target)}</b>
            <span>
              <Coin size={18}>{money(coins)}</Coin> <small className="mute num">{money(xp)} опыта</small>
            </span>
            <span className="num sm">
              {i < tier ? (
                <Icon name="check" size={20} label="Взята" />
              ) : (
                i === tier && `ещё ${money(Math.max(0, target - progress))}`
              )}
            </span>
          </li>
        ))}
      </ol>
      <button type="button" className="b sec full" onClick={onClose}>
        Закрыть
      </button>
    </Dialog>
  )
}
