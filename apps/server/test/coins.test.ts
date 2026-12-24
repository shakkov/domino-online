import { createHmac, randomUUID } from 'node:crypto'
import type { CoinsInfo, Me, WalletEntry } from '@domino/contracts'
import { uuidv7 } from 'uuidv7'
import { describe, expect, it, vi } from 'vitest'
import { loadConfig } from '../src/config.ts'
import { TestBilling } from '../src/modules/billing/test.ts'
import { startWorld, type World } from './harness.ts'

const SECRET = 'test-billing-secret'
const w: World = await startWorld(undefined, {
  COINS_PROVIDER: 'test',
  COINS_SALE_ENABLED: 'true',
  BILLING_TEST_SECRET: SECRET,
})
type P = Awaited<ReturnType<World['player']>>
const DAY = 24 * 60 * 60_000
const PASSWORD = { password: 'kettle-on-tuesday' }
const COINS = 8_000
const PRICE = 1_99

const query = async (text: string, values: unknown[] = []) => (await w.pool.query(text, values)).rows
const info = async (p: P) => (await p.http('GET', '/api/coins')).body as CoinsInfo
const balance = async (p: P) => ((await p.http('GET', '/api/me')).body as Me).balance
const buy = (p: P, packId = 'coins_8k') => p.http('POST', '/api/billing/checkout', { kind: 'coins', packId })
const checkout = async (p: P, packId?: string) =>
  ((await buy(p, packId)).body.url as string).split('/').at(-1) as string
const purchases = (id: string) => query('select * from coin_purchases where checkout_id = $1', [id])
/** Сумма журнала всегда равна балансу. */
const ledger = async (p: P) =>
  Number((await query('select sum(amount) from wallet_entries where user_id = $1', [p.me.id]))[0]?.sum)

const eventFor = (checkoutId: string, type = 'paid', more: Record<string, unknown> = {}) => ({
  kind: 'coins',
  id: randomUUID(),
  type,
  at: new Date(),
  checkoutId,
  transactionId: `txn_${checkoutId}`,
  packId: 'coins_8k',
  amount: PRICE,
  currency: 'USD',
  ...(type === 'paid' ? {} : { adjustmentId: randomUUID() }),
  ...more,
})
async function send(event: unknown) {
  const body = JSON.stringify(event)
  const time = Date.now()
  const signature = createHmac('sha256', SECRET).update(`${time}.${body}`).digest('hex')
  const res = await fetch(`${w.base()}/api/billing/webhook/test`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-billing-signature': `t=${time},v1=${signature}` },
    body,
  })
  return res.status
}
async function buyer() {
  const p = await w.player()
  const start = await balance(p)
  const id = await checkout(p)
  expect(await send(eventFor(id))).toBe(200)
  return { p, id, start }
}
const history = async (p: P) => (await p.http('GET', '/api/wallet/entries?kind=purchase')).body.items
const ask = async (p: P) => {
  const [purchase] = (await info(p)).purchases
  return p.http('POST', `/api/coins/purchases/${purchase?.id}/refund`)
}
/** Тратит монеты, не трогая правила магазина: журнал и баланс остаются в согласии. */
async function spend(p: P, amount: number) {
  await query(
    `with b as (update wallets set balance = balance - $2 where user_id = $1 returning balance)
     insert into wallet_entries (id, user_id, kind, amount, balance_after, idempotency_key)
     select $4, $1, 'stake_hold', -$2::int, balance, $3 from b`,
    // Номер по часам сервера, а не базы: порядок журнала держится на номерах.
    [p.me.id, amount, randomUUID(), uuidv7()],
  )
}

describe('покупка монет', () => {
  it('монеты даёт только уведомление, и только один раз', async () => {
    const p = await w.player()
    const start = await balance(p)
    expect(await info(p)).toMatchObject({ available: true, debt: 0, monthSpent: 0, purchases: [] })
    const id = await checkout(p)
    expect(await balance(p)).toBe(start)
    const event = eventFor(id)
    // Одно и то же событие и ещё несколько о той же оплате, все сразу.
    const all = [...Array(10).fill(event), ...Array.from({ length: 5 }, () => eventFor(id))]
    expect(new Set(await Promise.all(all.map(send)))).toEqual(new Set([200]))
    expect(await balance(p)).toBe(start + COINS)
    expect(await ledger(p)).toBe(start + COINS)
    expect(await p.wait('coins:credited')).toEqual({ packId: 'coins_8k', coins: COINS })
    expect(p.seen['coins:credited']).toHaveLength(1)
    const { monthSpent, purchases: list } = await info(p)
    expect(monthSpent).toBe(PRICE)
    expect(list).toMatchObject([{ status: 'paid', coins: COINS, amount: PRICE }])
    const payment = { amount: PRICE, currency: 'USD', purchaseId: list[0]?.id, refund: null }
    expect(await history(p)).toMatchObject([{ kind: 'coin_purchase', amount: COINS, payment }])
  })

  it('другой набор, цена, валюта, заказ или номер оплаты не начисляют ничего', async () => {
    const p = await w.player()
    const start = await balance(p)
    for (const wrong of [{ packId: 'coins_290k' }, { amount: 1 }, { currency: 'EUR' }]) {
      expect(await send(eventFor(await checkout(p), 'paid', wrong))).toBe(200)
    }
    expect(await send(eventFor(randomUUID()))).toBe(404)
    // Чужая оплата, приписанная к своему заказу.
    const other = await buyer()
    expect(await send(eventFor(await checkout(p), 'paid', { transactionId: `txn_${other.id}` }))).toBe(200)
    expect(await balance(p)).toBe(start)
    expect((await purchases(other.id))[0]?.status).toBe('paid')
    expect(await balance(other.p)).toBe(other.start + COINS)
    expect((await buy(p, 'coins_1m')).status).toBe(404)
    expect(
      (await p.http('POST', '/api/billing/checkout', { kind: 'coins', packId: 'coins_8k', coins: 9 })).status,
    ).toBe(422)
  })

  it('оплату с чужой суммой просим вернуть, монет она не даёт и после отказа', async () => {
    const p = await w.player()
    const start = await balance(p)
    const id = await checkout(p)
    const wrong = eventFor(id, 'paid', { amount: 1 })
    const refund = vi.spyOn(TestBilling.prototype, 'refund')
    try {
      // Сервис не ответил: уведомление не принято и придёт ещё раз.
      refund.mockRejectedValue(new Error('нет связи'))
      expect(await send(wrong)).toBe(502)
      expect((await info(p)).purchases).toMatchObject([{ coins: 0, amount: 1, status: 'refunding' }])
      const row = { kind: 'coin_purchase', amount: 0, payment: { amount: 1, refund: 'waiting' } }
      expect(await history(p)).toMatchObject([row])
      refund.mockResolvedValue(true)
      expect(await send(wrong)).toBe(200)
      await send(eventFor(id, 'refund_rejected'))
      expect((await info(p)).purchases).toMatchObject([{ coins: 0, status: 'paid', refundable: false }])
      expect((await ask(p)).body.code).toBe('REFUND_UNAVAILABLE')
      // Деньги игроку всё равно должны.
      expect(await history(p)).toMatchObject([row])
    } finally {
      refund.mockRestore()
    }
    expect(await balance(p)).toBe(start)
    expect((await info(p)).monthSpent).toBe(0)
    const back = await checkout(p)
    expect(await send(eventFor(back, 'paid', { packId: 'coins_290k' }))).toBe(200)
    expect((await purchases(back))[0]?.status).toBe('refunded')
    expect(await history(p)).toMatchObject([{ amount: 0, payment: { refund: 'done' } }, { amount: 0 }])
    expect(await balance(p)).toBe(start)
    expect(await ledger(p)).toBe(start)
  })

  it('зависший сервис не занимает базу, две оплаты сразу не открываются', async () => {
    const players = await Promise.all(Array.from({ length: 25 }, () => w.player()))
    const create = vi.spyOn(TestBilling.prototype, 'createCheckout')
    try {
      create.mockImplementation(() => new Promise(() => {}))
      const asked = players.map((p) => buy(p))
      await vi.waitFor(() => expect(create).toHaveBeenCalledTimes(25), 3_000)
      const from = Date.now()
      expect((await (players[0] as P).http('GET', '/api/me')).status).toBe(200)
      expect(Date.now() - from).toBeLessThan(700)
      for (const { body } of await Promise.all(asked)) expect(body.code).toBe('BILLING_UNAVAILABLE')
    } finally {
      create.mockRestore()
    }
    const p = players[0] as P
    expect((await Promise.all([buy(p), buy(p), buy(p)])).map((r) => r.status)).toEqual([200, 200, 200])
    const open = 'select 1 from billing_checkouts where user_id = $1 and closed_at is null'
    expect(await query(open, [p.me.id])).toHaveLength(1)
  })

  it('предел за 30 дней', async () => {
    const p = await w.player()
    const old = await checkout(p, 'coins_290k')
    expect(await send(eventFor(old, 'paid', { packId: 'coins_290k', amount: 49_99 }))).toBe(200)
    const next = await checkout(p, 'coins_290k')
    expect(await send(eventFor(next, 'paid', { packId: 'coins_290k', amount: 49_99 }))).toBe(200)
    expect((await buy(p)).body.code).toBe('COINS_LIMIT')
    await query("update coin_purchases set paid_at = now() - interval '31 days' where checkout_id = $1", [
      old,
    ])
    expect((await buy(p)).status).toBe(200)
  })

  it('потерянное уведомление находит проверка', async () => {
    const find = vi.spyOn(TestBilling.prototype, 'findPayment')
    try {
      const p = await w.player()
      const start = await balance(p)
      const id = await checkout(p)
      find.mockImplementation(async (asked) =>
        asked === id ? (eventFor(id, 'paid', { id: `found_${id}` }) as never) : null,
      )
      await p.wait('coins:credited')
      await send(eventFor(id))
      expect(await balance(p)).toBe(start + COINS)
    } finally {
      find.mockRestore()
    }
  })

  it('старт с выключенным пополнением не трогает купленное', async () => {
    const { p, start } = await buyer()
    await p.http('POST', '/api/topups', { amount: 5_000, clientKey: randomUUID() })
    await spend(p, start + 4_000)
    const { Wallet } = await import('../src/modules/wallet/wallet.ts')
    const { openDb } = await import('../src/db/index.ts')
    const url = new URL(process.env.TEST_DATABASE_URL ?? 'postgres://domino:domino@127.0.0.1:5433/domino')
    url.pathname = (await query('select current_database() name'))[0]?.name
    const { db, pool } = openDb(url.href)
    await db.transaction((tx) => new Wallet(db).clearTopups(tx, p.me.id))
    await pool.end()
    expect(await balance(p)).toBe(COINS)
  })
})

describe('возврат денег', () => {
  it('забирает монеты один раз, а при нехватке остаётся долг', async () => {
    const { p, id, start } = await buyer()
    await spend(p, start + COINS - 300)
    const back = eventFor(id, 'refund')
    // Второе событие о том же возврате: сервис обновил его состояние.
    expect(await Promise.all([send(back), send(back), send({ ...back, id: randomUUID() })])).toEqual([
      200, 200, 200,
    ])
    expect(await balance(p)).toBe(0)
    expect(await ledger(p)).toBe(0)
    expect(await info(p)).toMatchObject({
      debt: COINS - 300,
      monthSpent: 0,
      purchases: [{ status: 'refunded' }],
    })
    expect((await buy(p)).body.code).toBe('COINS_DEBT')
    await query('update wallets set balance = 5000 where user_id = $1', [p.me.id])
    const { items } = (await p.http('GET', '/api/shop')).body
    const item = items.find(
      (i: { price: number | null; owned: boolean }) => i.price && i.price <= 5_000 && !i.owned,
    )
    const bought = await p.http('POST', `/api/shop/${item.kind}/${item.id}/purchase`, { price: item.price })
    expect(bought.body.code).toBe('COINS_DEBT')
    // Частью долг не гасится.
    expect((await p.http('POST', '/api/coins/debt/repay')).body.code).toBe('INSUFFICIENT_FUNDS')
    await query('update wallets set balance = 9000 where user_id = $1', [p.me.id])
    const repaid = await Promise.all([1, 2].map(() => p.http('POST', '/api/coins/debt/repay')))
    expect(repaid.map((r) => r.body)).toEqual(Array(2).fill({ balance: 9_000 - COINS + 300 }))
    expect((await info(p)).debt).toBe(0)
    expect((await buy(p)).status).toBe(200)
  })

  it('два частичных возврата, даже одновременно', async () => {
    const { p, id, start } = await buyer()
    const [a, b] = [eventFor(id, 'refund', { amount: 100 }), eventFor(id, 'refund', { amount: 99 })]
    await send(a)
    expect(await balance(p)).toBe(start + COINS - Math.round((COINS * 100) / PRICE))
    expect((await info(p)).purchases[0]?.status).toBe('partially_refunded')
    await Promise.all([send(b), send(b)])
    expect(await balance(p)).toBe(start)
    expect((await info(p)).purchases[0]?.status).toBe('refunded')
  })

  it('возврат раньше оплаты: поздняя оплата монет не даёт', async () => {
    const p = await w.player()
    const start = await balance(p)
    const id = await checkout(p)
    expect(await send(eventFor(id, 'refund'))).toBe(200)
    expect(await info(p)).toMatchObject({ purchases: [], debt: 0 })
    expect(await send(eventFor(id))).toBe(200)
    expect(await balance(p)).toBe(start)
    expect((await info(p)).purchases).toMatchObject([{ status: 'refunded' }])
    // Частичный возврат раньше оплаты: приходит остальное.
    const half = await checkout(p)
    await send(eventFor(half, 'refund', { amount: 100 }))
    await send(eventFor(half))
    expect(await balance(p)).toBe(start + COINS - Math.round((COINS * 100) / PRICE))
  })

  it('выигранный спор снимает долг и возвращает остаток, второй спор закрывает покупки', async () => {
    const { p, id, start } = await buyer()
    await spend(p, start + 6_000)
    const dispute = eventFor(id, 'chargeback')
    await send(dispute)
    expect(await balance(p)).toBe(0)
    expect(await info(p)).toMatchObject({ debt: 6_000, blocked: false, purchases: [{ status: 'disputed' }] })
    // Отмена спора под тем же номером.
    await send(eventFor(id, 'chargeback_reverse', { adjustmentId: dispute.adjustmentId }))
    expect(await balance(p)).toBe(2_000)
    expect(await ledger(p)).toBe(2_000)
    expect(await info(p)).toMatchObject({ debt: 0, purchases: [{ status: 'paid' }] })
    const second = await checkout(p)
    await send(eventFor(second))
    await send(eventFor(second, 'chargeback'))
    expect(await info(p)).toMatchObject({ blocked: true })
    expect((await buy(p)).body.code).toBe('COINS_UNAVAILABLE')
  })

  it('отмена спора раньше самого спора ничего не меняет', async () => {
    const { p, id, start } = await buyer()
    await send(eventFor(id, 'chargeback_reverse'))
    await send(eventFor(id, 'chargeback'))
    expect(await balance(p)).toBe(start + COINS)
  })
})

describe('возврат по просьбе', () => {
  it('нетронутый набор возвращается, повтор ничего не списывает', async () => {
    const { p, start } = await buyer()
    const [bought] = (await info(p)).purchases
    expect(bought).toMatchObject({ refundable: true })
    expect(Date.parse(bought?.refundUntil ?? '') - Date.parse(bought?.paidAt ?? '')).toBe(14 * DAY)
    const { body } = await ask(p)
    expect(body.purchases[0]).toMatchObject({ status: 'refunded', refundUntil: null, refundable: false })
    expect(await p.wait('coins:refund')).toEqual({ purchaseId: bought?.id, approved: true })
    expect(await history(p)).toMatchObject([
      { kind: 'coin_refund', amount: -COINS, payment: { amount: PRICE, refund: 'done' } },
      { kind: 'coin_purchase', payment: { refund: null } },
    ])
    expect(await balance(p)).toBe(start)
    expect((await ask(p)).body.code).toBe('REFUND_UNAVAILABLE')
    expect(await balance(p)).toBe(start)
    expect(await ledger(p)).toBe(start)
  })

  it('потраченный, старый и чужой набор не возвращаются', async () => {
    const spent = await buyer()
    await spend(spent.p, spent.start + 1)
    // Баланс снова больше набора, но опускался ниже.
    await spend(spent.p, -5_000)
    expect((await info(spent.p)).purchases).toMatchObject([
      { refundable: false, refundUntil: expect.any(String) },
    ])
    expect((await ask(spent.p)).body.code).toBe('REFUND_SPENT')
    const old = await buyer()
    await query('update coin_purchases set paid_at = $2 where checkout_id = $1', [
      old.id,
      new Date(Date.now() - 15 * DAY),
    ])
    expect((await info(old.p)).purchases).toMatchObject([{ refundable: false, refundUntil: null }])
    expect((await ask(old.p)).body.code).toBe('REFUND_LATE')
    const id = (await info(old.p)).purchases[0]?.id
    expect((await spent.p.http('POST', `/api/coins/purchases/${id}/refund`)).status).toBe(404)
  })

  it('отказ сервиса возвращает монеты, сбой повторяется сам', async () => {
    // Ответ привязан к оплате: ту же просьбу может повторить и фоновая проверка.
    const answers = new Map<string, () => Promise<boolean>>()
    const real = TestBilling.prototype.refund
    const refund = vi.spyOn(TestBilling.prototype, 'refund').mockImplementation(function (
      this: TestBilling,
      id: string,
    ) {
      return answers.get(id)?.() ?? real.call(this, id)
    })
    try {
      const refused = await buyer()
      answers.set(`txn_${refused.id}`, async () => false)
      expect((await ask(refused.p)).body.purchases[0].status).toBe('paid')
      expect(await balance(refused.p)).toBe(refused.start + COINS)
      // Просьба принята, а отказ пришёл уведомлением позже.
      const later = await buyer()
      answers.set(`txn_${later.id}`, async () => true)
      expect((await ask(later.p)).body.purchases[0].status).toBe('refunding')
      expect(await balance(later.p)).toBe(later.start)
      expect((await history(later.p))[0]).toMatchObject({ amount: -COINS, payment: { refund: 'waiting' } })
      expect(later.p.seen['coins:refund'] ?? []).toEqual([])
      await send(eventFor(later.id, 'refund_rejected'))
      expect(await balance(later.p)).toBe(later.start + COINS)
      expect(await later.p.wait('coins:refund')).toMatchObject({ approved: false })
      expect(await history(later.p)).toMatchObject([
        { amount: COINS, payment: { amount: PRICE, refund: 'refused' } },
        { amount: -COINS, payment: { amount: PRICE, refund: 'refused' } },
        { kind: 'coin_purchase' },
      ])
      // Вторая просьба: прежний отказ на неё не переносится.
      expect((await ask(later.p)).body.purchases[0].status).toBe('refunding')
      expect((await history(later.p)).map((e: WalletEntry) => e.payment?.refund)).toEqual([
        'waiting',
        'refused',
        'refused',
        null,
      ])
      const failed = await buyer()
      answers.set(`txn_${failed.id}`, async () => {
        throw new Error('нет связи')
      })
      expect((await ask(failed.p)).body.purchases[0].status).toBe('refunding')
      expect(await balance(failed.p)).toBe(failed.start)
      answers.delete(`txn_${failed.id}`)
      await vi.waitFor(async () => expect((await purchases(failed.id))[0]?.status).toBe('refunded'), 3_000)
      expect(await balance(failed.p)).toBe(failed.start)
    } finally {
      refund.mockRestore()
    }
  })

  it.each(['сразу', 'позже'])('отказ %s и снова просьба: монет не прибавляется', async (when) => {
    // Фоновая проверка может повторить ту же просьбу, но с тем же ключом.
    const keys = new Set<string>()
    const refund = vi.spyOn(TestBilling.prototype, 'refund')
    refund.mockImplementation(async (...args: string[]) => {
      keys.add(args[1] ?? '')
      return when === 'позже'
    })
    try {
      const { p, id, start } = await buyer()
      for (let i = 1; i <= 3; i++) {
        const { body } = await ask(p)
        expect(keys.size).toBe(i)
        if (when === 'позже') {
          expect(body.purchases[0].status).toBe('refunding')
          expect(await balance(p)).toBe(start)
          const no = eventFor(id, 'refund_rejected')
          // Об одном отказе сервис может сообщить дважды.
          await Promise.all([send(no), send({ ...no, id: randomUUID() })])
        }
        expect(await balance(p)).toBe(start + COINS)
        expect(await ledger(p)).toBe(start + COINS)
        expect(await purchases(id)).toMatchObject([
          { status: 'paid', coins_revoked: 0, refund_asked_at: null, refund_asks: i },
        ])
      }
      // Теперь сервис согласен: уходят и деньги, и монеты.
      refund.mockRestore()
      expect((await ask(p)).body.purchases[0].status).toBe('refunded')
      expect(await balance(p)).toBe(start)
      expect(await ledger(p)).toBe(start)
    } finally {
      refund.mockRestore()
    }
  })

  it('повтор прежнего отказа новую просьбу не отменяет, а потраченное после отказа не вернуть', async () => {
    const refund = vi.spyOn(TestBilling.prototype, 'refund').mockResolvedValue(true)
    try {
      const { p, id, start } = await buyer()
      await ask(p)
      const no = eventFor(id, 'refund_rejected')
      await send(no)
      await ask(p)
      expect(await send({ ...no, id: randomUUID() })).toBe(200)
      expect(await purchases(id)).toMatchObject([{ status: 'refunding', coins_revoked: COINS }])
      expect(await balance(p)).toBe(start)
      await send(eventFor(id, 'refund_rejected'))
      await spend(p, start + 1)
      expect((await ask(p)).body.code).toBe('REFUND_SPENT')
    } finally {
      refund.mockRestore()
    }
  })

  it('возврат и спор под одним номером не путаются', async () => {
    const { p, id, start } = await buyer()
    const half = eventFor(id, 'refund', { amount: 100 })
    await send(half)
    expect(await send(eventFor(id, 'chargeback', { amount: 99, adjustmentId: half.adjustmentId }))).toBe(200)
    expect(await balance(p)).toBe(start)
    expect(await ledger(p)).toBe(start)
  })
})

describe('удаление аккаунта', () => {
  it('покупка остаётся без игрока, а оплата после удаления возвращается', async () => {
    const { p, id } = await buyer()
    const late = await checkout(p)
    expect((await p.http('DELETE', '/api/me', PASSWORD)).status).toBe(200)
    expect(await purchases(id)).toMatchObject([
      { user_id: null, status: 'paid', transaction_id: `txn_${id}` },
    ])
    const refund = vi.spyOn(TestBilling.prototype, 'refund')
    try {
      // Сервис не ответил: уведомление не принято и придёт ещё раз.
      refund.mockRejectedValue(new Error('нет связи'))
      const paid = eventFor(late)
      expect(await send(paid)).toBe(502)
      refund.mockRestore()
      expect(await send(paid)).toBe(200)
    } finally {
      refund.mockRestore()
    }
    expect(await purchases(late)).toMatchObject([{ user_id: null, status: 'refunded', coins_revoked: COINS }])
    // Спор по старой покупке после удаления ничего не ломает.
    expect(await send(eventFor(id, 'chargeback'))).toBe(200)
    expect((await purchases(id))[0]?.status).toBe('disputed')
  })
})

describe('пока продажи закрыты', () => {
  it('наборы видны, купить нельзя', async () => {
    const closed = await startWorld()
    const p = await closed.player()
    const coins = (await p.http('GET', '/api/coins')).body as CoinsInfo
    expect(coins.available).toBe(false)
    expect(coins.packs).toHaveLength(5)
    expect((await buy(p)).body.code).toBe('COINS_UNAVAILABLE')
  })

  it('тестовая оплата монет на сайте требует разрешения', () => {
    const env = {
      NODE_ENV: 'production',
      DATABASE_URL: 'postgres://app:x@db/domino',
      MIGRATION_DATABASE_URL: 'postgres://owner:x@db/domino',
      BETTER_AUTH_SECRET: 'x'.repeat(40),
      APP_URL: 'https://domino.example',
      TRUSTED_PROXIES: '10.0.0.1',
      COINS_PROVIDER: 'test',
    }
    expect(() => loadConfig(env)).toThrow(/ALLOW_TEST_BILLING/)
  })
})
