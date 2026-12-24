import data from './skins.json'

/**
 * Скины меняют только рисунок: число точек, цвет стороны и размеры у всех одинаковы. Цены и уровни знает сервер.
 * Сами рисунки лежат в skins.json, его собирает scripts/skins.mjs из макета.
 */

export type BoneSkin = {
  name: string
  face: string
  edge: string
  /** Черта посередине. */
  line: string
  pips?: string[]
  /** Рисунок половины под точками и сторона квадрата, в котором он нарисован. */
  texture?: { size: number; svg: string }
  rim?: string
  /** Рисунок на всю кость 60×120 поверх лица. */
  lux?: string
}
/** Рисунок зависит от стороны: своя шашка белая, чужая красная. */
type Sides = { mine: string; rival: string }
/** Узор в круге радиуса 100. */
type CheckerSkin = Sides & { name: string }
/** Одна точка в единицах её радиуса. lux: рисунок на грани 60×60 под точками. */
type DieSkin = Sides & { name: string; rim?: string; lux?: Sides }

/** Скин, о котором эта версия страницы не знает, рисуем обычным. */
const pick = <T>(all: Record<string, T> & { classic: T }, id: string | undefined): T =>
  (id && Object.hasOwn(all, id) ? all[id] : undefined) ?? all.classic
export const boneSkin = (id?: string) => pick<BoneSkin>(data.tile, id)
export const checkerSkin = (id?: string) => pick<CheckerSkin>(data.checkers, id)
export const dieSkin = (id?: string) => pick<DieSkin>(data.dice, id)
/** Названия фонов. Цвета лежат в ui.css под [data-felt]. */
export const FELTS: Record<string, string> = data.felts

const calm = matchMedia('(prefers-reduced-motion: reduce)')
/** Подставляет свой id вместо @, иначе градиенты разных предметов смешаются. Без live рисунок не движется. */
export function drawn(svg: string, id: string, live = false): string {
  const own = svg.replaceAll('@', id)
  return live && !calm.matches ? own : own.replace(/<animate[^>]*\/>/g, '')
}

/** Рамки аватара: обод, светлая линия и её штрихи. art: украшения рамки за комплект, она стоит поверх аватара. */
export type Frame = { name: string; rim: string; line: string; dash?: string; art?: string }
const FRAMES: Record<string, Frame> = {
  bronze: { name: 'Бронза', rim: '#A8602C', line: '#F0C49A' },
  silver: { name: 'Серебро', rim: '#6E7A94', line: '#E6EBF5' },
  gold: { name: 'Золото', rim: '#B97700', line: '#FFE08A', dash: '9 5' },
  ruby: { name: 'Рубин', rim: '#8C1238', line: '#FFB3C7', dash: '9 5' },
  emerald: { name: 'Изумруд', rim: '#0B6B4F', line: '#A6F0D0', dash: '9 5' },
  sapphire: { name: 'Сапфир', rim: '#1A3FB8', line: '#B5C8FF', dash: '2 7' },
  amethyst: { name: 'Аметист', rim: '#6A2FA8', line: '#E3C2FF', dash: '2 7' },
  diamond: { name: 'Бриллиант', rim: '#2A8FB0', line: '#E2FAFF', dash: '14 4 2 4' },
  obsidian: { name: 'Обсидиан', rim: '#0E1747', line: '#9DA8D8', dash: '14 4 2 4' },
  aurora: { name: 'Сияние', rim: '#0C7F86', line: '#FFA8E4', dash: '1 5' },
  legend: { name: 'Легенда', rim: '#4B2A9B', line: '#FFD45E', dash: '1 5' },
  living: {
    name: 'Живая ночь',
    rim: '#2B2150',
    line: '#C9B8FF',
    dash: '1 6',
    art: '<path d="M50 -1L52.500 4L58 6L52.500 8L50 13L47.500 8L42 6L47.500 4Z" fill="#FFE9A8"/><g fill="#fff"><circle cx="13" cy="22" r="2.200"/><circle cx="87" cy="22" r="2.200"/><circle cx="6" cy="58" r="1.800"/><circle cx="94" cy="58" r="1.800"/><circle cx="28" cy="92" r="2.200"/><circle cx="72" cy="92" r="2.200"/></g>',
  },
  royal: {
    name: 'Царское золото',
    rim: '#B97700',
    line: '#FFF1B8',
    dash: '3 3',
    art: '<path d="M36 12L33 -3L43 4L50 -5L57 4L67 -3L64 12Z" fill="#FFD45E" stroke="#6B4308" stroke-width="1.500"/><g fill="#CB2E16"><circle cx="50" cy="6" r="2.200"/><circle cx="4.500" cy="50" r="3"/><circle cx="95.500" cy="50" r="3"/><circle cx="50" cy="95.500" r="3"/></g>',
  },
  fire: {
    name: 'Жар-птица',
    rim: '#8C1A12',
    line: '#FFC861',
    dash: '10 4',
    art: '<g fill="#FF7A2F" stroke="#4A0D12"><path d="M50 -5C57 3 57 9 50 14C43 9 43 3 50 -5Z"/><path transform="rotate(-32 50 50)" d="M50 -2C55 4 55 9 50 13C45 9 45 4 50 -2Z"/><path transform="rotate(32 50 50)" d="M50 -2C55 4 55 9 50 13C45 9 45 4 50 -2Z"/></g>',
  },
}
export const frameOf = (id: string | undefined): Frame | null =>
  (id && Object.hasOwn(FRAMES, id) ? FRAMES[id] : null) ?? null

const TITLES: Record<string, string> = {
  yard: 'Дворовый игрок',
  expert: 'Знаток',
  master: 'Мастер стола',
  veteran: 'Старожил',
  strategist: 'Стратег',
  maestro: 'Маэстро',
  grandmaster: 'Большой мастер',
  champion: 'Первый за столом',
  titan: 'Титан',
  myth: 'Миф двора',
}
/** Титул словами. Пусто, если не выбран или эта версия страницы его не знает. */
export const titleOf = (id: string | undefined): string | null =>
  (id && Object.hasOwn(TITLES, id) ? TITLES[id] : null) ?? null
