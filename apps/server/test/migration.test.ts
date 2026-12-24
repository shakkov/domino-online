import { cp, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { migrate } from 'drizzle-orm/node-postgres/migrator'
import pg from 'pg'
import { expect, it } from 'vitest'
import { openDb, runMigrations } from '../src/db/index.ts'
import { Items } from '../src/modules/items/items.ts'
import { Progress } from '../src/modules/progress/progress.ts'
import { Seasons } from '../src/modules/seasons/seasons.ts'
import { Wallet } from '../src/modules/wallet/wallet.ts'
import { Realtime } from '../src/realtime/realtime.ts'

const ADMIN_URL = process.env.TEST_DATABASE_URL ?? 'postgres://domino:domino@127.0.0.1:5433/domino'
const FOLDER = fileURLToPath(new URL('../src/db/migrations', import.meta.url))
const id = (n: number) => `01941f29-7c00-7000-8000-${String(n).padStart(12, '0')}`

/** База, какой она была после первых миграций. */
async function migrateFirst(db: ReturnType<typeof openDb>['db'], count: number) {
  const old = await mkdtemp(join(tmpdir(), 'domino-migrations-'))
  await cp(FOLDER, old, { recursive: true })
  const journal = join(old, 'meta/_journal.json')
  const data = JSON.parse(await readFile(journal, 'utf8'))
  await writeFile(journal, JSON.stringify({ ...data, entries: data.entries.slice(0, count) }))
  await migrate(db, { migrationsFolder: old })
  await rm(old, { recursive: true })
}

async function withDatabase(run: (db: ReturnType<typeof openDb>['db'], pool: pg.Pool) => Promise<void>) {
  const name = `domino_migration_${process.pid}_${Date.now()}`
  const admin = new pg.Client({ connectionString: ADMIN_URL })
  await admin.connect()
  await admin.query(`create database ${name}`)
  const url = new URL(ADMIN_URL)
  url.pathname = name
  const { db, pool } = openDb(url.href)
  try {
    await run(db, pool)
  } finally {
    await pool.end()
    for (let i = 0; i < 100; i++) {
      const open = await admin.query('select 1 from pg_stat_activity where datname = $1', [name])
      if (!open.rowCount) break
      await new Promise((r) => setTimeout(r, 20))
    }
    await admin.query(`drop database ${name}`)
    await admin.end()
  }
}

it('обновление базы сохраняет рейтинг, статистику, партии и монеты домино', () =>
  withDatabase(async (db, pool) => {
    await migrateFirst(db, 1)
    const state = { chain: [{ tile: '6-6', left: 6, right: 6, seat: 0 }], turn: 1, result: null }
    await pool.query(
      `insert into "user" (id, name, email) values ('${id(1)}', '', 'a@x.test'), ('${id(2)}', '', 'b@x.test'), ('${id(3)}', '', 'c@x.test');
       insert into profiles (user_id, nickname, rating, games, wins, losses, draws, streak, best_streak) values
         ('${id(1)}', 'один', 1620, 42, 25, 15, 2, 3, 7), ('${id(2)}', 'два', 1388, 40, 12, 28, 0, 0, 2), ('${id(3)}', null, 1500, 0, 0, 0, 0, 0, 0);
       insert into wallets values ('${id(1)}', 1250), ('${id(2)}', 750);
       insert into matches (id, mode, status, stake, state, version, deal_secret, deal_hash, starts_at, reason, winner_seat) values
         ('${id(11)}', 'ranked', 'finished', 250, '{}', 20, 's', 'h', now(), 'out', 0);
       insert into matches (id, mode, stake, state, version, deal_secret, deal_hash, starts_at) values
         ('${id(12)}', 'room', 100, '${JSON.stringify(state)}', 2, 's', 'h', now());
       insert into match_players (match_id, seat, user_id, reserve_ms, rating_before, rating_after, pips, active) values
         ('${id(11)}', 0, '${id(1)}', 1, 1610, 1620, 0, false), ('${id(11)}', 1, '${id(2)}', 1, 1398, 1388, 9, false),
         ('${id(12)}', 0, '${id(1)}', 1, null, null, null, true), ('${id(12)}', 1, '${id(2)}', 1, null, null, null, true);
       insert into match_events (match_id, seq, seat, type, payload) values
         ('${id(12)}', 1, 0, 'played', '{"type":"played","seat":0,"tile":"6-6","end":"right"}');
       insert into rooms (id, code, host_id, stake, expires_at) values ('${id(21)}', 'ACDEFG', '${id(3)}', 50, now());
       insert into wallet_entries (id, user_id, kind, amount, balance_after, match_id, idempotency_key) values
         ('${id(31)}', '${id(1)}', 'payout', 500, 1250, '${id(11)}', 'k')`,
    )
    const snapshot = async () => ({
      matches: (
        await pool.query(`select to_jsonb(m) - 'game' - 'rewarded_at' row from matches m order by id`)
      ).rows,
      rooms: (await pool.query(`select to_jsonb(r) - 'game' row from rooms r`)).rows,
      players: (
        await pool.query(`select to_jsonb(p) - 'look' row from match_players p order by match_id, seat`)
      ).rows,
      events: (await pool.query('select * from match_events')).rows,
      wallets: (await pool.query('select user_id, balance from wallets order by 1')).rows,
      entries: (await pool.query(`select to_jsonb(e) - 'background_id' - 'item' row from wallet_entries e`))
        .rows,
    })
    const numbers = 'user_id, rating, games, wins, losses, draws, streak, best_streak'
    const stats = (await pool.query(`select ${numbers} from profiles order by 1`)).rows
    const before = await snapshot()

    await runMigrations(db)

    expect(await snapshot()).toEqual(before)
    const moved = await pool.query(`select ${numbers}, game from player_stats order by 1`)
    expect(moved.rows).toEqual(stats.map((s) => ({ ...s, game: 'domino' })))
    const games = await pool.query('select game from matches union all select game from rooms')
    expect(games.rows).toEqual([{ game: 'domino' }, { game: 'domino' }, { game: 'domino' }])
    const { rows: columns } = await pool.query(
      `select column_default from information_schema.columns where column_name = 'game' and table_name in ('matches', 'rooms')`,
    )
    expect(columns).toEqual([{ column_default: null }, { column_default: null }])
    // Фон у прежних игроков тоже новый, а старые записи журнала его не получают.
    const felts = await pool.query(
      'select background_id from profiles union all select background_id from wallet_entries',
    )
    expect(felts.rows.map((r) => r.background_id)).toEqual(['dusk', 'dusk', 'dusk', null])
    expect((await pool.query('select nickname from profiles order by user_id')).rows[0]).toEqual({
      nickname: 'один',
    })
  }))

it('купленные фоны, опыт и старые партии переезжают в новые таблицы', () =>
  withDatabase(async (db, pool) => {
    await migrateFirst(db, 5)
    await pool.query(
      `insert into "user" (id, name, email) select ('01941f29-7c00-7000-8000-' || lpad(n::text, 12, '0'))::uuid, '', n || '@x.test' from generate_series(1, 5) n;
       insert into profiles (user_id, nickname, background_id, deleted_at) values
         ('${id(1)}', 'один', 'walnut', null), ('${id(2)}', 'два', 'dusk', null), ('${id(3)}', 'три', 'cobalt', null),
         ('${id(4)}', 'четыре', 'dusk', null), ('${id(5)}', null, 'dusk', now());
       insert into wallets values ('${id(1)}', 100), ('${id(2)}', 1000);
       insert into user_backgrounds (user_id, background_id, price) values ('${id(1)}', 'walnut', 600), ('${id(1)}', 'felt', 300);
       insert into wallet_entries (id, user_id, kind, amount, balance_after, background_id, idempotency_key) values
         ('${id(31)}', '${id(1)}', 'purchase', -600, 400, 'walnut', 'background:${id(1)}:walnut'),
         ('${id(32)}', '${id(1)}', 'purchase', -300, 100, 'felt', 'background:${id(1)}:felt');
       insert into player_stats (user_id, game, games, wins) values
         ('${id(1)}', 'domino', 3, 1), ('${id(1)}', 'nardy', 2, 2), ('${id(2)}', 'domino', 500, 400),
         ('${id(3)}', 'domino', 0, 0), ('${id(4)}', 'nardy', 2, 1), ('${id(5)}', 'domino', 9, 9);
       insert into matches (id, game, mode, status, stake, deal_secret, deal_hash, starts_at, finished_at) values
         ('${id(11)}', 'domino', 'ranked', 'finished', 50, 's', 'h', now(), '2026-12-01'),
         ('${id(12)}', 'domino', 'ranked', 'active', 50, 's', 'h', now(), null)`,
    )
    await pool.query(
      `insert into match_players (match_id, seat, user_id, reserve_ms, active) values
         ('${id(11)}', 0, '${id(1)}', 1, false), ('${id(11)}', 1, '${id(5)}', 1, false),
         ('${id(12)}', 0, '${id(1)}', 1, true), ('${id(12)}', 1, '${id(2)}', 1, true)`,
    )
    await runMigrations(db)

    const rows = async (sql: string) => (await pool.query({ text: sql, rowMode: 'array' })).rows
    expect(await rows('select user_id, kind, item_id, source, price from user_items order by price')).toEqual(
      [
        [id(1), 'background', 'felt', 'purchase', 300],
        [id(1), 'background', 'walnut', 'purchase', 600],
      ],
    )
    expect(await rows('select user_id, kind, item_id from user_equipped order by 1')).toEqual([
      [id(1), 'background', 'walnut'],
      [id(3), 'background', 'cobalt'],
    ])
    // 5 партий и 3 победы: 130 опыта, третий уровень со 114. Десятый уровень предел. Без партий и у удалённых строки нет.
    expect(await rows('select user_id, xp, level, bonus_day from player_progress order by 1')).toEqual([
      [id(1), 130, 3, null],
      [id(2), 1129, 10, null],
      [id(4), 50, 2, null],
    ])
    expect(await rows('select id, rewarded_at = finished_at from matches order by id')).toEqual([
      [id(11), true],
      [id(12), null],
    ])
    // Законченная партия ждёт пересчёта. Удалённый игрок ни строки, ни имени соперника не получает.
    expect(
      await rows('select match_id, user_id, opponent_id, day::text, xp, facts from match_rewards'),
    ).toEqual([[id(11), id(1), null, '2026-12-01', 0, null]])
    expect(await rows('select balance::int from wallets order by 1')).toEqual([[100], [1000]])
    expect(await rows('select count(*)::int from wallet_entries')).toEqual([[2]])
    expect(await rows('select count(*)::int from user_backgrounds')).toEqual([[2]])

    // Прежняя покупка не списывается второй раз и видна в кошельке.
    const wallet = new Wallet(db)
    const progress = new Progress(db, wallet, new Seasons(db), new Realtime(), console as never)
    expect(await new Items(db, wallet, progress).buy(id(1), 'background', 'felt', 300)).toMatchObject({
      charged: false,
      balance: 100,
    })
    expect((await wallet.entries(id(1), undefined)).items.map((e) => e.item?.id)).toEqual(['felt', 'walnut'])
  }))

it('покупка фона на прежнем сервере и обновление не блокируют друг друга', () =>
  withDatabase(async (db, pool) => {
    await migrateFirst(db, 5)
    await pool.query(
      `insert into "user" (id, name, email) values ('${id(1)}', '', '1@x.test');
       insert into profiles (user_id, nickname) values ('${id(1)}', 'один'); insert into wallets values ('${id(1)}', 700)`,
    )
    const old = await pool.connect()
    await old.query('begin')
    await old.query(
      `insert into user_backgrounds (user_id, background_id, price) values ('${id(1)}', 'walnut', 600)`,
    )
    const update = runMigrations(db)
    const waits = `select 1 from pg_locks l join pg_database d on d.oid = l.database
      where d.datname = current_database() and not l.granted`
    await expect.poll(async () => (await pool.query(waits)).rowCount, { timeout: 5000 }).toBe(1)
    await old.query(
      `insert into wallet_entries (id, user_id, kind, amount, balance_after, background_id, idempotency_key)
       values ('${id(31)}', '${id(1)}', 'purchase', -600, 100, 'walnut', 'background:${id(1)}:walnut')`,
    )
    await old.query('commit')
    old.release()
    await update
    expect((await pool.query('select item_id from user_items')).rows).toEqual([{ item_id: 'walnut' }])
  }))
