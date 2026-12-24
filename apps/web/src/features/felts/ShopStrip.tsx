import { useQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { queries } from '../../lib/api.ts'
import { coins, plural } from '../../lib/format.ts'
import { FeltThumb } from '../../ui/felts.tsx'

const COUNT = ['', 'Один', 'Два', 'Три', 'Четыре', 'Пять', 'Шесть', 'Семь', 'Восемь', 'Девять', 'Десять']

/** Полоса в лобби: какие фоны ещё можно купить. Купленных и бесплатных не считает. */
export function ShopStrip() {
  const { data, isPending } = useQuery(queries.backgrounds)
  if (isPending) return <StripWait />
  const left = (data?.items ?? []).filter((i) => !i.owned && i.price > 0).sort((a, b) => b.price - a.price)
  const cheapest = left.at(-1)
  if (!cheapest) return null
  const n = left.length
  return (
    <Link className="pro" to="/shop">
      <Content
        ids={left.slice(0, 3).map((i) => i.id)}
        note={`${COUNT[n] ?? n} ${plural(n, 'фон', 'фона', 'фонов')}${n === 1 ? ' за ' : ', от '}${coins(cheapest.price)}`}
      />
    </Link>
  )
}

/** Место под полосу, чтобы карточки ниже не прыгали: то же содержимое, только невидимое. */
export const StripWait = () => (
  <div className="pro wait" aria-hidden="true">
    <Content ids={['dusk', 'dusk', 'dusk']} note="Шесть фонов, от 300 монет" />
  </div>
)

const Content = ({ ids, note }: { ids: string[]; note: string }) => (
  <>
    <span className="pt" aria-hidden="true">
      {ids.map((id, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: порядок миниатюр не меняется
        <FeltThumb key={i} id={id} />
      ))}
    </span>
    <span className="px">
      <b>Смените фон стола</b>
      <span className="mute">{note}</span>
    </span>
    <span className="b sec pb">В магазин</span>
  </>
)
