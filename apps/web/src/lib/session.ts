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

export const pendingEmail = { get: () => read('email') ?? '', set: (v: string | null) => write('email', v) }

/** Куда вернуть игрока после входа. Только адреса этого сайта. */
export const returnTo = {
  set: (path: string) => write('next', path.startsWith('/room/') ? path : null),
  take: () => {
    const path = read('next')
    write('next', null)
    return path?.startsWith('/room/') ? path : '/lobby'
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

/** Подсказка, что в этом браузере уже входили: гостям лишний запрос не нужен. */
export const signedIn = {
  get: () => {
    try {
      return localStorage.getItem('domino-signed-in') === '1'
    } catch {
      return true
    }
  },
  set: (value: boolean) => {
    try {
      if (value) localStorage.setItem('domino-signed-in', '1')
      else localStorage.removeItem('domino-signed-in')
    } catch {
      // Без подсказки просто спросим сервер.
    }
  },
}
