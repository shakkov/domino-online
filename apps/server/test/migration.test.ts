import { cp, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { migrate } from 'drizzle-orm/node-postgres/migrator'
import pg from 'pg'
import { expect, it } from 'vitest'
import { openDb, runMigrations } from '../src/db/index.ts'

const ADMIN_URL = process.env.TEST_DATABASE_URL ?? 'postgres://domino:domino@127.0.0.1:5433/domino'
const FOLDER = fileURLToPath(new URL('../src/db/migrations', import.meta.url))
const id = (n: number) => `01941f29-7c00-7000-8000-${String(n).padStart(12, '0')}`

/** База, какой она была до нард. */
async function migrateToDominoOnly(db: ReturnType<typeof openDb>['db']) {
  const old = await mkdtemp(join(tmpdir(), 'domino-migrations-'))
  await cp(FOLDER, old, { recursive: true })
  const journal = join(old, 'meta/_journal.json')
  const data = JSON.parse(await readFile(journal, 'utf8'))
  await writeFile(journal, JSON.stringify({ ...data, entries: data.entries.slice(0, 1) }))
  await migrate(db, { migrationsFolder: old })
  await rm(old, { recursive: true })
}

it('обновление базы сохраняет рейтинг, статистику, партии и монеты домино', async () => {
  const name = `domino_migration_${process.pid}_${Date.now()}`
  const admin = new pg.Client({ connectionString: ADMIN_URL })
  await admin.connect()
  await admin.query(`create database ${name}`)
  const url = new URL(ADMIN_URL)
  url.pathname = name
  const { db, pool } = openDb(url.href)
  try {
    await migrateToDominoOnly(db)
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
      matches: (await pool.query(`select to_jsonb(m) - 'game' row from matches m order by id`)).rows,
      rooms: (await pool.query(`select to_jsonb(r) - 'game' row from rooms r`)).rows,
      players: (await pool.query('select * from match_players order by match_id, seat')).rows,
      events: (await pool.query('select * from match_events')).rows,
      wallets: (await pool.query('select * from wallets order by 1')).rows,
      entries: (await pool.query(`select to_jsonb(e) - 'background_id' row from wallet_entries e`)).rows,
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
})
