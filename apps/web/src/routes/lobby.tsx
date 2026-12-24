import { type Me, MIN_STAKE, STAKES, type Stake } from '@domino/contracts'
import { useInfiniteQuery, useQuery } from '@tanstack/react-query'
import { Link, useNavigate } from '@tanstack/react-router'
import { type ReactNode, useId, useState } from 'react'
import { live, useLive } from '../features/match/store.ts'
import { GAME_NAME } from '../features/match/texts.ts'
import { usePlayBot } from '../features/match/usePlayBot.ts'
import { CodeDialog } from '../features/profile/recovery.tsx'
import { queries } from '../lib/api.ts'
import { textOf } from '../lib/errors.ts'
import { clock, money } from '../lib/format.ts'
import { useNow } from '../lib/hooks.ts'
import { useSettings } from '../lib/settings.ts'
import { ART_SMALL, Art, Tile } from '../ui/domino.tsx'
import { GameSwitch } from '../ui/GameSwitch.tsx'
import { Icon } from '../ui/icons.tsx'
import { MatchRow } from '../ui/MatchRow.tsx'
import { NardyArt } from '../ui/nardy.tsx'
import { Shell } from '../ui/Shell.tsx'
import { Alert, Avatar, BotAvatar, Coin, LoadError, Skeleton } from '../ui/ui.tsx'

export function StakePicker(props: {
  value: Stake | null
  balance: number
  onChange: (stake: Stake) => void
}) {
  const { value, balance, onChange } = props
  // Под окном комнаты остаётся такой же выбор в лобби: общее имя смешало бы их в одну группу.
  const name = useId()
  return (
    <div className="stakes" role="radiogroup" aria-label="Ставка">
      {STAKES.map((stake) => (
        <label key={stake} className="st">
          <input
            type="radio"
            name={name}
            aria-label={`${money(stake)} монет`}
            checked={stake === value}
            disabled={stake > balance}
            onChange={() => onChange(stake)}
          />
          <span>{money(stake)}</span>
        </label>
      ))}
    </div>
  )
}

/** Ставка, которую можно поставить: желаемая или самая большая из доступных. */
export const affordable = (wanted: number, balance: number): Stake | null =>
  STAKES.findLast((s) => s <= wanted && s <= balance) ?? null

export function Lobby({ overlay }: { overlay?: ReactNode }) {
  const navigate = useNavigate()
  const me = useQuery(queries.me).data
  const matches = useInfiniteQuery(queries.matches())
  const saved = useSettings((s) => s.stake)
  const game = useSettings((s) => s.game)
  const remember = useSettings((s) => s.set)
  const [chosen, setChosen] = useState<Stake | null>(null)
  const [renewing, setRenewing] = useState(false)
  const balance = me?.balance ?? 0
  const recent = matches.data?.pages[0]?.items.slice(0, 4)
  const isNew = recent?.length === 0
  const low = balance < MIN_STAKE
  const stake = affordable(chosen ?? saved ?? (isNew ? MIN_STAKE : 250), balance)

  return (
    <Shell section="lobby" overlay={overlay}>
      <main className="main">
        <ReturnBanner />
        {me?.openRoom && !overlay && <RoomBanner {...me.openRoom} />}
        {me && me.recovery !== 'saved' && (
          <div className="al warn" role="status" style={{ alignItems: 'center', flexWrap: 'wrap' }}>
            <Icon name="alert" />
            <span style={{ flex: '1 1 220px' }}>
              <b>Создайте код восстановления.</b> Без него забытый пароль не сбросить.
            </span>
            <button type="button" className="b" onClick={() => setRenewing(true)}>
              Создать код
            </button>
          </div>
        )}
        {low && (
          <Alert kind="warn">
            На балансе {money(balance)} монет, а минимальная ставка {MIN_STAKE}. Пополните баланс или сыграйте
            с ботом без ставки.
          </Alert>
        )}
        <section className="play">
          <div className="col" style={{ gap: 24, position: 'relative', zIndex: 1 }}>
            <GameSwitch />
            <div className="col" style={{ gap: 8 }}>
              <h1>{low ? 'Монет почти нет' : isNew ? 'Первая партия' : 'Сыграем?'}</h1>
              <p style={{ color: '#DCE1FF' }}>Выберите ставку. Победитель забирает банк целиком.</p>
            </div>
            <StakePicker value={stake} balance={balance} onChange={setChosen} />
            <div className="row sp wrap">
              <span>Банк партии</span>
              <span style={{ color: 'var(--saf)', fontSize: 22 }}>
                <Coin size={26}>{money((stake ?? 0) * 2)}</Coin>
              </span>
            </div>
            {stake ? (
              <button
                type="button"
                className="b big full"
                onClick={() => {
                  remember({ stake })
                  void navigate({ to: '/search', search: { game, stake } })
                }}
              >
                Найти соперника
              </button>
            ) : (
              <Link className="b big full" to="/wallet/topup">
                Пополнить баланс
              </Link>
            )}
          </div>
          <div className={`pic ${game === 'nardy' ? 'nd' : ''}`} aria-hidden="true">
            {game === 'nardy' ? <NardyArt /> : <Art chain={ART_SMALL} cols={9} w={200} h={200} />}
          </div>
        </section>
        <Ways />
        {isNew ? (
          <section className="empty panel" style={{ padding: '32px 24px' }}>
            <div className="row" style={{ gap: 6 }}>
              <Tile a={0} b={0} width={40} />
              <Tile a={0} b={0} width={40} />
            </div>
            <h3>Здесь появятся ваши партии</h3>
            <p className="mute">
              Не играли раньше? Прочитайте правила: <Link to="/rules">домино</Link>,{' '}
              <Link to="/rules" search={{ game: 'nardy' }}>
                нарды
              </Link>
            </p>
          </section>
        ) : (
          <RecentMatches />
        )}
      </main>
      {renewing && <CodeDialog onClose={() => setRenewing(false)} />}
    </Shell>
  )
}

export function RecentMatches() {
  const matches = useInfiniteQuery(queries.matches())
  const recent = matches.data?.pages[0]?.items.slice(0, 4)
  return (
    <section className="col">
      <div className="row sp">
        <h2>Последние партии</h2>
        <Link to="/profile/history" style={{ padding: '10px 0' }}>
          Вся история
        </Link>
      </div>
      {recent ? (
        <ul>
          {recent.map((m) => (
            <MatchRow key={m.id} match={m} />
          ))}
        </ul>
      ) : matches.isError ? (
        <LoadError text={textOf(matches.error)} onRetry={() => matches.refetch()} />
      ) : (
        <ListSkeleton />
      )}
    </section>
  )
}

export const ListSkeleton = () => (
  <div className="col" aria-hidden="true">
    <Skeleton height={56} />
    <Skeleton height={56} />
    <Skeleton height={56} />
  </div>
)

function Ways() {
  const bot = usePlayBot(useSettings((s) => s.game))
  const card = (icon: 'door' | 'key' | 'bot', title: string, text: string) => (
    <>
      <i>
        <Icon name={icon} size={28} />
      </i>
      <span>
        <b>{title}</b>
        <br />
        <span className="mute sm">{text}</span>
      </span>
    </>
  )
  return (
    <>
      {bot.isError && <Alert>{textOf(bot.error)}</Alert>}
      <section className="ways" aria-label="Другие партии">
        <Link className="way" to="/room/new">
          {card('door', 'Комната для друга', 'Свой стол и код для входа')}
        </Link>
        <Link className="way" to="/room/join">
          {card('key', 'Войти по коду', 'Если друг уже открыл стол')}
        </Link>
        <button type="button" className="way" disabled={bot.isPending} onClick={() => bot.mutate()}>
          {card('bot', 'Партия с ботом', 'Тренировка без ставки')}
        </button>
      </section>
    </>
  )
}

/** Партия ещё идёт. Время считаем до поражения: остаток хода вместе с запасом. */
function ReturnBanner() {
  const { found, view, offset, finished, cancelled } = useLive()
  const active = found !== null && live.activeId() === found.matchId && !finished && !cancelled
  const now = useNow(active) + offset
  if (!active) return null
  const { game, opponent, matchId, mode } = found
  const mine = view?.matchId === matchId && view.turn === view.you
  const left = mine ? view.clock.turnEndsAt + view.clock.reserveMs[view.you] - now : null
  return (
    <div className="bnr" role="alert">
      <span className="row">
        {mode === 'bot' ? <BotAvatar /> : <Avatar id={opponent.avatarId} size={48} />}
        <span>
          <b>
            {GAME_NAME[game]} с {mode === 'bot' ? 'ботом' : opponent.nickname} ещё{' '}
            {game === 'nardy' ? 'идут' : 'идёт'}
          </b>
          <br />
          {left === null ? 'Сейчас ходит соперник' : `Вернитесь за ${clock(left)}, иначе засчитаем поражение`}
        </span>
      </span>
      <Link className="b lt" to="/match/$id" params={{ id: matchId }}>
        Вернуться за стол
      </Link>
    </div>
  )
}

/** Игрок ушёл с экрана ожидания, а комната ещё открыта. */
function RoomBanner({ code, game, stake }: NonNullable<Me['openRoom']>) {
  return (
    <div className="bnr" role="status">
      <span className="row">
        <Icon name="door" size={36} />
        <span>
          <b>Ваша комната {code} открыта</b>
          <br />
          {GAME_NAME[game]}, ставка {money(stake)}. Партия начнётся, как только друг сядет за стол
        </span>
      </span>
      <Link className="b lt" to="/room/$code" params={{ code }}>
        Вернуться в комнату
      </Link>
    </div>
  )
}

/** Пока грузится профиль. */
export function LobbyLoading() {
  return (
    <Shell section="lobby" loading>
      <main className="main" aria-busy="true" aria-label="Загружаем">
        <Skeleton height={380} radius={36} />
        <div className="ways">
          <Skeleton height={104} radius={22} />
          <Skeleton height={104} radius={22} />
          <Skeleton height={104} radius={22} />
        </div>
        <div className="col">
          <Skeleton height={30} width={240} />
          <ListSkeleton />
        </div>
      </main>
    </Shell>
  )
}
