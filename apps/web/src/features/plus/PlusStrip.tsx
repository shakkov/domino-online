import type { Me, PlusPlan } from '@domino/contracts'
import { useQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { queries } from '../../lib/api.ts'
import { plural } from '../../lib/format.ts'
import { plusSeen, pricesSeen } from '../../lib/session.ts'
import { Ghost } from '../../ui/Ghost.tsx'
import { Icon } from '../../ui/icons.tsx'
import { PlusMark } from '../../ui/ui.tsx'
import { price } from './plus.ts'

/** Самая низкая цена за месяц. null: оплата закрыта. */
export function monthly(plans: PlusPlan[] | undefined): string | null {
  const [best] = (plans ?? [])
    .map(({ id, amount, currency }) => ({ amount: id === 'year' ? amount / 12 : amount, currency }))
    .sort((a, b) => a.amount - b.amount)
  return best ? price(best.amount, best.currency) : null
}

/** «Дубль+» в лобби: что даёт подписка, а подписчику сколько осталось разборов. */
export function PlusStrip({ me }: { me: Me }) {
  const { data, isPending } = useQuery(queries.plus)
  if (me.plus.active) {
    return isPending ? <PlusStripWait /> : <Works left={data?.quota?.left} />
  }
  if (isPending) return <PlusStripWait />
  const cost = monthly(data?.plans)
  return (
    <Link className="plg" to="/plus">
      <Content soon={!cost} />
      {cost && (
        <span className="plc">
          <small>от</small> {cost} <small>в месяц</small>
        </span>
      )}
      <span className="b lt">{cost ? 'Подключить' : 'Что входит'}</span>
    </Link>
  )
}

/** Полоса подписчика. */
const Works = ({ left }: { left: number | undefined }) => (
  <Link className="plo" to="/plus">
    <PlusMark size={34} plain />
    <span>
      <b>Дубль+ работает</b>
      <span className="mute sm">
        {left === undefined
          ? 'Рекламы нет'
          : `Сегодня ${plural(left, 'остался', 'осталось', 'осталось')} ${left} ${plural(left, 'разбор', 'разбора', 'разборов')}`}
      </span>
    </span>
    <span className="b sec">Открыть</span>
  </Link>
)

export const PlusStripWait = () => (
  <Ghost>
    {plusSeen.get() ? (
      <Works left={20} />
    ) : (
      <div className="plg">
        <Content soon={!pricesSeen.get()} />
        {pricesSeen.get() && (
          <span className="plc">
            <small>от</small> 2,08 $ <small>в месяц</small>
          </span>
        )}
        <span className="b lt">Что входит</span>
      </div>
    )}
  </Ghost>
)

const Content = ({ soon }: { soon?: boolean }) => (
  <>
    <PlusMark size={52} plain />
    <span className="plx">
      <b>
        Играйте без рекламы с «Дубль+»
        {soon && (
          <>
            {' '}
            <span className="tag pls">Скоро</span>
          </>
        )}
      </b>
      <span className="plw">
        {['20 разборов партий в день', 'Новый скин каждый месяц'].map((text) => (
          <span key={text}>
            <Icon name="check" size={18} />
            {text}
          </span>
        ))}
      </span>
    </span>
  </>
)
