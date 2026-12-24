import { z } from 'zod'

export const APP_NAME = 'Дубль'
export const STAKES = [50, 100, 250, 500, 1000] as const
export const MIN_STAKE = STAKES[0]
export const AVATAR_COUNT = 6
export const TOPUP_MIN = 100
export const TOPUP_MAX = 10_000
export const TOPUP_DAY_LIMIT = 10_000
export const SIGNUP_BONUS = 1_000
export const PASSWORD_MIN = 8
export const PASSWORD_MAX = 128
export const CHAT_MAX = 200
export const TURN_MS = 30_000
export const RESERVE_MS = 120_000
export const RETURN_MS = 60_000
export const START_DELAY_MS = 3_000
export const SEED_WINDOW_MS = 2_000
export const REMATCH_MS = 20_000
export const PASS_DELAY_MS = 1_500
export const QUEUE_SLOW_MS = 30_000
export const ROOM_TTL_MS = 15 * 60_000

export const errorCodes = [
  'UNAUTHORIZED',
  'EMAIL_NOT_VERIFIED',
  'VALIDATION_FAILED',
  'NICKNAME_TAKEN',
  'INSUFFICIENT_FUNDS',
  'TOPUP_LIMIT_EXCEEDED',
  'TOPUP_FAILED',
  'ALREADY_IN_MATCH',
  'ROOM_NOT_FOUND',
  'ROOM_EXPIRED',
  'ROOM_HOST_AWAY',
  'NOT_YOUR_TURN',
  'ILLEGAL_MOVE',
  'VERSION_CONFLICT',
  'REMATCH_UNAVAILABLE',
  'RATE_LIMITED',
  'NOT_FOUND',
  'MATCH_NOT_FOUND',
  'FORBIDDEN',
  'INTERNAL',
] as const
export type ErrorCode = (typeof errorCodes)[number]
export type ApiError = { code: ErrorCode; message: string; fields?: Record<string, string> }

// ---- входные данные

export const stakeSchema = z.union(STAKES.map((s) => z.literal(s)))
export type Stake = z.infer<typeof stakeSchema>
export const nicknameSchema = z
  .string()
  .regex(/^[\p{L}\p{N}_]{3,16}$/u, 'От 3 до 16 символов: буквы, цифры, _')
export const roomCodeSchema = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-Z0-9]{6}$/)
export const profilePatchSchema = z.strictObject({
  nickname: nicknameSchema,
  avatarId: z
    .number()
    .int()
    .min(0)
    .max(AVATAR_COUNT - 1),
})
export const deleteAccountSchema = z.strictObject({
  password: z.string().min(1).max(PASSWORD_MAX, 'Пароль не подошёл'),
})
export const topupSchema = z.strictObject({
  amount: z.number().int().min(TOPUP_MIN).max(TOPUP_MAX),
  clientKey: z.uuid(),
  simulate: z.literal('fail').optional(),
})
export const createRoomSchema = z.strictObject({ stake: stakeSchema })
export const matchResultFilter = z.enum(['win', 'loss', 'draw'])
export const walletKindFilter = z.enum(['match', 'topup'])

const tileSchema = z.string().regex(/^[0-6]-[0-6]$/)
const matchRef = z.strictObject({ matchId: z.uuid() })
export const socketCommands = {
  'queue:join': z.strictObject({ stake: stakeSchema }),
  'queue:leave': z.strictObject({}),
  'match:seed': matchRef.extend({ seed: z.string().regex(/^[0-9a-f]{32}$/) }),
  'match:play': matchRef.extend({
    version: z.number().int(),
    tile: tileSchema,
    end: z.enum(['left', 'right']),
  }),
  'match:draw': matchRef.extend({ version: z.number().int() }),
  'match:resign': matchRef,
  'rematch:offer': matchRef,
  'rematch:cancel': matchRef,
  'rematch:decline': matchRef,
  'chat:send': matchRef.extend({
    text: z
      .string()
      .trim()
      .min(1)
      .max(CHAT_MAX)
      .regex(/^\P{Cc}*$/u),
  }),
}
export type CommandName = keyof typeof socketCommands
export type CommandData<K extends CommandName> = z.infer<(typeof socketCommands)[K]>

// ---- ответы HTTP

export type Seat = 0 | 1
export type MatchMode = 'ranked' | 'room' | 'bot'
export type FinishReason = 'out' | 'blocked' | 'resign' | 'timeout' | 'disconnect'
export type Outcome = 'win' | 'loss' | 'draw'
export type Page<T> = { items: T[]; nextCursor: string | null }

export type Me = {
  id: string
  email: string
  nickname: string | null
  avatarId: number
  rating: number
  games: number
  createdAt: string
  balance: number
  topupRemaining: number
  activeMatchId: string | null
  /** Комната, которую игрок открыл и в которой ждёт друга. */
  openRoom: { code: string; stake: number } | null
}
export type Stats = {
  rating: number
  games: number
  wins: number
  losses: number
  draws: number
  bestStreak: number
}
export type Player = {
  kind: 'human' | 'bot' | 'deleted'
  nickname: string
  avatarId: number
  rating: number | null
}
export type MatchSummary = {
  id: string
  mode: MatchMode
  opponent: Player
  stake: number
  outcome: Outcome
  reason: FinishReason
  delta: number
  finishedAt: string
}
export type MatchMove =
  | { type: 'played'; seat: Seat; tile: string; end: 'left' | 'right' }
  | { type: 'drew'; seat: Seat; count: number; tiles: string[] }
  | { type: 'passed'; seat: Seat }
export type PlacedTile = { tile: string; left: number; right: number; seat: Seat }
export type MatchDetail = MatchSummary & {
  you: Seat
  players: [Player, Player]
  chain: PlacedTile[]
  opening: string | null
  moves: MatchMove[]
  hands: [string[], string[]]
  pips: [number, number]
  ratingBefore: number | null
  ratingAfter: number | null
  /** null: партия закончилась до раздачи. */
  deal: { hash: string; secret: string; seeds: [string, string]; tiles: string[] } | null
}
export type WalletKind = 'signup_bonus' | 'topup' | 'stake_hold' | 'payout' | 'refund'
export type WalletEntry = {
  id: string
  kind: WalletKind
  amount: number
  balanceAfter: number
  opponent: string | null
  cancelled: boolean
  createdAt: string
}
export type TopupResult = { balance: number; amount: number; topupRemaining: number }
export type RoomInfo = {
  code: string
  stake: number
  host: { nickname: string; avatarId: number }
  mine: boolean
  expiresAt: string
}

// ---- события сокета

export type TableCommand =
  { type: 'play'; tile: string; end: 'left' | 'right' } | { type: 'draw' } | { type: 'pass' }
export type PublicEvent =
  | { type: 'played'; seat: Seat; tile: string; end: 'left' | 'right' }
  | { type: 'drew'; seat: Seat; count: number; tiles?: string[] }
  | { type: 'passed'; seat: Seat }
export type Clock = { serverNow: number; turnEndsAt: number; reserveMs: [number, number] }
export type PlayerView = {
  matchId: string
  version: number
  stake: number
  you: Seat
  chain: PlacedTile[]
  hand: string[]
  ends: null | { left: number; right: number }
  opening: string | null
  opponentCount: number
  boneyardCount: number
  turn: Seat
  legal: TableCommand[]
  lastEvents: PublicEvent[]
  /** Все события партии глазами игрока: список ходов и подсветка последней кости. */
  log: PublicEvent[]
  clock: Clock
}
export type Presence = {
  matchId: string
  seat: Seat
  online: boolean
  returnBy: number | null
  serverNow: number
}
export type MatchFound = {
  matchId: string
  mode: MatchMode
  opponent: Player
  yourRating: number
  stake: number
  you: Seat
  dealHash: string
  seedBy: number
  startsAt: number
  serverNow: number
}
export type MatchFinished = {
  matchId: string
  mode: MatchMode
  stake: number
  you: Seat
  outcome: Outcome
  reason: FinishReason
  hands: [string[], string[]]
  pips: [number, number]
  delta: number
  ratingBefore: number | null
  ratingAfter: number | null
}
export type RematchCloseReason = 'declined' | 'expired' | 'own_funds' | 'opponent_unavailable' | 'started'
export type RematchState = {
  matchId: string
  status: 'open' | 'offered' | 'closed'
  by: Seat | null
  reason: RematchCloseReason | null
  expiresAt: number
  serverNow: number
}
export type QueueStatus = {
  state: 'waiting' | 'slow' | 'left'
  stake: number
  waitedMs: number
  /** null: ограничения по рейтингу уже нет. */
  range: [number, number] | null
  code?: ErrorCode
}
export type ChatMessage = { id: string; matchId: string; seat: Seat; text: string; at: number }

export type ServerEvents = {
  'queue:status': (data: QueueStatus) => void
  'match:found': (data: MatchFound) => void
  'match:state': (data: PlayerView) => void
  'match:presence': (data: Presence) => void
  'match:finished': (data: MatchFinished) => void
  'match:cancelled': (data: { matchId: string; refund: number }) => void
  'rematch:state': (data: RematchState) => void
  'chat:message': (data: ChatMessage) => void
  'wallet:balance': (data: { balance: number }) => void
  'room:updated': (data: {
    code: string
    status: 'started' | 'closed' | 'expired'
    matchId: string | null
  }) => void
}
export type Ack = { ok: true } | { ok: false; code: ErrorCode }
export type ClientEvents = {
  [K in CommandName]: (data: CommandData<K>, ack: (reply: Ack) => void) => void
}
