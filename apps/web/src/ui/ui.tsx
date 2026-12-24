import { APP_NAME, RANK_SIZE } from '@domino/contracts'
import { Link, type LinkProps } from '@tanstack/react-router'
import { animate } from 'motion'
import { type ComponentProps, type ReactNode, useEffect, useId, useRef, useState } from 'react'
import { money, reducedMotion } from '../lib/format.ts'
import { Mark } from './brand.tsx'
import { PIPS } from './domino.tsx'
import { Icon } from './icons.tsx'
import { type Frame, frameOf } from './skins.ts'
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

/** Значок «Дубль+» у ника. plain: рядом уже есть слово, и вслух его повторять не нужно. */
export const PlusMark = ({ size = 18, plain }: { size?: number; plain?: boolean }) => (
  // biome-ignore lint/a11y/noSvgWithoutTitle: подпись есть, когда рядом нет слова
  <svg
    className="plb"
    width={size}
    height={size}
    viewBox="0 0 24 24"
    {...(plain ? { 'aria-hidden': true } : { role: 'img', 'aria-label': 'Подписка Дубль+' })}
  >
    <rect y="1.500" width="24" height="22.500" rx="7" fill="#0E1747" />
    <rect width="24" height="22.500" rx="7" fill="#2B45DB" />
    <path d="M12 5.500V17M6.250 11.250H17.750" stroke="#FFD45E" strokeWidth="3.400" strokeLinecap="round" />
  </svg>
)

/** Ник и значок подписки, если он есть. */
export const Nick = ({ of, size = 18 }: { of: { nickname: string; plus: boolean }; size?: number }) => (
  <>
    {of.nickname}
    {of.plus && (
      <>
        {' '}
        <PlusMark size={size} />
      </>
    )}
  </>
)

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

/** Аватар в рамке, которую выбрал игрок. */
export function FramedAvatar(props: {
  id: number
  frame?: string | undefined
  size?: number
  name?: string
}) {
  const { id, frame, size = 44, name } = props
  const f = frameOf(frame)
  const gap = f ? Math.round(size * (f.art ? 0.1 : 0.09)) : 0
  return (
    <span className="avf" style={{ width: size, height: size }}>
      {f && !f.art && <Rim {...f} size={size} />}
      <span style={{ inset: gap }}>
        <Avatar id={id} size={size - 2 * gap} {...(name && { name })} />
      </span>
      {f?.art && <Rim {...f} size={size} />}
    </span>
  )
}
const Rim = ({ rim, line, dash, art, size }: Frame & { size: number }) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 100 100"
    aria-hidden="true"
    {...(art && { style: { overflow: 'visible' } })}
  >
    {art ? (
      <circle cx="50" cy="50" r="45" fill="none" stroke={rim} strokeWidth="10" />
    ) : (
      <circle cx="50" cy="50" r="50" fill={rim} />
    )}
    <circle
      cx="50"
      cy="50"
      r="45.5"
      fill="none"
      stroke={line}
      strokeWidth="3"
      {...(dash && { strokeDasharray: dash, strokeLinecap: 'round' })}
    />
    {/* biome-ignore lint/security/noDangerouslySetInnerHtml: постоянная строка из skins.ts */}
    {art && <g dangerouslySetInnerHTML={{ __html: art }} />}
  </svg>
)

/** Звания по двадцать уровней: название, цвет звезды и числа. */
export const RANKS = [
  ['Новичок', '#FFB81C', '#0E1747'],
  ['Любитель', '#FF9A5C', '#0E1747'],
  ['Завсегдатай', '#FF8FA3', '#0E1747'],
  ['Умелец', '#E6A8F2', '#0E1747'],
  ['Тактик', '#A9B9FF', '#0E1747'],
  ['Мастер', '#7FD6F0', '#0E1747'],
  ['Гроссмейстер', '#7FE0C2', '#0E1747'],
  ['Виртуоз', '#0C6B4C', '#fff'],
  ['Чемпион', '#A3124A', '#fff'],
  ['Легенда', '#2B2150', '#FFD45E'],
] as const
/** Номер звания с нуля. */
export const rankOf = (level: number) =>
  Math.min(RANKS.length - 1, Math.floor((Math.max(1, level) - 1) / RANK_SIZE))

/** Звезда с номером уровня, цвет показывает звание. */
export function Level({ n, size = 28 }: { n: number; size?: number }) {
  const rank = rankOf(n)
  const [name, color, ink] = RANKS[rank] ?? RANKS[0]
  const long = n > 99
  return (
    <svg
      className="lvl"
      width={size}
      height={size}
      viewBox="0 0 40 40"
      role="img"
      aria-label={`Уровень ${n}, ${name}`}
    >
      <path d={starPath(20, 20, 20)} fill={rank > 6 ? '#FFD45E' : '#0E1747'} />
      <path d={starPath(20, 20, 17)} fill={color} />
      {rank > 3 && <circle cx="20" cy="20" r="11.5" fill="none" stroke={ink} strokeOpacity=".35" />}
      <text
        x="20"
        y={long ? 25 : 26}
        textAnchor="middle"
        fontFamily="Geologica,sans-serif"
        fontWeight="700"
        fontSize={long ? 12.5 : 17}
        fill={ink}
      >
        {n}
      </text>
    </svg>
  )
}

/** Цвета ступеней достижения: грань и точки. Нулевая ещё не взята. */
const TIERS = [
  ['#E3E7F7', '#8A93B5'],
  ['#F0C49A', '#6B3710'],
  ['#DCE3F0', '#48536F'],
  ['#FFD77A', '#7A5200'],
  ['#A6F0E6', '#075E5C'],
  ['#BECBFF', '#2B3FB8'],
  ['#FFB3C7', '#8C1238'],
  ['#5C3A8C', '#FFE08A'],
  ['#0E1747', '#FFD45E'],
] as const

/** Ступень достижения: грань с числом точек, седьмая и восьмая это целая кость. */
export function Medal({ tier, size = 56 }: { tier: number; size?: number }) {
  const [face, ink] = TIERS[tier] ?? TIERS[0]
  const whole = tier > 6
  const dots = (n: number, cy: number) =>
    PIPS[n]?.map(([p, q]) => (
      <circle key={`${cy}:${p}:${q}`} cx={20 + p * 8.5} cy={cy + q * 8.5} r="3.1" fill={ink} />
    ))
  return (
    <svg
      className="mdl"
      width={size}
      height={size}
      viewBox={whole ? '0 0 76 76' : '0 0 40 40'}
      role="img"
      aria-label={tier ? `Ступень ${tier}` : 'Ступеней пока нет'}
    >
      {whole ? (
        <g transform="translate(18 -1)">
          <rect y="3" width="40" height="74" rx="9" fill={tier > 7 ? '#FFD45E' : '#2B2150'} />
          <rect width="40" height="74" rx="9" fill={face} />
          <path d="M8 37H32" stroke={ink} strokeWidth="2" />
          {dots(6, 19)}
          {dots(tier - 6, 55)}
        </g>
      ) : (
        <>
          <rect y="2" width="40" height="38" rx="10" fill={ink} />
          <rect width="40" height="37" rx="10" fill={face} />
          {tier ? (
            dots(tier, 18.5)
          ) : (
            <path d="M13 18.5H27" stroke={ink} strokeWidth="3" strokeLinecap="round" />
          )}
        </>
      )}
    </svg>
  )
}

/** Сколько из нескольких уже есть. */
export const Steps = ({ value, max, label }: { value: number; max: number; label: string }) => (
  <span className="qd" role="img" aria-label={`${label} ${value} из ${max}`}>
    {Array.from({ length: max }, (_, i) => (
      // biome-ignore lint/suspicious/noArrayIndexKey: деления одинаковые
      <i key={i} className={i < value ? 'on' : undefined} />
    ))}
  </span>
)

/** Полоса: сколько уже есть из нужного. */
export const Bar = ({ value, max, label }: { value: number; max: number; label: string }) => (
  <span
    className="bar"
    role="progressbar"
    aria-valuenow={value}
    aria-valuemin={0}
    aria-valuemax={max}
    aria-label={label}
  >
    <i style={{ width: `${Math.min(100, (value / max) * 100)}%` }} />
  </span>
)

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
  className = '',
  wait = 4_000,
  onDone,
}: {
  icon: ReactNode
  children: ReactNode
  className?: string
  wait?: number
  onDone: () => void
}) {
  const ref = useRef<HTMLDivElement>(null)
  const done = useRef(onDone)
  done.current = onDone
  useEffect(() => {
    ref.current?.showPopover?.()
    const timer = setTimeout(() => done.current(), wait)
    return () => clearTimeout(timer)
  }, [wait])
  return (
    <div className={`toast ${className}`} role="status" popover="manual" ref={ref}>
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
export function Stage({
  onClose,
  className = '',
  children,
}: {
  onClose?: () => void
  className?: string
  children: ReactNode
}) {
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
      <main className={`ctr ${className}`}>{children}</main>
    </div>
  )
}

export function Switch(props: {
  title: string
  note: string
  checked: boolean
  onChange: (on: boolean) => void
}) {
  const id = useId()
  return (
    <div className="set">
      <label htmlFor={id}>
        <b>{props.title}</b>
        <br />
        <span className="mute sm">{props.note}</span>
      </label>
      <input
        className="sw"
        type="checkbox"
        role="switch"
        aria-checked={props.checked}
        id={id}
        checked={props.checked}
        onChange={(e) => props.onChange(e.target.checked)}
      />
    </div>
  )
}

export function BackLink({
  to,
  children,
}: {
  to: '/login' | '/signup' | '/wallet' | '/shop' | '/profile' | '/profile/history' | '/profile/settings'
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

/** Разделы страницы. На узком экране строка прокручивается, открытый раздел виден сразу. */
export function SubTabs({
  label,
  at,
  tabs,
}: {
  label: string
  at: string
  tabs: readonly { to: NonNullable<LinkProps['to']>; label: string }[]
}) {
  const row = useRef<HTMLElement>(null)
  // biome-ignore lint/correctness/useExhaustiveDependencies: прокручиваем при смене раздела
  useEffect(() => {
    const [box, on] = [row.current, row.current?.querySelector<HTMLElement>('.on')]
    if (box && on) box.scrollLeft += on.getBoundingClientRect().right - box.getBoundingClientRect().right
  }, [at])
  return (
    <nav className="sub" aria-label={label} ref={row}>
      {tabs.map((tab) => (
        <Link
          key={tab.to}
          to={tab.to}
          className={tab.to === at ? 'on' : ''}
          activeProps={{}}
          aria-current={tab.to === at ? 'page' : undefined}
          resetScroll={false}
        >
          {tab.label}
        </Link>
      ))}
    </nav>
  )
}
