import {
  LEADERS,
  LEAGUE_GAMES,
  LEAGUES,
  type Leader,
  type Leaderboard,
  SEASON_STEP_XP,
  type Season as SeasonData,
  type SeasonStep,
} from '@domino/contracts'
import { useQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { Fragment, useState } from 'react'
import { daysLeft } from '../features/progress/SeasonStrip.tsx'
import { queries } from '../lib/api.ts'
import { textOf } from '../lib/errors.ts'
import { days, money, plural } from '../lib/format.ts'
import { leaderboard, SEASON } from '../lib/samples.ts'
import { gamesSeen } from '../lib/session.ts'
import { useSettings } from '../lib/settings.ts'
import { GameSwitch } from '../ui/GameSwitch.tsx'
import { Ghost } from '../ui/Ghost.tsx'
import { Icon } from '../ui/icons.tsx'
import { ItemPicture, KIND } from '../ui/items.tsx'
import { Shell } from '../ui/Shell.tsx'
import { LeagueBadge, leagueName, leagueRange, seasonName } from '../ui/season.tsx'
import { Bar, Coin, FramedAvatar, Level, LoadError, PlusMark, SubTabs } from '../ui/ui.tsx'
import { MoreButton } from './wallet.tsx'

const TABS = [
  { to: '/season', label: 'Сезон' },
  { to: '/leaders', label: 'Таблица' },
] as const
const Tabs = ({ at }: { at: (typeof TABS)[number]['to'] }) => (
  <SubTabs label="Сезон и таблица" at={at} tabs={TABS} />
)

export function Season() {
  const { data, isError, error, refetch } = useQuery(queries.season)
  return (
    <Shell section="lobby">
      <main className="main">
        <Tabs at="/season" />
        {data ? (
          <Track season={data} />
        ) : isError ? (
          <LoadError text={textOf(error)} onRetry={() => refetch()} />
        ) : (
          <Ghost>
            <Track season={SEASON} />
          </Ghost>
        )}
      </main>
    </Shell>
  )
}

function Track({ season }: { season: SeasonData }) {
  const { id, number, points, step, steps, plusSteps, endsAt } = season
  const name = seasonName({ id, number })
  const items = steps.flatMap((s) => ('item' in s ? [s.item] : []))
  const all = step === steps.length
  const left = daysLeft(endsAt)
  return (
    <>
      <section className="shd">
        <div className="col" style={{ gap: 8 }}>
          {name !== `Сезон ${number}` && <p className="sm">Сезон {number}</p>}
          <h1>{name}</h1>
          <p>До конца {days(left)}</p>
        </div>
        <div className="sit" aria-hidden="true">
          {items.map((item) => (
            <ItemPicture key={item.id} {...item} scale={1.1} />
          ))}
        </div>
        <div className="spr">
          <div className="row sp">
            <b>
              Шаг {step} из {steps.length}
            </b>
            <span className="num sm">
              {all
                ? 'Все награды получены'
                : `${money(points - step * SEASON_STEP_XP)} из ${money(SEASON_STEP_XP)} очков`}
            </span>
          </div>
          <Bar
            value={all ? SEASON_STEP_XP : points - step * SEASON_STEP_XP}
            max={SEASON_STEP_XP}
            label="Очки до следующего шага"
          />
        </div>
      </section>
      <section className="col">
        <div className="col" style={{ gap: 4 }}>
          <h2>Награды сезона</h2>
          <p className="mute">
            Очки сезона равны опыту: играйте и выполняйте задания. Награды приходят сами.
          </p>
        </div>
        {[0, 10, 20].map((from) => (
          <ol key={from} className="trk" aria-label={`Шаги ${from + 1}–${from + 10}`}>
            {steps.slice(from, from + 10).map((s) => (
              <StepCell key={s.n} step={s} at={step} />
            ))}
          </ol>
        ))}
        {plusSteps.length > 0 && <PlusTrack steps={plusSteps} />}
        <p className="mute">Уровень, рейтинг и всё полученное остаются у вас и после конца сезона.</p>
      </section>
    </>
  )
}

/** Вторая дорожка на тех же шагах. Полученное остаётся и после конца подписки. */
function PlusTrack({ steps }: { steps: SeasonData['plusSteps'] }) {
  const open = useQuery(queries.me).data?.plus.active ?? false
  return (
    <section className={`ptr ${open ? 'on' : ''}`}>
      <div className="row sp wrap">
        <h2>
          <PlusMark size={28} plain /> Вторая дорожка
        </h2>
        {open ? (
          <span className="tag w">Открыта</span>
        ) : (
          <Link className="b" to="/plus">
            Открыть с «Дубль+»
          </Link>
        )}
      </div>
      <p>
        {open
          ? 'Награды приходят сами на тех же шагах.'
          : `Ещё ${steps.length} ${plural(steps.length, 'скин', 'скина', 'скинов')} на тех же шагах. Если подписаться позже, пройденные шаги тоже откроются.`}
      </p>
      <ol>
        {steps.map(({ n, item, owned }) => (
          <li key={n} className={owned ? 'got' : ''}>
            <small>{n}</small>
            <ItemPicture {...item} />
            <b>{KIND[item.kind].name(item.id)}</b>
            {owned && (
              <i>
                <Icon name="check" size={14} label="Получено" />
              </i>
            )}
          </li>
        ))}
      </ol>
    </section>
  )
}

function StepCell({ step, at }: { step: SeasonStep; at: number }) {
  const got = step.n <= at
  const now = step.n === at + 1
  return (
    <li
      className={`${got ? 'got' : now ? 'now' : ''} ${'item' in step ? 'it' : ''}`}
      aria-current={now ? 'step' : undefined}
    >
      <small>{step.n}</small>
      {'item' in step ? (
        <>
          <ItemPicture {...step.item} />
          <b>{KIND[step.item.kind].name(step.item.id)}</b>
        </>
      ) : (
        <Coin size={18}>{step.coins}</Coin>
      )}
      {got && (
        <i>
          <Icon name="check" size={14} label="Получено" />
        </i>
      )}
    </li>
  )
}

// ---- таблица

export function Leaders() {
  const game = useSettings((s) => s.game)
  const { data, isError, error, refetch } = useQuery(queries.leaders(game))
  // В сезоне счёт свой, прошлые партии не в счёт. Не знаем: считаем, что места ещё нет.
  const season = useQuery({ ...queries.season, enabled: false }).data
  const played = season?.myLeague[game].games ?? gamesSeen[game].get() ?? 0
  return (
    <Shell section="lobby">
      <main className="main">
        <Tabs at="/leaders" />
        <div className="row sp wrap">
          <h1>Таблица сезона</h1>
          <GameSwitch light />
        </div>
        <ol className="lad" aria-label="Лиги">
          {LEAGUES.map(({ id }, i) => {
            const here = data?.me.league === id
            return (
              <li key={id} className={here ? 'on' : ''} aria-current={here || undefined}>
                <LeagueBadge league={id} size={40} />
                <b>{leagueName(id)}</b>
                <span className="num">{leagueRange(i)}</span>
              </li>
            )
          })}
        </ol>
        {data ? (
          <Rows key={game} {...data} />
        ) : isError ? (
          <LoadError text={textOf(error)} onRetry={() => refetch()} />
        ) : (
          <Ghost>
            <Rows {...leaderboard(ROWS, Math.min(played, LEAGUE_GAMES))} />
          </Ghost>
        )}
      </main>
    </Shell>
  )
}

/** Сколько строк таблицы показываем за раз. */
const ROWS = 20

function Rows({ leaders, me }: Leaderboard) {
  const [shown, setShown] = useState(ROWS)
  const more = leaders.filter((l) => l.place <= LEADERS).length > shown
  // Своё место видно всегда, даже если до него ещё не долистали.
  const own = leaders.findIndex((l) => l.mine)
  const rows = leaders.filter((_, i) => i < shown || i === own)
  const need = LEAGUE_GAMES - me.games
  return (
    <>
      {need > 0 && (
        <div className="al info" role="status">
          <Icon name="flag" />
          <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 8 }}>
            <span>
              Сыграйте ещё {need} {plural(need, 'партию', 'партии', 'партий')} с подбором соперника, и вы
              попадёте в таблицу и лигу.
            </span>
            <Bar value={me.games} max={LEAGUE_GAMES} label="Рейтинговые партии" />
          </div>
        </div>
      )}
      {leaders.length ? (
        <>
          <ol className="ldb">
            {rows.map((l, i) => (
              <Fragment key={l.place}>
                {i > 0 && l.place > (rows[i - 1]?.place ?? 0) + 1 && (
                  <li className="gap" aria-hidden="true">
                    · · ·
                  </li>
                )}
                <Row {...l} />
              </Fragment>
            ))}
          </ol>
          {more && <MoreButton busy={false} onClick={() => setShown(shown + ROWS)} />}
          <p className="mute sm">
            В таблице первые {LEADERS} игроков и ваше место. Четвёртая партия с одним соперником за день
            рейтинг не меняет.
          </p>
        </>
      ) : (
        <section className="empty">
          <span style={{ color: 'var(--act)' }}>
            <Icon name="trophy" size={56} />
          </span>
          <h2>Таблица пока пустая</h2>
          <p className="mute">Сезон только начался. Для места в таблице нужно {LEAGUE_GAMES} партий.</p>
          <Link className="b" to="/lobby">
            Играть
          </Link>
        </section>
      )}
    </>
  )
}

const Row = ({ place, nickname, avatarId, frame, level, rating, league, mine, plus }: Leader) => (
  <li className={mine ? 'me' : ''} aria-current={mine || undefined}>
    <b className="num pl0">{place}</b>
    <FramedAvatar id={avatarId} frame={frame} />
    <span className="ln">
      <b>{nickname}</b>
      <Level n={level} size={22} />
      {plus && <PlusMark size={18} />}
    </span>
    <span className="lgn">
      <LeagueBadge league={league} size={24} />
      <span aria-hidden="true">{leagueName(league)}</span>
    </span>
    <b className="num">{money(rating)}</b>
  </li>
)
