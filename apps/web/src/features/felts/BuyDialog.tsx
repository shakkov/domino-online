import { useEffect, useRef, useState } from 'react'
import { api, failureOf, queries, queryClient } from '../../lib/api.ts'
import { errorText } from '../../lib/errors.ts'
import { money } from '../../lib/format.ts'
import { toast } from '../../lib/toast.ts'
import { FeltThumb, feltName } from '../../ui/felts.tsx'
import { Icon } from '../../ui/icons.tsx'
import { Alert, Button, Dialog } from '../../ui/ui.tsx'
import { buyFelt, rereadShop } from './purchase.ts'

const CHECK_EVERY = 2_000
/** Сколько узнавать, прошла ли покупка, прежде чем признаться, что не знаем. */
const CHECK_FOR = 10_000

type Step = 'ask' | 'price' | 'check' | 'unsure'
type Props = { id: string; price: number; balance: number; onClose: () => void }

/** Покупка фона: согласие, ожидание и всё, что может пойти не так. */
export function BuyDialog({ id, price: shown, balance, onClose }: Props) {
  const name = `«${feltName(id)}»`
  const [step, setStep] = useState<Step>('ask')
  const [busy, setBusy] = useState(false)
  const [price, setPrice] = useState(shown)
  const [limited, setLimited] = useState(false)
  const open = useRef(true)
  useEffect(() => {
    open.current = true
    return () => {
      open.current = false
    }
  }, [])

  const bought = () => {
    toast('check', `${name} куплен и на столе`)
    if (open.current) onClose()
  }
  const buy = async () => {
    setBusy(true)
    setLimited(false)
    try {
      await buyFelt(id, price)
      bought()
    } catch (e) {
      const failure = failureOf(e)
      if (failure.code === 'PRICE_CHANGED' && failure.price !== undefined) {
        setPrice(failure.price)
        setStep('price')
        rereadShop()
      } else if (failure.code === 'RATE_LIMITED') setLimited(true)
      // Ошибка сервера тоже могла случиться уже после списания.
      else if (failure.code === 'OFFLINE' || failure.code === 'INTERNAL') setStep('check')
      else {
        if (failure.code === 'INSUFFICIENT_FUNDS') toast('alert', `На фон ${name} не хватает монет.`)
        // Фона больше нет или вход закончился: новые данные скажут это сами.
        rereadShop()
        onClose()
      }
    } finally {
      setBusy(false)
    }
  }

  const act = (label: string) => (
    <>
      <div className="acts">
        <button type="button" className="b out" disabled={busy} onClick={onClose}>
          Отмена
        </button>
        <Button busy={busy} busyLabel="Покупаем" onClick={buy}>
          {label}
        </Button>
      </div>
      {limited && <Alert>{errorText('RATE_LIMITED')}</Alert>}
    </>
  )
  if (step === 'check') return <Check id={id} onBought={bought} onTimeout={() => setStep('unsure')} />
  if (step === 'unsure') {
    return (
      <Dialog key="unsure" label="Покупка пока не подтверждена" onClose={busy ? undefined : onClose}>
        <div className="mid col">
          <span style={{ color: 'var(--err)' }}>
            <Icon name="alert" size={64} />
          </span>
          <h2>Покупка пока не подтверждена</h2>
          <p className="mute">
            Не удалось узнать, прошла ли она. Можно повторить: дважды за один фон монеты не спишутся.
          </p>
        </div>
        <Button className="big full" busy={busy} busyLabel="Покупаем" onClick={buy}>
          Повторить
        </Button>
        <button type="button" className="b out full" disabled={busy} onClick={onClose}>
          Позже
        </button>
        {limited && <Alert>{errorText('RATE_LIMITED')}</Alert>}
      </Dialog>
    )
  }
  if (step === 'price') {
    return (
      <Dialog key="price" label="Цена изменилась" onClose={busy ? undefined : onClose}>
        <div className="col" style={{ gap: 8 }}>
          <h2>Цена изменилась</h2>
          <p>
            {name} теперь стоит {money(price)} монет, раньше было {money(shown)}. Монеты не списаны.
          </p>
        </div>
        {act(`Купить за ${money(price)}`)}
      </Dialog>
    )
  }
  return (
    <Dialog key="ask" label="Подтвердить покупку" onClose={busy ? undefined : onClose}>
      <div style={{ maxWidth: 260 }}>
        <FeltThumb id={id} />
      </div>
      <div className="col" style={{ gap: 8 }}>
        <h2>
          Купить {name} за {money(price)} монет?
        </h2>
        <p className="mute">
          Останется {money(Math.max(0, balance - price))}. Фон ваш навсегда, для домино и нард. Вернуть монеты
          нельзя.
        </p>
      </div>
      {act('Купить')}
    </Dialog>
  )
}

/** Ответ на покупку потерялся. Списаны ли монеты, знает только сервер: спрашиваем, пока фон не появится. */
function Check(props: { id: string; onBought: () => void; onTimeout: () => void }) {
  const latest = useRef(props)
  latest.current = props
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>
    let stopped = false
    const ask = async () => {
      const shop = await api.backgrounds().catch(() => null)
      if (stopped) return
      if (shop?.items.some((i) => i.id === latest.current.id && i.owned)) {
        queryClient.setQueryData(queries.backgrounds.queryKey, shop)
        return latest.current.onBought()
      }
      // «Не куплен» ещё не значит «не будет»: сервер мог не успеть закончить.
      timer = setTimeout(ask, CHECK_EVERY)
    }
    timer = setTimeout(ask, 1_000)
    const giveUp = setTimeout(() => latest.current.onTimeout(), CHECK_FOR)
    return () => {
      stopped = true
      clearTimeout(timer)
      clearTimeout(giveUp)
      rereadShop()
      void queryClient.invalidateQueries({ queryKey: ['entries'] })
    }
  }, [])
  return (
    <Dialog key="check" label="Проверяем покупку">
      <div className="mid col" role="status">
        <span className="spin" style={{ width: 48, height: 48, color: 'var(--act)' }} />
        <h2>Проверяем покупку</h2>
        <p className="mute">Не удалось получить ответ. Узнаём, прошла ли покупка.</p>
      </div>
    </Dialog>
  )
}
