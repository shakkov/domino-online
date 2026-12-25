import type { IncomingHttpHeaders } from 'node:http'
import type { CoinPack, PlusPlan, PlusPlanId } from '@domino/contracts'

/**
 * Уведомление о подписке в нашем виде.
 * active: оплачено до periodEnd, дальше продлится само. past_due: продлить не вышло.
 * cancelled: доступ до periodEnd, продления не будет. refunded: деньги вернули.
 */
export type PlusEvent = {
  kind: 'plus'
  id: string
  type: 'active' | 'past_due' | 'cancelled' | 'refunded'
  /** Когда это случилось у сервиса, а не когда дошло до нас. */
  at: Date
  /** Наш номер оплаты. По нему находим игрока: присланному id игрока верить нельзя. */
  checkoutId: string
  subscriptionId: string
  periodEnd: Date
}

/**
 * Уведомление о наборе монет. refund и chargeback присылаем сюда только одобренные: от них монеты уже забираются.
 * chargeback_reverse: спор выигран. refund_rejected: сервис отказал в возврате, о котором просили мы.
 */
export type CoinsEvent = {
  kind: 'coins'
  id: string
  type: 'paid' | 'refund' | 'chargeback' | 'chargeback_reverse' | 'refund_rejected'
  at: Date
  checkoutId: string
  transactionId: string
  packId: string
  /** Сумма до налога в сотых долях: у paid вся цена, у остальных то, что вернули. */
  amount: number
  currency: string
  /** Номер возврата или спора. Нужен всем, кроме paid. */
  adjustmentId?: string | undefined
}
export type BillingEvent = PlusEvent | CoinsEvent

/** Платёжный сервис. Настоящий добавится отдельным файлом, остальной код о нём не знает. */
export interface PaymentProvider {
  readonly name: string
  readonly plans: PlusPlan[]
  /** Адрес страницы оплаты. */
  createCheckout(checkoutId: string, what: PlusPlanId | CoinPack): Promise<string>
  /**
   * Закрывает страницу, чтобы по двум открытым не списали дважды. Повтор ничего не меняет.
   * false: по ней уже заплатили, уведомление ещё в пути.
   */
  closeCheckout(checkoutId: string): Promise<boolean>
  /** Проверяет подпись по исходному телу. Неверная или испорченное тело: ошибка 4xx. null: событие нам не нужно. */
  parseWebhook(body: Buffer, headers: IncomingHttpHeaders): BillingEvent | null
  /** Адрес страницы, где меняют карту, смотрят чеки и возобновляют подписку. */
  portalUrl(subscriptionId: string): Promise<string>
  /** Отменяет продление. Оплаченный срок остаётся. */
  cancel(subscriptionId: string): Promise<void>
  /**
   * Просит вернуть деньги за набор целиком. Итог придёт уведомлением. false: отказ.
   * Повтор с тем же ключом второго возврата не создаёт. После отказа новая просьба приходит с новым ключом.
   */
  refund(transactionId: string, key: string): Promise<boolean>
  /** Оплата, о которой уведомление могло не дойти. null: ещё не заплатили. */
  findPayment(checkoutId: string): Promise<BillingEvent | null>
  /** Что с подпиской сейчас. Номер события свой у каждого состояния. null: у сервиса ничего нового. */
  findSubscription(subscriptionId: string): Promise<PlusEvent | null>
}

/** Ограничивает ожидание ответа: зависший сервис не должен держать запросы игроков. */
export function limited(provider: PaymentProvider, ms: number): PaymentProvider {
  const wait = async <T>(answer: Promise<T>): Promise<T> => {
    let timer: NodeJS.Timeout | undefined
    const late = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error('Платёжный сервис не ответил вовремя')), ms)
    })
    try {
      return await Promise.race([answer, late])
    } finally {
      clearTimeout(timer)
    }
  }
  return {
    name: provider.name,
    plans: provider.plans,
    parseWebhook: (...args) => provider.parseWebhook(...args),
    createCheckout: (...args) => wait(provider.createCheckout(...args)),
    closeCheckout: (...args) => wait(provider.closeCheckout(...args)),
    portalUrl: (...args) => wait(provider.portalUrl(...args)),
    cancel: (...args) => wait(provider.cancel(...args)),
    refund: (...args) => wait(provider.refund(...args)),
    findPayment: (...args) => wait(provider.findPayment(...args)),
    findSubscription: (...args) => wait(provider.findSubscription(...args)),
  }
}
