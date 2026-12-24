import {
  BONUS_STEPS,
  levelCoins,
  MAX_LEVEL,
  RANK_SIZE,
  type WalletEntry,
  type WalletFilter,
} from '@domino/contracts'
import { useInfiniteQuery, useQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { type ReactNode, useState } from 'react'
import { GAME_NAME } from '../features/match/texts.ts'
import { isHidden, questOf, seriesName } from '../features/progress/quests.ts'
import { Relief } from '../features/progress/relief.tsx'
import { todayStep, useBonus } from '../features/progress/Today.tsx'
import { queries } from '../lib/api.ts'
import { textOf } from '../lib/errors.ts'
import { lowerFirst, signed, when } from '../lib/format.ts'
import { Icon, type IconName } from '../ui/icons.tsx'
import { fullName, KIND } from '../ui/items.tsx'
import { Shell } from '../ui/Shell.tsx'
import { Button, Count, Filter, Level, LoadError } from '../ui/ui.tsx'
import { ListSkeleton } from './lobby.tsx'

const KINDS: Record<WalletEntry['kind'], { icon: IconName; tone: string; title: string }> = {
  payout: { icon: 'up', tone: 't', title: 'Выигрыш' },
  stake_hold: { icon: 'down', tone: '', title: 'Ставка в партии' },
  topup: { icon: 'plus', tone: 'y', title: 'Пополнение' },
  topup_reset: { icon: 'undo', tone: '', title: 'Тестовые монеты списаны' },
  refund: { icon: 'undo', tone: '', title: 'Возврат ставки' },
  purchase: { icon: 'shop', tone: '', title: 'Покупка' },
  signup_bonus: { icon: 'gift', tone: 'y', title: 'Подарок за регистрацию' },
  daily_bonus: { icon: 'gift', tone: 'y', title: 'Бонус дня' },
  quest: { icon: 'check', tone: 'y', title: 'Задание' },
  season: { icon: 'flag', tone: 'y', title: 'Сезон' },
  chest: { icon: 'gift', tone: 'y', title: 'Сундук' },
  level: { icon: 'up', tone: 'y', title: 'Новый уровень' },
  achievement: { icon: 'star', tone: 'y', title: 'Достижение' },
  relief: { icon: 'gift', tone: 'y', title: 'Помощь' },
}

function titleOf({ kind, item, level, season, quest, achievement }: WalletEntry) {
  if (item) return fullName(item)
  if (season) return `Сезон, ${season.step}-й шаг`
  if (level && kind === 'chest') return `Сундук за ${level}-й уровень`
  if (level) return level > MAX_LEVEL ? `${level - MAX_LEVEL}-я звезда` : `${level}-й уровень`
  if (quest?.id === 'd') return 'Закрыты все задания дня'
  if (quest?.id === 'w') return 'Закрыты все задания недели'
  if (quest) return `Задание «${questOf({ questId: quest.id, target: quest.target }).text}»`
  if (achievement) return `Достижение «${seriesName(achievement)}»`
  return KINDS[kind].title
}

function about({ kind, game, opponent, cancelled, achievement }: WalletEntry) {
  if (kind === 'topup') return 'тестовое'
  if (kind === 'topup_reset') return 'покупки остались у вас'
  if (achievement && !isHidden(achievement.series)) return `ступень ${achievement.tier}`
  const what =
    kind !== 'refund'
      ? opponent && `соперник ${opponent}`
      : cancelled
        ? `партия отменена${opponent ? `, ${opponent}` : ''}`
        : `ничья${opponent ? ` с ${opponent}` : ''}`
  return [game && lowerFirst(GAME_NAME[game]), what].filter(Boolean).join(', ')
}

function EntryRow({ entry }: { entry: WalletEntry }) {
  const { icon, tone } = KINDS[entry.kind]
  return (
    <li className="li">
      <span className={`ic ${tone}`}>
        <Icon name={entry.item ? KIND[entry.item.kind].icon : icon} />
      </span>
      <div>
        <b>{titleOf(entry)}</b>
        <div className="mute sm">{[when(entry.createdAt), about(entry)].filter(Boolean).join(' · ')}</div>
      </div>
      <span className="hide" />
      <span className={`amt ${entry.amount > 0 ? 'plus' : ''}`}>{signed(entry.amount)}</span>
    </li>
  )
}

export function Wallet() {
  const balance = useQuery(queries.me).data?.balance ?? 0
  const [kind, setKind] = useState<'all' | WalletFilter>('all')
  const entries = useInfiniteQuery(queries.entries(kind === 'all' ? undefined : kind))
  const items = entries.data?.pages.flatMap((p) => p.items)
  const empty = (
    <section className="empty">
      <span style={{ color: 'var(--act)' }}>
        <Icon name="wallet" size={56} />
      </span>
      <h2>Операций пока нет</h2>
      <p className="mute">Награды, ставки и выигрыши появятся здесь.</p>
    </section>
  )
  return (
    <Shell section="wallet">
      <main className="main">
        <h1>Кошелёк</h1>
        <section className="purse">
          <div>
            <p style={{ fontWeight: 600 }}>На счёте</p>
            <p className="d num">
              <Count value={balance} />
            </p>
            <p className="sm">монет</p>
          </div>
        </section>
        <Earn />
        {kind === 'all' && items?.length === 0 ? (
          empty
        ) : (
          <section className="col">
            <div className="row sp wrap">
              <h2>Операции</h2>
              <Filter
                value={kind}
                onChange={setKind}
                options={[
                  ['all', 'Все'],
                  ['match', 'Партии'],
                  ['reward', 'Награды'],
                  ['purchase', 'Покупки'],
                ]}
              />
            </div>
            {items ? (
              items.length ? (
                <ul>
                  {items.map((e) => (
                    <EntryRow key={e.id} entry={e} />
                  ))}
                </ul>
              ) : (
                empty
              )
            ) : entries.isError ? (
              <LoadError text={textOf(entries.error)} onRetry={() => entries.refetch()} />
            ) : (
              <ListSkeleton />
            )}
            {entries.hasNextPage && (
              <MoreButton busy={entries.isFetchingNextPage} onClick={() => entries.fetchNextPage()} />
            )}
          </section>
        )}
      </main>
    </Shell>
  )
}

/** Откуда берутся монеты. */
function Earn() {
  const { data } = useQuery(queries.progress)
  const bonus = data?.bonus
  const take = useBonus()
  const row = (icon: ReactNode, title: string, note: string, action: ReactNode) => (
    <li>
      {icon}
      <span>
        <b>{title}</b>
        <span>{note}</span>
      </span>
      {action}
    </li>
  )
  const daily = data?.daily
  const total = daily?.items.reduce((sum, q) => sum + q.coins, daily.allReward.coins)
  const ready = daily?.items.filter((q) => q.doneAt).length
  return (
    <section className="col" aria-label="Где взять монеты">
      <h2>Где взять монеты</h2>
      <Relief />
      <ul className="earn">
        {row(
          <Icon name="gift" size={26} />,
          'Бонус дня',
          `От ${BONUS_STEPS[0]} до ${BONUS_STEPS.at(-1)} монет, каждый день`,
          bonus &&
            (bonus.available ? (
              <Button busy={take.isPending} busyLabel="Забираем" onClick={() => take.mutate()}>
                Забрать {bonus.amounts[todayStep(bonus)]}
              </Button>
            ) : (
              <span className="tag w">Получен</span>
            )),
        )}
        {row(
          <Icon name="check" size={26} />,
          'Задания',
          daily
            ? `До ${total} монет в день, сегодня готово ${ready} из ${daily.items.length}`
            : 'Каждый день новые',
          <Link className="b sec" to="/quests">
            К заданиям
          </Link>,
        )}
        {row(
          <Level n={data?.level ?? 1} size={30} />,
          'Уровни',
          `${levelCoins(1)} монет и сундук за каждый, ${levelCoins(RANK_SIZE)} за двадцатый`,
          <Link className="b sec" to="/profile/levels">
            Уровни
          </Link>,
        )}
        {row(
          <Icon name="play" size={26} />,
          'Победы',
          'Банк партии достаётся победителю',
          <Link className="b sec" to="/lobby">
            Играть
          </Link>,
        )}
      </ul>
    </section>
  )
}

export const MoreButton = ({ busy, onClick }: { busy: boolean; onClick: () => void }) => (
  <Button className="sec" style={{ alignSelf: 'center' }} busy={busy} busyLabel="Загружаем" onClick={onClick}>
    Показать ещё
  </Button>
)
