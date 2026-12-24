import { type ItemKind, MAX_LEVEL } from '@domino/contracts'
import { useQuery } from '@tanstack/react-query'
import { useNavigate, useRouterState } from '@tanstack/react-router'
import { queries } from '../../lib/api.ts'
import { coins } from '../../lib/format.ts'
import { fullName, ItemPicture } from '../../ui/items.tsx'
import { ChestArt } from '../../ui/season.tsx'
import { CoinIcon, Dialog, Level, RANKS, rankOf } from '../../ui/ui.tsx'
import { useAds } from '../ads/ads.ts'
import { live, useLive } from '../match/store.ts'
import { useEquip } from '../shop/purchase.ts'
import { chestsBetween, coinsBetween, useHoldToasts } from './rewards.ts'

/** Последний уровень звания словами: «Дальше уровни до сорокового». */
const TENS = [
  'двадцатого',
  'сорокового',
  'шестидесятого',
  'восьмидесятого',
  'сотого',
  'сто двадцатого',
  'сто сорокового',
  'сто шестидесятого',
  'сто восьмидесятого',
  'двухсотого',
]
const PUT: Record<ItemKind, string> = {
  background: 'Поставить фон',
  tile: 'Поставить кости',
  checkers: 'Поставить шашки',
  dice: 'Поставить кубики',
  frame: 'Поставить рамку',
  title: 'Поставить титул',
}

/** Новый уровень, звание или звезда. Новость, которая пришла на другом экране, ждёт спокойного. */
export function LevelUp() {
  const news = useLive((s) => s.levelUp)
  const busy = useRouterState({ select: (s) => /^\/(search|room|chest)/.test(s.location.pathname) })
  const ad = useAds((s) => s.ad !== null)
  const pause = useLive((s) => s.pause !== null)
  return news && !busy && !ad && !pause ? <News key={news.to} {...news} /> : null
}

type News = NonNullable<ReturnType<typeof live.get>['levelUp']>
function News({ from, to, items }: News) {
  const me = useQuery(queries.me).data
  const equip = useEquip()
  const navigate = useNavigate()
  useHoldToasts(true)
  const close = () => live.set({ levelUp: null })
  const level = Math.min(to, MAX_LEVEL)
  const rank = rankOf(level)
  const newRank = rank > rankOf(from)
  const stars = to - MAX_LEVEL
  const title =
    stars > 0
      ? `${stars}-я звезда`
      : newRank
        ? `Теперь вы ${RANKS[rank]?.[0].toLowerCase()}`
        : `${level}-й уровень`
  const last = items.at(-1)
  const chests = chestsBetween(from, to)
  return (
    <Dialog label={newRank ? 'Новое звание' : 'Новый уровень'} onClose={close}>
      <div className="mid col" style={{ gap: 14 }}>
        <span className="up">
          <Level n={level} size={newRank ? 132 : 120} />
        </span>
        {newRank && <p className="sm mute">{level}-й уровень</p>}
        <h1>{title}</h1>
        <p className="mute">
          {newRank
            ? `Звезда у вашего ника сменила цвет. Дальше уровни до ${TENS[rank]}.`
            : to - from > 1
              ? 'Вы получили'
              : `За ${stars > 0 ? 'неё' : 'него'} вы получили`}
        </p>
        <div className="row wrap" style={{ justifyContent: 'center', gap: 12 }}>
          <span className="gift">
            <CoinIcon size={56} />
            <b>+{coins(coinsBetween(from, to))}</b>
          </span>
          {items.map((item) => (
            <span className="gift" key={`${item.kind}:${item.id}`}>
              <ItemPicture {...item} avatarId={me?.avatarId ?? 0} />
              <b>{fullName(item)}</b>
            </span>
          ))}
          {chests > 0 && (
            <span className="gift">
              <ChestArt size={66} />
              <b>{chests > 1 ? `Сундуки: ${chests}` : 'Сундук'}</b>
            </span>
          )}
        </div>
      </div>
      <div className="col" style={{ gap: 12 }}>
        {chests > 0 && (
          <button
            type="button"
            className="b big full"
            onClick={() => {
              close()
              void navigate({ to: '/chest' })
            }}
          >
            Открыть сундук
          </button>
        )}
        <div className={chests && last ? 'acts' : 'col'} style={{ gap: 12 }}>
          {last && (
            <button
              type="button"
              className={chests ? 'b out' : 'b big full'}
              onClick={() => {
                equip.mutate(last)
                close()
              }}
            >
              {PUT[last.kind]}
            </button>
          )}
          <button type="button" className={chests || last ? 'b out full' : 'b big full'} onClick={close}>
            Дальше
          </button>
        </div>
      </div>
    </Dialog>
  )
}
