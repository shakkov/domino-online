import { createHash, createHmac, randomInt, randomUUID, timingSafeEqual } from 'node:crypto'
import {
  CODE_ALPHABET,
  changePasswordSchema,
  cleanRecoveryCode,
  newRecoverySchema,
  PASSWORD_MAX,
  RECOVERY_LENGTH,
  recoverSchema,
  signInSchema,
  signUpSchema,
} from '@domino/contracts'
import { APIError } from 'better-auth/api'
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify'
import type { z } from 'zod'
import type { Config } from '../../config.ts'
import { AppError } from '../../errors.ts'
import { Limiter, networkOf } from '../../limiter.ts'
import type { Realtime } from '../../realtime/realtime.ts'
import { internalEmail, type Profiles } from '../profile/profile.ts'
import type { Auth } from './auth.ts'
import { checkNewPassword } from './passwords.ts'

const MINUTE = 60_000
const QUARTER = 15 * MINUTE
const HOUR = 60 * MINUTE
const YEAR_SECONDS = 365 * 24 * 60 * 60

type Options = {
  app: FastifyInstance
  auth: Auth
  profiles: Profiles
  config: Config
  rt: Realtime
  parse: <T extends z.ZodType>(schema: T, data: unknown) => z.infer<T>
  account: (req: FastifyRequest) => Promise<{ id: string; sessionId: string }>
  toHeaders: (r: FastifyRequest) => Headers
}

const wrongPassword = () => new AppError('VALIDATION_FAILED', { fields: { password: 'Пароль не подошёл' } })

/** В коде 74 случайных бита, поэтому медленный хеш, как у пароля, ему не нужен. */
const hashCode = (code: string) => createHash('sha256').update(cleanRecoveryCode(code)).digest('base64url')
const newCode = () => {
  const chars = Array.from({ length: RECOVERY_LENGTH }, () => CODE_ALPHABET[randomInt(CODE_ALPHABET.length)])
  return chars.join('').replace(/.{4}(?=.)/g, '$&-')
}

/**
 * Вход по нику и паролю. Better Auth хранит пароли и сессии, но его адреса наружу не выходят,
 * а токен сессии уходит только в HttpOnly-куку.
 */
export function authRoutes({ app, auth, profiles, config, rt, parse, account, toHeaders }: Options) {
  const secure = config.APP_URL.startsWith('https:')
  const deviceName = `${secure ? '__Secure-' : ''}domino.device`

  const signUpsHour = new Limiter(config.SIGNUPS_PER_HOUR, HOUR)
  const signUpsDay = new Limiter(config.SIGNUPS_PER_HOUR * 4, 24 * HOUR)
  /** Все попытки, и с занятым ником тоже. */
  const signUpTries = new Limiter(20, MINUTE)
  const signIns = new Limiter(10, MINUTE)
  // Неудачные входы. Ник знают соперники, поэтому знакомое устройство считаем отдельно: чужие попытки
  // не закроют вход владельцу.
  const onPair = new Limiter(10, QUARTER)
  const onAccount = new Limiter(50, QUARTER)
  const onDevice = new Limiter(10, QUARTER)
  const recoveries = new Limiter(10, QUARTER)
  const confirmations = new Limiter(5, MINUTE)

  /** Занимает место во всех пределах или ни в одном. Возвращает отмену. */
  const take = (...places: [Limiter, string][]) => {
    if (places.some(([limiter, key]) => limiter.isFull(key))) throw new AppError('RATE_LIMITED')
    for (const [limiter, key] of places) limiter.add(key)
    return () => {
      for (const [limiter, key] of places) limiter.release(key)
    }
  }

  const sign = (value: string) =>
    createHmac('sha256', config.BETTER_AUTH_SECRET).update(`domino-device|${value}`).digest('base64url')
  /** Устройство, с которого в этот аккаунт уже входили. Само по себе входа не даёт. */
  const deviceOf = (req: FastifyRequest, userId: string): string | null => {
    const raw = req.headers.cookie?.split('; ').find((c) => c.startsWith(`${deviceName}=`))
    const [owner, id, mac] = raw?.slice(deviceName.length + 1).split('.') ?? []
    if (owner !== userId || !id || !mac) return null
    const expected = Buffer.from(sign(`${owner}.${id}`))
    const given = Buffer.from(mac)
    return given.length === expected.length && timingSafeEqual(given, expected) ? id : null
  }
  const enter = (req: FastifyRequest, reply: FastifyReply, headers: Headers, userId: string) => {
    const value = `${userId}.${deviceOf(req, userId) ?? randomUUID()}`
    const device = `${deviceName}=${value}.${sign(value)}; Path=/api/auth; Max-Age=${YEAR_SECONDS}; HttpOnly; SameSite=Lax${secure ? '; Secure' : ''}`
    reply.header('set-cookie', [...headers.getSetCookie(), device])
  }

  /** Проверяет пароль и открывает сессию. null: пароль или аккаунт не подошли. */
  const openSession = async (
    req: FastifyRequest,
    found: { id: string; email: string } | null,
    password: string,
  ) => {
    const before = found && (await profiles.passwordHash(found.id))
    try {
      const { headers, response } = await auth.api.signInEmail({
        body: { email: found?.email ?? internalEmail(), password },
        headers: toHeaders(req),
        returnHeaders: true,
      })
      // Пока проверяли старый пароль, его могли сбросить, а прежние входы завершить: такой вход не оставляем.
      const same = before && found && (await profiles.keepSession(found.id, before, response.token))
      return same ? headers : null
    } catch (e) {
      if (e instanceof APIError && e.statusCode === 401) return null
      throw e
    }
  }
  const hashPassword = async (password: string) => (await auth.$context).password.hash(password)

  /**
   * Подтверждение паролем внутри аккаунта: с чужой открытой вкладки пароль не подобрать.
   * Возвращает хеш, который подошёл: запись сверит его ещё раз, пароль могли сменить в ту же секунду.
   */
  const confirm = async (userId: string, password: string) => {
    if (!confirmations.take(userId)) throw new AppError('RATE_LIMITED')
    const hash = await profiles.passwordHash(userId)
    if (!hash || !(await (await auth.$context).password.verify({ hash, password }))) throw wrongPassword()
    return hash
  }

  app.post('/api/auth/sign-up', async (req, reply) => {
    const { nickname, password } = parse(signUpSchema, req.body)
    checkNewPassword(password, nickname)
    const network = networkOf(req.clientIp)
    if (!signUpTries.take(network)) throw new AppError('RATE_LIMITED')
    const giveBack = take([signUpsHour, network], [signUpsDay, network])
    const recoveryCode = newCode()
    try {
      if (!(await profiles.nicknameFree(null, nickname))) throw new AppError('NICKNAME_TAKEN')
      const { headers, response } = await auth.api.signUpEmail({
        body: { email: internalEmail(), name: '', password },
        headers: toHeaders(req),
        returnHeaders: true,
      })
      const userId = response.user.id
      await profiles.create(userId, nickname, hashCode(recoveryCode)).catch(async (e) => {
        await profiles.discard(userId)
        throw e
      })
      enter(req, reply, headers, userId)
    } catch (e) {
      giveBack()
      throw e
    }
    return { recoveryCode }
  })

  app.post('/api/auth/sign-in', async (req, reply) => {
    const { nickname, password } = parse(signInSchema, req.body)
    const network = networkOf(req.clientIp)
    if (!signIns.take(network)) throw new AppError('RATE_LIMITED')
    const found = await profiles.byLogin(nickname)
    const key = found?.id ?? nickname.toLowerCase()
    const device = found && deviceOf(req, found.id)
    // Место занимаем до проверки пароля: иначе одновременные запросы прошли бы мимо предела.
    const giveBack = device ? take([onDevice, device]) : take([onPair, `${key}|${network}`], [onAccount, key])
    let headers: Headers | null
    try {
      // Незнакомому нику отвечаем через ту же проверку пароля: по времени ответа ник не узнать.
      headers = password.length > PASSWORD_MAX ? null : await openSession(req, found, password)
    } catch (e) {
      giveBack()
      throw e
    }
    if (!headers || !found) throw new AppError('INVALID_CREDENTIALS')
    giveBack()
    if (device) onDevice.forget(device)
    else onPair.forget(`${key}|${network}`)
    enter(req, reply, headers, found.id)
    return { ok: true }
  })

  app.post('/api/auth/sign-out', async (req, reply) => {
    const { headers } = await auth.api.signOut({ headers: toHeaders(req), returnHeaders: true })
    reply.header('set-cookie', headers.getSetCookie())
    return { ok: true }
  })

  /** Забытый пароль: код срабатывает один раз, взамен игрок получает новый. */
  app.post('/api/auth/recover', async (req, reply) => {
    const { nickname, code, newPassword } = parse(recoverSchema, req.body)
    checkNewPassword(newPassword, nickname)
    if (!recoveries.take(networkOf(req.clientIp))) throw new AppError('RATE_LIMITED')
    const found = await profiles.byLogin(nickname)
    const codeHash = hashCode(code)
    if (!found || !(await profiles.codeMatches(found.id, codeHash))) throw new AppError('RECOVERY_FAILED')
    // Вход по почте: слабый пароль с ником внутри виден только теперь.
    if (found.nickname) checkNewPassword(newPassword, found.nickname)
    const recoveryCode = newCode()
    const done = await profiles.recover(
      found.id,
      codeHash,
      await hashPassword(newPassword),
      hashCode(recoveryCode),
    )
    if (!done) throw new AppError('RECOVERY_FAILED')
    rt.endUser(found.id)
    onAccount.forget(found.id)
    const headers = await openSession(req, found, newPassword)
    if (headers) enter(req, reply, headers, found.id)
    return { recoveryCode }
  })

  app.post('/api/me/password', async (req) => {
    const me = await account(req)
    const { current, next } = parse(changePasswordSchema, req.body)
    checkNewPassword(next, (await profiles.ready(me.id)).nickname)
    const known = await confirm(me.id, current)
    // Прежний код мог создать тот, кто узнал старый пароль, поэтому гасим и его.
    const recoveryCode = newCode()
    const hash = await hashPassword(next)
    const ended = await profiles.changePassword(me.id, known, hash, hashCode(recoveryCode), me.sessionId)
    if (!ended) throw wrongPassword()
    for (const id of ended) rt.endSession(id)
    return { recoveryCode }
  })

  app.post('/api/me/recovery', async (req) => {
    const me = await account(req)
    const known = await confirm(me.id, parse(newRecoverySchema, req.body).password)
    const recoveryCode = newCode()
    if (!(await profiles.setRecovery(me.id, known, hashCode(recoveryCode)))) throw wrongPassword()
    return { recoveryCode }
  })
  app.post('/api/me/recovery/confirm', async (req) => {
    await profiles.confirmRecovery((await account(req)).id)
    return { ok: true }
  })

  return { confirm }
}
