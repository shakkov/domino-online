import type { Game, MatchFinished, MatchFound } from '@domino/contracts'
import { useQuery } from '@tanstack/react-query'
import { Link, useNavigate } from '@tanstack/react-router'
import type { ReactNode } from 'react'
import { queries } from '../../lib/api.ts'
import { textOf } from '../../lib/errors.ts'
import { clock, money, signed } from '../../lib/format.ts'
import { useNow } from '../../lib/hooks.ts'
import { seeking } from '../../lib/session.ts'
import { type Pair, Tile } from '../../ui/domino.tsx'
import { Icon } from '../../ui/icons.tsx'
import { BorneOff, DicePlate } from '../../ui/nardy.tsx'
import { Alert, Button, CoinIcon, Dialog, Nick, PlusMark } from '../../ui/ui.tsx'
import { AdLink } from '../ads/AdLayer.tsx'
import { type Goal, showAd, usePreparedAd } from '../ads/ads.ts'
import { useAnalysis } from '../plus/plus.ts'
import { Earned } from '../progress/Earned.tsx'
import { EarnButton } from '../progress/relief.tsx'
import { affordable } from '../stake/stake.ts'
import { Remains } from './domino/Hands.tsx'
import { send } from './socket.ts'
import { live, useLive } from './store.ts'
import { resultText } from './texts.ts'
import { usePlayBot } from './usePlayBot.ts'

type Props = {
  result: MatchFinished
  opponent: MatchFound['opponent']
  ends: null | { left: number; right: number }
  /** Сколько прошло после конца партии. */
  waited: number
}

/** Уход с итога: соперник больше не ждёт реванша, потом реклама, если она положена, потом новый экран. */
async function leave(matchId: string, goal: Goal, go: () => void) {
  const { rematch } = live.get()
  if (rematch?.matchId === matchId && rematch.status !== 'closed') void send('rematch:decline', { matchId })
  if ((await showAd(matchId, goal)) !== 'stopped') go()
}

export function ResultDialog({ result, opponent, ends, waited }: Props) {
  usePreparedAd()
  const me = useQuery(queries.me).data
  const { outcome, mode, you, delta, ratingBefore, ratingAfter, unratedReason } = result
  const rival = you === 0 ? 1 : 0
  const { title, note } = resultText(result, opponent)
  const nardy = result.game === 'nardy'
  const rating = unratedReason
    ? 'Рейтинг не изменился'
    : ratingBefore !== null && ratingAfter !== null
      ? ratingBefore === ratingAfter
        ? `Рейтинг ${money(ratingAfter)}`
        : `Рейтинг ${money(ratingBefore)} → ${money(ratingAfter)}`
      : mode === 'bot'
        ? 'Без ставки и рейтинга'
        : 'Рейтинг в комнатах не меняется'
  return (
    <Dialog label="Итог партии" wide>
      <div className="mid col" style={{ gap: 12 }}>
        {nardy ? (
          <DicePlate values={outcome === 'win' ? [6, 6] : outcome === 'draw' ? [3, 3] : [1, 2]} />
        ) : (
          <Bones result={result} ends={ends} />
        )}
        <h1>{title}</h1>
        <p className="mute">{note}</p>
        <div className="row wrap" style={{ justifyContent: 'center', gap: 10 }}>
          {mode !== 'bot' && (
            <span className={`tag ${outcome === 'win' ? 's' : 'n'}`} style={{ height: 40, fontSize: 18 }}>
              <CoinIcon size={22} />
              {signed(delta)}
            </span>
          )}
          <span className="tag n num" style={{ height: 40, fontSize: 15 }}>
            {rating}
          </span>
        </div>
      </div>
      <Earned matchId={result.matchId} waited={waited} />
      <div>
        {result.game === 'nardy' ? (
          <>
            <BorneOff name={me?.nickname ?? 'Вы'} off={result.off[you]} />
            <BorneOff name={<Nick of={opponent} />} off={result.off[rival]} rival />
          </>
        ) : (
          <>
            <Remains name={me?.nickname ?? 'Вы'} tiles={result.hands[you]} pips={result.pips[you]} />
            <Remains name={<Nick of={opponent} />} tiles={result.hands[rival]} pips={result.pips[rival]} />
          </>
        )}
      </div>
      <div className="col" style={{ gap: 12 }}>
        {mode === 'bot' ? (
          <AgainBot game={result.game} matchId={result.matchId} />
        ) : (
          <Again result={result} opponent={opponent.nickname} />
        )}
        <Link
          to="/profile/history/$id/fair"
          params={{ id: result.matchId }}
          className="row"
          style={{ gap: 8, justifyContent: 'center', minHeight: 44 }}
        >
          <Icon name="shield" size={20} />
          {nardy ? 'Проверить броски' : 'Проверить раздачу'}
        </Link>
        <AnalysisLink id={result.matchId} />
      </div>
      <AdLink />
    </Dialog>
  )
}

function AnalysisLink({ id }: { id: string }) {
  const analysis = useAnalysis(id)
  const plus = useQuery(queries.me).data?.plus.active
  if (!plus) {
    return (
      <Link
        to="/profile/history/$id/analysis"
        params={{ id }}
        className="row"
        style={{ gap: 8, justifyContent: 'center', minHeight: 44 }}
      >
        <PlusMark size={22} />
        Разобрать партию
      </Link>
    )
  }
  return (
    <button
      type="button"
      className="link row"
      style={{ gap: 8, justifyContent: 'center', minHeight: 44 }}
      disabled={analysis.isPending}
      onClick={() => analysis.mutate()}
    >
      <Icon name="chart" size={20} />
      Разобрать партию
    </button>
  )
}

function Bones({ result: { outcome, reason }, ends }: Pick<Props, 'result' | 'ends'>) {
  const pictures: [Pair, Pair] =
    reason === 'blocked' && ends
      ? [
          [ends.left, ends.left],
          [ends.right, ends.right],
        ]
      : outcome === 'win'
        ? [
            [6, 6],
            [6, 6],
          ]
        : [
            [0, 0],
            [1, 0],
          ]
  return (
    <div className="row" style={{ gap: 6, justifyContent: 'center' }}>
      <Tile a={pictures[0][0]} b={pictures[0][1]} width={44} />
      <Tile a={pictures[1][0]} b={pictures[1][1]} width={44} />
    </div>
  )
}

function ToLobby({ matchId }: { matchId: string }) {
  const navigate = useNavigate()
  return (
    <Link
      className="b out"
      to="/lobby"
      onClick={(e) => {
        e.preventDefault()
        void leave(matchId, 'lobby', () => void navigate({ to: '/lobby' }))
      }}
    >
      В лобби
    </Link>
  )
}

function AgainBot({ game, matchId }: { game: Game; matchId: string }) {
  const play = usePlayBot(game)
  return (
    <>
      {play.isError && <Alert>{textOf(play.error)}</Alert>}
      <Button
        className="big full"
        busy={play.isPending}
        busyLabel="Садимся за стол"
        onClick={() => leave(matchId, 'bot', () => play.mutate())}
      >
        Ещё партия с ботом
      </Button>
      <ToLobby matchId={matchId} />
    </>
  )
}

/** Нижний блок итога: меняется вместе с состоянием реванша. */
function Again({ result, opponent }: { result: MatchFinished; opponent: string }) {
  const { matchId, game, stake, you, mode } = result
  const navigate = useNavigate()
  const balance = useQuery(queries.me).data?.balance ?? 0
  const rematch = useLive((s) => (s.rematch?.matchId === matchId ? s.rematch : null))
  const offset = useLive((s) => s.offset)
  const now = useNow(rematch !== null && rematch.status !== 'closed') + offset
  const left = <span className="num">{clock((rematch?.expiresAt ?? now) - now)}</span>

  // Прежняя ставка, а если на неё уже не хватает, то самая большая из готовых.
  const next = balance >= stake ? stake : affordable(balance, balance)
  const search = () =>
    next
      ? leave(
          matchId,
          'search',
          () =>
            void navigate({ to: '/search', search: { game, stake: next }, state: { seek: seeking.start() } }),
        )
      : leave(matchId, 'lobby', () => void navigate({ to: '/lobby' }))
  const closed = (note: ReactNode) => (
    <>
      {note}
      <Button className="big full" onClick={search}>
        {next ? `Другой соперник, ставка ${money(next)}` : 'Другая партия'}
      </Button>
      <ToLobby matchId={matchId} />
    </>
  )

  if (!rematch) return closed(null)
  if (rematch.status === 'closed') {
    if (rematch.reason === 'own_funds') {
      return (
        <>
          <Alert kind="warn">
            Для реванша нужно {money(stake)} монет, а на счёте {money(balance)}.
          </Alert>
          {next ? (
            <Button className="big full" onClick={search}>
              Найти партию со ставкой {money(next)}
            </Button>
          ) : (
            <EarnButton />
          )}
          <ToLobby matchId={matchId} />
        </>
      )
    }
    if (rematch.reason === 'opponent_unavailable' || rematch.reason === 'opponent_late') {
      return closed(
        <Alert kind="info" icon="door">
          Соперник не может сыграть ещё.
        </Alert>,
      )
    }
    if (rematch.reason === 'expired' || rematch.reason === 'own_late')
      return closed(<Alert kind="info">Время на реванш вышло.</Alert>)
    if (rematch.reason === 'declined' && rematch.by !== you) {
      return closed(<Alert kind="info">Соперник не хочет играть реванш.</Alert>)
    }
    return closed(null)
  }
  if (rematch.status === 'offered' && rematch.by === you) {
    return (
      <>
        <button type="button" className="b big full" disabled aria-busy="true">
          <span className="spin" />
          Ждём ответ, {left}
        </button>
        <div className="acts">
          <button type="button" className="b out" onClick={() => send('rematch:cancel', { matchId })}>
            Отменить
          </button>
          <ToLobby matchId={matchId} />
        </div>
      </>
    )
  }
  if (rematch.status === 'offered') {
    return (
      <>
        <Alert kind="info" icon="swap">
          <b>{opponent} предлагает реванш.</b> Ставка {money(stake)}, на ответ {left}
        </Alert>
        <Button className="big full" onClick={() => send('rematch:offer', { matchId })}>
          Играть реванш
        </Button>
        <div className="acts">
          <button type="button" className="b out" onClick={() => send('rematch:decline', { matchId })}>
            Отказаться
          </button>
          <ToLobby matchId={matchId} />
        </div>
      </>
    )
  }
  return (
    <>
      <Button className="big full" onClick={() => send('rematch:offer', { matchId })}>
        Реванш, ставка {money(stake)}
      </Button>
      {mode === 'room' ? (
        <ToLobby matchId={matchId} />
      ) : (
        <div className="acts">
          <button type="button" className="b out" onClick={search}>
            Другой соперник
          </button>
          <ToLobby matchId={matchId} />
        </div>
      )}
    </>
  )
}
