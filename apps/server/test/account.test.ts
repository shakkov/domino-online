import { describe, expect, it } from 'vitest'
import { startWorld } from './harness.ts'

const w = await startWorld()

type P = ReturnType<typeof w.newPlayer>
const recover = (p: P, nickname: string, code: string, newPassword = 'nine-green-boats') =>
  p.http('POST', '/api/auth/recover', { nickname, code, newPassword })
const socketClosed = (p: P) => new Promise((r) => p.socket?.once('disconnect', r))

describe('вход', () => {
  it('регистрация по нику: вход, подарок и код восстановления', async () => {
    const p = w.newPlayer()
    const { status, body } = await p.signUp()
    expect(status).toBe(200)
    expect(Object.keys(body)).toEqual(['recoveryCode'])
    expect(body.recoveryCode).toMatch(/^([34679AC-HJKMNP-Y]{4}-){3}[34679AC-HJKMNP-Y]{4}$/)
    const me = (await p.http('GET', '/api/me')).body
    const fresh = { rating: 1500, games: 0 }
    expect(me).toMatchObject({
      nickname: p.nickname,
      balance: 1000,
      topupRemaining: 10000,
      recovery: 'unconfirmed',
      ratings: { domino: fresh, nardy: fresh },
    })
    expect(JSON.stringify(me)).not.toMatch(/invalid|email/)
    await p.http('POST', '/api/me/recovery/confirm', {})
    expect((await p.http('GET', '/api/me')).body.recovery).toBe('saved')
    const { rows } = await w.pool.query('select code_hash from recovery_codes where user_id = $1', [me.id])
    expect(rows[0].code_hash).not.toContain(body.recoveryCode.replaceAll('-', ''))
    // Регистр ника при входе не важен.
    const other = w.newPlayer()
    expect((await other.signIn(undefined, p.nickname.toUpperCase())).status).toBe(200)
  })

  it('один ник двоим не достаётся, лишний аккаунт не остаётся', async () => {
    const pair = [w.newPlayer('Один_ник'), w.newPlayer('ОДИН_ник')]
    const res = await Promise.all(pair.map((p) => p.signUp()))
    expect(res.map((r) => r.status).sort()).toEqual([200, 409])
    const loser = pair[res.findIndex((r) => r.status === 409)]
    expect(loser?.cookie).toBe('')
    const { rows } = await w.pool.query(
      'select count(*)::int n from "user" u left join profiles p on p.user_id = u.id where p.user_id is null',
    )
    expect(rows[0].n).toBe(0)
  })

  it('слабый пароль и служебный ник не проходят', async () => {
    const code = async (p: P, password?: string) => (await p.signUp(password)).body.code
    const p = w.newPlayer('Ladoga_7')
    for (const bad of [
      '12345678',
      '87654321',
      'aaaaaaaa',
      'password1',
      'Qwerty123',
      'пароль2026',
      'xladoga_7x',
    ]) {
      expect([bad, await code(p, bad)]).toEqual([bad, 'PASSWORD_TOO_WEAK'])
    }
    expect(await code(p, 'short')).toBe('PASSWORD_TOO_SHORT')
    expect(await code(p, 'x'.repeat(129))).toBe('PASSWORD_TOO_LONG')
    expect(await code(w.newPlayer('Админ'))).toBe('NICKNAME_TAKEN')
    expect(await code(p)).toBeUndefined()
  })

  it('старый аккаунт входит и по нику, и по почте, адрес наружу не отдаём', async () => {
    const p = await w.player()
    await w.pool.query(`update "user" set email = 'old@domino.test', email_verified = true where id = $1`, [
      p.me.id,
    ])
    await w.pool.query('delete from recovery_codes where user_id = $1', [p.me.id])
    for (const login of [p.nickname, 'Old@domino.test']) {
      expect((await w.newPlayer().signIn(undefined, login)).status).toBe(200)
    }
    const me = await p.http('GET', '/api/me')
    expect(me.body.recovery).toBe('none')
    expect(JSON.stringify(me.body)).not.toContain('old@')
    const { body } = await p.http('POST', '/api/me/recovery', { password: 'dominodomino' })
    expect((await recover(w.newPlayer(), p.nickname, body.recoveryCode)).status).toBe(200)
  })

  it('код меняет пароль один раз, завершает входы и рвёт сокеты', async () => {
    const p = await w.player()
    const closed = socketClosed(p)
    const old = p.recoveryCode
    const typed = old.toLowerCase().replaceAll('-', ' ')
    const all = await Promise.all([1, 2, 3].map(() => recover(w.newPlayer(), p.nickname, typed)))
    expect(all.map((r) => r.status).sort()).toEqual([200, 400, 400])
    await closed
    expect((await p.http('GET', '/api/me')).status).toBe(401)
    expect((await recover(w.newPlayer(), p.nickname, old)).body.code).toBe('RECOVERY_FAILED')
    expect((await w.newPlayer().signIn(undefined, p.nickname)).status).toBe(401)
    expect((await w.newPlayer().signIn('nine-green-boats', p.nickname)).status).toBe(200)
    const next = all.find((r) => r.status === 200)?.body.recoveryCode
    expect((await recover(w.newPlayer(), p.nickname, next)).status).toBe(200)
    expect((await recover(w.newPlayer(), 'никого_нет', next)).body.code).toBe('RECOVERY_FAILED')
  })

  it('смена пароля оставляет этот вход и завершает остальные', async () => {
    const p = await w.player()
    const other = w.newPlayer()
    await other.signIn(undefined, p.nickname)
    await other.connect()
    const closed = socketClosed(other)
    const change = (current: string) =>
      p.http('POST', '/api/me/password', { current, next: 'nine-green-boats' })
    expect((await change('wrong-password')).body.fields).toHaveProperty('password')
    expect((await change('dominodomino')).status).toBe(200)
    await closed
    expect((await other.http('GET', '/api/me')).status).toBe(401)
    expect((await p.http('GET', '/api/me')).status).toBe(200)
    expect(p.socket?.connected).toBe(true)
  })

  it('выход закрывает сокет', async () => {
    const p = await w.player()
    const closed = socketClosed(p)
    expect((await p.http('POST', '/api/auth/sign-out', {})).status).toBe(200)
    await closed
    expect((await p.http('GET', '/api/me')).status).toBe(401)
  })

  it('вход ограничен десятью попытками в минуту, регистрация пятью в час', async () => {
    const p = w.newPlayer()
    const codes = []
    for (let i = 0; i < 11; i++) codes.push((await p.signIn('wrong-password')).status)
    expect(codes).toEqual([...Array(10).fill(401), 429])
    const made = []
    for (let i = 0; i < 6; i++) {
      const body = { nickname: `flood_${i}`, password: 'dominodomino!', adult: true }
      made.push((await p.http('POST', '/api/auth/sign-up', body)).status)
    }
    expect(made).toEqual([...Array(5).fill(200), 429])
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

  it('удаление аккаунта требует пароль и освобождает ник', async () => {
    const p = await w.player()
    expect((await p.http('DELETE', '/api/me', { password: 'wrong' })).body.code).toBe('VALIDATION_FAILED')
    expect((await p.http('DELETE', '/api/me', { password: 'dominodomino' })).status).toBe(200)
    expect((await p.http('GET', '/api/me')).status).toBe(401)
    const { rows } = await w.pool.query('select 1 from recovery_codes where user_id = $1', [p.me.id])
    expect(rows).toEqual([])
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
