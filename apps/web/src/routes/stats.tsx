import {
  type DetailedStats,
  type Game,
  type LossReason,
  STATS_MIN_GAMES,
  STATS_PERIODS,
  type StatsPeriod,
} from '@domino/contracts'
import { useQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { type ReactNode, useState } from 'react'
import { queries } from '../lib/api.ts'
import { textOf } from '../lib/errors.ts'
import { clock, money, plural, signed } from '../lib/format.ts'
import { DETAILED } from '../lib/samples.ts'
import { plusSeen } from '../lib/session.ts'
import { useSettings } from '../lib/settings.ts'
import { GameSwitch } from '../ui/GameSwitch.tsx'
import { Ghost, useOpening } from '../ui/Ghost.tsx'
import { Icon } from '../ui/icons.tsx'
import { Shell } from '../ui/Shell.tsx'
import { Alert, BackLink, Filter, LoadError, Nick } from '../ui/ui.tsx'

const PERIOD: Record<StatsPeriod, readonly [name: string, over: string]> = {
  '7d': ['7 дней', 'за 7 дней'],
  '30d': ['30 дней', 'за 30 дней'],
  season: ['Сезон', 'за сезон'],
  all: ['Всё время', 'за всё время'],
}

export function Stats() {
  const plus = useQuery(queries.me).data?.plus.active
  return (
    <Shell section="profile">
      <main className="main">
        <div className="col" style={{ gap: 8 }}>
          <BackLink to="/profile">Кабинет</BackLink>
          <h1>Подробная статистика</h1>
        </div>
        {plus ? (
          <Report />
        ) : (
          <Ghost when={plus === undefined}>
            {plus === undefined && plusSeen.get() ? <Report /> : <Locked />}
          </Ghost>
        )}
      </main>
    </Shell>
  )
}

const Locked = () => (
  <section className="empty">
    <span style={{ color: 'var(--act)' }}>
      <Icon name="chart" size={56} />
    </span>
    <h2>Входит в «Дубль+»</h2>
    <p className="mute">
      График рейтинга, победы по дням, причины поражений и счёт с каждым соперником. Данные копятся и сейчас,
      после подписки увидите всю историю.
    </p>
    <div className="row wrap" style={{ justifyContent: 'center', gap: 12 }}>
      <Link className="b" to="/plus">
        О подписке
      </Link>
      <Link className="b sec" to="/profile">
        В кабинет
      </Link>
    </div>
  </section>
)

function Report() {
  const game = useSettings((s) => s.game)
  const [period, setPeriod] = useState<StatsPeriod>('30d')
  const stats = useQuery({ ...queries.detailed(game, period), enabled: !useOpening() })
  return (
    <>
      <GameSwitch light />
      <Filter
        label="Период"
        value={period}
        onChange={setPeriod}
        options={STATS_PERIODS.map((p) => [p, PERIOD[p][0]])}
      />
      {stats.data ? (
        <Blocks s={stats.data} game={game} period={period} />
      ) : stats.isError ? (
        <LoadError text={textOf(stats.error)} onRetry={() => stats.refetch()} />
      ) : (
        <Ghost>
          <Blocks s={DETAILED} game={game} period={period} />
        </Ghost>
      )}
    </>
  )
}

const share = (wins: number, games: number) => (games ? Math.round((wins / games) * 100) : 0)
const DAYS = ['Понедельник', 'Вторник', 'Среда', 'Четверг', 'Пятница', 'Суббота', 'Воскресенье']
const LOSS: Record<Exclude<LossReason, 'out'>, string> = {
  blocked: 'Рыба не в вашу пользу',
  timeout: 'Вышло время',
  resign: 'Вы сдались',
  disconnect: 'Пропала связь',
  mars: 'Соперник выиграл марсом',
}
const lossText = (reason: LossReason, game: Game) =>
  reason === 'out'
    ? game === 'nardy'
      ? 'Соперник снял шашки первым'
      : 'Соперник выложился первым'
    : LOSS[reason]

function Blocks({ s, game, period }: { s: DetailedStats; game: Game; period: StatsPeriod }) {
  const [, over] = PERIOD[period]
  const need = STATS_MIN_GAMES - s.games
  const rows: [string, string][] = [
    [`Рейтинг ${over}`, signed(s.ratingDelta)],
    ['Партии', money(s.games)],
    ['Победы', s.games ? `${money(s.wins)} (${share(s.wins, s.games)}%)` : '0'],
    ['Средняя партия', s.games ? clock(s.averageMs) : '—'],
  ]
  const most = Math.max(...s.losses.map((l) => l.count))
  return (
    <>
      <dl className="stats">
        {rows.map(([title, value], i) => (
          <div key={title} className={i ? '' : 'hot'}>
            <dt>{title}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
      {need > 0 ? (
        <Alert kind="info" icon="chart">
          Сыграйте ещё {need} {plural(need, 'партию', 'партии', 'партий')} с людьми, и здесь появятся графики
          {period === 'all' ? '.' : ' за этот период.'}
        </Alert>
      ) : (
        <>
          {s.rating.length > 1 && (
            <section className="col">
              <h2>Рейтинг</h2>
              <figure className="fg">
                <Line points={s.rating} width={700} label={`Рейтинг ${over}`} />
                <Line points={s.rating} width={350} label={`Рейтинг ${over}`} />
              </figure>
            </section>
          )}
          <div className="sgr">
            <section className="col">
              <h2>Почему проигрывали</h2>
              {s.losses.length ? (
                <Bars
                  rows={s.losses.map(({ reason, count }) => ({
                    name: lossText(reason, game),
                    width: count / most,
                    value: money(count),
                  }))}
                />
              ) : (
                <p className="mute">Поражений не было.</p>
              )}
            </section>
            <section className="col">
              <h2>Победы по дням недели</h2>
              <Bars
                rows={s.weekdays.map(({ games, wins }, i) => ({
                  name: DAYS[i] ?? '',
                  width: games ? wins / games : 0,
                  value: games ? `${share(wins, games)}%` : <span className="mute">—</span>,
                }))}
              />
            </section>
          </div>
          <section className="col">
            <h2>Соперники</h2>
            <table className="ptb op">
              <thead>
                <tr>
                  <th scope="col">Ник</th>
                  <th scope="col">Партии</th>
                  <th scope="col">Победы</th>
                  <th scope="col">Монеты</th>
                </tr>
              </thead>
              <tbody>
                {s.opponents.map(({ player, games, wins, coins }) => (
                  <tr key={player.nickname}>
                    <th scope="row">
                      <Nick of={player} size={16} />
                    </th>
                    <td className="num">{money(games)}</td>
                    <td className="num">
                      {money(wins)} ({share(wins, games)}%)
                    </td>
                    <td className="num">{signed(coins)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        </>
      )}
    </>
  )
}

type BarRow = { name: string; width: number; value: ReactNode }
const Bars = ({ rows }: { rows: BarRow[] }) => (
  <ul className="hb">
    {rows.map(({ name, width, value }) => (
      <li key={name}>
        <span>{name}</span>
        <span className="hbb" aria-hidden="true">
          <i style={{ width: `${width * 100}%` }} />
        </span>
        <b className="num">{value}</b>
      </li>
    ))}
  </ul>
)

const day = new Intl.DateTimeFormat('ru', { day: 'numeric', month: 'long' })
const dayYear = new Intl.DateTimeFormat('ru', { day: 'numeric', month: 'short', year: 'numeric' })

/** Шаг сетки: круглое число, чтобы линий было три. */
function gridOf(ratings: number[]) {
  const [low, high] = [Math.min(...ratings), Math.max(...ratings)]
  const step =
    [10, 20, 40, 50, 100, 200, 400, 500].find((n) => Math.floor(low / n) * n + 2 * n >= high) ?? 1000
  const from = Math.floor(low / step) * step
  return [from, from + step, from + 2 * step]
}

/** Рейтинг после каждой партии. Узкий вариант для телефона рисуется отдельно, чтобы подписи не мельчали. */
function Line(props: { points: DetailedStats['rating']; width: number; label: string }) {
  const { points, width, label } = props
  const [first, last] = [points[0], points.at(-1)]
  if (!first || !last) return null
  const grid = gridOf(points.map((p) => p.rating))
  const [bottom = 0, , top = 1] = grid
  const right = width - 16
  const x = (i: number) => +(16 + (i / (points.length - 1)) * (right - 16)).toFixed(1)
  const y = (rating: number) => +(176 - ((rating - bottom) / (top - bottom)) * 150).toFixed(1)
  const dots = points.length <= width / 28
  const years = first.at.slice(0, 4) !== last.at.slice(0, 4)
  const date = (at: string) => (years ? dayYear : day).format(new Date(at)).replace(/\s*г\.$/, '')
  const [x1, y1] = [x(points.length - 1), y(last.rating)]
  return (
    <svg
      className={width > 500 ? 'wide' : 'slim'}
      viewBox={`0 0 ${width} 226`}
      role="img"
      aria-label={`${label}: с ${money(first.rating)} до ${money(last.rating)}`}
    >
      {grid.map((rating) => (
        <path key={rating} d={`M16 ${y(rating)}H${right}`} stroke="#D9DEFA" />
      ))}
      <path
        d={points.map((p, i) => `${i ? 'L' : 'M'}${x(i)} ${y(p.rating)}`).join('')}
        fill="none"
        stroke="#1A2FB0"
        strokeWidth="2.5"
        strokeLinejoin="round"
        strokeLinecap="round"
      />
      {dots &&
        points.slice(0, -1).map((p, i) => (
          <circle key={p.at} cx={x(i)} cy={y(p.rating)} r="4" fill="#1A2FB0" stroke="#fff" strokeWidth="2">
            <title>{money(p.rating)}</title>
          </circle>
        ))}
      <circle cx={x1} cy={y1} r="6" fill="#1A2FB0" stroke="#fff" strokeWidth="2">
        <title>{money(last.rating)}</title>
      </circle>
      {grid.map((rating) => (
        <text
          key={rating}
          className="halo"
          x={right}
          y={y(rating) - 6}
          textAnchor="end"
          fontSize="13"
          fill="#4F5880"
        >
          {money(rating)}
        </text>
      ))}
      <text
        className="halo"
        x="16"
        y={y(first.rating) + ((points[1]?.rating ?? 0) < first.rating ? -10 : 22)}
        fontSize="15"
        fontWeight="600"
        fill="#0E1747"
      >
        {money(first.rating)}
      </text>
      <text x="16" y="220" fontSize="13" fill="#4F5880">
        {date(first.at)}
      </text>
      <text x={right} y="220" textAnchor="end" fontSize="13" fill="#4F5880">
        {date(last.at)}
      </text>
    </svg>
  )
}
