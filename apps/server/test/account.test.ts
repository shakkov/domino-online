import { describe, expect, it } from 'vitest'
import { startWorld } from './harness.ts'

const w = await startWorld()

describe('вход', () => {
  it('регистрация, код, подарок и профиль', async () => {
    const p = w.newPlayer()
    expect((await p.signUp()).status).toBe(200)
    expect(p.cookie).not.toContain('session')
    expect((await p.http('GET', '/api/me')).status).toBe(401)
    const signIn = await p.http('POST', '/api/auth/sign-in/email', {
      email: p.email,
      password: 'dominodomino',
    })
    expect(signIn).toMatchObject({ status: 403, body: { code: 'EMAIL_NOT_VERIFIED' } })
    const wrong = await p.http('POST', '/api/auth/email-otp/verify-email', { email: p.email, otp: '000000' })
    expect(wrong.status).toBe(400)
    const ok = await p.http('POST', '/api/auth/email-otp/verify-email', { email: p.email, otp: p.code() })
    expect(ok.status).toBe(200)
    const me = await p.http('GET', '/api/me')
    expect(me.body).toMatchObject({ nickname: null, balance: 1000, topupRemaining: 10000 })
    const fresh = { rating: 1500, games: 0 }
    expect(me.body.ratings).toEqual({ domino: fresh, nardy: fresh })
    const again = await w.newPlayer().http('POST', '/api/auth/sign-up/email', {
      name: 'x',
      email: p.email,
      password: 'dominodomino',
    })
    // Ответ тот же, что для свободной почты, а письмо получил владелец.
    expect(again).toMatchObject({ status: 200, body: { ok: true } })
    expect(w.mails.findLast((m) => m.to === p.email)?.subject).toContain('уже есть аккаунт')
  })

  it('после трёх неверных кодов старый код не работает', async () => {
    const p = w.newPlayer()
    await p.signUp()
    const send = (otp: string) => p.http('POST', '/api/auth/email-otp/verify-email', { email: p.email, otp })
    for (let i = 0; i < 3; i++) await send('000000')
    expect((await send(p.code())).status).toBeGreaterThanOrEqual(400)
  })

  it('неподтверждённая регистрация начинается заново с новым паролем', async () => {
    const p = w.newPlayer()
    await p.signUp('first-password')
    await p.signUp('second-password')
    await p.http('POST', '/api/auth/email-otp/verify-email', { email: p.email, otp: p.code() })
    const enter = (password: string) =>
      p.http('POST', '/api/auth/sign-in/email', { email: p.email, password })
    expect((await enter('first-password')).status).toBe(401)
    expect((await enter('second-password')).status).toBe(200)
  })

  it('сброс пароля завершает старые сессии и рвёт сокет', async () => {
    const p = await w.player()
    const closed = new Promise((r) => p.socket?.once('disconnect', r))
    const other = w.newPlayer()
    await other.http('POST', '/api/auth/request-password-reset', { email: p.email })
    const token = w.mails.findLast((m) => m.to === p.email)?.text.match(/reset#(\S+)/)?.[1]
    const res = await other.http('POST', '/api/auth/reset-password', { newPassword: 'new-password-1', token })
    expect(res.status).toBe(200)
    await closed
    expect((await p.http('GET', '/api/me')).status).toBe(401)
  })

  it('выход закрывает сокет, вход по коду закрыт', async () => {
    const p = await w.player()
    const closed = new Promise((r) => p.socket?.once('disconnect', r))
    expect((await p.http('POST', '/api/auth/sign-out', {})).status).toBe(200)
    await closed
    expect((await p.http('POST', '/api/auth/sign-in/email-otp', { email: p.email, otp: '1' })).status).toBe(
      404,
    )
  })

  it('вход ограничен десятью попытками в минуту', async () => {
    const p = w.newPlayer()
    const codes = []
    for (let i = 0; i < 11; i++) {
      codes.push(
        (await p.http('POST', '/api/auth/sign-in/email', { email: p.email, password: 'wrong-password' }))
          .status,
      )
    }
    expect(codes.slice(0, 10).every((c) => c === 401)).toBe(true)
    expect(codes[10]).toBe(429)
  })

  it('чужой сайт не может изменить данные', async () => {
    const p = await w.player()
    const res = await fetch(`${w.base()}/api/topups`, {
      method: 'POST',
      headers: { origin: 'http://evil.test', cookie: p.cookie, 'content-type': 'application/json' },
      body: JSON.stringify({ amount: 100, clientKey: crypto.randomUUID() }),
    })
    expect(res.status).toBe(403)
  })
})

describe('профиль', () => {
  it('ник уникален без учёта регистра и проверяется заранее', async () => {
    const [a, b] = [await w.player(), await w.player()]
    const taken = a.nickname.toUpperCase()
    expect((await b.http('GET', `/api/nicknames/check?value=${taken}`)).body).toEqual({ available: false })
    expect((await a.http('GET', `/api/nicknames/check?value=${taken}`)).body).toEqual({ available: true })
    expect((await b.http('PATCH', '/api/me/profile', { nickname: taken, avatarId: 0 })).body.code).toBe(
      'NICKNAME_TAKEN',
    )
    expect((await b.http('PATCH', '/api/me/profile', { nickname: 'а б', avatarId: 9 })).body).toMatchObject({
      code: 'VALIDATION_FAILED',
      fields: { nickname: expect.any(String), avatarId: expect.any(String) },
    })
    expect(
      (await b.http('PATCH', '/api/me/profile', { nickname: 'Лейла_К', avatarId: 5 })).body.nickname,
    ).toBe('Лейла_К')
  })

  it('удаление аккаунта требует пароль и освобождает почту и ник', async () => {
    const p = await w.player()
    expect((await p.http('DELETE', '/api/me', { password: 'wrong' })).body.code).toBe('VALIDATION_FAILED')
    expect((await p.http('DELETE', '/api/me', { password: 'dominodomino' })).status).toBe(200)
    expect((await p.http('GET', '/api/me')).status).toBe(401)
    const { rows } = await w.pool.query('select email from "user" where id = $1', [p.me.id])
    expect(rows[0].email).not.toContain(p.email)
    p.cookie = ''
    await p.register()
    expect(p.me.balance).toBe(1000)
  })
})

describe('кошелёк', () => {
  const topup = (p: Awaited<ReturnType<typeof w.player>>, amount: number, extra = {}) =>
    p.http('POST', '/api/topups', { amount, clientKey: crypto.randomUUID(), ...extra })

  it('повтор с тем же ключом не начисляет дважды', async () => {
    const p = await w.player()
    const clientKey = crypto.randomUUID()
    const all = await Promise.all([1, 2, 3].map(() => topup(p, 500, { clientKey })))
    expect(all.every((r) => r.status === 200)).toBe(true)
    expect(await w.balance(p)).toBe(1500)
  })

  it('одновременные пополнения вместе не превышают дневной лимит', async () => {
    const p = await w.player()
    const all = await Promise.all([1, 2, 3, 4].map(() => topup(p, 4000)))
    expect(all.filter((r) => r.status === 200)).toHaveLength(2)
    expect(all.filter((r) => r.body.code === 'TOPUP_LIMIT_EXCEEDED')).toHaveLength(2)
    expect((await p.http('GET', '/api/me')).body).toMatchObject({ balance: 9000, topupRemaining: 2000 })
  })

  it('сбой не меняет баланс, повтор с тем же ключом проходит', async () => {
    const p = await w.player()
    const clientKey = crypto.randomUUID()
    expect((await topup(p, 700, { clientKey, simulate: 'fail' })).body.code).toBe('TOPUP_FAILED')
    expect((await p.http('GET', '/api/me')).body).toMatchObject({ balance: 1000, topupRemaining: 10000 })
    expect((await topup(p, 700, { clientKey })).body).toMatchObject({ balance: 1700, topupRemaining: 9300 })
    for (const bad of [99, 10_001, 150.5]) expect((await topup(p, bad)).body.code).toBe('VALIDATION_FAILED')
  })

  it('история отдаётся страницами и фильтруется', async () => {
    const p = await w.player()
    await w.pool.query(
      `insert into wallet_entries (id, user_id, kind, amount, balance_after, idempotency_key)
       select uuidv7(), $1::uuid, 'topup', 0, 1000, 'fill:' || $1::text || g from generate_series(1, 24) g`,
      [p.me.id],
    )
    const first = (await p.http('GET', '/api/wallet/entries')).body
    expect(first.items).toHaveLength(20)
    const second = (await p.http('GET', `/api/wallet/entries?cursor=${first.nextCursor}`)).body
    expect(second.items).toHaveLength(5)
    expect(second.nextCursor).toBeNull()
    expect(second.items.at(-1)).toMatchObject({ kind: 'signup_bonus', amount: 1000 })
    expect((await p.http('GET', '/api/wallet/entries?kind=match')).body.items).toEqual([])
  })
})
