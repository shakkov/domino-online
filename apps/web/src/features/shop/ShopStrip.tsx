import type { Goal } from '@domino/contracts'
import { useQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { queries } from '../../lib/api.ts'
import { coins, money } from '../../lib/format.ts'
import { FeltThumb, fullName, ItemPicture, SHELF, type ShopKind } from '../../ui/items.tsx'
import { Bar } from '../../ui/ui.tsx'

const MANY: [ShopKind, string][] = [
  ['background', 'фоны'],
  ['tile', 'кости'],
  ['checkers', 'шашки'],
  ['dice', 'кубики'],
]
const list = (words: string[]) => {
  const text = words.length > 1 ? `${words.slice(0, -1).join(', ')} и ${words.at(-1)}` : (words[0] ?? '')
  return text.charAt(0).toUpperCase() + text.slice(1)
}

/** Полоса в лобби: что ещё можно купить. Купленное, бесплатное и то, что дают за уровень, не считает. */
export function ShopStrip() {
  const { data, isPending } = useQuery(queries.shop)
  if (isPending) return <StripWait />
  if (data?.goal) return <GoalStrip {...data.goal} />
  const left = (data?.items ?? []).filter((i) => !i.owned && i.price)
  const kinds = MANY.filter(([kind]) => left.some((i) => i.kind === kind)).map(([, word]) => word)
  if (!kinds.length) return null
  const cheapest = Math.min(...left.map((i) => i.price ?? 0))
  const felts = left.filter((i) => i.kind === 'background').sort((a, b) => (b.price ?? 0) - (a.price ?? 0))
  return (
    <Link className="pro" to="/shop">
      <Content ids={felts.slice(0, 3).map((i) => i.id)} note={`${list(kinds)}, от ${coins(cheapest)}`} />
    </Link>
  )
}

/** Предмет, на который игрок копит. */
function GoalStrip({ kind, id, price }: Goal) {
  const balance = useQuery(queries.me).data?.balance ?? 0
  const left = price - balance
  return (
    <Link className="pro gol" to={SHELF[kind as ShopKind] ?? '/shop'} search={{ item: id }}>
      <span className="gp" aria-hidden="true">
        <ItemPicture kind={kind} id={id} />
      </span>
      <span className="px">
        <b>{fullName({ kind, id })}</b>
        <Bar value={Math.min(balance, price)} max={price} label="Накоплено на цель" />
        <span className="mute num">
          {left > 0 ? `Накоплено ${money(balance)}, осталось ${money(left)}` : 'Можно купить'}
        </span>
      </span>
      <span className="b sec pb">Открыть</span>
    </Link>
  )
}

/** Место под полосу, чтобы карточки ниже не прыгали: то же содержимое, только невидимое. */
export const StripWait = () => (
  <div className="pro wait" aria-hidden="true">
    <Content ids={['dusk', 'dusk', 'dusk']} note="Фоны, кости, шашки и кубики, от 4 000 монет" />
  </div>
)

const Content = ({ ids, note }: { ids: string[]; note: string }) => (
  <>
    {ids.length > 0 && (
      <span className="pt" aria-hidden="true">
        {ids.map((id, i) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: порядок миниатюр не меняется
          <FeltThumb key={i} id={id} />
        ))}
      </span>
    )}
    <span className="px">
      <b>Украсьте свой стол</b>
      <span className="mute">{note}</span>
    </span>
    <span className="b sec pb">В магазин</span>
  </>
)
