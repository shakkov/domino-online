import { queries, queryClient } from '../../lib/api.ts'
import { useSettings } from '../../lib/settings.ts'
import { useNotice } from '../../lib/toast.ts'
import { live } from '../match/store.ts'

// Код рекламной сети видит всю страницу и может действовать за игрока. Поэтому он живёт только в лобби:
// туда и оттуда страница открывается заново, а на других адресах его не пускает сервер.

const LOBBY = '/lobby'
/** Страницу открыли по адресу лобби, и сервер разрешил на ней чужой код. */
const allowed = document.documentElement.hasAttribute('data-ads')
let loaded = false
export const foreignLoaded = () => loaded

/** Код положен этому игроку, и он согласился. */
export function foreignCodes() {
  const codes = queryClient.getQueryData(queries.me.queryKey)?.ads?.codes
  // Сервер разработки отметку не ставит: без неё страница открывалась бы заново по кругу.
  return import.meta.env.PROD && codes && useSettings.getState().adCode ? codes : null
}

/** Новости о наградах живут в памяти и новой загрузки не переживут. Тогда в этот раз лобби без рекламы. */
const quiet = () => {
  const { notice, queue } = useNotice.getState()
  return !live.get().levelUp && !notice && !queue.length
}

/** Нужно ли для этого адреса открыть страницу заново: в лобби за разрешением, из лобби от чужого кода. */
export const needsReload = (path: string) =>
  loaded ? path !== LOBBY : path === LOBBY && !allowed && foreignCodes() !== null && quiet()

/** Загружает код один раз. */
export function loadForeign() {
  const codes = foreignCodes()
  if (loaded || !codes || location.pathname !== LOBBY) return
  if (!allowed) return needsReload(LOBBY) ? location.reload() : undefined
  loaded = true
  for (const src of [codes.native, ...codes.scripts]) {
    if (!src) continue
    const script = document.createElement('script')
    script.async = true
    script.src = src
    script.dataset.cfasync = 'false'
    document.body.append(script)
  }
}

/** Сеть ищет свой блок по номеру из адреса кода. */
export const containerId = (native: string) => `container-${new URL(native).pathname.split('/').at(-1)}`
