import type { Backgrounds } from '@domino/contracts'
import type { Ref } from 'react'
import { money } from '../../lib/format.ts'
import { FeltThumb, feltName } from '../../ui/felts.tsx'
import { Icon } from '../../ui/icons.tsx'
import { Coin } from '../../ui/ui.tsx'

type Props = { shop: Backgrounds; shown: string; onPick: (id: string) => void; ref?: Ref<HTMLDivElement> }

/** Карточки фонов в порядке сервера. shown: тот, что сейчас виден на столе. */
export function FeltCards({ shop, shown, onPick, ref }: Props) {
  return (
    // biome-ignore lint/a11y/useSemanticElements: набор кнопок, а не поля формы
    <div className="fgr" role="group" aria-label="Все фоны" ref={ref}>
      {shop.items.map(({ id, price, owned }) => (
        <button key={id} type="button" className="fc" aria-pressed={id === shown} onClick={() => onPick(id)}>
          <FeltThumb id={id} />
          <span className="fn">
            {feltName(id)}
            {id === shop.selected ? (
              <small className="on">
                <Icon name="check" size={16} />
                На столе
              </small>
            ) : (
              <small>
                {price === 0 ? 'Бесплатно' : owned ? 'Куплен' : <Coin size={16}>{money(price)}</Coin>}
              </small>
            )}
          </span>
        </button>
      ))}
    </div>
  )
}
