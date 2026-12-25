import { useQuery } from '@tanstack/react-query'
import { useEffect } from 'react'
import { queries } from '../../lib/api.ts'
import { money } from '../../lib/format.ts'
import { COINS } from '../../lib/samples.ts'
import { pricesSeen } from '../../lib/session.ts'
import { useSample } from '../../ui/Ghost.tsx'
import { price } from '../plus/plus.ts'
import { packOf } from './coins.ts'

/** По цене самого маленького набора считаем, сколько примерно стоят монеты. */
const BASE = 'coins_8k'

/** null: монеты сейчас не продаются, и цен в деньгах нет нигде. */
export function useCost() {
  const { data: info } = useQuery(queries.coins)
  const sample = useSample()
  useEffect(() => {
    if (info) pricesSeen.set(info.available)
  }, [info])
  const data = info ?? (sample && pricesSeen.get() ? COINS : undefined)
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
