import { useQuery } from '@tanstack/react-query'
import { queries } from '../../lib/api.ts'
import { money } from '../../lib/format.ts'
import { price } from '../plus/plus.ts'
import { packOf } from './coins.ts'

/** По цене самого маленького набора считаем, сколько примерно стоят монеты. */
const BASE = 'coins_8k'

/** null: монеты сейчас не продаются, и цен в деньгах нет нигде. */
export function useCost() {
  const { data } = useQuery(queries.coins)
  const pack = data?.available ? packOf(data, BASE) : undefined
  if (!pack) return null
  return {
    of: (coins: number) => `≈ ${price(Math.round((coins * pack.amount) / pack.coins), pack.currency)}`,
    pack: `по набору ${money(pack.coins)} монет за ${price(pack.amount, pack.currency)}`,
  }
}

/** Под ценой в монетах. */
export function Cost({ coins }: { coins: number | null }) {
  const cost = useCost()
  return cost && coins ? <small className="mny num">{cost.of(coins)}</small> : null
}

/** Один раз на экране, где есть цены в деньгах. */
export function CostNote() {
  const cost = useCost()
  return cost && <p className="mute sm">Цена в деньгах примерная, {cost.pack}.</p>
}
