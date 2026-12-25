import type {
  Achievements,
  AnalysisState,
  ApiError,
  BonusResult,
  ChestOpened,
  Chests,
  CoinsInfo,
  DetailedStats,
  Equipped,
  ErrorCode,
  Game,
  Goal,
  ItemKind,
  ItemPurchase,
  Leaderboard,
  LookSets,
  MatchDetail,
  MatchSummary,
  Me,
  Outcome,
  Page,
  Period,
  PlusInfo,
  PlusPlan,
  PlusPlanId,
  Progress,
  QuestSet,
  ReliefResult,
  RoomInfo,
  Season,
  SeasonResult,
  Shop,
  Stats,
  StatsPeriod,
  Subscription,
  WalletEntry,
  WalletFilter,
} from '@domino/contracts'
import { infiniteQueryOptions, QueryClient, queryOptions } from '@tanstack/react-query'
import { nav } from './nav.ts'
import { chestsSeen, gamesSeen, matchSeen, nardySeen, noCodeSeen, questsSeen } from './session.ts'

/** Код ошибки сервера. OFFLINE: ответа не было. */
export type FailureCode = ErrorCode | 'OFFLINE'

export class ApiFailure extends Error {
  readonly code: FailureCode
  readonly fields: Record<string, string>
  /** Новая цена, если она изменилась. */
  readonly price: number | undefined
  constructor(code: FailureCode, fields: Record<string, string> = {}, price?: number) {
    super(code)
    this.name = 'ApiFailure'
    this.code = code
    this.fields = fields
    this.price = price
  }
}

export const failureOf = (e: unknown) => (e instanceof ApiFailure ? e : new ApiFailure('INTERNAL'))

/** timeout: после него считаем, что связи нет, и сами узнаём, чем всё кончилось. */
async function request<T>(method: string, path: string, body?: unknown, timeout?: number): Promise<T> {
  let res: Response
  try {
    res = await fetch(path, {
      method,
      ...(timeout ? { signal: AbortSignal.timeout(timeout) } : {}),
      ...(body === undefined
        ? {}
        : { body: JSON.stringify(body), headers: { 'content-type': 'application/json' } }),
    })
  } catch {
    throw new ApiFailure('OFFLINE')
  }
  const data = (await res.json().catch(() => null)) as (Partial<ApiError> & T) | null
  if (res.ok) return data as T
  // Вход был, но сервер его больше не признаёт.
  if (data?.code === 'UNAUTHORIZED' && queryClient.getQueryData(queries.me.queryKey)) nav.sessionLost()
  if (res.status === 429) throw new ApiFailure('RATE_LIMITED')
  if (res.status >= 500 && !data?.code) throw new ApiFailure('OFFLINE')
  throw new ApiFailure(data?.code ?? 'INTERNAL', data?.fields, data?.price)
}

const post = <T = unknown>(path: string, body: unknown = {}, timeout?: number) =>
  request<T>('POST', path, body, timeout)

export const api = {
  signUp: (nickname: string, password: string) =>
    post<{ recoveryCode: string }>('/api/auth/sign-up', { nickname, password, adult: true }),
  signIn: (nickname: string, password: string) => post('/api/auth/sign-in', { nickname, password }),
  recover: (nickname: string, code: string, newPassword: string) =>
    post<{ recoveryCode: string }>('/api/auth/recover', { nickname, code, newPassword }),
  changePassword: (current: string, next: string) =>
    post<{ recoveryCode: string }>('/api/me/password', { current, next }),
  newRecoveryCode: (password: string) => post<{ recoveryCode: string }>('/api/me/recovery', { password }),
  confirmRecoveryCode: () => post('/api/me/recovery/confirm'),
  signOut: () => post('/api/auth/sign-out'),
  me: async () => {
    const me = await request<Me>('GET', '/api/me')
    noCodeSeen.set(me.recovery !== 'saved')
    return me
  },
  updateProfile: (nickname: string, avatarId: number) =>
    request<Me>('PATCH', '/api/me/profile', { nickname, avatarId }),
  deleteAccount: (password: string) => request('DELETE', '/api/me', { password }),
  checkNickname: (value: string) =>
    request<{ available: boolean }>('GET', `/api/nicknames/check?${new URLSearchParams({ value })}`),
  createRoom: (room: { game: Game; stake: number }) => post<RoomInfo>('/api/rooms', room),
  room: (code: string) => request<RoomInfo>('GET', `/api/rooms/${encodeURIComponent(code)}`),
  joinRoom: (code: string) => post<{ matchId: string }>(`/api/rooms/${encodeURIComponent(code)}/join`),
  closeRoom: (code: string) => request('DELETE', `/api/rooms/${encodeURIComponent(code)}`),
  shop: () => request<Shop>('GET', '/api/shop'),
  buyItem: (kind: ItemKind, id: string, price: number) =>
    post<ItemPurchase>(`/api/shop/${kind}/${encodeURIComponent(id)}/purchase`, { price }, 15_000),
  equip: (kind: ItemKind, id: string) =>
    request<{ equipped: Equipped }>('PUT', '/api/me/equipped', { kind, id }),
  setGoal: (goal: { kind: ItemKind; id: string } | null) =>
    request<{ goal: Goal | null }>('PUT', '/api/me/goal', goal),
  progress: async () => {
    const progress = await request<Progress>('GET', '/api/progress')
    questsSeen.set(progress)
    return progress
  },
  achievements: () => request<Achievements>('GET', '/api/achievements'),
  replaceQuest: (period: Period, slot: number) => post<QuestSet>('/api/me/quests/replace', { period, slot }),
  takeBonus: () => post<BonusResult>('/api/me/bonus'),
  takeRelief: () => post<ReliefResult>('/api/me/relief'),
  openChest: (id: string, timeout: number) =>
    post<ChestOpened>(`/api/chests/${encodeURIComponent(id)}/open`, {}, timeout),
  seasonSeen: () => post('/api/season/last/seen'),
  /** Можно ли показать рекламу за эту партию. Ответ «да» сразу засчитан. */
  nextAd: (matchId: string, timeout: number) =>
    post<{ show: boolean }>('/api/ads/next', { matchId }, timeout),
  checkout: (plan: PlusPlanId) => post<{ url: string }>('/api/billing/checkout', { plan }),
  buyCoins: (packId: string) =>
    post<{ id: string; url: string }>('/api/billing/checkout', { kind: 'coins', packId }),
  refundCoins: (id: string) => post<CoinsInfo>(`/api/coins/purchases/${encodeURIComponent(id)}/refund`),
  repayCoins: () => post<{ balance: number }>('/api/coins/debt/repay'),
  billingPortal: () => post<{ url: string }>('/api/billing/portal'),
  cancelPlus: () => post<{ subscription: Subscription | null }>('/api/billing/cancel'),
  plusSeen: (what: 'month' | 'end') => post('/api/plus/seen', { what }),
  plusBadge: (show: boolean) => request<{ show: boolean }>('PUT', '/api/plus/badge', { show }),
  orderAnalysis: (id: string) => post<AnalysisState>(`/api/matches/${encodeURIComponent(id)}/analysis`),
  saveLook: (name: string) => post<LookSets>('/api/looks', { name }),
  renameLook: (id: string, name: string) => request<LookSets>('PATCH', `/api/looks/${id}`, { name }),
  removeLook: (id: string) => request<LookSets>('DELETE', `/api/looks/${id}`),
  wearLook: (id: string) => post<{ equipped: Equipped }>(`/api/looks/${id}/wear`),
  playBot: (game: Game) => post<{ matchId: string }>('/api/matches/bot', { game }),
}

const page = (path: string, params: Record<string, string | undefined>) => {
  const query = new URLSearchParams(Object.entries(params).filter((p): p is [string, string] => !!p[1]))
  return `${path}?${query}`
}

export const queries = {
  me: queryOptions({ queryKey: ['me'], queryFn: api.me, staleTime: 60_000 }),
  stats: (game: Game) =>
    queryOptions({
      queryKey: ['stats', game],
      queryFn: () => request<Stats>('GET', page('/api/me/stats', { game })),
    }),
  matches: (game?: Game, result?: Outcome) =>
    infiniteQueryOptions({
      queryKey: ['matches', game ?? 'all', result ?? 'all'],
      queryFn: ({ pageParam }) =>
        request<Page<MatchSummary>>('GET', page('/api/me/matches', { game, result, cursor: pageParam })),
      initialPageParam: undefined as string | undefined,
      getNextPageParam: (last) => last.nextCursor ?? undefined,
    }),
  match: (id: string) =>
    queryOptions({
      queryKey: ['match', id],
      queryFn: async () => {
        const match = await request<MatchDetail>('GET', `/api/matches/${encodeURIComponent(id)}`)
        nardySeen.set(match.game === 'nardy')
        matchSeen.set(match)
        return match
      },
      staleTime: Number.POSITIVE_INFINITY,
    }),
  entries: (kind?: WalletFilter) =>
    infiniteQueryOptions({
      queryKey: ['entries', kind ?? 'all'],
      queryFn: ({ pageParam }) =>
        request<Page<WalletEntry>>('GET', page('/api/wallet/entries', { kind, cursor: pageParam })),
      initialPageParam: undefined as string | undefined,
      getNextPageParam: (last) => last.nextCursor ?? undefined,
    }),
  shop: queryOptions({ queryKey: ['shop'], queryFn: api.shop }),
  progress: queryOptions({ queryKey: ['progress'], queryFn: api.progress }),
  achievements: queryOptions({ queryKey: ['achievements'], queryFn: api.achievements }),
  season: queryOptions({ queryKey: ['season'], queryFn: () => request<Season>('GET', '/api/season') }),
  /** null: итога нет или его уже видели. */
  seasonLast: queryOptions({
    queryKey: ['season-last'],
    queryFn: () => request<SeasonResult | null>('GET', '/api/season/last'),
  }),
  leaders: (game: Game) =>
    queryOptions({
      queryKey: ['leaders', game],
      queryFn: async () => {
        const board = await request<Leaderboard>('GET', page('/api/leaderboard', { game }))
        gamesSeen[game].set(board.me.games)
        return board
      },
    }),
  plus: queryOptions({ queryKey: ['plus'], queryFn: () => request<PlusInfo>('GET', '/api/plus') }),
  /** Цены для тех, кто ещё не вошёл. */
  plans: queryOptions({
    queryKey: ['plans'],
    queryFn: () => request<{ plans: PlusPlan[] }>('GET', '/api/plus/plans'),
  }),
  coins: queryOptions({ queryKey: ['coins'], queryFn: () => request<CoinsInfo>('GET', '/api/coins') }),
  analysis: (id: string) =>
    queryOptions({
      queryKey: ['analysis', id],
      queryFn: () => request<AnalysisState>('GET', `/api/matches/${encodeURIComponent(id)}/analysis`),
    }),
  detailed: (game: Game, period: StatsPeriod) =>
    queryOptions({
      queryKey: ['detailed', game, period],
      queryFn: () => {
        const zone = Intl.DateTimeFormat().resolvedOptions().timeZone
        return request<DetailedStats>('GET', page('/api/me/stats/detailed', { game, period, zone }))
      },
    }),
  looks: queryOptions({ queryKey: ['looks'], queryFn: () => request<LookSets>('GET', '/api/looks') }),
  chests: queryOptions({
    queryKey: ['chests'],
    queryFn: async () => {
      const chests = await request<Chests>('GET', '/api/chests')
      chestsSeen.set(chests.next ? chests.count : 0)
      return chests
    },
  }),
  room: (code: string) =>
    queryOptions({ queryKey: ['room', code], queryFn: () => api.room(code), staleTime: 0, gcTime: 0 }),
}

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      // Скелетон при первом открытии уже запросил данные: сама страница не спрашивает о них второй раз.
      staleTime: 1_000,
      // Повторяем только сбои связи: понятный отказ сервера от повтора не изменится.
      // Без сети не ждём молча: говорим, что связи нет, а когда она вернётся, спросим снова сами.
      networkMode: 'always',
      refetchOnReconnect: true,
      retry: (count, error) => count < 2 && failureOf(error).code === 'OFFLINE',
    },
  },
})

/**
 * Ждём первого ответа, хорошего или плохого. Просто isPending здесь нельзя: после ошибки открытый экран
 * спрашивает ещё раз, isPending возвращается, скелетон закрывает экран, и так по кругу без конца.
 */
export const waits = (...queries: { isPending: boolean; errorUpdateCount: number }[]) =>
  queries.some((q) => q.isPending && !q.errorUpdateCount)

export const patchMe = (patch: Partial<Me>) => {
  if (patch.recovery) noCodeSeen.set(patch.recovery !== 'saved')
  queryClient.setQueryData(queries.me.queryKey, (me) => (me ? { ...me, ...patch } : me))
}

/** После партии списки, статистика и награды устарели. */
export function refreshAccount() {
  for (const key of [
    'me',
    'stats',
    'matches',
    'entries',
    'progress',
    'achievements',
    'season',
    'leaders',
    'detailed',
  ])
    void queryClient.invalidateQueries({ queryKey: [key] })
}
