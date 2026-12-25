import { createHmac, randomUUID } from 'node:crypto'
import type { ItemRef, Me, PlusInfo } from '@domino/contracts'
import { uuidv7 } from 'uuidv7'
import { describe, expect, it, vi } from 'vitest'
import { loadConfig } from '../src/config.ts'
import { TestBilling } from '../src/modules/billing/test.ts'
import { type PlayedMatch, summarize } from '../src/modules/plus/stats.ts'
import { startWorld, type World } from './harness.ts'

const SECRET = 'test-billing-secret'
const ADS = { ADS_ENABLED: 'true', ADS_PROVIDER: 'test', ADS_ORIGIN: 'http://ads.test' }
const w: World = await startWorld(undefined, {
  BILLING_PROVIDER: 'test',
  BILLING_TEST_SECRET: SECRET,
  ...ADS,
})
type P = Awaited<ReturnType<World['player']>>
const DAY = 24 * 60 * 60_000
const PASSWORD = { password: 'kettle-on-tuesday' }

const query = async (text: string, values: unknown[] = []) => (await w.pool.query(text, values)).rows
const get = async (p: P, path: string) => (await p.http('GET', path)).body
const plusOf = async (p: P) => ((await get(p, '/api/me')) as Me).plus
const info = async (p: P) => (await get(p, '/api/plus')) as PlusInfo
const code = async (p: P, method: string, path: string, body?: unknown) =>
  (await p.http(method, path, body)).body.code
const owned = async (p: P) =>
  (await query('select kind, item_id id, source from user_items where user_id = $1', [
    p.me.id,
  ])) as (ItemRef & {
    source: string
  })[]

type Event = {
  id: string
  type: string
  at: Date
  checkoutId: string
  subscriptionId: string
  periodEnd: Date
}
/** Уведомление, как его прислал бы сервис: без кук и без Origin. */
async function send(
  event: Partial<Event>,
  { time = Date.now(), secret = SECRET, provider = 'test', cut = '', raw = '' } = {},
) {
  const body = raw || JSON.stringify(event)
  const signature = createHmac('sha256', secret).update(`${time}.${body}`).digest('hex')
  const res = await fetch(`${w.base()}/api/billing/webhook/${provider}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-billing-signature': `t=${time},v1=${signature}` },
    body: body + cut,
  })
  return res.status
}
const checkout = async (p: P, plan = 'month') => {
  const { body } = await p.http('POST', '/api/billing/checkout', { plan })
  return (body.url as string).split('/').at(-1) as string
}
const eventFor = (checkoutId: string, more: Partial<Event> = {}): Event => ({
  id: randomUUID(),
  type: 'active',
  at: new Date(),
  checkoutId,
  subscriptionId: `sub_${checkoutId}`,
  periodEnd: new Date(Date.now() + 30 * DAY),
  ...more,
})
async function subscriber() {
  const p = await w.player()
  const id = await checkout(p)
  expect(await send(eventFor(id))).toBe(200)
  return { p, id }
}
const untilOf = async (p: P) => Date.parse((await plusOf(p)).until ?? '')

describe('оплата', () => {
  it('доступ даёт только уведомление сервиса', async () => {
    const p = await w.player()
    expect(await plusOf(p)).toMatchObject({ active: false, until: null, ended: false })
    expect((await info(p)).plans.map((x) => x.id)).toEqual(['year', 'month'])
    const id = await checkout(p, 'year')
    expect((await plusOf(p)).active).toBe(false)
    const end = new Date(Date.now() + 365 * DAY)
    expect(await send(eventFor(id, { periodEnd: end }))).toBe(200)
    await p.wait('plus:updated')
    expect((await plusOf(p)).active).toBe(true)
    expect(Math.abs((await untilOf(p)) - end.getTime())).toBeLessThan(DAY)
    expect((await info(p)).subscription).toEqual({
      plan: 'year',
      status: 'active',
      periodEnd: end.toISOString(),
    })
    expect(await code(p, 'POST', '/api/billing/checkout', { plan: 'month' })).toBe('ALREADY_SUBSCRIBED')
  })

  it('чужая подпись, старое и испорченное уведомление не проходят', async () => {
    const p = await w.player()
    const event = eventFor(await checkout(p))
    expect(await send(event, { secret: 'other-secret' })).toBe(403)
    expect(await send(event, { time: Date.now() - 10 * 60_000 })).toBe(403)
    expect(await send(event, { cut: ' ' })).toBe(403)
    expect(await send(event, { provider: 'paddle' })).toBe(404)
    expect(await send(eventFor(randomUUID()))).toBe(404)
    const bare = await fetch(`${w.base()}/api/billing/webhook/test`, { method: 'POST', body: '{}' })
    expect(bare.status).toBe(403)
    // Подпись верная, а содержимое нет.
    for (const raw of ['не json', '{}', JSON.stringify({ ...event, type: 'gift' })])
      expect(await send({}, { raw })).toBe(422)
    expect((await plusOf(p)).active).toBe(false)
    // Обычные адреса без своего Origin по-прежнему закрыты.
    const res = await fetch(`${w.base()}/api/billing/cancel`, {
      method: 'POST',
      headers: { cookie: p.cookie },
    })
    expect(res.status).toBe(403)
  })

  it('повтор ничего не меняет, а порядок решает время события', async () => {
    const { p, id } = await subscriber()
    const start = Date.now()
    const longer = eventFor(id, { at: new Date(start + 2_000), periodEnd: new Date(start + 60 * DAY) })
    expect(await send(longer)).toBe(200)
    const until = await untilOf(p)
    expect(until).toBeGreaterThan(start + 59 * DAY)
    // Опоздавшая отмена, случившаяся раньше продления.
    const late = { at: new Date(start + 1_000), periodEnd: new Date(start + DAY) }
    expect(await send(eventFor(id, { type: 'cancelled', ...late }))).toBe(200)
    expect(await untilOf(p)).toBe(until)
    // То же событие ещё раз, одновременно и с другим содержимым.
    const again = { ...longer, at: new Date(start + 9_000), type: 'refunded' }
    expect(await Promise.all([send(again), send(again)])).toEqual([200, 200])
    expect(await untilOf(p)).toBe(until)
    const seen = await query('select 1 from billing_events where event_id = $1', [longer.id])
    expect(seen).toHaveLength(1)
  })

  it('отмена до конца срока, сбой оплаты плюс три дня, возврат сразу', async () => {
    const { p, id } = await subscriber()
    const end = new Date(Date.now() + 10 * DAY)
    await send(eventFor(id, { periodEnd: end }))
    const { body } = await p.http('POST', '/api/billing/cancel')
    expect(body.subscription).toMatchObject({ status: 'cancelled', periodEnd: end.toISOString() })
    expect(await untilOf(p)).toBe(end.getTime())

    const failed = new Date()
    await send(eventFor(id, { type: 'past_due', at: new Date(Date.now() + 1_000), periodEnd: failed }))
    expect((await info(p)).subscription?.status).toBe('past_due')
    expect(await untilOf(p)).toBe(failed.getTime() + 3 * DAY)

    await send(eventFor(id, { at: new Date(Date.now() + 2_000), periodEnd: end }))
    expect((await info(p)).subscription?.status).toBe('active')
    // Время возврата у сервиса уже прошло.
    await query('update subscriptions set last_event_at = $2 where user_id = $1', [
      p.me.id,
      new Date(Date.now() - DAY),
    ])
    await send(eventFor(id, { type: 'refunded', at: new Date(Date.now() - 1_000), periodEnd: end }))
    expect(await plusOf(p)).toMatchObject({ active: false, ended: true })
    expect((await info(p)).subscription).toBeNull()
    // Окно о конце показываем один раз.
    await p.http('POST', '/api/plus/seen', { what: 'end' })
    expect((await plusOf(p)).ended).toBe(false)
    expect(await checkout(p)).toBeTruthy()
  })

  it('возврат окончательный, пока не придёт новая оплата', async () => {
    const p = await w.player()
    const id = await checkout(p)
    const from = Date.now()
    const end = new Date(from + 20 * DAY)
    const at = (ms: number) => new Date(from + ms)
    await send(eventFor(id, { at: at(-900), periodEnd: end }))
    // Отмена случилась позже возврата, а дошла раньше.
    await send(eventFor(id, { type: 'cancelled', at: at(-300), periodEnd: end }))
    expect(await send(eventFor(id, { type: 'refunded', at: at(-600), periodEnd: end }))).toBe(200)
    expect((await plusOf(p)).active).toBe(false)
    for (const type of ['cancelled', 'past_due', 'active']) {
      expect(await send(eventFor(id, { type, at: at(5_000), periodEnd: end }))).toBe(200)
      expect((await plusOf(p)).active).toBe(false)
    }
    const next = new Date(from + 50 * DAY)
    await send(eventFor(id, { at: at(6_000), periodEnd: next }))
    expect((await plusOf(p)).active).toBe(true)
    // Опоздавший возврат за прошлый срок новую оплату не отбирает.
    await send(eventFor(id, { type: 'refunded', at: at(5_500), periodEnd: end }))
    expect((await plusOf(p)).active).toBe(true)
  })

  it('по двум страницам оплаты дважды не заплатить', async () => {
    const p = await w.player()
    const page = (id: string) => `${w.base()}/billing-test/checkout/${id}`
    const press = async (id: string, action: string) => {
      const res = await fetch(page(id), {
        method: 'POST',
        redirect: 'manual',
        headers: { origin: 'http://domino.test', 'content-type': 'application/x-www-form-urlencoded' },
        body: `action=${action}`,
      })
      return res.headers.get('location')?.split('=')[1]
    }
    const count = async () =>
      (await query('select 1 from subscriptions where user_id = $1', [p.me.id])).length
    // Две вкладки сразу: действует только одна страница.
    await Promise.all([checkout(p, 'year'), checkout(p)])
    const pages = await query('select id, closed_at from billing_checkouts where user_id = $1', [p.me.id])
    expect(pages.filter((x) => x.closed_at === null)).toHaveLength(1)
    const [closed, open] = [...pages].sort((x) => (x.closed_at ? -1 : 1)).map((x) => x.id as string)
    expect(await (await fetch(page(closed as string))).text()).toContain('уже не действует')
    expect(await press(closed as string, 'pay')).toBe('failed')
    expect(await count()).toBe(0)
    // Заплатили, подтверждение ещё в пути: новую страницу не открываем.
    const find = vi.spyOn(TestBilling.prototype, 'findPayment').mockResolvedValue(null)
    expect(await press(open as string, 'late')).toBe('done')
    expect(await code(p, 'POST', '/api/billing/checkout', { plan: 'year' })).toBe('PAYMENT_PENDING')
    expect(await press(open as string, 'pay')).toBe('failed')
    expect(await count()).toBe(0)
    find.mockRestore()
    await send(eventFor(open as string))
    expect((await plusOf(p)).active).toBe(true)
    expect(await count()).toBe(1)
    expect(await code(p, 'POST', '/api/billing/checkout', { plan: 'year' })).toBe('ALREADY_SUBSCRIBED')
  })

  it('потерянные уведомления об оплате и продлении находит проверка', async () => {
    const find = vi.spyOn(TestBilling.prototype, 'findPayment')
    const state = vi.spyOn(TestBilling.prototype, 'findSubscription')
    try {
      const p = await w.player()
      const id = await checkout(p)
      const found = eventFor(id, { id: `found_${id}` })
      find.mockImplementation(async (asked) => (asked === id ? ({ kind: 'plus', ...found } as never) : null))
      await vi.waitFor(async () => expect((await plusOf(p)).active).toBe(true), 3_000)
      expect(await code(p, 'POST', '/api/billing/checkout', { plan: 'year' })).toBe('ALREADY_SUBSCRIBED')
      // Опоздавшее уведомление о той же оплате ничего не портит.
      expect(await send(eventFor(id))).toBe(200)
      // Срок вышел, а подписка у сервиса продлилась.
      await query(
        `update subscriptions set period_end = now() - interval '3 hours', last_event_at = now() - interval '1 day'
         where user_id = $1`,
        [p.me.id],
      )
      expect((await info(p)).subscription).toBeNull()
      const next = new Date(Date.now() + 20 * DAY)
      state.mockImplementation(async (sub) =>
        sub.endsWith(id)
          ? ({ kind: 'plus', ...eventFor(id, { id: `renewed_${id}`, periodEnd: next }) } as never)
          : null,
      )
      // Второй раз заплатить не даём, даже если фоновая проверка ещё не прошла.
      expect(await code(p, 'POST', '/api/billing/checkout', { plan: 'year' })).toBe('ALREADY_SUBSCRIBED')
      expect((await info(p)).subscription?.periodEnd).toBe(next.toISOString())
    } finally {
      find.mockRestore()
      state.mockRestore()
    }
  })

  it('страницы тестовой оплаты проходят весь путь', async () => {
    const p = await w.player()
    const form = async (url: string, action: string) =>
      fetch(url, {
        method: 'POST',
        redirect: 'manual',
        headers: { origin: 'http://domino.test', 'content-type': 'application/x-www-form-urlencoded' },
        body: `action=${action}`,
      })
    const local = (url: string) => url.replace('http://domino.test', w.base())
    const { body } = await p.http('POST', '/api/billing/checkout', { plan: 'month' })
    expect(await (await fetch(local(body.url))).text()).toContain('денег никто не списывает')
    const declined = await form(local(body.url), 'decline')
    expect(declined.headers.get('location')).toBe('http://domino.test/plus?payment=failed')
    expect((await plusOf(p)).active).toBe(false)
    const paid = await form(local(body.url), 'pay')
    expect([paid.status, paid.headers.get('location')]).toEqual([303, 'http://domino.test/plus?payment=done'])
    expect((await plusOf(p)).active).toBe(true)
    const portal = local((await p.http('POST', '/api/billing/portal')).body.url)
    expect(await (await fetch(portal)).text()).toContain('active')
    for (const [action, status] of [
      ['fail', 'past_due'],
      ['renew', 'active'],
      ['cancel', 'cancelled'],
      ['resume', 'active'],
    ] as const) {
      expect((await form(portal, action)).status).toBe(303)
      expect((await info(p)).subscription?.status).toBe(status)
    }
    expect((await form(portal, 'expire')).status).toBe(303)
    expect((await plusOf(p)).active).toBe(false)
  })

  it('аккаунт удаляется только после отмены продления', async () => {
    const { p, id } = await subscriber()
    // Подписка у сервиса, который не отвечает.
    await query("update subscriptions set provider = 'gone' where user_id = $1", [p.me.id])
    expect(await code(p, 'DELETE', '/api/me', PASSWORD)).toBe('BILLING_UNAVAILABLE')
    expect((await get(p, '/api/me')).nickname).toBe(p.me.nickname)
    await query("update subscriptions set provider = 'test' where user_id = $1", [p.me.id])
    expect((await p.http('DELETE', '/api/me', PASSWORD)).status).toBe(200)
    const [row] = await query('select status from subscriptions where user_id = $1', [p.me.id])
    expect(row.status).toBe('cancelled')
    expect(await query('select 1 from plus_access where user_id = $1', [p.me.id])).toHaveLength(0)
    // Оплата, дошедшая после удаления, доступа не даёт и сразу отменяется.
    await send(eventFor(id, { at: new Date(Date.now() + 5_000) }))
    await send(eventFor(id, { at: new Date(Date.now() + 6_000) }))
    expect(await query('select 1 from plus_access where user_id = $1', [p.me.id])).toHaveLength(0)
  })

  it('оплата после удаления: не вышло отменить, повтор события пробует снова', async () => {
    const p = await w.player()
    const event = eventFor(await checkout(p))
    expect((await p.http('DELETE', '/api/me', PASSWORD)).status).toBe(200)
    const cancel = vi.spyOn(TestBilling.prototype, 'cancel').mockRejectedValueOnce(new Error('нет связи'))
    try {
      expect(await send(event)).toBe(502)
      expect(await send(event)).toBe(200)
      expect(cancel).toHaveBeenCalledTimes(2)
      const status = async () =>
        (await query('select status from subscriptions where user_id = $1', [p.me.id]))[0].status
      expect(await status()).toBe('cancelled')
      // Отменено: дальше повторы ничего не просят.
      expect(await send(event)).toBe(200)
      expect(cancel).toHaveBeenCalledTimes(2)
    } finally {
      cancel.mockRestore()
    }
  })

  it('на сайте тестовую оплату нужно разрешить отдельно', () => {
    const env = {
      NODE_ENV: 'production',
      DATABASE_URL: 'postgres://app@db/x',
      MIGRATION_DATABASE_URL: 'postgres://owner@db/x',
      BETTER_AUTH_SECRET: 'q'.repeat(40),
      APP_URL: 'https://dubl.test',
    }
    expect(loadConfig(env).BILLING_PROVIDER).toBe('none')
    expect(() => loadConfig({ ...env, BILLING_PROVIDER: 'test' })).toThrow('ALLOW_TEST_BILLING')
    expect(loadConfig({ ...env, BILLING_PROVIDER: 'test', ALLOW_TEST_BILLING: 'true' })).toBeTruthy()
  })
})

const step = (p: P, points: number, n: number) =>
  query(
    `insert into player_season (season_id, user_id, points, step) values ('winter1', $1, $2, $3)
     on conflict (season_id, user_id) do update set points = $2, step = $3`,
    [p.me.id, points, n],
  )

describe('что даёт подписка', () => {
  it('пройденные шаги второй дорожки сразу, следующие после партии', async () => {
    const p = await w.player()
    await step(p, 4_400, 12)
    const season = await get(p, '/api/season')
    expect(season.plusSteps.map((s: { n: number }) => s.n)).toEqual([5, 10, 15, 20, 25, 30])
    expect(season.plusSteps.some((s: { owned: boolean }) => s.owned)).toBe(false)
    const { rows } = await w.pool.query('select count(*)::int n from user_items where user_id = $1', [
      p.me.id,
    ])
    expect(rows[0].n).toBe(0)
    expect(await code(p, 'PUT', '/api/me/equipped', { kind: 'dice', id: 'tree' })).toBe('ITEM_NOT_OWNED')
    expect(await code(p, 'POST', '/api/shop/dice/tree/purchase', { price: 0 })).toBe('ITEM_NOT_FOR_SALE')

    await send(eventFor(await checkout(p)))
    const track = (list: ItemRef[]) => list.filter((i) => i.id !== 'jan').map((i) => i.id)
    expect(track(await owned(p)).sort()).toEqual(['bell', 'tree'])
    expect((await info(p)).track).toEqual({ owned: 2, total: 6 })
    expect((await p.http('PUT', '/api/me/equipped', { kind: 'dice', id: 'tree' })).status).toBe(200)

    // Партия доводит до шага 15.
    await step(p, 5_245, 14)
    const { body } = await p.http('POST', '/api/matches/bot', { game: 'domino' })
    await w.ready(body.matchId, p)
    await w.playOut(body.matchId, [p])
    const update = await p.wait('progress:updated', (u) => u.matchId === body.matchId)
    expect(update.seasonStep).toBe(15)
    expect(update.plusItems).toEqual([{ kind: 'tile', id: 'mandarin' }])

    // Подписка закончилась: полученное осталось, нового нет.
    await query("update plus_access set valid_until = now() - interval '1 hour' where user_id = $1", [
      p.me.id,
    ])
    await step(p, 8_000, 22)
    expect((await plusOf(p)).active).toBe(false)
    expect(track(await owned(p)).sort()).toEqual(['bell', 'mandarin', 'tree'])
  })

  it('скин месяца выдаётся при входе в этом месяце, окно один раз', async () => {
    const { p } = await subscriber()
    await query("update plus_access set valid_until = '2027-03-01' where user_id = $1", [p.me.id])
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2027-01-03T10:00:00Z') })
    try {
      await query("update session set expires_at = '2028-01-01' where user_id = $1", [p.me.id])
      expect((await plusOf(p)).monthSkin).toEqual({ kind: 'tile', id: 'jan' })
      await Promise.all([plusOf(p), plusOf(p)])
      expect((await owned(p)).filter((i) => i.id === 'jan')).toMatchObject([{ source: 'plus' }])
      await p.http('POST', '/api/plus/seen', { what: 'month' })
      expect((await plusOf(p)).monthSkin).toBeNull()
      // В феврале скина ещё нет, январский остаётся.
      vi.setSystemTime(new Date('2027-02-03T10:00:00Z'))
      expect((await plusOf(p)).monthSkin).toBeNull()
      expect((await owned(p)).some((i) => i.id === 'jan')).toBe(true)
    } finally {
      vi.useRealTimers()
    }
  })

  it('рекламы нет, значок видят соперники, и его можно скрыть', async () => {
    const [{ p }, b] = [await subscriber(), await w.player()]
    expect([(await get(p, '/api/me')).ads, (await get(b, '/api/me')).ads === null]).toEqual([null, false])
    const matchId = await w.pair(100, p, b)
    expect(b.last('match:found')?.opponent).toMatchObject({ nickname: p.me.nickname, plus: true })
    expect(p.last('match:found')?.opponent.plus).toBe(false)
    await p.emit('match:resign', { matchId })
    await b.wait('match:finished')
    expect((await p.http('POST', '/api/ads/next', { matchId })).body.show).toBe(false)
    const rival = async () => {
      const [{ opponent }] = (await get(b, '/api/me/matches')).items
      const { players, you } = await get(b, `/api/matches/${matchId}`)
      return [opponent.plus, players[you === 0 ? 1 : 0].plus]
    }
    expect(await rival()).toEqual([true, true])
    await p.http('PUT', '/api/plus/badge', { show: false })
    expect(await rival()).toEqual([false, false])
    expect((await plusOf(p)).badge).toBe(false)
    const room = (await p.http('POST', '/api/rooms', { game: 'domino', stake: 50 })).body
    expect((await get(b, `/api/rooms/${room.code}`)).host.plus).toBe(false)
    await p.http('PUT', '/api/plus/badge', { show: true })
    expect((await get(b, `/api/rooms/${room.code}`)).host.plus).toBe(true)
  })

  it('наборов пять, без подписки один, лишние остаются', async () => {
    const { p } = await subscriber()
    const save = (name: string) => p.http('POST', '/api/looks', { name })
    await p.http('PUT', '/api/me/equipped', { kind: 'background', id: 'cobalt' })
    expect((await save('Синий')).body).toMatchObject({ limit: 5, sets: [{ name: 'Синий' }] })
    await p.http('PUT', '/api/me/equipped', { kind: 'background', id: 'dusk' })
    // Пять запросов сразу: место только для четырёх.
    const results = await Promise.all(['2', '3', '4', '5', '6'].map(save))
    expect(results.filter((r) => r.status === 200)).toHaveLength(4)
    const { sets } = await get(p, '/api/looks')
    expect(sets).toHaveLength(5)
    const worn = await p.http('POST', `/api/looks/${sets[0].id}/wear`)
    expect(worn.body.equipped.background).toBe('cobalt')
    expect((await p.http('PATCH', `/api/looks/${sets[0].id}`, { name: ' Море ' })).body.sets[0].name).toBe(
      'Море',
    )
    expect((await p.http('PATCH', `/api/looks/${sets[0].id}`, { name: '' })).status).toBe(422)

    // Чужие наборы недоступны.
    const other = await w.player()
    for (const [method, path] of [
      ['POST', `/api/looks/${sets[0].id}/wear`],
      ['PATCH', `/api/looks/${sets[0].id}`],
    ] as const)
      expect((await other.http(method, path, { name: 'x' })).status).toBe(404)
    await other.http('DELETE', `/api/looks/${sets[0].id}`)

    await query("update plus_access set valid_until = now() - interval '1 hour' where user_id = $1", [
      p.me.id,
    ])
    expect(await get(p, '/api/looks')).toMatchObject({ limit: 1, sets: { length: 5 } })
    expect(await code(p, 'POST', `/api/looks/${sets[1].id}/wear`)).toBe('PLUS_REQUIRED')
    expect((await p.http('POST', `/api/looks/${sets[0].id}/wear`)).status).toBe(200)
    expect(await code(p, 'POST', '/api/looks', { name: 'ещё' })).toBe('LOOKS_FULL')
  })
})

describe('подробная статистика', () => {
  it('только по подписке', async () => {
    const [{ p }, b] = [await subscriber(), await w.player()]
    const path = '/api/me/stats/detailed?game=domino&period=30d&zone=Europe/Moscow'
    expect(await code(b, 'GET', path)).toBe('PLUS_REQUIRED')
    const matchId = await w.pair(100, p, b)
    await b.emit('match:resign', { matchId })
    await p.wait('match:finished')
    // Старая партия в месяц не входит, во всё время входит.
    await query(
      `with m as (
         insert into matches (id, game, mode, status, stake, deal_secret, deal_hash, starts_at, reason, winner_seat, finished_at)
         values ($1, 'domino', 'room', 'finished', 50, 's', 'h', now() - interval '90 days', 'blocked', 1, now() - interval '90 days' + interval '4 minutes')
       ) insert into match_players (match_id, seat, user_id, reserve_ms, active) values ($1, 0, $2, 1, false), ($1, 1, $3, 1, false)`,
      [uuidv7(), p.me.id, b.me.id],
    )
    const month = await get(p, path)
    expect(month).toMatchObject({
      games: 1,
      wins: 1,
      losses: [],
      opponents: [{ games: 1, wins: 1, coins: 100 }],
    })
    expect(month.ratingDelta).toBeGreaterThan(0)
    const all = await get(p, path.replace('30d', 'all'))
    expect(all).toMatchObject({ games: 2, losses: [{ reason: 'blocked', count: 1 }] })
    expect(all.opponents).toMatchObject([
      { player: { nickname: b.me.nickname }, games: 2, wins: 1, coins: 50 },
    ])
    expect((await get(p, path.replace('30d', 'season'))).games).toBe(1)
    expect((await get(p, path.replace('domino', 'nardy'))).games).toBe(0)
    expect((await p.http('GET', path.replace('30d', 'year'))).status).toBe(422)
    // Непонятный пояс не ошибка: считаем по UTC.
    expect((await p.http('GET', path.replace('Europe/Moscow', 'Mars'))).status).toBe(200)
  })

  it('дни недели считает в поясе игрока, а график укорачивает', () => {
    const at = Date.parse('2026-12-20T22:30:00Z')
    const played = Array.from(
      { length: 130 },
      (_, i): PlayedMatch => ({
        startsAt: new Date(at + i - 300_000),
        finishedAt: new Date(at + i),
        reason: 'out',
        won: i % 2 === 0,
        lost: i % 2 === 1,
        stake: 10,
        ratingBefore: 1500 + i,
        ratingAfter: 1501 + i,
        opponentId: 'x',
        opponent: { kind: 'human', nickname: 'x', avatarId: 0, rating: null, plus: false },
      }),
    )
    const [utc, moscow] = [summarize(played, 'UTC'), summarize(played, 'Europe/Moscow')]
    expect(utc.weekdays.map((d) => d.games)).toEqual([0, 0, 0, 0, 0, 0, 130])
    expect(moscow.weekdays[0]).toEqual({ games: 130, wins: 65 })
    expect(utc).toMatchObject({
      ratingDelta: 130,
      averageMs: 300_000,
      losses: [{ reason: 'out', count: 65 }],
    })
    expect(utc.rating.length).toBeLessThanOrEqual(60)
    expect(utc.rating.at(-1)?.rating).toBe(1630)
    expect(summarize([], 'UTC')).toMatchObject({ games: 0, averageMs: 0, rating: [] })
  })
})
