import { GAMES, LEAGUE_GAMES, type Season } from '@domino/contracts'
import { useQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import type { ReactNode } from 'react'
import { queries } from '../../lib/api.ts'
import { days, lowerFirst, money, plural } from '../../lib/format.ts'
import { useSettings } from '../../lib/settings.ts'
import { Icon } from '../../ui/icons.tsx'
import { ChestArt, LeagueBadge, leagueName, seasonName } from '../../ui/season.tsx'
import { GAME_NAME } from '../match/texts.ts'

const DAY = 24 * 60 * 60_000
/** Полных или начатых дней до конца сезона. Часы и минуты не показываем нигде. */
export const daysLeft = (endsAt: string) => Math.max(1, Math.ceil((Date.parse(endsAt) - Date.now()) / DAY))

const text = (title: string, note: ReactNode) => (
  <span>
    <b>{title}</b>
    <span className="num">{note}</span>
  </span>
)

/** Сезон, лига и сундук. Данные не пришли: полосы нет, игра работает и без неё. */
export function SeasonStrip() {
  const { data, isPending } = useQuery(queries.season)
  const chests = useQuery(queries.chests).data
  if (isPending) return <SeasonWait />
  if (!data) return null
  return (
    <nav className="sea" aria-label="Сезон и лига">
      <Link to="/season">
        <span className="si">
          <Icon name="flag" size={28} />
        </span>
        {text(seasonName(data), about(data))}
      </Link>
      <LeagueLink season={data} />
      {chests?.next && (
        <Link className="hot" to="/chest">
          <span className="si">
            <ChestArt size={44} />
          </span>
          {text(
            'Сундук ждёт',
            `За ${chests.next.level}-й уровень${chests.count > 1 ? `, и ещё ${chests.count - 1}` : ''}`,
          )}
        </Link>
      )}
    </nav>
  )
}

function about({ points, step, steps, endsAt }: Season) {
  const left = days(daysLeft(endsAt))
  if (!points) return `Новый сезон, ${left}`
  return step === steps.length ? `Пройден, ещё ${left}` : `Шаг ${step} из ${steps.length}, ещё ${left}`
}

function LeagueLink({ season: { myLeague } }: { season: Season }) {
  const chosen = useSettings((s) => s.game)
  // Лига выбранной игры, а если её ещё нет, то другой.
  const game = [chosen, ...GAMES].find((g) => myLeague[g].league)
  const { league, place } = myLeague[game ?? chosen]
  const need = LEAGUE_GAMES - Math.max(...GAMES.map((g) => myLeague[g].games))
  return (
    <Link to="/leaders">
      <span className="si">
        {league ? <LeagueBadge league={league} size={38} /> : <Icon name="trophy" size={28} />}
      </span>
      {league && game
        ? text(
            `Лига: ${lowerFirst(leagueName(league))}`,
            `${GAME_NAME[game]}${place ? `, ${money(place)}-е место` : ''}`,
          )
        : text(
            'Лиги и таблица',
            `Сыграйте ${need < LEAGUE_GAMES ? 'ещё ' : ''}${need} ${plural(need, 'партию', 'партии', 'партий')}`,
          )}
    </Link>
  )
}

/** Место под полосу, чтобы страница не прыгала: то же содержимое, только невидимое. */
export const SeasonWait = () => (
  <div className="sea wait" aria-hidden="true">
    {['Сезон', 'Лига'].map((title) => (
      <span key={title}>
        <span className="si" />
        {text(title, 'Шаг 1 из 30')}
      </span>
    ))}
  </div>
)
