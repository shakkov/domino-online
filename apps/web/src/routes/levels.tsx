import { levelCoins, MATCH_XP, MAX_LEVEL, type Progress, RANK_SIZE, type ShopItem } from '@domino/contracts'
import { useQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { useState } from 'react'
import { untilNext } from '../features/progress/Earned.tsx'
import { queries, waits } from '../lib/api.ts'
import { textOf } from '../lib/errors.ts'
import { money, plural } from '../lib/format.ts'
import { CHESTS, PROGRESS, SHOP } from '../lib/samples.ts'
import { chestsSeen, questsSeen } from '../lib/session.ts'
import { Ghost, useSample } from '../ui/Ghost.tsx'
import { Icon } from '../ui/icons.tsx'
import { fullName, ItemPicture } from '../ui/items.tsx'
import { Shell } from '../ui/Shell.tsx'
import { ChestArt } from '../ui/season.tsx'
import { Bar, Coin, Level, LoadError, RANKS, rankOf } from '../ui/ui.tsx'

export function Levels() {
  const progress = useQuery(queries.progress)
  // Сундук и предметы на шкале приходят отдельно: ждём всё, чтобы они не появлялись по одному.
  const rest = waits(useQuery(queries.chests), useQuery(queries.shop))
  return (
    <Shell section="profile">
      <main className="main">
        <div className="col" style={{ gap: 8 }}>
          <Link to="/profile" className="row" style={{ gap: 6, minHeight: 44 }}>
            <Icon name="back" size={20} />
            Кабинет
          </Link>
          <h1>Уровни</h1>
        </div>
        {progress.data && !rest ? (
          <Scale progress={progress.data} />
        ) : progress.isError ? (
          <LoadError text={textOf(progress.error)} onRetry={() => progress.refetch()} />
        ) : (
          <Ghost>
            <Scale progress={progress.data ?? { ...PROGRESS, ...questsSeen.get() }} />
          </Ghost>
        )}
      </main>
    </Shell>
  )
}

function Scale({ progress }: { progress: Progress }) {
  const { level, stars, xp, xpNext } = progress
  const mine = rankOf(level)
  const sample = useSample()
  const [rank, setRank] = useState(mine)
  const chests = useQuery(queries.chests).data ?? (sample && chestsSeen.get() ? CHESTS : undefined)
  const first = rank * RANK_SIZE + 1
  const left = money(xpNext - xp)
  const last = level === MAX_LEVEL
  return (
    <>
      <section className="lh">
        <Level n={level} size={112} />
        <div className="col" style={{ gap: 10, flex: '1 1 260px' }}>
          <h2>
            {level}-й уровень, {RANKS[mine]?.[0].toLowerCase()}
            {stars > 0 && `, звёзд ${money(stars)}`}
          </h2>
          <Bar value={xp} max={xpNext} label={untilNext(progress)} />
          <p className="num">
            {money(xp)} из {money(xpNext)} опыта.{' '}
            {last ? `До следующей звезды осталось ${left}.` : `До ${level + 1}-го уровня осталось ${left}.`}
          </p>
        </div>
        <div className="lw">
          <b>За что дают опыт</b>
          <span>
            Партия с человеком<b className="num">{MATCH_XP.human}</b>
          </span>
          <span>
            Победа<b className="num">ещё {MATCH_XP.win}</b>
          </span>
          <span>
            Партия с ботом, до {MATCH_XP.botGames} в день<b className="num">{MATCH_XP.bot}</b>
          </span>
          <span>
            Задания и достижения<b className="num">от 20</b>
          </span>
        </div>
      </section>
      {chests?.next && (
        <Link className="chb" to="/chest">
          <ChestArt size={84} />
          <span>
            <b>
              {chests.count > 1
                ? `${plural(chests.count, 'Ждёт', 'Ждут', 'Ждут')} ${chests.count} ${plural(chests.count, 'сундук', 'сундука', 'сундуков')}`
                : `Сундук за ${chests.next.level}-й уровень`}
            </b>
            <span>
              {chests.count > 1
                ? 'Откройте, внутри монеты или скины. Они не сгорят.'
                : 'Откройте, внутри монеты или скин. Он не сгорит.'}
            </span>
          </span>
          <span className="b">Открыть</span>
        </Link>
      )}
      <section className="col">
        <div className="col" style={{ gap: 4 }}>
          <h2>Звания</h2>
          <p className="mute">
            Всего {MAX_LEVEL} уровней и {RANKS.length} званий.{' '}
            {last ? 'Вы прошли их все, дальше копятся звёзды.' : 'После двухсотого копятся звёзды.'}
          </p>
        </div>
        <ol className="rkl" aria-label="Звания">
          {RANKS.map(([name], i) => {
            const from = i * RANK_SIZE + 1
            return (
              <li key={name} className={i === mine ? 'on' : i < mine ? 'got' : ''}>
                <button type="button" aria-pressed={i === rank} onClick={() => setRank(i)}>
                  <Level n={i === mine ? level : from} size={48} />
                  <b>{name}</b>
                  <span className="num">
                    {from}–{from + RANK_SIZE - 1}
                  </span>
                </button>
              </li>
            )
          })}
        </ol>
      </section>
      <section className="col">
        <div className="col" style={{ gap: 4 }}>
          <h2>
            {RANKS[rank]?.[0]}, уровни {first}–{first + RANK_SIZE - 1}
          </h2>
          <p className="mute">
            За каждый уровень {levelCoins(1)} монет и сундук, за каждый двадцатый {levelCoins(RANK_SIZE)}.
            Каждый пятый приносит ещё и предмет.
          </p>
        </div>
        <Grid first={first} level={level} />
      </section>
    </>
  )
}

function Grid({ first, level }: { first: number; level: number }) {
  const me = useQuery(queries.me).data
  const sample = useSample()
  const shop = useQuery(queries.shop).data ?? (sample ? SHOP : undefined)
  const items = new Map(shop?.items.map((i) => [i.level, i]))
  const cell = (n: number, item: ShopItem | undefined) => (
    <li key={n} className={`${n <= level ? 'got' : n === level + 1 ? 'next' : ''} ${item ? 'it' : ''}`}>
      <span className="lnn">{n}</span>
      <span className="rp">
        {item ? <ItemPicture {...item} avatarId={me?.avatarId ?? 0} /> : <ChestArt size={46} />}
      </span>
      {item && <b>{item.kind === 'title' ? 'Титул' : fullName(item)}</b>}
      <span className="sm num">
        {n <= level ? (
          <Icon name="check" size={18} label="Получено" />
        ) : (
          <Coin size={16}>{levelCoins(n)}</Coin>
        )}
      </span>
    </li>
  )
  return (
    <ol className="lvs">
      {Array.from({ length: RANK_SIZE }, (_, i) => first + i).map((n) => cell(n, items.get(n)))}
    </ol>
  )
}
