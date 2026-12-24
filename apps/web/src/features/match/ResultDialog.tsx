import type { MatchFinished, MatchFound } from '@domino/contracts'
import { useQuery } from '@tanstack/react-query'
import { Link, useNavigate } from '@tanstack/react-router'
import type { ReactNode } from 'react'
import { queries } from '../../lib/api.ts'
import { textOf } from '../../lib/errors.ts'
import { clock, money, signed } from '../../lib/format.ts'
import { useNow } from '../../lib/hooks.ts'
import { type Pair, Tile } from '../../ui/domino.tsx'
import { Icon } from '../../ui/icons.tsx'
import { Alert, Button, CoinIcon, Dialog } from '../../ui/ui.tsx'
import { Remains } from './Hands.tsx'
import { send } from './socket.ts'
import { useLive } from './store.ts'
import { resultText } from './texts.ts'
import { usePlayBot } from './usePlayBot.ts'

type Props = {
  result: MatchFinished
  opponent: MatchFound['opponent']
  ends: null | { left: number; right: number }
}

export function ResultDialog({ result, opponent, ends }: Props) {
  const me = useQuery(queries.me).data
  const { outcome, reason, mode, you, hands, pips, delta, ratingBefore, ratingAfter } = result
  const rival = you === 0 ? 1 : 0
  const { title, note } = resultText(outcome, reason, mode, opponent)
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
  const rating =
    ratingBefore !== null && ratingAfter !== null
      ? ratingBefore === ratingAfter
        ? `Рейтинг ${money(ratingAfter)}`
        : `Рейтинг ${money(ratingBefore)} → ${money(ratingAfter)}`
      : mode === 'bot'
        ? 'Без ставки и рейтинга'
        : 'Рейтинг в комнатах не меняется'
  return (
    <Dialog label="Итог партии" wide>
      <div className="mid col" style={{ gap: 12 }}>
        <div className="row" style={{ gap: 6, justifyContent: 'center' }}>
          <Tile a={pictures[0][0]} b={pictures[0][1]} width={44} />
          <Tile a={pictures[1][0]} b={pictures[1][1]} width={44} />
        </div>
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
      <div>
        <Remains name={me?.nickname ?? 'Вы'} tiles={hands[you]} pips={pips[you]} />
        <Remains name={opponent.nickname} tiles={hands[rival]} pips={pips[rival]} />
      </div>
      <div className="col" style={{ gap: 12 }}>
        {mode === 'bot' ? <AgainBot /> : <Again result={result} opponent={opponent.nickname} />}
        <Link
          to="/profile/history/$id/fair"
          params={{ id: result.matchId }}
          className="row"
          style={{ gap: 8, justifyContent: 'center', minHeight: 44 }}
        >
          <Icon name="shield" size={20} />
          Проверить раздачу
        </Link>
      </div>
    </Dialog>
  )
}

const ToLobby = () => (
  <Link className="b out" to="/lobby">
    В лобби
  </Link>
)

function AgainBot() {
  const play = usePlayBot()
  return (
    <>
      {play.isError && <Alert>{textOf(play.error)}</Alert>}
      <Button
        className="big full"
        busy={play.isPending}
        busyLabel="Садимся за стол"
        onClick={() => play.mutate()}
      >
        Ещё партия с ботом
      </Button>
      <ToLobby />
    </>
  )
}

/** Нижний блок итога: меняется вместе с состоянием реванша. */
function Again({ result, opponent }: { result: MatchFinished; opponent: string }) {
  const { matchId, stake, you, mode } = result
  const navigate = useNavigate()
  const balance = useQuery(queries.me).data?.balance ?? 0
  const rematch = useLive((s) => (s.rematch?.matchId === matchId ? s.rematch : null))
  const offset = useLive((s) => s.offset)
  const now = useNow(rematch !== null && rematch.status !== 'closed') + offset
  const left = <span className="num">{clock((rematch?.expiresAt ?? now) - now)}</span>

  const search = () =>
    balance >= stake ? navigate({ to: '/search', search: { stake } }) : navigate({ to: '/lobby' })
  const closed = (note: ReactNode) => (
    <>
      {note}
      <Button className="big full" onClick={search}>
        Другой соперник, ставка {money(stake)}
      </Button>
      <ToLobby />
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
          <Link className="b big full" to="/wallet/topup">
            Пополнить баланс
          </Link>
          <ToLobby />
        </>
      )
    }
    if (rematch.reason === 'opponent_unavailable') {
      return closed(
        <Alert kind="info" icon="door">
          Соперник не может сыграть ещё.
        </Alert>,
      )
    }
    if (rematch.reason === 'expired') return closed(<Alert kind="info">Время на реванш вышло.</Alert>)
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
          <ToLobby />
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
          <ToLobby />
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
        <ToLobby />
      ) : (
        <div className="acts">
          <button type="button" className="b out" onClick={search}>
            Другой соперник
          </button>
          <ToLobby />
        </div>
      )}
    </>
  )
}
