import type {
  ApiError,
  ErrorCode,
  Game,
  MatchDetail,
  MatchSummary,
  Me,
  Outcome,
  Page,
  RoomInfo,
  Stats,
  TopupResult,
  WalletEntry,
} from '@domino/contracts'
import { infiniteQueryOptions, QueryClient, queryOptions } from '@tanstack/react-query'
import { nav } from './nav.ts'

/** Код ошибки сервера. OFFLINE: ответа не было. Коды входа приходят от Better Auth. */
export type FailureCode =
  | ErrorCode
  | 'OFFLINE'
  | 'INVALID_EMAIL_OR_PASSWORD'
  | 'INVALID_OTP'
  | 'OTP_EXPIRED'
  | 'TOO_MANY_ATTEMPTS'
  | 'INVALID_TOKEN'
  | 'INVALID_EMAIL'
  | 'PASSWORD_TOO_SHORT'
  | 'PASSWORD_TOO_LONG'

export class ApiFailure extends Error {
  readonly code: FailureCode
  readonly fields: Record<string, string>
  constructor(code: FailureCode, fields: Record<string, string> = {}) {
    super(code)
    this.name = 'ApiFailure'
    this.code = code
    this.fields = fields
  }
}

export const failureOf = (e: unknown) => (e instanceof ApiFailure ? e : new ApiFailure('INTERNAL'))

async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  let res: Response
  try {
    res = await fetch(path, {
      method,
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
  throw new ApiFailure(data?.code ?? 'INTERNAL', data?.fields)
}

const post = <T = unknown>(path: string, body: unknown = {}) => request<T>('POST', path, body)

export const api = {
  signUp: (email: string, password: string) =>
    post('/api/auth/sign-up/email', { name: 'Игрок', email, password }),
  signIn: (email: string, password: string) => post('/api/auth/sign-in/email', { email, password }),
  verify: (email: string, otp: string) => post('/api/auth/email-otp/verify-email', { email, otp }),
  sendCode: (email: string) =>
    post('/api/auth/email-otp/send-verification-otp', { email, type: 'email-verification' }),
  forgot: (email: string) => post('/api/auth/request-password-reset', { email }),
  reset: (token: string, newPassword: string) => post('/api/auth/reset-password', { token, newPassword }),
  signOut: () => post('/api/auth/sign-out'),
  me: () => request<Me>('GET', '/api/me'),
  updateProfile: (nickname: string, avatarId: number) =>
    request<Me>('PATCH', '/api/me/profile', { nickname, avatarId }),
  deleteAccount: (password: string) => request('DELETE', '/api/me', { password }),
  checkNickname: (value: string) =>
    request<{ available: boolean }>('GET', `/api/nicknames/check?${new URLSearchParams({ value })}`),
  topup: (amount: number, clientKey: string, simulate?: 'fail') =>
    post<TopupResult>('/api/topups', { amount, clientKey, simulate }),
  createRoom: (room: { game: Game; stake: number }) => post<RoomInfo>('/api/rooms', room),
  room: (code: string) => request<RoomInfo>('GET', `/api/rooms/${encodeURIComponent(code)}`),
  joinRoom: (code: string) => post<{ matchId: string }>(`/api/rooms/${encodeURIComponent(code)}/join`),
  closeRoom: (code: string) => request('DELETE', `/api/rooms/${encodeURIComponent(code)}`),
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
      queryFn: () => request<MatchDetail>('GET', `/api/matches/${encodeURIComponent(id)}`),
      staleTime: Number.POSITIVE_INFINITY,
    }),
  entries: (kind?: 'match' | 'topup') =>
    infiniteQueryOptions({
      queryKey: ['entries', kind ?? 'all'],
      queryFn: ({ pageParam }) =>
        request<Page<WalletEntry>>('GET', page('/api/wallet/entries', { kind, cursor: pageParam })),
      initialPageParam: undefined as string | undefined,
      getNextPageParam: (last) => last.nextCursor ?? undefined,
    }),
  room: (code: string) =>
    queryOptions({ queryKey: ['room', code], queryFn: () => api.room(code), staleTime: 0, gcTime: 0 }),
}

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      // Повторяем только сбои связи: понятный отказ сервера от повтора не изменится.
      retry: (count, error) => count < 2 && failureOf(error).code === 'OFFLINE',
    },
  },
})

export const patchMe = (patch: Partial<Me>) =>
  queryClient.setQueryData(queries.me.queryKey, (me) => (me ? { ...me, ...patch } : me))

/** После партии или пополнения списки и статистика устарели. */
export function refreshAccount() {
  for (const key of ['me', 'stats', 'matches', 'entries'])
    void queryClient.invalidateQueries({ queryKey: [key] })
}
