import { useQuery } from '@tanstack/react-query'
import { useEffect, useRef, useState } from 'react'
import { api, failureOf, queries, queryClient } from '../../lib/api.ts'
import { errorText } from '../../lib/errors.ts'
import { money } from '../../lib/format.ts'
import { toast } from '../../lib/toast.ts'
import { Icon } from '../../ui/icons.tsx'
import { fullName, ItemThumb, KIND, type ShopKind } from '../../ui/items.tsx'
import { Alert, Button, Dialog, FramedAvatar } from '../../ui/ui.tsx'
import { useCost } from '../coins/Cost.tsx'
import { useHoldToasts } from '../progress/rewards.ts'
import { bought, buyItem, rereadShop, useEquip } from './purchase.ts'

const CHECK_EVERY = 2_000
/** Сколько узнавать, прошла ли покупка, прежде чем признаться, что не знаем. */
const CHECK_FOR = 10_000

type Step = 'ask' | 'price' | 'check' | 'unsure' | 'set'
type Props = {
  kind: ShopKind
  id: string
  price: number
  balance: number
  /** Идёт партия: о собранном комплекте говорим уведомлением, а не окном. */
  playing?: boolean
  onClose: () => void
}

/** Покупка фона или скина: согласие, ожидание и всё, что может пойти не так. */
export function BuyDialog({ kind, id, price: shown, balance, playing, onClose }: Props) {
  // За покупку может прийти достижение: покажем его, когда окно закроется.
  useHoldToasts(true)
  const name = `«${KIND[kind].name(id)}»`
  const felt = kind === 'background'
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

  const done = (whole: boolean) => {
    if (whole && open.current && !playing) return setStep('set')
    if (whole) toast('check', `Комплект ${name} собран, рамка ваша`)
    else
      toast('check', felt ? `${name} куплен и на столе` : `${fullName({ kind, id })} куплены и уже на столе`)
    if (open.current) onClose()
  }
  const buy = async () => {
    setBusy(true)
    setLimited(false)
    try {
      done(await buyItem(kind, id, price))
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
        if (failure.code === 'INSUFFICIENT_FUNDS') toast('alert', `На ${name} не хватает монет.`)
        if (failure.code === 'COINS_DEBT') {
          toast('alert', errorText('COINS_DEBT'))
          void queryClient.invalidateQueries({ queryKey: queries.me.queryKey })
        }
        // Предмета больше нет или вход закончился: новые данные скажут это сами.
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
  if (step === 'check')
    return <Check kind={kind} id={id} onBought={done} onTimeout={() => setStep('unsure')} />
  if (step === 'set') return <SetDone id={id} onClose={onClose} />
  if (step === 'unsure') {
    return (
      <Dialog key="unsure" label="Покупка пока не подтверждена" onClose={busy ? undefined : onClose}>
        <div className="mid col">
          <span style={{ color: 'var(--err)' }}>
            <Icon name="alert" size={64} />
          </span>
          <h2>Покупка пока не подтверждена</h2>
          <p className="mute">
            Не удалось узнать, прошла ли она. Можно повторить: дважды за одну покупку монеты не спишутся.
          </p>
          <InMoney coins={price} />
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
          <InMoney coins={price} />
        </div>
        {act(`Купить за ${money(price)}`)}
      </Dialog>
    )
  }
  return (
    <Dialog key="ask" label="Подтвердить покупку" onClose={busy ? undefined : onClose}>
      <div style={{ maxWidth: 260 }}>
        <ItemThumb kind={kind} id={id} />
      </div>
      <div className="col" style={{ gap: 8 }}>
        <h2>
          Купить {name} за {money(price)} монет?
        </h2>
        <InMoney coins={price} />
        <p className="mute">
          Останется {money(Math.max(0, balance - price))}.{' '}
          {felt ? 'Фон ваш навсегда, для домино и нард.' : 'Скин ваш навсегда, его увидит и соперник.'}{' '}
          Вернуть монеты нельзя.
        </p>
      </div>
      {act('Купить')}
    </Dialog>
  )
}

function InMoney({ coins }: { coins: number }) {
  const cost = useCost()
  return (
    cost && (
      <p>
        <b className="num">{cost.of(coins)}</b> <span className="mute sm">{cost.pack}</span>
      </p>
    )
  )
}

/** Ответ на покупку потерялся. Списаны ли монеты, знает только сервер: спрашиваем, пока покупка не появится. */
function Check(props: {
  kind: ShopKind
  id: string
  onBought: (whole: boolean) => void
  onTimeout: () => void
}) {
  const latest = useRef(props)
  latest.current = props
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>
    let stopped = false
    const ask = async () => {
      const shop = await api.shop().catch(() => null)
      if (stopped) return
      const { kind, id } = latest.current
      if (shop?.items.some((i) => i.kind === kind && i.id === id && i.owned)) {
        queryClient.setQueryData(queries.shop.queryKey, shop)
        return latest.current.onBought(bought(kind, id, { equipped: shop.equipped }))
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

/** Куплен последний предмет комплекта: сервер уже выдал рамку. */
function SetDone({ id, onClose }: { id: string; onClose: () => void }) {
  const me = useQuery(queries.me).data
  const equip = useEquip()
  return (
    <Dialog key="set" label="Комплект собран" onClose={onClose}>
      <div className="mid col" style={{ gap: 14 }}>
        <span className="up">
          <FramedAvatar id={me?.avatarId ?? 0} frame={id} size={132} />
        </span>
        <h1>Комплект собран</h1>
        <p className="mute">Рамка «{KIND.frame.name(id)}» теперь ваша. Её увидят соперники.</p>
      </div>
      <Button
        className="big full"
        onClick={() => {
          equip.mutate({ kind: 'frame', id })
          onClose()
        }}
      >
        Поставить рамку
      </Button>
      <button type="button" className="b out full" onClick={onClose}>
        Позже
      </button>
    </Dialog>
  )
}
