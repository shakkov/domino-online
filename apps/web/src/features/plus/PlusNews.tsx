import { useQuery } from '@tanstack/react-query'
import { useNavigate } from '@tanstack/react-router'
import type { ReactNode } from 'react'
import { api, patchMe, queries } from '../../lib/api.ts'
import { lowerFirst, monthName } from '../../lib/format.ts'
import { fullName, ItemPicture } from '../../ui/items.tsx'
import { Dialog, PlusMark } from '../../ui/ui.tsx'
import { useHoldToasts } from '../progress/rewards.ts'
import { useEquip } from '../shop/purchase.ts'

/** Скин месяца при первом входе в месяце, конец подписки один раз. Остальные вопросы (after) позже. */
export function PlusNews({ after }: { after: ReactNode }) {
  const plus = useQuery(queries.me).data?.plus
  if (plus?.monthSkin) return <MonthSkin item={plus.monthSkin} onClose={() => seen('month')} />
  if (plus?.ended) return <Ended onClose={() => seen('end')} />
  return after

  function seen(what: 'month' | 'end') {
    if (plus) patchMe({ plus: { ...plus, ...(what === 'month' ? { monthSkin: null } : { ended: false }) } })
    // Не дошло: окно покажется ещё раз, это не страшно.
    api.plusSeen(what).catch(() => {})
  }
}

type Skin = NonNullable<Parameters<ReturnType<typeof useEquip>['mutate']>[0]>
function MonthSkin({ item, onClose }: { item: Skin; onClose: () => void }) {
  useHoldToasts(true)
  const equip = useEquip()
  return (
    <Dialog label="Скин месяца" onClose={onClose}>
      <div className="mid col" style={{ gap: 14 }}>
        <p className="sm mute">Скин месяца, {lowerFirst(monthName(new Date().toISOString()))}</p>
        <ItemPicture {...item} scale={2.6} />
        <h2>{fullName(item)}</h2>
        <p className="mute">Подарок за «Дубль+». Остаётся у вас навсегда.</p>
      </div>
      <button
        type="button"
        className="b big full"
        onClick={() => {
          equip.mutate(item)
          onClose()
        }}
      >
        Поставить
      </button>
      <button type="button" className="b out full" onClick={onClose}>
        Позже
      </button>
    </Dialog>
  )
}

function Ended({ onClose }: { onClose: () => void }) {
  useHoldToasts(true)
  const navigate = useNavigate()
  return (
    <Dialog label="Подписка закончилась" onClose={onClose}>
      <div className="mid col">
        <PlusMark size={64} plain />
        <h2>Подписка закончилась</h2>
        <p className="mute">
          Скины и уровень остались у вас. Снова будет реклама, а разборы партий откроются с новой подпиской.
        </p>
      </div>
      <button type="button" className="b big full" onClick={onClose}>
        Понятно
      </button>
      <button
        type="button"
        className="b out full"
        onClick={() => {
          onClose()
          void navigate({ to: '/plus' })
        }}
      >
        Продлить
      </button>
    </Dialog>
  )
}
