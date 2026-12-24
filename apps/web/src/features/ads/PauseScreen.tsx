import type { RematchCloseReason } from '@domino/contracts'
import { useQuery } from '@tanstack/react-query'
import { useNavigate, useRouterState } from '@tanstack/react-router'
import { useEffect } from 'react'
import { queries } from '../../lib/api.ts'
import { clock, money } from '../../lib/format.ts'
import { useNow } from '../../lib/hooks.ts'
import { seeking } from '../../lib/session.ts'
import { useSettings } from '../../lib/settings.ts'
import { FramedAvatar, Stage } from '../../ui/ui.tsx'
import { comeBack, loseRematch, send } from '../match/socket.ts'
import { live, useLive } from '../match/store.ts'
import { affordable } from '../stake/stake.ts'
import { FullDialog } from './FullDialog.tsx'

const LOST: Partial<Record<RematchCloseReason, [title: string, note: string]>> = {
  own_late: ['Реванш не начался', 'Время на возвращение вышло.'],
  own_funds: ['Реванш не начался', 'На ставку уже не хватает монет.'],
}

/** Столько после срока ждём ответ сервера, прежде чем решить сами. */
const LATE_MS = 2_000

/** Реванш согласован, реклама закрыта: ждём соперника или говорим, что он не вернулся. */
export function PauseScreen() {
  const pause = useLive((s) => s.pause)
  const navigate = useNavigate()
  const inLobby = useRouterState({ select: (s) => s.location.pathname === '/lobby' })
  const matchId = pause?.matchId
  const over = pause === null || pause.lost !== null
  // Ушёл в лобби по логотипу: соперник ждать не должен.
  useEffect(() => {
    if (!inLobby || !matchId) return
    if (!over) void send('rematch:decline', { matchId })
    live.set({ pause: null })
  }, [inLobby, matchId, over])
  if (!pause || inLobby) return null
  const toLobby = () => void navigate({ to: '/lobby' })
  return (
    <FullDialog label="Реванш">
      <Stage className="beside" onClose={toLobby}>
        {pause.lost ? (
          <Lost reason={pause.lost} stake={pause.stake} toLobby={toLobby} />
        ) : (
          <Waiting {...pause} toLobby={toLobby} />
        )}
      </Stage>
    </FullDialog>
  )
}

function Rival({ faded }: { faded?: boolean }) {
  const found = useLive((s) => s.found)
  const look = found?.looks[found.you === 0 ? 1 : 0]
  return (
    <div style={faded ? { opacity: 0.55 } : undefined}>
      <FramedAvatar id={found?.opponent.avatarId ?? 0} frame={look?.frame ?? 'none'} size={108} />
    </div>
  )
}

type WaitingProps = { matchId: string; stake: number; until: number; ready: boolean; toLobby: () => void }
function Waiting({ matchId, stake, until, ready, toLobby }: WaitingProps) {
  const now = useNow() + useLive((s) => s.offset)
  const left = clock(until - now)
  // Ответ сервера мог потеряться вместе со связью: после срока ждать уже нечего.
  const over = now > until + LATE_MS
  useEffect(() => {
    if (over) loseRematch(matchId)
  }, [over, matchId])
  return (
    <>
      <Rival />
      <div role="status">
        <h1>{ready ? 'Соперник скоро вернётся' : 'Реванш согласован'}</h1>
      </div>
      <p className="mute num" style={{ fontSize: 18 }}>
        Ждём {ready ? '' : 'вас '}не дольше {left}
      </p>
      <p className="mute" style={{ maxWidth: 420 }}>
        Оба согласны на реванш, ставка {money(stake)}. Монеты спишутся, когда начнётся партия.
      </p>
      {!ready && (
        <button type="button" className="b big" onClick={() => void comeBack(matchId)}>
          Я готов
        </button>
      )}
      <button type="button" className="b dk" onClick={toLobby}>
        Отказаться и уйти
      </button>
    </>
  )
}

function Lost({
  reason,
  stake,
  toLobby,
}: {
  reason: RematchCloseReason
  stake: number
  toLobby: () => void
}) {
  const navigate = useNavigate()
  const balance = useQuery(queries.me).data?.balance ?? 0
  const game = useLive((s) => s.found?.game)
  const chosen = useSettings((s) => s.game)
  const next = balance >= stake ? stake : affordable(balance, balance)
  const [title, note] = LOST[reason] ?? ['Соперник не вернулся', '']
  return (
    <>
      <Rival faded />
      <div role="status">
        <h1>{title}</h1>
      </div>
      <p className="mute">
        {note} Ставка не списана, на счёте {money(balance)}.
      </p>
      <div className="row wrap">
        {next && (
          <button
            type="button"
            className="b big"
            onClick={() => {
              live.set({ pause: null })
              void navigate({
                to: '/search',
                search: { game: game ?? chosen, stake: next },
                state: { seek: seeking.start() },
              })
            }}
          >
            Новая игра
          </button>
        )}
        <button type="button" className="b out lt2" onClick={toLobby}>
          В лобби
        </button>
      </div>
    </>
  )
}
