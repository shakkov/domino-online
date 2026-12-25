import type { Me } from '@domino/contracts'
import { useMutation } from '@tanstack/react-query'
import { api, patchMe } from '../../lib/api.ts'
import { textOf } from '../../lib/errors.ts'
import { coins, money } from '../../lib/format.ts'
import { toast } from '../../lib/toast.ts'
import { Button } from '../../ui/ui.tsx'
import { coinsChanged } from './coins.ts'

/** Деньги за монеты вернулись, а часть монет уже потрачена. */
export function Debt({ me: { balance, coinDebt } }: { me: Me }) {
  const repay = useMutation({
    mutationFn: api.repayCoins,
    onSuccess: (left) => {
      patchMe({ ...left, coinDebt: 0 })
      coinsChanged()
      toast('check', 'Долг погашен, магазин открыт')
    },
    onError: (e) => {
      coinsChanged()
      toast('alert', textOf(e))
    },
  })
  const lack = coinDebt - balance
  return (
    <section className="debt" role="status">
      <span>
        <b className="num">Долг {coins(coinDebt)}</b>
        <span>
          Деньги за монеты вернулись, но часть монет уже потрачена. Играть можно, магазин откроется после
          погашения.
        </span>
      </span>
      {lack > 0 ? (
        <button type="button" className="b" disabled>
          Не хватает {money(lack)}
        </button>
      ) : (
        <Button busy={repay.isPending} busyLabel="Погашаем" onClick={() => repay.mutate()}>
          Погасить
        </Button>
      )}
    </section>
  )
}
