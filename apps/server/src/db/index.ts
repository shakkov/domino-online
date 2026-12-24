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

export const runMigrations = (db: Db) =>
  migrate(db, { migrationsFolder: fileURLToPath(new URL('./migrations', import.meta.url)) })
