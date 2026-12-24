import { io } from 'socket.io-client'
import { describe, expect, it } from 'vitest'
import { loadConfig } from '../src/config.ts'
import { safeError } from '../src/log.ts'
import { startWorld } from './harness.ts'

const w = await startWorld()
const PASSWORD = 'dominodomino'

/** Подключение с произвольными заголовками: код ошибки или null, если пустили. */
const dial = (headers: Record<string, string>) =>
  new Promise<string | null>((resolve) => {
    const s = io(w.base(), {
      transports: ['websocket'],
      forceNew: true,
      reconnection: false,
      extraHeaders: headers,
    })
    s.once('connect', () => {
      s.disconnect()
      resolve(null)
    })
    s.once('connect_error', (e) => resolve(e.message))
  })

describe('сессия', () => {
  it('токен живёт только в HttpOnly-куке, в ответах его нет', async () => {
    const p = w.newPlayer()
    const signUp = await p.signUp()
    const verify = await p.http('POST', '/api/auth/email-otp/verify-email', { email: p.email, otp: p.code() })
    const cookie = p.setCookies.find((c) => c.startsWith('domino.session_token='))
    expect(cookie).toMatch(/HttpOnly/i)
    expect(cookie).toMatch(/SameSite=Lax/i)
    expect(cookie).toMatch(/Path=\//)
    expect(cookie).not.toMatch(/Domain/i)
    const signIn = await p.http('POST', '/api/auth/sign-in/email', { email: p.email, password: PASSWORD })
    for (const res of [signUp, verify, signIn]) expect(res).toMatchObject({ status: 200, body: { ok: true } })
    for (const res of [signUp, verify, signIn]) expect(Object.keys(res.body)).toEqual(['ok'])
  })

  it('закрыты адреса, которые отдают или меняют чужие сессии', async () => {
    const p = await w.player()
    for (const path of ['get-session', 'list-sessions']) {
      expect((await p.http('GET', `/api/auth/${path}`)).status).toBe(404)
    }
    for (const path of ['list-sessions', 'revoke-sessions', 'change-email', 'update-user', 'delete-user']) {
      expect((await p.http('POST', `/api/auth/${path}`, {})).status).toBe(404)
    }
  })

  it('подделанная кука не пускает', async () => {
    const p = await w.player()
    const forged = p.cookie.replace(/session_token=(.)/, (_, c) => `session_token=${c === 'a' ? 'b' : 'a'}`)
    p.cookie = forged
    expect((await p.http('GET', '/api/me')).status).toBe(401)
  })

  it('удалённая из базы сессия закрывает открытый сокет', async () => {
    const p = await w.player()
    const closed = new Promise((r) => p.socket?.once('disconnect', r))
    await w.pool.query('delete from session where user_id = $1', [p.me.id])
    await closed
  })
})

describe('почта и пароль', () => {
  it('чужая повторная регистрация не подменяет пароль: код действует только в своём браузере', async () => {
    const victim = w.newPlayer()
    await victim.signUp('victim-password')
    const attacker = w.newPlayer()
    await attacker.http('POST', '/api/auth/sign-up/email', {
      name: 'x',
      email: victim.email,
      password: 'attacker-password',
    })
    const res = await victim.http('POST', '/api/auth/email-otp/verify-email', {
      email: victim.email,
      otp: victim.code(),
    })
    expect(res).toMatchObject({ status: 400, body: { code: 'INVALID_OTP' } })
    expect(
      (
        await attacker.http('POST', '/api/auth/sign-in/email', {
          email: victim.email,
          password: 'attacker-password',
        })
      ).body.code,
    ).toBe('EMAIL_NOT_VERIFIED')
  })

  /** Одновременные входы. address задаёт, с какого адреса идёт попытка. */
  const attack = (email: string, count: number, address: (i: number) => string) =>
    Promise.all(
      Array.from({ length: count }, async (_, i) => {
        const p = w.newPlayer()
        const res = await fetch(`${w.base()}/api/auth/sign-in/email`, {
          method: 'POST',
          headers: {
            origin: 'http://domino.test',
            'content-type': 'application/json',
            'x-forwarded-for': address(i) || p.ip,
          },
          body: JSON.stringify({ email, password: 'wrong-password' }),
        })
        return res.status
      }),
    )
  const count = (codes: number[], code: number) => codes.filter((c) => c === code).length

  it('одновременный перебор пароля упирается в предел на почту', async () => {
    const p = await w.player()
    const codes = await attack(p.email, 60, () => '')
    expect([count(codes, 401), count(codes, 429)]).toEqual([50, 10])
  })

  it('чужие неудачи с одного адреса не закрывают вход владельцу', async () => {
    const p = await w.player()
    const codes = await attack(p.email, 15, () => '10.9.9.9')
    expect([count(codes, 401), count(codes, 429)]).toEqual([10, 5])
    const enter = () => p.http('POST', '/api/auth/sign-in/email', { email: p.email, password: PASSWORD })
    // Удачный вход освобождает место: больше десяти подряд проходят.
    for (let i = 0; i < 8; i++) expect((await enter()).status).toBe(200)
  })

  it('негодная повторная регистрация не стирает чужую', async () => {
    const p = w.newPlayer()
    await p.signUp()
    const other = w.newPlayer()
    const again = (data: object) => other.http('POST', '/api/auth/sign-up/email', { name: 'x', ...data })
    expect((await again({ email: p.email, password: '1' })).body.code).toBe('PASSWORD_TOO_SHORT')
    expect((await again({ email: p.email, password: 'x'.repeat(129) })).body.code).toBe('PASSWORD_TOO_LONG')
    expect(
      (await other.http('POST', '/api/auth/sign-in/email', { email: p.email, password: 'x'.repeat(129) }))
        .body.code,
    ).toBe('INVALID_EMAIL_OR_PASSWORD')
    expect(
      (await other.http('POST', '/api/auth/sign-up/email', { email: p.email, password: PASSWORD })).status,
    ).toBe(400)
    const verify = { email: p.email, otp: p.code() }
    expect((await p.http('POST', '/api/auth/email-otp/verify-email', verify)).status).toBe(200)
  })

  it('продление входа доходит до куки браузера', async () => {
    const p = await w.player()
    const age = () =>
      w.pool.query(
        `update session set updated_at = now() - interval '2 days', expires_at = now() + interval '5 days'
         where user_id = $1`,
        [p.me.id],
      )
    await age()
    p.disconnect()
    await p.connect()
    await p.http('GET', '/api/me')
    expect(p.setCookies.join()).toMatch(/domino\.session_token=.*Max-Age=604800/)
    await p.http('GET', '/api/me')
    expect(p.setCookies).toEqual([])
  })
})

describe('запросы', () => {
  it('без своего Origin и не в JSON изменения не проходят', async () => {
    const p = await w.player()
    const send = (headers: Record<string, string>) =>
      fetch(`${w.base()}/api/rooms`, {
        method: 'POST',
        headers: { cookie: p.cookie, ...headers },
        body: JSON.stringify({ game: 'domino', stake: 50 }),
      }).then((r) => r.status)
    expect(await send({ 'content-type': 'application/json' })).toBe(403)
    expect(await send({ origin: 'null', 'content-type': 'application/json' })).toBe(403)
    expect(await send({ origin: 'http://domino.test', 'content-type': 'text/plain' })).toBe(415)
    expect(await send({ origin: 'http://domino.test', 'content-type': 'application/json' })).toBe(200)
  })

  it('ответы несут защитные заголовки и не разрешают CORS', async () => {
    const res = await fetch(`${w.base()}/health`, { headers: { origin: 'http://evil.test' } })
    const csp = res.headers.get('content-security-policy')
    for (const part of [
      "script-src 'self'",
      "object-src 'none'",
      "base-uri 'none'",
      "frame-ancestors 'none'",
    ]) {
      expect(csp).toContain(part)
    }
    expect(res.headers.get('x-content-type-options')).toBe('nosniff')
    expect(res.headers.get('referrer-policy')).toBe('same-origin')
    expect(res.headers.get('access-control-allow-origin')).toBeNull()
  })
})

describe('сокет', () => {
  it('подключается только своя страница с живой сессией', async () => {
    const p = await w.player()
    expect(await dial({ cookie: p.cookie, origin: 'http://evil.test' })).not.toBeNull()
    expect(await dial({ cookie: p.cookie })).not.toBeNull()
    expect(await dial({ origin: 'http://domino.test' })).toBe('UNAUTHORIZED')
    expect(await dial({ cookie: p.cookie, origin: 'http://domino.test' })).toBeNull()
  })

  it('поток команд и лишние поля отклоняются', async () => {
    const p = await w.player()
    // biome-ignore lint/suspicious/noExplicitAny: нарочно неверные данные
    expect(await p.emit('queue:leave', { userId: 'другой' } as any)).toMatchObject({
      code: 'VALIDATION_FAILED',
    })
    const replies = await Promise.all(Array.from({ length: 25 }, () => p.emit('queue:leave', {})))
    expect(replies.filter((r) => !r.ok && r.code === 'RATE_LIMITED').length).toBeGreaterThanOrEqual(5)
  })
})

describe('партия и комната', () => {
  it('посторонний не видит партию и не может в ней действовать', async () => {
    const [a, b, stranger] = [await w.player(), await w.player(), await w.player()]
    const { body: room } = await a.http('POST', '/api/rooms', { game: 'domino', stake: 50 })
    const { body } = await b.http('POST', `/api/rooms/${room.code}/join`, {})
    const { matchId } = body
    const missing = { ok: false, code: 'MATCH_NOT_FOUND' }
    expect(await stranger.emit('match:resign', { matchId })).toEqual(missing)
    expect(await stranger.emit('match:play', { matchId, version: 1, tile: '6-6', end: 'left' })).toEqual(
      missing,
    )
    expect(await stranger.emit('chat:send', { matchId, text: 'привет' })).toEqual(missing)
    expect((await stranger.emit('rematch:offer', { matchId })).ok).toBe(false)
    // Идущую партию не отдаём и участнику: в ней секрет раздачи.
    expect((await a.http('GET', `/api/matches/${matchId}`)).body.code).toBe('MATCH_NOT_FOUND')
    expect((await stranger.http('POST', `/api/rooms/${room.code}/join`, {})).body.code).toBe('ROOM_NOT_FOUND')
    expect((stranger.seen['match:found'] ?? []).length).toBe(0)
  })

  it('чужую комнату не закрыть, код не подобрать', async () => {
    const [host, other] = [await w.player(), await w.player()]
    const { body: room } = await host.http('POST', '/api/rooms', { game: 'domino', stake: 50 })
    expect((await other.http('DELETE', `/api/rooms/${room.code}`)).body.code).toBe('ROOM_NOT_FOUND')
    expect((await host.http('GET', `/api/rooms/${room.code}`)).status).toBe(200)
    const codes: number[] = []
    for (let i = 0; i < 10; i++) codes.push((await other.http('GET', '/api/rooms/AAAAAA')).status)
    expect(codes).toEqual([...Array(9).fill(404), 429])
  })
})

describe('данные', () => {
  it('управляющие символы отклоняются без внутренней ошибки', async () => {
    const [a, b] = [await w.player(), await w.player()]
    const verify = { email: 'a\u0000@domino.test', otp: '123456' }
    expect((await a.http('POST', '/api/auth/email-otp/verify-email', verify)).status).toBe(400)
    const reset = { token: 'x\u0000y', newPassword: 'new-password' }
    expect((await a.http('POST', '/api/auth/reset-password', reset)).status).toBe(400)
    const { code } = (await a.http('POST', '/api/rooms', { game: 'domino', stake: 50 })).body
    const { matchId } = (await b.http('POST', `/api/rooms/${code}/join`, {})).body
    expect(await a.emit('chat:send', { matchId, text: 'при\u0000вет' })).toEqual({
      ok: false,
      code: 'VALIDATION_FAILED',
    })
  })

  it('нельзя назваться ботом, поддержкой или удалённым игроком', async () => {
    const p = await w.player()
    const taken = [
      'Бот',
      'бОт',
      'Б_о_т',
      'Bот',
      'Боt',
      'бoт',
      '6от',
      'Bot',
      'Удалённый_игрок',
      'удаленныйигрок',
    ]
    for (const nickname of [
      ...taken,
      'Админ',
      'Admin',
      'Aдмин',
      'Поддержка',
      'Дубль',
      'Администратор',
      'Mодератор',
      'Moderator',
      'Дy6ль',
    ]) {
      const res = await p.http('PATCH', '/api/me/profile', { nickname, avatarId: 0 })
      expect([nickname, res.body.code]).toEqual([nickname, 'NICKNAME_TAKEN'])
    }
    expect((await p.http('GET', `/api/nicknames/check?value=${encodeURIComponent('Бот')}`)).body).toEqual({
      available: false,
    })
    for (const nickname of ['Ботаник', 'Роберт', 'Bobby']) {
      expect((await p.http('PATCH', '/api/me/profile', { nickname, avatarId: 0 })).status).toBe(200)
    }
  })

  it('сервер не может изменить или стереть журнал кошелька', async () => {
    const { rows } = await w.pool.query(
      `select has_table_privilege('domino_test_app', 'wallet_entries', 'UPDATE') u,
              has_table_privilege('domino_test_app', 'wallet_entries', 'DELETE') d,
              has_table_privilege('domino_test_app', 'wallet_entries', 'INSERT') i`,
    )
    expect(rows[0]).toEqual({ u: false, d: false, i: true })
  })

  it('ключ пополнения нельзя использовать с другой суммой', async () => {
    const p = await w.player()
    const clientKey = crypto.randomUUID()
    expect((await p.http('POST', '/api/topups', { amount: 100, clientKey })).status).toBe(200)
    expect((await p.http('POST', '/api/topups', { amount: 5000, clientKey })).status).toBe(422)
  })

  it('небезопасные настройки не дают серверу запуститься в production', () => {
    const good = {
      NODE_ENV: 'production',
      DATABASE_URL: 'postgres://app@db/domino',
      MIGRATION_DATABASE_URL: 'postgres://owner@db/domino',
      BETTER_AUTH_SECRET: 'x'.repeat(44),
      APP_URL: 'https://domino.test',
      SMTP_URL: 'smtp://mail',
      MAIL_FROM: 'a@domino.test',
    }
    expect(loadConfig(good).APP_URL).toBe('https://domino.test')
    for (const bad of [
      { ALLOW_SIMULATED_FAILURES: 'true' },
      { APP_URL: 'http://domino.test' },
      { BETTER_AUTH_SECRET: 'dev-only-secret-change-me-in-production-000' },
      { MIGRATION_DATABASE_URL: good.DATABASE_URL },
    ]) {
      expect(() => loadConfig({ ...good, ...bad })).toThrow()
    }
  })

  it('в журнал не попадают параметры запросов к базе', () => {
    const cause = Object.assign(new Error('нет связи'), { code: '08006' })
    const error = Object.assign(new Error('Failed query: … params: секрет', { cause }), {
      params: ['секрет'],
    })
    expect(JSON.stringify(safeError(error))).not.toContain('секрет')
    expect(safeError(error)).toMatchObject({ code: '08006', message: 'нет связи' })
  })
})
