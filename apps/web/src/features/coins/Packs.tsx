import type { CoinPack, CoinsInfo } from '@domino/contracts'
import { useQuery } from '@tanstack/react-query'
import { useEffect, useState } from 'react'
import { api, queries } from '../../lib/api.ts'
import { textOf } from '../../lib/errors.ts'
import { money, shortDay } from '../../lib/format.ts'
import { COINS } from '../../lib/samples.ts'
import { paidPack, pricesSeen } from '../../lib/session.ts'
import { Ghost } from '../../ui/Ghost.tsx'
import { Icon, type IconName } from '../../ui/icons.tsx'
import { Alert, Button, Dialog, DialogHead, LoadError } from '../../ui/ui.tsx'
import { price, useOutside } from '../plus/plus.ts'

/** Стопки монет на рисунке набора: где стоит и сколько монет. */
type Stack = [x: number, coins: number]
const MIDDLE: Stack[] = [
  [22, 2],
  [46, 1],
]
const PACKS: Record<string, { stacks: Stack[]; note: string }> = {
  coins_8k: { stacks: [[34, 1]], note: 'Два обычных предмета' },
  coins_22k: { stacks: [[34, 2]], note: 'Любой обычный предмет' },
  coins_48k: { stacks: MIDDLE, note: 'Предмет «Нефрит»' },
  coins_105k: {
    stacks: [
      [22, 3],
      [46, 2],
    ],
    note: 'Предмет «Живая ночь»',
  },
  coins_290k: {
    stacks: [
      [34, 4],
      [16, 2],
      [52, 2],
    ],
    note: 'Предмет «Жар-птица»',
  },
}

export const PackArt = ({ id, width = 76 }: { id: string; width?: number }) => (
  <svg width={width} height={(width * 56) / 76} viewBox="0 0 68 50" aria-hidden="true">
    {(PACKS[id]?.stacks ?? MIDDLE).flatMap(([x, coins]) =>
      Array.from({ length: coins }, (_, i) => {
        const y = 35 - 8 * i
        return (
          <g key={`${x}:${y}`}>
            <path d={`M${x - 14} ${y}v5a14 6 0 0 0 28 0v-5z`} fill="#C97F00" />
            <ellipse cx={x} cy={y} rx="14" ry="6" fill="#FFB81C" />
            <ellipse cx={x} cy={y} rx="8.5" ry="3.2" fill="#FFD467" />
          </g>
        )
      }),
    )}
  </svg>
)

/** Почему купить нельзя. null: можно. */
function obstacle(info: CoinsInfo): string | null {
  if (!info.available) return null
  if (info.debt > 0) return 'Покупка монет откроется, когда вы погасите долг.'
  if (info.blocked) return 'Покупка монет для вас закрыта.'
  if (info.limitedUntil)
    return `Вы достигли предела покупок на этот месяц. Снова купить монеты можно с ${shortDay(info.limitedUntil)}.`
  const left = info.monthLimit - info.monthSpent
  const dear = info.packs.find((p) => p.amount > left)
  return dear ? `До предела покупок за 30 дней осталось ${price(left, dear.currency)}.` : null
}

/** Наборы монет за деньги. */
export function Packs() {
  const { data: info, isError, error, refetch } = useQuery(queries.coins)
  const [buying, setBuying] = useState<CoinPack | null>(null)
  const closed = info ? !info.available : !isError && !pricesSeen.get()
  useEffect(() => {
    if (info) pricesSeen.set(info.available)
  }, [info])
  const why = info && obstacle(info)
  const canBuy = (pack: CoinPack) =>
    info?.available && !info.blocked && info.debt === 0 && info.monthSpent + pack.amount <= info.monthLimit
  const cards = (packs: CoinPack[]) => (
    <ul className="cpk">
      {packs.map((pack) => {
        const coins = `${money(pack.coins)} монет`
        const cost = price(pack.amount, pack.currency)
        const open = canBuy(pack)
        return (
          <li key={pack.id}>
            <PackArt id={pack.id} />
            <span>
              <b className="num">{money(pack.coins)}</b>
              {PACKS[pack.id] && <small>{PACKS[pack.id]?.note}</small>}
            </span>
            <button
              type="button"
              className="b num"
              disabled={!open}
              aria-label={open ? `Купить ${coins} за ${cost}` : `${coins}, ${cost}, купить пока нельзя`}
              onClick={() => setBuying(pack)}
            >
              {cost}
            </button>
          </li>
        )
      })}
    </ul>
  )
  return (
    <section className="col" aria-labelledby="buy-coins">
      <div className="row wrap" style={{ gap: 12 }}>
        <h2 id="buy-coins">Купить монеты</h2>
        {closed && (
          <Ghost when={!info}>
            <span className="tag pls">Скоро</span>
          </Ghost>
        )}
      </div>
      {closed && (
        <Ghost when={!info}>
          <p className="mute">Купить пока нельзя, мы готовим оплату.</p>
        </Ghost>
      )}
      {why && <Alert kind="info">{why}</Alert>}
      {info ? (
        cards(info.packs)
      ) : isError ? (
        <LoadError text={textOf(error)} onRetry={() => refetch()} />
      ) : (
        <Ghost>{cards(COINS.packs)}</Ghost>
      )}
      <p className="mute sm">
        Монеты можно тратить в магазине и ставить в партиях. Вывести их или обменять на деньги нельзя.
      </p>
      {buying && <BuyPack pack={buying} onClose={() => setBuying(null)} />}
    </section>
  )
}

const FACTS: [IconName, string][] = [
  ['check', 'Разовая покупка, без подписки'],
  ['shop', 'Для магазина и ставок в партиях'],
  ['lock', 'Вывести или обменять на деньги нельзя'],
]

export function BuyPack({ pack, onClose }: { pack: CoinPack; onClose: () => void }) {
  const pay = useOutside(async (packId: string) => {
    const { id: checkoutId, url } = await api.buyCoins(packId)
    paidPack.set({ packId, checkoutId, at: new Date().toISOString() })
    return { url }
  })
  return (
    <Dialog label="Купить монеты" onClose={onClose}>
      <DialogHead title={`${money(pack.coins)} монет`} onClose={onClose} />
      <div className="mid col">
        <PackArt id={pack.id} width={152} />
        <p className="d num" style={{ fontSize: 36 }}>
          {price(pack.amount, pack.currency)}
        </p>
      </div>
      <ul className="col" style={{ gap: 10 }}>
        {FACTS.map(([icon, text]) => (
          <li key={icon} className="row" style={{ gap: 10 }}>
            <Icon name={icon} size={20} />
            {text}
          </li>
        ))}
      </ul>
      {pay.isError && <Alert>{textOf(pay.error)}</Alert>}
      <Button
        className="big full"
        busy={pay.busy}
        busyLabel="Открываем оплату"
        onClick={() => pay.mutate(pack.id)}
      >
        Перейти к оплате
      </Button>
      <p className="mute sm">Оплата откроется на странице платёжного сервиса, данные карты мы не видим.</p>
    </Dialog>
  )
}
