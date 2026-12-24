import pg from 'pg'
import { openDb, runMigrations } from './index.ts'

/**
 * Миграции идут под владельцем базы. Сервер работает под другим пользователем,
 * который может только добавлять записи в журнал кошелька, но не менять и не удалять их.
 */
export async function prepareDatabase(ownerUrl: string, appUrl: string, { setPassword = false } = {}) {
  const { db, pool } = openDb(ownerUrl)
  try {
    await runMigrations(db)
    const role = decodeURIComponent(new URL(appUrl).username)
    if (role === decodeURIComponent(new URL(ownerUrl).username)) return
    const name = pg.escapeIdentifier(role)
    const password = pg.escapeLiteral(decodeURIComponent(new URL(appUrl).password))
    const known = await pool.query('select 1 from pg_roles where rolname = $1', [role])
    if (!known.rowCount) {
      await pool.query(`create role ${name} login password ${password}`).catch((e) => {
        // Два сервера стартовали одновременно, и роль уже создал другой.
        if (e.code !== '42710' && e.code !== '23505') throw e
      })
    } else if (setPassword) {
      // Хостинг выдал новый пароль, например сервис создали заново, а база осталась прежней.
      await pool.query(`alter role ${name} password ${password}`)
    }
    await pool.query(`
      grant usage on schema public to ${name};
      grant select, insert, update, delete on all tables in schema public to ${name};
      revoke update, delete, truncate on wallet_entries from ${name};
    `)
  } finally {
    await pool.end()
  }
}
