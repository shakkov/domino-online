import { type Me, MIN_STAKE, SIGNUP_BONUS, type Stake } from '@domino/contracts'
import { useInfiniteQuery, useQuery } from '@tanstack/react-query'
import { Link, useNavigate, useSearch } from '@tanstack/react-router'
import { type ReactNode, useState } from 'react'
import { CodeDialog as AdCodeDialog, ConsentDialog, LobbyAd, LobbyCode } from '../features/ads/AdLayer.tsx'
import { foreignLoaded } from '../features/ads/foreign.ts'
import { live, useLive } from '../features/match/store.ts'
import { GAME_NAME } from '../features/match/texts.ts'
import { usePlayBot } from '../features/match/usePlayBot.ts'
import { PlusNews } from '../features/plus/PlusNews.tsx'
import { PlusStrip, PlusStripWait } from '../features/plus/PlusStrip.tsx'
import { CodeDialog } from '../features/profile/recovery.tsx'
import { Relief } from '../features/progress/relief.tsx'
import { SeasonEnd } from '../features/progress/SeasonEnd.tsx'
import { SeasonStrip, SeasonWait } from '../features/progress/SeasonStrip.tsx'
import { Today, TodayWait } from '../features/progress/Today.tsx'
import { ShopStrip, StripWait } from '../features/shop/ShopStrip.tsx'
import { Doors } from '../features/stake/Doors.tsx'
import { OwnStake, StakePicker } from '../features/stake/StakePicker.tsx'
import { isReady, type StakeStart, useStake } from '../features/stake/stake.ts'
import { queries, waits } from '../lib/api.ts'
import { textOf } from '../lib/errors.ts'
import { clock, money } from '../lib/format.ts'
import { useNow } from '../lib/hooks.ts'
import { MATCH_ROW } from '../lib/samples.ts'
import { noCodeSeen, seeking } from '../lib/session.ts'
import { useSettings } from '../lib/settings.ts'
import { NoMatchesArt } from '../ui/brand.tsx'
import { Ghost } from '../ui/Ghost.tsx'
import { Icon } from '../ui/icons.tsx'
import { MatchRow } from '../ui/MatchRow.tsx'
import { Shell } from '../ui/Shell.tsx'
import { Alert, Avatar, BotAvatar, Button, Coin, LoadError } from '../ui/ui.tsx'

/** С чего открыть выбор ставки: сумма из ссылки, прошлый выбор или обычная ставка. */
function startStake(linked: number | undefined, balance: number, usual: number): StakeStart {
  if (linked !== undefined) return { stake: linked, own: !isReady(linked) }
  const { own, ownStake, stake } = useSettings.getState()
  if (own && ownStake) return { stake: ownStake, own: ownStake <= balance }
  return { stake: stake ?? usual, own: false }
}

export function Lobby({ overlay }: { overlay?: ReactNode }) {
  const me = useQuery(queries.me).data
  const matches = useInfiniteQuery(queries.matches())
  const linked = useSearch({ strict: false }).stake
  const [renewing, setRenewing] = useState(false)
  const unfinished = useUnfinished()
  const balance = me?.balance ?? 0
  const consent = useSettings((s) => s.adConsent)
  // О cookies спрашиваем до первого показа, а не при первом входе.
  const asks = !!me?.ads?.frame && me.ads.free === 0 && consent === null
  const adCode = useSettings((s) => s.adCode)
  const asksCode = !!me?.ads?.codes && adCode === null
  const navigate = useNavigate()
  const isNew = matches.data?.pages[0]?.items.length === 0
  return (
    <Shell section="lobby" overlay={overlay}>
      <main className="lm">
        <section className="lb">
          <div>
            <ReturnBanner />
            {me?.openRoom && !overlay && <RoomBanner {...me.openRoom} />}
            {me && me.recovery !== 'saved' && (
              // Код и пароль показываем только там, где нет чужого кода.
              <NoCode
                onCreate={() =>
                  foreignLoaded() ? void navigate({ to: '/profile/settings' }) : setRenewing(true)
                }
              />
            )}
            {!unfinished && <Relief />}
            <h1>Во что сыграем?</h1>
            <Doors />
            <Seek
              key={linked}
              balance={balance}
              start={startStake(linked, balance, isNew ? MIN_STAKE : 250)}
            />
          </div>
        </section>
        <div className="main">
          <Today />
          {me &&
            !unfinished &&
            balance >= MIN_STAKE &&
            !isNew &&
            // Новичку полосу не показываем, а кто новичок, знаем только по списку партий.
            (matches.data ? <PlusStrip me={me} /> : waits(matches) && <PlusStripWait />)}
          <SeasonStrip />
          <Ways />
          {!unfinished && balance >= MIN_STAKE && <ShopStrip />}
          {isNew ? (
            <section className="empty panel" style={{ padding: '32px 24px' }}>
              <NoMatchesArt tile={40} checker={64} />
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
          <LobbyAd />
          <LobbyCode calm={!unfinished && !overlay && !renewing} />
        </div>
      </main>
      {renewing && <CodeDialog onClose={() => setRenewing(false)} />}
      {!unfinished && !overlay && !renewing && (
        <SeasonEnd after={<PlusNews after={asks ? <ConsentDialog /> : asksCode && <AdCodeDialog />} />} />
      )}
    </Shell>
  )
}

/** Ставка, банк и поиск. */
function Seek({ balance, start }: { balance: number; start: StakeStart }) {
  const navigate = useNavigate()
  const choice = useStake(balance, start)
  const { value, own, low } = choice
  const bot = usePlayBot(useSettings((s) => s.game))
  const search = (stake: Stake) => {
    const { game, set } = useSettings.getState()
    set(own ? { own, ownStake: stake } : { own, stake })
    void navigate({ to: '/search', search: { game, stake }, state: { seek: seeking.start() } })
  }
  return (
    <div className="lk" data-stake>
      <div className="col" style={{ gap: 10 }}>
        <b>Ставка</b>
        <StakePicker choice={choice} />
      </div>
      {own && <OwnStake choice={choice} hint=". С готовой ставкой соперник обычно находится быстрее." />}
      <div className="bk">
        <span className="sm">Банк партии</span>
        <span style={{ color: 'var(--saf)', fontSize: 24 }}>
          <Coin size={26}>{value ? money(value * 2) : low ? 0 : '—'}</Coin>
        </span>
      </div>
      {low ? (
        <Button className="big full" busy={bot.isPending} busyLabel="Садимся" onClick={() => bot.mutate()}>
          Сыграть с ботом
        </Button>
      ) : (
        <button
          type="button"
          className="b big full"
          disabled={value === null}
          onClick={() => value && search(value)}
        >
          Найти соперника
        </button>
      )}
    </div>
  )
}

/** Сколько последних партий видно в лобби и кабинете. */
const RECENT = 4

export function RecentMatches() {
  const matches = useInfiniteQuery(queries.matches())
  const recent = matches.data?.pages[0]?.items.slice(0, RECENT)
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
        <MatchesWait rows={RECENT} />
      )}
    </section>
  )
}

export const MatchesWait = ({ rows }: { rows: number }) => (
  <Ghost>
    <ul>
      {Array.from({ length: rows }, (_, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: строки одинаковые
        <MatchRow key={i} match={MATCH_ROW} />
      ))}
    </ul>
  </Ghost>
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

/** Партия, из которой игрок вышел, не доиграв. */
const useUnfinished = () =>
  useLive((s) =>
    s.found && live.activeId() === s.found.matchId && !s.finished && !s.cancelled ? s.found : null,
  )

/** Партия ещё идёт. Время считаем до поражения: остаток хода вместе с запасом. */
function ReturnBanner() {
  const { view, offset } = useLive()
  const found = useUnfinished()
  const now = useNow(found !== null) + offset
  if (!found) return null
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
const NoCode = ({ onCreate }: { onCreate?: () => void }) => (
  <div className="al warn" role="status" style={{ alignItems: 'center', flexWrap: 'wrap' }}>
    <Icon name="alert" />
    <span style={{ flex: '1 1 220px' }}>
      <b>Создайте код восстановления.</b> Без него забытый пароль не сбросить.
    </span>
    <button type="button" className="b" onClick={onCreate}>
      Создать код
    </button>
  </div>
)

export function LobbyLoading() {
  return (
    <Shell section="lobby">
      <main className="lm">
        <section className="lb">
          <div>
            {noCodeSeen.get() === 1 && (
              <Ghost>
                <NoCode />
              </Ghost>
            )}
            <h1>Во что сыграем?</h1>
            <div className="ld">
              <div className="sk door" />
              <div className="sk door" />
            </div>
            <Ghost>
              <Seek balance={SIGNUP_BONUS} start={{ stake: 250, own: false }} />
            </Ghost>
          </div>
        </section>
        <div className="main">
          <TodayWait />
          <PlusStripWait />
          <SeasonWait />
          <Ways />
          <StripWait />
          <RecentMatches />
        </div>
      </main>
    </Shell>
  )
}
