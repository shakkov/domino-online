import type { Shop, ShopItem } from '@domino/contracts'
import { Link } from '@tanstack/react-router'
import type { Ref } from 'react'
import { money } from '../../lib/format.ts'
import { Icon } from '../../ui/icons.tsx'
import { ItemThumb, isSet, KIND, type ShopKind } from '../../ui/items.tsx'
import { Coin, FramedAvatar } from '../../ui/ui.tsx'
import { sameItem } from './purchase.ts'

type Props = {
  shop: Shop
  kind: ShopKind
  shown: string
  onPick: (id: string) => void
}

const note = ({ price, level, owned }: ShopItem) => {
  if (price === 0) return 'Бесплатно'
  if (owned) return level ? 'Получен' : 'Куплен'
  if (price !== null) return <Coin size={16}>{money(price)}</Coin>
  return (
    <>
      <Icon name="lock" size={15} />
      Уровень {level}
    </>
  )
}

function Card({ item, shop, kind, shown, onPick }: Props & { item: ShopItem }) {
  return (
    <button type="button" className="fc" aria-pressed={item.id === shown} onClick={() => onPick(item.id)}>
      <ItemThumb kind={kind} id={item.id} />
      {sameItem(shop.goal, item) && (
        <span className="gl">
          <Icon name="flag" size={14} />
          Цель
        </span>
      )}
      <span className="fn">
        {KIND[kind].name(item.id)}
        {item.id === shop.equipped[kind] ? (
          <small className="on">
            <Icon name="check" size={16} />
            {kind === 'background' ? 'На столе' : 'Стоит'}
          </small>
        ) : (
          <small className="num">{note(item)}</small>
        )}
      </span>
    </button>
  )
}

/** Карточки одним рядом: выбор фона в партии. */
export const ItemCards = ({
  items,
  ref,
  ...props
}: Props & { items: ShopItem[]; ref?: Ref<HTMLDivElement> }) => (
  // biome-ignore lint/a11y/useSemanticElements: набор кнопок, а не поля формы
  <div className="fgr" role="group" aria-label="Фоны" ref={ref}>
    {items.map((item) => (
      <Card key={item.id} item={item} {...props} />
    ))}
  </div>
)

const GROUPS: [string, (item: ShopItem) => boolean][] = [
  ['За монеты', (i) => i.price !== null && !isSet(i.id)],
  ['Эксклюзивные', (i) => isSet(i.id)],
  ['За уровень', (i) => i.level !== null],
]

/** Полки одного раздела. Внутри полки порядок сервера. */
export function Shelves({ avatarId, ...props }: Props & { avatarId: number }) {
  const items = props.shop.items.filter((i) => i.kind === props.kind)
  return (
    <div className="fgs">
      {GROUPS.map(([title, fits]) => {
        const here = items.filter(fits)
        if (!here.length) return null
        const rare = here.some((i) => isSet(i.id))
        return (
          <div key={title} className={`col ${rare ? 'exs' : ''}`} style={{ gap: 10 }}>
            <h3>{title}</h3>
            {/* biome-ignore lint/a11y/useSemanticElements: набор кнопок, а не поля формы */}
            <div className="fgr" role="group" aria-label={`${KIND[props.kind].word}: ${title.toLowerCase()}`}>
              {here.map((item) => (
                <Card key={item.id} item={item} {...props} />
              ))}
              {rare && (
                <Link className="fc exl" to="/shop/sets">
                  <span className="row" aria-hidden="true">
                    <FramedAvatar id={avatarId} frame="royal" size={46} />
                  </span>
                  <b>Комплекты</b>
                  <small>Соберите все 4 предмета и получите рамку</small>
                </Link>
              )}
            </div>
          </div>
        )
      })}
    </div>
  )
}
