import {
  BONUS_STEPS,
  levelCoins,
  MAX_LEVEL,
  type Progress,
  RANK_SIZE,
  SEASON_COINS,
  type WalletEntry,
  type WalletFilter,
} from '@domino/contracts'
import { useInfiniteQuery, useQuery } from '@tanstack/react-query'
import { Link, useSearch } from '@tanstack/react-router'
import { type ReactNode, useEffect, useState } from 'react'
import { boughtNow, packOf } from '../features/coins/coins.ts'
import { Debt } from '../features/coins/Debt.tsx'
import { Packs } from '../features/coins/Packs.tsx'
import { CoinsPayment } from '../features/coins/Payment.tsx'
import { closeRefund, Refund, RefundLink } from '../features/coins/Refund.tsx'
import { GAME_NAME } from '../features/match/texts.ts'
import { price } from '../features/plus/plus.ts'
import { isHidden, questOf, seriesName } from '../features/progress/quests.ts'
import { Relief } from '../features/progress/relief.tsx'
import { todayStep, useBonus } from '../features/progress/Today.tsx'
import { queries, waits } from '../lib/api.ts'
import { textOf } from '../lib/errors.ts'
import { lowerFirst, money, signed, when } from '../lib/format.ts'
import { ENTRY, PROGRESS } from '../lib/samples.ts'
import { paidPack } from '../lib/session.ts'
import { Ghost } from '../ui/Ghost.tsx'
import { Icon, type IconName } from '../ui/icons.tsx'
import { fullName, KIND } from '../ui/items.tsx'
import { Shell } from '../ui/Shell.tsx'
import { Button, Count, Filter, Level, LoadError } from '../ui/ui.tsx'

const KINDS: Record<WalletEntry['kind'], { icon: IconName; tone: string; title: string }> = {
  payout: { icon: 'up', tone: 't', title: 'Выигрыш' },
  stake_hold: { icon: 'down', tone: '', title: 'Ставка в партии' },
  topup: { icon: 'plus', tone: 'y', title: 'Пополнение' },
  topup_reset: { icon: 'undo', tone: '', title: 'Тестовые монеты списаны' },
  refund: { icon: 'undo', tone: '', title: 'Возврат ставки' },
  purchase: { icon: 'shop', tone: '', title: 'Покупка' },
  coin_purchase: { icon: 'wallet', tone: 'y', title: 'Покупка монет' },
  coin_refund: { icon: 'undo', tone: '', title: 'Возврат денег за монеты' },
  coin_debt: { icon: 'undo', tone: '', title: 'Погашение долга' },
  signup_bonus: { icon: 'gift', tone: 'y', title: 'Подарок за регистрацию' },
  daily_bonus: { icon: 'gift', tone: 'y', title: 'Бонус дня' },
  quest: { icon: 'check', tone: 'y', title: 'Задание' },
  season: { icon: 'flag', tone: 'y', title: 'Сезон' },
  chest: { icon: 'gift', tone: 'y', title: 'Сундук' },
  level: { icon: 'up', tone: 'y', title: 'Новый уровень' },
  achievement: { icon: 'star', tone: 'y', title: 'Достижение' },
  relief: { icon: 'gift', tone: 'y', title: 'Помощь' },
}

function titleOf({ kind, amount, payment, item, level, season, quest, achievement }: WalletEntry) {
  if (item) return fullName(item)
  if (season) return `Сезон, ${season.step}-й шаг`
  if (level && kind === 'chest') return `Сундук за ${level}-й уровень`
  if (level) return level > MAX_LEVEL ? `${level - MAX_LEVEL}-я звезда` : `${level}-й уровень`
  if (quest?.id === 'd') return 'Закрыты все задания дня'
  if (quest?.id === 'w') return 'Закрыты все задания недели'
  if (quest) return `Задание «${questOf({ questId: quest.id, target: quest.target }).text}»`
  if (achievement) return `Достижение «${seriesName(achievement)}»`
  if (kind === 'coin_refund' && amount > 0)
    return payment?.refund === 'refused' ? 'Монеты вернулись' : 'Монеты возвращены'
  if (kind === 'coin_purchase' && !amount) return 'Монеты не зачислены'
  return KINDS[kind].title
}

function about({ kind, amount, payment, game, opponent, cancelled, achievement }: WalletEntry) {
  if (payment) {
    const sum = price(payment.amount, payment.currency)
    const { refund } = payment
    if (kind === 'coin_purchase' && amount) return sum
    if (amount > 0) return refund === 'refused' ? `сервис отказал в возврате ${sum}` : 'возврат денег отменён'
    if (refund === 'refused') return `${sum}, отказ`
    if (refund === 'waiting') return `${sum}, ${amount ? 'ждём ответ сервиса' : 'возвращаем деньги'}`
    return `${sum} вернули`
  }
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
  const { kind, payment, amount } = entry
  const wrong = kind === 'coin_purchase' && !amount
  const { icon, tone } = wrong ? { icon: 'alert' as const, tone: '' } : KINDS[kind]
  return (
    <li className="li">
      <span className={`ic ${payment?.refund === 'refused' && amount > 0 ? 'y' : tone}`}>
        <Icon name={entry.item ? KIND[entry.item.kind].icon : icon} />
      </span>
      <div>
        <b>{titleOf(entry)}</b>
        <div className="mute sm">{[when(entry.createdAt), about(entry)].filter(Boolean).join(' · ')}</div>
        {kind === 'coin_purchase' && !wrong && payment && <RefundLink id={payment.purchaseId} />}
      </div>
      <span className="hide" />
      <span className={`amt ${amount > 0 ? 'plus' : ''}`}>{signed(amount)}</span>
    </li>
  )
}

/** Строк на первом экране списка, пока он грузится. */
export const FIRST_ROWS = 6
const EntriesWait = () => (
  <Ghost>
    <ul>
      {Array.from({ length: FIRST_ROWS }, (_, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: строки одинаковые
        <EntryRow key={i} entry={ENTRY} />
      ))}
    </ul>
  </Ghost>
)

export function Wallet() {
  const me = useQuery(queries.me).data
  const balance = me?.balance ?? 0
  const { payment, show } = useSearch({ strict: false })
  const waiting = useWaiting()
  const [kind, setKind] = useState<'all' | WalletFilter>(show ?? 'all')
  useEffect(() => closeRefund, [])
  const entries = useInfiniteQuery(queries.entries(kind === 'all' ? undefined : kind))
  const items = entries.data?.pages.flatMap((p) => p.items)
  const pending = (kind === 'all' || kind === 'purchase') && waiting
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
    <Shell section="wallet" overlay={payment ? <CoinsPayment payment={payment} /> : <Refund />}>
      <main className="main">
        <h1>Кошелёк</h1>
        {me && me.coinDebt > 0 && <Debt me={me} />}
        <section className="purse">
          <div>
            <p style={{ fontWeight: 600 }}>На счёте</p>
            <p className="d num">
              <Ghost when={!me}>
                <span>{me ? <Count value={balance} /> : money(1000)}</span>
              </Ghost>
            </p>
            <p className="sm">монет</p>
          </div>
        </section>
        <Packs />
        <Earn />
        {kind === 'all' && items?.length === 0 && !waiting ? (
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
              items.length || pending ? (
                <ul>
                  {pending}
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
              <EntriesWait />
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

/** Игрок вернулся со страницы оплаты, а подтверждения ещё нет. */
function useWaiting() {
  const { data } = useQuery(queries.coins)
  const { payment } = useSearch({ strict: false })
  const paid = paidPack.get()
  const pack = packOf(data, paid?.packId)
  if (!paid?.returned && payment !== 'done') return null
  if (!paid || !pack || boughtNow(data)) return null
  return (
    <li className="li">
      <span className="ic">
        <Icon name="wallet" />
      </span>
      <div>
        <b>Покупка монет</b>
        <div className="mute sm">
          {when(paid.at)} · {price(pack.amount, pack.currency)}, ждём подтверждение
        </div>
      </div>
      <span className="hide" />
      <span className="amt">{money(pack.coins)}</span>
    </li>
  )
}

/** Откуда берутся монеты. */
function Earn() {
  const progress = useQuery(queries.progress)
  const waiting = waits(progress)
  return (
    <Ghost when={waiting}>
      <Ways progress={waiting ? PROGRESS : progress.data} />
    </Ghost>
  )
}

function Ways({ progress: data }: { progress: Progress | undefined }) {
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
    <section className="col" aria-label="Монеты бесплатно">
      <h2>Монеты бесплатно</h2>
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
        {row(
          <Icon name="trophy" size={26} />,
          'Сезон',
          `От ${SEASON_COINS[0]} до ${SEASON_COINS[2]} монет за шаг`,
          <Link className="b sec" to="/season">
            К сезону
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
