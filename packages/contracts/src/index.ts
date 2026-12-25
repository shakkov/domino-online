import { z } from 'zod'

export const APP_NAME = 'Дубль'
export const GAMES = ['domino', 'nardy'] as const
export type Game = (typeof GAMES)[number]
export const START_RATING = 1500
/** Готовые кнопки. Поставить можно любую целую сумму от MIN_STAKE до MAX_STAKE. */
export const STAKES = [50, 100, 250, 500, 1000] as const
export const MIN_STAKE = 50
export const MAX_STAKE = 20_000
export const AVATAR_COUNT = 6
export const TOPUP_MIN = 100
export const TOPUP_MAX = 10_000
export const TOPUP_DAY_LIMIT = 10_000
export const SIGNUP_BONUS = 1_000
/** Ежедневный бонус: семь шагов по кругу, пропуск дня ничего не сбрасывает. */
/** Монеты за шаг сезона: первая, вторая и третья десятка. */
export const SEASON_COINS = [40, 60, 80] as const
export const BONUS_STEPS = [30, 40, 50, 60, 70, 80, 120] as const
/** Опыт за партию. botGames: сколько партий с ботом за день его дают. */
export const MATCH_XP = { human: 20, win: 10, draw: 5, bot: 10, botGames: 3 }
/** 200 уровней, 10 званий по 20. Дальше вместо уровней копятся звёзды, в базе это уровни 201, 202 и так далее. */
export const MAX_LEVEL = 200
export const RANK_SIZE = 20
/** Сколько опыта от этого уровня до следующего. */
export const levelStep = (level: number) => (level < MAX_LEVEL ? 50 + 14 * (level - 1) : 3_000)
export const levelCoins = (level: number) => (level % RANK_SIZE ? 50 : 500)
/** Сезон: 30 шагов по столько очков. Очки это опыт за партии и задания. */
export const SEASON_STEPS = 30
export const SEASON_STEP_XP = 350
/** Лиги от младшей к старшей: рейтинг, с которого начинается каждая. */
export const LEAGUES = [
  { id: 'bronze', from: 0 },
  { id: 'silver', from: 1_400 },
  { id: 'gold', from: 1_550 },
  { id: 'platinum', from: 1_700 },
  { id: 'diamond', from: 1_850 },
] as const
export type League = (typeof LEAGUES)[number]['id']
export const leagueOf = (rating: number): League => LEAGUES.findLast((l) => rating >= l.from)?.id ?? 'bronze'
/** Столько рейтинговых партий за сезон нужно для лиги и места в таблице. */
export const LEAGUE_GAMES = 5
/** Сколько строк в таблице сезона. */
export const LEADERS = 100
/** Скины из сундука, от частых к редким. */
export const RARITIES = ['common', 'rare', 'special'] as const
export type Rarity = (typeof RARITIES)[number]
/** Помощь раз в день: если монет меньше RELIEF_BELOW, доводит счёт до RELIEF_TO. */
export const RELIEF_BELOW = 50
export const RELIEF_TO = 200
export const PASSWORD_MIN = 8
export const PASSWORD_MAX = 128
export const CHAT_MAX = 200
export const TURN_MS = 30_000
export const RESERVE_MS = 120_000
export const RETURN_MS = 60_000
export const START_DELAY_MS = 3_000
export const SEED_WINDOW_MS = 2_000
export const REMATCH_MS = 20_000
/** Согласны оба: столько ждём, пока каждый досмотрит рекламу. */
export const REMATCH_PAUSE_MS = 35_000
/** Первые партии нового игрока идут без рекламы. */
export const AD_FREE_MATCHES = 3
/** Подписка «Дубль+». */
export const PLUS_PLANS = ['year', 'month'] as const
export type PlusPlanId = (typeof PLUS_PLANS)[number]
/** На сколько можно купить монет за 30 дней, в сотых долях доллара. */
export const COINS_MONTH_LIMIT = 100_00
/** Столько дней нетронутый набор можно вернуть. */
export const COINS_REFUND_DAYS = 14
/** Сколько партий в день можно разобрать с подпиской. Без неё разбора нет. */
export const ANALYSES_PER_DAY = 20
/** Сколько наборов вида можно сохранить. */
export const LOOK_SETS = { plus: 5, free: 1 }
/** Меньше партий за период: подробной статистики ещё нет. */
export const STATS_MIN_GAMES = 5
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
  'ITEM_NOT_OWNED',
  'ITEM_NOT_FOR_SALE',
  'PLUS_REQUIRED',
  'PLUS_CLOSED',
  'ALREADY_SUBSCRIBED',
  'BILLING_UNAVAILABLE',
  'PAYMENT_PENDING',
  'COINS_UNAVAILABLE',
  'COINS_LIMIT',
  'COINS_DEBT',
  'REFUND_UNAVAILABLE',
  'REFUND_SPENT',
  'REFUND_LATE',
  'ANALYSIS_LIMIT',
  'ANALYSIS_BUSY',
  'ANALYSIS_UNAVAILABLE',
  'LOOKS_FULL',
  'QUEST_REPLACE_UNAVAILABLE',
  'RELIEF_UNAVAILABLE',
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
  /** Только у PRICE_CHANGED: сколько предмет стоит сейчас. */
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
export const adNextSchema = z.strictObject({ matchId: z.uuid() })
export const botMatchSchema = z.strictObject({ game: gameSchema })
/** Цена, которую видел игрок: дороже без нового согласия не продаём. */
export const purchaseSchema = z.strictObject({ price: z.number().int().min(0) })
export const ITEM_KINDS = ['background', 'tile', 'checkers', 'dice', 'frame', 'title'] as const
export type ItemKind = (typeof ITEM_KINDS)[number]
export type ItemRef = { kind: ItemKind; id: string }
export const equipSchema = z.strictObject({ kind: z.enum(ITEM_KINDS), id: z.string().max(40) })
export const goalSchema = equipSchema.nullable()
/** Задания дня и недели. */
export const PERIODS = ['d', 'w'] as const
export type Period = (typeof PERIODS)[number]
export const replaceQuestSchema = z.strictObject({
  period: z.enum(PERIODS),
  slot: z.number().int().min(1).max(5),
})
/** Цену и число монет клиент не присылает: их знает сервер. */
export const checkoutSchema = z.union([
  z.strictObject({ plan: z.enum(PLUS_PLANS) }),
  z.strictObject({ kind: z.literal('coins'), packId: z.string().max(40) }),
])
export const plusBadgeSchema = z.strictObject({ show: z.boolean() })
/** Окно, которое больше не показываем: скин месяца или конец подписки. */
export const plusSeenSchema = z.strictObject({ what: z.enum(['month', 'end']) })
export const lookNameSchema = z.strictObject({
  name: z
    .string()
    .trim()
    .min(1, 'Введите название')
    .max(24, 'До 24 символов')
    .regex(/^\P{Cc}*$/u),
})
export const STATS_PERIODS = ['7d', '30d', 'season', 'all'] as const
export type StatsPeriod = (typeof STATS_PERIODS)[number]
export const matchResultFilter = z.enum(['win', 'loss', 'draw'])
export const walletKindFilter = z.enum(['match', 'reward', 'purchase'])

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
  'rematch:ready': matchRef,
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
export type WalletFilter = z.infer<typeof walletKindFilter>
export type Page<T> = { items: T[]; nextCursor: string | null }

export type Me = {
  id: string
  nickname: string | null
  avatarId: number
  ratings: Record<Game, { rating: number; games: number }>
  createdAt: string
  balance: number
  /** Монеты, которые нужно вернуть за возвращённые деньги. Пока они есть, магазин закрыт. */
  coinDebt: number
  topupRemaining: number
  activeMatchId: string | null
  /** Комната, которую игрок открыл и в которой ждёт друга. */
  /** Код восстановления: нет, выдан, игрок подтвердил, что записал. */
  recovery: 'none' | 'unconfirmed' | 'saved'
  openRoom: { code: string; game: Game; stake: number } | null
  equipped: Equipped
  level: number
  /** Лиги прошлых сезонов, от новых к старым. */
  badges: Badge[]
  /** false: пополнения нет, кнопки прячем. */
  topupEnabled: boolean
  /** null: реклама выключена или у игрока подписка. Её код не загружаем, без подписки кнопки видны с пометкой «Скоро». */
  ads: AdsInfo | null
  plus: {
    active: boolean
    /** До какого времени открыт доступ. Пусто, если подписки не было. */
    until: string | null
    /** Показывать ли значок у ника. */
    badge: boolean
    /** Новый скин месяца, о котором игрок ещё не знает. */
    monthSkin: ItemRef | null
    /** Подписка закончилась, и окно об этом ещё не показали. */
    ended: boolean
  }
}
export type AdsInfo = {
  /** Страница рекламного кадра на другом адресе. null: кадра нет, есть только ссылка. */
  frame: string | null
  /** Рекламная ссылка на экране итога. null: её нет. */
  link: string | null
  /** Код рекламной сети для страницы лобби. null: его нет. */
  codes: { scripts: string[]; native: string | null } | null
  /** Сколько ещё партий без рекламы. */
  free: number
}
/** Что выбрано в каждом виде. */
export type Equipped = Record<ItemKind, string>
/** Как игрок выглядит для соперника. Фона стола здесь нет: его видит только сам игрок. */
export type Look = Record<Exclude<ItemKind, 'background'>, string> & {
  /** Пусто у бота и в партиях, сыгранных до появления уровней. */
  level: number | null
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
  /** Значок «Дубль+» у ника. */
  plus: boolean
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
  looks: [Look, Look]
  ratingBefore: number | null
  ratingAfter: number | null
} & Rated
/** Изменила ли партия рейтинг. Причина есть только у партии, найденной через поиск. */
export type Rated = { rated: boolean; unratedReason: 'same_opponent' | null }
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
export type DominoPlay = { tile: string; end: 'left' | 'right' }
export const GRADES = ['best', 'good', 'inaccuracy', 'mistake'] as const
export type Grade = (typeof GRADES)[number]
/**
 * Чем сильнейший ход лучше. stuck: в скольких процентах случаев сопернику нечем ответить. follow: сколько своих костей
 * подходит к концам. weight: сколько очков сброшено. off, head: шашки выброшены и остались на голове.
 * wall: пункты подряд на пути соперника.
 */
export type ReviewReason = 'stuck' | 'follow' | 'weight' | 'off' | 'head' | 'wall'
/** Ход игрока в разборе. Костей соперника здесь нет. */
export type MoveReview<Move> = {
  /** Номер события в moves партии. */
  seq: number
  played: Move
  best: Move
  /** null: другого хода не было. */
  grade: Grade | null
  /** Шанс победы после хода и после сильнейшего, в процентах. */
  chance: number
  bestChance: number
  why: { reason: ReviewReason; played: number; best: number } | null
}
/** accuracy: какую долю лучшего шанса в среднем сохраняли ходы, в процентах. null: выбора не было ни разу. */
export type Analysis =
  | { game: 'domino'; accuracy: number | null; moves: MoveReview<DominoPlay>[] }
  | { game: 'nardy'; accuracy: number | null; moves: MoveReview<NardyStep[]>[] }
export type AnalysisQuota = { left: number; limit: number; resetsAt: string }
/** locked: подписки нет. ready: разбор этой партии уже есть и ждёт, когда её оформят. */
export type AnalysisState =
  | { status: 'locked'; ready: boolean }
  | ({ quota: AnalysisQuota } & (
      | { status: 'none' | 'failed' }
      /** total 0: ждёт очереди. */
      | { status: 'running'; done: number; total: number }
      | { status: 'ready'; analysis: Analysis }
    ))
export type WalletKind =
  | 'signup_bonus'
  | 'topup'
  | 'topup_reset'
  | 'stake_hold'
  | 'payout'
  | 'refund'
  | 'purchase'
  /** Набор монет за деньги. */
  | 'coin_purchase'
  /** Деньги за набор вернули. Со знаком плюс: монеты вернулись, возврат не состоялся. */
  | 'coin_refund'
  /** Игрок погасил долг за монеты, которые успел потратить до возврата денег. */
  | 'coin_debt'
  | 'daily_bonus'
  | 'quest'
  | 'level'
  | 'achievement'
  | 'relief'
  | 'season'
  | 'chest'
/**
 * purchaseId связывает запись с покупкой в CoinsInfo.
 * refund: чем кончился возврат денег. null: его не просили или это возврат без просьбы игрока.
 */
export type WalletPayment = {
  amount: number
  currency: string
  purchaseId: string
  refund: 'waiting' | 'done' | 'refused' | null
}
export type WalletEntry = {
  id: string
  kind: WalletKind
  amount: number
  balanceAfter: number
  opponent: string | null
  /** Игра, за которую удержана или выплачена ставка. */
  game: Game | null
  cancelled: boolean
  /** Деньги за набор монет или вернувшиеся за него, amount в сотых долях. Только у coin_purchase и coin_refund. */
  payment: WalletPayment | null
  /** Что куплено. Только у purchase. */
  item: ItemRef | null
  /** За какой уровень награда или сундук. Только у level и chest. */
  level: number | null
  /** Только у quest. d и w: награда за весь набор дня или недели, target здесь число заданий. */
  quest: { id: string; target: number } | null
  /** Только у achievement. */
  achievement: { series: string; tier: number } | null
  /** Только у season. */
  season: { id: string; step: number } | null
  createdAt: string
}
/** Откуда берётся предмет: price за монеты, level за уровень, step за шаг сезона, rarity из сундука, month в подписке за этот месяц. Всё пусто у рамки за комплект. */
export type ItemOrigin = {
  price: number | null
  level: number | null
  /** Сезон, в котором предмет появился. Есть и у новинок за монеты. */
  season: string | null
  step: number | null
  rarity: Rarity | null
  /** Шаг step на второй дорожке, она входит в подписку. */
  plus: boolean
  /** Скин месяца для подписчиков, например 2027-01. */
  month: string | null
}
export type ShopItem = ItemRef & ItemOrigin & { owned: boolean }
/** Предмет, на который игрок копит. */
export type Goal = ItemRef & { price: number }
export type Shop = { items: ShopItem[]; equipped: Equipped; goal: Goal | null }
export type ItemPurchase = { equipped: Equipped; balance: number }
/** Условие и слова задания клиент знает по questId, цель приходит готовой. */
export type Quest = {
  slot: number
  questId: string
  progress: number
  target: number
  coins: number
  xp: number
  doneAt: string | null
}
export type QuestSet = {
  items: Quest[]
  /** Награда за весь набор. */
  allReward: { coins: number; xp: number }
  /** Одно невыполненное задание набора можно заменить. */
  canReplace: boolean
  /** Когда появится новый набор. */
  resetsAt: string
}
/** step: номер шага от 0 до 6, который заберут следующим. Если available, это сегодняшний. */
export type Bonus = { available: boolean; step: number; amounts: number[] }
export type Relief = { available: boolean; takenToday: boolean }
export type Progress = {
  /** От 1 до MAX_LEVEL. */
  level: number
  /** Сколько раз набран опыт сверх последнего уровня. */
  stars: number
  /** Опыт внутри уровня или звезды. */
  xp: number
  /** Сколько опыта нужно на весь этот уровень или звезду. */
  xpNext: number
  bonus: Bonus
  daily: QuestSet
  weekly: QuestSet
  relief: Relief
  goal: Goal | null
  /** Сколько ступеней взято по партиям, сыгранным до появления достижений. */
  pastTiers: number
}
/** Цепочка достижений. tier: сколько ступеней взято, tiers: порог и награда каждой. */
export type Series = {
  id: string
  group: string
  tier: number
  tiers: { target: number; coins: number; xp: number }[]
  progress: number
  /** Порог следующей ступени. null: взяты все. */
  next: number | null
  /** Когда взята последняя ступень. */
  doneAt: string | null
}
export type Achievements = {
  series: Series[]
  /** О скрытых до выполнения известно только их число. */
  hidden: { found: { id: string; doneAt: string }[]; total: number }
}
export type BonusResult = { granted: number; balance: number; bonus: Bonus }
export type ReliefResult = { granted: number; balance: number }
/** Почему партия не дала опыта. */
export type NoRewardReason = 'own_exit' | 'too_short' | 'same_opponent' | 'bot_limit'
/** Взятая ступень. У скрытого достижения она одна и target пуст. */
export type TierDone = { series: string; tier: number; target: number | null; coins: number; xp: number }
export type ProgressUpdate = {
  /** Пусто, если награду дала не партия: бонус, покупка или замена задания. */
  matchId: string | null
  /** Опыт за саму партию. Опыт заданий и достижений указан у них. */
  xp: number
  reason: NoRewardReason | null
  /** Больше MAX_LEVEL, когда пошли звёзды. */
  levelBefore: number
  levelAfter: number
  /** Все монеты: за задания, достижения, уровни и шаги сезона. */
  coins: number
  /** Задания, которые продвинулись. */
  quests: (Quest & { period: Period })[]
  /** Наборы, выполненные целиком. */
  sets: { period: Period; coins: number; xp: number }[]
  achievements: TierDone[]
  /** Предметы, открытые новыми уровнями. */
  items: ItemRef[]
  /** Очки и шаг сезона после партии. Пусто, если награду дала не партия. */
  seasonPoints: number | null
  seasonStep: number | null
  /** Новые шаги сезона. */
  seasonSteps: SeasonStep[]
  /** Предметы второй дорожки за эти же шаги. */
  plusItems: ItemRef[]
  /** Сколько сундуков не открыто. */
  chests: number
}
export type SeasonStep = { n: number } & ({ coins: number } | { item: ItemRef })
/** До LEAGUE_GAMES рейтинговых партий лиги и места нет. */
export type LeagueStatus = {
  games: number
  rating: number | null
  league: League | null
  place: number | null
}
/** Название сезона клиент знает по id. У сезона без своего оформления названием служит номер. */
export type Season = {
  id: string
  number: number
  startsAt: string
  endsAt: string
  points: number
  step: number
  steps: SeasonStep[]
  /** Вторая дорожка: её шаги открывает подписка. */
  plusSteps: { n: number; item: ItemRef; owned: boolean }[]
  myLeague: Record<Game, LeagueStatus>
}
/** Итог закрытого сезона. Показываем один раз. */
export type SeasonResult = {
  id: string
  number: number
  points: number
  step: number
  coins: number
  items: ItemRef[]
  leagues: Record<Game, { league: League; place: number } | null>
}
export type Badge = { seasonId: string; number: number; game: Game; league: League }
export type Leader = {
  place: number
  nickname: string
  avatarId: number
  frame: string
  level: number
  rating: number
  league: League
  mine: boolean
  plus: boolean
}
/** leaders: первые LEADERS и отдельно сам игрок, если он ниже. */
export type Leaderboard = {
  season: { id: string; number: number }
  leaders: Leader[]
  me: LeagueStatus
}
/** Шансы этого игрока. Собранной редкости нет в списке, её процент у 150 монет. Вместе всегда 100. */
export type ChestOdds =
  | { kind: 'coins'; amount: number; percent: number }
  | { kind: 'skin'; rarity: Rarity; percent: number; left: number; total: number }
export type Chests = { count: number; next: { id: string; level: number; odds: ChestOdds[] } | null }
export type ChestResult = { kind: 'coins'; amount: number } | { kind: 'skin'; item: ItemRef; rarity: Rarity }
export type ChestOpened = { result: ChestResult; balance: number }
/** amount в сотых долях валюты. */
export type PlusPlan = { id: PlusPlanId; amount: number; currency: string }
export type Subscription = {
  plan: PlusPlanId
  /** past_due: оплата не прошла, доступ сохраняется ещё несколько дней. cancelled: продления не будет. */
  status: 'active' | 'past_due' | 'cancelled'
  /** Конец оплаченного срока. У active это день следующего списания. */
  periodEnd: string
}
export type PlusInfo = {
  /** Пусто: оформить подписку пока нельзя. */
  plans: PlusPlan[]
  subscription: Subscription | null
  /** null: подписки нет, разборов тоже. */
  quota: AnalysisQuota | null
  looks: { saved: number; limit: number }
  /** Скины второй дорожки этого сезона. */
  track: { owned: number; total: number }
}
/** amount в сотых долях валюты. */
export type CoinPack = { id: string; coins: number; amount: number; currency: string }
export type CoinPurchase = {
  id: string
  /** Номер, который сервер дал при переходе к оплате. */
  checkoutId: string
  packId: string
  coins: number
  amount: number
  currency: string
  /** refunding: ждём сервис оплаты. disputed: деньги оспорили в банке. Монет 0: оплата не совпала с заказом, деньги возвращаем. */
  status: 'paid' | 'refunding' | 'partially_refunded' | 'refunded' | 'disputed'
  paidAt: string
  /** До какого времени можно просить вернуть деньги. null: срок вышел, деньги уже возвращают или спорят о них. */
  refundUntil: string | null
  /** false при живом сроке: после покупки монет на счёте бывало меньше, чем в наборе. */
  refundable: boolean
}
export type CoinsInfo = {
  /** false: наборы видны, купить пока нельзя. */
  available: boolean
  /** Продажи закрыты этому игроку: деньги за монеты оспаривали дважды. */
  blocked: boolean
  packs: CoinPack[]
  monthLimit: number
  monthSpent: number
  /** Предел выбран: когда снова можно купить хотя бы самый маленький набор. */
  limitedUntil: string | null
  /** Столько монет нужно вернуть, прежде чем магазин откроется снова. */
  debt: number
  /** Последние покупки, новые сверху. */
  purchases: CoinPurchase[]
}
export type LookSet = { id: string; name: string; items: Equipped }
/** limit: сколько наборов можно сохранить и поставить, считая с первого. */
export type LookSets = { sets: LookSet[]; limit: number }
export type LossReason = FinishReason | 'mars'
export type DetailedStats = {
  games: number
  wins: number
  ratingDelta: number
  averageMs: number
  /** Рейтинг после партий, от старых к новым. */
  rating: { at: string; rating: number }[]
  losses: { reason: LossReason; count: number }[]
  /** С понедельника по воскресенье. */
  weekdays: { games: number; wins: number }[]
  opponents: { player: Player; games: number; wins: number; coins: number }[]
}
export type TopupResult = { balance: number; amount: number; topupRemaining: number }
export type RoomInfo = {
  code: string
  game: Game
  stake: number
  host: { nickname: string; avatarId: number; plus: boolean }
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
  /** Скины по местам. */
  looks: [Look, Look]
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
  /** Скины по местам. */
  looks: [Look, Look]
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
} & Rated
export type DominoFinished = FinishedBase & {
  game: 'domino'
  hands: [string[], string[]]
  pips: [number, number]
}
export type NardyFinished = FinishedBase & { game: 'nardy'; off: [number, number]; mars: boolean }
export type MatchFinished = DominoFinished | NardyFinished
export type RematchCloseReason =
  | 'declined'
  | 'expired'
  | 'own_funds'
  | 'opponent_unavailable'
  | 'started'
  /** После паузы вернулся только этот игрок. */
  | 'opponent_late'
  | 'own_late'
/** Реванш согласован, ждём обоих после рекламы. Ставки ещё не списаны. */
export type RematchPause = {
  matchId: string
  stake: number
  until: number
  serverNow: number
  ready: boolean
  /** Игрок подключился заново: рекламы у него на экране уже нет. */
  again: boolean
}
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
  'rematch:pause': (data: RematchPause) => void
  'chat:message': (data: ChatMessage) => void
  'wallet:balance': (data: { balance: number }) => void
  /** Покупки, возвраты или долг изменились. */
  'coins:updated': (data: Record<string, never>) => void
  'coins:credited': (data: { packId: string; coins: number }) => void
  /** Сервис ответил на просьбу вернуть деньги. */
  'coins:refund': (data: { purchaseId: string; approved: boolean }) => void
  'progress:updated': (data: ProgressUpdate) => void
  /** Подписка изменилась: доступ, срок или предметы нужно перечитать. */
  'plus:updated': (data: Record<string, never>) => void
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
