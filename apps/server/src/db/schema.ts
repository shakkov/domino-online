import {
  type FinishReason,
  type Game,
  type MatchMode,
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
    /** Фон стола. Список фонов в коде сервера. */
    backgroundId: text('background_id').notNull().default('dusk'),
    createdAt: createdAt(),
    deletedAt: time('deleted_at'),
  },
  (t) => [uniqueIndex('profiles_nickname').on(lower(t.nickname))],
)

/** Купленные фоны стола. Бесплатные есть у всех, строк для них нет. */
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
  },
  (t) => [
    uniqueIndex('matches_rematch_of').on(t.rematchOf),
    index('matches_active').on(t.status).where(sql`${t.status} = 'active'`),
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
    active: boolean('active').notNull().default(true),
  },
  (t) => [
    primaryKey({ columns: [t.matchId, t.seat] }),
    uniqueIndex('match_players_active').on(t.userId).where(sql`${t.active}`),
    index('match_players_user').on(t.userId, t.matchId),
    check('match_players_seat', sql`${t.seat} in (0, 1)`),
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
  { userId: userRef().primaryKey(), balance: bigint('balance', { mode: 'number' }).notNull().default(0) },
  (t) => [check('wallets_balance', sql`${t.balance} >= 0`)],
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
    backgroundId: text('background_id'),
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
