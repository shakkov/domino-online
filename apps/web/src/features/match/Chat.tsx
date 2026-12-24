import { CHAT_MAX, type Game, type Seat } from '@domino/contracts'
import { type CSSProperties, useEffect, useRef, useState } from 'react'
import { errorText } from '../../lib/errors.ts'
import { useSettings } from '../../lib/settings.ts'
import { Icon } from '../../ui/icons.tsx'
import { send } from './socket.ts'
import { useLive } from './store.ts'

const QUICK: Record<Game, string[]> = {
  domino: ['Удачи!', 'Хороший ход', 'Рыба будет', 'Ещё партию?'],
  nardy: ['Удачи!', 'Хороший бросок', 'Хороший ход', 'Ещё партию?'],
}

export function Chat({
  matchId,
  game,
  you,
  light,
  closed,
}: {
  matchId: string
  game: Game
  you: Seat
  light?: boolean
  closed: boolean
}) {
  const all = useLive((s) => s.chat)
  const allowed = useSettings((s) => s.chat)
  const [text, setText] = useState('')
  const [error, setError] = useState<string | null>(null)
  const list = useRef<HTMLDivElement>(null)
  const messages = allowed ? all : []

  // biome-ignore lint/correctness/useExhaustiveDependencies: прокрутка нужна при каждом новом сообщении
  useEffect(() => {
    list.current?.scrollTo({ top: list.current.scrollHeight })
  }, [messages.length])

  const post = async (value: string) => {
    const clean = value.trim()
    if (!clean) return
    const code = await send('chat:send', { matchId, text: clean })
    setError(code && errorText(code === 'INTERNAL' ? 'OFFLINE' : code))
    if (!code && value === text) setText('')
  }
  const bubble = (mine: boolean): CSSProperties | undefined =>
    light ? (mine ? { background: 'var(--table)', color: '#fff' } : { background: 'var(--soft)' }) : undefined

  if (!allowed) return <p className="sm">Чат выключен в настройках.</p>
  return (
    <>
      <div className="msgs" role="log" aria-label="Чат" ref={list}>
        {messages.map((m) => (
          <p key={m.id} className={`ms ${m.seat === you ? 'me' : ''}`} style={bubble(m.seat === you)}>
            {m.text}
          </p>
        ))}
      </div>
      {error && (
        <p className="sm" role="alert">
          {error}
        </p>
      )}
      <div className="quick">
        {QUICK[game].map((q) => (
          <button
            key={q}
            type="button"
            disabled={closed}
            style={light ? { background: 'var(--soft)', color: 'var(--ink)' } : undefined}
            onClick={() => post(q)}
          >
            {q}
          </button>
        ))}
      </div>
      <form
        className={light ? 'row' : 'send'}
        style={light ? { gap: 8 } : undefined}
        onSubmit={(e) => {
          e.preventDefault()
          void post(text)
        }}
      >
        <input
          className="in"
          aria-label="Сообщение"
          placeholder="Сообщение"
          maxLength={CHAT_MAX}
          autoComplete="off"
          value={text}
          disabled={closed}
          onChange={(e) => setText(e.target.value)}
        />
        <button
          type="submit"
          className={`b ${light ? '' : 'dk'}`}
          style={{ padding: '0 14px' }}
          aria-label="Отправить"
          disabled={closed || !text.trim()}
        >
          <Icon name="send" />
        </button>
      </form>
    </>
  )
}
