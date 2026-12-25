import type { Me } from '@domino/contracts'
import { useQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import type { ReactNode } from 'react'
import { LevelUp } from '../features/progress/LevelUp.tsx'
import { queries } from '../lib/api.ts'
import { money } from '../lib/format.ts'
import { useTyping } from '../lib/hooks.ts'
import { plusSeen } from '../lib/session.ts'
import { Ghost, useOpening } from './Ghost.tsx'
import { Icon } from './icons.tsx'
import { Coin, Count, FramedAvatar, Level, Logo, PlusMark } from './ui.tsx'

const SECTIONS = [
  { to: '/lobby', icon: 'play', label: 'Играть', id: 'lobby' },
  { to: '/shop', icon: 'shop', label: 'Магазин', id: 'shop' },
  { to: '/wallet', icon: 'wallet', label: 'Кошелёк', id: 'wallet' },
  { to: '/profile', icon: 'user', label: 'Кабинет', id: 'profile' },
] as const
export type Section = (typeof SECTIONS)[number]['id']

/** С такого баланса слову «Дубль+» в шапке уже нет места. */
const WIDE_BALANCE = 100_000

type Props = { section?: Section; children: ReactNode; overlay?: ReactNode }

/** Шапка, меню и нижняя панель на телефоне. Гостю вместо меню показываем вход. */
export function Shell({ section, children, overlay }: Props) {
  const me: Me | undefined = useQuery({ ...queries.me, enabled: false }).data
  const links = (icons: boolean) =>
    SECTIONS.map((s) => (
      <Link
        key={s.id}
        to={s.to}
        className={section === s.id ? 'on' : ''}
        activeProps={{}}
        aria-current={section === s.id ? 'page' : undefined}
      >
        {icons && <Icon name={s.icon} size={24} />}
        {s.label}
      </Link>
    ))
  const opening = useOpening()
  const guest = !me && !opening
  const plus = me ? me.plus.active : opening && plusSeen.get()
  const typing = useTyping()
  return (
    <>
      <div className="app">
        <header className="top">
          <Logo to={guest ? '/' : '/lobby'} />
          <nav className="nav" aria-label="Разделы">
            {!guest && links(false)}
          </nav>
          {guest ? (
            <Link className="b sec" to="/login">
              Войти
            </Link>
          ) : (
            <>
              <Link
                className={`hpl ${plus ? 'isp' : ''}`}
                to="/plus"
                aria-label={plus ? 'Дубль+, подписка активна' : 'Дубль+'}
              >
                <PlusMark size={26} plain />
                {(me?.balance ?? 0) < WIDE_BALANCE && <span>Дубль+</span>}
              </Link>
              <Link
                className="bal"
                to="/wallet"
                aria-label={me ? `Баланс ${money(me.balance)} монет, в кошелёк` : 'Кошелёк'}
              >
                <Ghost when={!me}>
                  <Coin>{me ? <Count value={me.balance} /> : money(1000)}</Coin>
                </Ghost>
              </Link>
              <Link className="pf" to="/profile" aria-label={me ? `Кабинет, уровень ${me.level}` : 'Кабинет'}>
                <Ghost when={!me}>
                  <FramedAvatar id={me?.avatarId ?? 0} frame={me?.equipped.frame} />
                </Ghost>
                {me && <Level n={me.level} size={24} />}
              </Link>
            </>
          )}
        </header>
        {opening && (
          <p className="vh" role="status">
            Загружаем
          </p>
        )}
        {opening ? (
          // Экран сейчас сменится таким же, но новым: нажатое здесь пропало бы. Меню работает.
          <div style={{ display: 'contents' }} inert>
            {children}
          </div>
        ) : (
          children
        )}
        {!guest && (
          <nav className={`tabs ${typing ? 'typing' : ''}`} aria-label="Разделы">
            {links(true)}
          </nav>
        )}
      </div>
      {!opening && overlay}
      {!opening && me && <LevelUp />}
    </>
  )
}
