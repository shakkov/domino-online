import { LEAGUES, type League, type Rarity } from '@domino/contracts'
import { money } from '../lib/format.ts'

const NAMES: Record<string, string> = { winter1: 'Зимний двор' }
/** У сезона без своего оформления название это номер. */
export const seasonName = ({ id, number }: { id: string; number: number }) =>
  (Object.hasOwn(NAMES, id) ? NAMES[id] : null) ?? `Сезон ${number}`
/** Название сезона, если оно известно этой странице. */
export const themeOf = (id: string | null) => (id && Object.hasOwn(NAMES, id) ? NAMES[id] : null)

export const RARITY: Record<Rarity, string> = { common: 'Обычный', rare: 'Редкий', special: 'Особый' }

/** Лига: название и цвета щита, точек и края. */
const LEAGUE: Record<League, readonly [name: string, face: string, dot: string, edge: string]> = {
  bronze: ['Бронза', '#A8602C', '#F0C49A', '#7A3F14'],
  silver: ['Серебро', '#8B97B0', '#EEF2FA', '#5A6580'],
  gold: ['Золото', '#E0A62E', '#FFF0C2', '#9A6700'],
  platinum: ['Платина', '#2BA69B', '#D6FFF8', '#0B6B66'],
  diamond: ['Алмаз', '#5B7BFF', '#E4EAFF', '#2B3FB8'],
}
export const leagueName = (league: League) => LEAGUE[league][0]
/** «до 1 399», «1 400–1 549», «от 1 850». */
export const leagueRange = (at: number) => {
  const from = LEAGUES[at]?.from ?? 0
  const next = LEAGUES[at + 1]?.from
  if (next === undefined) return `от ${money(from)}`
  return from ? `${money(from)}–${money(next - 1)}` : `до ${money(next - 1)}`
}

/** Точек столько, какая это лига по счёту: различить их можно и без цвета. */
const DOTS: Record<number, readonly (readonly [number, number])[]> = {
  1: [[30, 33]],
  2: [
    [23.5, 33],
    [36.5, 33],
  ],
  3: [
    [17, 33],
    [30, 33],
    [43, 33],
  ],
  4: [
    [17, 27],
    [30, 27],
    [43, 27],
    [30, 40],
  ],
  5: [
    [17, 27],
    [30, 27],
    [43, 27],
    [23.5, 40],
    [36.5, 40],
  ],
}
export function LeagueBadge({ league, size = 48 }: { league: League; size?: number }) {
  const [name, face, dot, edge] = LEAGUE[league]
  return (
    <svg
      className="lg"
      width={size}
      height={Math.round(size * 1.1)}
      viewBox="0 0 60 66"
      role="img"
      aria-label={`Лига: ${name}`}
    >
      <path d="M30 2L56 11V34C56 50 44 60 30 64C16 60 4 50 4 34V11Z" fill={edge} />
      <path d="M30 6L52 13.5V34C52 47 42 56 30 60C18 56 8 47 8 34V13.5Z" fill={face} />
      {DOTS[LEAGUES.findIndex((l) => l.id === league) + 1]?.map(([x, y]) => (
        <circle key={`${x}:${y}`} cx={x} cy={y} r="5" fill={dot} />
      ))}
    </svg>
  )
}

/** Сундук: коробка от домино. */
export function ChestArt({
  size,
  open,
  className = '',
}: {
  size: number
  open?: boolean
  className?: string
}) {
  return (
    <svg
      className={`chs ${className}`}
      width={size}
      height={Math.round(size * 0.92)}
      viewBox="0 0 120 110"
      aria-hidden="true"
    >
      <ellipse cx="60" cy="103" rx="50" ry="6" fill="#0E1747" fillOpacity=".18" />
      <rect x="10" y="50" width="100" height="50" rx="8" fill="#CB2E16" />
      <path d="M10 50H110V60H10Z" fill="#8F1B0A" />
      <path d="M26 60V100M94 60V100" stroke="#FFB81C" strokeWidth="8" />
      {open ? (
        <>
          <path d="M14 44L24 8H96L106 44Z" fill="#8F1B0A" />
          <path d="M22 42L30 14H90L98 42Z" fill="#5E0F04" />
          <path
            d="M34 46L46 20M60 44V12M86 46L74 20"
            stroke="#FFD77A"
            strokeWidth="5"
            strokeLinecap="round"
          />
        </>
      ) : (
        <g className="lid">
          <path d="M10 50V34A18 18 0 0128 16H92A18 18 0 01110 34V50Z" fill="#CB2E16" />
          <path
            d="M10 50V34A18 18 0 0128 16H92A18 18 0 01110 34V38A18 18 0 0092 20H28A18 18 0 0010 38Z"
            fill="#E8553C"
          />
          <path d="M26 17V50M94 17V50" stroke="#FFB81C" strokeWidth="8" />
        </g>
      )}
      <rect x="46" y="42" width="28" height="34" rx="6" fill="#fff" stroke="#0E1747" strokeWidth="3" />
      <path d="M50 59H70" stroke="#B4BBDD" strokeWidth="2" />
      <circle cx="60" cy="51" r="3" fill="#0E1747" />
      <circle cx="60" cy="67" r="3" fill="#0E1747" />
    </svg>
  )
}
