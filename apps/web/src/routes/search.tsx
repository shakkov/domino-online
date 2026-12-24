import type { ErrorCode, Game, Stake } from '@domino/contracts'
import { useQuery } from '@tanstack/react-query'
import { getRouteApi, Link, useNavigate } from '@tanstack/react-router'
import { useEffect, useState } from 'react'
import { send } from '../features/match/socket.ts'
import { live, useLive } from '../features/match/store.ts'
import { GAME_FULL, GAME_NAME } from '../features/match/texts.ts'
import { usePlayBot } from '../features/match/usePlayBot.ts'
import { queries } from '../lib/api.ts'
import { errorText, textOf } from '../lib/errors.ts'
import { clock, money } from '../lib/format.ts'
import { useNow } from '../lib/hooks.ts'
import { toast } from '../lib/toast.ts'
import { Alert, Avatar, Button, Stage } from '../ui/ui.tsx'

const route = getRouteApi('/app/search')

export function Search() {
  const { game, stake }: { game: Game; stake: number } = route.useSearch()
  const navigate = useNavigate()
  const me = useQuery(queries.me).data
  const online = useLive((s) => s.online)
  const offlineSince = useLive((s) => s.offlineSince)
  const queue = useLive((s) => (s.queue && s.queue.stake === stake && s.queue.game === game ? s.queue : null))
  const [startedAt] = useState(Date.now)
  const now = useNow()
  const bot = usePlayBot(game)

  // После обрыва сервер забывает об очереди, поэтому встаём в неё при каждом подключении.
  useEffect(() => {
    if (!online) return
    let gone = false
    const join = async (): Promise<ErrorCode | null> => {
      const queued = await send('queue:join', { game, stake: stake as Stake })
      const { found } = live.get()
      if (gone || queued !== 'ALREADY_IN_MATCH' || found?.mode !== 'bot') return queued
      // Тренировка без ставки поиску не мешает: заканчиваем её и ищем дальше.
      await send('match:resign', { matchId: found.matchId })
      return gone ? null : send('queue:join', { game, stake: stake as Stake })
    }
    const start = async (): Promise<void> => {
      const code = await join()
      if (gone || !code) return
      // Сервер не ответил или занят: без повтора поиск на экране шёл бы, а игрока в очереди не было.
      if (code === 'INTERNAL' || code === 'RATE_LIMITED') {
        await new Promise((r) => setTimeout(r, 2000))
        return gone ? undefined : start()
      }
      toast('alert', errorText(code))
      void navigate({ to: '/lobby' })
    }
    void start()
    return () => {
      gone = true
    }
  }, [online, game, stake, navigate])
  useEffect(
    () => () => {
      void send('queue:leave', {})
      live.set({ queue: null })
    },
    [],
  )
  // Поиск закончился без партии: не хватило монет или его отменили в другой вкладке.
  const left = queue?.state === 'left'
  const reason = queue?.code
  useEffect(() => {
    if (!left) return
    const timer = setTimeout(() => {
      if (reason) toast('alert', errorText(reason))
      void navigate({ to: '/lobby' })
    }, 500)
    return () => clearTimeout(timer)
  }, [left, reason, navigate])

  const waited = queue ? queue.waitedMs + now - queue.receivedAt : now - startedAt
  const time = clock(Math.floor(Math.max(0, waited) / 1000) * 1000)
  const range = queue?.range && `${queue.range[0]}–${queue.range[1]}`
  const cancel = () => navigate({ to: '/lobby' })
  const orb = (
    <div className="orb">
      <b />
      <b />
      <u />
      <Avatar id={me?.avatarId ?? 0} size={120} />
    </div>
  )
  const others = (queue?.others ?? []).filter((o) => o.stake <= (me?.balance ?? 0)).slice(0, 3)
  const elsewhere = others.length > 0 && (
    <section className="col" style={{ gap: 10, width: '100%', maxWidth: 360 }} aria-live="polite">
      <p>Сейчас ждут соперника здесь:</p>
      {others.map((o) => (
        <Link key={`${o.game}:${o.stake}`} className="b lt full" to="/search" search={o} replace>
          {GAME_NAME[o.game]}, ставка {money(o.stake)}
        </Link>
      ))}
    </section>
  )
  if (!online && now - (offlineSince ?? startedAt) > 1000) {
    return (
      <Stage onClose={cancel}>
        {orb}
        <div className="col" style={{ gap: 8, maxWidth: 520 }} role="status">
          <h1>Подключаемся к серверу</h1>
          <p className="mute">Поиск продолжится сам, как только появится связь.</p>
        </div>
        <Link className="b dk" to="/lobby">
          Отменить поиск
        </Link>
      </Stage>
    )
  }
  if (queue?.state === 'slow') {
    return (
      <Stage onClose={cancel}>
        {orb}
        <div className="col" style={{ gap: 8, maxWidth: 520 }}>
          <h1>Пока никого рядом</h1>
          <p className="mute num">
            {GAME_FULL[game]} · {time} · {range ? `расширили рейтинг до ${range}` : 'ищем с любым рейтингом'}.
            Поиск продолжается.
          </p>
        </div>
        {elsewhere}
        {bot.isError && <Alert>{textOf(bot.error)}</Alert>}
        <div className="col" style={{ gap: 10, width: '100%', maxWidth: 360 }}>
          <Link className="b lt full" to="/lobby">
            Сменить ставку
          </Link>
          <Button className="dk full" busy={bot.isPending} onClick={() => bot.mutate()}>
            Сыграть с ботом без ставки
          </Button>
          <Link className="b dk full" to="/lobby">
            Отменить поиск
          </Link>
        </div>
      </Stage>
    )
  }
  return (
    <Stage onClose={cancel}>
      {orb}
      <div className="col" style={{ gap: 8 }}>
        <h1>Ищем соперника</h1>
        <p className="mute num">
          {GAME_FULL[game]} · ставка {money(stake)}
          {range && (
            <>
              {' · '}
              <span style={{ whiteSpace: 'nowrap' }}>рейтинг {range}</span>
            </>
          )}{' '}
          · {time}
        </p>
      </div>
      {elsewhere}
      <Link className="b dk" to="/lobby">
        Отменить поиск
      </Link>
    </Stage>
  )
}
