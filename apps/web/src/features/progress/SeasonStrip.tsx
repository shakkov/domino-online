import { type Chests, GAMES, LEAGUE_GAMES, type Season } from '@domino/contracts'
import { useQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import type { ReactNode } from 'react'
import { queries, waits } from '../../lib/api.ts'
import { days, lowerFirst, money, plural } from '../../lib/format.ts'
import { CHESTS, NO_CHESTS, SEASON } from '../../lib/samples.ts'
import { chestsSeen } from '../../lib/session.ts'
import { useSettings } from '../../lib/settings.ts'
import { Ghost } from '../../ui/Ghost.tsx'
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
  const season = useQuery(queries.season)
  const chests = useQuery(queries.chests)
  // Сундук добавляет в полосу третью карточку, поэтому ждём и его.
  if (waits(season, chests)) return <SeasonWait />
  return season.data ? <Strip season={season.data} chests={chests.data} /> : null
}

function Strip({ season, chests }: { season: Season; chests?: Chests | undefined }) {
  return (
    <nav className="sea" aria-label="Сезон и лига">
      <Link to="/season">
        <span className="si">
          <Icon name="flag" size={28} />
        </span>
        {text(seasonName(season), about(season))}
      </Link>
      <LeagueLink season={season} />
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

export const SeasonWait = () => (
  <Ghost>
    <Strip season={SEASON} chests={chestsSeen.get() ? CHESTS : NO_CHESTS} />
  </Ghost>
)
