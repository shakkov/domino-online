import {
  type Analysis,
  type ChestResult,
  type CoinPurchase,
  type Equipped,
  type FinishReason,
  type Game,
  type ItemKind,
  type League,
  type Look,
  type MatchMode,
  type NoRewardReason,
  type Period,
  type PlusPlanId,
  type Seat,
  START_RATING,
  type WalletKind,
} from '@domino/contracts'
import type { GameEvent, GameState, NardyEvent, NardyState } from '@domino/engine'
import { type SQL, sql } from 'drizzle-orm'
import {
  type AnyPgColumn,
  bigint,
  boolean,
  check,
  date,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  smallint,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core'
import { uuidv7 } from 'uuidv7'
import type { Facts } from '../modules/progress/facts.ts'

const id = () =>
  uuid('id')
    .primaryKey()
    .$defaultFn(() => uuidv7())
const time = (name: string) => timestamp(name, { withTimezone: true })
const createdAt = () => time('created_at').notNull().defaultNow()
const lower = (column: AnyPgColumn): SQL => sql`lower(${column})`

// ---- таблицы Better Auth

export const user = pgTable('user', {
  id: id(),
  name: text('name').notNull(),
  email: text('email').notNull().unique(),
  emailVerified: boolean('email_verified').notNull().default(false),
  image: text('image'),
  createdAt: createdAt(),
  updatedAt: time('updated_at').notNull().defaultNow(),
})

export const session = pgTable(
  'session',
  {
    id: id(),
    userId: uuid('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    token: text('token').notNull().unique(),
    expiresAt: time('expires_at').notNull(),
    ipAddress: text('ip_address'),
    userAgent: text('user_agent'),
    createdAt: createdAt(),
    updatedAt: time('updated_at').notNull().defaultNow(),
  },
  (t) => [index('session_user').on(t.userId)],
)

export const account = pgTable(
  'account',
  {
    id: id(),
    userId: uuid('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    accountId: text('account_id').notNull(),
    providerId: text('provider_id').notNull(),
    accessToken: text('access_token'),
    refreshToken: text('refresh_token'),
    idToken: text('id_token'),
    accessTokenExpiresAt: time('access_token_expires_at'),
    refreshTokenExpiresAt: time('refresh_token_expires_at'),
    scope: text('scope'),
    password: text('password'),
    createdAt: createdAt(),
    updatedAt: time('updated_at').notNull().defaultNow(),
  },
  (t) => [index('account_user').on(t.userId)],
)

export const verification = pgTable(
  'verification',
  {
    id: id(),
    identifier: text('identifier').notNull(),
    value: text('value').notNull(),
    expiresAt: time('expires_at').notNull(),
    createdAt: createdAt(),
    updatedAt: time('updated_at').notNull().defaultNow(),
  },
  (t) => [index('verification_identifier').on(t.identifier)],
)

// ---- игра

/** Код восстановления пароля. Сам код знает только игрок. */
export const recoveryCodes = pgTable('recovery_codes', {
  userId: uuid('user_id')
    .primaryKey()
    .references(() => user.id, { onDelete: 'cascade' }),
  codeHash: text('code_hash').notNull(),
  createdAt: createdAt(),
  confirmedAt: time('confirmed_at'),
})

const userRef = () =>
  uuid('user_id')
    .notNull()
    .references(() => user.id)

export const profiles = pgTable(
  'profiles',
  {
    userId: userRef().primaryKey(),
    /** Пусто до экрана «Ник и аватар» и после удаления аккаунта. */
    nickname: text('nickname'),
    avatarId: smallint('avatar_id').notNull().default(0),
    /** Копия выбранного фона для старого сервера, главное место user_equipped. */
    backgroundId: text('background_id').notNull().default('dusk'),
    createdAt: createdAt(),
    deletedAt: time('deleted_at'),
  },
  (t) => [uniqueIndex('profiles_nickname').on(lower(t.nickname))],
)

/** Уровень и ежедневный бонус. Нет строки: первый уровень, бонус ещё не брали. */
export const playerProgress = pgTable('player_progress', {
  userId: userRef().primaryKey(),
  /** Весь опыт с первого уровня. */
  xp: integer('xp').notNull().default(0),
  level: smallint('level').notNull().default(1),
  /** Сколько раз забрали бонус. */
  bonusStep: integer('bonus_step').notNull().default(0),
  bonusDay: date('bonus_day'),
  /** Предмет, на который игрок копит. */
  goalKind: text('goal_kind').$type<ItemKind>(),
  goalItem: text('goal_item'),
})

/** Задания дня и недели. Цель и диапазон записываются при выдаче и потом не меняются. */
export const playerQuests = pgTable(
  'player_quests',
  {
    userId: userRef(),
    period: text('period').$type<Period>().notNull(),
    /** Сам день или понедельник недели, по UTC. */
    startsOn: date('starts_on').notNull(),
    slot: smallint('slot').notNull(),
    questId: text('quest_id').notNull(),
    bracket: smallint('bracket').notNull(),
    progress: integer('progress').notNull().default(0),
    target: integer('target').notNull(),
    /** Поставлено вместо другого. */
    replaced: boolean('replaced').notNull().default(false),
    doneAt: time('done_at'),
  },
  (t) => [primaryKey({ columns: [t.userId, t.period, t.startsOn, t.slot] })],
)

/** Счётчики для достижений: сумма, лучший результат или текущая серия. */
export const playerCounters = pgTable(
  'player_counters',
  {
    userId: userRef(),
    metric: text('metric').notNull(),
    value: integer('value').notNull(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.metric] })],
)

export const playerAchievements = pgTable(
  'player_achievements',
  {
    userId: userRef(),
    series: text('series').notNull(),
    tier: smallint('tier').notNull(),
    doneAt: time('done_at').notNull(),
    /** false: взята по партиям, сыгранным до появления достижений, без монет и опыта. */
    rewarded: boolean('rewarded').notNull(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.series, t.tier] })],
)

export const playerOpponents = pgTable(
  'player_opponents',
  {
    userId: userRef(),
    opponentId: uuid('opponent_id')
      .notNull()
      .references(() => user.id),
    games: integer('games').notNull(),
    wins: integer('wins').notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.userId, t.opponentId] }),
    index('player_opponents_opponent').on(t.opponentId),
  ],
)

/** Дни с засчитанными партиями, с ботом тоже. */
export const playerDays = pgTable(
  'player_days',
  {
    userId: userRef(),
    day: date('day').notNull(),
    games: integer('games').notNull(),
    domino: integer('domino').notNull(),
    nardy: integer('nardy').notNull(),
    wins: integer('wins').notNull(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.day] })],
)

/** Купленное и выигранное. Бесплатное и открытое уровнем сюда не пишем: право на него следует из каталога. */
export const userItems = pgTable(
  'user_items',
  {
    userId: userRef(),
    kind: text('kind').$type<ItemKind>().notNull(),
    itemId: text('item_id').notNull(),
    source: text('source').$type<'purchase' | 'season' | 'chest' | 'plus'>().notNull(),
    price: integer('price').notNull(),
    createdAt: createdAt(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.kind, t.itemId] })],
)

/** Что выбрано. Нет строки: стандартный предмет. */
export const userEquipped = pgTable(
  'user_equipped',
  { userId: userRef(), kind: text('kind').$type<ItemKind>().notNull(), itemId: text('item_id').notNull() },
  (t) => [primaryKey({ columns: [t.userId, t.kind] })],
)

/** Прежняя таблица фонов: в неё ещё пишет старый сервер, пока его сменяет новый. Удалить в следующем обновлении вместе с profiles.background_id. */
export const userBackgrounds = pgTable(
  'user_backgrounds',
  {
    userId: userRef(),
    backgroundId: text('background_id').notNull(),
    price: integer('price').notNull(),
    createdAt: createdAt(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.backgroundId] })],
)

/** Сезоны идут встык по 8 недель, следующий сервер заводит сам. Пересечься им не даёт ограничение из миграции. */
export const seasons = pgTable(
  'seasons',
  {
    id: text('id').primaryKey(),
    number: smallint('number').notNull(),
    startsAt: time('starts_at').notNull(),
    endsAt: time('ends_at').notNull(),
    /** Когда записаны места и лиги. */
    closedAt: time('closed_at'),
  },
  (t) => [uniqueIndex('seasons_number').on(t.number)],
)
const seasonRef = () =>
  text('season_id')
    .notNull()
    .references(() => seasons.id)

export const playerSeason = pgTable(
  'player_season',
  {
    seasonId: seasonRef(),
    userId: userRef(),
    points: integer('points').notNull(),
    step: smallint('step').notNull().default(0),
    /** Когда игрок закрыл окно с итогом. */
    seenAt: time('seen_at'),
  },
  (t) => [primaryKey({ columns: [t.seasonId, t.userId] }), index('player_season_user').on(t.userId)],
)

/** Рейтинговые партии сезона. Лига и место пустые, пока сезон не закрыт или партий мало. */
export const seasonRatings = pgTable(
  'season_ratings',
  {
    seasonId: seasonRef(),
    userId: userRef(),
    game: text('game').$type<Game>().notNull(),
    games: integer('games').notNull(),
    rating: integer('rating').notNull(),
    lastMatchAt: time('last_match_at').notNull(),
    league: text('league').$type<League>(),
    place: integer('place'),
  },
  (t) => [
    primaryKey({ columns: [t.seasonId, t.userId, t.game] }),
    index('season_ratings_table').on(t.seasonId, t.game, t.rating),
    index('season_ratings_user').on(t.userId),
  ],
)

/** Сундуки за уровни. Что внутри, решается при открытии. */
export const chests = pgTable(
  'chests',
  {
    id: id(),
    userId: userRef(),
    level: smallint('level').notNull(),
    createdAt: createdAt(),
    openedAt: time('opened_at'),
    result: jsonb('result').$type<ChestResult>(),
  },
  (t) => [uniqueIndex('chests_level').on(t.userId, t.level)],
)

/** Показы рекламы: не больше одного за партию. */
export const adViews = pgTable(
  'ad_views',
  {
    userId: userRef(),
    matchId: uuid('match_id')
      .notNull()
      .references(() => matches.id),
    createdAt: createdAt(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.matchId] })],
)

/** До какого времени открыт «Дубль+». Право по этой строке проверяет только hasPlus. */
export const plusAccess = pgTable('plus_access', {
  userId: userRef().primaryKey(),
  validUntil: time('valid_until').notNull(),
  source: text('source').$type<'subscription' | 'manual'>().notNull(),
  showBadge: boolean('show_badge').notNull().default(true),
  /** Для какого срока игрок уже видел окно «Подписка закончилась». */
  endSeen: time('end_seen'),
  /** За какой месяц игрок уже видел окно со скином. */
  monthSeen: text('month_seen'),
})

/** Номер, который знает платёжный сервис вместо игрока. */
export const billingCheckouts = pgTable('billing_checkouts', {
  id: uuid('id').primaryKey().defaultRandom(),
  userId: userRef(),
  kind: text('kind').$type<'plus' | 'coins'>().notNull().default('plus'),
  /** Только у подписки. */
  plan: text('plan').$type<PlusPlanId>(),
  /** Набор монет, каким игрок увидел его перед оплатой. */
  packId: text('pack_id'),
  coins: integer('coins'),
  amountMinor: integer('amount_minor'),
  currency: text('currency'),
  createdAt: createdAt(),
  /** По этой странице больше не заплатить: оплата прошла или её заменила новая. */
  closedAt: time('closed_at'),
})

export const subscriptions = pgTable(
  'subscriptions',
  {
    provider: text('provider').notNull(),
    providerId: text('provider_id').notNull(),
    userId: userRef(),
    plan: text('plan').$type<PlusPlanId>().notNull(),
    status: text('status').$type<'active' | 'past_due' | 'cancelled' | 'refunded'>().notNull(),
    periodEnd: time('period_end').notNull(),
    /** Время последнего учтённого события у сервиса. Более ранние уже ничего не меняют. */
    lastEventAt: time('last_event_at').notNull(),
  },
  (t) => [primaryKey({ columns: [t.provider, t.providerId] }), index('subscriptions_user').on(t.userId)],
)

/** Учтённые уведомления сервиса: повтор ничего не меняет. */
export const billingEvents = pgTable(
  'billing_events',
  {
    provider: text('provider').notNull(),
    eventId: text('event_id').notNull(),
    type: text('type').notNull(),
    occurredAt: time('occurred_at').notNull(),
    processedAt: time('processed_at').notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.provider, t.eventId] })],
)

/** Наборы монет за деньги. После удаления аккаунта строка остаётся без игрока: она нужна для споров и учёта. */
export const coinPurchases = pgTable(
  'coin_purchases',
  {
    id: id(),
    userId: uuid('user_id').references(() => user.id),
    checkoutId: uuid('checkout_id')
      .notNull()
      .references(() => billingCheckouts.id),
    provider: text('provider').notNull(),
    transactionId: text('transaction_id').notNull(),
    packId: text('pack_id').notNull(),
    coins: integer('coins').notNull(),
    amountMinor: integer('amount_minor').notNull(),
    currency: text('currency').notNull(),
    status: text('status').$type<CoinPurchase['status']>().notNull(),
    /** Сколько монет забрано из-за возвратов, считая ушедшие в долг. */
    coinsRevoked: integer('coins_revoked').notNull().default(0),
    /** null: возврат пришёл раньше оплаты. */
    paidAt: time('paid_at'),
    /** Сервис принял просьбу о возврате. Без этого просьбу повторяем. */
    refundAskedAt: time('refund_asked_at'),
    /** Сколько раз игрок просил вернуть деньги. После отказа можно попросить снова. */
    refundAsks: integer('refund_asks').notNull().default(0),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex('coin_purchases_transaction').on(t.provider, t.transactionId),
    index('coin_purchases_user').on(t.userId, t.id),
    check('coin_purchases_revoked', sql`${t.coinsRevoked} between 0 and ${t.coins}`),
  ],
)

/** Возвраты, отказы в них и споры по наборам. Один и тот же сервис может прислать в нескольких событиях. */
export const coinAdjustments = pgTable(
  'coin_adjustments',
  {
    provider: text('provider').notNull(),
    adjustmentId: text('adjustment_id').notNull(),
    purchaseId: uuid('purchase_id')
      .notNull()
      .references(() => coinPurchases.id),
    type: text('type').$type<'refund' | 'chargeback' | 'chargeback_reverse' | 'refund_rejected'>().notNull(),
    amountMinor: integer('amount_minor').notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    // Спор и его отмена могут прийти под одним номером.
    primaryKey({ columns: [t.provider, t.adjustmentId, t.type] }),
    index('coin_adjustments_purchase').on(t.purchaseId),
  ],
)

/** Готовые разборы партий. По ним же считается, сколько игрок уже разобрал. */
export const matchAnalysis = pgTable(
  'match_analysis',
  {
    matchId: uuid('match_id')
      .notNull()
      .references(() => matches.id),
    seat: smallint('seat').$type<Seat>().notNull(),
    engineVersion: smallint('engine_version').notNull(),
    result: jsonb('result').$type<Analysis>().notNull(),
    createdAt: createdAt(),
  },
  (t) => [primaryKey({ columns: [t.matchId, t.seat, t.engineVersion] })],
)

/** Сохранённые наборы вида. */
export const lookSets = pgTable(
  'look_sets',
  {
    id: id(),
    userId: userRef(),
    name: text('name').notNull(),
    items: jsonb('items').$type<Equipped>().notNull(),
    createdAt: createdAt(),
  },
  (t) => [index('look_sets_user').on(t.userId, t.createdAt)],
)

/** Рейтинг и статистика отдельно по каждой игре. Нет строки: игрок в неё ещё не играл. */
export const playerStats = pgTable(
  'player_stats',
  {
    userId: userRef(),
    game: text('game').$type<Game>().notNull(),
    rating: integer('rating').notNull().default(START_RATING),
    games: integer('games').notNull().default(0),
    wins: integer('wins').notNull().default(0),
    losses: integer('losses').notNull().default(0),
    draws: integer('draws').notNull().default(0),
    streak: integer('streak').notNull().default(0),
    bestStreak: integer('best_streak').notNull().default(0),
  },
  (t) => [
    primaryKey({ columns: [t.userId, t.game] }),
    check('player_stats_game', sql`${t.game} in ('domino', 'nardy')`),
  ],
)

export const matches = pgTable(
  'matches',
  {
    id: uuid('id').primaryKey(),
    game: text('game').$type<Game>().notNull(),
    mode: text('mode').$type<MatchMode>().notNull(),
    status: text('status').$type<'active' | 'finished' | 'cancelled'>().notNull().default('active'),
    stake: integer('stake').notNull(),
    ruleset: text('ruleset').notNull().default('classic-draw'),
    /** Полное состояние партии своей игры, в домино с обеими руками. Наружу выходит только через viewFor. */
    state: jsonb('state').$type<GameState | NardyState>(),
    version: integer('version').notNull().default(0),
    dealSecret: text('deal_secret').notNull(),
    dealHash: text('deal_hash').notNull(),
    dealTiles: text('deal_tiles').array(),
    rematchOf: uuid('rematch_of').references((): AnyPgColumn => matches.id),
    startsAt: time('starts_at').notNull(),
    turnEndsAt: time('turn_ends_at'),
    reason: text('reason').$type<FinishReason>(),
    winnerSeat: smallint('winner_seat').$type<Seat>(),
    createdAt: createdAt(),
    finishedAt: time('finished_at'),
    /** Когда начислены опыт и задания. */
    rewardedAt: time('rewarded_at'),
  },
  (t) => [
    uniqueIndex('matches_rematch_of').on(t.rematchOf),
    index('matches_active').on(t.status).where(sql`${t.status} = 'active'`),
    index('matches_unrewarded')
      .on(t.finishedAt)
      .where(sql`${t.status} = 'finished' and ${t.rewardedAt} is null`),
    check('matches_game', sql`${t.game} in ('domino', 'nardy')`),
    check('matches_mode', sql`${t.mode} in ('ranked', 'room', 'bot')`),
    check('matches_status', sql`${t.status} in ('active', 'finished', 'cancelled')`),
    check('matches_stake', sql`${t.stake} >= 0`),
  ],
)

export const matchPlayers = pgTable(
  'match_players',
  {
    matchId: uuid('match_id')
      .notNull()
      .references(() => matches.id),
    seat: smallint('seat').$type<Seat>().notNull(),
    /** Пусто у бота. */
    userId: uuid('user_id').references(() => user.id),
    seed: text('seed'),
    reserveMs: integer('reserve_ms').notNull(),
    ratingBefore: integer('rating_before'),
    ratingAfter: integer('rating_after'),
    pips: integer('pips'),
    /** Скины на момент начала партии. */
    look: jsonb('look').$type<Look>(),
    active: boolean('active').notNull().default(true),
  },
  (t) => [
    primaryKey({ columns: [t.matchId, t.seat] }),
    uniqueIndex('match_players_active').on(t.userId).where(sql`${t.active}`),
    index('match_players_user').on(t.userId, t.matchId),
    check('match_players_seat', sql`${t.seat} in (0, 1)`),
  ],
)

/** Что партия дала игроку. По этим строкам считаются дневные пределы и задания. */
export const matchRewards = pgTable(
  'match_rewards',
  {
    matchId: uuid('match_id')
      .notNull()
      .references(() => matches.id),
    userId: userRef(),
    /** Пусто у бота и после удаления аккаунта соперника. */
    opponentId: uuid('opponent_id').references(() => user.id),
    day: date('day').notNull(),
    xp: integer('xp').notNull(),
    reason: text('reason').$type<NoRewardReason>(),
    /** Что было в партии, для заданий и достижений. Пусто у старых партий, пока их не пересчитали. */
    facts: jsonb('facts').$type<Facts>(),
  },
  (t) => [
    primaryKey({ columns: [t.matchId, t.userId] }),
    index('match_rewards_day').on(t.userId, t.day),
    index('match_rewards_opponent').on(t.opponentId),
    index('match_rewards_unread').on(t.matchId).where(sql`${t.facts} is null`),
  ],
)

export const matchEvents = pgTable(
  'match_events',
  {
    matchId: uuid('match_id')
      .notNull()
      .references(() => matches.id),
    seq: integer('seq').notNull(),
    seat: smallint('seat').$type<Seat>().notNull(),
    type: text('type').notNull(),
    payload: jsonb('payload').$type<GameEvent | NardyEvent>().notNull(),
    createdAt: createdAt(),
  },
  (t) => [primaryKey({ columns: [t.matchId, t.seq] })],
)

export const rooms = pgTable(
  'rooms',
  {
    id: id(),
    code: text('code').notNull(),
    game: text('game').$type<Game>().notNull(),
    hostId: uuid('host_id')
      .notNull()
      .references(() => user.id),
    stake: integer('stake').notNull(),
    status: text('status').$type<'open' | 'started' | 'closed' | 'expired'>().notNull().default('open'),
    matchId: uuid('match_id').references(() => matches.id),
    expiresAt: time('expires_at').notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex('rooms_open_code').on(t.code).where(sql`${t.status} = 'open'`),
    uniqueIndex('rooms_open_host').on(t.hostId).where(sql`${t.status} = 'open'`),
    index('rooms_code').on(t.code, t.createdAt),
    check('rooms_game', sql`${t.game} in ('domino', 'nardy')`),
  ],
)

export const chatMessages = pgTable(
  'chat_messages',
  {
    id: id(),
    matchId: uuid('match_id')
      .notNull()
      .references(() => matches.id),
    seat: smallint('seat').$type<Seat>().notNull(),
    text: text('text').notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    index('chat_messages_match').on(t.matchId, t.createdAt),
    check('chat_messages_length', sql`char_length(${t.text}) between 1 and 200`),
  ],
)

// ---- деньги

export const wallets = pgTable(
  'wallets',
  {
    userId: userRef().primaryKey(),
    balance: bigint('balance', { mode: 'number' }).notNull().default(0),
    /** Деньги за набор вернули, а монеты уже потрачены. Пока долг есть, магазин закрыт. */
    coinDebt: bigint('coin_debt', { mode: 'number' }).notNull().default(0),
    /** Второй спор с банком закрывает покупку монет. Снимаем вручную. */
    coinsBlocked: boolean('coins_blocked').notNull().default(false),
  },
  (t) => [
    check('wallets_balance', sql`${t.balance} >= 0`),
    check('wallets_coin_debt', sql`${t.coinDebt} >= 0`),
  ],
)

export const topups = pgTable(
  'topups',
  {
    id: id(),
    userId: userRef(),
    amount: integer('amount').notNull(),
    status: text('status').$type<'pending' | 'succeeded' | 'failed'>().notNull().default('pending'),
    provider: text('provider').notNull(),
    clientKey: uuid('client_key').notNull(),
    createdAt: createdAt(),
    /** Когда монеты тестового пополнения списаны обратно. */
    clearedAt: time('cleared_at'),
  },
  (t) => [
    uniqueIndex('topups_client_key').on(t.userId, t.clientKey),
    index('topups_recent').on(t.userId, t.createdAt),
    check('topups_amount', sql`${t.amount} between 100 and 10000`),
  ],
)

export const walletEntries = pgTable(
  'wallet_entries',
  {
    id: id(),
    userId: userRef(),
    kind: text('kind').$type<WalletKind>().notNull(),
    amount: integer('amount').notNull(),
    balanceAfter: bigint('balance_after', { mode: 'number' }).notNull(),
    matchId: uuid('match_id').references(() => matches.id),
    topupId: uuid('topup_id').references(() => topups.id),
    /** Фон в прежних покупках. Новые пишут item. */
    backgroundId: text('background_id'),
    /** Покупка: «вид:id». Уровень и сундук: номер. Задание: «id:цель». Достижение: «цепочка:ступень». Сезон: «сезон:шаг». Монеты за деньги: «сумма:валюта». */
    item: text('item'),
    idempotencyKey: text('idempotency_key').notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex('wallet_entries_key').on(t.idempotencyKey),
    index('wallet_entries_user').on(t.userId, t.id),
    index('wallet_entries_match').on(t.matchId),
  ],
)

// ---- сервер

/** Одна строка: какой из запущенных серверов ведёт партии. */
export const serverLease = pgTable(
  'server_lease',
  {
    id: smallint('id').primaryKey(),
    holder: uuid('holder').notNull(),
    claimedAt: timestamp('claimed_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [check('server_lease_single', sql`${t.id} = 1`)],
)
