import type { MatchDetail, PlusPlanId, Progress, QuestSet } from '@domino/contracts'

/** Мелочи, которые нужно помнить в пределах вкладки. */
const read = (key: string) => {
  try {
    return sessionStorage.getItem(key)
  } catch {
    return null
  }
}
const write = (key: string, value: string | null) => {
  try {
    if (value === null) sessionStorage.removeItem(key)
    else sessionStorage.setItem(key, value)
  } catch {
    // Хранилище недоступно: без него работает всё, кроме полной проверки раздачи.
  }
}

/** Последний введённый ник: переходит между экранами входа. */
export const lastNickname = {
  get: () => read('nickname') ?? '',
  set: (v: string | null) => write('nickname', v),
}

const known = (path: string) => path.startsWith('/room/') || path === '/plus'
/** Куда вернуть игрока после входа. Только адреса этого сайта. */
export const returnTo = {
  set: (path: string) => write('next', known(path) ? path : null),
  take: () => {
    const path = read('next')
    write('next', null)
    return path && known(path) ? path : '/lobby'
  },
}

/** Срок, выбранный перед уходом на страницу оплаты: нужен для «Повторить». */
export const chosenPlan = {
  get: (): PlusPlanId => (read('plan') === 'month' ? 'month' : 'year'),
  set: (plan: PlusPlanId) => write('plan', plan),
}

/** Набор монет, за которым игрок ушёл на страницу оплаты. */
export type PaidPack = {
  packId: string
  checkoutId: string
  at: string
  /** Сервис вернул игрока с оплатой: ждём подтверждение. */
  returned?: boolean
}
export const paidPack = {
  get: (): PaidPack | null => {
    const raw = read('pack')
    return raw ? (JSON.parse(raw) as PaidPack) : null
  },
  set: (pack: PaidPack | null) => write('pack', pack && JSON.stringify(pack)),
}

/** Что было при прошлом заходе, числом; null: ещё не знаем. Нужно только скелетонам: по этому они выбирают, какой вид экрана занять. */
const hint = (key: string) => ({
  get: () => {
    try {
      const value = localStorage.getItem(key)
      return value === null ? null : Number(value)
    } catch {
      return null
    }
  },
  set: (value: number | boolean) => {
    try {
      localStorage.setItem(key, String(Number(value)))
    } catch {
      // Без подсказки скелетон займёт обычный вид.
    }
  },
})
/** Видны ли цены в деньгах. */
export const pricesSeen = hint('domino-prices')
/** Была ли подписка. */
export const plusSeen = hint('domino-plus')
/** Ждала ли в лобби просьба создать код восстановления. */
export const noCodeSeen = hint('domino-no-code')
/** Сколько сундуков ждало. */
export const chestsSeen = hint('domino-chests')
/** Сколько достижений стояло в «Почти готово». */
export const nearSeen = hint('domino-near')
/** Была ли последняя открытая партия в нарды. */
export const nardySeen = hint('domino-nardy')
/** Сколько партий сезона сыграно: до пятой вместо места в таблице подсказка. */
export const gamesSeen = { domino: hint('domino-games-d'), nardy: hint('domino-games-n') }

/** Задания и опыт прошлого захода: их текст занимает от одной до пяти строк, иначе высоту не угадать. */
const QUESTS = 'domino-quests'
const isSet = (s: Partial<QuestSet> | undefined): s is QuestSet =>
  Array.isArray(s?.items) &&
  s.items.every((q) => typeof q?.questId === 'string' && typeof q.target === 'number') &&
  typeof s.allReward?.coins === 'number'
export const questsSeen = {
  get: (): Partial<Progress> | null => {
    try {
      const { daily, weekly, ...scale } = JSON.parse(localStorage.getItem(QUESTS) ?? '{}')
      const { level, stars, xp, xpNext } = scale
      return {
        ...(isSet(daily) && isSet(weekly) && { daily, weekly }),
        ...([level, stars, xp, xpNext].every(Number.isFinite) && { level, stars, xp, xpNext }),
      }
    } catch {
      return null
    }
  },
  set: ({ daily, weekly, level, stars, xp, xpNext }: Progress) => {
    try {
      localStorage.setItem(QUESTS, JSON.stringify({ daily, weekly, level, stars, xp, xpNext }))
    } catch {
      // Без подсказки скелетон покажет обычные задания.
    }
  },
}

/** Последняя открытая партия: от её подписи, числа ходов и ставки зависит высота экрана. */
export type MatchSeen = Pick<
  MatchDetail,
  | 'id'
  | 'game'
  | 'mode'
  | 'opponent'
  | 'stake'
  | 'outcome'
  | 'reason'
  | 'delta'
  | 'mars'
  | 'finishedAt'
  | 'ratingBefore'
  | 'ratingAfter'
  | 'unratedReason'
> & { moves: number }
export const matchSeen = {
  get: (id: string): MatchSeen | null => {
    try {
      const seen = JSON.parse(read('match') ?? 'null') as MatchSeen | null
      return seen?.id === id ? seen : null
    } catch {
      return null
    }
  },
  set: (m: MatchDetail) => {
    const { id, game, mode, opponent, stake, outcome, reason, delta, mars, finishedAt } = m
    const { ratingBefore, ratingAfter, unratedReason } = m
    const seen: MatchSeen = {
      ...{ id, game, mode, opponent, stake, outcome, reason, delta, mars, finishedAt },
      ...{ ratingBefore, ratingAfter, unratedReason, moves: m.moves.length },
    }
    write('match', JSON.stringify(seen))
  },
}

export type SavedFair = { hash: string; seed: string | null; accepted: boolean }
export const savedFair = {
  get: (matchId: string): SavedFair | null => {
    const raw = read(`fair:${matchId}`)
    return raw ? (JSON.parse(raw) as SavedFair) : null
  },
  set: (matchId: string, value: SavedFair) => write(`fair:${matchId}`, JSON.stringify(value)),
}

/**
 * Идущий поиск. В записи истории лежит его номер, но сама запись остаётся и после поиска,
 * поэтому по «Назад» и «Вперёд» она ничего не значит: действует только номер отсюда.
 * Обновление между лобби с рекламой и другими страницами номер из записи стирает, тогда верим номеру отсюда.
 */
export const seeking = {
  start: () => {
    const id = `${Date.now()}-${Math.random()}`
    write('seek', id)
    return id
  },
  is: (id = resumed) => id !== null && read('seek') === id,
  stop: () => write('seek', null),
}
// Поиск переживает только обновление страницы, а не возвращение на неё с другого сайта.
const [opened] = performance.getEntriesByType('navigation') as PerformanceNavigationTiming[]
if (opened?.type !== 'reload') seeking.stop()
/** Поиск, который шёл до обновления страницы. */
const resumed = read('seek')

const SIGNED_IN = 'domino-signed-in'
/** Подсказка, что в этом браузере уже входили: гостям лишний запрос не нужен. */
export const signedIn = {
  /** То же, но только про эту вкладку: по нему она узнаёт, что вход закончился в другой. */
  here: false,
  get: () => {
    try {
      return localStorage.getItem(SIGNED_IN) === '1'
    } catch {
      return true
    }
  },
  set: (value: boolean) => {
    signedIn.here = value
    try {
      if (value) localStorage.setItem(SIGNED_IN, '1')
      else localStorage.removeItem(SIGNED_IN)
    } catch {
      // Без подсказки просто спросим сервер.
    }
  },
  /** Вышли в другой вкладке. */
  onLost: (lost: () => void) =>
    window.addEventListener('storage', (e) => {
      if ((e.key === SIGNED_IN || e.key === null) && !signedIn.get()) lost()
    }),
}
