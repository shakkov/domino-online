import type { Background, Backgrounds } from '@domino/contracts'
import { useQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { useRef, useState } from 'react'
import { BuyDialog } from '../features/felts/BuyDialog.tsx'
import { FeltCards } from '../features/felts/FeltCards.tsx'
import { useFeltChoice } from '../features/felts/purchase.ts'
import { queries } from '../lib/api.ts'
import { textOf } from '../lib/errors.ts'
import { coins, coinsLack, money } from '../lib/format.ts'
import { useSettings } from '../lib/settings.ts'
import { type ChainData, TableChain, Tile } from '../ui/domino.tsx'
import { feltName, feltOf } from '../ui/felts.tsx'
import { GameSwitch } from '../ui/GameSwitch.tsx'
import { Icon } from '../ui/icons.tsx'
import { Board, MIDDLE } from '../ui/nardy.tsx'
import { Shell } from '../ui/Shell.tsx'
import { Button, Coin, LoadError, Skeleton } from '../ui/ui.tsx'

const CHAIN: ChainData = {
  first: [6, 6],
  left: [
    [6, 4],
    [4, 4],
    [4, 2],
  ],
  right: [
    [6, 3],
    [3, 3],
    [3, 5],
    [5, 1],
  ],
}
const HAND = [
  [2, 1],
  [1, 1],
  [6, 0],
  [5, 5],
  [4, 0],
] as const

export function Felts() {
  const shop = useQuery(queries.backgrounds)
  return (
    <Shell section="shop">
      <main className="main">
        <div className="col" style={{ gap: 8 }}>
          <h1>Магазин</h1>
          <h2 className="mute" style={{ fontSize: 20 }}>
            Фоны стола
          </h2>
        </div>
        {shop.data ? (
          <Shop shop={shop.data} />
        ) : shop.isError ? (
          <LoadError text={textOf(shop.error)} onRetry={() => shop.refetch()} />
        ) : (
          <Skeleton height={560} radius={28} />
        )}
      </main>
    </Shell>
  )
}

function Shop({ shop }: { shop: Backgrounds }) {
  const balance = useQuery(queries.me).data?.balance ?? 0
  const game = useSettings((s) => s.game)
  const [picked, setPicked] = useState<string | null>(null)
  const [buying, setBuying] = useState<{ item: Background; balance: number } | null>(null)
  const choose = useFeltChoice()
  const preview = useRef<HTMLElement>(null)
  const item = shop.items.find((i) => i.id === (picked ?? shop.selected))
  const id = item?.id ?? shop.selected
  const onTable = id === shop.selected
  const price = item?.price ?? 0
  const state = onTable ? 'table' : item?.owned ? 'owned' : balance < price ? 'short' : 'buy'
  const notes = (lack: number, rest: number) => ({
    table: 'Этот фон вы видите в партиях. У соперника свой.',
    owned: 'Фон ваш, для домино и нард. Соперник его не увидит.',
    short: `Не хватает ${coinsLack(lack)}. На счёте ${money(balance)}.`,
    buy: `Останется ${coins(rest)}. Фон ваш навсегда, для домино и нард.`,
  })
  // Самые длинные варианты пояснений: по ним карточка держит высоту.
  const longest = Object.values(notes(Math.max(...shop.items.map((i) => i.price)), balance))

  return (
    <div className="fsh">
      <section
        className="fpv"
        data-felt={feltOf(id)}
        aria-label={`Предпросмотр: ${feltName(id)}`}
        ref={preview}
      >
        <GameSwitch />
        {game === 'nardy' ? (
          <div className="nb">
            <div className="ch">
              <Board
                pos={MIDDLE}
                off={[0, 0]}
                dice={{ values: [6, 4], used: [], rival: false }}
                label="Доска для нард"
              />
            </div>
          </div>
        ) : (
          <>
            <div className="tbl">
              <div className="ch">
                <TableChain chain={CHAIN} last="5-1" />
              </div>
            </div>
            <div className="fh" aria-hidden="true">
              {HAND.map(([a, b]) => (
                <Tile key={`${a}${b}`} a={a} b={b} />
              ))}
            </div>
          </>
        )}
      </section>
      <div className="col" style={{ gap: 20 }}>
        <section className="fac" aria-live="polite">
          <div className="row sp">
            <h2>{feltName(id)}</h2>
            {onTable ? (
              <span className="tag w">
                <Icon name="check" size={16} />
                На столе
              </span>
            ) : item?.price === 0 ? (
              <span className="tag n">Бесплатно</span>
            ) : item?.owned ? (
              <span className="tag n">Куплен</span>
            ) : (
              <span style={{ fontSize: 22 }}>
                <Coin size={26}>{money(price)}</Coin>
              </span>
            )}
          </div>
          {/* Невидимые пояснения лежат под настоящим: место всегда по самому длинному, карточка не прыгает. */}
          <div className="same">
            {longest.map((text) => (
              <p key={text} className="size" aria-hidden="true">
                {text}
              </p>
            ))}
            <p className={state === 'short' ? undefined : 'mute'}>
              {notes(price - balance, balance - price)[state]}
            </p>
          </div>
          {state === 'table' ? (
            <button type="button" className="b big full" disabled>
              Уже на столе
            </button>
          ) : state === 'owned' ? (
            <Button className="big full" onClick={() => choose.mutate(id)}>
              Поставить на стол
            </Button>
          ) : state === 'short' ? (
            <Link className="b big full" to="/wallet/topup">
              Пополнить
            </Link>
          ) : (
            <Button className="big full" onClick={() => item && setBuying({ item, balance })}>
              Купить за {money(price)}
            </Button>
          )}
        </section>
        <FeltCards
          shop={shop}
          shown={id}
          onPick={(next) => {
            setPicked(next)
            const calm = matchMedia('(prefers-reduced-motion: reduce)').matches
            preview.current?.scrollIntoView({ block: 'nearest', behavior: calm ? 'auto' : 'smooth' })
          }}
        />
      </div>
      {buying && (
        <BuyDialog
          id={buying.item.id}
          price={buying.item.price}
          balance={buying.balance}
          onClose={() => setBuying(null)}
        />
      )}
    </div>
  )
}
