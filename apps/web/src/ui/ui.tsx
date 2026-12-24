import { APP_NAME } from '@domino/contracts'
import { Link } from '@tanstack/react-router'
import { animate } from 'motion'
import { type ComponentProps, type ReactNode, useEffect, useId, useRef, useState } from 'react'
import { money, reducedMotion } from '../lib/format.ts'
import { Mark } from './brand.tsx'
import { Icon } from './icons.tsx'
import { starPath } from './star.ts'

export function CoinIcon({ size = 20 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
      <circle cx="12" cy="12" r="11" fill="#D98E00" />
      <circle cx="12" cy="11.200" r="10.200" fill="#FFB81C" />
      <path d={starPath(12, 11.2, 6.4)} fill="#FFE29A" stroke="#C47F00" strokeWidth="1" />
    </svg>
  )
}

export function Coin({ children, size = 20 }: { children: ReactNode; size?: number }) {
  return (
    <span className="coin">
      <CoinIcon size={size} />
      {children}
    </span>
  )
}

/** Число, которое досчитывает от старого значения к новому. */
export function Count({ value }: { value: number }) {
  const [shown, setShown] = useState(value)
  const from = useRef(value)
  useEffect(() => {
    const start = from.current
    from.current = value
    if (start === value || reducedMotion()) {
      setShown(value)
      return
    }
    const run = animate(start, value, {
      duration: 0.6,
      ease: 'easeOut',
      onUpdate: (v) => setShown(Math.round(v)),
    })
    return () => {
      run.stop()
      setShown(value)
    }
  }, [value])
  return money(shown)
}

const AVATARS = [
  ['#CB2E16', '#FFC2B5'],
  ['#0B7674', '#8BE3DB'],
  ['#FFB81C', '#FFF1CF'],
  ['#8A2C9B', '#EDC2F5'],
  ['#0E1747', '#A9B6F5'],
  ['#E57A2E', '#FFE0C7'],
] as const

function avatarShape(id: number, a: string, b: string): ReactNode {
  switch (id) {
    case 0:
      return (
        <>
          <path d={starPath(24, 24, 17)} fill={b} />
          <circle cx="24" cy="24" r="7" fill={a} />
        </>
      )
    case 1:
      return <path d="M4 48L16 8l12 40zM22 48L34 8l12 40z" fill={b} />
    case 2:
      return (
        <>
          <circle cx="24" cy="17" r="10" fill={b} />
          <circle cx="24" cy="38" r="10" fill={b} opacity=".6" />
        </>
      )
    case 3:
      return (
        <>
          <rect x="12" y="12" width="24" height="24" rx="6" fill={b} transform="rotate(14 24 24)" />
          <circle cx="19" cy="19" r="2.600" fill={a} />
          <circle cx="24" cy="24" r="2.600" fill={a} />
          <circle cx="29" cy="29" r="2.600" fill={a} />
        </>
      )
    case 4:
      return (
        <>
          <path d="M24 6a18 18 0 000 36z" fill={b} />
          <circle cx="24" cy="24" r="6" fill="#fff" />
        </>
      )
    default:
      return (
        <>
          <path d="M8 40c0-14 6-30 16-30s16 16 16 30z" fill={b} />
          <path d="M18 40c0-8 2-14 6-14s6 6 6 14z" fill={a} />
        </>
      )
  }
}

export function Avatar({ id, size = 44, name }: { id: number; size?: number; name?: string }) {
  const [a, b] = AVATARS[id] ?? AVATARS[0]
  return (
    // biome-ignore lint/a11y/noSvgWithoutTitle: подпись приходит в aria-label
    <svg
      className="av"
      width={size}
      height={size}
      viewBox="0 0 48 48"
      {...(name ? { role: 'img', 'aria-label': `Аватар: ${name}` } : { 'aria-hidden': true })}
    >
      <rect width="48" height="48" fill={a} />
      {avatarShape(id, a, b)}
    </svg>
  )
}

export function BotAvatar({ size = 48 }: { size?: number }) {
  return (
    <span
      style={{
        display: 'grid',
        placeItems: 'center',
        width: size,
        height: size,
        borderRadius: '50%',
        background: '#fff',
        color: 'var(--table)',
        flex: 'none',
      }}
    >
      <Icon name="bot" size={Math.round(size * 0.58)} />
    </span>
  )
}

export function Logo({ to = '/' }: { to?: '/' | '/lobby' }) {
  return (
    <Link className="logo" to={to}>
      <Mark />
      {APP_NAME}
    </Link>
  )
}

/** Кнопка с состоянием отправки: на время запроса недоступна и показывает, что происходит. */
export function Button({
  busy,
  busyLabel,
  className = '',
  children,
  ...rest
}: ComponentProps<'button'> & { busy?: boolean; busyLabel?: string }) {
  return (
    <button
      type="button"
      {...rest}
      className={`b ${className}`}
      disabled={rest.disabled || busy}
      aria-busy={busy || undefined}
    >
      {busy ? (
        <>
          <span className="spin" />
          {busyLabel ?? children}
        </>
      ) : (
        children
      )}
    </button>
  )
}

type FieldProps = Omit<ComponentProps<'input'>, 'className'> & {
  'data-autofocus'?: boolean
  label: string
  error?: string | null | undefined
  ok?: string | null | undefined
  hint?: string | undefined
}

/** После неудачной отправки переводит фокус на первое поле с ошибкой. */
export const focusInvalid = (form: HTMLFormElement) =>
  requestAnimationFrame(() => form.querySelector<HTMLElement>('[aria-invalid=true]')?.focus())

export function Field({ label, error, ok, hint, type = 'text', ...rest }: FieldProps) {
  const id = useId()
  const [visible, setVisible] = useState(false)
  const state = error ? 'bad' : ok ? 'ok' : ''
  const note = error || ok || hint
  const input = (
    <input
      {...rest}
      id={id}
      className={`in ${state}`}
      type={type === 'password' && visible ? 'text' : type}
      aria-invalid={error ? true : undefined}
      aria-describedby={note ? `${id}-h` : undefined}
    />
  )
  return (
    <div className="f">
      <label htmlFor={id}>{label}</label>
      {type === 'password' ? (
        <div className="pw">
          {input}
          <button
            className="ib"
            type="button"
            aria-label={visible ? 'Скрыть пароль' : 'Показать пароль'}
            aria-pressed={visible}
            onClick={() => setVisible(!visible)}
          >
            <Icon name="eye" />
          </button>
        </div>
      ) : (
        input
      )}
      {note && (
        <div className={`hint ${state}`} id={`${id}-h`} role={error ? 'alert' : undefined}>
          {error ? <Icon name="alert" size={18} /> : ok ? <Icon name="check" size={18} /> : null}
          <span>{note}</span>
        </div>
      )}
    </div>
  )
}

type AlertProps = { kind?: 'info' | 'warn'; icon?: ComponentProps<typeof Icon>['name']; children: ReactNode }
export function Alert({ kind, icon = 'alert', children }: AlertProps) {
  return (
    <div className={`al ${kind ?? ''}`} role={kind ? 'status' : 'alert'}>
      <Icon name={icon} />
      <span>{children}</span>
    </div>
  )
}

/** Окно поверх страницы. Без onClose его нельзя закрыть клавишей Escape. */
export function Dialog(props: { label: string; wide?: boolean; onClose?: () => void; children: ReactNode }) {
  const { label, wide, onClose, children } = props
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const el = ref.current
    if (!el?.open) el?.showModal()
    el?.querySelector<HTMLElement>('[data-autofocus]')?.focus({ preventScroll: true })
    // showModal тоже ставит фокус и прокручивает к нему: на низком экране терялось начало окна.
    // Safari прокручивает не сразу, а следующей задачей, поэтому возвращаемся к началу дважды.
    const toTop = () => {
      if (el) el.scrollTop = 0
    }
    toTop()
    const timer = setTimeout(toTop, 50)
    return () => {
      clearTimeout(timer)
      el?.close()
    }
  }, [])
  // Клавиатура телефона ложится поверх страницы, и окно у нижнего края оказывалось под ней вместе с полем.
  useEffect(() => {
    const el = ref.current
    const view = window.visualViewport
    if (!el || !view) return
    const lift = () => {
      const covered = view.scale === 1 ? el.offsetHeight - view.height - view.offsetTop : 0
      const padding = covered > 100 ? `${Math.round(covered)}px` : ''
      if (el.style.paddingBottom === padding) return
      el.style.paddingBottom = padding
      if (padding && el.contains(document.activeElement))
        document.activeElement?.scrollIntoView({ block: 'nearest' })
    }
    lift()
    view.addEventListener('resize', lift)
    view.addEventListener('scroll', lift)
    return () => {
      view.removeEventListener('resize', lift)
      view.removeEventListener('scroll', lift)
    }
  }, [])
  return (
    <dialog
      ref={ref}
      className="ov"
      aria-label={label}
      onCancel={(e) => {
        e.preventDefault()
        onClose?.()
      }}
      onClose={(e) => {
        // Браузер может закрыть окно и сам, после второго Escape подряд.
        const el = e.currentTarget
        if (el.open || !el.isConnected) return
        if (onClose) onClose()
        else el.showModal()
      }}
    >
      <div className={`dlg ${wide ? 'w' : ''}`}>{children}</div>
    </dialog>
  )
}

export function DialogHead({ title, onClose }: { title: string; onClose: () => void }) {
  return (
    <div className="row sp">
      <h2>{title}</h2>
      <button className="ib" type="button" aria-label="Закрыть" onClick={onClose}>
        <Icon name="x" />
      </button>
    </div>
  )
}

export function Toast({
  icon,
  children,
  onDone,
}: {
  icon: ReactNode
  children: ReactNode
  onDone: () => void
}) {
  const ref = useRef<HTMLDivElement>(null)
  const done = useRef(onDone)
  done.current = onDone
  useEffect(() => {
    ref.current?.showPopover?.()
    const timer = setTimeout(() => done.current(), 4000)
    return () => clearTimeout(timer)
  }, [])
  return (
    <div className="toast" role="status" popover="manual" ref={ref}>
      {icon}
      {children}
    </div>
  )
}

export function CopyButton({
  text,
  className,
  children,
}: {
  text: string
  className: string
  children: ReactNode
}) {
  const [state, setState] = useState<'idle' | 'done' | 'failed'>('idle')
  useEffect(() => {
    if (state === 'idle') return
    const timer = setTimeout(() => setState('idle'), 2000)
    return () => clearTimeout(timer)
  }, [state])
  return (
    <button
      type="button"
      className={className}
      onClick={() =>
        navigator.clipboard.writeText(text).then(
          () => setState('done'),
          () => setState('failed'),
        )
      }
    >
      <Icon name={state === 'done' ? 'check' : 'copy'} size={20} />
      <span aria-live="polite">
        {state === 'done' ? 'Скопировано' : state === 'failed' ? 'Не удалось скопировать' : children}
      </span>
    </button>
  )
}

/** Синий экран без меню: поиск, ожидание, ошибки. */
export function Stage({ onClose, children }: { onClose?: () => void; children: ReactNode }) {
  return (
    <div className="stage">
      <header className="top dark">
        <Logo to="/lobby" />
        {onClose && (
          <button
            className="ib"
            style={{ color: '#fff' }}
            type="button"
            aria-label="Закрыть"
            onClick={onClose}
          >
            <Icon name="x" size={26} />
          </button>
        )}
      </header>
      <main className="ctr">{children}</main>
    </div>
  )
}

export function BackLink({
  to,
  children,
}: {
  to: '/login' | '/signup' | '/wallet' | '/profile/history'
  children: ReactNode
}) {
  return (
    <Link to={to} className="row" style={{ gap: 6, minHeight: 44 }}>
      <Icon name="back" size={20} />
      {children}
    </Link>
  )
}

/** Данные не загрузились: что случилось и кнопка повтора. */
export function LoadError({ text, onRetry }: { text: string; onRetry: () => void }) {
  return (
    <div className="col" style={{ alignItems: 'flex-start' }}>
      <Alert>{text}</Alert>
      <button type="button" className="b sec" onClick={onRetry}>
        Повторить
      </button>
    </div>
  )
}

export function Skeleton({ height, radius, width }: { height: number; radius?: number; width?: number }) {
  return <div className="sk" style={{ height, borderRadius: radius, width }} />
}

type FilterProps<T extends string> = {
  label?: string
  options: [T, string][]
  value: T
  onChange: (value: T) => void
}
export function Filter<T extends string>({ label = 'Фильтр', options, value, onChange }: FilterProps<T>) {
  return (
    // biome-ignore lint/a11y/useSemanticElements: это набор кнопок, а не поля формы
    <div className="fil" role="group" aria-label={label}>
      {options.map(([key, label]) => (
        <button
          key={key}
          type="button"
          className={key === value ? 'on' : ''}
          aria-pressed={key === value}
          onClick={() => onChange(key)}
        >
          {label}
        </button>
      ))}
    </div>
  )
}
