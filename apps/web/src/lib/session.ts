import type { PlusPlanId } from '@domino/contracts'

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

/** Что было при прошлом заходе. Нужно только скелетонам: по этому они выбирают, какой вид экрана занять. */
const hint = (key: string) => ({
  get: () => {
    try {
      return localStorage.getItem(key) === '1'
    } catch {
      return false
    }
  },
  set: (value: boolean) => {
    try {
      localStorage.setItem(key, value ? '1' : '0')
    } catch {
      // Без подсказки скелетон займёт обычный вид.
    }
  },
})
/** Видны ли цены в деньгах. */
export const pricesSeen = hint('domino-prices')
/** Была ли подписка. */
export const plusSeen = hint('domino-plus')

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
 */
export const seeking = {
  start: () => {
    const id = `${Date.now()}-${Math.random()}`
    write('seek', id)
    return id
  },
  is: (id: string | undefined) => id !== undefined && read('seek') === id,
  stop: () => write('seek', null),
}
// Поиск переживает только обновление страницы, а не возвращение на неё с другого сайта.
const [opened] = performance.getEntriesByType('navigation') as PerformanceNavigationTiming[]
if (opened?.type !== 'reload') seeking.stop()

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
