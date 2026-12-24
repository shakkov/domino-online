import { createHmac, timingSafeEqual } from 'node:crypto'
import { PASSWORD_MAX, PASSWORD_MIN } from '@domino/contracts'
import { eq } from 'drizzle-orm'
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify'
import { uuidv7 } from 'uuidv7'
import { z } from 'zod'
import type { Config } from '../../config.ts'
import type { Db } from '../../db/index.ts'
import * as schema from '../../db/schema.ts'
import { AppError } from '../../errors.ts'
import { Limiter } from '../../limiter.ts'
import type { Auth } from './auth.ts'

// Нулевой символ не хранит PostgreSQL, остальным управляющим здесь тоже не место.
const clean = (max: number) =>
  z
    .string()
    .min(1)
    .max(max)
    .regex(/^\P{Cc}*$/u)
const email = z.string().trim().toLowerCase().max(254).pipe(z.email())
const newPassword = z.string().min(PASSWORD_MIN).max(PASSWORD_MAX)

/** Только то, чем пользуется клиент. Остальные адреса Better Auth наружу не выходят, лишние поля отбрасываем. */
const SCHEMAS = {
  'sign-up/email': z.object({ name: clean(64), email, password: newPassword }),
  'sign-in/email': z.object({ email, password: z.string().min(1).max(PASSWORD_MAX) }),
  'sign-out': z.object({}),
  'email-otp/verify-email': z.object({ email, otp: clean(16) }),
  'email-otp/send-verification-otp': z.object({ email, type: z.literal('email-verification') }),
  'request-password-reset': z.object({ email }),
  'reset-password': z.object({ token: clean(256), newPassword }),
}
type Path = keyof typeof SCHEMAS
const isPath = (path: string): path is Path => Object.hasOwn(SCHEMAS, path)
/** Коды, которые понимает клиент. */
const FIELD_CODES: Record<string, string> = {
  email: 'INVALID_EMAIL',
  password: 'PASSWORD_TOO_SHORT',
  newPassword: 'PASSWORD_TOO_SHORT',
  otp: 'INVALID_OTP',
  token: 'INVALID_TOKEN',
}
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
  // Неудачные входы. Предел на почту выше, чтобы посторонний с одного адреса не закрыл вход владельцу.
  const fromAddress = new Limiter(10, 15 * 60_000)
  const onAccount = new Limiter(50, 15 * 60_000)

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
    if (!isPath(path)) throw new AppError('NOT_FOUND')
    const checked = SCHEMAS[path].safeParse(req.body ?? {})
    if (!checked.success) {
      const issue = checked.error.issues[0]
      const field = String(issue?.path[0])
      // При входе такой пароль просто неверный: у аккаунта его быть не может.
      if (path === 'sign-in/email' && field === 'password') {
        const wrong = 'INVALID_EMAIL_OR_PASSWORD'
        return reply.status(401).send({ code: wrong, message: wrong })
      }
      const long = issue?.code === 'too_big' && /password/i.test(field)
      const code = long ? 'PASSWORD_TOO_LONG' : (FIELD_CODES[field] ?? 'VALIDATION_FAILED')
      return reply.status(400).send({ code, message: code })
    }
    const body = checked.data
    const email = 'email' in body ? body.email : ''

    // Место занимаем до проверки пароля: иначе одновременные запросы прошли бы мимо предела.
    const pair = `${email}|${req.clientIp}`
    if (path === 'sign-in/email') {
      if (!fromAddress.take(pair)) throw new AppError('RATE_LIMITED')
      if (!onAccount.take(email)) {
        fromAddress.release(pair)
        throw new AppError('RATE_LIMITED')
      }
    }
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
    if (path === 'sign-in/email') {
      if (response.ok) fromAddress.forget(pair)
      else if (response.status !== 401) fromAddress.release(pair)
      if (response.status !== 401) onAccount.release(email)
      if (answer?.code === 'EMAIL_NOT_VERIFIED') remember(reply, (await userOf(email))?.id ?? uuidv7())
    }
    if (response.status === 429) throw new AppError('RATE_LIMITED')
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
