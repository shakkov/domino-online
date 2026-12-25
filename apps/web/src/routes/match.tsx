import { useQuery } from '@tanstack/react-query'
import { getRouteApi, useNavigate } from '@tanstack/react-router'
import { useEffect, useState } from 'react'
import { FoundScreen } from '../features/match/FoundScreen.tsx'
import { CancelledDialog, GameScreen } from '../features/match/GameScreen.tsx'
import { send } from '../features/match/socket.ts'
import { live, useLive } from '../features/match/store.ts'
import { useHoldToasts } from '../features/progress/rewards.ts'
import { queries } from '../lib/api.ts'
import { useNow } from '../lib/hooks.ts'
import { Stage } from '../ui/ui.tsx'

const route = getRouteApi('/app/match/$id')

export function Match() {
  const { id } = route.useParams()
  return <Table key={id} id={id} />
}

function Table({ id }: { id: string }) {
  const navigate = useNavigate()
  const found = useLive((s) => (s.found?.matchId === id ? s.found : null))
  const cancelled = useLive((s) => (s.cancelled?.matchId === id ? s.cancelled : null))
  const offset = useLive((s) => s.offset)
  const [seated, setSeated] = useState(false)
  // Награды не закрывают стол: ждут итога, а после него окна нового уровня.
  useHoldToasts(
    !useLive((s) => s.finished?.matchId === id && s.progress?.matchId === id && s.levelUp === null),
  )
  const waiting = found !== null && !seated
  const now = useNow(waiting, 100) + offset

  // Ушли с экрана итога: соперник не должен ждать ответа на реванш.
  useEffect(
    () => () => {
      const { rematch } = live.get()
      if (rematch?.matchId === id && rematch.status !== 'closed')
        void send('rematch:decline', { matchId: id })
    },
    [id],
  )
  const early = found !== null && now < found.startsAt
  useEffect(() => {
    if (found && !early) setSeated(true)
  }, [found, early])

  if (found && !cancelled && waiting && early)
    return (
      <FoundScreen
        found={found}
        onSit={() => setSeated(true)}
        // Партия уже создана: в лобби о ней напомнит плашка с отсчётом.
        onClose={() => void navigate({ to: '/lobby' })}
      />
    )
  if (found) return <GameScreen found={found} />
  if (cancelled) {
    return (
      <Stage>
        <CancelledDialog refund={cancelled.refund} />
      </Stage>
    )
  }
  return <Joining id={id} />
}

/** Страницу открыли заново. Идущую партию пришлёт сокет, законченная лежит в истории. */
function Joining({ id }: { id: string }) {
  const navigate = useNavigate()
  const me = useQuery(queries.me).data
  const active = me?.activeMatchId === id
  useEffect(() => {
    const timer = setTimeout(
      () => void navigate({ to: '/profile/history/$id', params: { id }, replace: true }),
      active ? 10_000 : 1_500,
    )
    return () => clearTimeout(timer)
  }, [active, id, navigate])
  return <Returning />
}

export const Returning = () => (
  <Stage>
    <span className="spin" />
    <p role="status">Возвращаем вас за стол</p>
  </Stage>
)
