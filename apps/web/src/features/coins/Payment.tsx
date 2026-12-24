import { useQuery } from '@tanstack/react-query'
import { useNavigate } from '@tanstack/react-router'
import { useEffect, useState } from 'react'
import { queries } from '../../lib/api.ts'
import { money } from '../../lib/format.ts'
import { paidPack } from '../../lib/session.ts'
import { Icon } from '../../ui/icons.tsx'
import { Dialog } from '../../ui/ui.tsx'
import { boughtNow, coinsChanged, packOf } from './coins.ts'
import { BuyPack, PackArt } from './Packs.tsx'

/** Как часто спрашиваем о подтверждении, если уведомление потерялось. */
const ASK_EVERY = 3_000

/** Возвращение со страницы оплаты. Монеты даёт только ответ сервера, а не этот адрес. */
export function CoinsPayment({ payment }: { payment: 'done' | 'failed' }) {
  const navigate = useNavigate()
  const { data } = useQuery(queries.coins)
  const [again, setAgain] = useState(false)
  const close = () => void navigate({ to: '/wallet', search: {}, replace: true, resetScroll: false })
  const bought = boughtNow(data)
  const known = paidPack.get()
  const waiting = payment === 'done' && known !== null && data !== undefined && !bought
  useEffect(() => {
    const paid = paidPack.get()
    if (!waiting || !paid) return
    paidPack.set({ ...paid, returned: true })
    const timer = setInterval(coinsChanged, ASK_EVERY)
    return () => clearInterval(timer)
  }, [waiting])

  if (payment === 'failed') {
    const pack = packOf(data, known?.packId)
    if (again && pack) return <BuyPack pack={pack} onClose={close} />
    return (
      <Dialog key="failed" label="Оплата не прошла" onClose={close}>
        <div className="mid col">
          <span style={{ color: 'var(--err)' }}>
            <Icon name="alert" size={56} />
          </span>
          <h2>Оплата не прошла</h2>
          <p className="mute">Деньги не списаны. Попробуйте ещё раз или другую карту.</p>
        </div>
        {pack && (
          <button type="button" className="b big full" onClick={() => setAgain(true)}>
            Повторить
          </button>
        )}
        <button type="button" className="b out full" onClick={close}>
          Не сейчас
        </button>
      </Dialog>
    )
  }
  if (bought) {
    const finish = () => {
      paidPack.set(null)
      close()
    }
    if (!bought.coins)
      return (
        <Dialog key="wrong" label="Монеты не зачислены" onClose={finish}>
          <div className="mid col">
            <span style={{ color: 'var(--err)' }}>
              <Icon name="alert" size={56} />
            </span>
            <h2>Монеты не зачислены</h2>
            <p className="mute">
              {bought.status === 'refunded'
                ? 'Оплата не совпала с ценой набора. Деньги возвращены.'
                : 'Оплата не совпала с ценой набора. Мы попросили сервис оплаты вернуть деньги.'}
            </p>
          </div>
          <button type="button" className="b out full" onClick={finish}>
            Закрыть
          </button>
        </Dialog>
      )
    return (
      <Dialog key="done" label="Монеты зачислены" onClose={finish}>
        <div className="mid col">
          <PackArt id={bought.packId} width={152} />
          <div role="status">
            <h2>+{money(bought.coins)} монет</h2>
          </div>
          <p className="mute">Они уже на счёте.</p>
        </div>
        <button
          type="button"
          className="b big full"
          onClick={() => {
            paidPack.set(null)
            void navigate({ to: '/shop', replace: true })
          }}
        >
          В магазин
        </button>
        <button type="button" className="b out full" onClick={finish}>
          Остаться в кошельке
        </button>
      </Dialog>
    )
  }
  if (!waiting) return null
  return (
    <Dialog key="wait" label="Ждём оплату" onClose={close}>
      <div className="mid col">
        <span className="spin dk" aria-hidden="true" />
        <div role="status">
          <h2>Ждём подтверждение оплаты</h2>
        </div>
        <p className="mute">Монеты придут, как только оплата подтвердится. Окно можно закрыть.</p>
      </div>
      <button type="button" className="b out full" onClick={close}>
        Закрыть
      </button>
    </Dialog>
  )
}
