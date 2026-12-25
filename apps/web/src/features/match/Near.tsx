import type { Table } from '@domino/contracts'
import { useEffect, useRef, useState } from 'react'
import { errorText } from '../../lib/errors.ts'
import { money } from '../../lib/format.ts'
import { toast } from '../../lib/toast.ts'
import { Icon } from '../../ui/icons.tsx'
import { Button, Coin } from '../../ui/ui.tsx'
import { send } from './socket.ts'
import { GAME_NAME } from './texts.ts'

const ROWS = 3
const keyOf = (t: Table) => `${t.game}:${t.stake}`

type Props = { mine: Table; others: Table[]; also: Table[] }

/** Кто ждёт с другой ставкой или в другой игре. Согласие не прерывает свой поиск. */
export function Near({ mine, others, also }: Props) {
  // Строки держат место: кнопка не должна уехать из-под пальца, новые столы встают снизу.
  const order = useRef<string[]>([])
  const place = (t: Table) => {
    const at = order.current.indexOf(keyOf(t))
    return at < 0 ? Number.POSITIVE_INFINITY : at
  }
  const byPlace = (a: Table, b: Table) => (place(a) === place(b) ? 0 : place(a) - place(b))
  const agreed = new Set(also.map(keyOf))
  const open = others
    .filter((t) => !agreed.has(keyOf(t)))
    .sort(byPlace)
    .slice(0, Math.max(1, ROWS - also.length))
  const rows = [...also, ...open].sort(byPlace)
  useEffect(() => {
    order.current = rows.map(keyOf)
  })
  if (!rows.length) return null

  const wanted = [mine, ...also].map((t) =>
    t.game === mine.game
      ? `на ${money(t.stake)}`
      : `в ${GAME_NAME[t.game].toLowerCase()} на ${money(t.stake)}`,
  )
  return (
    <section className="near" aria-label="Кто ждёт сейчас">
      <p style={{ fontWeight: 600 }}>
        {open.length ? 'Сейчас ждут соперника' : 'Вы согласны и на другой стол'}
      </p>
      <ul>
        {rows.map((t) => (
          <Row key={keyOf(t)} table={t} agreed={agreed.has(keyOf(t))} />
        ))}
      </ul>
      <p className="sm" style={{ color: '#CFD6FF' }}>
        {also.length
          ? `Сядем за стол с тем, кто найдётся первым: ${wanted.slice(0, -1).join(', ')} или ${wanted.at(-1)}.`
          : `Поиск на ${money(mine.stake)} продолжается.`}
      </p>
    </section>
  )
}

function Row({ table, agreed }: { table: Table; agreed: boolean }) {
  const { game, stake } = table
  const [busy, setBusy] = useState(false)
  const pressed = useRef(false)
  const answer = useRef<HTMLSpanElement>(null)
  // Кнопка исчезает вместе с фокусом: переносим его на ответ.
  useEffect(() => {
    if (agreed && pressed.current) answer.current?.focus({ preventScroll: true })
  }, [agreed])
  const accept = async () => {
    pressed.current = true
    setBusy(true)
    const code = await send('queue:accept', { game, stake })
    setBusy(false)
    if (code) toast('alert', errorText(code))
  }
  return (
    <li>
      <Icon name={game === 'nardy' ? 'dice' : 'tile'} size={24} />
      <span>
        {GAME_NAME[game]}
        <br />
        <b className="num">
          <Coin size={20}>{money(stake)}</Coin>
        </b>
      </span>
      {agreed ? (
        <span className="yes" role="status" tabIndex={-1} ref={answer}>
          <Icon name="check" size={20} />
          Вы согласны
        </span>
      ) : (
        <Button
          className="lt"
          busy={busy}
          aria-label={`Сыграть: ${GAME_NAME[game]}, ставка ${money(stake)}`}
          onClick={accept}
        >
          Сыграть
        </Button>
      )}
    </li>
  )
}
