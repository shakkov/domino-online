import { MAX_STAKE, MIN_STAKE, STAKES } from '@domino/contracts'
import { Link } from '@tanstack/react-router'
import { useId, useLayoutEffect, useRef } from 'react'
import { flushSync } from 'react-dom'
import { coins, money } from '../../lib/format.ts'
import { Icon } from '../../ui/icons.tsx'
import { CoinIcon } from '../../ui/ui.tsx'
import type { StakeChoice } from './stake.ts'

/** На цифру больше, чем в самой большой ставке: лишний ноль должен дать ошибку, а не пропасть молча. */
const DIGITS = String(MAX_STAKE).length + 1
/** Без пробелов между разрядами. Точку и буквы не выбрасываем: из «99.5» получилось бы 995. */
const clean = (value: string) => {
  const text = value.replace(/\s/g, '')
  return /^\d*$/.test(text) ? text.replace(/^0+/, '').slice(0, DIGITS) : text.slice(0, 12)
}

/** Готовые ставки и «Своя». Поле для суммы отдельно: в лобби оно стоит в другом месте. */
export function StakePicker({ choice }: { choice: StakeChoice }) {
  const { value, balance, own, low, pick, openOwn } = choice
  // Под окном комнаты остаётся такой же выбор в лобби: общее имя смешало бы их в одну группу.
  const name = useId()
  const group = useRef<HTMLDivElement>(null)
  return (
    <div className="stakes" role="radiogroup" aria-label="Ставка" ref={group}>
      {STAKES.map((stake) => (
        <label key={stake} className="st">
          <input
            type="radio"
            name={name}
            aria-label={`${money(stake)} монет`}
            checked={!own && stake === value}
            disabled={stake > balance}
            onChange={() => pick(stake)}
          />
          <span>{money(stake)}</span>
        </label>
      ))}
      <label className="st">
        <input
          type="radio"
          name={name}
          aria-label="Своя ставка"
          checked={own}
          disabled={low}
          onChange={openOwn}
          onClick={(e) => {
            // С клавиатуры фокус остаётся на кнопках, иначе стрелками мимо «Своей» не пройти.
            if (e.detail === 0) return
            // Safari откроет клавиатуру, только если фокус попал в поле прямо во время нажатия.
            flushSync(openOwn)
            group.current?.closest('[data-stake]')?.querySelector<HTMLInputElement>('.oi input')?.focus()
          }}
        />
        <span>Своя</span>
      </label>
    </div>
  )
}

export function OwnStake({ choice, hint = '' }: { choice: StakeChoice; hint?: string }) {
  const { text, problem, balance, type, leave } = choice
  const id = useId()
  const input = useRef<HTMLInputElement>(null)
  /** Сколько знаков стояло перед курсором: пробелы между разрядами сдвигают его. */
  const caret = useRef<number | null>(null)
  const shown = /^\d+$/.test(text) ? money(Number(text)) : text
  useLayoutEffect(() => {
    if (caret.current === null || !input.current) return
    let at = 0
    for (let seen = 0; seen < caret.current && at < shown.length; at++) if (/\S/.test(shown[at] ?? '')) seen++
    input.current.setSelectionRange(at, at)
    caret.current = null
  })
  return (
    <div className="own">
      <label htmlFor={id}>Своя ставка</label>
      <div className="oi">
        <CoinIcon size={24} />
        <input
          ref={input}
          id={id}
          className={`in ${problem ? 'bad' : ''}`}
          inputMode="numeric"
          autoComplete="off"
          enterKeyHint="done"
          value={shown}
          aria-invalid={problem !== null}
          aria-describedby={`${id}-h`}
          onChange={(e) => {
            const { value, selectionStart } = e.target
            caret.current = clean(value.slice(0, selectionStart ?? value.length)).length
            type(clean(value))
          }}
          onBlur={leave}
          onKeyDown={(e) => {
            if (e.key === 'Enter') e.currentTarget.blur()
          }}
        />
      </div>
      <div className={`hint ${problem ? 'bad' : ''}`} id={`${id}-h`} role={problem ? 'alert' : undefined}>
        {problem && <Icon name="alert" size={18} />}
        <span>
          {problem === 'whole' ? (
            'Введите целое число монет, без точек и букв.'
          ) : problem === 'small' ? (
            `Самая маленькая ставка ${MIN_STAKE} монет.`
          ) : problem === 'big' ? (
            `Самая большая ставка ${money(MAX_STAKE)} монет.`
          ) : problem === 'poor' ? (
            <>
              На счёте {coins(balance)}. Введите меньше или <Link to="/wallet/topup">пополните баланс</Link>.
            </>
          ) : (
            `От ${MIN_STAKE} до ${money(Math.min(MAX_STAKE, balance))}${hint}`
          )}
        </span>
      </div>
    </div>
  )
}
