import { drizzleAdapter } from '@better-auth/drizzle-adapter'
import { PASSWORD_MAX, PASSWORD_MIN } from '@domino/contracts'
import { betterAuth } from 'better-auth'
import { createAuthMiddleware } from 'better-auth/api'
import { emailOTP } from 'better-auth/plugins'
import { and, eq } from 'drizzle-orm'
import { uuidv7 } from 'uuidv7'
import type { Config } from '../../config.ts'
import type { Db } from '../../db/index.ts'
import * as schema from '../../db/schema.ts'
import { codeMail, existingMail, type Mailer, resetMail } from './mailer.ts'

/** Адрес игрока кладёт в запрос наш сервер, а не браузер: см. routes.ts. */
export const CLIENT_IP_HEADER = 'x-domino-client-ip'

export function createAuth(
  config: Config,
  db: Db,
  mailer: Mailer,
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
      requireEmailVerification: true,
      minPasswordLength: PASSWORD_MIN,
      maxPasswordLength: PASSWORD_MAX,
      resetPasswordTokenExpiresIn: 30 * 60,
      revokeSessionsOnPasswordReset: true,
      onExistingUserSignUp: async ({ user }) => {
        await mailer.send(existingMail(user.email, `${config.APP_URL}/login`))
      },
      sendResetPassword: async ({ user, token }) => {
        // Токен стоит после #, поэтому не попадает в логи серверов по дороге.
        await mailer.send(resetMail(user.email, `${config.APP_URL}/reset#${token}`))
      },
    },
    emailVerification: { autoSignInAfterVerification: true, sendOnSignIn: true },
    plugins: [
      emailOTP({
        otpLength: 6,
        expiresIn: 5 * 60,
        allowedAttempts: 3,
        storeOTP: 'hashed',
        overrideDefaultEmailVerification: true,
        disableSignUp: true,
        sendVerificationOTP: async ({ email, otp, type }) => {
          if (type === 'email-verification') await mailer.send(codeMail(email, otp))
        },
      }),
    ],
    // Наружу выходит только список из routes.ts. Здесь то же самое ещё раз, на случай ошибки в нём.
    disabledPaths: [
      '/sign-in/email-otp',
      '/email-otp/request-password-reset',
      '/email-otp/reset-password',
      '/forget-password/email-otp',
      '/email-otp/request-email-change',
      '/email-otp/change-email',
      '/update-user',
      '/change-email',
      '/delete-user',
      '/list-sessions',
      '/revoke-session',
      '/revoke-sessions',
      '/revoke-other-sessions',
      '/change-password',
    ],
    rateLimit: {
      enabled: true,
      storage: 'memory',
      customRules: {
        '/get-session': false,
        '/sign-in/email': { window: 60, max: 10 },
        '/sign-up/email': { window: 60, max: 10 },
        '/email-otp/verify-email': { window: 60, max: 10 },
        '/email-otp/send-verification-otp': { window: 60, max: 3 },
        '/request-password-reset': { window: 60, max: 3 },
      },
    },
    databaseHooks: {
      session: { delete: { after: async (s) => onSessionEnd({ id: s.id, userId: s.userId }) } },
    },
    hooks: {
      before: createAuthMiddleware(async (ctx) => {
        if (ctx.path !== '/sign-up/email' || typeof ctx.body?.email !== 'string') return
        const email = ctx.body.email.toLowerCase()
        const [found] = await db
          .select({ id: schema.user.id, verified: schema.user.emailVerified })
          .from(schema.user)
          .where(eq(schema.user.email, email))
        // Занятая почта отвечает так же, как свободная, а письмо уходит владельцу.
        if (!found || found.verified) return
        // Почту не подтвердили: регистрация начинается заново с новым паролем.
        await db
          .delete(schema.user)
          .where(and(eq(schema.user.id, found.id), eq(schema.user.emailVerified, false)))
      }),
    },
  })
}

export type Auth = ReturnType<typeof createAuth>
