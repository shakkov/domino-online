import type { Shop } from '@domino/contracts'
import { useQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { useId } from 'react'
import { queries } from '../../lib/api.ts'
import { SHOP } from '../../lib/samples.ts'
import { Ghost } from '../../ui/Ghost.tsx'
import { Icon } from '../../ui/icons.tsx'
import { frameOf, titleOf } from '../../ui/skins.ts'
import { FramedAvatar } from '../../ui/ui.tsx'

export type Honors = { frame: string; title: string }
type Props = { avatarId: number; value: Honors; onChange: (value: Honors) => void }

const of = (shop: Shop, kind: 'frame' | 'title') => shop.items.filter((i) => i.kind === kind)

/** Рамка и титул. Закрытые видны вместе с уровнем, который их откроет. */
export function HonorsPicker(props: Props) {
  const { data, isPending } = useQuery(queries.shop)
  if (!data && !isPending) return null
  return (
    <Ghost when={!data}>
      <Picker shop={data ?? SHOP} {...props} />
    </Ghost>
  )
}

function Picker({ shop, avatarId, value, onChange }: Props & { shop: Shop }) {
  const id = useId()
  return (
    <>
      <div className="col" style={{ gap: 10 }}>
        <h3>Рамка</h3>
        <div className="avs fr">
          {of(shop, 'frame').map((item) => {
            const name = frameOf(item.id)?.name
            return (
              <label key={item.id} className={item.owned ? '' : 'no'}>
                <input
                  type="radio"
                  name="frame"
                  aria-label={`${name ? `Рамка «${name}»` : 'Без рамки'}${item.owned ? '' : item.level ? `, с ${item.level} уровня` : ', за полный комплект'}`}
                  disabled={!item.owned}
                  checked={value.frame === item.id}
                  onChange={() => onChange({ ...value, frame: item.id })}
                />
                <FramedAvatar id={avatarId} frame={item.id} size={56} />
                {!item.owned && <span className="fl">{item.level ?? <Icon name="lock" size={14} />}</span>}
              </label>
            )
          })}
        </div>
        <p className="mute sm">
          Число показывает, с какого уровня откроется рамка. Рамки с замком дают за полный{' '}
          <Link to="/shop/sets">комплект</Link>.
        </p>
      </div>
      <div className="f">
        <label htmlFor={id}>Титул</label>
        <select
          className="in"
          id={id}
          value={value.title}
          onChange={(e) => onChange({ ...value, title: e.target.value })}
        >
          {of(shop, 'title').map((item) => (
            <option key={item.id} value={item.id} disabled={!item.owned}>
              {titleOf(item.id) ?? 'Без титула'}
              {!item.owned && `, с ${item.level} уровня`}
            </option>
          ))}
        </select>
      </div>
    </>
  )
}
