import type { Shop, ShopItem } from '@domino/contracts'
import { Link } from '@tanstack/react-router'
import type { Ref } from 'react'
import { lowerFirst, money, monthName } from '../../lib/format.ts'
import { Icon } from '../../ui/icons.tsx'
import { ItemThumb, isSet, KIND, type ShopKind } from '../../ui/items.tsx'
import { RARITY, themeOf } from '../../ui/season.tsx'
import { Coin, FramedAvatar, PlusMark } from '../../ui/ui.tsx'
import { useCost } from '../coins/Cost.tsx'
import { sameItem } from './purchase.ts'

type Props = {
  shop: Shop
  kind: ShopKind
  shown: string
  onPick: (id: string) => void
}

const note = ({ price, level, step, rarity, owned, plus, month }: ShopItem) => {
  if (price === 0) return 'Бесплатно'
  if (owned) return price === null ? 'Получен' : 'Куплен'
  if (price !== null) return <Coin size={16}>{money(price)}</Coin>
  if (month || plus)
    return (
      <>
        <PlusMark size={16} plain />
        {month ? monthName(month) : `Шаг ${step}`}
      </>
    )
  return (
    <>
      <Icon name="lock" size={15} />
      {rarity ? RARITY[rarity] : step ? `Шаг ${step}` : `Уровень ${level}`}
    </>
  )
}

function Card({ item, shop, kind, shown, onPick }: Props & { item: ShopItem }) {
  const cost = useCost()
  const inMoney = item.price && !item.owned ? cost?.of(item.price) : null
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
          <small className={`num ${inMoney ? 'prc' : ''}`}>
            {note(item)}
            {inMoney && <span>{inMoney}</span>}
          </small>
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
  ['За монеты', (i) => i.price !== null && !i.season && !isSet(i.id)],
  ['Эксклюзивные', (i) => isSet(i.id)],
  ['Новинки сезона', (i) => i.price !== null && i.season !== null],
  ['За уровень', (i) => i.level !== null],
  ['Сезон', (i) => i.step !== null && !i.plus],
  ['С подпиской «Дубль+»', (i) => i.plus || i.month !== null],
  ['Из сундука', (i) => i.rarity !== null],
]
/** Пока все предметы полки из одного сезона, называем его. */
const titled = (title: string, items: ShopItem[]) => {
  const names = new Set(items.map((i) => themeOf(i.season)))
  const [name] = names
  return title === 'Сезон' && names.size === 1 && name ? `Сезон «${name}»` : title
}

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
            <h3>{titled(title, here)}</h3>
            {/* biome-ignore lint/a11y/useSemanticElements: набор кнопок, а не поля формы */}
            <div
              className="fgr"
              role="group"
              aria-label={`${KIND[props.kind].word}: ${lowerFirst(titled(title, here))}`}
            >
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
