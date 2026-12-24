import type { IncomingHttpHeaders } from 'node:http'
import type { PlusPlan, PlusPlanId } from '@domino/contracts'

/**
 * Уведомление платёжного сервиса в нашем виде.
 * active: оплачено до periodEnd, дальше продлится само. past_due: продлить не вышло.
 * cancelled: доступ до periodEnd, продления не будет. refunded: деньги вернули.
 */
export type BillingEvent = {
  id: string
  type: 'active' | 'past_due' | 'cancelled' | 'refunded'
  /** Когда это случилось у сервиса, а не когда дошло до нас. */
  at: Date
  /** Наш номер оплаты. По нему находим игрока: присланному id игрока верить нельзя. */
  checkoutId: string
  subscriptionId: string
  periodEnd: Date
}

/** Платёжный сервис. Настоящий добавится отдельным файлом, остальной код о нём не знает. */
export interface PaymentProvider {
  readonly name: string
  readonly plans: PlusPlan[]
  /** Адрес страницы оплаты. */
  createCheckout(checkoutId: string, plan: PlusPlanId): Promise<string>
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
}
