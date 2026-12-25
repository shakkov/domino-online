import { APP_NAME, GAMES, type Game, stakeSchema } from '@domino/contracts'
import {
  createRootRoute,
  createRoute,
  createRouter,
  Link,
  Outlet,
  type ParsedLocation,
  redirect,
  useRouterState,
} from '@tanstack/react-router'
import { useEffect } from 'react'
import { AdLayer } from './features/ads/AdLayer.tsx'
import { foreignLoaded, needsReload } from './features/ads/foreign.ts'
import { connect } from './features/match/socket.ts'
import { freshCode } from './features/profile/recovery.tsx'
import { failureOf, queries, queryClient } from './lib/api.ts'
import { plusSeen, returnTo, seeking, signedIn } from './lib/session.ts'
import { useSettings } from './lib/settings.ts'
import { clearToast, useNotice } from './lib/toast.ts'
import { AdSettings } from './routes/ads.tsx'
import { Analysis } from './routes/analysis.tsx'
import { Forgot, Login, Onboard, SaveCode, SignUp } from './routes/auth.tsx'
import { Chest } from './routes/chest.tsx'
import { NotFound, ServerError } from './routes/errors.tsx'
import { FairCheck, MatchReview } from './routes/history.tsx'
import { Landing } from './routes/landing.tsx'
import { Levels } from './routes/levels.tsx'
import { Lobby, LobbyLoading } from './routes/lobby.tsx'
import { Looks } from './routes/looks.tsx'
import { Match, Returning } from './routes/match.tsx'
import { Plus } from './routes/plus.tsx'
import { Privacy } from './routes/privacy.tsx'
import { History, Profile, Settings } from './routes/profile.tsx'
import { AchievementList, Quests } from './routes/quests.tsx'
import { Room, RoomJoin, RoomNew } from './routes/rooms.tsx'
import { Rules } from './routes/rules.tsx'
import { Search } from './routes/search.tsx'
import { Leaders, Season } from './routes/season.tsx'
import { SetPage, Sets, Shop } from './routes/shop.tsx'
import { Stats } from './routes/stats.tsx'
import { Wallet } from './routes/wallet.tsx'
import { Opening } from './ui/Ghost.tsx'
import { Icon } from './ui/icons.tsx'
import { FeltPatterns } from './ui/items.tsx'
import { CoinIcon, Medal, Toast } from './ui/ui.tsx'

function Root() {
  const colorDots = useSettings((s) => s.colorDots)
  const notice = useNotice((s) => s.notice)
  const title = useRouterState({ select: (s) => s.matches.at(-1)?.staticData.title })
  useEffect(() => {
    document.title = title ? `${title} · ${APP_NAME}` : `${APP_NAME}: домино и нарды онлайн`
  }, [title])
  // Правило для любого адреса, и для несуществующего: чужой код на другой экран не попадает.
  const path = useRouterState({ select: (s) => s.matches.at(-1)?.pathname ?? '/' })
  const dirty = foreignLoaded() && needsReload(path)
  useEffect(() => {
    if (dirty) reloadHere()
  }, [dirty])
  if (dirty) return null
  return (
    <div className={`z ${colorDots ? '' : 'mono'}`}>
      <FeltPatterns />
      <Outlet />
      <AdLayer />
      {notice && (
        <Toast
          key={notice.id}
          icon={
            notice.award ? (
              <Medal tier={notice.award.tier} size={44} />
            ) : notice.icon === 'coin' ? (
              <CoinIcon size={24} />
            ) : (
              <Icon name={notice.icon} />
            )
          }
          {...(notice.award && { className: 'ach', wait: 5_000 })}
          onDone={clearToast}
        >
          {notice.award ? (
            <Link to="/quests/achievements" onClick={clearToast}>
              <b>{notice.award.title}</b>
              <br />
              {notice.text}
            </Link>
          ) : (
            notice.text
          )}
        </Toast>
      )}
    </div>
  )
}

/** Профиль игрока или переход ко входу. Сбой связи всплывает и показывает экран ServerError. */
async function requireMe(location: ParsedLocation) {
  try {
    const me = await queryClient.ensureQueryData(queries.me)
    signedIn.set(true)
    plusSeen.set(me.plus.active)
    return me
  } catch (e) {
    if (failureOf(e).code !== 'UNAUTHORIZED') throw e
    signedIn.set(false)
    returnTo.set(location.pathname)
    throw redirect({ to: '/login' })
  }
}

/**
 * Открывает страницу заново, если на старой работал чужой код или в лобби ему нужно разрешение сервера.
 * Держит прежний экран до обновления, чтобы ничего не мелькало. Где её нет, код всё равно не пустит Root.
 */
async function cleanPage({ pathname }: { pathname: string }) {
  if (!needsReload(pathname)) return
  reloadHere()
  await new Promise(() => {})
}
/** Новый адрес уже в истории: обновление откроет именно его, и начатый поиск уцелеет. */
function reloadHere() {
  router.history.flush()
  window.location.reload()
}

/** Кто уже вошёл, тому экраны входа не нужны. */
async function skipIfSignedIn({ location }: { location: ParsedLocation }) {
  await cleanPage(location)
  if (!signedIn.get()) return
  const me = await queryClient.ensureQueryData(queries.me).catch(() => null)
  if (me) throw redirect({ to: '/lobby' })
  signedIn.set(false)
}

/** На этих адресах до проверки входа показывать нечего: дальше будет лобби, окно поверх него или стол. */
const VIA_LOBBY = ['/', '/login', '/signup', '/lobby', '/search', '/room/new', '/room/join', '/room/$code']

/** Пока не знаем, кто открыл страницу, показываем её саму в скелетонах, а не экран другого раздела. */
function Opened() {
  const path = useRouterState({ select: (s): string => s.matches.at(-1)?.fullPath ?? '/' })
  const page = router.routesByPath[path as keyof typeof router.routesByPath]
  const Page = VIA_LOBBY.includes(path) ? LobbyLoading : page?.options.component
  if (path === '/match/$id') return <Returning />
  return <Opening value={true}>{Page ? <Page /> : <LobbyLoading />}</Opening>
}
// Ответ пришёл: сразу меняем на настоящий экран. Иначе роутер ещё полсекунды держит этот, уже с данными.
const opened = { pendingComponent: Opened, pendingMs: 200, pendingMinMs: 0 }

/** Адреса вроде /lobby/x роутер считает частью лобби, поэтому Root их не замечает. */
function Lost() {
  const dirty = foreignLoaded()
  useEffect(() => {
    if (dirty) reloadHere()
  }, [dirty])
  return dirty ? null : <NotFound />
}

const root = createRootRoute({ component: Root, notFoundComponent: Lost, errorComponent: ServerError })
const guest = { getParentRoute: () => root, beforeLoad: skipIfSignedIn, ...opened }

const app = createRoute({
  getParentRoute: () => root,
  id: 'app',
  beforeLoad: async ({ location }) => {
    await cleanPage(location)
    const me = await requireMe(location)
    if (!me.nickname) throw redirect({ to: '/onboard' })
    connect()
  },
  ...opened,
})
const inApp = { getParentRoute: () => app }
/** Предмет, с которого открыть раздел магазина. */
const shownItem = (s: Record<string, unknown>): { item?: string | undefined } => ({
  item: typeof s.item === 'string' ? s.item : undefined,
})

/** С этим возвращает страница оплаты. Дать подписку или монеты адрес не может. */
const fromPayment = (s: Record<string, unknown>): { payment?: 'done' | 'failed' | undefined } => ({
  payment: (['done', 'failed'] as const).find((x) => x === s.payment),
})

const routes = [
  createRoute({ ...guest, path: '/', component: Landing }),
  createRoute({ ...guest, path: '/signup', component: SignUp, staticData: { title: 'Регистрация' } }),
  createRoute({
    ...guest,
    path: '/login',
    component: Login,
    staticData: { title: 'Вход' },
    validateSearch: (s: Record<string, unknown>): { expired?: true } => (s.expired ? { expired: true } : {}),
  }),
  createRoute({
    getParentRoute: () => root,
    path: '/recovery-code',
    component: SaveCode,
    staticData: { title: 'Код восстановления' },
    beforeLoad: () => {
      if (!freshCode.value) throw redirect({ to: '/lobby' })
    },
  }),
  createRoute({
    getParentRoute: () => root,
    path: '/onboard',
    component: Onboard,
    ...opened,
    staticData: { title: 'Аватар' },
    beforeLoad: async ({ location }) => {
      await cleanPage(location)
      await requireMe(location)
    },
  }),
  createRoute({
    getParentRoute: () => root,
    path: '/forgot',
    component: Forgot,
    beforeLoad: ({ location }) => cleanPage(location),
    staticData: { title: 'Сброс пароля' },
  }),
  createRoute({
    getParentRoute: () => root,
    path: '/privacy',
    component: Privacy,
    ...opened,
    staticData: { title: 'Ваши данные' },
    beforeLoad: async ({ location }) => {
      await cleanPage(location)
      if (signedIn.get()) await queryClient.ensureQueryData(queries.me).catch(() => null)
    },
  }),
  createRoute({
    getParentRoute: () => root,
    path: '/rules',
    component: Rules,
    ...opened,
    staticData: { title: 'Правила игры' },
    // Роутер дополняет результат исходным адресом, поэтому чужое значение затираем явно.
    validateSearch: (s: Record<string, unknown>): { game?: 'nardy' | undefined } => ({
      game: s.game === 'nardy' ? 'nardy' : undefined,
    }),
    beforeLoad: async ({ location }) => {
      await cleanPage(location)
      if (signedIn.get()) await queryClient.ensureQueryData(queries.me).catch(() => null)
    },
  }),
  createRoute({
    getParentRoute: () => root,
    path: '/plus',
    component: Plus,
    staticData: { title: 'Дубль+' },
    validateSearch: fromPayment,
    // Что даёт подписка, видно и до входа.
    beforeLoad: async ({ location }) => {
      await cleanPage(location)
      if (!signedIn.get()) return
      const me = await queryClient.ensureQueryData(queries.me).catch((e) => {
        if (failureOf(e).code !== 'UNAUTHORIZED') throw e
        signedIn.set(false)
        return null
      })
      if (!me) return
      signedIn.set(true)
      plusSeen.set(me.plus.active)
      if (!me.nickname) throw redirect({ to: '/onboard' })
      connect()
    },
    ...opened,
  }),
  app.addChildren([
    createRoute({
      ...inApp,
      path: '/lobby',
      component: Lobby,
      staticData: { title: 'Лобби' },
      // Сумма из ссылки только подставляется в поле.
      validateSearch: (s: Record<string, unknown>): { stake?: number | undefined } => ({
        stake: stakeSchema.safeParse(Number(s.stake)).data,
      }),
    }),
    createRoute({
      ...inApp,
      path: '/search',
      component: Search,
      staticData: { title: 'Поиск соперника' },
      validateSearch: (s: Record<string, unknown>): { game: Game; stake: number } => ({
        game: GAMES.find((x) => x === s.game) ?? GAMES[0],
        stake: stakeSchema.safeParse(Number(s.stake)).data ?? 0,
      }),
      // Поиск начинает только кнопка: чужая ссылка не должна посадить за стол с крупной ставкой.
      beforeLoad: ({ search: { game, stake }, location }) => {
        if (stake && seeking.is(location.state.seek)) return
        if (stake) useSettings.getState().set({ game })
        throw redirect({ to: '/lobby', search: stake ? { stake } : {} })
      },
    }),
    createRoute({
      ...inApp,
      path: '/room/new',
      component: RoomNew,
      staticData: { title: 'Комната для друга' },
    }),
    createRoute({
      ...inApp,
      path: '/room/join',
      component: () => <RoomJoin />,
      staticData: { title: 'Войти по коду' },
    }),
    createRoute({ ...inApp, path: '/room/$code', component: Room, staticData: { title: 'Комната' } }),
    createRoute({ ...inApp, path: '/match/$id', component: Match, staticData: { title: 'Партия' } }),
    createRoute({ ...inApp, path: '/season', component: Season, staticData: { title: 'Сезон' } }),
    createRoute({ ...inApp, path: '/leaders', component: Leaders, staticData: { title: 'Таблица сезона' } }),
    createRoute({ ...inApp, path: '/chest', component: Chest, staticData: { title: 'Сундук' } }),
    createRoute({
      ...inApp,
      path: '/wallet',
      component: Wallet,
      staticData: { title: 'Кошелёк' },
      validateSearch: (
        s: Record<string, unknown>,
      ): ReturnType<typeof fromPayment> & { show?: 'purchase' } => ({
        ...fromPayment(s),
        ...(s.show === 'purchase' ? { show: 'purchase' } : {}),
      }),
    }),
    createRoute({
      ...inApp,
      // Старый адрес: пополнения больше нет, монеты дают за игру.
      path: '/wallet/topup',
      beforeLoad: () => {
        throw redirect({ to: '/wallet', replace: true })
      },
    }),
    createRoute({ ...inApp, path: '/profile', component: Profile, staticData: { title: 'Кабинет' } }),
    createRoute({ ...inApp, path: '/profile/levels', component: Levels, staticData: { title: 'Уровни' } }),
    createRoute({
      ...inApp,
      path: '/profile/stats',
      component: Stats,
      staticData: { title: 'Подробная статистика' },
    }),
    createRoute({ ...inApp, path: '/profile/history', component: History, staticData: { title: 'Партии' } }),
    createRoute({
      ...inApp,
      path: '/profile/history/$id',
      component: MatchReview,
      staticData: { title: 'Партия' },
    }),
    createRoute({
      ...inApp,
      path: '/profile/history/$id/analysis',
      component: Analysis,
      staticData: { title: 'Разбор партии' },
    }),
    createRoute({
      ...inApp,
      path: '/profile/history/$id/fair',
      component: FairCheck,
      staticData: { title: 'Проверка партии' },
    }),
    createRoute({
      ...inApp,
      path: '/shop',
      component: () => <Shop kind="background" />,
      validateSearch: shownItem,
      staticData: { title: 'Магазин' },
    }),
    createRoute({
      ...inApp,
      path: '/shop/tile',
      component: () => <Shop kind="tile" />,
      validateSearch: shownItem,
      staticData: { title: 'Магазин: кости' },
    }),
    createRoute({
      ...inApp,
      path: '/shop/checkers',
      component: () => <Shop kind="checkers" />,
      validateSearch: shownItem,
      staticData: { title: 'Магазин: шашки' },
    }),
    createRoute({
      ...inApp,
      path: '/shop/dice',
      component: () => <Shop kind="dice" />,
      validateSearch: shownItem,
      staticData: { title: 'Магазин: кубики' },
    }),
    createRoute({ ...inApp, path: '/shop/looks', component: Looks, staticData: { title: 'Мои наборы' } }),
    createRoute({ ...inApp, path: '/shop/sets', component: Sets, staticData: { title: 'Комплекты' } }),
    createRoute({ ...inApp, path: '/shop/sets/$id', component: SetPage, staticData: { title: 'Комплект' } }),
    createRoute({
      ...inApp,
      path: '/quests',
      component: () => <Quests period="d" />,
      staticData: { title: 'Задания' },
    }),
    createRoute({
      ...inApp,
      path: '/quests/week',
      component: () => <Quests period="w" />,
      staticData: { title: 'Задания недели' },
    }),
    createRoute({
      ...inApp,
      path: '/quests/achievements',
      component: AchievementList,
      staticData: { title: 'Достижения' },
    }),
    createRoute({
      ...inApp,
      // Старый адрес: раньше фоны жили в кабинете.
      path: '/profile/backgrounds',
      beforeLoad: () => {
        throw redirect({ to: '/shop', replace: true })
      },
    }),
    createRoute({
      ...inApp,
      path: '/profile/settings',
      component: Settings,
      staticData: { title: 'Настройки' },
    }),
    createRoute({
      ...inApp,
      path: '/profile/settings/ads',
      component: AdSettings,
      staticData: { title: 'Реклама' },
    }),
  ]),
] as const

export const router = createRouter({
  routeTree: root.addChildren(routes),
  defaultPreload: false,
  scrollRestoration: true,
  defaultErrorComponent: ServerError,
})

// Любой уход со страницы поиска его заканчивает, каким бы путём игрок ни ушёл.
router.subscribe('onBeforeLoad', ({ toLocation }) => {
  if (toLocation.pathname !== '/search') seeking.stop()
})
// Браузер вернул страницу из памяти такой, какой её оставили: с идущим поиском.
window.addEventListener('pageshow', (e) => {
  if (e.persisted && location.pathname === '/search') void router.navigate({ to: '/lobby', replace: true })
})

declare module '@tanstack/react-router' {
  interface HistoryState {
    /** Номер поиска, который запустила кнопка. */
    seek?: string
  }
  interface Register {
    router: typeof router
  }
  interface StaticDataRouteOption {
    title?: string
  }
}
