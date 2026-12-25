import { useQuery } from '@tanstack/react-query'
import { useEffect, useRef, useState } from 'react'
import { queries } from '../../lib/api.ts'
import { textOf } from '../../lib/errors.ts'
import { coinsLack, money } from '../../lib/format.ts'
import { SHOP } from '../../lib/samples.ts'
import { Ghost } from '../../ui/Ghost.tsx'
import { Icon } from '../../ui/icons.tsx'
import { KIND } from '../../ui/items.tsx'
import { LoadError } from '../../ui/ui.tsx'
import { useCost } from '../coins/Cost.tsx'
import { BuyDialog } from './BuyDialog.tsx'
import { ItemCards } from './ItemCards.tsx'
import { useEquip } from './purchase.ts'

/** Дороже этого фоны в партии не предлагаем: их выбирают в магазине. */
const CHEAP = 7_000

type Props = {
  /** Некупленный фон, который игрок примеряет на своём столе. */
  trying: string | null
  onTry: (id: string | null) => void
  onClose: () => void
}

/** Выбор фона прямо в партии. Не модальное: часы идут, и ходить можно не закрывая. */
export function FeltPanel({ trying, onTry, onClose }: Props) {
  const me = useQuery(queries.me).data
  const shop = useQuery(queries.shop)
  const choose = useEquip()
  const [buying, setBuying] = useState(false)
  const cost = useCost()
  const cards = useRef<HTMLDivElement>(null)
  const close = useRef<HTMLButtonElement>(null)
  const loaded = shop.data !== undefined
  const balance = me?.balance ?? 0
  const felts = shop.data?.items.filter((i) => i.kind === 'background')
  const onTable = shop.data?.equipped.background
  const item = felts?.find((i) => i.id === trying && !i.owned)
  const price = item?.price ?? 0

  useEffect(() => close.current?.focus({ preventScroll: true }), [])
  // На телефоне ряд прокручивается вбок, и выбранный фон мог остаться за краем.
  useEffect(() => {
    const row = cards.current
    const card = row?.querySelector<HTMLElement>('[aria-pressed="true"]')
    if (loaded && row && card) row.scrollLeft = card.offsetLeft - (row.clientWidth - card.offsetWidth) / 2
  }, [loaded])

  return (
    <div className="ov fo">
      <div
        className="dlg"
        role="dialog"
        aria-label="Фон стола"
        onKeyDown={(e) => {
          if (e.key === 'Escape' && !buying) onClose()
        }}
      >
        <div className="row sp">
          <h2>Фон стола</h2>
          <button ref={close} className="ib" type="button" aria-label="Закрыть" onClick={onClose}>
            <Icon name="x" />
          </button>
        </div>
        {shop.data ? (
          <ItemCards
            kind="background"
            items={felts?.filter((i) => i.owned || (i.price !== null && i.price <= CHEAP)) ?? []}
            ref={cards}
            shop={shop.data}
            shown={item?.id ?? shop.data.equipped.background}
            onPick={(id) => {
              const owned = felts?.find((i) => i.id === id)?.owned
              onTry(owned ? null : id)
              if (owned && id !== onTable) choose.mutate({ kind: 'background', id })
            }}
          />
        ) : shop.isError ? (
          <LoadError text={textOf(shop.error)} onRetry={() => shop.refetch()} />
        ) : (
          <Ghost>
            <ItemCards
              kind="background"
              items={SHOP.items.filter((i) => i.kind === 'background').slice(0, 6)}
              shop={SHOP}
              shown=""
              onPick={() => {}}
            />
          </Ghost>
        )}
        {item &&
          (balance < price ? (
            <p role="status" style={{ fontWeight: 600 }}>
              Не хватает {coinsLack(price - balance)}
            </p>
          ) : me?.coinDebt ? (
            <p role="status" style={{ fontWeight: 600 }}>
              Сначала погасите долг в кошельке
            </p>
          ) : (
            <button type="button" className="b full" onClick={() => setBuying(true)}>
              Купить «{KIND.background.name(item.id)}» за {money(price)}
            </button>
          ))}
        {item && cost && (
          <p className="sm num" style={{ textAlign: 'center' }}>
            {cost.of(price)} {cost.pack}
          </p>
        )}
        <p className="mute sm">
          {item
            ? 'Пока это предпросмотр. Закроете без покупки, вернётся прежний фон.'
            : 'Соперник видит свой фон. Время хода идёт.'}
        </p>
      </div>
      {buying && trying && (
        <Buying id={trying} price={price} balance={balance} onClose={() => setBuying(false)} />
      )}
    </div>
  )
}

/** Цена и остаток на миг покупки: после неё фон уже куплен, а окно ещё не закрылось. */
function Buying({ price, ...rest }: { id: string; price: number; balance: number; onClose: () => void }) {
  const [first] = useState({ price, balance: rest.balance })
  return <BuyDialog kind="background" playing {...rest} {...first} />
}
