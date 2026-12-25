import { drizzleAdapter } from '@better-auth/drizzle-adapter'
import { PASSWORD_MAX, PASSWORD_MIN } from '@domino/contracts'
import { betterAuth } from 'better-auth'
import { uuidv7 } from 'uuidv7'
import type { Config } from '../../config.ts'
import type { Db } from '../../db/index.ts'
import * as schema from '../../db/schema.ts'

/** Адрес игрока кладёт в запрос наш сервер, а не браузер: см. routes.ts. */
export const CLIENT_IP_HEADER = 'x-domino-client-ip'

export function createAuth(
  config: Config,
  db: Db,
  onSessionEnd: (session: { id: string; userId: string }) => void,
) {
  return betterAuth({
    baseURL: config.APP_URL,
    basePath: '/api/auth',
    secret: config.BETTER_AUTH_SECRET,
    trustedOrigins: [config.APP_URL],
    database: drizzleAdapter(db, { provider: 'pg', schema, transaction: true }),
    advanced: {
      cookiePrefix: 'domino',
      useSecureCookies: config.APP_URL.startsWith('https:'),
      defaultCookieAttributes: { httpOnly: true, sameSite: 'lax' },
      database: { generateId: () => uuidv7() },
      ipAddress: { ipAddressHeaders: [CLIENT_IP_HEADER] },
    },
    telemetry: { enabled: false },
    emailAndPassword: {
      enabled: true,
      minPasswordLength: PASSWORD_MIN,
      maxPasswordLength: PASSWORD_MAX,
    },
    // Наружу Better Auth не выходит вовсе: свои адреса в routes.ts зовут его сами.
    // Пределы считает routes.ts: здесь не видно, что ник и почта ведут к одному аккаунту.
    rateLimit: { enabled: false },
    databaseHooks: {
      session: { delete: { after: async (s) => onSessionEnd({ id: s.id, userId: s.userId }) } },
    },
  })
}

export type Auth = ReturnType<typeof createAuth>
