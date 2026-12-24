import { COINS_MONTH_LIMIT, COINS_REFUND_DAYS, type CoinPurchase, type CoinsInfo } from '@domino/contracts'
import { and, asc, desc, eq, gt, isNotNull, isNull, ne } from 'drizzle-orm'
import { uuidv7 } from 'uuidv7'
import type { Db, Tx } from '../../db/index.ts'
import { billingCheckouts, billingEvents, coinAdjustments, coinPurchases } from '../../db/schema.ts'
import { AppError } from '../../errors.ts'
import type { Log } from '../../log.ts'
import type { Realtime } from '../../realtime/realtime.ts'
import type { Wallet } from '../wallet/wallet.ts'
import {
  askProvider,
  type Checkout,
  type Checkouts,
  closeCheckout,
  each,
  lockPlayer,
  unfinished,
} from './checkouts.ts'
import { PACKS } from './packs.ts'
import type { CoinsEvent, PaymentProvider } from './provider.ts'

type Purchase = typeof coinPurchases.$inferSelect
type Totals = { back: number; disputed: number }

const DAY = 24 * 60 * 60_000
const MONTH = 30 * DAY
/** С пределом на месяц столько хватает, чтобы ни одна покупка, которую ещё можно вернуть, не потерялась. */
const SHOWN = 100
/** После стольких споров с банком покупка монет закрывается до ручной проверки. */
const DISPUTES = 2

const creditKey = (p: Pick<Purchase, 'provider' | 'transactionId'>) =>
  `coins:${p.provider}:${p.transactionId}`
const itemOf = (p: Purchase) => `${p.amountMinor}:${p.currency}:${p.id}`
/** Монеты, вернувшиеся после отказа в просьбе. У каждой просьбы свои записи в журнале. */
const refusedKey = (p: Purchase) => `coins_refused:${p.provider}:${p.transactionId}:${p.refundAsks}`

function statusOf({ back, disputed }: Totals, amount: number): Purchase['status'] {
  if (disputed > 0) return 'disputed'
  if (back <= 0) return 'paid'
  return back < amount ? 'partially_refunded' : 'refunded'
}

/** Наборы монет за деньги. Монеты даёт и забирает только подтверждённое уведомление сервиса. */
export class Coins {
  private readonly db: Db
  private readonly wallet: Wallet
  readonly provider: PaymentProvider | null
  private readonly onSale: boolean
  private readonly checkouts: Checkouts
  private readonly rt: Realtime
  private readonly log: Log
  constructor(
    db: Db,
    wallet: Wallet,
    provider: PaymentProvider | null,
    onSale: boolean,
    checkouts: Checkouts,
    rt: Realtime,
    log: Log,
  ) {
    this.db = db
    this.wallet = wallet
    this.provider = provider
    this.onSale = onSale
    this.checkouts = checkouts
    this.rt = rt
    this.log = log
  }

  async info(userId: string): Promise<CoinsInfo> {
    return this.db.transaction(async (tx) => {
      const { debt, blocked } = await this.wallet.coins(tx, userId)
      const rows = await tx
        .select()
        .from(coinPurchases)
        .where(and(eq(coinPurchases.userId, userId), isNotNull(coinPurchases.paidAt)))
        .orderBy(desc(coinPurchases.id))
        .limit(SHOWN)
      const purchases: CoinPurchase[] = []
      for (const row of rows) {
        purchases.push({
          id: row.id,
          checkoutId: row.checkoutId,
          packId: row.packId,
          coins: row.coins,
          amount: row.amountMinor,
          currency: row.currency,
          status: row.status,
          paidAt: (row.paidAt ?? row.createdAt).toISOString(),
          refundUntil: this.refundUntil(row)?.toISOString() ?? null,
          refundable: await this.untouched(tx, row),
        })
      }
      return {
        available: Boolean(this.provider && this.onSale),
        blocked,
        packs: PACKS,
        monthLimit: COINS_MONTH_LIMIT,
        ...(await this.month(tx, userId)),
        debt,
        purchases,
      }
    })
  }

  async checkout(userId: string, packId: string): Promise<{ id: string; url: string }> {
    const { provider } = this
    if (!provider || !this.onSale) throw new AppError('COINS_UNAVAILABLE')
    const pack = PACKS.find((p) => p.id === packId)
    if (!pack) throw new AppError('NOT_FOUND')
    return this.checkouts.open(provider, {
      userId,
      kind: 'coins',
      allow: async (tx) => {
        if (!(await lockPlayer(tx, userId))) throw new AppError('UNAUTHORIZED')
        const { debt, blocked } = await this.wallet.coins(tx, userId)
        if (blocked) throw new AppError('COINS_UNAVAILABLE')
        if (debt > 0) throw new AppError('COINS_DEBT')
        if ((await this.month(tx, userId)).monthSpent + pack.amount > COINS_MONTH_LIMIT)
          throw new AppError('COINS_LIMIT')
        return { packId, coins: pack.coins, amountMinor: pack.amount, currency: pack.currency }
      },
      page: (id) => provider.createCheckout(id, pack),
      check: (id) => this.check(id),
    })
  }

  /** Возврат по просьбе. Монеты забираем до запроса, иначе их успели бы потратить. */
  async refund(userId: string, purchaseId: string): Promise<CoinsInfo> {
    const purchase = await this.db.transaction(async (tx) => {
      await lockPlayer(tx, userId)
      const [row] = await tx
        .select()
        .from(coinPurchases)
        .where(and(eq(coinPurchases.id, purchaseId), eq(coinPurchases.userId, userId)))
        .for('update')
      if (!row) throw new AppError('NOT_FOUND')
      // Повтор: просьба уже принята.
      if (row.status === 'refunding') return row
      await this.wallet.coins(tx, userId)
      if (!this.canAsk(row)) throw new AppError('REFUND_UNAVAILABLE')
      if (!this.refundUntil(row)) throw new AppError('REFUND_LATE')
      if (!(await this.untouched(tx, row))) throw new AppError('REFUND_SPENT')
      const refundAsks = row.refundAsks + 1
      await this.wallet.revokeCoins(tx, userId, row.coins, {
        key: `coins_refund_ask:${row.provider}:${row.transactionId}:${refundAsks}`,
        item: `${itemOf(row)}:${refundAsks}`,
      })
      return this.save(tx, row, {
        status: 'refunding',
        coinsRevoked: row.coins,
        refundAsks,
        refundAskedAt: null,
      })
    })
    // Сервис не ответил: просьбу повторит reconcile.
    if (!purchase.refundAskedAt)
      await this.askRefund(purchase).catch((err) => this.log.error({ err }, 'coin refund not asked'))
    await this.tell(userId)
    return this.info(userId)
  }

  /** Гасит долг целиком. */
  async repay(userId: string): Promise<{ balance: number }> {
    const left = await this.db.transaction((tx) =>
      this.wallet.repayCoins(tx, userId, `coin_debt:${uuidv7()}`),
    )
    await this.tell(userId)
    return left
  }

  /** Применяет уведомление сервиса. Повтор ничего не меняет, порядок событий не важен. */
  async apply(provider: PaymentProvider, event: CoinsEvent) {
    const done = await this.db.transaction(async (tx) => {
      const [checkout] = await tx
        .select()
        .from(billingCheckouts)
        .where(eq(billingCheckouts.id, event.checkoutId))
      // Без ответа 200 сервис пришлёт событие ещё раз.
      if (checkout?.kind !== 'coins') throw new AppError('NOT_FOUND')
      const { userId } = checkout
      const alive = await lockPlayer(tx, userId)
      const [known] = await tx
        .select()
        .from(coinPurchases)
        .where(
          and(
            eq(coinPurchases.provider, provider.name),
            eq(coinPurchases.transactionId, event.transactionId),
          ),
        )
        .for('update')
      const fresh = await tx
        .insert(billingEvents)
        .values({ provider: provider.name, eventId: event.id, type: event.type, occurredAt: event.at })
        .onConflictDoNothing()
        .returning()
      if (!fresh.length) return { userId, alive, purchase: known, credited: 0 }
      if (!this.matches(checkout, known, event)) {
        this.log.error({ err: new Error('Оплата не совпала с заказом'), event }, 'coin payment mismatch')
        if (event.type !== 'paid') return { userId, alive, purchase: undefined, credited: 0 }
        await closeCheckout(tx, checkout.id)
        // Оплата, записанная на другой заказ, чужая: её не возвращаем.
        const wrong =
          known || event.amount <= 0
            ? undefined
            : await this.record(tx, provider.name, checkout, event, alive, true)
        return { userId, alive, purchase: wrong, credited: 0 }
      }
      const purchase = known ?? (await this.record(tx, provider.name, checkout, event, alive))
      if (event.type === 'paid') {
        await closeCheckout(tx, checkout.id)
        const { purchase: paid, credited } = await this.credit(tx, purchase, event, alive)
        return { userId, alive, purchase: paid, credited }
      }
      const asked = purchase.status === 'refunding' && purchase.refundAsks > 0
      return { userId, alive, purchase: await this.adjust(tx, purchase, event), credited: 0, asked }
    })
    const { purchase } = done
    if (done.alive) {
      await this.tell(done.userId)
      if (done.credited && purchase)
        this.rt.send(done.userId, 'coins:credited', { packId: purchase.packId, coins: done.credited })
      if ('asked' in done && done.asked && purchase && purchase.status !== 'refunding')
        this.rt.send(done.userId, 'coins:refund', {
          purchaseId: purchase.id,
          approved: purchase.status !== 'paid',
        })
    }
    // Аккаунт удалили, пока шла оплата, или она не совпала с заказом. Не вышло вернуть: ответим ошибкой,
    // и сервис пришлёт событие ещё раз.
    if (purchase?.status === 'refunding' && !purchase.refundAskedAt && (!done.alive || !purchase.coins))
      await askProvider(this.log, () => this.askRefund(purchase))
  }

  /** Спрашивает сервис об оплатах, уведомления о которых могли не дойти, и повторяет просьбы о возврате. */
  async reconcile() {
    const { provider } = this
    if (!provider) return
    const unasked = await this.db
      .select()
      .from(coinPurchases)
      .where(
        and(
          eq(coinPurchases.provider, provider.name),
          eq(coinPurchases.status, 'refunding'),
          isNull(coinPurchases.refundAskedAt),
        ),
      )
    await each(this.log, [
      ...(await unfinished(this.db, 'coins')).map(
        ({ id }) =>
          () =>
            this.check(id),
      ),
      ...unasked.map((purchase) => () => this.askRefund(purchase)),
    ])
  }

  private async check(checkoutId: string) {
    const event = await this.provider?.findPayment(checkoutId)
    if (this.provider && event?.kind === 'coins') await this.apply(this.provider, event)
  }

  // ---- внутри транзакции

  private matches(checkout: Checkout, known: Purchase | undefined, event: CoinsEvent): boolean {
    if (known && known.checkoutId !== checkout.id) return false
    // Оплату с чужой суммой уже возвращаем: монет в ней нет, сверять нечего.
    if (known?.coins === 0) return true
    if (event.packId !== checkout.packId || event.currency !== checkout.currency) return false
    return event.type !== 'paid' || event.amount === checkout.amountMinor
  }

  /**
   * Строка появляется с первым событием, даже если возврат пришёл раньше оплаты.
   * wrong: заплатили не за тот набор или не ту сумму. Монет за это нет, деньги просим вернуть.
   */
  private async record(
    tx: Tx,
    provider: string,
    checkout: Checkout,
    event: CoinsEvent,
    alive: boolean,
    wrong = false,
  ) {
    const { packId, coins, amountMinor, currency } = checkout
    if (packId === null || coins === null || amountMinor === null || currency === null)
      throw new Error('В заказе нет набора')
    const [row] = await tx
      .insert(coinPurchases)
      .values({
        userId: alive ? checkout.userId : null,
        checkoutId: checkout.id,
        provider,
        transactionId: event.transactionId,
        packId,
        coins,
        amountMinor,
        currency,
        status: 'paid',
        ...(wrong && {
          coins: 0,
          amountMinor: event.amount,
          currency: event.currency,
          status: 'refunding' as const,
          paidAt: event.at,
        }),
      })
      .returning()
    if (!row) throw new Error('Покупка не записана')
    // Монет нет, но в истории видно, куда делись деньги.
    if (wrong && row.userId)
      await this.wallet.creditCoins(tx, row.userId, 0, { key: creditKey(row), item: itemOf(row) })
    return row
  }

  private async credit(tx: Tx, purchase: Purchase, event: CoinsEvent, alive: boolean) {
    if (purchase.paidAt) return { purchase, credited: 0 }
    const left = purchase.coins - purchase.coinsRevoked
    // Игрока уже нет: всё, что ещё не вернули, просим вернуть.
    if (!alive || !purchase.userId) {
      const back = left ? ({ status: 'refunding', coinsRevoked: purchase.coins } as const) : {}
      return { purchase: await this.save(tx, purchase, { paidAt: event.at, ...back }), credited: 0 }
    }
    if (left) {
      const paid = { key: creditKey(purchase), item: itemOf(purchase) }
      await this.wallet.creditCoins(tx, purchase.userId, left, paid)
    }
    return { purchase: await this.save(tx, purchase, { paidAt: event.at }), credited: left }
  }

  /** Пересчитывает, сколько монет должно быть забрано, по всем возвратам и спорам сразу. */
  private async adjust(tx: Tx, purchase: Purchase, event: CoinsEvent): Promise<Purchase> {
    const { type } = event
    const adjustmentId = event.adjustmentId ?? event.id
    if (type !== 'paid') {
      const added = await tx
        .insert(coinAdjustments)
        .values({
          provider: purchase.provider,
          adjustmentId,
          type,
          purchaseId: purchase.id,
          amountMinor: event.amount,
        })
        .onConflictDoNothing()
        .returning()
      // Тот же возврат или отказ в другом событии. Отказ прежней просьбы новую не отменяет.
      if (!added.length) return purchase
    }
    const refused = type === 'refund_rejected'
    if (refused) {
      if (purchase.status !== 'refunding') return purchase
      if (!purchase.userId || !purchase.coins)
        this.log.error(
          { err: new Error('Сервис отказал в возврате'), purchase: purchase.id },
          'refund rejected',
        )
    }
    const totals = await this.totals(tx, purchase.id)
    const back = Math.min(Math.max(totals.back, 0), purchase.amountMinor)
    const coinsRevoked = Math.round((purchase.coins * back) / purchase.amountMinor)
    const change = coinsRevoked - purchase.coinsRevoked
    // До оплаты на счёте ничего нет: credit потом учтёт забранное.
    if (purchase.userId && purchase.paidAt) {
      // Спор и возврат могут прийти под одним номером, поэтому в ключе есть и вид.
      const id = `${purchase.provider}:${type}:${adjustmentId}`
      const item = `${event.amount}:${event.currency}:${purchase.id}`
      if (change > 0)
        await this.wallet.revokeCoins(tx, purchase.userId, change, { key: `coins_refund:${id}`, item })
      if (change < 0 && refused)
        await this.wallet.returnCoins(tx, purchase.userId, -change, {
          key: refusedKey(purchase),
          item: `${itemOf(purchase)}:${purchase.refundAsks}`,
        })
      else if (change < 0)
        await this.wallet.restoreCoins(tx, purchase.userId, -change, { key: `coins_restore:${id}`, item })
    }
    if (purchase.userId && type === 'chargeback') await this.countDisputes(tx, purchase.userId)
    return this.save(tx, purchase, {
      status: statusOf(totals, purchase.amountMinor),
      coinsRevoked,
      ...(refused ? { refundAskedAt: null } : {}),
    })
  }

  private async totals(tx: Tx, purchaseId: string): Promise<Totals> {
    const rows = await tx.select().from(coinAdjustments).where(eq(coinAdjustments.purchaseId, purchaseId))
    const sum = (type: (typeof rows)[number]['type']) =>
      rows.reduce((total, r) => total + (r.type === type ? r.amountMinor : 0), 0)
    const disputed = sum('chargeback') - sum('chargeback_reverse')
    return { back: sum('refund') + disputed, disputed }
  }

  private async countDisputes(tx: Tx, userId: string) {
    const disputes = await tx
      .select({ id: coinAdjustments.adjustmentId })
      .from(coinAdjustments)
      .innerJoin(coinPurchases, eq(coinPurchases.id, coinAdjustments.purchaseId))
      .where(and(eq(coinPurchases.userId, userId), eq(coinAdjustments.type, 'chargeback')))
    if (disputes.length >= DISPUTES) await this.wallet.blockCoins(tx, userId)
  }

  private async save(tx: Tx, purchase: Purchase, set: Partial<Purchase>): Promise<Purchase> {
    await tx.update(coinPurchases).set(set).where(eq(coinPurchases.id, purchase.id))
    return { ...purchase, ...set }
  }

  /** Набор куплен, деньги не возвращали, и сервис, через который платили, подключён. */
  private canAsk({ provider, status, coins }: Purchase): boolean {
    return status === 'paid' && coins > 0 && provider === this.provider?.name
  }

  /** До какого времени можно просить вернуть деньги. */
  private refundUntil(purchase: Purchase): Date | null {
    if (!purchase.paidAt || !this.canAsk(purchase)) return null
    const until = new Date(purchase.paidAt.getTime() + COINS_REFUND_DAYS * DAY)
    return until.getTime() > Date.now() ? until : null
  }

  /** Срок не вышел, и после покупки на счёте всегда было не меньше монет, чем в наборе. */
  private async untouched(tx: Tx, purchase: Purchase): Promise<boolean> {
    const { userId, coins } = purchase
    if (!userId || !this.refundUntil(purchase)) return false
    // Своё же списание по прошлой просьбе тратой не считаем: до неё набор уже проверили.
    const from = purchase.refundAsks ? refusedKey(purchase) : creditKey(purchase)
    const lowest = await this.wallet.lowestSince(tx, userId, from)
    return lowest !== null && lowest >= coins
  }

  /** Сколько потрачено за 30 дней и когда освободится место хотя бы для самого маленького набора. */
  private async month(tx: Tx, userId: string) {
    const rows = await tx
      .select({ amount: coinPurchases.amountMinor, paidAt: coinPurchases.paidAt })
      .from(coinPurchases)
      .where(
        and(
          eq(coinPurchases.userId, userId),
          gt(coinPurchases.paidAt, new Date(Date.now() - MONTH)),
          gt(coinPurchases.coins, 0),
          ne(coinPurchases.status, 'refunded'),
        ),
      )
      .orderBy(asc(coinPurchases.paidAt))
    const monthSpent = rows.reduce((sum, r) => sum + r.amount, 0)
    let over = monthSpent + Math.min(...PACKS.map((p) => p.amount)) - COINS_MONTH_LIMIT
    let limitedUntil: string | null = null
    for (const { amount, paidAt } of rows) {
      if (over <= 0 || !paidAt) break
      over -= amount
      limitedUntil = new Date(paidAt.getTime() + MONTH).toISOString()
    }
    return { monthSpent, limitedUntil }
  }

  // ---- после транзакции

  /** Просит сервис вернуть деньги. Отказ возвращает монеты на счёт. */
  private async askRefund(purchase: Purchase) {
    const { provider } = this
    if (provider?.name !== purchase.provider) throw new Error('Нет сервиса, через который платили')
    const ask = `${purchase.id}:${purchase.refundAsks}`
    if (await provider.refund(purchase.transactionId, ask)) {
      // Пока сервис отвечал, могли прийти и отказ, и новая просьба: её не отмечаем.
      await this.db
        .update(coinPurchases)
        .set({ refundAskedAt: new Date() })
        .where(
          and(
            eq(coinPurchases.id, purchase.id),
            eq(coinPurchases.status, 'refunding'),
            eq(coinPurchases.refundAsks, purchase.refundAsks),
          ),
        )
      return
    }
    await this.apply(provider, {
      kind: 'coins',
      id: `refused:${ask}`,
      type: 'refund_rejected',
      at: new Date(),
      checkoutId: purchase.checkoutId,
      transactionId: purchase.transactionId,
      packId: purchase.packId,
      amount: purchase.amountMinor,
      currency: purchase.currency,
    })
  }

  private async tell(userId: string) {
    this.rt.send(userId, 'wallet:balance', { balance: await this.wallet.balance(userId) })
    this.rt.send(userId, 'coins:updated', {})
  }
}
