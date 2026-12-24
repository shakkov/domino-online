import { useQuery } from '@tanstack/react-query'
import { useEffect, useRef, useState } from 'react'
import { queries } from '../../lib/api.ts'
import { textOf } from '../../lib/errors.ts'
import { coinsLack, money } from '../../lib/format.ts'
import { feltName } from '../../ui/felts.tsx'
import { Icon } from '../../ui/icons.tsx'
import { LoadError, Skeleton } from '../../ui/ui.tsx'
import { BuyDialog } from './BuyDialog.tsx'
import { FeltCards } from './FeltCards.tsx'
import { useFeltChoice } from './purchase.ts'

type Props = {
  /** Некупленный фон, который игрок примеряет на своём столе. */
  trying: string | null
  onTry: (id: string | null) => void
  onClose: () => void
}

/** Выбор фона прямо в партии. Не модальное: часы идут, и ходить можно не закрывая. */
export function FeltPanel({ trying, onTry, onClose }: Props) {
  const me = useQuery(queries.me).data
  const shop = useQuery(queries.backgrounds)
  const choose = useFeltChoice()
  const [buying, setBuying] = useState(false)
  const cards = useRef<HTMLDivElement>(null)
  const close = useRef<HTMLButtonElement>(null)
  const loaded = shop.data !== undefined
  const balance = me?.balance ?? 0
  const item = shop.data?.items.find((i) => i.id === trying && !i.owned)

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
          <FeltCards
            ref={cards}
            shop={shop.data}
            shown={item?.id ?? shop.data.selected}
            onPick={(id) => {
              const owned = shop.data.items.find((i) => i.id === id)?.owned
              onTry(owned ? null : id)
              if (owned && id !== shop.data.selected) choose.mutate(id)
            }}
          />
        ) : shop.isError ? (
          <LoadError text={textOf(shop.error)} onRetry={() => shop.refetch()} />
        ) : (
          <Skeleton height={130} radius={18} />
        )}
        {item &&
          (balance < item.price ? (
            <p role="status" style={{ fontWeight: 600 }}>
              Не хватает {coinsLack(item.price - balance)}
            </p>
          ) : (
            <button type="button" className="b full" onClick={() => setBuying(true)}>
              Купить «{feltName(item.id)}» за {money(item.price)}
            </button>
          ))}
        <p className="mute sm">
          {item
            ? 'Пока это предпросмотр. Закроете без покупки, вернётся прежний фон.'
            : 'Соперник видит свой фон. Время хода идёт.'}
        </p>
      </div>
      {buying && trying && (
        <Buying id={trying} price={item?.price} balance={balance} onClose={() => setBuying(false)} />
      )}
    </div>
  )
}

/** Цена и остаток на миг покупки: после неё фон уже куплен, а окно ещё не закрылось. */
function Buying({ price, ...rest }: { id: string; price?: number; balance: number; onClose: () => void }) {
  const [first] = useState({ price: price ?? 0, balance: rest.balance })
  return <BuyDialog {...rest} {...first} />
}
