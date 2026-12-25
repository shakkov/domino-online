import type { ErrorCode, MatchFound, PlayerView, Presence } from '@domino/contracts'
import type { ReactNode } from 'react'
import { clock, money } from '../../lib/format.ts'
import { BotAvatar, FramedAvatar, Level, PlusMark } from '../../ui/ui.tsx'
import { Chat } from './Chat.tsx'

export const LOW_MS = 10_000

/** Что стол каждой игры получает от общего экрана партии. */
export type TableProps<V extends PlayerView> = {
  found: MatchFound
  view: V | null
  /** Время сервера. */
  now: number
  over: boolean
  blocked: boolean
  /** Связь соперника, если о ней что-то известно. */
  presence: Presence | null
}

type ClockProps = {
  view: PlayerView | null
  seat: 0 | 1
  now: number
  startsAt: number
  over: boolean
  /** Отсчёт до возврата соперника вместо времени хода. */
  instead: number | null
}

export function TurnClock({ view, seat, now, startsAt, over, instead }: ClockProps) {
  const reserve = view?.clock.reserveMs[seat] ?? 120_000
  const active = !over && view?.turn === seat && now >= startsAt
  const left = active ? view.clock.turnEndsAt - now : 30_000
  const spent = Math.max(0, -left)
  const low = (active && left <= LOW_MS) || instead !== null
  return (
    <div className={`tm ${low ? 'low' : active ? 'on' : ''} ${spent > 0 ? 'spend' : ''}`}>
      {clock(instead ?? Math.min(30_000, left))}
      <small>запас {clock(reserve - spent)}</small>
    </div>
  )
}

type RivalProps = {
  table: TableProps<PlayerView>
  note?: string | null
  /** Кости соперника между именем и часами. */
  children?: ReactNode
}

export function RivalBar({ table, note, children }: RivalProps) {
  const { found, view, now, over, presence } = table
  const { opponent, mode, you } = found
  const bot = mode === 'bot'
  const { frame, level } = found.looks[you === 0 ? 1 : 0]
  const waiting = !over && presence?.returnBy && !presence.online ? presence.returnBy - now : null
  return (
    <section className="pl" aria-label="Соперник">
      {bot ? <BotAvatar /> : <FramedAvatar id={opponent.avatarId} frame={frame} size={48} />}
      <div className="rv">
        <div className="nm" title={opponent.nickname}>
          <span>{opponent.nickname}</span>
          {level && <Level n={level} size={24} />}
          {opponent.plus && <PlusMark size={20} />}
        </div>
        <div className="sm num">
          {waiting !== null ? 'Нет связи' : (note ?? (bot ? 'Тренировка' : money(opponent.rating ?? 0)))}
        </div>
      </div>
      {children}
      <TurnClock
        view={view}
        seat={you === 0 ? 1 : 0}
        now={now}
        startsAt={found.startsAt}
        over={over}
        instead={waiting}
      />
    </section>
  )
}

/** Низ правой колонки: чат или подсказка в партии с ботом. */
export function SideChat({ found, over, tip }: { found: MatchFound; over: boolean; tip: string }) {
  return (
    <section className="chat">
      {found.mode === 'bot' ? (
        <>
          <h3>Подсказка</h3>
          <p>{tip}</p>
        </>
      ) : (
        <>
          <h3>Чат</h3>
          <Chat matchId={found.matchId} game={found.game} you={found.you} closed={over} />
        </>
      )}
    </section>
  )
}

export type Status = { title: string; note?: string }

/** Строка состояния: что происходит и что сделать. */
export const StatusLine = ({ title, note }: Status) => (
  <div className="ctl" role="status">
    <p>
      {title}
      {note && <span>{note}</span>}
    </p>
  </div>
)

/** Ход мой, но время важнее любой другой подсказки. */
export function hurry(left: number): Status | null {
  if (left <= 0) return { title: 'Идёт запас времени', note: 'Когда он закончится, засчитаем поражение' }
  if (left <= LOW_MS) return { title: 'Поторопитесь', note: 'Потом пойдёт запас времени' }
  return null
}

/** До начала партии и после её конца. */
export function outside(table: TableProps<PlayerView>, words: { dealing: string }): Status | null {
  const { found, view, now, over } = table
  if (over) return { title: 'Партия окончена' }
  if (!view) return { title: words.dealing }
  if (now < found.startsAt) return { title: `Начинаем через ${Math.ceil((found.startsAt - now) / 1000)}` }
  return null
}

/** Сервер не принял ход. Без этого нажатие выглядело бы так, будто ничего не произошло. */
export function notSent(code: ErrorCode, again: string): Status {
  if (code === 'INTERNAL') return { title: 'Ход не отправился', note: `Проверьте связь и ${again}` }
  if (code === 'RATE_LIMITED')
    return { title: 'Слишком много нажатий подряд', note: `Подождите немного и ${again}` }
  return { title: 'Сервер не принял ход', note: 'Посмотрите на стол и сходите заново' }
}

export const waitingFor = (returnBy: number, now: number): Status => ({
  title: `Ждём соперника ${clock(returnBy - now)}`,
  note: 'Не вернётся, и банк ваш',
})
