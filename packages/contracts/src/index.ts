import { z } from 'zod'

export const APP_NAME = 'Дубль'
export const GAMES = ['domino', 'nardy'] as const
export type Game = (typeof GAMES)[number]
export const START_RATING = 1500
/** Готовые кнопки. Поставить можно любую целую сумму от MIN_STAKE до MAX_STAKE. */
export const STAKES = [50, 100, 250, 500, 1000] as const
export const MIN_STAKE = 50
export const MAX_STAKE = 10_000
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
  'INVALID_CREDENTIALS',
  'RECOVERY_FAILED',
  'PASSWORD_TOO_SHORT',
  'PASSWORD_TOO_LONG',
  'PASSWORD_TOO_WEAK',
  'VALIDATION_FAILED',
  'NICKNAME_TAKEN',
  'INSUFFICIENT_FUNDS',
  'PRICE_CHANGED',
  'BACKGROUND_NOT_OWNED',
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
export type ApiError = {
  code: ErrorCode
  message: string
  fields?: Record<string, string>
  /** Только у PRICE_CHANGED: сколько фон стоит сейчас. */
  price?: number
}

// ---- входные данные

export const gameSchema = z.enum(GAMES)
export const stakeSchema = z.number().int().min(MIN_STAKE).max(MAX_STAKE)
export type Stake = z.infer<typeof stakeSchema>
/** Во что и на сколько играть. */
export type Table = { game: Game; stake: Stake }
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
/** Ники видны всем, поэтому пароли, которые пробуют первыми, не принимаем. */
const COMMON = [
  'password',
  'qwerty',
  'qwertyui',
  'qwertyuiop',
  'йцукен',
  'йцукенгш',
  'пароль',
  'domino',
  'дубль',
]
export const isWeakPassword = (password: string, nickname: string) => {
  const value = password.toLowerCase()
  const word = value.replace(/[\d\s!._-]+$/, '')
  return (
    value.includes(nickname.toLowerCase()) ||
    new Set(value).size < 4 ||
    '01234567890123456789'.includes(value) ||
    '98765432109876543210'.includes(value) ||
    COMMON.includes(word)
  )
}
const password = z.string().min(1).max(PASSWORD_MAX)
export const signUpSchema = z.strictObject({
  nickname: nicknameSchema,
  password: z.string(),
  adult: z.literal(true),
})
/** Ник. У аккаунтов, созданных до входа по нику, подходит и почта. */
const loginName = z
  .string()
  .trim()
  .min(1)
  .max(254)
  .regex(/^\P{Cc}*$/u)
export const signInSchema = z.strictObject({ nickname: loginName, password: z.string().min(1) })
/** Код восстановления: 16 знаков из 25 без похожих, это 74 бита. Вводить можно в любом регистре и без дефисов. */
export const RECOVERY_LENGTH = 16
/** Для кодов комнат и восстановления. Без похожих знаков: нет 0 и O, 1, I и L, 5 и S, 8 и B, 2 и Z. */
export const CODE_ALPHABET = '34679ACDEFGHJKMNPQRTUVWXY'
export const cleanRecoveryCode = (value: string) => value.toUpperCase().replace(/[^A-Z0-9]/g, '')
export const recoverSchema = z.strictObject({
  nickname: loginName,
  code: z.string().max(64),
  newPassword: z.string(),
})
export const changePasswordSchema = z.strictObject({ current: password, next: z.string() })
export const newRecoverySchema = z.strictObject({ password })
export const deleteAccountSchema = z.strictObject({
  password: z.string().min(1).max(PASSWORD_MAX, 'Пароль не подошёл'),
})
export const topupSchema = z.strictObject({
  amount: z.number().int().min(TOPUP_MIN).max(TOPUP_MAX),
  clientKey: z.uuid(),
  simulate: z.literal('fail').optional(),
})
export const createRoomSchema = z.strictObject({ game: gameSchema, stake: stakeSchema })
export const botMatchSchema = z.strictObject({ game: gameSchema })
/** Цена, которую видел игрок: дороже без нового согласия не продаём. */
export const purchaseSchema = z.strictObject({ price: z.number().int().min(0) })
export const backgroundSchema = z.strictObject({ id: z.string().max(40) })
export const matchResultFilter = z.enum(['win', 'loss', 'draw'])
export const walletKindFilter = z.enum(['match', 'topup'])

const tileSchema = z.string().regex(/^[0-6]-[0-6]$/)
const matchRef = z.strictObject({ matchId: z.uuid() })
export const socketCommands = {
  'queue:join': z.strictObject({ game: gameSchema, stake: stakeSchema }),
  /** Согласие сыграть и на другом столе. Свой поиск продолжается. */
  'queue:accept': z.strictObject({ game: gameSchema, stake: stakeSchema }),
  'queue:leave': z.strictObject({}),
  'match:seed': matchRef.extend({ seed: z.string().regex(/^[0-9a-f]{32}$/) }),
  'match:play': matchRef.extend({
    version: z.number().int(),
    tile: tileSchema,
    end: z.enum(['left', 'right']),
  }),
  'match:draw': matchRef.extend({ version: z.number().int() }),
  'match:move': matchRef.extend({
    version: z.number().int(),
    moves: z
      .array(z.strictObject({ from: z.number().int().min(0).max(23), die: z.number().int().min(1).max(6) }))
      .min(1)
      .max(4),
  }),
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
  nickname: string | null
  avatarId: number
  ratings: Record<Game, { rating: number; games: number }>
  createdAt: string
  balance: number
  topupRemaining: number
  activeMatchId: string | null
  /** Комната, которую игрок открыл и в которой ждёт друга. */
  /** Код восстановления: нет, выдан, игрок подтвердил, что записал. */
  recovery: 'none' | 'unconfirmed' | 'saved'
  openRoom: { code: string; game: Game; stake: number } | null
  /** Фон стола. */
  background: string
}
export type Stats = {
  rating: number
  games: number
  wins: number
  losses: number
  draws: number
  bestStreak: number
  /** Победы с марсом. В домино всегда 0. */
  mars: number
}
export type Player = {
  kind: 'human' | 'bot' | 'deleted'
  nickname: string
  avatarId: number
  rating: number | null
}
export type MatchSummary = {
  id: string
  game: Game
  mode: MatchMode
  opponent: Player
  stake: number
  outcome: Outcome
  reason: FinishReason
  delta: number
  /** Нарды: проигравший не выбросил ни одной шашки. */
  mars: boolean
  finishedAt: string
}
export type DominoMove =
  | { type: 'played'; seat: Seat; tile: string; end: 'left' | 'right' }
  | { type: 'drew'; seat: Seat; count: number; tiles: string[] }
  | { type: 'passed'; seat: Seat }
export type PlacedTile = { tile: string; left: number; right: number; seat: Seat }
export type Dice = [number, number]
export type NardyStep = { from: number; die: number }
export type NardyMove =
  | { type: 'opened' | 'rolled'; seat: Seat; n: number; dice: Dice }
  | { type: 'moved'; seat: Seat; moves: NardyStep[] }
  | { type: 'passed'; seat: Seat }
type DetailBase = {
  you: Seat
  players: [Player, Player]
  ratingBefore: number | null
  ratingAfter: number | null
}
type Proof = { hash: string; secret: string; seeds: [string, string] }
export type DominoDetail = MatchSummary &
  DetailBase & {
    game: 'domino'
    chain: PlacedTile[]
    opening: string | null
    moves: DominoMove[]
    hands: [string[], string[]]
    pips: [number, number]
    /** null: партия закончилась до раздачи. */
    deal: (Proof & { tiles: string[] }) | null
  }
export type NardyDetail = MatchSummary &
  DetailBase & {
    game: 'nardy'
    points: [number[], number[]]
    off: [number, number]
    moves: NardyMove[]
    /** null: партия закончилась до первого броска. seat пуст у розыгрыша первого хода. */
    deal: (Proof & { rolls: { n: number; seat: Seat | null; dice: Dice }[] }) | null
  }
export type MatchDetail = DominoDetail | NardyDetail
export type WalletKind = 'signup_bonus' | 'topup' | 'stake_hold' | 'payout' | 'refund' | 'purchase'
export type WalletEntry = {
  id: string
  kind: WalletKind
  amount: number
  balanceAfter: number
  opponent: string | null
  /** Игра, за которую удержана или выплачена ставка. */
  game: Game | null
  cancelled: boolean
  /** Фон, купленный этой операцией. */
  backgroundId: string | null
  createdAt: string
}
export type Background = { id: string; price: number; owned: boolean }
export type Backgrounds = { items: Background[]; selected: string }
export type BackgroundPurchase = { selected: string; balance: number }
export type TopupResult = { balance: number; amount: number; topupRemaining: number }
export type RoomInfo = {
  code: string
  game: Game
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
type ViewBase = {
  matchId: string
  version: number
  stake: number
  you: Seat
  turn: Seat
  clock: Clock
}
export type DominoView = ViewBase & {
  game: 'domino'
  chain: PlacedTile[]
  hand: string[]
  ends: null | { left: number; right: number }
  opening: string | null
  opponentCount: number
  boneyardCount: number
  legal: TableCommand[]
  lastEvents: PublicEvent[]
  /** Все события партии глазами игрока: список ходов и подсветка последней кости. */
  log: PublicEvent[]
}
export type NardyView = ViewBase & {
  game: 'nardy'
  /** Сколько шашек на каждом пункте, у каждого по своему пути: 0 — голова, 18–23 — дом. */
  points: [number[], number[]]
  off: [number, number]
  dice: Dice
  rollNo: number
  firstTurn: [boolean, boolean]
  /** false: ходить нечем, сервер пропустит ход сам. */
  canMove: boolean
  lastEvents: NardyMove[]
  log: NardyMove[]
}
export type PlayerView = DominoView | NardyView
export type Presence = {
  matchId: string
  seat: Seat
  online: boolean
  returnBy: number | null
  serverNow: number
}
export type MatchFound = {
  matchId: string
  game: Game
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
type FinishedBase = {
  matchId: string
  mode: MatchMode
  stake: number
  you: Seat
  outcome: Outcome
  reason: FinishReason
  delta: number
  ratingBefore: number | null
  ratingAfter: number | null
}
export type DominoFinished = FinishedBase & {
  game: 'domino'
  hands: [string[], string[]]
  pips: [number, number]
}
export type NardyFinished = FinishedBase & { game: 'nardy'; off: [number, number]; mars: boolean }
export type MatchFinished = DominoFinished | NardyFinished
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
  game: Game
  stake: number
  waitedMs: number
  /** null: ограничения по рейтингу уже нет. */
  range: [number, number] | null
  /** Где сейчас ждут другие игроки: другая игра или ставка. */
  others: Table[]
  /** На какие ещё столы игрок согласился. */
  also: Table[]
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
