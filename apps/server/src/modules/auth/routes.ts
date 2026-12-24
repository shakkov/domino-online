import { createHmac, timingSafeEqual } from 'node:crypto'
import { eq } from 'drizzle-orm'
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify'
import { uuidv7 } from 'uuidv7'
import type { Config } from '../../config.ts'
import type { Db } from '../../db/index.ts'
import * as schema from '../../db/schema.ts'
import { AppError } from '../../errors.ts'
import { Limiter } from '../../limiter.ts'
import type { Auth } from './auth.ts'

/** Только то, чем пользуется клиент. Остальные адреса Better Auth наружу не выходят. */
const PATHS = new Set([
  'sign-up/email',
  'sign-in/email',
  'sign-out',
  'email-otp/verify-email',
  'email-otp/send-verification-otp',
  'request-password-reset',
  'reset-password',
])
const PENDING_SECONDS = 24 * 60 * 60

type Options = {
  app: FastifyInstance
  auth: Auth
  db: Db
  config: Config
  toHeaders: (r: FastifyRequest) => Headers
}

export function authRoutes({ app, auth, db, config, toHeaders }: Options) {
  const secure = config.APP_URL.startsWith('https:')
  const pendingName = `${secure ? '__Secure-' : ''}domino.pending`
  // Перебор пароля к одному аккаунту с разных адресов.
  const failures = new Limiter(10, 15 * 60_000)

  const sign = (id: string) =>
    createHmac('sha256', config.BETTER_AUTH_SECRET).update(`domino-pending|${id}`).digest('base64url')
  /**
   * Код подтверждает только тот браузер, где ввели пароль. Иначе чужая повторная регистрация на ту же почту
   * подменила бы пароль, а владелец подтвердил бы её своим кодом.
   */
  const remember = (reply: FastifyReply, id: string) =>
    reply.header(
      'set-cookie',
      `${pendingName}=${id}.${sign(id)}; Path=/api/auth; Max-Age=${PENDING_SECONDS}; HttpOnly; SameSite=Lax${secure ? '; Secure' : ''}`,
    )
  const pendingId = (req: FastifyRequest): string | null => {
    const raw = req.headers.cookie?.split('; ').find((c) => c.startsWith(`${pendingName}=`))
    const [id, mac] = raw?.slice(pendingName.length + 1).split('.') ?? []
    if (!id || !mac) return null
    const expected = Buffer.from(sign(id))
    const given = Buffer.from(mac)
    return given.length === expected.length && timingSafeEqual(given, expected) ? id : null
  }
  const userOf = async (email: string) => {
    const [user] = await db
      .select({ id: schema.user.id, verified: schema.user.emailVerified })
      .from(schema.user)
      .where(eq(schema.user.email, email))
    return user
  }

  app.post('/api/auth/*', async (req, reply) => {
    const path = (req.params as { '*': string })['*']
    if (!PATHS.has(path)) throw new AppError('NOT_FOUND')
    const body = (req.body ?? {}) as Record<string, unknown>
    const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : ''

    if (path === 'sign-in/email' && failures.isFull(email)) throw new AppError('RATE_LIMITED')
    if (path.startsWith('email-otp/')) {
      const user = await userOf(email)
      const own = user && !user.verified && user.id === pendingId(req)
      // Отвечаем так же, как незнакомой почте: по ответу не узнать, есть ли аккаунт.
      if (!own && path === 'email-otp/verify-email') {
        return reply.status(400).send({ code: 'INVALID_OTP', message: 'INVALID_OTP' })
      }
      if (!own) return { ok: true }
    }

    const response = await auth.handler(
      new Request(new URL(`/api/auth/${path}`, config.APP_URL), {
        method: 'POST',
        headers: toHeaders(req),
        body: JSON.stringify(body),
      }),
    )
    const cookies = response.headers.getSetCookie()
    if (cookies.length) reply.header('set-cookie', cookies)
    const answer = (await response.json().catch(() => null)) as { code?: string } | null
    if (response.status === 429) throw new AppError('RATE_LIMITED')

    if (path === 'sign-in/email') {
      if (response.ok) failures.forget(email)
      else if (response.status === 401) failures.add(email)
      else if (answer?.code === 'EMAIL_NOT_VERIFIED') remember(reply, (await userOf(email))?.id ?? uuidv7())
    }
    if (path === 'sign-up/email' && response.ok) {
      const user = await userOf(email)
      remember(reply, user && !user.verified ? user.id : uuidv7())
    }
    // Better Auth кладёт токен сессии и в тело. Он нужен только в HttpOnly-куке, поэтому тело не пересказываем.
    if (response.ok) return { ok: true }
    const code = path === 'email-otp/verify-email' ? 'INVALID_OTP' : (answer?.code ?? 'INTERNAL')
    return reply.status(response.status).send({ code, message: code })
  })
}
