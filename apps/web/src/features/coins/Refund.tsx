import { COINS_REFUND_DAYS, type CoinPurchase } from '@domino/contracts'
import { useMutation, useQuery } from '@tanstack/react-query'
import { type ReactNode, useEffect } from 'react'
import { create } from 'zustand'
import { api, failureOf, queries, queryClient } from '../../lib/api.ts'
import { textOf } from '../../lib/errors.ts'
import { money, shortDay } from '../../lib/format.ts'
import { toast } from '../../lib/toast.ts'
import { Icon } from '../../ui/icons.tsx'
import { Alert, Button, Dialog } from '../../ui/ui.tsx'
import { price } from '../plus/plus.ts'
import { coinsChanged, rereadCoins } from './coins.ts'

/** Как часто спрашиваем об ответе сервиса, если уведомление потерялось. */
const ASK_EVERY = 5_000

/** Покупка в открытом окне возврата. asked: просьбу уже отправили, «оплачено» теперь значит отказ. */
type Open = { id: string; asked: boolean }
export const useRefund = create<{ open: Open | null }>()(() => ({ open: null }))
const show = (open: Open | null) => useRefund.setState({ open })
export const closeRefund = () => show(null)
/** Чей ответ игрок уже видел в окне. Уведомление о нём может прийти позже, и окно не должно открыться снова. */
let seen: string | null = null
export function askRefund(id: string) {
  show({ id, asked: false })
  // Срок мог выйти, пока страница открыта.
  rereadCoins()
}

/** Сервис ответил. Окно показываем поверх кошелька или там, где игрок этого ответа ждёт. */
export async function refundAnswered(id: string, approved: boolean) {
  coinsChanged()
  await queryClient.fetchQuery({ ...queries.coins, staleTime: 0 }).catch(() => null)
  if (seen === id) return
  const { open } = useRefund.getState()
  const free = location.pathname === '/wallet' && !new URLSearchParams(location.search).has('payment')
  if (open ? open.id === id : free) return show({ id, asked: true })
  if (approved) toast('check', 'Возврат одобрен')
  else toast('undo', 'Возврат не прошёл, монеты на счёте')
}

const sumOf = (p: CoinPurchase) => price(p.amount, p.currency)

export function Refund() {
  const { open } = useRefund()
  const me = useQuery(queries.me).data
  const { data } = useQuery({
    ...queries.coins,
    refetchInterval: ({ state }) =>
      state.data?.purchases.some((p) => p.id === open?.id && p.status === 'refunding') ? ASK_EVERY : false,
  })
  const ask = useMutation({
    mutationFn: (id: string) => {
      seen = null
      return api.refundCoins(id)
    },
    onSuccess: (info, id) => {
      queryClient.setQueryData(queries.coins.queryKey, info)
      if (useRefund.getState().open?.id === id) show({ id, asked: true })
      coinsChanged()
    },
    // Прошла ли просьба и почему нельзя, скажут свежие данные.
    onError: () => coinsChanged(),
  })
  const purchase = data?.purchases.find((p) => p.id === open?.id)
  const answered = purchase?.status === 'refunded' || (purchase?.status === 'paid' && open?.asked)
  useEffect(() => {
    if (answered && open) seen = open.id
  }, [answered, open])
  if (!open || !purchase) return null
  const { id, coins, status, refundUntil, refundable, paidAt } = purchase
  const sum = sumOf(purchase)
  const pack = `${money(coins)} монет`

  if (status === 'refunding')
    return (
      <Dialog key="wait" label="Ждём ответ сервиса" onClose={closeRefund}>
        <div className="mid col">
          <span className="spin dk" aria-hidden="true" />
          <div role="status">
            <h2>Ждём ответ платёжного сервиса</h2>
          </div>
          <p className="mute">
            Монеты списаны. Если сервис откажет, они вернутся на счёт. Окно можно закрыть.
          </p>
        </div>
        <Close />
      </Dialog>
    )
  if (status === 'refunded')
    return (
      <Dialog key="ok" label="Возврат одобрен" onClose={closeRefund}>
        <div className="mid col">
          <span style={{ color: 'var(--turq)' }}>
            <Icon name="check" size={64} />
          </span>
          <div role="status">
            <h2>Возврат одобрен</h2>
          </div>
          <p className="mute">{sum} придут тем же способом, которым вы платили. Срок зависит от банка.</p>
        </div>
        <button type="button" className="b big full" onClick={closeRefund}>
          Понятно
        </button>
      </Dialog>
    )
  if (status !== 'paid')
    return (
      <Refusal title="Эту покупку вернуть нельзя">
        {status === 'disputed'
          ? 'По этой оплате идёт спор с банком. Дождитесь его ответа.'
          : 'Часть денег за неё уже вернули.'}
      </Refusal>
    )
  if (open.asked)
    return (
      <Refusal
        title="Вернуть деньги не получилось"
        action={
          refundUntil && (
            <button type="button" className="b big full" onClick={() => askRefund(id)}>
              Попросить снова
            </button>
          )
        }
      >
        Платёжный сервис отказал. {pack} снова на счёте.
        {refundUntil && ` Попросить ещё раз можно до ${shortDay(refundUntil)}.`}
      </Refusal>
    )
  if (!refundUntil)
    return (
      <Refusal title="Срок возврата прошёл">
        Деньги за монеты можно вернуть в течение {COINS_REFUND_DAYS} дней после покупки. Эта покупка от{' '}
        {shortDay(paidAt)}.
      </Refusal>
    )
  if (!refundable)
    return (
      <Refusal title="Эту покупку вернуть нельзя">
        После неё на счёте было меньше {pack}, значит часть набора потрачена или проиграна.
      </Refusal>
    )
  const known = ask.isError && ['REFUND_LATE', 'REFUND_SPENT'].includes(failureOf(ask.error).code)
  return (
    <Dialog key="ask" label="Вернуть деньги" onClose={ask.isPending ? undefined : closeRefund}>
      <div className="col" style={{ gap: 8 }}>
        <h2>Вернуть {sum}?</h2>
        <p>
          С баланса сразу спишутся {pack}, останется {money(Math.max(0, (me?.balance ?? 0) - coins))}.
        </p>
        <p className="mute">Деньги придут тем же способом, которым вы платили.</p>
      </div>
      {ask.isError && !known && <Alert>{textOf(ask.error)}</Alert>}
      <div className="acts">
        <button type="button" className="b out" disabled={ask.isPending} onClick={closeRefund}>
          Оставить монеты
        </button>
        <Button busy={ask.isPending || known} busyLabel="Отправляем" onClick={() => ask.mutate(id)}>
          Вернуть деньги
        </Button>
      </div>
    </Dialog>
  )
}

const Close = () => (
  <button type="button" className="b out full" onClick={closeRefund}>
    Закрыть
  </button>
)

const Refusal = (props: { title: string; action?: ReactNode; children: ReactNode }) => (
  <Dialog key={props.title} label={props.title} onClose={closeRefund}>
    <div className="mid col">
      <span style={{ color: 'var(--act)' }}>
        <Icon name="alert" size={64} />
      </span>
      <div role="status">
        <h2>{props.title}</h2>
      </div>
      <p className="mute">{props.children}</p>
    </div>
    {props.action}
    <Close />
  </Dialog>
)

/** Под покупкой в истории: вернуть деньги, пока не вышел срок. */
export function RefundLink({ id }: { id: string }) {
  const purchase = useQuery(queries.coins).data?.purchases.find((p) => p.id === id)
  if (purchase?.status === 'disputed') return <div className="mute sm">Спор с банком</div>
  if (!purchase?.refundUntil) return null
  return (
    <button type="button" className="link rfl" onClick={() => askRefund(id)}>
      Вернуть деньги до {shortDay(purchase.refundUntil)}
    </button>
  )
}
