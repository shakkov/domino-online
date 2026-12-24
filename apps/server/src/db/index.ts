import { fileURLToPath } from 'node:url'
import { drizzle } from 'drizzle-orm/node-postgres'
import { migrate } from 'drizzle-orm/node-postgres/migrator'
import pg from 'pg'
import * as schema from './schema.ts'

export function openDb(url: string) {
  const pool = new pg.Pool({ connectionString: url, max: 20 })
  const db = drizzle({ client: pool, schema })
  return { pool, db }
}

export type Db = ReturnType<typeof openDb>['db']
export type Tx = Parameters<Parameters<Db['transaction']>[0]>[0]

const ATTEMPTS = 5
/** Прежний сервер ещё пишет в те же таблицы. Если база из-за этого отменила обновление целиком, повторяем. */
export async function runMigrations(db: Db) {
  const migrationsFolder = fileURLToPath(new URL('./migrations', import.meta.url))
  for (let attempt = 1; ; attempt++) {
    try {
      return await migrate(db, { migrationsFolder })
    } catch (err) {
      const { code } = ((err as Error).cause ?? err) as { code?: string }
      if (code !== DEADLOCK || attempt === ATTEMPTS) throw err
    }
  }
}
const DEADLOCK = '40P01'
